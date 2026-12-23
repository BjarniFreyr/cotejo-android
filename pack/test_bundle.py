"""The package of a work, with an invented one. It uses the tests of Stacks, which keep everything in a temporary folder."""

import gzip
import json
import unittest
from types import SimpleNamespace
from unittest import mock

import stacks  # noqa: F401, first: it is what lets the others be found
from tests import corpus, files  # before `app`, as it says where the database is
from app import db

import bundle
from tests.test_citations import footnoted
from tests.test_reader import ReaderCase


def in_zotero(*items):
    """The library of the user stays out of the tests: this one has these works, each a key, the authors, a title and a year."""
    library = SimpleNamespace(items={n: SimpleNamespace(key=k, creators=[(a, "author") for a in authors], title=t, year=y) for n, (k, authors, t, y) in enumerate(items)})
    return mock.patch.object(bundle.zotero, "open_library", return_value=library)


class TestPackage(ReaderCase):
    def setUp(self):
        super().setUp()
        change = in_zotero(("ZOTERO01", ["Eva Luz", "Rui Sá", "Ana Prado"], "A terra", 2001), ("HERE0001", [], "Children at Sea", 1990))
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
            conn.execute("UPDATE works SET zotero_key = 'HERE0001' WHERE id = ?", (corpus.SEA,))
            for asked, outcome in (("ASKED1", "applied"), ("ASKED2", ""), ("ASKED3", "refused")):
                conn.execute("INSERT INTO tablet_requests (id, work_id, outcome, at) VALUES (?, ?, ?, '')", (asked, self.id, outcome))
            data = bundle.bundle(conn, self.id)
            self.assertEqual(data["answered"], ["ASKED1", "ASKED3"])
            self.assertTrue(all("cited_zotero_key" in c for c in data["citations"]))
            works = {w[2]: w for w in data["library"]}
            self.assertEqual(works["A terra"], ["ZOTERO01", "Eva Luz; Rui Sá", "A terra", 2001, 0])
            self.assertEqual((works["Children at Sea"][0], works["Children at Sea"][4]), ("HERE0001", corpus.SEA))
            self.assertEqual(len(works), len(data["library"]), "a work that is in both is there once")
            self.assertNotIn(data["work"]["title"], works)
            # Without Zotero, and with a database that Stacks did not open yet.
            conn.execute("ALTER TABLE tablet_requests RENAME TO away")
            with mock.patch.object(bundle.zotero, "open_library", side_effect=bundle.zotero.ZoteroError("x")):
                data = bundle.bundle(conn, self.id)
            conn.execute("ALTER TABLE away RENAME TO tablet_requests")
            self.assertEqual((data["answered"], [w for w in data["library"] if not w[4]]), ([], []))
            self.assertTrue(data["library"])

    def test_what_cannot_be_packed_is_explained(self):
        with db.db_session() as conn, self.assertRaisesRegex(ValueError, "não tem arquivo"):
            bundle.bundle(conn, corpus.CAIS)


if __name__ == "__main__":
    unittest.main()
