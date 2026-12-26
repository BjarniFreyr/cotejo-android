import { ReactNode, RefObject, useEffect, useRef, useState } from 'react';
import type { Page } from './book';
import { tr } from './lang';
import { Range, wordAt } from './text';
import { COLORS, Kind, boxesIn } from './marks';

const PRESS = 450; // ms: before Chrome's own long press, at 500
const HANDLE = 44;
const EDGE = 48; // how near the edge of the screen a selection scrolls the pages

/** A hand that rests on the screen, and not a finger. */
export const isPalm = (e: { pointerType: string; width: number; height: number }) => e.pointerType === 'touch' && Math.max(e.width, e.height) > 90;

type Word = Page['words'][number];
/** `sheet` is what of the pages the word is on: see `Geometry`. */
interface Found { page: Page; word: Word; sheet: number }

/** A finger or a pen on the pages that may be selecting. A finger only selects after it holds still; until then it scrolls. */
export interface Gesture {
  id: number;
  pen: boolean;
  on: boolean;
  /** What stays: the word where it began or, with a handle, the one at the other end. */
  from: Found;
  /** The end that a handle does not move (0 or 1), unless they cross: it may be inside a word, and stays there. */
  fixed: { end: 0 | 1; place: Range[0] } | null;
  /** What was touched, if the handle is its, and the passage it would have. */
  of: Selected | null;
  range: Range | null;
  /** The word it is on. */
  last: Found;
  startX: number; startY: number;
  /** When it touched, by the clock of the events. */
  since: number;
  x: number; y: number;
  /** From the pointer to the place it means: a handle hangs under the text, and a pen may go under the line. */
  dx: number; dy: number;
  timer: number;
}

/** A passage that was touched and can be changed: of a highlight, by its key, or of a citation. */
export interface Selected { mark: string | null; range: Range; /** Nothing else shows it on the page yet: it is of a citation that is being made. */ making?: boolean }

/**
 * What scrolls is made of sheets, one under the other. In a PDF each is a page; in an EPUB, some paragraphs of one, as a page there is a whole
 * chapter. The places are always those of the page.
 */
export interface Geometry {
  left: number;
  tops: number[];
  view: { width: number; height: number };
  /** The sheet at a height, from 0. */
  sheetAt: (y: number) => number;
  /** The sheet that has a place; the offset may be past the end of the page. */
  sheetOf: (place: Range[0]) => number;
  /** The page of a sheet, only with the words that are on it, in units of its own. */
  pageOf: (sheet: number) => Page;
  /** How many pixels one of those units is. */
  scaleOf: (sheet: number) => number;
  /** How many pages a highlight may go on to: Zotero takes two pages of a PDF in a row, and does not take one chapter and another. */
  most: number;
}

const rangeOf = ({ page, word }: Found): Range => [[page.page_num, word[0]], [page.page_num, word[1]]];
const isBefore = (a: Found, b: Found) => a.page.page_num < b.page.page_num || (a.page.page_num === b.page.page_num && a.word[0] <= b.word[0]);
const between = (a: Found, b: Found): Range => (isBefore(a, b) ? [rangeOf(a)[0], rangeOf(b)[1]] : [rangeOf(b)[0], rangeOf(a)[1]]);
const same = (a: Range | null, b: Range) => !!a && a.flat().join() === b.flat().join();

/**
 * Choosing a passage with a finger or a pen, and the bar that says what to do with it. A highlight or a citation that was touched has the same
 * handles, and no bar: what can be done with it is in the side panel. It is drawn over the pages, inside what scrolls.
 */
export function Selection({ box, gesture, geometry, color, selected, onBegin, onMark, onAdjust, onCopy, onCite, translation }: {
  box: RefObject<HTMLDivElement | null>;
  gesture: RefObject<Gesture | null>;
  geometry: Geometry;
  /** The last colour used, which underlining takes. */
  color: string;
  selected: Selected | null;
  /** A passage is being chosen, or a handle moves. */
  onBegin: () => void;
  onAdjust: (of: Selected, range: Range) => void;
  onMark: (range: Range, kind: Kind, color: string) => void;
  onCopy: (range: Range) => void;
  /** To make a citation out of the passage. */
  onCite: (range: Range) => void;
  /** What takes the place of the bar when the passage is to be translated. */
  translation: (range: Range, onClose: () => void) => ReactNode;
}) {
  const [chosen, setChosen] = useState<Range | null>(null);
  const [adjusted, setAdjusted] = useState<Range | null>(null); // what was touched, while a handle moves
  const [moving, setMoving] = useState(false);
  const [translating, setTranslating] = useState(false); // it goes on while the handles change the passage
  const passage = chosen ?? selected?.range ?? null;
  const bar = useRef<HTMLDivElement>(null);

  const choose = (range: Range, g: Gesture) => {
    g.range = range;
    (g.of ? setAdjusted : setChosen)((old) => (same(old, range) ? old : range));
  };

  /** The word at a point of the screen. Once selecting, `g` keeps it on the line it is on, unless the pointer clearly left it. */
  const find = (clientX: number, clientY: number, reach: number, g?: Gesture): Found | null => {
    const el = box.current!;
    const rect = el.getBoundingClientRect();
    const [x, y] = [clientX - rect.left + el.scrollLeft - geometry.left, clientY - rect.top + el.scrollTop];
    const sheet = geometry.sheetAt(y);
    const page = geometry.pageOf(sheet);
    if (g && !(g.of && !g.of.mark) && Math.abs(page.page_num - g.from.page.page_num) > geometry.most) { // a citation is not in Zotero
      const by = Math.sign(page.page_num - g.from.page.page_num);
      const last = geometry.sheetOf([g.from.page.page_num + by * geometry.most, by > 0 ? Infinity : 0]);
      const word = geometry.pageOf(last).words.at(by > 0 ? -1 : 0);
      return word ? { page: geometry.pageOf(last), word, sheet: last } : null;
    }
    const scale = geometry.scaleOf(sheet);
    const [px, py] = [x / scale, (y - geometry.tops[sheet]) / scale];
    if (g && g.last.sheet === sheet) {
      const [, , , top, , bottom] = g.last.word;
      const slack = 0.35 * (bottom - top);
      if (py > top - slack && py < bottom + slack) {
        const line = page.words.filter((w) => Math.min(w[5], bottom) - Math.max(w[3], top) > 0.5 * Math.min(w[5] - w[3], bottom - top));
        return { page, sheet, word: wordAt({ ...page, words: line }, px, (top + bottom) / 2, Infinity)! };
      }
    }
    const word = wordAt(page, px, py, reach / scale);
    return word && { page, word, sheet };
  };

  const now = useRef({ find, choose, chosen, passage, selected, onBegin, onAdjust, geometry });
  now.current = { find, choose, chosen, passage, selected, onBegin, onAdjust, geometry };

  useEffect(() => { // not through React, whose listeners cannot stop the browser from scrolling
    const el = box.current!;
    let penSeen = -Infinity; // a hand resting near the pen touches the screen too
    let ignored = false;
    let palm = false;
    let scrolledAt = -Infinity;
    let endedAt = -Infinity;
    let frame = 0;

    const drop = () => { clearTimeout(gesture.current?.timer); cancelAnimationFrame(frame); gesture.current = null; };
    const follow = () => {
      const g = gesture.current!;
      const found = now.current.find(g.x + g.dx, g.y + g.dy, Infinity, g);
      if (!found) return;
      g.last = found;
      const range = between(g.from, found);
      if (g.fixed && range[g.fixed.end].join() === rangeOf(g.from)[g.fixed.end].join()) range[g.fixed.end] = g.fixed.place;
      now.current.choose(range, g);
    };
    const scroll = () => {
      const g = gesture.current;
      if (!g?.on) return;
      frame = requestAnimationFrame(scroll);
      const rect = el.getBoundingClientRect();
      // Only towards an edge the pointer went to, or a line chosen near the edge would run away.
      const speed = (at: number, began: number, low: number, high: number) => {
        const past = at > high - EDGE ? at - (high - EDGE) : at < low + EDGE ? at - (low + EDGE) : 0;
        return past && Math.sign(past) === Math.sign(at - began) && Math.abs(at - began) > 24 ? Math.max(-14, Math.min(14, past / 4)) : 0;
      };
      const [byX, byY] = [speed(g.x, g.startX, rect.left, rect.right), speed(g.y, g.startY, rect.top, rect.bottom)];
      if (!byX && !byY) return;
      const { scrollLeft, scrollTop } = el;
      el.scrollBy(byX, byY);
      if (el.scrollLeft !== scrollLeft || el.scrollTop !== scrollTop) follow();
    };
    const begin = () => {
      const g = gesture.current!;
      clearTimeout(g.timer);
      g.on = true;
      el.setPointerCapture(g.id); // the page under the finger may leave while the others scroll
      setMoving(true);
      if (!g.fixed) setTranslating(false);
      now.current.onBegin();
      frame = requestAnimationFrame(scroll);
    };

    const press = () => {
      begin();
      navigator.vibrate?.(15);
      now.current.choose(rangeOf(gesture.current!.from), gesture.current!);
    };

    const down = (e: PointerEvent) => {
      const target = e.target as HTMLElement;
      const pen = e.pointerType !== 'touch'; // a mouse does as a pen, so that it can be tried on a computer
      if (e.pointerType === 'pen') penSeen = performance.now();
      ignored = false;
      endedAt = -Infinity;
      if (e.button > 0 || target.closest('[data-bar]')) return;
      ignored = !pen && (!!gesture.current?.pen || performance.now() - penSeen < 400);
      palm = isPalm(e);
      if (ignored) return;
      if (!pen && gesture.current) { // a second finger: it is a pinch, unless the first one is already selecting
        if (!gesture.current.on) drop();
        return;
      }
      drop();
      const { find, chosen, passage, selected, geometry } = now.current;
      const common = { fixed: null, of: null, range: null, id: e.pointerId, pen, startX: e.clientX, startY: e.clientY, since: e.timeStamp, x: e.clientX, y: e.clientY, timer: 0 };
      const edge = target.closest<HTMLElement>('[data-edge]')?.dataset.edge;
      if (edge && passage) {
        // The passage of a citation may begin or end between words.
        const wordOf = (place: Range[0], last: boolean): Found | null => {
          const [sheet, offset] = [geometry.sheetOf(place), place[1]];
          const content = geometry.pageOf(sheet);
          const word = last ? content.words.findLast((w) => w[0] <= offset) : content.words.find((w) => offset < w[1]);
          return word ? { page: content, word, sheet } : null;
        };
        const ends = [wordOf(passage[0], false), wordOf([passage[1][0], passage[1][1] - 1], true)];
        const other = edge === 'start' ? 1 : 0;
        const [last, from] = edge === 'start' ? ends : [ends[1], ends[0]];
        if (!last || !from) return;
        const rect = el.getBoundingClientRect();
        const scale = geometry.scaleOf(last.sheet);
        const [x0, y0, x1, y1] = last.word.slice(2);
        const x = rect.left - el.scrollLeft + geometry.left + (edge === 'start' ? x0 + 1 : x1 - 1) * scale;
        const y = rect.top - el.scrollTop + geometry.tops[last.sheet] + ((y0 + y1) / 2) * scale;
        gesture.current = { ...common, on: false, from, fixed: { end: other, place: passage[other] }, of: chosen ? null : selected, last, dx: x - e.clientX, dy: y - e.clientY };
        begin();
        return;
      }
      if (palm || (!pen && performance.now() - scrolledAt < 150)) return; // it stops the pages
      let found = find(e.clientX, e.clientY, 24);
      if (!found) return; // on the margin even a pen scrolls
      const dy = pen ? -0.2 * (found.word[5] - found.word[3]) * geometry.scaleOf(found.sheet) : 0; // a stroke just under a line is meant for it
      found = find(e.clientX, e.clientY + dy, 24) ?? found;
      gesture.current = { ...common, on: false, from: found, last: found, dx: 0, dy };
      gesture.current.timer = window.setTimeout(press, PRESS);
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType === 'pen') penSeen = performance.now(); // also when it is only near the screen
      const g = gesture.current;
      if (g?.id !== e.pointerId) return;
      [g.x, g.y] = [e.clientX, e.clientY];
      if (!g.on) {
        const far = Math.hypot(g.x - g.startX, g.y - g.startY);
        if (far < (g.pen ? 6 : 10)) return;
        if (g.pen) begin();
        else if (e.timeStamp - g.since >= PRESS) press(); // it did hold still, but a page being drawn kept the timer waiting
        else return drop();
      }
      follow();
    };
    const up = (e: PointerEvent) => {
      if (e.pointerType === 'pen') penSeen = performance.now();
      const g = gesture.current;
      if (g?.id !== e.pointerId) return;
      if (!g.on && e.type === 'pointerup' && e.timeStamp - g.since >= PRESS) press(); // the same, of a finger that has already left
      if (g.on) endedAt = performance.now();
      if (g.of && g.range && !same(g.of.range, g.range)) now.current.onAdjust(g.of, g.range);
      setAdjusted(null);
      setMoving(false);
      drop();
    };

    // The pointer events come first, so here it is already known what the touch is.
    const keep = (e: TouchEvent) => { if (e.cancelable && gesture.current && (gesture.current.on || gesture.current.pen)) e.preventDefault(); };
    const touched = (e: TouchEvent) => {
      if (ignored || gesture.current?.on) e.preventDefault();
      // A page that leaves the screen under the finger still gets its touches, and they no longer reach the box.
      e.target?.addEventListener('touchmove', keep as EventListener, { passive: false });
    };
    const clicked = (e: Event) => {
      if ((e.target as HTMLElement).closest('[data-bar]')) return;
      if (palm || performance.now() - endedAt < 400) return e.stopPropagation(); // a hand that rests, or the end of a selection, is not a touch on a note
      if (!now.current.chosen) return;
      e.stopPropagation();
      setChosen(null);
    };
    const scrolled = () => { scrolledAt = performance.now(); };
    const menu = (e: Event) => e.preventDefault();

    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('touchstart', touched, { passive: false });
    el.addEventListener('touchmove', keep, { passive: false });
    el.addEventListener('click', clicked, true);
    el.addEventListener('scroll', scrolled);
    el.addEventListener('contextmenu', menu);
    return () => {
      drop();
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.removeEventListener('touchstart', touched);
      el.removeEventListener('touchmove', keep);
      el.removeEventListener('click', clicked, true);
      el.removeEventListener('scroll', scrolled);
      el.removeEventListener('contextmenu', menu);
    };
  }, []);

  const shown = adjusted ?? passage;
  const first = shown ? geometry.sheetOf(shown[0]) : 0;
  const covers = shown ? Array.from({ length: geometry.sheetOf([shown[1][0], shown[1][1] - 1]) - first + 1 }, (_, i) => first + i).flatMap((sheet) => {
    const [page, scale] = [geometry.pageOf(sheet), geometry.scaleOf(sheet)];
    const own = !chosen && !adjusted && selected!.mark && page.highlights.find((m) => m.key === selected!.mark)?.boxes;
    return (own || boxesIn(page, shown)).map(([x0, y0, x1, y1]) => ({ left: geometry.left + x0 * scale, top: geometry.tops[sheet] + y0 * scale, width: (x1 - x0) * scale, height: (y1 - y0) * scale }));
  }) : [];
  const [head, tail] = [covers[0], covers.at(-1)];

  // Under the passage or over it, wherever it fits, so that the hand goes little; never outside the screen.
  useEffect(() => {
    const [el, b] = [box.current!, bar.current];
    if (!b || !head || !tail) return;
    const place = () => {
      const [low, high] = [el.scrollTop + 8, el.scrollTop + el.clientHeight - b.offsetHeight - 8];
      const [under, over] = [tail.top + tail.height + HANDLE + 4, head.top - b.offsetHeight - 8];
      // With no room for either, at the top: the end of a passage is what is most often adjusted.
      b.style.top = `${Math.min(high, Math.max(low, under <= high ? under : over))}px`;
      b.style.left = `${Math.max(el.scrollLeft + 8, Math.min(el.scrollLeft + el.clientWidth - b.offsetWidth - 8, (head.left + tail.left + tail.width) / 2 - b.offsetWidth / 2))}px`;
      b.style.visibility = 'visible';
    };
    place();
    if (!translating) return;
    const grown = new ResizeObserver(place); // the translation comes after its box
    grown.observe(b);
    return () => grown.disconnect();
  }, [chosen, moving, translating, geometry.tops, geometry.view]);

  if (!head || !tail) return null;
  const mark = (kind: Kind, with_: string) => { onMark(chosen!, kind, with_); setChosen(null); };
  return (
    <>
      {covers.map((style, i) => (chosen || adjusted
        ? <div key={i} data-chosen className="absolute pointer-events-none bg-(--choice) opacity-30" style={style} />
        : (selected!.mark || selected!.making) && <div key={i} data-selected className="absolute pointer-events-none outline-2 outline-(--choice) rounded-[1px]" style={style} />))}
      <Handle edge="start" x={head.left - HANDLE} y={head.top + head.height} />
      <Handle edge="end" x={tail.left + tail.width} y={tail.top + tail.height} />
      {chosen && !moving && translating && (
        <div ref={bar} key="translation" data-bar role="region" aria-label={tr`Tradução`} className="card absolute z-10 p-1.5 flex flex-col gap-2 shadow-xl invisible"
          style={{ width: Math.min(440, geometry.view.width - 16), maxHeight: Math.min(geometry.view.height - 16, Math.max(220, geometry.view.height * 0.55)) }}>
          {translation(chosen, () => setTranslating(false))}
        </div>
      )}
      {chosen && !moving && !translating && (
        <div ref={bar} data-bar role="toolbar" aria-label={tr`Trecho escolhido`} className="card absolute z-10 p-1.5 flex flex-wrap items-center gap-y-1 shadow-xl invisible" style={{ width: 'max-content', maxWidth: geometry.view.width - 16 }}>
          <div className="flex grow">
            {COLORS.map(([c, name]) => (
              <button key={c} className="grow min-w-10 h-11 flex items-center justify-center" aria-label={tr`Destacar em ${name}`} onClick={() => mark('highlight', c)}>
                <span className="w-7 h-7 rounded-full" style={{ background: c }} />
              </button>
            ))}
          </div>
          {/* In words these would not fit in the width of a phone. On one they take the line under the colours, and share it. */}
          <div className="flex grow">
            <Tool name={tr`Sublinhar`} onClick={() => mark('underline', color)}><path d="M6 3v7a6 6 0 0 0 12 0V3" /><path d="M4 20.5h16" stroke={color} strokeWidth="3.5" /></Tool>
            <Tool name={tr`Criar citação`} onClick={() => { onCite(chosen); setChosen(null); }}>
              <path d="M9.5 5C6.5 6 4 8.5 4 12.5V17h5.5v-5.5H6.7M18.5 5c-3 1-5.5 3.5-5.5 7.5" /><path d="M18 12.5v8M14 16.5h8" />
            </Tool>
            <Tool name={tr`Copiar`} onClick={() => { onCopy(chosen); setChosen(null); }}><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15H4a1 1 0 0 1-1-1V5a2 2 0 0 1 2-2h9a1 1 0 0 1 1 1v1" /></Tool>
            <Tool name={tr`Traduzir`} onClick={() => setTranslating(true)}><path d="M2.5 5.5h11M8 3v2.5M11 5.5c-.8 3.5-4 7-8 8.5M5 8.5c1.2 2.5 3.5 4.5 6 5.5" /><path d="M12 21l4.5-10L21 21M13.6 17.5h5.8" /></Tool>
            <Tool name={tr`Cancelar`} onClick={() => setChosen(null)}><path d="M6 6l12 12M18 6L6 18" /></Tool>
          </div>
        </div>
      )}
    </>
  );
}

/** A button of the bar: a picture, with its name for who does not see it and for who rests a pen or a mouse over it. */
const Tool = ({ name, onClick, children }: { name: string; onClick: () => void; children: ReactNode }) => (
  <button className="grow min-w-11 h-11 flex items-center justify-center rounded hover:bg-raised" aria-label={name} title={name} onClick={onClick}>
    <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{children}</svg>
  </button>
);

/** It hangs outside the passage, so that those of a single word are not one over the other. */
function Handle({ edge, x, y }: { edge: 'start' | 'end'; x: number; y: number }) {
  return (
    <div data-edge={edge} className={`absolute z-10 touch-none flex ${edge === 'start' ? 'justify-end' : ''}`} style={{ left: x, top: y, width: HANDLE, height: HANDLE }}>
      <span className={`w-6 h-6 bg-(--choice) rounded-full shadow ${edge === 'start' ? 'rounded-tr-none' : 'rounded-tl-none'}`} />
    </div>
  );
}
