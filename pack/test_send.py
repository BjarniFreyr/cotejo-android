"""The books in Koofr, with an invented work of the tests of Stacks and the Koofr of `test_koofr.py`."""

import gzip
import hashlib
import json
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path

import stacks  # noqa: F401, first: it is what lets the others be found
from tests import corpus, files  # before `app`, as it says where the database is
from app import db

import koofr
import send
from test_bundle import become_epub, in_zotero
from test_koofr import Fake
from tests.test_reader import ReaderCase


class TestSend(ReaderCase):
    def setUp(self):
        super().setUp()
        Fake.files, Fake.folders, Fake.parts, Fake.busy = {}, set(), True, 0
        server = ThreadingHTTPServer(("127.0.0.1", 0), Fake)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        change = in_zotero()
        change.start()
        self.addCleanup(change.stop)
        self.koofr = koofr.Koofr("eu@exemplo.org", "segredo é", f"http://127.0.0.1:{server.server_port}")

    def run_(self, *args):
        self.said = []
        return send.run([str(a) for a in args], self.koofr, self.said.append)

    def index(self):
        return json.loads(Fake.files[send.INDEX])["books"]

    def test_a_book_goes_once_and_then_only_what_changed(self):
        self.assertEqual(self.run_(self.id), 0)
        [book] = self.index()
        pdf, package = Fake.files[book["pdf"]["name"]], Fake.files[book["package"]["name"]]
        self.assertEqual((book["title"], book["authors"], book["year"]), ("Os meninos do cais", "Rui Sá", 2001))
        self.assertEqual((pdf[:5], book["pdf"]["size"]), (b"%PDF-", len(pdf)))
        self.assertEqual((len(package), hashlib.sha256(package).hexdigest()), (book["package"]["size"], book["package"]["sha256"]))
        self.assertEqual(json.loads(gzip.decompress(package))["made"], book["made"])

        before = dict(Fake.files)
        self.assertEqual(self.run_("atualizar"), 0)
        self.assertIn("sem mudanças", self.said[0])
        self.assertEqual(Fake.files, before)
        with in_zotero(("ZOTERO01", ["Eva Luz"], "A terra", 2001)):
            self.run_("atualizar")
        self.assertEqual(Fake.files, before, "a work more in Zotero is no reason to send the books again")

        with db.db_session() as conn:
            conn.execute("UPDATE works SET title = 'Outro: título' WHERE id = ?", (self.id,))
        self.run_("atualizar")
        self.assertFalse(any("PDF" in s for s in self.said), self.said)
        self.assertEqual([b["title"] for b in self.index()], ["Outro: título"])
        self.assertEqual(set(Fake.files), set(before))  # with the names they had

        self.run_()
        self.assertIn(f"{self.id:>4}  Outro: título (no Koofr)", self.said)
        self.run_("tirar", self.id)
        self.assertEqual((list(Fake.files), self.index()), ([send.INDEX], []))

    def test_an_epub_goes_as_what_it_is(self):
        become_epub(self)
        self.assertEqual(self.run_(self.id), 0)
        [book] = self.index()
        self.assertTrue(book["pdf"]["name"].endswith(".epub"), book)  # the key is that of the first books, and says which file it is
        self.assertEqual(Fake.files[book["pdf"]["name"]][:2], b"PK")
        self.assertEqual(json.loads(gzip.decompress(Fake.files[book["package"]["name"]]))["format"], send.bundle.FORMAT_EPUB)
        self.assertTrue(any("EPUB" in s for s in self.said) and not any("PDF" in s for s in self.said), self.said)
        self.run_("atualizar")
        self.assertIn("sem mudanças", self.said[0])

    def test_what_the_user_deleted_there_goes_again(self):
        self.run_(self.id)
        del Fake.files[self.index()[0]["pdf"]["name"]]
        self.run_(self.id)
        self.assertTrue(any("PDF" in s for s in self.said), self.said)
        self.assertEqual(len(Fake.files), 3)

    def test_another_pdf_of_the_same_work_takes_the_place_of_the_first(self):
        with db.db_session() as conn:
            data, file = send.bundle.prepare(conn, self.id)
        data["file"]["attachment"] = "ATTACH01"
        with tempfile.TemporaryDirectory() as folder:
            other = Path(folder) / "outro.pdf"
            other.write_bytes(files.book() + b"\n")
            shelf = send.Shelf(self.koofr)
            for f in (file, other):
                shelf.send(data, f, lambda s: None)
            self.assertEqual([b["id"] for b in self.index()], [send.id_of(other)])
        self.assertEqual(len(Fake.files), 3)

    def test_what_stacks_asks_and_is_told(self):
        def ask(*args):
            said = []
            send.program([str(a) for a in args], self.koofr, said.append)
            return said

        [end] = ask("look")
        self.assertEqual(end, {"koofr": [], "tablet": None, "requests": None, "sent": [], "failed": []})
        *going, end = ask("send", self.id, corpus.CAIS)
        self.assertEqual([(s["work"], s["done"], s["total"]) for s in going if not s["part"]], [(self.id, 0, 2), (corpus.CAIS, 1, 2)])
        self.assertEqual(going[1]["part"], 1)
        self.assertEqual((end["sent"], [(f["work"], f["what"]) for f in end["failed"]]), ([self.id], [(corpus.CAIS, "Esta obra não tem arquivo no acervo.")]))
        [book] = end["koofr"]
        self.assertEqual((book["title"], book["size"]), ("Os meninos do cais", self.index()[0]["pdf"]["size"]))
        # As `tell` of the reader writes it.
        told = {"format": 1, "at": "2026-03-01T00:00:00Z", "books": [{"id": book["id"], "title": "x", "attachment": "", "size": book["size"], "made": book["made"]}]}
        Fake.files[send.TABLET] = json.dumps(told).encode()
        asked = {"format": 1, "at": "2026-03-01T00:00:00Z", "requests": [{"id": "ASKED1"}]}
        Fake.files[send.REQUESTS] = json.dumps(asked).encode()
        self.assertEqual([ask("look")[-1][k] for k in ("tablet", "requests")], [told, asked])
        self.assertEqual(ask("update")[-1]["sent"], [])
        self.assertEqual(ask("remove", self.id)[-1]["koofr"], [])
        self.assertEqual(ask("remove", self.id)[-1]["failed"][0]["what"], "Esta obra não está no Koofr.")
        said = []
        send.program(["look"], None, said.append)
        self.assertEqual(said, [{"unknown": True}])

    def test_what_cannot_go_is_explained(self):
        self.assertEqual(self.run_(corpus.CAIS), 1)
        self.assertIn("não tem arquivo", self.said[0])
        self.assertEqual(self.run_("tirar", self.id), 1)
        self.assertEqual(self.run_("4,7"), 1)

    def test_a_book_has_the_name_that_the_reader_gives_it(self):
        # The same bytes and the same answer are in `tests/koofr.test.ts`.
        with tempfile.TemporaryDirectory() as folder:
            file = Path(folder) / "x.pdf"
            said = []
            for size in (1000, 1500000, 3000000):
                file.write_bytes((bytes(range(251)) * (size // 251 + 1))[:size])
                said.append(send.id_of(file))
        self.assertEqual(said, IDS)


IDS = ["d510b2e76b2c8f2b25240d57", "1c65ab76e0c7c3d4bce97f0a", "0a4e44d8ef0e36c82b71a860"]


if __name__ == "__main__":
    unittest.main()
