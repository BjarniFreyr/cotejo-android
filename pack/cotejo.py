"""Finds Cotejo, which is another project, and lets its code be imported. Nothing here changes it: neither its files nor its database."""

import os
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
BACKEND = Path(os.environ.get("COTEJO_DIR", HERE.parent / "cotejo")) / "backend"

if not (BACKEND / "app" / "db.py").is_file():
    sys.exit(f"Não encontrei o Cotejo em {BACKEND.parent}. Diga onde ele está em COTEJO_DIR.")
sys.path.insert(1, str(BACKEND))
