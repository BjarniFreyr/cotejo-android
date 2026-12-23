"""Prepara os livros que vão para o tablet pelo cabo: `bun run pack` lista as obras do Stacks, `bun run pack 4` prepara a de número 4.

The package and a copy of the PDF or EPUB go to `livros`, which Git ignores: the books are copyrighted, and the packages have the user's notes.
"""

import shutil
import sys

import stacks  # first: it is what lets `app` be found
from app import db

import bundle

FOLDER = stacks.HERE / "livros"


def main() -> int:
    if why := bundle.unready():
        print(why)
        return 1
    with db.db_session() as conn:
        if len(sys.argv) != 2 or not sys.argv[1].isdigit():
            for r in bundle.works(conn):
                print(f"{r['id']:>4}  {r['title']}")
            return 0
        try:
            data, file = bundle.prepare(conn, int(sys.argv[1]))
        except ValueError as e:
            print(e)
            return 1
    FOLDER.mkdir(exist_ok=True)
    name = bundle.named(data)
    package = FOLDER / f"{name}.stacks"
    package.write_bytes(bundle.packed(data))
    book = FOLDER / f"{name}.{bundle.kind_of(data).lower()}"
    shutil.copyfile(file, book)
    print(f"{FOLDER}\n  {book.name} ({file.stat().st_size / 2**20:.1f} MB)\n  {package.name} ({package.stat().st_size / 2**20:.1f} MB): {len(data['citations'])} citações")
    return 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
