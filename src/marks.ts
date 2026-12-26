import { addressOf, pageOfAddress, placeOfAddress, placeOfText } from './address';
import type { Mark, Page } from './book';
import { Move, movedTags } from './edits';
import { tr } from './lang';
import type { Change, Saved, There } from './states';
import { equalIn } from './states';
import { Range, markerOf, onPage } from './text';

/** The colours of Zotero, in its order. */
export const COLORS: [color: string, name: string][] = [
  ['#ffd400', tr`amarelo`], ['#ff6666', tr`vermelho`], ['#5fb236', tr`verde`], ['#2ea8e5', tr`azul`], ['#a28ae5', tr`roxo`], ['#e56eee', tr`magenta`], ['#f19837', tr`laranja`], ['#aaaaaa', tr`cinza`],
];
export type Kind = 'highlight' | 'underline';
const TEXT = ['highlight', 'underline'];
export const onText = (m: Mark) => TEXT.includes(m.kind);

type Stretch = [start: number, end: number];
type Box = [x0: number, y0: number, x1: number, y1: number];

function without([start, end]: Stretch, holes: Stretch[]): Stretch[] {
  const kept: Stretch[] = [];
  for (const [a, b] of holes.sort((x, y) => x[0] - y[0])) {
    if (a >= end || b <= start) continue;
    if (a > start) kept.push([start, a]);
    start = Math.max(start, b);
  }
  return start < end ? [...kept, [start, end]] : kept;
}

/**
 * What a passage takes of a page: the text goes around the notes, unless the passage begins or ends in them, and one that goes on to the next
 * page leaves out the running heads. The rules are those of `flow`, in `pages.py` of Cotejo. A package of `FORMAT` 1 does not say where the heads are.
 */
export function piecesOf(page: Page, range: Range): Stretch[] {
  if (!onPage(range, page)) return [];
  const [start, end] = range;
  let [low, high] = page.layout?.body ?? [0, page.text.length];
  if (page.page_num === start[0]) low = start[1];
  if (page.page_num === end[0] && (end[1] < high || start[0] === end[0])) high = end[1];
  if (low >= high) return [];
  const ends = [start, [end[0], end[1] - 1]].filter(([p]) => p === page.page_num).map(([, offset]) => offset);
  const holes = page.layout?.holes ?? page.notes.flatMap((n) => n.parts).map((p) => onPage(p, page)).filter((p) => p !== null);
  return without([low, high], holes.filter(([a, b]) => !ends.some((at) => a <= at && at < b))).filter((p) => page.text.slice(...p).trim());
}

/** The boxes of a passage, one per line, as `_in_pdf` of Cotejo makes them: a word that is only partly in it is cut. */
export function boxesIn(page: Page, range: Range): Box[] {
  const lines: Box[] = [];
  for (const [a, until] of piecesOf(page, range)) {
    const b = /[^\n][-\xad]/.test(page.text.slice(until - 1, until + 1)) ? until + 1 : until; // the hyphen that splits a word goes with it
    for (const [start, end, x0, y0, x1, y1] of page.words) {
      if (end <= a || start >= b) continue;
      const letter = (x1 - x0) / (end - start);
      const [left, right] = [x0 + letter * Math.max(0, a - start), x0 + letter * Math.min(end - start, b - start)];
      const last = lines.at(-1);
      if (last && Math.min(last[3], y1) - Math.max(last[1], y0) > 0.4 * Math.min(last[3] - last[1], y1 - y0) && left >= last[0]) {
        lines[lines.length - 1] = [last[0], Math.min(last[1], y0), Math.max(last[2], right), Math.max(last[3], y1)];
      } else lines.push([left, y0, right, y1]);
    }
  }
  return lines;
}

const MAX_TEXT = 7500; // characters: Zotero cuts the rest

/** What a passage says, without the numbers that call the notes and with the words split between lines made whole. */
export function textOf(pages: Page[], range: Range): string {
  let said = '';
  for (const page of pages.slice(range[0][0] - 1, range[1][0])) {
    const markers = page.layout?.markers ?? page.notes.map((n) => onPage(markerOf(n), page)).filter((m) => m !== null);
    for (const piece of piecesOf(page, range)) {
      for (const line of page.text.slice(...piece).matchAll(/[^\n]+/g)) {
        const start = piece[0] + line.index;
        const text = without([start, start + line[0].length], markers).map((s) => page.text.slice(...s)).join('');
        if (!text.trim()) continue;
        if (/\xad$/.test(said) || (/\p{Ll}-$/u.test(said) && /^\s*\p{Ll}/u.test(text))) said = said.slice(0, -1);
        else if (said && !/\u2010$/.test(said) && !(/\d[-–]$/.test(said) && /^\s*\d/.test(text))) said += ' ';
        said += text;
      }
    }
  }
  return said.replace(/[\u2010\xad]/g, '-').replace(/\s+/g, ' ').trim();
}

// --------------------------------------------------------------------------- where it is, for Zotero

/** From the page as it is seen to the file. */
function toFile([a, b, c, d, e, f]: number[], [x0, y0, x1, y1]: Box): Box {
  const det = a * d - b * c;
  const at = (x: number, y: number) => [(d * (x - e) - c * (y - f)) / det, (a * (y - f) - b * (x - e)) / det];
  return around(at(x0, y0), at(x1, y1), 1000);
}
const toPage = ([a, b, c, d, e, f]: number[], [x0, y0, x1, y1]: Box): Box => around([x0 * a + y0 * c + e, x0 * b + y0 * d + f], [x1 * a + y1 * c + e, x1 * b + y1 * d + f], 10);
const around = ([x0, y0]: number[], [x1, y1]: number[], by: number) => [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)].map((v) => Math.round(v * by) / by) as Box;

/** Boxes on one page or two as Zotero keeps them, with the place in the reading order. `offset` is where they begin in the text of the first. */
function located(placed: { page: Page; boxes: Box[] }[], offset: number): Pick<Saved, 'label' | 'sort' | 'position'> {
  const [{ page }] = placed;
  const { matrix, width, height, printed_page } = page.layout!;
  const [rects, nextPageRects] = placed.map((p) => p.boxes.map((box) => toFile(p.page.layout!.matrix, box)));
  const tall = Math.abs(matrix[0]) < Math.abs(matrix[1]) ? width : height; // that of the file, before it is turned
  const digits = (n: number, many: number) => String(Math.max(0, Math.trunc(n))).padStart(many, '0');
  return {
    label: printed_page || String(page.page_num),
    sort: [digits(page.page_num - 1, 5), digits(page.text.slice(0, offset).replace(/\s/g, '').length, 6), digits(tall - Math.max(...rects.map((r) => r[3])), 5)].join('|'),
    position: JSON.stringify({ pageIndex: page.page_num - 1, rects, ...(nextPageRects && { nextPageRects }) }),
  };
}

/** Where a highlight is on the pages as they are seen. A drawing has no boxes, and is not shown. */
export function placesOf(pages: Page[], { position, places }: Saved): { page: number; boxes: Box[] }[] {
  if (!position) return places ?? [];
  const { pageIndex, rects = [], nextPageRects = [] } = JSON.parse(position) as { pageIndex?: number; rects?: Box[]; nextPageRects?: Box[] };
  return [rects, nextPageRects].flatMap((boxes, i) => {
    const page = pages[(pageIndex ?? -1) + i];
    return boxes.length && page?.layout ? [{ page: page.page_num, boxes: boxes.map((box) => toPage(page.layout!.matrix, box)) }] : [];
  });
}

/** The page to cite at a place, as `printed_at` of Cotejo says it; in an EPUB that does not tell its pages, chapter and paragraph. */
export function printedAt(page: Page, offset: number): string {
  if (!page.format) return page.layout?.printed_page ?? '';
  const label = page.format.breaks.findLast(([at]) => at <= offset)?.[1] ?? page.layout!.printed_page;
  return label || `“${page.format.title.slice(0, 60) || page.page_num}”, § ${page.text.slice(0, offset).split('\n').length}`;
}

/** The place of a passage of an EPUB as `_in_epub` of Cotejo writes it, or null if it cannot be told. */
function addressed(page: Page, start: number, end: number): Pick<Saved, 'label' | 'sort' | 'position'> | null {
  const found = page.address && addressOf(page.address, page.page_num, page.text, start, end);
  if (!found) return null;
  const label = printedAt(page, start);
  return {
    label: label.includes('§') ? '' : label, sort: found.sort,
    position: JSON.stringify({ type: 'FragmentSelector', conformsTo: 'http://www.idpf.org/epub/linking/cfi/epub-cfi.html', value: found.cfi }),
  };
}

/** Where a highlight is in the text of an EPUB: by its address or, if it leads nowhere, by what it says. */
function stretchOf(pages: Page[], { position, text }: Saved): { page: number; start: number; end: number } | null {
  let cfi = '';
  try { cfi = String(JSON.parse(position || '{}').value ?? ''); } catch { /* it is not of an EPUB */ }
  const page = pages[pageOfAddress(cfi) - 1];
  const found = page && ((page.address && placeOfAddress(page.address, page.text, cfi)) || placeOfText(page.text, text));
  return found ? { page: page.page_num, start: found[0], end: found[1] } : null;
}

/** A highlight over a passage. Null is that this page of an EPUB cannot have any. */
export function newMark(pages: Page[], range: Range, kind: Kind, color: string): Saved | null {
  const placed = pages.slice(range[0][0] - 1, range[1][0]).map((page) => ({ page, boxes: boxesIn(page, range) })).filter((p) => p.boxes.length > 0);
  const about = { kind, color, comment: '', tags: [], text: [...textOf(pages, range)].slice(0, MAX_TEXT).join('') };
  const first = pages[range[0][0] - 1];
  if (first.format) {
    const place = addressed(first, range[0][1], range[1][1]);
    return place && { ...about, ...place };
  }
  if (!placed.length || !placed.every((p) => p.page.layout)) return { ...about, places: placed.map(({ page, boxes }) => ({ page: page.page_num, boxes })) };
  const { page } = placed[0];
  return { ...about, ...located(placed, page.page_num === range[0][0] ? range[0][1] : page.layout!.body[0]) };
}

// --------------------------------------------------------------------------- the highlights of the package or of Zotero, and what was done to them here

/** A key as those of Zotero; the others were made here from what a highlight says, when the packages did not have it. */
export const ofZotero = (key: string) => /^[A-Z0-9]{8}$/.test(key);

/** The keys of the highlights of a package of `FORMAT` 1, which did not have those of Zotero: what each says and where, as the number that Cotejo gives it changes when it synchronises. */
function oldKeys(pages: { page_num: number; highlights: Omit<Mark, 'key'>[] }[]): Map<number, string> {
  const keys = new Map<number, string>(); // one on two pages is a single highlight
  const used = new Set<string>();
  for (const page of pages) for (const m of page.highlights) {
    if (keys.has(m.id)) continue;
    const about = [page.page_num, m.kind, m.text || JSON.stringify(m.boxes)].join('|');
    let key = about;
    for (let n = 2; used.has(key); n++) key = `${about}|${n}`;
    used.add(key);
    keys.set(m.id, key);
  }
  return keys;
}

/** Gives a key to each highlight of a package. */
export function keyed(pages: { page_num: number; highlights: (Omit<Mark, 'key'> & { key?: string })[] }[]): Mark[][] {
  const keys = oldKeys(pages);
  return pages.map((page) => page.highlights.map((m) => ({ ...m, key: m.key ?? keys.get(m.id)! })));
}

/** Changes kept when the package did not have what Zotero needs, now with it. Gives the ones that are different, by the key they had. */
export function completed(pages: Page[], changes: Change[]): Map<string, Change> {
  const byOldKey = new Map<string, Mark>();
  const keys = oldKeys(pages);
  const shown = statesOf(pages);
  for (const page of pages) for (const m of page.highlights) byOldKey.set(keys.get(m.id)!, m);
  const done = new Map<string, Change>();
  for (const c of changes) {
    const mark = ofZotero(c.key) ? null : byOldKey.get(c.key);
    if (c.now?.position || (!c.now && ofZotero(c.key)) || mark === undefined || mark?.embedded) continue;
    const there = mark && shown.get(mark.key)!;
    const seen = there && JSON.stringify(placesOf(pages, there));
    const fill = (s: Saved | null): Saved | null => {
      if (!s || s.position) return s;
      const { places = [], ...about } = s;
      if (there && JSON.stringify(places) === seen) return { ...about, label: there.label, sort: there.sort, position: there.position };
      const placed = places.map(({ page, boxes }) => ({ page: pages[page - 1], boxes }));
      if (!placed.length || !placed.every((p) => p.page?.layout)) return s;
      return { ...about, ...located(placed, under(placed[0].page, placed[0].boxes, s.text).start ?? 0) };
    };
    done.set(c.key, { ...c, key: mark?.key ?? c.key, was: fill(c.was), now: fill(c.now) });
  }
  return done;
}

const LETTERS = '23456789ABCDEFGHIJKLMNPQRSTUVWXYZ';
/** A key as those of Zotero, which the highlight will keep there. */
export function newKey(): string {
  let key = '';
  while (key.length < 8) key += LETTERS[crypto.getRandomValues(new Uint8Array(1))[0] & 63] ?? '';
  return key;
}

/** The highlights as they are on the pages, to be kept. */
export function statesOf(pages: Page[]): Map<string, Saved> {
  const states = new Map<string, Saved>();
  for (const page of pages) for (const { key, kind, color, comment, text, tags, label, sort, position, boxes = [] } of page.highlights) {
    const known = states.get(key);
    if (position) states.set(key, { kind, color, comment, text, tags, label, sort, position });
    else if (known) known.places!.push({ page: page.page_num, boxes });
    else states.set(key, { kind, color, comment, text, tags, places: [{ page: page.page_num, boxes }] });
  }
  return states;
}

/** The interval of the text that is under some boxes, which tells a touch on the highlight. It may begin or end inside a word, as in “rights” of “rights—can”. */
function under(page: Page, boxes: Box[], said: string) {
  const words = page.words.filter(([, , x0, y0, x1, y1]) => boxes.some((b) => Math.min(x1, b[2]) - Math.max(x0, b[0]) > Math.min(4, (x1 - x0) / 2) && b[1] - 1 <= (y0 + y1) / 2 && (y0 + y1) / 2 <= b[3] + 1));
  if (!words.length) return {};
  let [start, end] = [Math.min(...words.map((w) => w[0])), Math.max(...words.map((w) => w[1]))];
  const letters = said.replace(/\s/g, '');
  const text = page.text.slice(start, end);
  const [first, last] = [/^\S*/.exec(text)![0], /\S*$/.exec(text)![0]];
  for (let k = 0; k < first.length; k++) if (letters.startsWith(first.slice(k, k + 6))) { start += k; break; }
  for (let k = 0; k < last.length && end - k > start; k++) if (letters.endsWith(last.slice(0, last.length - k).slice(-6))) { end -= k; break; }
  return { start, end };
}

/** Puts highlights over the pages, in place of those with the same key; null takes one away. One whose passage did not change stays where Cotejo found it. */
function over(pages: Page[], states: Map<string, Saved | null>): Page[] {
  if (!states.size) return pages;
  const shown = statesOf(pages);
  const made = new Map<number, Mark[]>();
  const stays = (key: string) => { const [old, now] = [shown.get(key), states.get(key)]; return !!old && !!now && equalIn('passage', old, now); };
  for (const [key, now] of states) {
    if (!now || stays(key)) continue;
    const { places: _, ...about } = now;
    if (pages[0]?.format) {
      const at = stretchOf(pages, now);
      if (at) made.set(at.page, [...(made.get(at.page) ?? []), { ...about, id: 0, key, start: at.start, end: at.end }]);
      continue;
    }
    for (const { page, boxes } of placesOf(pages, now)) if (pages[page - 1]) made.set(page, [...(made.get(page) ?? []), { ...about, id: 0, key, boxes, ...(TEXT.includes(now.kind) ? under(pages[page - 1], boxes, now.text) : {}) }]);
  }
  return pages.map((page) => {
    const own = made.get(page.page_num) ?? [];
    if (!own.length && !page.highlights.some((m) => states.has(m.key))) return page;
    const others = page.highlights.flatMap((m) => {
      if (!states.has(m.key)) return m;
      if (!stays(m.key)) return [];
      const { kind, color, comment, tags } = states.get(m.key)!;
      return { ...m, kind, color, comment, tags };
    });
    return { ...page, highlights: [...others, ...own] };
  });
}

/** The highlights as Zotero has them, in place of those of the package. If the package is `newer`, those only it has stay: the computer may not have sent them yet. */
export function withZotero(pages: Page[], there: There[], newer: boolean): Page[] {
  const states = new Map(there.map((t) => [t.key, t.trashed ? null : t.state]));
  if (!newer) for (const page of pages) for (const m of page.highlights) if (!m.embedded && !states.has(m.key)) states.set(m.key, null);
  return over(pages, states);
}

/** The highlights with the codes that they will have when Zotero has what was done to the codes. */
export const withMoves = (pages: Page[], moves: Move[]): Page[] => (!moves.length ? pages : pages.map((page) => {
  const highlights = page.highlights.map((m) => { const tags = m.embedded ? m.tags : movedTags(m.tags, moves); return tags === m.tags ? m : { ...m, tags }; });
  return highlights.some((m, i) => m !== page.highlights[i]) ? { ...page, highlights } : page;
}));

/** The highlights with what was done here over them. */
export function withChanges(pages: Page[], changes: Map<string, Change>): Page[] {
  const lost = lostFrom(pages, changes);
  return over(pages, new Map([...changes.values()].filter((c) => !lost.has(c.key)).map((c) => [c.key, c.now])));
}

/** What was changed when the package did not have the keys of Zotero, and is not in it any more. */
export function lostFrom(pages: Page[], changes: Map<string, Change>): Set<string> {
  const there = new Set(pages.flatMap((p) => p.highlights.map((m) => m.key)));
  return new Set([...changes.values()].filter((c) => c.was && !ofZotero(c.key) && !there.has(c.key)).map((c) => c.key));
}

/** The passage of a highlight that is over text, on one page or two. */
export function rangeOfMark(pages: Page[], key: string): Range | null {
  const on = pages.flatMap((page) => page.highlights.filter((m) => m.key === key && onText(m) && m.start != null).map((m) => ({ page: page.page_num, m })));
  return on.length ? [[on[0].page, on[0].m.start!], [on.at(-1)!.page, on.at(-1)!.m.end!]] : null;
}

export const findMark = (pages: Page[], key: string) => {
  for (const page of pages) for (const m of page.highlights) if (m.key === key) return m;
  return null;
};
