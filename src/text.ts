import type { Citation, Note, PageContent, Place } from './types';

// Places in the text of a page, as in `frontend/src/reader/text.ts` of Stacks: what one finds, the other must find too.

/** Passage, marker and note: the three hues colour-blind readers can tell apart, over white paper. */
export const COLOURS = { passage: '#338ced', marker: '#e76624', note: '#00a888' };

export type Range = [start: Place, end: Place];
/** A point of the page of a PDF, in its own units. */
export type Point = [x: number, y: number];

export const passageOf = (c: Citation): Range | null => (c.start_page ? [[c.start_page, c.start_pos], [c.end_page, c.end_pos]] : null);
export const markerOf = (n: Note): Range | null => (n.marker_page ? [[n.marker_page, n.marker_start], [n.marker_page, n.marker_end]] : null);
export const beginningOf = (n: Note): Place => [n.start_page, n.start_pos];

/** The part of a range that is on one page, or null. */
export function onPage(range: Range | null, page: PageContent): [number, number] | null {
  if (!range || range[0][0] > page.page_num || range[1][0] < page.page_num) return null;
  const a = range[0][0] === page.page_num ? range[0][1] : 0;
  const b = range[1][0] === page.page_num ? range[1][1] : page.text.length;
  return a < b ? [a, b] : null;
}

/** The boxes that cover a stretch of the text of a PDF page, one per line. */
export function boxesOf(page: PageContent, [start, end]: [number, number]) {
  const lines: [number, number, number, number][] = [];
  for (const [a, b, x0, y0, x1, y1] of page.words) {
    if (b <= start || a >= end) continue;
    const last = lines[lines.length - 1];
    if (last && Math.min(y1, last[3]) - Math.max(y0, last[1]) > 0.4 * Math.min(y1 - y0, last[3] - last[1]) && x0 >= last[0] && x0 - last[2] < 40) {
      last[1] = Math.min(last[1], y0);
      last[2] = Math.max(last[2], x1);
      last[3] = Math.max(last[3], y1);
    } else lines.push([x0, y0, x1, y1]);
  }
  return lines;
}

/** The word at a point of the page or, between words, the nearest one, as long as it is close. */
export function wordAt(page: PageContent, x: number, y: number, reach: number) {
  const away = (v: number, a: number, b: number) => (v < a ? a - v : v > b ? v - b : 0);
  let best = null as PageContent['words'][number] | null;
  let distance = reach;
  for (const w of page.words) {
    const d = 3 * away(y, w[3], w[5]) + away(x, w[2], w[4]);
    if (d < distance) [best, distance] = [w, d];
  }
  return best;
}

/** What makes two citations be of the same work. */
export const citedKey = (c: Citation) => (c.cited_work_id ? `#${c.cited_work_id}` : `${c.cited_author_name}|${c.cited_title}|${c.cited_year}`.toLowerCase());

/** The highlights at a place, the shortest first; drawings, images and notes on the page only have boxes. */
export function highlightsAt(page: PageContent, offset: number | null, point?: Point) {
  // A click is on a whole word, and the highlight may begin inside it, as after a quotation mark.
  const word = offset == null ? null : page.words.find((w) => w[0] <= offset && offset < w[1]) ?? [offset, offset + 1];
  const long = (h: PageContent['highlights'][number]) => (h.start != null ? h.end! - h.start : 0);
  return page.highlights
    .filter((h) => (h.start != null ? !!word && h.start < word[1] && word[0] < h.end!
      : !!point && !!h.boxes?.some(([x0, y0, x1, y1]) => x0 - 3 <= point[0] && point[0] <= x1 + 3 && y0 - 3 <= point[1] && point[1] <= y1 + 3)))
    .sort((a, b) => long(a) - long(b));
}

/** What is at a place: the note called from it, the note written on it, or the citations it supports. */
export function whatIsAt(page: PageContent, offset: number, citations: Citation[]) {
  const inside = (range: Range | null) => {
    const part = onPage(range, page);
    return !!part && part[0] <= offset && offset < part[1];
  };
  const called = page.notes.find((n) => inside(markerOf(n)));
  if (called) return { note: called, to: beginningOf(called) };
  const written = page.notes.find((n) => n.parts.some(inside));
  if (written) return { note: written, to: markerOf(written)?.[0] ?? null };
  const here = citations.filter((c) => inside(passageOf(c)));
  return here.length ? { citations: here } : null;
}
