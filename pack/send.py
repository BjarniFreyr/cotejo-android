"""Deixa livros no Koofr, para o tablet baixar: `bun run send` lista as obras, `bun run send 4 7` envia, `bun run send atualizar` envia de novo o que mudou, `bun run send tirar 4` apaga de lá.

What the tablet reads is `livros.json`, which says what there is. It is written last, so that it never names what did not arrive.
"""

import hashlib
import http.client
import json
import sys
from io import BytesIO
from pathlib import Path
from typing import Any, Callable, Dict, List

import stacks  # noqa: F401, first: it is what lets `app` be found
from app import db

import bundle
import koofr

INDEX = "livros.json"
FORMAT = 1  # raise it, and what `koofr.ts` accepts, when the reader could no longer understand the list
EDGE = 1 << 20


def id_of(file: Path) -> str:
    """Which book a PDF is, as `idOf` of the reader says it: its size, its beginning and its end."""
    size = file.stat().st_size
    said = hashlib.sha256(f"{size}:".encode())
    with file.open("rb") as f:
        said.update(f.read(EDGE))
        f.seek(max(EDGE, size - EDGE))
        said.update(f.read(EDGE))
    return said.hexdigest()[:24]


def _content(data: Dict[str, Any]) -> str:
    """What a package has, whenever it was made."""
    return hashlib.sha256(json.dumps({**data, "made": ""}, ensure_ascii=False, sort_keys=True).encode()).hexdigest()


class Shelf:
    """What is in Koofr for the tablet."""

    def __init__(self, k: koofr.Koofr):
        self.koofr = k
        there = {f["name"]: f["size"] for f in k.files()}
        said = json.loads(k.part(INDEX, 0, there[INDEX])[0]) if INDEX in there else {"format": FORMAT, "books": []}
        if said["format"] != FORMAT:
            raise koofr.Problem("A lista de livros do Koofr é de outra versão deste programa.")
        # The user may have deleted some of them there.
        self.books: List[Dict[str, Any]] = [b for b in said["books"] if all(there.get(b[k]["name"]) == b[k]["size"] for k in ("pdf", "package"))]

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

    def send(self, data: Dict[str, Any], file: Path, say: Callable[[str], None] = print) -> bool:
        """Leaves a book there, only with what is not there yet. False is that nothing had changed."""
        title, book, content = data["work"]["title"], id_of(file), _content(data)
        old = next((b for b in self.books if b["id"] == book), None)
        if old and old["content"] == content:
            say(f"“{title}”: já está no Koofr, sem mudanças.")
            return False
        name = old["pdf"]["name"].removesuffix(".pdf") if old else f"{bundle.named(data)} [{book[:6]}]"
        pdf = old and old["pdf"]
        if not pdf:
            size, told = file.stat().st_size, [0]

            def progress(sent: int) -> None:
                if size > 20 << 20 and sent * 4 // size > told[0]:
                    told[0] = sent * 4 // size
                    say(f"  {told[0] * 25}%")

            say(f"“{title}”: enviando o PDF, de {size / 2**20:.1f} MB…")
            with file.open("rb") as f:
                md5 = hashlib.file_digest(f, "md5").hexdigest()
                f.seek(0)
                pdf = self._put(f"{name}.pdf", f, size, md5, progress)
        package = bundle.packed(data)
        say(f"“{title}”: enviando o pacote, de {len(package) / 2**20:.1f} MB…")
        sent = self._put(f"{name}.stacks", BytesIO(package), len(package), hashlib.md5(package).hexdigest())
        entry = {
            "id": book, **{k: data["work"][k] for k in ("title", "authors", "year")}, "attachment": data["file"]["attachment"], "made": data["made"], "content": content,
            "pdf": pdf, "package": {**sent, "sha256": hashlib.sha256(package).hexdigest()},
        }
        # The PDF of a work may have been changed for another: the one that was there goes.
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
                say("Nenhum livro do Stacks está no Koofr.")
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


def main(args: List[str]) -> int:
    if why := bundle.unready():
        print(why)
        return 1
    known = koofr.kept()
    if not known:
        print("Falta a senha de aplicativo do Koofr: rode `bun run koofr 20` primeiro.")
        return 1
    try:
        return run(args, koofr.Koofr(*known))
    except (koofr.Problem, OSError, http.client.HTTPException) as e:
        print(e if isinstance(e, koofr.Problem) else f"A conexão com o Koofr caiu: {e!r}")
        return 1


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main(sys.argv[1:]))
