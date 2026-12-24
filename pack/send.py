"""Deixa livros no Koofr, para o tablet baixar: `bun run send` lista as obras, `bun run send 4 7` envia, `bun run send atualizar` envia de novo o que mudou, `bun run send tirar 4` apaga de lá.

What the tablet reads is `livros.json`, which says what there is. It is written last, so that it never names what did not arrive.
Each device of the user, a tablet or a phone, writes `tablet-<number>.json`, which says what it has, and `pedidos-<number>.json`, what the user said
there of the citations. Before there could be two, it was `tablet.json` and `pedidos.json`, which are still read. Cotejo is given all of them as one.
What the list calls `pdf` is the file of the book, which may be an EPUB: then the package has a `FORMAT` that an old reader refuses.

Cotejo runs this too, with `--program` first: see `program`.
"""

import gzip
import hashlib
import http.client
import json
import re
import sys
from io import BytesIO
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

import cotejo  # noqa: F401, first: it is what lets `app` be found
from app import db

import bundle
import koofr

INDEX, TABLET, REQUESTS = "livros.json", "tablet", "pedidos"
FORMAT = 1  # raise it, and what `koofr.ts` accepts, when the reader could no longer understand the list
EDGE = 1 << 20
COUNTED = "2:"  # begins what `_content` gives: raise it when it changes how it counts


def id_of(file: Path) -> str:
    """Which book a file is, as `idOf` of the reader says it: its size, its beginning and its end."""
    size = file.stat().st_size
    said = hashlib.sha256(f"{size}:".encode())
    with file.open("rb") as f:
        said.update(f.read(EDGE))
        f.seek(max(EDGE, size - EDGE))
        said.update(f.read(EDGE))
    return said.hexdigest()[:24]


def _content(data: Dict[str, Any]) -> str:
    """
    What a package has for who reads it, whenever it was made. A work more in Zotero is no reason to send all the books again, nor is a new reading
    that found the same: it changes the numbers that the database gives to notes and citations, and with them the order of the citations of a page.
    """
    def said(what: Any) -> str:
        return json.dumps(what, ensure_ascii=False, sort_keys=True)

    note = {n["id"]: at for at, n in enumerate(data["notes"])}
    same = {
        **data, "made": "", "reading": 0, "library": bool(data.get("library")),
        "pages": [{**p, "highlights": [{**h, "id": 0} for h in p["highlights"]]} for p in data["pages"]],
        "notes": [{**n, "id": 0} for n in data["notes"]],
        "citations": sorted(said({**c, "id": 0, "document_id": 0, "note_id": note.get(c["note_id"])}) for c in data["citations"]),
    }
    return COUNTED + hashlib.sha256(said(same).encode()).hexdigest()


def _devices(said: List[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """What the devices have, as if they were one. Of a book that is in two, the older package counts: one of them has yet to bring the newer."""
    if any(s.get("moved") for s in said):  # who wrote the file that was for all has one of its own now, and does not change that one any more
        said = [s for s in said if "moved" in s]
    books: Dict[str, Dict[str, Any]] = {}
    for b in (b for s in said for b in s["books"]):
        if b["id"] not in books or b["made"] < books[b["id"]]["made"]:
            books[b["id"]] = b
    return {"format": FORMAT, "at": max(s["at"] for s in said), "books": list(books.values())} if said else None


def _asked(said: List[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """What the user asked in all the devices. The same request may be in two files, and once taken back it is never asked again: that is what counts."""
    requests: Dict[str, Dict[str, Any]] = {}
    for r in (r for s in said for r in s["requests"]):
        if r["id"] not in requests or r.get("withdrawn"):
            requests[r["id"]] = r
    return {"format": FORMAT, "at": max(s["at"] for s in said), "requests": list(requests.values())} if said else None


class Shelf:
    """What is in Koofr for the tablet."""

    def __init__(self, k: koofr.Koofr):
        self.koofr = k
        self.progress: Callable[[float], None] = lambda part: None  # how much of the book went, from 0 to 1
        there = {f["name"]: f["size"] for f in k.files()}
        said = json.loads(k.part(INDEX, 0, there[INDEX])[0]) if INDEX in there else {"format": FORMAT, "books": []}
        if said["format"] != FORMAT:
            raise koofr.Problem("A lista de livros do Koofr é de outra versão deste programa.")
        # The user may have deleted some of them there.
        self.tablet, self.requests = _devices(self._told(TABLET, there)), _asked(self._told(REQUESTS, there))
        self.books: List[Dict[str, Any]] = [b for b in said["books"] if all(there.get(b[k]["name"]) == b[k]["size"] for k in ("pdf", "package"))]

    def _told(self, kind: str, there: Dict[str, int]) -> List[Dict[str, Any]]:
        """What each device wrote."""
        names = sorted(name for name, size in there.items() if size and re.fullmatch(rf"{kind}(-[0-9a-f]{{8}})?\.json", name))
        said = [json.loads(self.koofr.part(name, 0, there[name])[0]) for name in names]
        if any(s.get("format") != FORMAT for s in said):
            raise koofr.Problem("O leitor do tablet é de outra versão. Atualize-o, ou este programa.")
        return said

    def _save(self) -> None:
        said = json.dumps({"format": FORMAT, "books": self.books}, ensure_ascii=False).encode()
        self.koofr.send(INDEX, BytesIO(said), len(said))
        if self.koofr.part(INDEX, 0, len(said))[0] != said:
            raise koofr.Problem("A lista de livros não chegou inteira ao Koofr. Tente de novo.")

    def _put(self, name: str, file: Any, size: int, md5: str, progress: Callable[[int], None] = lambda sent: None) -> Dict[str, Any]:
        self.koofr.send(name, file, size, progress)
        there = next((f for f in self.koofr.files() if f["name"] == name), {})
        if there.get("size") != size or there.get("hash", md5) != md5:
            raise koofr.Problem(f"“{name}” não chegou inteiro ao Koofr. Tente de novo.")
        return {"name": name, "size": size}

    def _same(self, old: Dict[str, Any], content: str) -> bool:
        """Whether a book of the list has this content. One that was counted in another way is counted again, by its package, and the list keeps it."""
        if not old["content"].startswith(COUNTED):
            package = self.koofr.part(old["package"]["name"], 0, old["package"]["size"])[0]
            old["content"] = _content(json.loads(gzip.decompress(package)))
            if old["content"] == content:  # if not, the list is written when the new one arrives
                self._save()
        return old["content"] == content

    def send(self, data: Dict[str, Any], file: Path, say: Callable[[str], None] = print) -> bool:
        """Leaves a book there, only with what is not there yet. False is that nothing had changed."""
        title, book, content = data["work"]["title"], id_of(file), _content(data)
        old = next((b for b in self.books if b["id"] == book), None)
        if old and self._same(old, content):
            say(f"“{title}”: já está no Koofr, sem mudanças.")
            return False
        kind = bundle.kind_of(data)
        suffix = f".{kind.lower()}"
        name = old["pdf"]["name"].removesuffix(suffix) if old else f"{bundle.named(data)} [{book[:6]}]"
        pdf = old and old["pdf"]
        if not pdf:
            size, told = file.stat().st_size, [0]

            def progress(sent: int) -> None:
                self.progress(sent / size)
                if size > 20 << 20 and sent * 4 // size > told[0]:
                    told[0] = sent * 4 // size
                    say(f"  {told[0] * 25}%")

            say(f"“{title}”: enviando o {kind}, de {size / 2**20:.1f} MB…")
            with file.open("rb") as f:
                md5 = hashlib.file_digest(f, "md5").hexdigest()
                f.seek(0)
                pdf = self._put(f"{name}{suffix}", f, size, md5, progress)
        package = bundle.packed(data)
        say(f"“{title}”: enviando o pacote, de {len(package) / 2**20:.1f} MB…")
        sent = self._put(f"{name}.stacks", BytesIO(package), len(package), hashlib.md5(package).hexdigest())
        entry = {
            "id": book, **{k: data["work"][k] for k in ("title", "authors", "year")}, "attachment": data["file"]["attachment"], "made": data["made"], "content": content,
            "pdf": pdf, "package": {**sent, "sha256": hashlib.sha256(package).hexdigest()},
        }
        # The file of a work may have been changed for another: the one that was there goes.
        before = [b for b in self.books if b["id"] != book and b["attachment"] and b["attachment"] == entry["attachment"]]
        self.books = [b for b in self.books if b["id"] != book and b not in before] + [entry]
        self._save()
        self._delete(before)
        return True

    def take_away(self, book: str) -> None:
        gone = [b for b in self.books if b["id"] == book]
        self.books = [b for b in self.books if b["id"] != book]
        self._save()
        self._delete(gone)

    def _delete(self, books: List[Dict[str, Any]]) -> None:
        for b in books:
            for kind in ("pdf", "package"):
                self.koofr.remove(b[kind]["name"])


def run(args: List[str], k: koofr.Koofr, say: Callable[[str], None] = print) -> int:
    shelf = Shelf(k)
    here = {b["id"]: b for b in shelf.books}
    with db.db_session() as conn:
        if not args or args == ["atualizar"]:
            sent = []
            for r in bundle.works(conn):
                try:
                    file = bundle.main_file(conn, r["id"])
                    there = file is not None and id_of(file) in here
                    if args and there:
                        sent.append(shelf.send(*bundle.prepare(conn, r["id"]), say))
                except ValueError as e:
                    say(f"“{r['title']}”: {e}")
                    continue
                if not args:
                    say(f"{r['id']:>4}  {r['title']}{' (no Koofr)' if there else ''}")
            if args and not sent:
                say("Nenhum livro do Cotejo está no Koofr.")
            return 0
        away = args[0] == "tirar"
        numbers = args[1:] if away else args
        if not numbers or not all(n.isdigit() for n in numbers):
            say("Use `bun run send`, `bun run send 4 7`, `bun run send atualizar` ou `bun run send tirar 4`.")
            return 1
        failed = 0
        for n in numbers:
            try:
                if away:
                    file = bundle.main_file(conn, int(n))
                    book = here.get(id_of(file)) if file else None
                    if not book:
                        raise ValueError(f"A obra {n} não está no Koofr.")
                    shelf.take_away(book["id"])
                    say(f"“{book['title']}” saiu do Koofr. No tablet, ele fica.")
                elif shelf.send(*bundle.prepare(conn, int(n)), say):
                    say("  Pronto: o tablet já pode baixar.")
            except ValueError as e:
                say(str(e))
                failed = 1
    return failed


def _numbers(conn: Any, action: str, args: List[str], here: Dict[str, Any]) -> List[int]:
    if action != "update":
        return [int(a) for a in args]
    files = {r["id"]: bundle.main_file(conn, r["id"]) for r in bundle.works(conn)}
    return [n for n, file in files.items() if file and id_of(file) in here]


def program(args: List[str], k: Optional[koofr.Koofr], out: Callable[[Dict[str, Any]], None]) -> None:
    """For Cotejo: `look`, `send 4 7`, `update` or `remove 4`, and each thing said is a line of JSON.

    While it works, `{work, title, done, total, part}`. At the end, `{koofr, tablet, requests, sent, failed}`: what is in Koofr, what the tablet
    said that it has, what the user asked there (both None if it never said), the works that went and those that did not, with the reason. When nothing could be done, `{error}`; without a
    password, `{unknown: true}`.
    """
    if not k:
        return out({"unknown": True})
    shelf = Shelf(k)
    action, sent, failed = args[0], [], []
    if action != "look":
        with db.db_session() as conn:
            here = {b["id"]: b for b in shelf.books}
            numbers = _numbers(conn, action, args[1:], here)
            for done, n in enumerate(numbers):
                row = conn.execute("SELECT title FROM works WHERE id = ?", (n,)).fetchone()
                about = {"work": n, "title": row["title"] if row else "", "done": done, "total": len(numbers)}
                last = [0]

                def progress(part: float) -> None:
                    if int(part * 100) > last[0]:
                        last[0] = int(part * 100)
                        out({**about, "part": part})

                out({**about, "part": 0})
                shelf.progress = progress
                try:
                    if action == "remove":
                        file = bundle.main_file(conn, n)
                        if not file or id_of(file) not in here:
                            raise ValueError("Esta obra não está no Koofr.")
                        shelf.take_away(id_of(file))
                        sent.append(n)
                    elif shelf.send(*bundle.prepare(conn, n), lambda said: None):
                        sent.append(n)
                except ValueError as e:
                    failed.append({**about, "what": str(e)})
    books = [{**{k: b[k] for k in ("id", "title", "attachment", "made")}, "size": b["pdf"]["size"], "bytes": b["pdf"]["size"] + b["package"]["size"]} for b in shelf.books]
    out({"koofr": books, "tablet": shelf.tablet, "requests": shelf.requests, "sent": sent, "failed": failed})


def main(args: List[str]) -> int:
    if args[:1] == ["--program"]:
        def out(said: Dict[str, Any]) -> None:
            print(json.dumps(said, ensure_ascii=False), flush=True)
        try:
            if why := bundle.unready():
                raise koofr.Problem(why)
            program(args[1:], koofr.opened(), out)
        except (koofr.Problem, OSError, http.client.HTTPException) as e:
            out({"error": str(e) if isinstance(e, koofr.Problem) else f"A conexão com o Koofr caiu: {e!r}"})
        return 0
    if why := bundle.unready():
        print(why)
        return 1
    try:
        k = koofr.opened()
        if not k:
            print("Falta a senha de aplicativo do Koofr: rode `bun run koofr 20` primeiro.")
            return 1
        return run(args, k)
    except (koofr.Problem, OSError, http.client.HTTPException) as e:
        print(e if isinstance(e, koofr.Problem) else f"A conexão com o Koofr caiu: {e!r}")
        return 1


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main(sys.argv[1:]))
