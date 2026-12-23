import type { Mark, Page } from './book';
import type { Change, Saved } from './store';
import { Range, boxesOf, markerOf, onPage } from './text';

/** The colours of Zotero, in its order. */
export const COLORS: [color: string, name: string][] = [
  ['#ffd400', 'amarelo'], ['#ff6666', 'vermelho'], ['#5fb236', 'verde'], ['#2ea8e5', 'azul'], ['#a28ae5', 'roxo'], ['#e56eee', 'magenta'], ['#f19837', 'laranja'], ['#aaaaaa', 'cinza'],
];
export type Kind = 'highlight' | 'underline';
export const onText = (m: Mark) => m.kind === 'highlight' || m.kind === 'underline';

type Stretch = [start: number, end: number];

function without([start, end]: Stretch, holes: Stretch[]): Stretch[] {
  const kept: Stretch[] = [];
  for (const [a, b] of holes.sort((x, y) => x[0] - y[0])) {
    if (a >= end || b <= start) continue;
    if (a > start) kept.push([start, a]);
    start = b;
  }
  return start < end ? [...kept, [start, end]] : kept;
}

/**
 * What a passage takes of a page: the text goes around the notes, unless the passage begins or ends in them, as `flow` of Stacks does.
 * The running heads stay in a passage that goes on to the next page: the package does not say yet where they are.
 */
export function piecesOf(page: Page, range: Range): Stretch[] {
  const part = onPage(range, page);
  if (!part) return [];
  const ends = [range[0], [range[1][0], range[1][1] - 1]].filter(([p]) => p === page.page_num).map(([, offset]) => offset);
  const notes = page.notes.flatMap((n) => n.parts).map((p) => onPage(p, page)).filter((p) => p !== null);
  return without(part, notes.filter(([a, b]) => !ends.some((at) => a <= at && at < b)));
}

export const boxesIn = (page: Page, range: Range) => piecesOf(page, range).flatMap((p) => boxesOf(page, p));

/** What a passage says, without the numbers that call the notes and with the words split between lines made whole. */
export function textOf(pages: Page[], range: Range): string {
  let said = '';
  for (const page of pages.slice(range[0][0] - 1, range[1][0])) {
    const markers = page.notes.map((n) => onPage(markerOf(n), page)).filter((m) => m !== null);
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

// --------------------------------------------------------------------------- the highlights of the package, and what was done to them here

/**
 * Gives a key to each highlight of a package. Those of Zotero are not in it yet, so the key is what the highlight says and where:
 * the number that Stacks gives it changes when it synchronises.
 */
export function keyed(pages: { page_num: number; highlights: Omit<Mark, 'key'>[] }[]): Mark[][] {
  const keys = new Map<number, string>(); // one on two pages is a single highlight
  const used = new Set<string>();
  return pages.map((page) => page.highlights.map((m) => {
    if (!keys.has(m.id)) {
      const about = [page.page_num, m.kind, m.text || JSON.stringify(m.boxes)].join('|');
      let key = about;
      for (let n = 2; used.has(key); n++) key = `${about}|${n}`;
      used.add(key);
      keys.set(m.id, key);
    }
    return { ...m, key: keys.get(m.id)! };
  }));
}

const LETTERS = '23456789ABCDEFGHIJKLMNPQRSTUVWXYZ';
/** A key as those of Zotero, which the highlight will keep there. */
export function newKey(): string {
  let key = '';
  while (key.length < 8) key += LETTERS[crypto.getRandomValues(new Uint8Array(1))[0] & 63] ?? '';
  return key;
}

export const newMark = (pages: Page[], range: Range, kind: Kind, color: string): Saved => ({
  kind, color, comment: '', tags: [], text: textOf(pages, range),
  places: pages.slice(range[0][0] - 1, range[1][0]).map((page) => ({ page: page.page_num, boxes: boxesIn(page, range) })).filter((p) => p.boxes.length > 0),
});

/** A highlight as it is on the pages, to be kept. */
export function savedOf(pages: Page[], key: string): Saved | null {
  const on = pages.flatMap((page) => page.highlights.filter((m) => m.key === key).map((m) => ({ page: page.page_num, m })));
  if (!on.length) return null;
  const { kind, color, comment, text, tags } = on[0].m;
  return { kind, color, comment, text, tags, places: on.map(({ page, m }) => ({ page, boxes: m.boxes ?? [] })) };
}

/** The interval of the text that is under some boxes, which tells a touch on the highlight. */
function under(page: Page, boxes: Saved['places'][number]['boxes']) {
  const words = page.words.filter(([, , x0, y0, x1, y1]) => boxes.some((b) => b[0] - 1 <= (x0 + x1) / 2 && (x0 + x1) / 2 <= b[2] + 1 && b[1] - 1 <= (y0 + y1) / 2 && (y0 + y1) / 2 <= b[3] + 1));
  return words.length ? { start: Math.min(...words.map((w) => w[0])), end: Math.max(...words.map((w) => w[1])) } : {};
}

/** The pages of the package with what was done here over them. */
export function withChanges(pages: Page[], changes: Map<string, Change>): Page[] {
  const made = new Map<number, Mark[]>();
  const there = new Set(pages.flatMap((p) => p.highlights.map((m) => m.key)));
  // One of the package that now covers another passage is drawn as those made here.
  const moved = ({ was, now }: Change) => !!now && (!was || JSON.stringify(was.places) !== JSON.stringify(now.places));
  for (const change of changes.values()) {
    const { key, now } = change;
    if (!now || !moved(change) || (change.was && !there.has(key))) continue;
    const { places, ...about } = now;
    for (const { page, boxes } of places) if (pages[page - 1]) made.set(page, [...(made.get(page) ?? []), { ...about, id: 0, key, boxes, ...under(pages[page - 1], boxes) }]);
  }
  return pages.map((page) => {
    const own = made.get(page.page_num) ?? [];
    if (!own.length && !page.highlights.some((m) => changes.has(m.key))) return page;
    const others = page.highlights.flatMap((m) => {
      const change = changes.get(m.key);
      if (!change) return m;
      return change.now && !moved(change) ? { ...m, kind: change.now.kind, color: change.now.color, comment: change.now.comment } : [];
    });
    return { ...page, highlights: [...others, ...own] };
  });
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
