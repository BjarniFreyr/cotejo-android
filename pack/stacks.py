"""Finds Stacks, which is another project, and lets its code be imported. Nothing here changes it: neither its files nor its database."""

import os
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
BACKEND = Path(os.environ.get("STACKS_DIR", HERE.parent / "stacks-referee")) / "backend"

if not (BACKEND / "app" / "db.py").is_file():
    sys.exit(f"Não encontrei o Stacks em {BACKEND.parent}. Diga onde ele está em STACKS_DIR.")
sys.path.insert(1, str(BACKEND))
