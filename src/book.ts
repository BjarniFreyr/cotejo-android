import type { Citation, Note, OutlineEntry, PageContent } from './types';
import { boxesOf, highlightsAt, markerOf, onPage, whatIsAt, wordAt } from './text';

type Mark = PageContent['highlights'][number] & { tags: string[] };
type PackedPage = { page_num: number; printed_page: string; width: number; height: number; text: string; words: PageContent['words']; highlights: Mark[] };

/** What `backend/app/services/tablet.py` of Stacks writes. */
interface Bundle {
  format: number;
  work: { title: string; authors: string | null; year: number };
  file: { size: number };
  outline: Omit<OutlineEntry, 'offset'>[];
  pages: PackedPage[];
  notes: Note[];
  citations: Citation[];
}

export interface Book extends Omit<Bundle, 'pages'> {
  sizes: { width: number; height: number; label: string }[];
  /** One per page, or none for a PDF opened alone. */
  contents: PageContent[];
}

/** What was touched: a note or some citations and, if there is one there, a highlight. */
export interface Touched { citations: Citation[]; note: Note | null; mark: Mark | null }

export async function openBook(file: File): Promise<Book> {
  let data: Bundle;
  try {
    data = JSON.parse(await new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).text());
  } catch {
    throw new Error('Não consegui abrir o pacote. Copie-o de novo para o tablet.');
  }
  if (data.format !== 1) throw new Error('Este pacote é de outra versão. Gere-o de novo no computador e copie também o leitor.');
  const notes = new Map<number, Note[]>();
  for (const n of data.notes) {
    const on = new Set(n.parts.flatMap(([a, b]) => Array.from({ length: b[0] - a[0] + 1 }, (_, i) => a[0] + i)));
    if (n.marker_page) on.add(n.marker_page);
    on.forEach((p) => notes.set(p, [...(notes.get(p) ?? []), n]));
  }
  return {
    ...data,
    sizes: data.pages.map((p) => ({ width: p.width, height: p.height, label: p.printed_page })),
    contents: data.pages.map((p) => ({ page_num: p.page_num, text: p.text, words: p.words, highlights: p.highlights, format: null, notes: notes.get(p.page_num) ?? [] })),
  };
}

/** What a finger touched. `reach` is how far, in points, it may be from the number of a note, which is much smaller than a finger. */
export function touch(book: Book, page: PageContent, x: number, y: number, reach: number): Touched | null {
  let near = null as Note | null;
  let best = reach;
  for (const n of page.notes) {
    const part = onPage(markerOf(n), page);
    for (const [x0, y0, x1, y1] of part ? boxesOf(page, part) : []) {
      const d = Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1));
      if (d < best) [near, best] = [n, d];
    }
  }
  const word = wordAt(page, x, y, 6);
  const mark = (highlightsAt(page, word?.[0] ?? null, [x, y])[0] as Mark | undefined) ?? null;
  const what = near ? { note: near } : word && whatIsAt(page, word[0], book.citations);
  if (what && 'note' in what && what.note) return { note: what.note, citations: book.citations.filter((c) => c.note_id === what.note!.id), mark };
  if (what && 'citations' in what && what.citations) return { note: null, citations: what.citations, mark };
  return mark && { note: null, citations: [], mark };
}
