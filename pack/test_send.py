"""The books in Koofr, with an invented work of the tests of Cotejo and the Koofr of `test_koofr.py`."""

import gzip
import hashlib
import json
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path

import cotejo  # noqa: F401, first: it is what lets the others be found
from tests import corpus, files  # before `app`, as it says where the database is
from app import db
from app.services import tablet_requests

import koofr
import send
from test_bundle import become_epub, in_zotero
from test_koofr import Fake
from tests import test_tablet_requests as asking  # the module, or its tests would run here too
from tests.test_citations import footnoted
from tests.test_reader import ReaderCase


class KoofrCase(ReaderCase):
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

    def look(self):
        said = []
        send.program(["look"], self.koofr, said.append)
        return said[-1]


class TestSend(KoofrCase):
    def run_(self, *args):
        self.said = []
        return send.run([str(a) for a in args], self.koofr, self.said.append)

    def index(self):
        return json.loads(Fake.files[send.INDEX])["books"]

    def test_a_book_goes_once_and_then_only_what_changed(self):
        self.assertEqual(self.run_(self.id), 0)
        [book] = self.index()
        pdf, package = Fake.files[book["pdf"]["name"]], Fake.files[book["package"]["name"]]
        self.assertEqual((book["title"], book["authors"], book["year"]), ("Os maestros do palco", "Rui Sá", 2001))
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

    def test_a_new_reading_that_found_the_same_is_no_change(self):
        self.read_again(files.footnoted_pdf(footnoted()))
        with db.db_session() as conn:  # one that the user reviewed keeps its number, and so comes before the others of its page
            last = conn.execute("SELECT MAX(id) FROM citation_events WHERE citing_work_id = ? AND note_id IS NOT NULL", (self.id,)).fetchone()[0]
            conn.execute("UPDATE citation_events SET review = 'confirmed' WHERE id = ?", (last,))
        self.run_(self.id)
        before = dict(Fake.files)
        with db.db_session() as conn:
            first = send.bundle.bundle(conn, self.id)
        self.read_again()
        with db.db_session() as conn:
            now = send.bundle.bundle(conn, self.id)
        self.assertNotEqual([c["id"] for c in first["citations"]], [c["id"] for c in now["citations"]])
        self.assertNotEqual([n["id"] for n in first["notes"]], [n["id"] for n in now["notes"]])
        self.run_("atualizar")
        self.assertIn("sem mudanças", self.said[0])
        self.assertEqual(Fake.files, before)
        # What the user reads there did change.
        for change in ("UPDATE citation_events SET cited_title = 'Outro' WHERE id = ?", "UPDATE citation_events SET note_id = (SELECT MIN(id) FROM notes) WHERE id = ?"):
            with db.db_session() as conn:
                conn.execute(change, (last,))
            self.run_("atualizar")
            self.assertFalse(any("sem mudanças" in s for s in self.said), self.said)

    def test_a_book_counted_in_the_old_way_is_compared_by_its_package(self):
        self.run_(self.id)
        said = json.loads(Fake.files[send.INDEX])
        [book] = said["books"]
        old = json.dumps({**said, "books": [{**book, "content": "0" * 64}]}).encode()
        Fake.files[send.INDEX] = old
        self.run_("atualizar")
        self.assertIn("sem mudanças", self.said[0])
        self.assertEqual(self.index(), [book])
        Fake.files[send.INDEX] = old
        with db.db_session() as conn:
            conn.execute("UPDATE works SET title = 'Outro' WHERE id = ?", (self.id,))
        self.run_("atualizar")
        self.assertEqual([b["title"] for b in self.index()], ["Outro"])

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
        *going, end = ask("send", self.id, corpus.PALCO)
        self.assertEqual([(s["work"], s["done"], s["total"]) for s in going if not s["part"]], [(self.id, 0, 2), (corpus.PALCO, 1, 2)])
        self.assertEqual(going[1]["part"], 1)
        self.assertEqual((end["sent"], [(f["work"], f["what"]) for f in end["failed"]]), ([self.id], [(corpus.PALCO, "Esta obra não tem arquivo no acervo.")]))
        [book] = end["koofr"]
        self.assertEqual((book["title"], book["size"]), ("Os maestros do palco", self.index()[0]["pdf"]["size"]))
        # As `tell` of the reader writes it.
        told = {"format": 1, "at": "2026-03-01T00:00:00Z", "books": [{"id": book["id"], "title": "x", "attachment": "", "size": book["size"], "made": book["made"]}]}
        Fake.files["tablet.json"] = json.dumps(told).encode()
        asked = {"format": 1, "at": "2026-03-01T00:00:00Z", "requests": [{"id": "ASKED1"}]}
        Fake.files["pedidos.json"] = json.dumps(asked).encode()
        self.assertEqual([ask("look")[-1][k] for k in ("tablet", "requests")], [told, asked])
        self.assertEqual(ask("update")[-1]["sent"], [])
        self.assertEqual(ask("remove", self.id)[-1]["koofr"], [])
        self.assertEqual(ask("remove", self.id)[-1]["failed"][0]["what"], "Esta obra não está no Koofr.")
        said = []
        send.program(["look"], None, said.append)
        self.assertEqual(said, [{"unknown": True}])

    def test_what_cannot_go_is_explained(self):
        self.assertEqual(self.run_(corpus.PALCO), 1)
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


class TestDevices(KoofrCase):
    """A tablet and a phone, each with its files."""

    name, ask = asking.TestRequests.name, asking.TestRequests.ask

    def setUp(self):
        super().setUp()
        self.turn = 0
        with db.db_session() as conn:
            conn.execute("UPDATE documents SET zotero_key = 'ATTACH01' WHERE id = ?", (self.doc,))
            self.rows = {r["cited_author_name"]: dict(r) for r in conn.execute("SELECT * FROM citation_events WHERE citing_work_id = ?", (self.id,))}

    def told(self, name, minute, *books, **more):
        Fake.files[name] = json.dumps({"format": 1, "at": f"2026-03-01T10:{minute:02}:00Z", "books": [{"id": i, "title": i, "attachment": "", "size": 1, "made": made} for i, made in books], **more}).encode()

    def asked(self, name, minute, *requests):
        Fake.files[name] = json.dumps({"format": 1, "at": f"2026-03-01T10:{minute:02}:00Z", "requests": requests}).encode()

    def apply(self):
        said = tablet_requests.understood(self.look()["requests"])
        with db.db_session() as conn:
            done = tablet_requests.apply(conn, said)
        with db.db_session() as conn:
            return done, [(i["id"], i["state"]) for i in tablet_requests.status(conn, said)["items"]], sorted(send.bundle.answered(conn, self.id))

    def books(self):
        said = self.look()["tablet"]
        return said["at"][14:16], {b["id"]: b["made"] for b in said["books"]}

    def test_the_books_of_all_are_told_as_one(self):
        self.told("tablet.json", 1, ("a", "2026-01"), ("gone", "2026-01"))
        self.assertEqual(self.books(), ("01", {"a": "2026-01", "gone": "2026-01"}))
        # A phone that is new, while the tablet did not change its version yet.
        self.told("tablet-0000000f.json", 2, ("a", "2026-02"), ("b", "2026-02"), moved=False)
        self.assertEqual(self.books(), ("02", {"a": "2026-01", "gone": "2026-01", "b": "2026-02"}))
        # The tablet says it in its own file, and what it had said before does not count any more.
        self.told("tablet-0000000a.json", 3, ("a", "2026-03"), moved=True)
        self.assertEqual(self.books(), ("03", {"a": "2026-02", "b": "2026-02"}))
        Fake.files["tablet-notes.json"] = b"something of the user"
        self.assertEqual(self.books()[0], "03")

    def test_what_is_asked_in_each_arrives_and_is_answered(self):
        first, second, third = self.ask("confirm", "Ana Prado"), self.ask("reject", "Bento Lima"), self.ask("confirm", "Carla Nunes")
        self.asked("pedidos.json", 1, first)  # what the tablet wrote before
        self.asked("pedidos-0000000a.json", 2, first, second)
        self.asked("pedidos-0000000f.json", 3, third)
        self.assertEqual(self.apply(), (3, [], [first["id"], second["id"], third["id"]]))
        self.assertEqual((self.cited("Ana Prado")["review"], "Bento Lima" in self.names(), self.cited("Carla Nunes")["review"]), ("confirmed", False, "confirmed"))
        # The package answers all, so each device forgets its own; the old file, which nobody writes any more, asks for nothing.
        self.asked("pedidos-0000000a.json", 4)
        self.asked("pedidos-0000000f.json", 5)
        self.assertEqual(self.apply()[:2], (0, []))

    def test_what_was_taken_back_in_one_is_not_asked_by_a_copy_of_it(self):
        first = self.ask("reject", "Ana Prado")
        self.asked("pedidos-0000000a.json", 2, {**first, "withdrawn": True})
        for name, minute in (("pedidos.json", 1), ("pedidos-0000000f.json", 3)):  # also a newer one, of a phone where a safety copy was put
            self.asked(name, minute, first)
        self.assertEqual(self.apply()[:2], (0, []))
        self.assertIn("Ana Prado", self.names())

    def test_two_that_do_not_agree_wait_for_the_user(self):
        confirm, reject = self.ask("confirm", "Ana Prado"), self.ask("reject", "Ana Prado")
        others = {c["id"]: c["review"] for c in self.work()["citations"] if c["cited_author_name"] != "Ana Prado"}
        self.asked("pedidos-0000000f.json", 1, reject)
        self.asked("pedidos-0000000a.json", 2, confirm)
        self.assertEqual(self.apply(), (1, [(reject["id"], "choose")], [confirm["id"]]))
        self.assertEqual(self.cited("Ana Prado")["review"], "confirmed")
        self.assertEqual({c["id"]: c["review"] for c in self.work()["citations"] if c["cited_author_name"] != "Ana Prado"}, others)

    def test_two_that_agree_are_done_once(self):
        both = [self.ask("confirm", "Ana Prado"), self.ask("confirm", "Ana Prado")]
        for name, request in zip(("pedidos-0000000a.json", "pedidos-0000000f.json"), both):
            self.asked(name, 1, request)
        self.assertEqual(self.apply(), (1, [], [r["id"] for r in both]))
        self.assertEqual([c["review"] for c in self.work()["citations"]].count("confirmed"), 1)


IDS = ["d510b2e76b2c8f2b25240d57", "1c65ab76e0c7c3d4bce97f0a", "0a4e44d8ef0e36c82b71a860"]


if __name__ == "__main__":
    unittest.main()
