"""What the tablet needs to say where a passage of an EPUB is, as Zotero does.

An address counts the nodes of the HTML, in the way of Zotero, which is not that of the standard: `epub_address.py` of Cotejo knows how. The
tablet has only the text of the pages, so it is given what joins the two, made by that same code, and has nothing to count:

  base    the file in the book, as the address begins: `/6/12`
  nodes   every text of the HTML, in order: its path, and how many UTF-16 units it has
  runs    [offset in the page, node, offset in the node, length], the stretches that are equal in both, which have every character that is not
          a space; the offsets in a node are in UTF-16 units

`src/address.ts` of the reader does with it as `address` and `find` do there.
"""

from pathlib import Path
from typing import Any, Dict, List, Optional

import cotejo  # noqa: F401, first: it is what lets `app` be found
from app.services import epub_address


def table(file: Path, num: int, text: str) -> Optional[Dict[str, Any]]:
    """None when no highlight can be made on this page: it has no text, its HTML is broken, or the file is not the one that was read."""
    if any(c > "\uffff" for c in text):
        return None  # an offset there would not be the same in the tablet, which counts these characters twice
    try:
        section = epub_address.section(file, num)
    except epub_address.AddressError:
        return None
    if not section.matches(text):
        return None
    runs: List[List[int]] = []
    last = None
    units: Dict[int, List[int]] = {}
    places = [i for i, c in enumerate(text) if not epub_address.BLANK.match(c)]
    for at, (node, i) in zip(places, section._places):
        if node not in units:  # where each character of the node is, in UTF-16
            seen, units[node] = 0, []
            for c in section._nodes[node].data:
                units[node].append(seen)
                seen += epub_address._utf16(c)
        there = units[node][i]
        if last and last[1] == node and at - last[0] == there - last[2]:
            last[3] = at - last[0] + 1
        else:
            last = [at, node, there, 1]
            runs.append(last)
    return {
        "base": section.base,
        "nodes": [["".join(f"/{s}" for s in epub_address._path(n)), epub_address._utf16(n.data)] for n in section._nodes],
        "runs": runs,
    }
