// The books of the library as they are shown: found, put in order, and how far each was read. It has no page, database or network.
import { tr } from './lang';
import { hasAll, plain } from './search';
import type { Shelved } from './store';

export type Order = 'opened' | 'title' | 'size';
export const ORDERS: [Order, string][] = [['opened', tr`Últimos abertos`], ['title', tr`Título`], ['size', tr`Tamanho ocupado`]];
/** With fewer books than these, all are seen at once, and there is nothing to search or to put in order. */
export const MANY = 4;

export const sizeOf = (b: Shelved) => b.pdfSize + b.packSize;
const last = (b: Shelved) => b.opened || b.added;
const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });
const begun = (title: string) => title.replace(/^[^\p{L}\p{N}]+/u, ''); // a title in quotation marks is among those with its first letter
const latest = (a: Shelved, b: Shelved) => (last(a) === last(b) ? 0 : last(a) < last(b) ? 1 : -1);
const ways: Record<Order, (a: Shelved, b: Shelved) => number> = { opened: latest, title: (a, b) => collator.compare(begun(a.title), begun(b.title)) || latest(a, b), size: (a, b) => sizeOf(b) - sizeOf(a) || latest(a, b) };

/** The books that have all the words asked, in their title, authors or year. */
export function arrange(books: Shelved[], said: string, order: Order): Shelved[] {
  const asked = plain(said);
  return books.filter((b) => hasAll(plain(`${b.title} ${b.authors} ${b.year || ''}`), asked)).sort(ways[order]);
}

/** How much of a book was read, from 0 to 1, or null if it was never opened. In an EPUB it is the reader who knows it, as a chapter may be much longer than another. */
export function progressOf({ place, pages, epub, read }: Shelved): number | null {
  if (!place || !pages) return null;
  return Math.min(1, epub ? read ?? (place.page + place.part) / pages : (place.page + 1) / pages);
}
/** How far in the whole text of a book a place is, given how long each of its chapters is. */
export function readUntil({ page, part }: { page: number; part: number }, lengths: number[]): number {
  const sum = (all: number[]) => all.reduce((a, b) => a + b, 0);
  return (sum(lengths.slice(0, page)) + part * (lengths[page] ?? 0)) / (sum(lengths) || 1);
}
