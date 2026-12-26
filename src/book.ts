import { tr } from './lang';
import type { Look, Citation, Note, OutlineEntry, PageContent } from './types';
import type { Addresses } from './address';
import { keyed } from './marks';
import type { Picture } from './pictures';
import type { Listed, Said } from './requests';
import { Range, boxesOf, highlightsAt, markerOf, onPage, whatIsAt, wordAt } from './text';

/** What `FORMAT` 2 has of a highlight and 1 did not: how it is in Zotero. One inside the PDF itself (`embedded`) cannot be changed, as Zotero would undo it. */
interface InZotero { key: string; embedded: boolean; label: string; sort: string; position: string }
type Packed = PageContent['highlights'][number] & { tags: string[] } & Partial<InZotero>;
/** `key` says which highlight it is, also in the next package of the same book: see `keyed` in marks.ts. */
export type Mark = Packed & { key: string };
/** What `FORMAT` 2 has of a page and 1 did not, to say where a passage is as Zotero does. An EPUB (`FORMAT` 3) has no sizes and no `matrix`: see `address`. */
interface Layout {
  height: number;
  width: number;
  /** The number printed on it. */
  printed_page: string;
  /** From the coordinates of the file, which are those of Zotero, to the page as it is seen. */
  matrix: number[];
  /** Where the text begins and ends, without the running head and foot. */
  body: [start: number, end: number];
  /** The notes, which the text goes around. */
  holes: [start: number, end: number][];
  /** The numbers that call the notes, which are not part of what the text says. */
  markers: [start: number, end: number][];
}
/** `address` is of an EPUB: what gives the places of Zotero, or null where no highlight can be made; `pictures` and `look`, too, and not in the first packages. */
export type Page = Omit<PageContent, 'highlights'> & { highlights: Mark[]; layout?: Layout; address?: Addresses | null; pictures?: Picture[]; look?: Look };
type PackedPage = { page_num: number; printed_page: string; text: string; highlights: Packed[]; words?: PageContent['words']; format?: PageContent['format']; address?: Addresses | null; pictures?: Picture[]; look?: Look } & Partial<Layout>;

/** What `backend/app/services/tablet.py` of Cotejo writes. */
interface Bundle {
  format: number;
  work: { title: string; authors: string | null; year: number };
  /** When it was made, and how many times Cotejo had read the work: not in `FORMAT` 1. */
  made?: string;
  reading?: number;
  /** `attachment` is the key of the PDF in Zotero, empty if it did not come from there. */
  file: { size: number; attachment?: string };
  outline: (Omit<OutlineEntry, 'offset'> & { offset?: number })[];
  pages: PackedPage[];
  notes: Note[];
  citations: Citation[];
  /** The works of Cotejo and of Zotero, to say which one is cited, and the requests of the tablet that Cotejo has dealt with. Not in the first packages of `FORMAT` 2. */
  library?: Listed[];
  answered?: string[];
}

export interface Book extends Omit<Bundle, 'pages' | 'citations'> {
  citations: Said[];
  /** None in an EPUB, which has only text. */
  sizes: { width: number; height: number; label: string }[];
  /** One per page, or none for a PDF opened alone. */
  contents: Page[];
}
/** Whether it is an EPUB: its pages are the files of the book, usually chapters. */
export const isEpub = (book: Pick<Bundle, 'format'> | null) => book?.format === 3;

/** What was touched: a note or some citations and, if there is one there, a highlight, by its key as it may change. */
export interface Touched { citations: Said[]; note: Note | null; mark: string | null; /** The passage of a citation that is being made, and then there is nothing else. */ making?: Range }

export async function openBook(file: Blob): Promise<Book> {
  let data: Bundle;
  try {
    data = JSON.parse(await new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).text());
  } catch {
    throw new Error(tr`Não consegui abrir o pacote. Copie-o de novo para o aparelho e adicione-o outra vez.`);
  }
  if (![1, 2, 3].includes(data.format)) throw new Error(tr`Este pacote é de outra versão. Atualize o leitor ou gere o pacote de novo no computador.`);
  const notes = new Map<number, Note[]>();
  for (const n of data.notes) {
    const on = new Set(n.parts.flatMap(([a, b]) => Array.from({ length: b[0] - a[0] + 1 }, (_, i) => a[0] + i)));
    if (n.marker_page) on.add(n.marker_page);
    on.forEach((p) => notes.set(p, [...(notes.get(p) ?? []), n]));
  }
  const highlights = keyed(data.pages);
  return {
    ...data,
    sizes: isEpub(data) ? [] : data.pages.map((p) => ({ width: p.width!, height: p.height!, label: p.printed_page })),
    contents: data.pages.map((p, i) => ({
      page_num: p.page_num, text: p.text, words: p.words ?? [], highlights: highlights[i], format: p.format ?? null, address: p.address, pictures: p.pictures, look: p.look, notes: notes.get(p.page_num) ?? [],
      // A page that was only looked at, without a text of its own, has no matrix.
      layout: p.format || p.matrix?.length ? { width: p.width ?? 0, height: p.height ?? 0, printed_page: p.printed_page, matrix: p.matrix ?? [], body: p.body!, holes: p.holes!, markers: p.markers! } : undefined,
    })),
  };
}

/** What a finger touched. `reach` is how far, in points, it may be from the number of a note, which is much smaller than a finger. */
export function touch(book: Book, page: Page, x: number, y: number, reach: number): Touched | null {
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
  const mark = (highlightsAt(page, word?.[0] ?? null, [x, y]) as Mark[])[0]?.key ?? null;
  const what = near ? { note: near } : word && whatIsAt(page, word[0], book.citations.filter((c) => !c.gone));
  if (what && 'note' in what && what.note) return { note: what.note, citations: book.citations.filter((c) => c.note_id === what.note!.id), mark };
  if (what && 'citations' in what && what.citations) return { note: null, citations: what.citations, mark };
  return mark === null ? null : { note: null, citations: [], mark };
}

/** Where a link of the book leads, when a finger touches one: its page and the place in the text. */
export function linkAt(page: Page, x: number, y: number): [page: number, offset: number] | null {
  const word = page.look?.links.length ? wordAt(page, x, y, 6) : null;
  const link = word && page.look!.links.find(([start, end]) => start < word[1] && end > word[0]);
  return link ? [link[2], link[3]] : null;
}
