import { expect, test } from 'bun:test';
import { MANY, arrange, progressOf, readUntil } from '../src/shelf';
import type { Shelved } from '../src/store';

const book = (title: string, more: Partial<Shelved> = {}): Shelved => ({ id: title, title, authors: '', year: 0, pages: 10, pdfSize: 100, packSize: 0, added: '2026-01-01', opened: '', place: null, zoom: 1, ...more });
const titles = (books: Shelved[]) => books.map((b) => b.title);
const BOOKS = [
  book('O tempo saquarema', { authors: 'Ilmar Rohloff de Mattos', year: 1987, pdfSize: 300, opened: '2026-03-01' }),
  book('“Água e terra”', { authors: 'Eva Luz; Rui Sá', pdfSize: 100, packSize: 900, added: '2026-04-01' }),
  book('Visões da liberdade', { authors: 'Sidney Chalhoub', year: 1990, pdfSize: 500, opened: '2026-02-01' }),
  book('of Age', { authors: 'Frances M. Clarke', pdfSize: 200, opened: '2026-05-01' }),
];

test('books are found by title, authors or year, whatever the accents and the order of the words', () => {
  const find = (said: string) => titles(arrange(BOOKS, said, 'opened'));
  expect(find('  ')).toHaveLength(BOOKS.length);
  expect(find('AGUA')).toEqual(['“Água e terra”']);
  expect(find('sa rui')).toEqual(['“Água e terra”']);
  expect(find('visoes chalhoub')).toEqual(['Visões da liberdade']);
  expect(find('1987')).toEqual(['O tempo saquarema']);
  expect(find('visões mattos')).toEqual([]);
});

test('books are in the order asked, and the list that came is left as it was', () => {
  const before = titles(BOOKS);
  expect(titles(arrange(BOOKS, '', 'opened'))).toEqual(['of Age', '“Água e terra”', 'O tempo saquarema', 'Visões da liberdade']); // one never opened counts from when it came
  expect(titles(arrange(BOOKS, '', 'title'))).toEqual(['“Água e terra”', 'O tempo saquarema', 'of Age', 'Visões da liberdade']);
  expect(titles(arrange(BOOKS, '', 'size'))).toEqual(['“Água e terra”', 'Visões da liberdade', 'O tempo saquarema', 'of Age']);
  expect(titles(BOOKS)).toEqual(before);
  expect(MANY).toBe(4);
});

test('how much was read is by the pages of a PDF, and by the text of an EPUB', () => {
  expect(progressOf(book('a'))).toBeNull();
  expect(progressOf(book('a', { pages: 0, place: { page: 3, part: 0 } }))).toBeNull();
  expect(progressOf(book('a', { place: { page: 4, part: 0.9 } }))).toBe(0.5);
  expect(progressOf(book('a', { place: { page: 9, part: 0 } }))).toBe(1);
  const place = { page: 1, part: 0.5 };
  expect(readUntil(place, [100, 800, 100])).toBe(0.5);
  expect(readUntil(place, [])).toBe(0);
  expect(progressOf(book('a', { epub: true, pages: 3, place, read: 0.5 }))).toBe(0.5);
  expect(progressOf(book('a', { epub: true, pages: 3, place }))).toBe(0.5); // opened before that was kept
});
