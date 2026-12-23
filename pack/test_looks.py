"""How an EPUB looks, over an invented one."""

import io
import tempfile
import unittest
import zipfile
from pathlib import Path

import looks
from app.services import epub
from tests import files

CSS = """@charset "UTF-8"; @import url("mais.css"); /* p { color: red } */
@font-face { font-family: X; src: url(x.ttf) }
body { font-size: 90%; margin: 5em }
p { margin: 0; text-indent: 1.5em; text-align: justify }
.titulo { font-size: 200%; text-align: center; font-style: italic; padding-top: 3em; text-indent: 0 }
div.lista > a.num { font-weight: bold; color: #7d756e }
.lista a:link { text-decoration: none; color: inherit }
.alto { vertical-align: 35%; font-size: .7em } .topo { vertical-align: top; font-size: .7em } .grande { vertical-align: top } .solto { position: relative; bottom: .4em; font-size: smaller } .empurrado { position: relative; top: 1px } .versal { font-variant: small-caps; letter-spacing: .1em }
.branco { color: #fff } .cinza { color: rgb(90, 90, 200) }
.nota { vertical-align: super; font-size: 70% }
p.forte { font-weight: 700 !important } #um { font-weight: normal }
p.recuo { margin: 1em 10% 2em 4em; text-indent: -2em }
@media print { p { text-align: right } } @media screen { .tela { text-align: right } }
"""
BODY = """<div class="titulo">O cais</div>
<p>Um <i>texto</i> <span class="versal">comum</span> e <span class="branco">claro</span>, <span class="cinza">azulado</span>.<a class="nota" href="n.xhtml#n1">1</a></p>
<div class="lista"><a class="num" href="n.xhtml#n2">1.1</a> <a href="n.xhtml#n2">Mapas</a> <a href="http://fora.example/x">fora</a></div>
<p class="forte" id="um">Forte.</p><p class="recuo">Recuado<br/>em baixo<br/><br/>e mais.</p>
<ol start="3"><li>Três</li><li><p>Quatro</p></li></ol><ul style="list-style: none"><li>Nada</li></ul><hr/>
<p>H<sub>2</sub>O<sup style="vertical-align: baseline">2</sup><i class="alto">3</i><i class="topo">4</i><i class="grande">5</i><i class="solto">6</i><i class="empurrado">7</i></p><p>\xa0</p><p class="tela" style="font-size: 45%">Fim. <a href="n.xhtml">Notas</a></p>"""
NOTES = "<p>Antes.</p><p id='n1'>1. Uma nota.</p><p id='n2'>Outra.</p>"


class TestLooks(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.file = Path(folder.name) / "livro.epub"
        plain = zipfile.ZipFile(io.BytesIO(files.epub({"c": BODY, "n": NOTES})))
        with zipfile.ZipFile(self.file, "w") as z:
            for name in plain.namelist():
                z.writestr(name, plain.read(name).replace(b"<title>x</title>", b'<title>x</title><link rel="stylesheet" href="s/livro.css"/>'))
            z.writestr("O/s/livro.css", CSS)
            z.writestr("O/s/mais.css", ".titulo { color: #800000; font-style: normal }")
        self.pages = epub.read_epub(self.file)["pages"]
        self.text = self.pages[0].text
        self.look = looks.of(self.file, self.pages)[1]["look"]

    def line(self, words):
        at = self.text.index(words)
        return next(self.look["kinds"][k] for start, k in reversed(self.look["lines"]) if start <= at)

    def run_of(self, words):
        at = self.text.index(words)
        return next((self.look["kinds"][k] for start, end, k in self.look["runs"] if start <= at < end), {})

    def test_the_paragraphs(self):
        self.assertEqual([s for s, _ in self.look["lines"]], [0] + [i + 1 for i, c in enumerate(self.text) if c == "\n"])
        self.assertEqual(self.line("O cais"), {"size": 2.0, "align": "center", "gap": 3.0})  # the size of the text of the book is 1
        self.assertEqual(self.line("Um texto"), {"align": "justify", "indent": 1.5})
        self.assertEqual(self.line("Recuado"), {"align": "justify", "indent": -2.0, "left": 4.0, "right": 4.0, "gap": 1.0})  # a tenth of the width, over 0.9
        self.assertEqual(self.line("Três"), {"left": 2.5, "gap": 2.0, "item": "3."})
        self.assertEqual(self.line("Quatro")["item"], "4.")
        self.assertNotIn("item", self.line("Nada"))
        self.assertTrue(self.line("H2O")["rule"])
        last = self.line("Fim.")
        self.assertEqual((last["align"], last["size"]), ("right", 0.6))  # what could not be read is made larger
        self.assertGreater(last["gap"], 1)  # the empty paragraph

    def test_the_text(self):
        self.assertEqual(self.run_of("O cais"), {"italic": True, "color": "#800000"})
        self.assertEqual(self.run_of("texto"), {"italic": True})
        self.assertEqual(self.run_of("comum"), {"caps": True, "space": 0.1})
        self.assertEqual(self.run_of("claro"), {})  # white could not be seen
        self.assertEqual(self.run_of("azulado"), {"color": "#5a5ac8"})
        self.assertEqual(self.run_of("Forte"), {"bold": True})
        self.assertEqual(self.run_of("1.1"), {"bold": True, "color": "#7d756e"})
        self.assertEqual(self.run_of("Mapas"), {})  # the book does not want its links to be seen
        self.assertEqual(self.run_of("Notas"), {"color": looks.LINK, "under": True})
        ups = [self.run_of(self.text[at:]).get("up") for at in range(self.text.index("H2O2"), self.text.index("H2O2") + 9)]
        self.assertEqual(ups, [None, "sub", None, "sup", "sup", "sup", None, "sup", None])

    def test_the_links_and_the_lines_inside_a_paragraph(self):
        notes = self.pages[1].text
        self.assertEqual([(self.text[a:b], page, notes[at:at + 5]) for a, b, page, at in self.look["links"]], [("1.1", 2, "Outra"), ("Mapas", 2, "Outra"), ("Notas", 2, "Antes")])  # not the number of the note
        self.assertEqual([self.text[at:at + 2] for at in self.look["breaks"]], ["em", "e ", "e "])

    def test_nothing_is_said_of_a_text_that_is_another(self):
        self.pages[0].text += "!"
        self.assertEqual(list(looks.of(self.file, self.pages)), [2])
        self.file.write_bytes(b"not an EPUB")
        self.assertEqual(looks.of(self.file, self.pages), {})

    def test_a_sheet_with_mistakes_is_read_as_far_as_it_goes(self):
        rules = looks.rules_of("p { color: red; ; margin } a:hover, b { x: 1 } } q[a] { y: 2 } i { font-style: normal")
        self.assertEqual([(r.chain[0][1].tag, r.said) for r in rules], [("p", [("color", "red", False)]), ("b", [("x", "1", False)])])


if __name__ == "__main__":
    unittest.main()
