"""Prepara os livros que vão para o tablet: `bun run pack` lista as obras do Stacks, `bun run pack 4` prepara a de número 4.

The package and a copy of the PDF go to `livros`, which Git ignores: the books are copyrighted, and the packages have the user's notes.
"""

import re
import shutil
import sys

import stacks  # first: it is what lets `app` be found
from app import db
from app.services.documents import resolve_document

import bundle

FOLDER = stacks.HERE / "livros"


def main() -> int:
    if not db.DB_PATH.is_file():
        print(f"Não há acervo em {db.DB_PATH}.")
        return 1
    with db.db_session() as conn:
        if conn.execute("PRAGMA user_version").fetchone()[0] != len(db.MIGRATIONS):
            print("O banco é de outra versão do Stacks. Abra o Stacks uma vez, para ele se atualizar, e tente de novo.")
            return 1
        if len(sys.argv) != 2 or not sys.argv[1].isdigit():
            for r in conn.execute("SELECT w.id, w.title FROM works w JOIN documents d ON d.work_id = w.id AND d.is_main = 1 WHERE d.format = 'pdf' AND d.status = 'read' ORDER BY w.title"):
                print(f"{r['id']:>4}  {r['title']}")
            return 0
        work = int(sys.argv[1])
        try:
            data = bundle.bundle(conn, work)
        except ValueError as e:
            print(e)
            return 1
        file = resolve_document(conn, conn.execute("SELECT * FROM documents WHERE work_id = ? AND is_main = 1", (work,)).fetchone())
    if not file:
        print("O arquivo da obra não está no caminho indicado.")
        return 1
    FOLDER.mkdir(exist_ok=True)
    name = re.sub(r'[<>:"/\\|?*]+', " ", data["work"]["title"])[:60].strip()
    package = FOLDER / f"{name}.stacks"
    package.write_bytes(bundle.packed(data))
    shutil.copyfile(file, FOLDER / f"{name}.pdf")
    print(f"{FOLDER}\n  {name}.pdf ({file.stat().st_size / 2**20:.1f} MB)\n  {package.name} ({package.stat().st_size / 2**20:.1f} MB): {len(data['citations'])} citações")
    return 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
