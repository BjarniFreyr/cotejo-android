import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Book, Page, Touched } from './book';
import { Covers } from './Covers';
import type { Over, Target } from './Pages';
import { FONT, Paper, blocksOf, paint } from './paper';
import { Scroller, Spot } from './Scroller';

const GAP = 12; // between a chapter and the next
const TITLE = 24; // over a title that was gone to
const LINE = 38; // the widest column, in letters of the size of the font

/** An EPUB: its chapters as text, one under the other. The zoom is of the letters, and the lines always fit the screen. */
export function Chapters({ book, zoom, target, touched, start, onPlace, onZoom, onPlaceSeen, onPrinted, onTouch, onDrawn, over }: {
  book: Book;
  zoom: number;
  target: Target | null;
  touched: Touched | null;
  /** Where the reading stopped: the page, from 0, and how far in its text, from 0 to 1, whatever the size of the letters is. */
  start: Spot | null;
  onPlace: (place: Spot) => void;
  onZoom: (zoom: number) => void;
  /** The page, from 1, and what of its text is on the sheet being read. */
  onPlaceSeen: (page: number, from: number, to: number) => void;
  /** The number of the printed page being read, or nothing where the book does not have them. */
  onPrinted: (label: string) => void;
  onTouch: (page: Page, x: number, y: number, scale: number) => void;
  onDrawn: (sheet: number, ms: number) => void;
  over: Over;
}) {
  const [view, setView] = useState({ width: 0, height: 0 });
  const [paper] = useState(() => new Paper(blocksOf(book.contents), book.contents, (i, ms) => onDrawn(i + 1, ms)));
  const { blocks } = paper;
  useEffect(() => { paper.open(); return () => paper.close(); }, []);
  const width = Math.max(200, Math.min(view.width - 16, Math.round(LINE * FONT * zoom)));
  const first = useMemo((): Spot | null => {
    if (!start || !book.contents[start.page]) return null;
    const offset = start.part * book.contents[start.page].text.length;
    const page = paper.sheetOf([start.page + 1, offset]);
    return { page, part: Math.max(0, Math.min(1, (offset - blocks[page].start) / (blocks[page].end - blocks[page].start))) };
  }, []);

  paper.size(width, zoom);
  // It opens by going to the word where the reading stopped.
  const [begin] = useState((): Target | null => (first && { page: start!.page + 1, offset: Math.round(start!.part * book.contents[start!.page].text.length) }));
  const goal = target ?? begin;
  const [aim, setAim] = useState<Target | null>(null);
  if (view.width && goal !== aim) {
    setAim(goal);
    paper.around(paper.sheetOf([goal!.page, goal!.offset ?? 0]));
  }
  const [, setTurn] = useState(0);
  const { turn } = paper;
  const { tops, total } = useMemo(() => {
    let y = 0;
    const tops = blocks.map((b, i) => { if (b.first) y += GAP; const at = y; y += paper.height(i); return at; });
    return { tops, total: y + GAP };
  }, [turn]);
  const reading = useRef(first?.page ?? 0);
  useEffect(() => (view.width ? paper.rest(reading.current, () => setTurn(paper.turn)) : undefined), [width, zoom, !view.width]);

  const pageOf = (i: number): Page => ({ ...book.contents[blocks[i].page], words: paper.words(i) });
  /** The place in the text of what is this far down a sheet: the beginning of its line. */
  const placeAt = (i: number, y: number) => { const words = paper.words(i); return (words.find((w) => w[5] >= y) ?? words.at(-1))?.[0] ?? blocks[i].start; };
  const printed = (i: number, at: number) => {
    const { page } = blocks[i];
    return book.contents[page].format!.breaks.findLast(([from]) => from <= at)?.[1] ?? book.contents[page].layout!.printed_page;
  };
  useEffect(() => { // before the first scroll
    if (view.width) onPrinted(first ? printed(first.page, start!.part * book.contents[start!.page].text.length) : printed(0, placeAt(0, view.height / 3)));
  }, [!view.width]);
  const topOf = () => {
    const { page, offset, top } = goal!;
    const sheet = paper.sheetOf([page, offset ?? 0]);
    const word = offset == null ? null : paper.words(sheet).find((w) => w[1] > offset);
    if (!word || (top && blocks[sheet].first && word[0] <= blocks[sheet].start)) return tops[sheet] - GAP;
    return tops[sheet] + word[3] - (top ? TITLE : view.height / 3);
  };
  return (
    <Scroller view={view} onView={setView} width={width} tops={tops} total={total} zoom={zoom} target={goal} topOf={topOf} start={first} onZoom={onZoom}
      onShown={() => { if (paper.turn !== turn) setTurn(paper.turn); }} // those just rendered were measured after the places were given
      onPlace={({ page: i, part }) => { const [{ page }, at] = [blocks[i], placeAt(i, part * paper.height(i))]; onPrinted(printed(i, at)); onPlace({ page, part: at / book.contents[page].text.length }); }}
      onSheet={(i) => { reading.current = i; onPlaceSeen(blocks[i].page + 1, blocks[i].start, blocks[i].end); }}
      onTap={(i, x, y) => onTouch(pageOf(i), x, y, 1)}
      sheet={(i) => <Stretch key={i} paper={paper} num={i} content={book.contents[blocks[i].page]} words={paper.words(i)} book={book} width={width} font={FONT * zoom} top={tops[i]} touched={touched} />}
      over={(box, gesture, left, sheetAt) => over(box, gesture, { left, tops, view, sheetAt, sheetOf: (place) => paper.sheetOf(place), pageOf, scaleOf: () => 1, most: 0 })} />
  );
}

const Stretch = memo(function Stretch({ paper, num, content, words, book, width, font, top, touched }: { paper: Paper; num: number; content: Page; words: Page['words']; book: Book; width: number; font: number; top: number; touched: Touched | null }) {
  const el = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { el.current!.replaceChildren(paint(content, paper.blocks[num]).el); }, [paper, num]); // the text of a book does not change while it is open
  const shown = useMemo(() => ({ ...content, words }), [content, words]);
  return (
    <div data-page={num + 1} data-chapter={content.page_num} className="absolute bg-white text-black" style={{ top, left: `max(8px, calc(50% - ${width / 2}px))`, width, height: paper.height(num) }}>
      <div ref={el} style={{ fontSize: font }} />
      <Covers content={shown} book={book} scale={1} touched={touched} />
    </div>
  );
});
