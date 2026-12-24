"""How an EPUB looks: what its style sheets say of each paragraph and of each stretch of text, and where its links go.

Cotejo has only the text of a book, with its headings, italics and quotes. This reads the HTML again with the reader of `epub.py`, and so counts the
text as it does, and works out the styles as a browser would, only for what a page of text needs. `src/paper.ts` puts them on the paper. In a page:

  kinds   what the others point to, each said once
  lines   [where a paragraph begins, its kind]: `size`, `align`, `indent`, `left`, `right`, `gap` (the space above), `rule` (a line above), `item`
          (what a list writes before it)
  runs    [start, end, kind]: `size`, `bold`, `italic`, `caps`, `case`, `color`, `under`, `strike`, `up` (sup or sub), `mono`, `space`
  links   [start, end, page, offset]
  breaks  the offsets where the book goes to another line inside a paragraph, which is a space in the text; more than once for an empty line

Sizes are in `em` of the paragraph, and `size` in those of the text of the book, whatever the book has it at: the reader chooses how large that is.
Left out: fonts, backgrounds, columns, tables (a row is a paragraph) and colours that could not be read on white.
"""

import posixpath
import re
import zipfile
from collections import Counter
from pathlib import Path
from typing import Any, Dict, List, NamedTuple, Optional, Sequence, Tuple
from urllib.parse import unquote
from xml.etree import ElementTree

import cotejo  # noqa: F401, first: it is what lets `app` be found
from app.services import epub

Style = Dict[str, Any]
WIDE = 36  # em: about how wide the text is, for what is said as a part of it
CONTRAST = 3
# What a browser does without being told.
PLAIN = """
p, dl, ul, ol, pre, blockquote, figure { margin: 1em 0 } blockquote, figure { margin-left: 2.5em; margin-right: 2.5em } ul, ol { padding-left: 2.5em } dd { margin-left: 2.5em }
li ul, li ol { margin-top: 0; margin-bottom: 0 } h1 { font-size: 2em; margin: .67em 0 } h2 { font-size: 1.5em; margin: .83em 0 } h3 { font-size: 1.17em; margin: 1em 0 }
h4 { margin: 1.33em 0 } h5 { font-size: .83em; margin: 1.67em 0 } h6 { font-size: .67em; margin: 2.33em 0 } h1, h2, h3, h4, h5, h6, b, strong, th { font-weight: bold }
i, em, cite, dfn, var, address { font-style: italic } small { font-size: smaller } sup { vertical-align: super; font-size: smaller } sub { vertical-align: sub; font-size: smaller }
u, ins { text-decoration: underline } s, strike, del { text-decoration: line-through } center, caption { text-align: center } pre, code, kbd, samp, tt { font-family: monospace }
ul { list-style-type: disc } ol { list-style-type: decimal }
"""
SIZES = {"xx-small": 0.6, "x-small": 0.75, "small": 0.89, "medium": 1, "large": 1.2, "x-large": 1.5, "xx-large": 2}
COLOURS = {"black": "#000000", "white": "#ffffff", "red": "#ff0000", "green": "#008000", "blue": "#0000ff", "navy": "#000080", "maroon": "#800000", "gray": "#808080", "grey": "#808080", "purple": "#800080", "teal": "#008080", "olive": "#808000", "brown": "#a52a2a", "darkblue": "#00008b", "darkred": "#8b0000", "darkgray": "#a9a9a9", "dimgray": "#696969", "orange": "#ffa500"}
LINK = "#1d4ed8"
ROOT: Style = {"size": 1.0, "align": "", "indent": 0.0, "bold": False, "italic": False, "caps": False, "case": "", "color": "", "under": False, "strike": False, "up": "", "mono": False, "space": 0.0, "list": ""}


# ---------------------------------------------------------------------------- the style sheets

class Rule(NamedTuple):
    chain: List[Tuple[str, "Part"]]  # from the element outwards: how it relates to the one before (" " or ">"), and what it has to be
    weight: Tuple[int, int, int, int]
    said: List[Tuple[str, str, bool]]


class Part(NamedTuple):
    tag: str
    classes: frozenset
    id: str


def _part(text: str) -> Optional[Part]:
    text = re.sub(r":(?:any-)?link$", "", text)
    if not re.fullmatch(r"(?:\*|[\w-]+)?(?:[.#][\w-]+)*", text) or not text:
        return None  # of a state, of an attribute or of what comes before it: rare, and left out
    ids = re.findall(r"#([\w-]+)", text)
    tag = re.match(r"[\w-]*", text)[0].lower()
    return Part(tag, frozenset(re.findall(r"\.([\w-]+)", text)), ids[0] if ids else "")


def _said(body: str) -> List[Tuple[str, str, bool]]:
    found = []
    for one in body.split(";"):
        name, colon, value = one.partition(":")
        value = value.strip().lower()
        if colon and value:
            strong = value.endswith("!important")
            found.append((name.strip().lower(), value.removesuffix("!important").strip(), strong))
    return found


def _blocks(css: str) -> List[Tuple[str, str]]:
    """What is before each { and what is inside it, whole, with the blocks that it has."""
    found, start, depth, begin, head = [], 0, 0, 0, ""
    for m in re.finditer(r"[{}]", css):
        if m[0] == "{":
            if not depth:
                head, begin = css[start:m.start()], m.end()
            depth += 1
        elif depth:
            depth -= 1
            if not depth:
                found.append((head.rpartition(";")[2].strip(), css[begin:m.start()]))
                start = m.end()
    return found


def rules_of(css: str, order: int = 0) -> List[Rule]:
    rules: List[Rule] = []
    for head, body in _blocks(re.sub(r"/\*.*?\*/|<!--|-->", " ", css, flags=re.S)):
        if head.startswith("@"):
            if re.fullmatch(r"@media\s+(?:only\s+)?(?:all|screen)\s*", head, re.I):
                rules += rules_of(body, order + len(rules))
            continue
        said = _said(body)
        for one in head.split(",") if said else ():
            words = re.sub(r"\s*>\s*", " > ", one.strip()).split()
            chain, link = [], " "
            for word in reversed(words):
                if word == ">":
                    link = ">"
                    continue
                part = _part(word)
                if not part:
                    chain = []
                    break
                chain.append((link, part))
                link = " "
            if chain:
                parts = [p for _, p in chain]
                rules.append(Rule(chain, (sum(bool(p.id) for p in parts), sum(len(p.classes) for p in parts), sum(bool(p.tag) for p in parts), order + len(rules)), said))
    return rules


class Sheet:
    """Many style sheets as one: those of a page."""

    def __init__(self, rules: Sequence[Rule]):
        self.by: Dict[str, List[Rule]] = {}
        for r in rules:
            part = r.chain[0][1]
            self.by.setdefault(f"#{part.id}" if part.id else f".{min(part.classes)}" if part.classes else part.tag, []).append(r)

    def said_of(self, el: "Element") -> Dict[str, str]:
        found = [r for key in {el.tag, "", f"#{el.id}", *(f".{c}" for c in el.classes)} for r in self.by.get(key, ()) if _fits(r.chain, el)]
        found.sort(key=lambda r: r.weight)
        said = [(name, value, strong) for r in found for name, value, strong in r.said] + _said(el.inline)
        out: Dict[str, str] = {}
        for strong in (False, True):
            for name, value, is_strong in said:
                if is_strong == strong:
                    _spread(name, value, out)
        return out


def _fits(chain: List[Tuple[str, Part]], el: Optional["Element"]) -> bool:
    first = chain[0][1]
    if not el or (first.tag and first.tag != el.tag) or not first.classes <= el.classes or (first.id and first.id != el.id):
        return False
    if len(chain) == 1:
        return True
    link, up = chain[1][0], el.parent
    # The link is kept with the part on its left, which is the next one here.
    if link == ">":
        return _fits(chain[1:], up)
    while up:
        if _fits(chain[1:], up):
            return True
        up = up.parent
    return False


SIDES = ("top", "right", "bottom", "left")


def _spread(name: str, value: str, out: Dict[str, str]) -> None:
    """Puts what one line says, a short form as the long ones it stands for."""
    if name in ("margin", "padding"):
        parts = value.split()
        if 1 <= len(parts) <= 4:
            for side, at in zip(SIDES, ((0, 0, 0, 0), (0, 1, 0, 1), (0, 1, 2, 1), (0, 1, 2, 3))[len(parts) - 1]):
                out[f"{name}-{side}"] = parts[at]
    elif name in ("border", "border-style", "border-width", "border-top", "border-bottom", "border-top-style", "border-bottom-style", "border-top-width", "border-bottom-width"):
        seen = bool(re.search(r"solid|dotted|dashed|double|groove|ridge", value))
        none = bool(re.search(r"\b(?:none|hidden)\b|^0(?:px|em|pt)?\b", value))
        if name in ("border-style", "border-width"):
            parts = value.split()
            tops = {"top": parts[0], "bottom": parts[2] if len(parts) > 2 else parts[0]}
        for side in ("top", "bottom"):
            if name.startswith("border-") and name.split("-")[1] in SIDES and name.split("-")[1] != side:
                continue
            if name in ("border-style", "border-width"):
                _spread(f"border-{side}-{name[7:]}", tops[side], out)
            elif name.endswith("-width"):
                out[f"line-{side}-none"] = "1" if none else ""
            elif seen or none:
                out[f"line-{side}"] = "1" if seen else ""
                if name.count("-") < 2:
                    out[f"line-{side}-none"] = "1" if none else ""
    elif name == "list-style":
        out["list-style-type"] = next((w for w in value.split() if w in ITEMS or w == "none"), "disc")
    elif name == "font":
        if m := re.search(r"(?:^|\s)([\d.]+(?:em|rem|px|pt|%))", value):
            out["font-size"] = m[1]
        for word, long in (("bold", "font-weight"), ("italic", "font-style"), ("small-caps", "font-variant")):
            out[long] = word if word in value else "normal"
        out["font-family"] = value
    elif name in ("text-decoration-line", "text-decoration"):
        out["text-decoration"] = value
    else:
        out[name] = value


ITEMS = {"disc": "•", "circle": "◦", "square": "▪", "decimal": "1", "decimal-leading-zero": "1", "lower-alpha": "a", "lower-latin": "a", "upper-alpha": "A", "upper-latin": "A", "lower-roman": "i", "upper-roman": "I"}


def _item(kind: str, n: int) -> str:
    what = ITEMS.get(kind, "")
    if what in ("a", "A") and n > 0:
        letters = ""
        while n:
            n, rest = divmod(n - 1, 26)
            letters = chr(97 + rest) + letters
        return f"{letters.upper() if what == 'A' else letters}."
    if what in ("i", "I") and 0 < n < 4000:
        roman = ""
        for value, letter in ((1000, "m"), (900, "cm"), (500, "d"), (400, "cd"), (100, "c"), (90, "xc"), (50, "l"), (40, "xl"), (10, "x"), (9, "ix"), (5, "v"), (4, "iv"), (1, "i")):
            while n >= value:
                roman, n = roman + letter, n - value
        return f"{roman.upper() if what == 'I' else roman}."
    return f"{n}." if what in ("1", "a", "A", "i", "I") else what


def length(value: str, size: float, whole: float = WIDE) -> Optional[float]:
    """In `em` of the text around the book, where the size of the letters is `size`; None when it is not a length."""
    m = re.fullmatch(r"([-+]?(?:\d+\.?\d*|\.\d+))(em|rem|ex|ch|px|pt|pc|in|cm|mm|%|)", value)
    if not m or (not m[2] and float(m[1])):
        return None
    return float(m[1]) * {"em": size, "rem": 1, "ex": size / 2, "ch": size / 2, "px": 1 / 16, "pt": 1 / 12, "pc": 1, "in": 6, "cm": 2.36, "mm": 0.236, "%": whole / 100, "": 0}[m[2]]


def colour(value: str) -> Optional[str]:
    """As #rrggbb, or None when it could not be read on white, or is not known; "" for black."""
    value = COLOURS.get(value, value)
    if m := re.fullmatch(r"#([0-9a-f])([0-9a-f])([0-9a-f])", value):
        value = "#" + "".join(c * 2 for c in m.groups())
    if m := re.fullmatch(r"rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*1(?:\.0*)?\s*)?\)", value):
        value = "#%02x%02x%02x" % tuple(min(255, int(c)) for c in m.groups())
    if not re.fullmatch(r"#[0-9a-f]{6}", value):
        return None
    parts = [int(value[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    r, g, b = (c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in parts)
    light = 0.2126 * r + 0.7152 * g + 0.0722 * b
    if 1.05 / (light + 0.05) < CONTRAST:
        return None
    return "" if max(parts) < 0.25 and max(parts) - min(parts) < 0.05 else value  # almost black is what a sheet says of all its text


def styled(up: Style, said: Dict[str, str], tag: str, leads: bool = False) -> Style:
    """The style of an element inside another. The names that begin with a capital are of the element alone."""
    if leads:  # what a browser does to a link, unless the book says otherwise
        said = {"color": LINK, "text-decoration": "underline", **said}
    s = {k: v for k, v in up.items() if not k[0].isupper()}
    size = said.get("font-size", "")
    if size in SIZES:
        s["size"] = SIZES[size]
    elif size in ("smaller", "larger"):
        s["size"] = up["size"] * (0.83 if size == "smaller" else 1.2)
    elif size and said.get("float") != "left":  # the first letter of a chapter, which here is as the others
        s["size"] = length(size, up["size"], up["size"]) or up["size"]
    s["size"] = min(4.0, max(0.4, s["size"]))
    size = s["size"]
    if (v := said.get("text-align", "")) in ("left", "start", "center", "right", "end", "justify"):
        s["align"] = {"left": "", "start": "", "end": "right"}.get(v, v)
    if (v := length(said.get("text-indent", ""), size)) is not None:
        s["indent"] = v
    if v := said.get("font-weight", ""):
        s["bold"] = v in ("bold", "bolder") or (v.isdigit() and int(v) >= 600) if v != "inherit" else up["bold"]
    if (v := said.get("font-style", "")) and v != "inherit":
        s["italic"] = v.startswith(("italic", "oblique"))
    if v := said.get("font-variant", "") or said.get("font-variant-caps", ""):
        s["caps"] = "small-caps" in v if v != "inherit" else up["caps"]
    if (v := said.get("text-transform", "")) and v != "inherit":
        s["case"] = v if v in ("uppercase", "lowercase", "capitalize") else ""
    if v := said.get("text-decoration", ""):
        s["under"], s["strike"] = up["under"] or "underline" in v, up["strike"] or "line-through" in v
        if v == "none" and tag == "a":
            s["under"] = False
    if (v := said.get("color", "")) and v != "inherit":
        s["color"] = colour(v) or ""
    if tag in ("sup", "sub"):  # many books raise it by other means, and say that it is on the line
        s["up"] = tag
    elif tag in epub.BLOCKS or tag in ("td", "th"):
        s["up"] = ""
    elif (v := said.get("vertical-align", "")) in ("super", "sub"):
        s["up"] = "sub" if v == "sub" else "sup"
    elif size >= 0.9 * up["size"]:
        pass  # only small letters are raised by what follows: it also nudges whole paragraphs
    elif raised := length(v, 1, 1) or (length(said.get("bottom", ""), 1) or -(length(said.get("top", ""), 1) or 0) if said.get("position") == "relative" else 0):
        s["up"] = "sup" if raised > 0 else "sub"
    elif v in ("top", "text-top"):
        s["up"] = "sup"
    if v := said.get("font-family", ""):
        s["mono"] = "monospace" in v or "courier" in v if v != "inherit" else up["mono"]
    if (v := length(said.get("letter-spacing", ""), 1)) is not None or said.get("letter-spacing") == "normal":
        s["space"] = v or 0.0
    if (v := said.get("list-style-type", "")) and v != "inherit":
        s["list"] = v
    outer = tag in ("html", "body")  # the margins of the paper are those of the reader
    for side in SIDES:
        for what in ("margin", "padding"):
            v = None if outer else length(said.get(f"{what}-{side}", ""), size)
            s[f"{what.title()}{side}"] = max(0.0, v or 0.0) if side in ("top", "bottom") or what == "padding" else v or 0.0
    for side in ("top", "bottom"):
        s[f"Line{side}"] = not outer and bool(said.get(f"line-{side}")) and not said.get(f"line-{side}-none")
    s["Block"] = said.get("display", "") in ("block", "table", "list-item")
    s["Width"] = said.get("width", "")
    return s


# ---------------------------------------------------------------------------- the pages

class Element:
    def __init__(self, tag: str, attrs: Dict[str, str], parent: Optional["Element"]):
        self.tag, self.parent = tag, parent
        self.classes, self.id, self.inline = frozenset(attrs.get("class", "").split()), attrs.get("id", ""), attrs.get("style", "")
        self.leads = tag == "a" and bool(attrs.get("href"))
        self.style: Style = ROOT
        self.key = 0
        self.item = 0  # of a list: the number of the next one
        self.target: Optional[Tuple[str, str]] = None


class Reader(epub._Reader):
    def __init__(self, num: int, name: str, sheet: Sheet, known: Dict[Any, Tuple[int, Style]]):
        super().__init__(num, name)
        self.sheet, self.known = sheet, known
        self.at = Element("", {}, None)
        self._path: List[Element] = []  # those of `_open`, one by one
        self.lines: Dict[int, Tuple[Style, Dict[str, Any]]] = {}  # by where each begins: the style of its block, and what is of the place
        self.runs: List[Tuple[int, int, Style]] = []
        self.links: List[Any]  # those of `epub.py`, only to other places by name
        self.goes: List[Tuple[int, int, Tuple[str, str]]] = []
        self.stops: List[int] = []
        self.images: List[Dict[str, Any]] = []  # for `pictures.py`
        self._alone: List[Dict[str, Any]] = []  # those of this paragraph, while no text comes after them
        self._gap, self._pad, self._rule, self._item = 0.0, 0.0, False, ""
        self._stop = 0  # how many lines down the next text is

    def _style(self, el: Element) -> Style:
        """The same for those that nothing tells apart, which are most of them."""
        key = (el.parent.key if el.parent else 0, el.tag, el.classes, el.id if f"#{el.id}" in self.sheet.by else "", el.inline, el.leads)
        if key not in self.known:
            self.known[key] = len(self.known) + 1, styled(el.parent.style if el.parent else ROOT, self.sheet.said_of(el), el.tag, el.leads)
        el.key, el.style = self.known[key]
        return el.style

    def handle_starttag(self, tag: str, attrs: Any) -> None:
        a = {k: v or "" for k, v in attrs}
        if tag in epub.BLOCKS or tag == "br":
            self._alone = []
        depth = len(self._open)
        super().handle_starttag(tag, attrs)
        source = a.get("src") if tag == "img" and not self._skip else a.get("xlink:href") or a.get("href") if tag == "image" else ""
        if source:
            self._image(tag, a, source)
        if self._skip:
            return
        if tag == "br":
            if self.text and not self.text.endswith("\n"):
                self._stop += 1
            else:
                self._blank()
        if tag == "hr":
            self._rule = True
            self._gap = max(self._gap, 1.0)
        if len(self._open) == depth:
            return
        el = Element(tag, a, self._path[-1] if self._path else None)
        self._path.append(el)
        s = self._style(el)
        if tag in epub.BLOCKS:
            self._gap = max(self._gap, s["Margintop"])
            self._pad += s["Paddingtop"]
            self._rule |= s["Linetop"]
            if tag in ("ul", "ol"):
                el.item = int(a["start"]) if re.fullmatch(r"-?\d{1,6}", a.get("start", "")) else 1
            up = el.parent
            if tag == "li" and up and up.tag in ("ul", "ol"):
                if re.fullmatch(r"-?\d{1,6}", a.get("value", "")):
                    up.item = int(a["value"])
                self._item = _item(s["list"], up.item)
                up.item += 1
        elif s["Block"]:
            self._stop = max(self._stop, 1)
        if tag == "a" and a.get("href") and not re.match(r"[a-z][\w+.-]*:|//", a["href"], re.I):
            file, _, anchor = a["href"].partition("#")
            el.target = posixpath.normpath(posixpath.join(posixpath.dirname(self.name), unquote(file))) if file else self.name, unquote(anchor)

    def handle_endtag(self, tag: str) -> None:
        if tag in epub.BLOCKS:
            self._alone = []
        super().handle_endtag(tag)
        while len(self._path) > len(self._open):
            el = self._path.pop()
            if el.tag in epub.BLOCKS:
                self._gap = max(self._gap, el.style["Marginbottom"])
                self._pad += el.style["Paddingbottom"]
                self._rule |= el.style["Linebottom"]
                if el.tag == "li":
                    self._item = ""
            elif el.style["Block"]:
                self._stop = max(self._stop, 1)

    def _image(self, tag: str, a: Dict[str, str], source: str) -> None:
        at = len(self.text.rstrip(" "))
        alone = not at or self.text[at - 1] == "\n"
        width = ""
        if tag == "img":
            el = Element(tag, a, self._path[-1] if self._path else None)
            width = self._style(el)["Width"]
            if width == "100%" and el.parent and not el.parent.tag == "body":  # of a box, which may have a width of its own
                width = el.parent.style.get("Width", "") or width
        self.images.append({"at": at, "alone": alone, "source": source, "look": width, **{k: a.get(k, "") for k in ("width", "height", "alt")}})
        if alone:
            self._alone.append(self.images[-1])

    def _blank(self) -> None:
        self._pad = min(self._pad + 1.2, 4.0)

    def handle_data(self, data: str) -> None:
        before = len(self.text)
        super().handle_data(data)
        text = self.text[before:]
        if not text.strip():
            if "\xa0" in data and not self._skip and (not self.text or self.text.endswith("\n")):
                self._blank()  # an empty paragraph, there to make space
            return
        for picture in self._alone:
            picture["alone"] = False
        self._alone = []
        at = before + len(text) - len(text.lstrip())
        start = self.text.rfind("\n", 0, at) + 1
        el = self._path[-1] if self._path else self.at
        if start not in self.lines:
            for _ in range(self._stop - 1):  # left at the end of the paragraph before
                self._blank()
            block: Optional[Element] = el
            while block and block.tag not in epub.BLOCKS:
                block = block.parent
            block = block or self.at
            left = right = 0.0
            up: Optional[Element] = block
            while up:
                left += up.style.get("Marginleft", 0.0) + up.style.get("Paddingleft", 0.0)
                right += up.style.get("Marginright", 0.0) + up.style.get("Paddingright", 0.0)
                up = up.parent
            self.lines[start] = block.style, {"left": left, "right": right, "gap": self._gap + self._pad, "rule": self._rule, "item": self._item}
            self._gap, self._pad, self._rule, self._item = 0.0, 0.0, False, ""
        elif self.text[at - 1] == " ":
            self.stops += [at] * min(self._stop, 3)
        self._stop = 0
        self.runs.append((before, len(self.text), el.style))
        link: Optional[Element] = el
        while link and not link.target:
            link = link.parent
        if link:
            self.goes.append((at, len(self.text.rstrip()), link.target))


class Book:
    """The pages of an EPUB with how they look. One whose text is not the one that Cotejo read is left out, as the places would be wrong."""

    def __init__(self, z: zipfile.ZipFile, texts: Dict[int, str]):
        self.names = set(z.namelist())
        self.z = z
        self.pages: Dict[int, Reader] = {}
        self.numbers: Dict[str, int] = {}
        self._css: Dict[str, List[Rule]] = {}
        plain = rules_of(PLAIN)
        plain = [r._replace(weight=(-1, *r.weight[1:])) for r in plain]
        sheets: Dict[Any, Tuple[Sheet, Dict[Any, Tuple[int, Style]]]] = {}
        for num, name in enumerate(_spine(z), 1):
            self.numbers.setdefault(name, num)
            if name not in self.names or num not in texts:
                continue
            html = self._text(name)
            head = html[:m.start()] if (m := re.search(r"<body\b", html, re.I)) else html
            key = []
            for m in re.finditer(r"<link\b[^>]*>|<style\b[^>]*>(.*?)</style>", head, re.I | re.S):
                if m[1] is not None:
                    key.append(("", m[1]))
                elif re.search(r"""rel\s*=\s*["']?stylesheet""", m[0], re.I) and (href := re.search(r"""href\s*=\s*["']([^"']+)""", m[0], re.I)):
                    key.append((posixpath.normpath(posixpath.join(posixpath.dirname(name), unquote(href[1]))), ""))
            if tuple(key) not in sheets:
                rules = list(plain)
                for file, inside in key:
                    for r in self._rules(file) if file else rules_of(inside):
                        rules.append(r._replace(weight=(*r.weight[:3], len(rules))))
                sheets[tuple(key)] = Sheet(rules), {}
            reader = Reader(num, name, *sheets[tuple(key)])
            reader.feed(html)
            reader.close()
            if reader.text == texts[num]:
                self.pages[num] = reader
        sizes: Counter = Counter()
        for r in self.pages.values():
            for start, end, style in r.runs:
                sizes[round(style["size"], 3)] += end - start
        self.size = sizes.most_common(1)[0][0] if sizes else 1.0

    def _text(self, name: str) -> str:
        raw = self.z.read(name)
        try:
            return raw.decode("utf-8-sig")
        except UnicodeDecodeError:
            return raw.decode("cp1252", "replace")

    def _rules(self, name: str, inside: int = 0) -> List[Rule]:
        if name not in self._css:
            self._css[name] = []
            if name in self.names and inside < 4:
                css = self._text(name)
                found = []
                for m in re.finditer(r"""@import\s+(?:url\(\s*)?["']?([^"')\s;]+)""", css):
                    found += self._rules(posixpath.normpath(posixpath.join(posixpath.dirname(name), unquote(m[1]))), inside + 1)
                self._css[name] = found + rules_of(css)
        return self._css[name]

    def look(self, num: int, notes: Sequence[Sequence[Any]] = ()) -> Dict[str, Any]:
        """Of a page. `notes` are the numbers that call a note, which the reader already knows where they go."""
        page = self.pages[num]
        kinds: List[Dict[str, Any]] = []
        places: Dict[str, int] = {}

        def kind(what: Dict[str, Any]) -> int:
            what = {k: round(v, 2) if isinstance(v, float) else v for k, v in what.items()}
            what = {k: v for k, v in what.items() if v and not (k == "size" and v == 1)}
            key = repr(sorted(what.items()))
            if key not in places:
                places[key] = len(kinds)
                kinds.append(what)
            return places[key]

        lines, runs, sizes = [], [], {}
        for start, (s, here) in page.lines.items():
            size = min(2.6, max(0.6, s["size"] / self.size))
            sizes[start] = s["size"]
            left, right = max(0.0, min(12.0, here["left"] / self.size)), max(0.0, min(8.0, here["right"] / self.size))
            indent = max(-left, min(6.0, s["indent"] / self.size)) if not here["item"] and s["align"] in ("", "justify") else 0.0
            lines.append([start, kind({"size": size, "align": s["align"], "left": left / size, "right": right / size, "indent": indent / size, "gap": min(6.0, here["gap"] / self.size) / size, "rule": here["rule"], "item": here["item"]})])
        starts = sorted(sizes)
        near = 0
        for start, end, s in page.runs:
            while near + 1 < len(starts) and starts[near + 1] <= max(start, 0):
                near += 1
            size = min(2.6, max(0.5, s["size"] / sizes[starts[near]]))
            if s["up"]:
                size = max(size, 0.6)
            what = kind({"size": size, **{k: s[k] for k in ("bold", "italic", "caps", "case", "color", "under", "strike", "up", "mono", "space")}})
            if runs and runs[-1][1] == start and runs[-1][2] == what:
                runs[-1][1] = end
            else:
                runs.append([start, end, what])
        links = []
        for start, end, (file, anchor) in page.goes:
            to = self.numbers.get(file)
            if not to or any(a < end and b > start for a, b, *_ in notes):
                continue
            offset = min(self.pages[to].anchors.get(anchor, 0), len(self.pages[to].text)) if to in self.pages else 0
            if links and links[-1][1] == start and links[-1][2:] == [to, offset]:
                links[-1][1] = end
            else:
                links.append([start, end, to, offset])
        end = len(page.text)
        return {"kinds": kinds, "lines": lines, "runs": [[a, min(b, end), k] for a, b, k in runs if kinds[k]], "links": links, "breaks": page.stops}


def _spine(z: zipfile.ZipFile) -> List[str]:
    """The files of the book in order, as `epub.py` counts them."""
    def xml(name: str) -> ElementTree.Element:
        return ElementTree.fromstring(re.sub(rb"&(?!#?\w+;)", b"&amp;", z.read(name)))

    opf_name = next(e.attrib["full-path"] for e in xml("META-INF/container.xml").iter() if e.tag.endswith("rootfile"))
    opf = xml(opf_name)
    manifest = {e.attrib["id"]: posixpath.normpath(posixpath.join(posixpath.dirname(opf_name), unquote(e.attrib["href"]))) for e in opf.iter() if e.tag.endswith("}item")}
    return [manifest[e.attrib["idref"]] for e in opf.iter() if e.tag.endswith("}itemref") and e.attrib.get("idref") in manifest]


def of(file: Path, pages: Sequence[Any]) -> Dict[int, Dict[str, Any]]:
    """`look` and `pictures` of each page, by its number, for the package. Without them the text is enough to read the book."""
    import pictures

    try:
        with zipfile.ZipFile(file) as z:
            book = Book(z, {p.num: p.text for p in pages})
            figures = pictures.pictures(z, book)
    except (zipfile.BadZipFile, KeyError, StopIteration, ElementTree.ParseError, OSError):
        return {}
    marks = {p.num: [m for m in (p.format or {}).get("marks", []) if m[2] == "note"] for p in pages}
    return {num: {"look": book.look(num, marks[num]), **({"pictures": figures[num]} if num in figures else {})} for num in book.pages}
