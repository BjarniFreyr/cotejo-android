import { MouseEvent, ReactNode, RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { COLOURS, Range, boxesOf, markerOf, onPage, passageOf } from './text';
import type { Book, Page, Touched } from './book';
import type { Shelved } from './store';
import type { Geometry, Gesture } from './Selection';
import { PDFDocumentProxy, draw, letGo } from './pdf';

const GAP = 12;
export type Target = { page: number; offset: number | null };
type Size = Book['sizes'][number];
type Place = NonNullable<Shelved['place']>;

/** The pages, one under the other. Only those near the screen exist. */
export function Pages({ doc, book, sizes, zoom, target, touched, start, onPlace, onZoom, onSize, onPage: tell, onTouch, onDrawn, over }: {
  doc: PDFDocumentProxy;
  book: Book | null;
  sizes: Size[];
  zoom: number;
  target: Target | null;
  touched: Touched | null;
  /** Where the reading stopped, a third of the way down the screen. */
  start: Place | null;
  onPlace: (place: Place) => void;
  onZoom: (zoom: number) => void;
  /** A PDF opened alone only tells the size of a page when it is drawn. */
  onSize: (page: number, size: { width: number; height: number }) => void;
  onPage: (page: number) => void;
  onTouch: (page: Page, x: number, y: number, scale: number) => void;
  onDrawn: (page: number, ms: number) => void;
  /** What goes over the pages and scrolls with them. */
  over: (box: RefObject<HTMLDivElement | null>, gesture: RefObject<Gesture | null>, geometry: Geometry) => ReactNode;
}) {
  const gesture = useRef<Gesture | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const observer = new ResizeObserver(() => setView({ width: box.current!.clientWidth, height: box.current!.clientHeight }));
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);

  const width = Math.max(200, Math.min(view.width - 16, 1100) * zoom);
  const { tops, total } = useMemo(() => {
    let y = GAP;
    const tops = sizes.map((p) => { const at = y; y += (p.height * width) / p.width + GAP; return at; });
    return { tops, total: y };
  }, [sizes, width]);
  const [scrolled, setScrolled] = useState({ top: 0, tops });
  const setTop = (top: number) => setScrolled({ top, tops });
  const pageAt = (y: number) => {
    const i = tops.findIndex((t) => t > y);
    return Math.max(0, (i < 0 ? tops.length : i) - 1);
  };

  // The point that stays where it is on the screen when the size changes: under the fingers, or a third of the way down.
  const held = useRef({ page: 0, part: 0, x: 0.5, atX: 0, atY: start ? NaN : 0, ...start });
  const pinch = useRef<{ distance: number; ratio: number } | null>(null);
  const hold = (atX: number, atY: number) => {
    const el = box.current!;
    const page = pageAt(el.scrollTop + atY);
    held.current = { page, part: (el.scrollTop + atY - tops[page]) / ((tops[page + 1] ?? total) - tops[page]), x: (el.scrollLeft + atX) / inner.current!.offsetWidth, atX, atY };
  };
  const heldTop = () => {
    const { page, part, atY } = held.current;
    return tops[page] + part * ((tops[page + 1] ?? total) - tops[page]) - (Number.isNaN(atY) ? view.height / 3 : atY);
  };
  // Right after the size changes, the last scroll is of the old size: with it, the pages on the screen would be thrown away and drawn again.
  const top = scrolled.tops === tops ? scrolled.top : Math.max(0, heldTop());
  useLayoutEffect(() => {
    const { x, atX } = held.current;
    if (!view.width) return;
    inner.current!.style.transform = '';
    box.current!.scrollTop = heldTop();
    box.current!.scrollLeft = x * inner.current!.offsetWidth - atX;
    setTop(box.current!.scrollTop);
  }, [width, tops]);

  const now = useRef({ hold, zoom, onZoom });
  now.current = { hold, zoom, onZoom };
  useEffect(() => { // not through React, whose listeners cannot stop the browser from scrolling
    const el = box.current!;
    const between = (e: TouchEvent) => {
      const [a, b] = [e.touches[0], e.touches[1]];
      const rect = el.getBoundingClientRect();
      return { distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), x: (a.clientX + b.clientX) / 2 - rect.left, y: (a.clientY + b.clientY) / 2 - rect.top };
    };
    const start = (e: TouchEvent) => {
      if (e.touches.length !== 2 || gesture.current?.on || gesture.current?.pen) return; // a hand that rests while the other selects
      e.preventDefault();
      const { distance, x, y } = between(e);
      now.current.hold(x, y);
      pinch.current = { distance, ratio: 1 };
      inner.current!.style.transformOrigin = `${el.scrollLeft + x}px ${el.scrollTop + y}px`;
    };
    const move = (e: TouchEvent) => {
      if (!pinch.current || e.touches.length !== 2) return;
      e.preventDefault();
      const wanted = now.current.zoom * (between(e).distance / pinch.current.distance);
      pinch.current.ratio = Math.min(4, Math.max(0.5, wanted)) / now.current.zoom;
      inner.current!.style.transform = `scale(${pinch.current.ratio})`;
    };
    const end = () => {
      if (!pinch.current) return;
      const { ratio } = pinch.current;
      pinch.current = null;
      if (Math.abs(ratio - 1) < 0.02) inner.current!.style.transform = '';
      else now.current.onZoom(now.current.zoom * ratio);
    };
    el.addEventListener('touchstart', start, { passive: false });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
    return () => { el.removeEventListener('touchstart', start); el.removeEventListener('touchmove', move); el.removeEventListener('touchend', end); el.removeEventListener('touchcancel', end); };
  }, []);

  useEffect(() => {
    if (!target || !view.width) return;
    const content = book?.contents[target.page - 1];
    const word = target.offset == null ? null : content?.words.find((w) => w[1] > target.offset!);
    const y = word ? (word[3] * width) / sizes[target.page - 1].width - view.height / 3 : -GAP;
    box.current!.scrollTop = tops[target.page - 1] + y;
  }, [target, !view.width]);

  const first = pageAt(top - view.height / 2);
  const last = pageAt(top + 2.5 * view.height); // further ahead than behind: a scanned page may take seconds to draw
  const seen = [pageAt(top), pageAt(top + view.height)];
  const current = pageAt(top + view.height / 3);
  useEffect(() => tell(current + 1), [current]);

  const tap = (e: MouseEvent) => {
    const sheet = (e.target as HTMLElement).closest<HTMLElement>('[data-page]');
    const content = sheet && book?.contents[Number(sheet.dataset.page) - 1];
    if (!content) return;
    const rect = sheet.getBoundingClientRect();
    const scale = rect.width / sizes[content.page_num - 1].width;
    onTouch(content, (e.clientX - rect.left) / scale, (e.clientY - rect.top) / scale, scale);
  };

  return (
    <div ref={box} className="flex-1 min-h-0 min-w-0 overflow-auto relative touch-pan-x touch-pan-y overscroll-contain select-none [overflow-anchor:none]" onClick={tap}
      onScroll={(e) => { setTop(e.currentTarget.scrollTop); if (!pinch.current) { hold(view.width / 2, view.height / 3); onPlace({ page: held.current.page, part: held.current.part }); } }}>
      <div ref={inner} className="relative" style={{ height: total, width: Math.max(width + 16, view.width) }}>
        {view.width > 0 && sizes.slice(first, last + 1).map((size, i) => (
          <Sheet key={first + i} doc={doc} num={first + i + 1} size={size} content={book?.contents[first + i]} book={book} width={width} top={tops[first + i]} onScreen={first + i >= seen[0] && first + i <= seen[1]} touched={touched} onSize={onSize} onDrawn={onDrawn} />
        ))}
        {view.width > 0 && over(box, gesture, { width, left: Math.max(8, (Math.max(width + 16, view.width) - width) / 2), tops, pageAt, view })}
      </div>
    </div>
  );
}

function Sheet({ doc, num, size, content, book, width, top, onScreen, touched, onSize, onDrawn }: {
  doc: PDFDocumentProxy; num: number; size: Size; content?: Page; book: Book | null; width: number; top: number; onScreen: boolean; touched: Touched | null;
  onSize: (page: number, size: { width: number; height: number }) => void; onDrawn: (page: number, ms: number) => void;
}) {
  const paper = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState('');
  const scale = width / size.width;
  useEffect(() => {
    // Pages that only pass by in a fast scroll are not drawn.
    let giveUp = () => {};
    const timer = setTimeout(() => {
      giveUp = draw(doc, num, width, (canvas, real, ms) => {
        canvas.className = 'w-full h-full';
        paper.current?.replaceChildren(canvas);
        setFailed('');
        onDrawn(num, ms);
        if (!book) onSize(num, real);
      }, (e) => setFailed(e instanceof Error ? e.message : String(e)));
    }, onScreen ? 80 : 350); // the page being read goes first
    return () => { clearTimeout(timer); giveUp(); };
  }, [doc, num, width]);
  // A canvas keeps its memory for a while after it leaves the page, unless it is made empty.
  useEffect(() => {
    const el = paper.current!;
    return () => {
      el.querySelectorAll('canvas').forEach((c) => { c.width = c.height = 0; });
      letGo(doc, num);
    };
  }, []);

  const cover = (range: Range | null, style: object, id: string) => {
    const part = content && onPage(range, content);
    return part ? boxesOf(content!, part).map((b, i) => <Cover key={id + i} box={b} scale={scale} style={style} />) : null;
  };
  const chosen = new Set(touched?.citations.map((c) => c.id));
  return (
    <div data-page={num} className="absolute bg-white shadow-lg" style={{ top, left: `max(8px, calc(50% - ${width / 2}px))`, width, height: size.height * scale }}>
      <div ref={paper} className="w-full h-full" />
      {failed && <p className="absolute inset-0 text-black p-6">Não consegui desenhar esta página: {failed}</p>}
      {content?.highlights.map((h) => h.boxes?.map((b, i) => (
        <Cover key={`h${h.key}-${i}`} box={b} scale={scale} style={h.kind === 'underline' ? { borderBottom: `2px solid ${h.color}` } : { background: h.color, opacity: h.kind === 'highlight' ? 0.4 : 0.2 }} />
      )))}
      {content && book!.citations.map((c) => !c.gone && cover(passageOf(c), chosen.has(c.id) ? { background: COLOURS.passage, opacity: 0.3 } : { borderBottom: `1.5px ${c.confidence === 'low' && !c.review ? 'dashed' : 'solid'} ${COLOURS.passage}99` }, `c${c.id}-`))}
      {content?.notes.map((n) => cover(markerOf(n), { background: COLOURS.marker, opacity: n.id === touched?.note?.id ? 0.7 : 0.25 }, `m${n.id}-`))}
      {touched?.note?.parts.map((p, i) => cover(p, { background: COLOURS.note, opacity: 0.28 }, `n${i}-`))}
    </div>
  );
}

function Cover({ box: [x0, y0, x1, y1], scale, style }: { box: number[]; scale: number; style: object }) {
  return <div className="absolute pointer-events-none mix-blend-multiply" style={{ left: x0 * scale - 1, top: y0 * scale, width: (x1 - x0) * scale + 2, height: (y1 - y0) * scale, ...style }} />;
}
