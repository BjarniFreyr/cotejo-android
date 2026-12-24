import { ComponentProps, MouseEvent, memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Book, Page, Touched } from './book';
import { Covers } from './Covers';
import type { Over, Target } from './Pages';
import { Enlarged } from './Enlarged';
import { FONT, Paper, blocksOf, paint } from './paper';
import { Picture, fill } from './pictures';
import { Scroller, Spot } from './Scroller';
import type { Range } from './text';

const GAP = 12; // between a chapter and the next
const TITLE = 24; // over a title that was gone to
const LINE = 38; // the widest column, in letters of the size of the font

/** An EPUB: its chapters as text, one under the other. The zoom is of the letters, and the lines always fit the screen. */
export function Chapters({ file, book, zoom, target, touched, found, start, onPlace, onZoom, onPlaceSeen, onPrinted, onTouch, onDrawn, over, room, second }: {
  /** The EPUB, which has the pictures. */
  file: Blob;
  book: Book;
  zoom: number;
  target: Target | null;
  touched: Touched | null;
  /** What the search found and was gone to. */
  found: Range | null;
  /** Where the reading stopped: the page, from 0, and how far in its text, from 0 to 1, whatever the size of the letters is. */
  start: Spot | null;
  onPlace: (place: Spot) => void;
  onZoom: (zoom: number) => void;
  /** The page, from 1, and what of its text is on the sheet being read. */
  onPlaceSeen: (page: number, from: number, to: number) => void;
  /** The number of the printed page being read, or nothing where the book does not have them. */
  onPrinted: (label: string) => void;
  /** Without a page when it was beside them. */
  onTouch: (page: Page | null, x: number, y: number, scale: number) => void;
  onDrawn: (sheet: number, ms: number) => void;
  over: Over;
  /** As in `Pages`. */
  room: number;
  second: ComponentProps<typeof Scroller>['second'];
}) {
  const [view, setView] = useState({ width: 0, height: 0 });
  const [paper] = useState(() => new Paper(blocksOf(book.contents), book.contents, (i, ms) => onDrawn(i + 1, ms)));
  const { blocks } = paper;
  useEffect(() => { paper.open(); return () => paper.close(); }, []);
  const width = Math.max(200, Math.min((room || view.width) - 16, Math.round(LINE * FONT * zoom)));
  const first = useMemo((): Spot | null => {
    if (!start || !book.contents[start.page]) return null;
    const offset = start.part * book.contents[start.page].text.length;
    const page = paper.sheetOf([start.page + 1, offset]);
    return { page, part: Math.max(0, Math.min(1, (offset - blocks[page].start) / (blocks[page].end - blocks[page].start || 1))) };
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
    if (!offset && (top || offset == null)) return tops[paper.firstOf(page)] - GAP;
    const sheet = paper.sheetOf([page, offset!]);
    const words = paper.words(sheet);
    const word = words.find((w) => w[1] > offset!) ?? words.at(-1);
    if (!word) return tops[sheet] - GAP;
    return tops[sheet] + word[3] - (top ? TITLE : view.height / 3);
  };
  const [enlarged, setEnlarged] = useState<Picture | null>(null);
  return (<>
    <Scroller room={room} second={second} view={view} onView={setView} width={width} tops={tops} total={total} zoom={zoom} target={goal} topOf={topOf} start={first} onZoom={onZoom}
      onShown={() => { if (paper.turn !== turn) setTurn(paper.turn); }} // those just rendered were measured after the places were given
      onPlace={({ page: i, part }) => { const [{ page }, at] = [blocks[i], placeAt(i, part * paper.height(i))]; onPrinted(printed(i, at)); onPlace({ page, part: at / (book.contents[page].text.length || 1) }); }}
      onSheet={(i) => { reading.current = i; onPlaceSeen(blocks[i].page + 1, blocks[i].start, blocks[i].end); }}
      onTap={(i, x, y) => onTouch(pageOf(i), x, y, 1)} onBeside={() => onTouch(null, 0, 0, 1)}
      sheet={(i) => <Stretch key={i} file={file} onPicture={setEnlarged} paper={paper} num={i} content={book.contents[blocks[i].page]} words={paper.words(i)} book={book} width={width} font={FONT * zoom} top={tops[i]} touched={touched} found={found?.[0][0] === blocks[i].page + 1 ? found : null} />}
      over={(box, gesture, left, sheetAt) => over(box, gesture, { left, tops, view, sheetAt, sheetOf: (place) => paper.sheetOf(place), pageOf, scaleOf: () => 1, most: 0 })} />
    {enlarged && <Enlarged file={file} picture={enlarged} onClose={() => setEnlarged(null)} />}
  </>);
}

const Stretch = memo(function Stretch({ file, onPicture, paper, num, content, words, book, width, font, top, touched, found }: { file: Blob; onPicture: (picture: Picture) => void; paper: Paper; num: number; content: Page; words: Page['words']; book: Book; width: number; font: number; top: number; touched: Touched | null; found: Range | null }) {
  const el = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { // the text of a book does not change while it is open
    const block = paper.blocks[num];
    const { el: painted } = paint(content, block);
    el.current!.replaceChildren(painted);
    const off = [...painted.querySelectorAll<HTMLElement>('[data-picture]')].map((box) => fill(box, file, block.pictures[Number(box.dataset.picture)]));
    return () => off.forEach((f) => f());
  }, [paper, num, file]);
  /** A picture that was touched is shown alone. One in the middle of a line is as a letter. */
  const enlarge = (e: MouseEvent) => {
    const box = (e.target as HTMLElement).closest<HTMLElement>('[data-picture]');
    const picture = box && box.dataset.missing === undefined ? paper.blocks[num].pictures[Number(box.dataset.picture)] : null;
    if (!picture || picture.inline) return;
    e.stopPropagation();
    onPicture(picture);
  };
  const shown = useMemo(() => ({ ...content, words }), [content, words]);
  return (
    <div data-page={num + 1} data-chapter={content.page_num} className="sheet absolute" style={{ top, left: `max(8px, calc(50% - ${width / 2}px))`, width, height: paper.height(num) + (paper.blocks[num].last ? 0 : 1) }}>{/* one more, or a line of the background is seen between two */}
      <div ref={el} style={{ fontSize: font }} onClick={enlarge} />
      <Covers content={shown} book={book} scale={1} touched={touched} found={found} />
    </div>
  );
});
