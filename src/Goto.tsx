import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import type { Book } from './book';
import { tr } from './lang';
import { Box, Reset } from './View';

/** Where a printed page begins; in a PDF it is a whole page, without an offset. */
interface Printed { page: number; offset: number | null; label: string }
/** What a number typed is of: the printed pages, or those of the file. */
export type Counting = 'printed' | 'file';

/** The printed pages of a book, or none if it does not have them, or if they are those of the file. */
function printedOf(book: Book | null, epub: boolean): Printed[] {
  if (epub) return book!.contents.flatMap((p) => p.format!.breaks.map(([offset, label]) => ({ page: p.page_num, offset, label })));
  const all = (book?.sizes ?? []).map(({ label }, i) => ({ page: i + 1, offset: null, label })).filter((p) => p.label);
  return all.some((p) => p.label !== String(p.page)) ? all : [];
}

/**
 * Going to a page by its number, or along the whole book. The slider moves the book only when it is let go, as a scanned page takes seconds to
 * draw, and what it did is seen behind; a number typed also closes this.
 */
export function Goto({ book, epub, count, from: start, counting, zoom, onCounting, onGo, onZoom, onClose }: {
  book: Book | null; epub: boolean; count: number;
  /** Where the reading is. The offset only counts in an EPUB, where a page is a whole chapter. */
  from: { page: number; offset: number | null };
  counting: Counting; zoom: number;
  onCounting: (counting: Counting) => void;
  onGo: (page: number, offset: number | null) => void;
  onZoom: (zoom: number) => void;
  onClose: () => void;
}) {
  const printed = useMemo(() => printedOf(book, epub), []);
  const by = printed.length ? counting : 'file';
  const [typed, setTyped] = useState('');
  const [problem, setProblem] = useState('');

  // Along the book, each page of a PDF counts one, and each chapter as many as its letters.
  const starts = useMemo(() => {
    let sum = 0;
    return Array.from({ length: count + 1 }, (_, i) => { const at = sum; sum += epub && i < count ? book!.contents[i].text.length + 1 : 1; return at; });
  }, []);
  const [along, setAlong] = useState(() => starts[start.page - 1] + (start.offset ?? 0));
  const placeAt = (along: number): [page: number, offset: number | null] => { const i = starts.findLastIndex((s, i) => i < count && s <= along); return [i + 1, epub ? along - starts[i] : null]; };
  const [there, within] = placeAt(along);
  const past = (p: { page: number; offset?: number | null }) => p.page < there || (p.page === there && (p.offset ?? 0) <= (within ?? Infinity));
  const label = epub ? printed.findLast(past)?.label : book?.sizes[there - 1].label;
  const title = book?.outline.findLast((o) => past({ page: o.page_num, offset: o.offset }))?.title;

  const slider = useRef<HTMLInputElement>(null);
  const letGo = useRef(() => {});
  letGo.current = () => onGo(...placeAt(Number(slider.current!.value)));
  useEffect(() => { // React calls every move a change; this one comes when the finger leaves
    const el = slider.current!;
    const done = () => letGo.current();
    el.addEventListener('change', done);
    return () => el.removeEventListener('change', done);
  }, []);

  const said = `${label ? `p. ${label}` : epub ? tr`Parte` : 'PDF'} · ${there}/${count}`;
  const what = by === 'printed' ? tr`Página impressa` : epub ? tr`Parte do livro` : tr`Página do PDF`;
  const [from, to] = by === 'printed' ? [printed[0].label, printed.at(-1)!.label] : ['1', String(count)];
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const wanted = typed.trim().toLowerCase();
    if (!wanted) return;
    const found = by === 'printed' ? printed.find((p) => p.label.toLowerCase() === wanted) : /^\d+$/.test(wanted) && +wanted >= 1 && +wanted <= count ? { page: +wanted, offset: null } : null;
    if (!found) { setProblem(by === 'printed' ? tr`Este livro não tem a página ${typed.trim()}` : tr`Escreva um número de 1 a ${count}`); return; }
    onGo(found.page, found.offset);
    onClose();
  };
  return (
    <Box name={tr`Ir para`} className="inset-x-0 mx-auto w-[520px] backdrop:bg-black/25" onClose={onClose}>
      <div className="flex items-center gap-2">
        <h2 className="title flex-1">{tr`Ir para`}</h2>
        <Reset epub={epub} zoom={zoom} onZoom={onZoom} />
        <button className="btn" onClick={onClose}>{tr`Fechar`}</button>
      </div>
      <div>
        <p className="flex gap-3 text-sm" data-along><span className="tabular-nums whitespace-nowrap">{said}</span><span className="flex-1 min-w-0 truncate text-muted">{title}</span></p>
        <input ref={slider} type="range" className="slider" aria-label={tr`Posição no livro`} aria-valuetext={said} min={0} max={starts[count] - 1} value={along} onChange={(e) => setAlong(Number(e.target.value))} />
      </div>
      {printed.length > 0 && (
        <div className="flex gap-2" role="group" aria-label={tr`Contar por`}>
          {(['printed', 'file'] as const).map((c) => <button key={c} className={`btn flex-1 ${by === c ? '!border-accent' : ''}`} aria-pressed={by === c} onClick={() => { onCounting(c); setProblem(''); }}>{c === 'printed' ? tr`Página impressa` : epub ? tr`Parte do livro` : tr`Página do PDF`}</button>)}
        </div>
      )}
      <form className="flex gap-2" onSubmit={submit}>
        {/* Some printed pages are in roman numerals, which the keyboard of numbers does not have. */}
        <input className="field !text-base h-11" inputMode={by === 'file' || printed.every((p) => /^\d+$/.test(p.label)) ? 'numeric' : 'text'} enterKeyHint="go" autoComplete="off" autoCapitalize="none" aria-label={what} placeholder={tr`${what}: ${from} a ${to}`} value={typed} onChange={(e) => { setTyped(e.target.value); setProblem(''); }} />
        <button className="btn btn-primary shrink-0 !px-6">{tr`Ir`}</button>
      </form>
      {problem && <p className="text-sm text-[#ffb4b4]" role="alert">{problem}</p>}
    </Box>
  );
}
