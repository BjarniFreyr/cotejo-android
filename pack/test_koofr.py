"""The folder in Koofr, with a Koofr of our own: what it answers was taken from its client (github.com/koofr/go-koofrclient) and from rclone."""

import base64
import hashlib
import json
import re
import sys
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
from urllib.parse import parse_qs, urlsplit

import koofr


class Fake(BaseHTTPRequestHandler):
    files, folders, parts, busy = {}, set(), True, 0

    def log_message(self, *_):
        pass

    def say(self, status, body=b"", headers=()):
        if not isinstance(body, bytes):
            body = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", self.headers.get("Origin", "*"))
        for h in headers:
            self.send_header(*h)
        self.end_headers()
        self.wfile.write(body)

    def handle_any(self):
        sent = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        if self.headers["Authorization"] != "Basic " + base64.b64encode("eu@exemplo.org:segredo é".encode()).decode():
            return self.say(401)
        if Fake.busy:
            Fake.busy -= 1
            return self.say(429, b"<html>Too Many Requests</html>")
        url = urlsplit(self.path)
        asked = {k: v[0] for k, v in parse_qs(url.query).items()}
        path, what = asked.get("path"), (self.command, url.path)
        if what == ("GET", "/api/v2.1/mounts"):
            return self.say(200, {"mounts": [{"id": "outro", "isPrimary": False}, {"id": "m1", "isPrimary": True, "spaceTotal": 10240, "spaceUsed": 512}]})
        if what == ("GET", "/api/v2.1/mounts/m1/files/list"):
            if path == "/":
                return self.say(200, {"files": [{"name": f, "type": "dir"} for f in self.folders]})
            return self.say(200, {"files": [{"name": n, "type": "file", "size": len(b), "hash": hashlib.md5(b).hexdigest()} for n, b in self.files.items()]})
        if what == ("POST", "/api/v2.1/mounts/m1/files/folder"):
            self.folders.add(json.loads(sent)["name"])
            return self.say(201)
        if what == ("POST", "/content/api/v2.1/mounts/m1/files/put"):
            edge = re.search("boundary=(.+)", self.headers["Content-Type"])[1].encode()
            self.files[asked["filename"]] = sent.split(b"\r\n\r\n", 1)[1].removesuffix(b"\r\n--" + edge + b"--\r\n")
            return self.say(200, {"name": asked["filename"]})
        name = path.removeprefix(f"/{koofr.FOLDER}/")
        if name not in self.files:
            return self.say(404, {"error": {"code": "NotFound"}})
        if what == ("GET", "/content/api/v2.1/mounts/m1/files/get"):
            if name.endswith(".bin"):  # the real one refuses it, whatever it has inside
                return self.say(403, {"error": {"code": "FileBlocked", "message": "File download restricted due to possible dangerous content"}})
            a, b = map(int, re.fullmatch(r"bytes=(\d+)-(\d+)", self.headers["Range"]).groups())
            return self.say(206, self.files[name][a:b + 1]) if self.parts else self.say(200, self.files[name])
        if what == ("DELETE", "/api/v2.1/mounts/m1/files/remove"):
            del self.files[name]
            return self.say(200, {})
        self.say(405)

    do_GET = do_POST = do_DELETE = handle_any


class TestKoofr(unittest.TestCase):
    def setUp(self):
        Fake.files, Fake.folders, Fake.parts, Fake.busy = {}, set(), True, 0
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Fake)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)
        self.api = f"http://127.0.0.1:{self.server.server_port}"

    def test_the_check_sends_reads_in_parts_and_leaves_nothing(self):
        k = koofr.Koofr("eu@exemplo.org", "segredo é", self.api)
        said = []
        koofr.check(k, 2 * koofr.PART + 5, said.append)
        self.assertEqual(said.count("O Koofr confirma o MD5 do arquivo."), 2)
        self.assertEqual(sum("igual ao que foi (206)" in s for s in said), 2, said)
        self.assertEqual((Fake.files, Fake.folders), ({}, {koofr.FOLDER}))
        Fake.parts = False  # it gives the whole file to who asks for a part
        with self.assertRaisesRegex(koofr.Problem, "não baixa em partes"):
            koofr._there_and_back(k, "a.pdf", b"%PDF-", 2 * koofr.PART, said.append)
        self.assertEqual(Fake.files, {})

    def test_a_file_takes_the_place_of_the_one_with_its_name(self):
        k = koofr.Koofr("eu@exemplo.org", "segredo é", self.api)
        self.assertEqual(k.files(), [])
        for text in (b"um\r\n\r\nlivro\r\n", b"outro"):
            k.send("História & memória.pdf", BytesIO(text), len(text))
        self.assertEqual([(f["name"], f["size"]) for f in k.files()], [("História & memória.pdf", 5)])

    def test_when_it_is_asked_too_much_it_waits(self):
        koofr.WAIT, before = 0, koofr.WAIT
        self.addCleanup(setattr, koofr, "WAIT", before)
        Fake.busy = 3
        self.assertEqual(koofr.Koofr("eu@exemplo.org", "segredo é", self.api).files(), [])
        Fake.busy = 9
        with self.assertRaisesRegex(koofr.Problem, "429"):
            koofr.Koofr("eu@exemplo.org", "segredo é", self.api)

    def test_a_wrong_password_is_explained_and_never_goes_without_https(self):
        with self.assertRaisesRegex(koofr.Problem, "não aceitou"):
            koofr.Koofr("eu@exemplo.org", "outra", self.api)
        with self.assertRaises(ValueError):
            koofr.Koofr("eu@exemplo.org", "segredo é", "http://app.koofr.net")

    @unittest.skipUnless(sys.platform == "win32", "the password is kept by Windows")
    def test_the_password_is_kept_by_windows(self):
        name = "stacks-leitor-teste"
        self.addCleanup(koofr.forget, name)
        koofr.keep("eu@exemplo.org", "segredo é", name)
        self.assertEqual(koofr.kept(name), ("eu@exemplo.org", "segredo é"))
        self.assertTrue(koofr.forget(name))
        self.assertIsNone(koofr.kept(name))


if __name__ == "__main__":
    unittest.main()
