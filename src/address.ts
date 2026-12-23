// Where a passage of an EPUB is, as Zotero writes it: `epubcfi(/6/12!/4/2/4,/7:267,/7:296)`. The nodes of the HTML were counted by the computer
// (`pack/addresses.py`), and what is done here with them is what `epub_address.py` of Stacks does.

/** What joins the text of a page to the nodes of its HTML: see `pack/addresses.py`. */
export interface Addresses {
  base: string;
  nodes: [path: string, length: number][];
  /** In order, both in the page and in the nodes. None begins or ends in a space, and all that is not a space is in one. */
  runs: [offset: number, node: number, inNode: number, length: number][];
}

const blank = (text: string, at: number) => text[at] === ' ' || text[at] === '\n'; // a page of an EPUB has no others

/** The first of a sorted list for which this is true, or how many there are. */
function firstOf<T>(list: T[], is: (item: T) => boolean): number {
  let [low, high] = [0, list.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (is(list[middle])) high = middle; else low = middle + 1;
  }
  return low;
}

/** The address of `text[start:end]` and its place in the reading order, or null if there is nothing there but spaces. `num` is the page, from 1. */
export function addressOf({ base, nodes, runs }: Addresses, num: number, text: string, start: number, end: number): { cfi: string; sort: string } | null {
  while (start < end && blank(text, start)) start++;
  while (end > start && blank(text, end - 1)) end--;
  if (start >= end) return null;
  const at = (offset: number) => {
    const [from, node, inNode] = runs[firstOf(runs, ([from, , , length]) => from + length > offset)];
    return { node, offset: inNode + offset - from };
  };
  const [first, last] = [at(start), at(end - 1)];
  const [from, to] = [first, last].map(({ node }) => nodes[node][0].split('/').slice(1));
  let shared = 0; // the last step never goes to the part in common
  while (shared < from.length - 1 && shared < to.length - 1 && from[shared] === to[shared]) shared++;
  const steps = (path: string[]) => path.map((s) => `/${s}`).join('');
  const before = nodes.slice(0, first.node).reduce((n, [, length]) => n + length, 0) + first.offset;
  return {
    cfi: `epubcfi(${base}!${steps(from.slice(0, shared))},${steps(from.slice(shared))}:${first.offset},${steps(to.slice(shared))}:${last.offset + 1})`,
    sort: `${String(num - 1).padStart(5, '0')}|${String(before).padStart(8, '0')}`,
  };
}

/** The page of the book where an address is, from 1, or 0 when it does not say. */
export const pageOfAddress = (cfi: string) => Math.trunc(Number(/epubcfi\(\/6\/(\d+)/.exec(cfi)?.[1] ?? 0) / 2);

/** Where an address is in the text of its page: the opposite of `addressOf`. */
export function placeOfAddress({ nodes, runs }: Addresses, text: string, cfi: string): [start: number, end: number] | null {
  const parts = /^epubcfi\([^!]*!([^,]*),([^,]*),([^,]*)\)$/.exec(cfi.replace(/\[[^\]]*\]/g, ''));
  if (!parts) return null;
  const at = (steps: string) => {
    const [path, offset] = steps.split(':');
    return { node: nodes.findIndex(([own]) => own === path), offset: Number(offset || 0) };
  };
  const [from, to] = [at(parts[1] + parts[2]), at(parts[1] + parts[3])];
  if (from.node < 0 || to.node < 0) return null;
  const next = runs[firstOf(runs, ([, node, inNode, length]) => node > from.node || (node === from.node && inNode + length > from.offset))];
  const last = runs[firstOf(runs, ([, node, inNode]) => node > to.node || (node === to.node && inNode >= to.offset)) - 1];
  if (!next || !last) return null;
  let start = next[0] + (next[1] === from.node ? Math.max(0, from.offset - next[2]) : 0);
  let end = last[0] + (last[1] === to.node ? Math.min(last[3], to.offset - last[2]) : last[3]);
  while (start < end && blank(text, start)) start++;
  while (end > start && blank(text, end - 1)) end--;
  return start < end ? [start, end] : null;
}

/** Where a passage is by what it says, for an address that leads nowhere here. The spaces do not count. */
export function placeOfText(text: string, said: string): [start: number, end: number] | null {
  const solid = said.replace(/\s/g, '');
  const at = [...text.matchAll(/\S/g)].map((m) => m.index);
  const found = solid ? at.map((i) => text[i]).join('').indexOf(solid) : -1;
  return found < 0 ? null : [at[found], at[found + solid.length - 1] + 1];
}
