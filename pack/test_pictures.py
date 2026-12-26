"""Where the pictures of an EPUB are, over an invented one."""

import io
import struct
import tempfile
import unittest
import zipfile
import zlib
from pathlib import Path

import looks
import pictures
from app.services import epub
from tests import files


def png(width: int, height: int) -> bytes:
    """Only as much as says its size."""
    return b"\x89PNG\r\n\x1a\n" + struct.pack(">I4sII", 13, b"IHDR", width, height) + bytes(40)


JPEG = b"\xff\xd8\xff\xe0\x00\x10JFIF" + bytes(11) + b"\xff\xc2\x00\x11\x08" + struct.pack(">HH", 90, 640) + bytes(20)
SVG = b'<?xml version="1.0"?><svg xmlns="x" width="100%" viewBox="0 0 320.4 200"><path/></svg>'
BODY = """<p><img src="i/capa.png" alt="Capa"/></p><p>Primeiro parágrafo.</p>
<div><img src="i/mapa%20do%20arco.jpg" width="320"/></div><p>Um sinal <img src="i/sinal.png"/> na linha, e fim.</p>
<p>Uma grande <img src="i/capa.png"/> no meio.</p><p><img src="i/letra.png" alt="image"/>ra uma vez.</p>
<p><img src="i/nada.png"/><img src="i/ponto.png"/><img src="i/texto.png"/></p><svg><image xlink:href="i/desenho.svg"/></svg>"""
IMAGES = {"capa.png": png(300, 400), "mapa do arco.jpg": JPEG, "sinal.png": png(30, 20), "letra.png": png(40, 40), "ponto.png": png(1, 1), "texto.png": b"not a picture", "desenho.svg": SVG}


class TestPictures(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.file = Path(folder.name) / "livro.epub"
        out = io.BytesIO(files.epub({"c": BODY, "capa": '<div><img src="i/capa.png"/></div>', "n": "<p>Sem nenhuma.</p>"}))
        with zipfile.ZipFile(out, "a") as z:
            for i, (name, data) in enumerate(IMAGES.items()):
                z.writestr(f"O/i/{name}", data, zipfile.ZIP_DEFLATED if i % 2 else zipfile.ZIP_STORED)
        self.file.write_bytes(out.getvalue())
        self.pages = epub.read_epub(self.file)["pages"]
        self.texts = {p.num: p.text for p in self.pages}

    def found(self):
        return {num: page["pictures"] for num, page in looks.of(self.file, self.pages).items() if "pictures" in page}

    def test_each_one_is_where_the_book_has_it(self):
        found = self.found()
        self.assertEqual(sorted(found), [1, 2])
        text = self.texts[1]
        said = [(text[p["at"]:p["at"] + 9], p["width"], p["height"], p.get("inline", False), p.get("alt", "")) for p in found[1]]
        self.assertEqual(said, [
            ("Primeiro ", 300, 400, False, "Capa"),
            ("Um sinal ", 320, 45, False, ""),  # of the height that goes with the width asked for
            (" na linha", 30, 20, True, ""),
            ("ra uma ve", 300, 400, False, ""),  # a large one in a line goes after its paragraph
            ("ra uma ve", 40, 40, True, ""),
            ("", 320, 200, False, ""),
        ])
        self.assertEqual([(p["at"], p["width"]) for p in found[2]], [(0, 300)])

    def test_the_bytes_are_where_it_says(self):
        raw = self.file.read_bytes()
        seen = []
        for p in sum(self.found().values(), []):
            start, length, compressed = p["data"]
            self.assertEqual(raw[start:start + 4], b"PK\x03\x04")
            begin = start + 30 + sum(struct.unpack_from("<HH", raw, start + 26))
            data = raw[begin:begin + length]
            seen.append(zlib.decompress(data, -15) if compressed else data)
        self.assertEqual(set(seen), {IMAGES[n] for n in ("capa.png", "mapa do arco.jpg", "sinal.png", "letra.png", "desenho.svg")})

    def test_a_text_that_is_not_the_one_read_has_none(self):
        self.pages[0].text = "Outro texto."
        self.assertEqual(list(self.found()), [2])
        self.file.write_bytes(b"not an EPUB")
        self.assertEqual(self.found(), {})

    def test_the_size_of_each_kind(self):
        vp8x = b"RIFF\x00\x00\x00\x00WEBPVP8X" + bytes(8) + (799).to_bytes(3, "little") + (599).to_bytes(3, "little")
        self.assertEqual([pictures.size_of(d) for d in (JPEG, SVG, b"GIF89a" + struct.pack("<HH", 7, 9), vp8x, b"", b"\xff\xd8\xff")],
                         [("jpg", 640, 90), ("svg", 320, 200), ("gif", 7, 9), ("webp", 800, 600), None, None])


if __name__ == "__main__":
    unittest.main()
