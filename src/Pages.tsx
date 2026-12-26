import { ComponentProps, ReactNode, RefObject, useEffect, useMemo, useRef, useState } from 'react';
import type { Book, Page, Touched } from './book';
import { columnAt } from './column';
import { Covers } from './Covers';
import { tr } from './lang';
import { Line } from './line';
import { Closer, MARGIN, Scroller, Spot, Tap } from './Scroller';
import type { Geometry, Gesture } from './Selection';
import { Range, wordAt } from './text';
import { PDFDocumentProxy, draw, letGo } from './pdf';
import { LARGEST, SMALLEST } from './View';

const GAP = 12;
export const EMPTY = 30; // pixels without a word around, three times fewer up and down: between two lines is still text
/** With `top`, the place goes to the top of the screen, as a title does, and not a third of the way down. */
export type Target = { page: number; offset: number | null; top?: boolean };
type Size = Book['sizes'][number];
/** What goes over the pages and scrolls with them. */
export type Over = (box: RefObject<HTMLDivElement | null>, gesture: RefObject<Gesture | null>, geometry: Geometry) => ReactNode;

/** The pages of a PDF, one under the other. */
export function Pages({ doc, book, sizes, zoom, target, touched, found, start, onPlace, onZoom, onSize, onPage, onTouch, onTwice, second, room, onDrawn, over }: {
  doc: PDFDocumentProxy;
  book: Book | null;
  sizes: Size[];
  zoom: number;
  target: Target | null;
  touched: Touched | null;
  /** What the search found and was gone to. */
  found: Range | null;
  start: Spot | null;
  onPlace: (place: Spot) => void;
  onZoom: (zoom: number) => void;
  /** A PDF opened alone only tells the size of a page when it is drawn. */
  onSize: (page: number, size: { width: number; height: number }) => void;
  onPage: (page: number) => void;
  /** Without a page when it was beside them, or when nothing is known of what is on it. */
  onTouch: (page: Page | null, x: number, y: number, scale: number) => void;
  /** Two taps at once: lets go of what the first one touched, and says whether the panel stays. */
  onTwice: () => boolean;
  second: ComponentProps<typeof Scroller>['second'];
  /** On a small screen, how wide it is, whatever the panel takes of it: the pages keep their size, and one moves them to see the rest. Otherwise 0. */
  room: number;
  onDrawn: (page: number, ms: number) => void;
  over: Over;
}) {
  const [view, setView] = useState({ width: 0, height: 0 });
  const [line] = useState(() => new Line());
  const widthAt = (wide: number, zoom: number) => Math.max(200, Math.min((room || wide) - 16, 1100) * zoom);
  const width = widthAt(view.width, zoom);
  const { tops, total } = useMemo(() => {
    let y = GAP;
    const tops = sizes.map((p) => { const at = y; y += (p.height * width) / p.width + GAP; return at; });
    return { tops, total: y };
  }, [sizes, width]);
  const scaleOf = (i: number) => width / sizes[i].width;
  const topOf = () => {
    const { page, offset } = target!;
    const word = offset == null ? null : book?.contents[page - 1].words.find((w) => w[1] > offset);
    return tops[page - 1] + (word ? word[3] * scaleOf(page - 1) - view.height / 3 : -GAP);
  };
  const acrossOf = (): [number, number] | null => {
    const { page, offset } = target!;
    const word = offset == null ? null : book?.contents[page - 1].words.find((w) => w[1] > offset);
    if (!word) return null;
    const scale = scaleOf(page - 1);
    const column = columnAt(book!.contents[page - 1], word[2], (word[3] + word[5]) / 2)!;
    const [left, right] = (column[1] - column[0]) * scale + 2 * MARGIN <= view.width ? column : [word[2], word[4]];
    return [left * scale, right * scale];
  };
  /** Two taps on the text make its column as wide as the screen; there, they show the whole page again. */
  const closer = ({ sheet, x, y, wide, left }: Tap): Closer | null => {
    const [content, scale] = [book?.contents[sheet], scaleOf(sheet)];
    if (!content || !wordAt(content, x / scale, y / scale, EMPTY / scale)) return null;
    let [from, to] = columnAt(content, x / scale, y / scale)!.map((x) => x / sizes[sheet].width);
    if (!onTwice()) wide = innerWidth;
    const fit = Math.min(LARGEST, Math.max(SMALLEST, (wide - 2 * MARGIN) / (widthAt(wide, 1) * (to - from))));
    from = Math.max(0, from - Math.max(0, (wide - 2 * MARGIN) / widthAt(wide, fit) - (to - from)) / 2); // one too narrow to fill the screen goes in the middle
    const there = Math.abs(zoom / fit - 1) < 0.03;
    if (there && Math.abs(left - Math.min(8 + from * width - MARGIN, width + 16 - wide)) < 30) return { zoom: 1, width: widthAt(wide, 1), across: 0, wide };
    const next = there ? zoom : fit;
    return { zoom: next, width: widthAt(wide, next), across: from * widthAt(wide, next), wide };
  };
  return (
    <Scroller room={room} second={second} onTwice={closer} acrossOf={acrossOf} view={view} onView={setView} width={width} tops={tops} total={total} zoom={zoom} target={target} topOf={topOf} start={start} onPlace={onPlace} onZoom={onZoom} onSheet={(i) => { line.turn(); onPage(i + 1); }}
      onTap={(i, x, y) => onTouch(book?.contents[i] ?? null, x / scaleOf(i), y / scaleOf(i), scaleOf(i))} onBeside={() => onTouch(null, 0, 0, 1)}
      sheet={(i, onScreen, after) => <Sheet key={i} line={line} after={after} doc={doc} num={i + 1} size={sizes[i]} content={book?.contents[i]} book={book} width={width} top={tops[i]} onScreen={onScreen} touched={touched} found={found?.[0][0] === i + 1 ? found : null} onSize={onSize} onDrawn={onDrawn} />}
      over={(box, gesture, left, sheetAt) => over(box, gesture, { left, tops, view, sheetAt, scaleOf, sheetOf: ([page]) => page - 1, pageOf: (i) => book!.contents[i], most: 1 })} />
  );
}

function Sheet({ line, after, doc, num, size, content, book, width, top, onScreen, touched, found, onSize, onDrawn }: {
  line: Line; after: number; doc: PDFDocumentProxy; num: number; size: Size; content?: Page; book: Book | null; width: number; top: number; onScreen: boolean; touched: Touched | null; found: Range | null;
  onSize: (page: number, size: { width: number; height: number }) => void; onDrawn: (page: number, ms: number) => void;
}) {
  const paper = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState('');
  const scale = width / size.width;
  const place = useRef<ReturnType<Line['ask']> | null>(null);
  useEffect(() => {
    const asked = place.current = line.ask({ onScreen, after }, (done) => draw(doc, num, width, (canvas, real, ms) => {
      done();
      canvas.className = 'w-full h-full';
      paper.current?.replaceChildren(canvas);
      setFailed('');
      onDrawn(num, ms);
      if (!book) onSize(num, real);
    }, (e) => { done(); setFailed(e instanceof Error ? e.message : String(e)); }));
    return asked.leave;
  }, [doc, num, width]);
  useEffect(() => place.current!.move({ onScreen, after }), [onScreen, after]);
  // A canvas keeps its memory for a while after it leaves the page, unless it is made empty.
  useEffect(() => {
    const el = paper.current!;
    return () => {
      el.querySelectorAll('canvas').forEach((c) => { c.width = c.height = 0; });
      letGo(doc, num);
    };
  }, []);

  return (
    <div data-page={num} className="sheet absolute shadow-lg" style={{ top, left: `max(8px, calc(50% - ${width / 2}px))`, width, height: size.height * scale }}>
      <div ref={paper} className="drawn w-full h-full" />
      {failed && <p className="absolute inset-0 p-6">{tr`Não consegui desenhar esta página: ${failed}`}</p>}
      {content && <Covers content={content} book={book!} scale={scale} touched={touched} found={found} />}
    </div>
  );
}
