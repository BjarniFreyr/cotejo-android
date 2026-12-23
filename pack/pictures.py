"""The pictures of an EPUB: where each one comes in the text of its page, how large it is, and where its bytes are in the file.

Stacks has only the text of a book. This reads the HTML again with the reader of `epub.py`, and so counts the text as it does. The tablet has the
EPUB itself, and takes each picture from it when it is about to be seen. A picture is

  at      the offset, in the text of the page, of the paragraph it comes before, or the length of the text when it is after all of it
  inline  only when it is in the middle of a line, as a letter or a formula is: then `at` is its place in the line
  width, height  in pixels, as the book asks for or as the picture is
  alt     what the book says that it is, if it says
  data    [where its entry begins in the file, how many bytes it has there, whether they are compressed], and its type in `type`

Drawings made in the HTML itself (`<svg>` without a picture inside) are left out, and so are the ones of a point or two, which only make space.
"""

import posixpath
import re
import zipfile
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import unquote
from xml.etree import ElementTree

import stacks  # noqa: F401, first: it is what lets `app` be found
from app.services import epub

LETTER = 100  # pixels: a picture in the middle of a line is part of it only up to this height
SPACE = 4
HEAD = 1 << 16  # what is read of a picture to know its size, before all of it
TYPES = {"png": "image/png", "gif": "image/gif", "jpg": "image/jpeg", "webp": "image/webp", "svg": "image/svg+xml"}


class _Reader(epub._Reader):
    def __init__(self, num: int, name: str):
        super().__init__(num, name)
        self.pictures: List[Dict[str, Any]] = []
        self._alone: List[Dict[str, Any]] = []  # those of this paragraph, while no text comes after them

    def handle_starttag(self, tag: str, attrs: Any) -> None:
        a = {k: v or "" for k, v in attrs}
        if tag in epub.BLOCKS or tag == "br":
            self._alone = []
        super().handle_starttag(tag, attrs)
        source = a.get("src") if tag == "img" and not self._skip else a.get("xlink:href") or a.get("href") if tag == "image" else ""
        if source:
            at = len(self.text.rstrip(" "))
            alone = not at or self.text[at - 1] == "\n"
            self.pictures.append({"at": at, "alone": alone, "source": source, **{k: a.get(k, "") for k in ("width", "height", "alt")}})
            if alone:
                self._alone.append(self.pictures[-1])

    def handle_endtag(self, tag: str) -> None:
        if tag in epub.BLOCKS:
            self._alone = []
        super().handle_endtag(tag)

    def handle_data(self, data: str) -> None:
        before = len(self.text)
        super().handle_data(data)
        if self.text[before:].strip():
            for picture in self._alone:
                picture["alone"] = False
            self._alone = []


def size_of(data: bytes) -> Optional[Tuple[str, int, int]]:
    """The type of a picture and its size, from how its bytes begin; None when they do not say."""
    def number(at: int, length: int, order: Any = "big") -> int:
        return int.from_bytes(data[at:at + length], order)

    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return "png", number(16, 4), number(20, 4)
    if data[:4] == b"GIF8":
        return "gif", number(6, 2, "little"), number(8, 2, "little")
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        if data[12:16] == b"VP8X":
            return "webp", number(24, 3, "little") + 1, number(27, 3, "little") + 1
        if data[12:16] == b"VP8L":
            bits = number(21, 4, "little")
            return "webp", (bits & 0x3FFF) + 1, (bits >> 14 & 0x3FFF) + 1
        return "webp", number(26, 2, "little") & 0x3FFF, number(28, 2, "little") & 0x3FFF
    if data[:2] == b"\xff\xd8":
        at = 2
        while at + 9 <= len(data):
            kind = data[at + 1]
            if data[at] != 0xFF or kind == 0xFF:
                at += 1
            elif kind == 1 or 0xD0 <= kind <= 0xD8:
                at += 2
            elif 0xC0 <= kind <= 0xCF and kind not in (0xC4, 0xC8, 0xCC):
                return "jpg", number(at + 7, 2), number(at + 5, 2)
            else:
                at += 2 + number(at + 2, 2)
        return None
    if drawing := re.search(rb"<svg\b[^>]*>", data):
        tag = drawing[0].decode("utf-8", "replace")
        sides = [_pixels((re.search(rf"""\s{side}\s*=\s*["']([^"']*)""", tag) or ["", ""])[1]) for side in ("width", "height")]
        box = re.search(r"""\sviewBox\s*=\s*["']\s*[-\d.e]+[\s,]+[-\d.e]+[\s,]+([\d.]+)[\s,]+([\d.]+)""", tag)
        width, height = sides if all(sides) else (float(box[1]), float(box[2])) if box else (600, 400)
        return "svg", round(width), round(height)
    return None


def _pixels(said: str) -> float:
    """What an attribute asks for, or 0 when it is not in pixels."""
    found = re.fullmatch(r"\s*(\d+(?:\.\d+)?)\s*(?:px)?\s*", said)
    return float(found[1]) if found else 0


def _spine(z: zipfile.ZipFile) -> List[str]:
    """The files of the book in order, as `epub.py` counts them."""
    def xml(name: str) -> ElementTree.Element:
        return ElementTree.fromstring(re.sub(rb"&(?!#?\w+;)", b"&amp;", z.read(name)))

    opf_name = next(e.attrib["full-path"] for e in xml("META-INF/container.xml").iter() if e.tag.endswith("rootfile"))
    opf = xml(opf_name)
    manifest = {e.attrib["id"]: posixpath.normpath(posixpath.join(posixpath.dirname(opf_name), unquote(e.attrib["href"]))) for e in opf.iter() if e.tag.endswith("}item")}
    return [manifest[e.attrib["idref"]] for e in opf.iter() if e.tag.endswith("}itemref") and e.attrib.get("idref") in manifest]


def pictures(file: Path, texts: Dict[int, str]) -> Dict[int, List[Dict[str, Any]]]:
    """Those of each page, by its number. A page whose text is not the one that was read has none, as their places would be wrong."""
    try:
        with zipfile.ZipFile(file) as z:
            return _pictures(z, texts)
    except (zipfile.BadZipFile, KeyError, StopIteration, ElementTree.ParseError, OSError):
        return {}  # the text is enough to read the book


def _pictures(z: zipfile.ZipFile, texts: Dict[int, str]) -> Dict[int, List[Dict[str, Any]]]:
    entries = {i.filename: i for i in z.infolist()}
    known: Dict[str, Optional[Tuple[str, int, int]]] = {}

    def look(name: str) -> Optional[Tuple[str, int, int]]:
        if name not in known:
            entry = entries.get(name)
            known[name] = None
            if entry and not entry.flag_bits & 1 and entry.compress_type in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED):
                with z.open(entry) as f:
                    start = f.read(HEAD)
                    known[name] = size_of(start) or size_of(start + f.read())
        return known[name]

    found: Dict[int, List[Dict[str, Any]]] = {}
    for num, name in enumerate(_spine(z), 1):
        if name not in entries or num not in texts:
            continue
        raw = z.read(name)
        try:
            html = raw.decode("utf-8-sig")
        except UnicodeDecodeError:
            html = raw.decode("cp1252", "replace")
        if "<im" not in html.lower():
            continue
        reader = _Reader(num, name)
        reader.feed(html)
        reader.close()
        text = texts[num]
        if reader.text != text:
            continue
        for p in reader.pictures:
            source = posixpath.normpath(posixpath.join(posixpath.dirname(name), unquote(p["source"].partition("#")[0])))
            if not (size := look(source)):
                continue
            kind, own_width, own_height = size
            if min(own_width, own_height) < SPACE:
                continue
            width, height = _pixels(p["width"]), _pixels(p["height"])
            if width and not height:
                height = own_height * width / own_width
            elif height and not width:
                width = own_width * height / own_height
            if min(width, height) < SPACE:
                width, height = own_width, own_height
            inline = not p["alone"] and height <= LETTER
            at = min(p["at"], len(text))
            if not inline and at and at < len(text) and text[at - 1] != "\n":  # a large one in a paragraph comes after it
                end = text.find("\n", at)
                at = len(text) if end < 0 else end + 1
            entry = entries[source]
            found.setdefault(num, []).append({
                "at": at, "width": round(width), "height": round(height), "type": TYPES[kind], "data": [entry.header_offset, entry.compress_size, entry.compress_type == zipfile.ZIP_DEFLATED],
                **({"inline": True} if inline else {}), **({"alt": p["alt"].strip()} if p["alt"].strip().lower() not in ("", "image", "img") else {}),
            })
        if num in found:
            found[num].sort(key=lambda p: p["at"])  # those moved to after their paragraph; the others keep their order
    return found
