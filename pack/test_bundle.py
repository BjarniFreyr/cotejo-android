"""The package of a work, with an invented one. It uses the tests of Stacks, which keep everything in a temporary folder."""

import gzip
import json
import unittest

import stacks  # noqa: F401, first: it is what lets the others be found
from tests import corpus, files  # before `app`, as it says where the database is
from app import db

import bundle
from tests.test_citations import footnoted
from tests.test_reader import ReaderCase


class TestPackage(ReaderCase):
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

    def test_what_cannot_be_packed_is_explained(self):
        with db.db_session() as conn, self.assertRaisesRegex(ValueError, "não tem arquivo"):
            bundle.bundle(conn, corpus.CAIS)


if __name__ == "__main__":
    unittest.main()
