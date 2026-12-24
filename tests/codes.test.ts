// The names of the codes and the note of the codebook, as in `test_codes.py` of Cotejo. No browser.
import { expect, test } from 'bun:test';
import { above, allCodes, clean, codesOf, isCode, keyOf, pathOf, readNotes, search, tagFor, withCode, withoutCode } from '../src/codes';
import { codebook } from './book';

test('names are read as Cotejo and the plugin read them', () => {
  expect([pathOf('cod: Tema / Sub '), keyOf('COD:Tema/Sub'), pathOf('cod: a//b')]).toEqual(['Tema/Sub', 'tema/sub', 'a//b']);
  expect(above('a/b/c')).toEqual(['a', 'a/b']);
  expect(above('a//b')).toEqual([]);
  expect(clean(' cod:  Tema / dois   nomes / ')).toBe('Tema/dois nomes');
  expect([isCode('cod:'), isCode('codigo'), isCode('COD:x')]).toEqual([false, false, true]);
});

test('the list has the parents, in order, and a new code is written as the others', () => {
  const known = allCodes(['cod: b/10', 'cod: b/2', 'cod: á/x', 'cod: c', 'cod:C']);
  expect(known).toEqual(['cod: á', 'cod: á/x', 'cod: b', 'cod: b/2', 'cod: b/10', 'cod: c']);
  expect(tagFor('B / 2', known)).toBe('cod: b/2');
  expect(tagFor('Á/novo', known)).toBe('cod: á/novo');
  expect(tagFor('novo', allCodes(['cod:a']))).toBe('cod:novo');
  expect(tagFor('primeiro', [])).toBe('cod: primeiro');
  expect([tagFor(' / ', known), tagFor('x'.repeat(256), known)]).toEqual(['', '']);
});

test('two spellings are one code, also on a highlight', () => {
  expect(withCode(['cod:Mar', 'outra'], 'cod: mar')).toEqual(['cod:Mar', 'outra']);
  expect(withCode(['outra'], 'cod: mar')).toEqual(['cod: mar', 'outra']);
  expect(withoutCode(['cod:Mar', 'cod: mar', 'cod: mar/navio', 'mar'], 'mar')).toEqual(['cod: mar/navio', 'mar']);
});

test('colours and memos come from the note, the latest one, and what was deleted goes', () => {
  const first = codebook(['cod: a', 'cod: b', 'cod: c'], { a: { color: '#E5484D', memo: 'um & <dois>\n“três”', updatedAt: 5 }, b: { updatedAt: 1 } });
  const second = codebook(['cod: b', 'cod: d'], { a: { color: '#30a46c', updatedAt: 3 }, b: { removed: true, updatedAt: 9 }, c: { removed: true, updatedAt: 9 } });
  const { codes, meta } = readNotes([first, second], ['cod: c']);
  expect(codes.sort()).toEqual(['cod: a', 'cod: c', 'cod: d']);
  const book = { library: 'users/1', version: 1, at: '', used: ['cod: c', 'cod: e/f'], codes, meta, hidden: false };
  expect(codesOf(book, ['cod: só aqui', 'outra']).map((c) => c.path)).toEqual(['a', 'c', 'd', 'e', 'e/f', 'só aqui']);
  expect(codesOf(book, [])[0]).toEqual({ key: 'a', tag: 'cod: a', path: 'a', color: '#e5484d', memo: 'um & <dois>\n“três”' });
  // The editor of notes may take the mark off, and a note may be something else.
  expect(readNotes([first.replace(' data-qdacodes-store="1"', '')], []).codes).toHaveLength(3);
  expect(readNotes(['<p>nada</p><pre>{"a": 1}</pre>', '<pre>'], [])).toEqual({ codes: [], meta: new Map() });
});

test('searching finds the words in any order, first where they begin', () => {
  const codes = codesOf(undefined, ['cod: Captação/menores', 'cod: Castigo', 'cod: Navio/castigo físico', 'cod: Recastigar']);
  expect(search(codes, 'castigo').map((c) => c.path)).toEqual(['Castigo', 'Navio/castigo físico']);
  expect(search(codes, 'castig').map((c) => c.path)).toEqual(['Castigo', 'Navio/castigo físico', 'Recastigar']);
  expect(search(codes, 'menores captacao').map((c) => c.path)).toEqual(['Captação/menores']);
});
