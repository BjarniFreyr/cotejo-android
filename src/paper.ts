// The text of an EPUB, put on paper in stretches of some paragraphs, and measured. A stretch that was measured is as a page of a PDF: words with
// their boxes. The rest of the program finds, chooses and marks with those.
import type { Page } from './book';
import type { Place } from './types';

/** Some paragraphs of a page: `page` is its place in the book, from 0, and the others are offsets in its text. */
export interface Block { page: number; start: number; end: number; first: boolean; last: boolean }
type Word = Page['words'][number];

const LONG = 1500; // characters: about a screen
export const FONT = 19; // pixels, with a zoom of 1

/** The book in stretches. Pages without text, such as a cover, have none. */
export function blocksOf(pages: Page[]): Block[] {
  return pages.flatMap(({ text }, page) => {
    const blocks: Block[] = [];
    let start = 0;
    for (const { index } of text.matchAll(/\n|$/g)) {
      if (index - start < LONG && index < text.length) continue;
      if (text.slice(start, index).trim()) blocks.push({ page, start, end: index, first: !blocks.length, last: false });
      start = index + 1;
    }
    if (blocks.length) blocks.at(-1)!.last = true;
    return blocks;
  });
}

const STYLED = ['i', 'b', 'sup'];
/** The paragraphs of a stretch, and which offset each piece of text begins at. No text is there that is not in the page. */
export function paint(content: Page, block: Block): { el: HTMLElement; texts: [node: Text, offset: number][] } {
  const el = document.createElement('div');
  el.className = `paper-text${block.first ? ' pt-8' : ''}${block.last ? ' pb-10' : ''}`;
  const texts: [Text, number][] = [];
  const near = content.format!.marks.filter(([a, b]) => a < block.end && b > block.start);
  const breaks = content.format!.breaks.filter(([at]) => at >= block.start && at <= block.end);
  let start = block.start;
  for (const line of content.text.slice(block.start, block.end).split('\n')) {
    const end = start + line.length;
    const kind = near.find(([a, b, kind]) => (kind === 'h' || kind === 'quote') && a <= start && end <= b)?.[2];
    const p = document.createElement(kind === 'h' ? 'h2' : 'p');
    if (kind === 'quote') p.className = 'quoted';
    const on = near.filter(([a, b, kind]) => STYLED.includes(kind) && a < end && b > start);
    const here = breaks.filter(([at]) => at >= start && at <= end);
    const say = (at: number) => here.filter(([a]) => a === at).forEach(([, label]) => {
      const number = document.createElement('span'); // written by the style sheet, so as not to be text of the book
      number.className = 'printed';
      number.dataset.label = label;
      p.append(number);
    });
    const cuts = [...new Set([start, end, ...on.flatMap(([a, b]) => [a, b]), ...here.map(([at]) => at)])].filter((c) => c >= start && c <= end).sort((a, b) => a - b);
    cuts.slice(0, -1).forEach((a, i) => {
      say(a);
      const text = document.createTextNode(content.text.slice(a, cuts[i + 1]));
      texts.push([text, a]);
      const kinds = STYLED.filter((k) => on.some(([from, to, kind]) => kind === k && from <= a && to >= cuts[i + 1]));
      p.append(kinds.reduce<Node>((inside, k) => { const styled = document.createElement(k); styled.append(inside); return styled; }, text));
    });
    say(end);
    el.append(p);
    start = end + 1;
  }
  return { el, texts };
}

const together = (a: DOMRect, b: DOMRect) => Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.3 * Math.min(a.height, b.height);

/** Every word on the paper with its box, from the corner of the stretch. The number that calls a note is a word of its own, and one that is broken between lines is a word in each. */
function wordsOf(content: Page, block: Block, el: HTMLElement, texts: [Text, number][]): Word[] {
  const corner = el.getBoundingClientRect();
  const range = document.createRange();
  const words: Word[] = [];
  let at = 0; // the text where the last word began
  const rects = (start: number, end: number) => {
    while (at + 1 < texts.length && texts[at + 1][1] <= start) at++;
    let to = at;
    while (to + 1 < texts.length && texts[to + 1][1] < end) to++;
    range.setStart(texts[at][0], start - texts[at][1]);
    range.setEnd(texts[to][0], end - texts[to][1]);
    return [...range.getClientRects()].filter((r) => r.width > 0);
  };
  const put = (start: number, end: number, boxes: DOMRect[]) => {
    const [x0, y0, x1, y1] = [Math.min(...boxes.map((r) => r.left)), Math.min(...boxes.map((r) => r.top)), Math.max(...boxes.map((r) => r.right)), Math.max(...boxes.map((r) => r.bottom))];
    words.push([start, end, x0 - corner.left, y0 - corner.top, x1 - corner.left, y1 - corner.top]);
  };
  const cuts = content.layout!.markers.flat().filter((c) => c > block.start && c < block.end);
  for (const m of content.text.slice(block.start, block.end).matchAll(/\S+/g)) {
    const [from, until] = [block.start + m.index, block.start + m.index + m[0].length];
    const ends = [from, ...cuts.filter((c) => c > from && c < until), until];
    ends.slice(0, -1).forEach((start, i) => {
      const end = ends[i + 1];
      const boxes = rects(start, end);
      if (!boxes.length) return;
      if (boxes.every((r) => together(r, boxes[0]))) return put(start, end, boxes);
      let line: { start: number; boxes: DOMRect[] } | null = null;
      for (let c = start; c < end; c++) {
        const own = rects(c, c + 1);
        if (!own.length) continue;
        if (line && !together(own[0], line.boxes[0])) { put(line.start, c, line.boxes); line = null; }
        line ??= { start: c, boxes: [] };
        line.boxes.push(...own);
      }
      if (line) put(line.start, end, line.boxes);
    });
  }
  return words;
}

/** The sheets of a book, with the sizes they have at a width and a zoom. What was not measured yet is guessed by the rest. */
export class Paper {
  private readonly host = document.createElement('div');
  private known = new Map<number, { height: number; words: Word[] }>();
  private seen = { letters: 0, height: 0 };
  private firsts = new Map<number, number>();
  private set = '';
  private guess = 1;
  /** Raised when a height is not what was said before. */
  turn = 0;

  constructor(readonly blocks: Block[], private readonly pages: Page[], private readonly onMeasured: (sheet: number, ms: number) => void) {
    // Out of what is seen, but laid out: without a size of its own, it does not make the page scroll.
    this.host.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;overflow:hidden;visibility:hidden';
    blocks.forEach((b, i) => { if (b.first) this.firsts.set(b.page, i); });
  }
  open() { document.body.append(this.host); }
  close() { this.host.remove(); }

  size(width: number, zoom: number) {
    const set = `${width}|${zoom}`;
    if (set === this.set) return;
    this.set = set;
    this.known.clear();
    this.seen = { letters: 0, height: 0 };
    const font = FONT * zoom;
    this.guess = (1.62 * font) / Math.max(8, (width - 3 * font) / (0.47 * font));
    Object.assign(this.host.style, { fontSize: `${font}px` });
    this.host.dataset.width = String(width);
    this.turn++;
  }

  private measured(sheet: number) {
    const known = this.known.get(sheet);
    if (known) return known;
    if (!this.host.isConnected) this.open();
    const began = performance.now();
    const block = this.blocks[sheet];
    const { el, texts } = paint(this.pages[block.page], block);
    el.style.width = `${this.host.dataset.width}px`;
    this.host.replaceChildren(el);
    const measured = { height: el.getBoundingClientRect().height, words: wordsOf(this.pages[block.page], block, el, texts) };
    this.host.replaceChildren();
    this.known.set(sheet, measured);
    this.seen.letters += block.end - block.start;
    this.seen.height += measured.height;
    this.turn++;
    this.onMeasured(sheet, performance.now() - began);
    return measured;
  }
  height(sheet: number): number {
    const { start, end } = this.blocks[sheet];
    return this.known.get(sheet)?.height ?? (end - start) * (this.seen.letters > 5000 ? this.seen.height / this.seen.letters : this.guess);
  }
  words(sheet: number): Word[] { return this.measured(sheet).words; }
  /** Measures those around a sheet, so that going to it finds them where they will be. */
  around(sheet: number) { for (let i = Math.max(0, sheet - 2); i <= Math.min(this.blocks.length - 1, sheet + 4); i++) this.measured(i); }

  /** The sheet that has a place, also if it is past the end of the page, or the next one if the page has no text. */
  sheetOf([page, offset]: Place): number {
    const first = this.firsts.get(page - 1);
    if (first === undefined) {
      const next = this.blocks.findIndex((b) => b.page >= page - 1);
      return next < 0 ? this.blocks.length - 1 : next;
    }
    let sheet = first;
    while (this.blocks[sheet + 1]?.page === page - 1 && this.blocks[sheet + 1].start <= offset) sheet++;
    return sheet;
  }

  /** Measures all the rest while there is nothing else to do, so that the sheets do not move later. The function returned stops it. */
  rest(from: number, done: () => void): () => void {
    let [near, stopped, handle] = [0, false, 0];
    const order = this.blocks.map((_, i) => i).sort((a, b) => Math.abs(a - from) - Math.abs(b - from));
    const work = (idle: IdleDeadline) => {
      if (stopped) return;
      const before = this.turn;
      do if (near < order.length) this.measured(order[near++]); while (near < order.length && idle.timeRemaining() > 4);
      if (near < order.length) handle = requestIdleCallback(work);
      if (this.turn !== before && (near === order.length || near % 64 === 0)) done();
    };
    handle = requestIdleCallback(work);
    return () => { stopped = true; cancelIdleCallback(handle); };
  }
}
