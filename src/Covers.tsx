import type { Book, Page, Touched } from './book';
import { boxesIn } from './marks';
import { COLOURS, Range, boxesOf, markerOf, onPage, passageOf } from './text';

/** On dark paper a cover gives light instead of taking it, and less of it, so that the letters are still read. */
const faint = (opacity: number) => ({ opacity: `calc(${opacity} * var(--strength))` });

/** What is over a page, or over the stretch of one whose words `content` has: highlights, citations and notes, and the words `found` by the search. */
export function Covers({ content, book, scale, touched, found }: { content: Page; book: Book; scale: number; touched: Touched | null; found: Range | null }) {
  const cover = (range: Range | null, style: object, id: string) => {
    const part = onPage(range, content);
    return part ? boxesOf(content, part).map((b, i) => <Cover key={id + i} box={b} scale={scale} style={style} />) : null;
  };
  const chosen = new Set(touched?.citations.map((c) => c.id));
  // In an EPUB a highlight has no boxes of its own, as the lines are not always the same.
  const boxes = (h: Page['highlights'][number]) => h.boxes ?? (h.start == null ? [] : boxesIn(content, [[content.page_num, h.start], [content.page_num, h.end!]]));
  return (
    <>
      {content.highlights.map((h) => boxes(h).map((b, i) => (
        <Cover key={`h${h.key}-${i}`} box={b} scale={scale} style={h.kind === 'underline' ? { borderBottom: `2px solid ${h.color}` } : { background: h.color, ...faint(h.kind === 'highlight' ? 0.4 : 0.2) }} />
      )))}
      {book.citations.map((c) => !c.gone && cover(passageOf(c), chosen.has(c.id) ? { background: COLOURS.passage, ...faint(0.3) } : { borderBottom: `1.5px ${c.confidence === 'low' && !c.review ? 'dashed' : 'solid'} ${COLOURS.passage}99` }, `c${c.id}-`))}
      {content.notes.map((n) => cover(markerOf(n), { background: COLOURS.marker, ...faint(n.id === touched?.note?.id ? 0.7 : 0.25) }, `m${n.id}-`))}
      {touched?.note?.parts.map((p, i) => cover(p, { background: COLOURS.note, ...faint(0.28) }, `n${i}-`))}
      {found && boxesIn(content, found).map((b, i) => <Cover key={`f${i}`} box={b} scale={scale} style={{ outline: '2px solid var(--choice)', borderRadius: 2 }} />)}
    </>
  );
}

function Cover({ box: [x0, y0, x1, y1], scale, style }: { box: number[]; scale: number; style: object }) {
  return <div className="absolute pointer-events-none cover" style={{ left: x0 * scale - 1, top: y0 * scale, width: (x1 - x0) * scale + 2, height: (y1 - y0) * scale, ...style }} />;
}
