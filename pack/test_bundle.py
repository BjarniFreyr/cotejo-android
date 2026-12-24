"""The package of a work, with an invented one. It uses the tests of Cotejo, which keep everything in a temporary folder."""

import gzip
import json
import re
import unittest
from types import SimpleNamespace
from unittest import mock

import cotejo  # noqa: F401, first: it is what lets the others be found
from tests import corpus, files  # before `app`, as it says where the database is
from app import db
from app.services import epub_address

import bundle
from tests.test_citations import footnoted
from tests.test_reader import ReaderCase, saved


def in_zotero(*items):
    """The library of the user stays out of the tests: this one has these works, each a key, the authors, a title and a year."""
    library = SimpleNamespace(items={n: SimpleNamespace(key=k, creators=[(a, "author") for a in authors], title=t, year=y) for n, (k, authors, t, y) in enumerate(items)})
    return mock.patch.object(bundle.zotero, "open_library", return_value=library)


class TestPackage(ReaderCase):
    def setUp(self):
        super().setUp()
        change = in_zotero(("ZOTERO01", ["Eva Luz", "Rui Sá", "Ana Prado"], "A terra", 2001), ("HERE0001", [], "Comedy on Stage", 1990))
        change.start()
        self.addCleanup(change.stop)

    def test_everything_points_at_the_text_it_carries(self):
        self.read_again(files.footnoted_pdf(footnoted()))
        with db.db_session() as conn:
            text, height = conn.execute("SELECT text, height FROM pages WHERE document_id = ? AND page_num = 1", (self.doc,)).fetchone()
            line = text.split("\n")[0]
            conn.execute(
                """INSERT INTO highlights (document_id, zotero_key, kind, text, color, page_num, sort_index, position_json, tags_json)
                   VALUES (?, 'TABLET01', 'highlight', ?, '#ffd400', 1, '0', ?, '["cod: mar"]')""",
                (self.doc, line, json.dumps({"pageIndex": 0, "rects": [[38, height - 54, 510, height - 38]]})),
            )
            conn.execute("UPDATE documents SET zotero_key = 'ATTACH01' WHERE id = ?", (self.doc,))
            data = json.loads(gzip.decompress(bundle.packed(bundle.bundle(conn, self.id))))
            events = conn.execute("SELECT COUNT(*) FROM citation_events WHERE citing_work_id = ?", (self.id,)).fetchone()[0]
        pages = {p["page_num"]: p["text"] for p in data["pages"]}
        self.assertEqual([n["number"] for n in data["notes"]], [str(n) for n in range(1, 25)])
        for n in data["notes"]:
            self.assertEqual(pages[n["marker_page"]][n["marker_start"]:n["marker_end"]], n["number"])
        self.assertTrue(data["citations"])
        self.assertEqual(len(data["citations"]), events)
        self.assertLessEqual({c["note_id"] for c in data["citations"]}, {n["id"] for n in data["notes"]})
        mark = data["pages"][0]["highlights"][0]
        self.assertEqual((pages[1][mark["start"]:mark["end"]], mark["tags"]), (line, ["cod: mar"]))
        # What the tablet needs to change it in Zotero, and to make others.
        self.assertEqual((mark["key"], mark["embedded"], json.loads(mark["position"])["pageIndex"]), ("TABLET01", False, 0))
        self.assertEqual(data["file"]["attachment"], "ATTACH01")
        self.assertTrue(all(len(p["matrix"]) == 6 and p["body"][1] <= len(p["text"]) for p in data["pages"]))
        self.assertIn([data["notes"][0]["marker_start"], data["notes"][0]["marker_end"]], data["pages"][data["notes"][0]["marker_page"] - 1]["markers"])
        self.assertTrue(all(c["origins"][0]["raw"] for c in data["citations"]))

    def test_it_has_the_works_that_may_be_cited_and_what_stacks_dealt_with(self):
        with db.db_session() as conn:
            conn.execute("UPDATE works SET zotero_key = 'HERE0001' WHERE id = ?", (corpus.STAGE,))
            for asked, outcome in (("ASKED1", "applied"), ("ASKED2", ""), ("ASKED3", "refused")):
                conn.execute("INSERT INTO tablet_requests (id, work_id, outcome, at) VALUES (?, ?, ?, '')", (asked, self.id, outcome))
            data = bundle.bundle(conn, self.id)
            self.assertEqual(data["answered"], ["ASKED1", "ASKED3"])
            self.assertTrue(all("cited_zotero_key" in c for c in data["citations"]))
            works = {w[2]: w for w in data["library"]}
            self.assertEqual(works["A terra"], ["ZOTERO01", "Eva Luz; Rui Sá", "A terra", 2001, 0])
            self.assertEqual((works["Comedy on Stage"][0], works["Comedy on Stage"][4]), ("HERE0001", corpus.STAGE))
            self.assertEqual(len(works), len(data["library"]), "a work that is in both is there once")
            self.assertNotIn(data["work"]["title"], works)
            # Without Zotero, and with a database that Cotejo did not open yet.
            conn.execute("ALTER TABLE tablet_requests RENAME TO away")
            with mock.patch.object(bundle.zotero, "open_library", side_effect=bundle.zotero.ZoteroError("x")):
                data = bundle.bundle(conn, self.id)
            conn.execute("ALTER TABLE away RENAME TO tablet_requests")
            self.assertEqual((data["answered"], [w for w in data["library"] if not w[4]]), ([], []))
            self.assertTrue(data["library"])

    def test_what_cannot_be_packed_is_explained(self):
        with db.db_session() as conn, self.assertRaisesRegex(ValueError, "não tem arquivo"):
            bundle.bundle(conn, corpus.PALCO)


def become_epub(case):
    """The work of `case` gets an EPUB in the place of its PDF: `linked_book`, of the tests of Cotejo, which has a chapter with six notes, and the notes."""
    with db.db_session() as conn:
        pdf = bundle.main_file(conn, case.id)
        epub = pdf.with_suffix(".epub")
        pdf.rename(epub)
        case.addCleanup(epub.unlink, missing_ok=True)
        conn.execute("UPDATE documents SET format = 'epub', path = ? WHERE id = ?", (epub.relative_to(db.DATA_DIR).as_posix(), case.doc))
    case.read_again(files.linked_book(page_breaks=True))


class TestEpub(ReaderCase):
    def setUp(self):
        super().setUp()
        change = in_zotero()
        change.start()
        self.addCleanup(change.stop)
        become_epub(self)

    def packed(self):
        with db.db_session() as conn:
            return json.loads(gzip.decompress(bundle.packed(bundle.bundle(conn, self.id))))

    def file(self):
        with db.db_session() as conn:
            return bundle.main_file(conn, self.id)

    def mark(self, key, said, position):
        with db.db_session() as conn:
            conn.execute(
                """INSERT INTO highlights (document_id, zotero_key, kind, text, color, page_num, sort_index, position_json, tags_json)
                   VALUES (?, ?, 'highlight', ?, '#ffd400', 0, '00000|00000000', ?, '[]')""",
                (self.doc, key, said, json.dumps({"type": "FragmentSelector", "value": position})),
            )

    def test_an_epub_has_its_text_and_what_gives_the_places_of_zotero(self):
        self.mark("TABLET01", "segunda cita", "epubcfi(/6/2!/4/6,/4/1:0,/3:5)")
        self.mark("TABLET02", "frase do parágrafo 5", "epubcfi(/6/2!/4/400,/1:0,/1:4)")  # of another edition: it is found by what it says
        data = self.packed()
        self.assertEqual((data["format"], bundle.kind_of(data), len(data["notes"]), len(data["citations"])), (bundle.FORMAT_EPUB, "EPUB", 6, 6))
        chapter = data["pages"][0]
        self.assertNotIn("words", chapter)
        self.assertEqual([[label for _, label in chapter["format"]["breaks"]], [o["offset"] for o in data["outline"]]], [["21", "22", "23", "24", "25", "26"], [0, 0]])
        for n in data["notes"]:
            self.assertEqual(chapter["text"][n["marker_start"]:n["marker_end"]], n["number"])
        self.assertEqual({m["key"]: chapter["text"][m["start"]:m["end"]] for m in chapter["highlights"]}, {"TABLET01": "segunda cita", "TABLET02": "frase do parágrafo 5"})

    def test_the_runs_say_the_same_as_stacks(self):
        file = self.file()
        for page in self.packed()["pages"]:
            text, table = page["text"], page["address"]
            section = epub_address.section(file, page["page_num"])
            self.assertEqual(table["base"], f"/6/{2 * page['page_num']}")
            covered = [i for at, _, _, length in table["runs"] for i in range(at, at + length)]
            self.assertEqual({i for i, c in enumerate(text) if not c.isspace()} - set(covered), set())
            self.assertEqual(covered, sorted(covered))
            for at, node, there, length in table["runs"]:
                for i in (at, at + length - 1):
                    path = table["nodes"][node][0]
                    address = section.address(text, i, i + 1)
                    self.assertTrue(re.sub(r"[(),]", "", address.cfi.split("!")[1]).startswith(path.rsplit("/", 1)[0]), (address.cfi, path))
                    self.assertTrue(address.cfi.endswith(f":{there + i - at + 1})"), (address.cfi, there + i - at))
                    self.assertEqual(int(address.sort_index.split("|")[1]), sum(n for _, n in table["nodes"][:node]) + there + i - at)

    def test_a_chapter_where_a_place_cannot_be_told_has_no_table(self):
        file = self.file()
        text = self.packed()["pages"][0]["text"]
        self.assertIsNotNone(bundle.addresses.table(file, 1, text))
        self.assertIsNone(bundle.addresses.table(file, 1, text.replace("Primeira", "Outra")), "it is not the file that was read")
        self.assertIsNone(bundle.addresses.table(file, 9, text))
        odd = saved(files.epub({"c": "<p>um 𝕏 dois</p>"}), ".epub")
        self.assertIsNone(bundle.addresses.table(odd, 1, "um 𝕏 dois"), "the tablet counts this letter twice")

    def test_it_is_in_the_list_and_without_its_file_it_does_not_go(self):
        with db.db_session() as conn:
            self.assertIn(self.id, [w["id"] for w in bundle.works(conn)])
            with mock.patch.object(bundle, "resolve_document", return_value=None), self.assertRaisesRegex(ValueError, "O EPUB não está"):
                bundle.bundle(conn, self.id)


if __name__ == "__main__":
    unittest.main()
