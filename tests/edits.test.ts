// What is done to the codes themselves, as in `test_codes.py` of Cotejo. No browser.
import { expect, test } from 'bun:test';
import { codesOf, prefixesOf, readNotes } from '../src/codes';
import { Edit, Move, NewEdit, applied, below, countCodes, moveTo, movedChange, movedTags, removal, retagged, revivals, revive, saysTheSame, shownCodes, writeNote } from '../src/edits';
import type { Saved } from '../src/states';
import { codebook } from './book';

const NOW = 1000;
const edits = (...these: NewEdit[]): Edit[] => these.map((e, i) => ({ ...e, id: String(i), library: '', at: NOW + i }));
const read = (codes: string[], meta: object = {}, used: string[] = []) => ({ library: 'users/1', version: 1, at: '', hidden: false, used, ...readNotes([codebook(codes, meta as Record<string, unknown>)], used) });
const paths = (book: ReturnType<typeof read>) => codesOf(book, []).map((c) => [c.path, c.color, c.memo].filter(Boolean).join('|'));
const move = (from: string, to: string | null): Move => ({ what: 'move', from, to, head: 'cod: ' });

test('a move takes what is under the code, however it is written, and leaves the others', () => {
  expect(movedTags(['cod: Luz', 'cod:luz/Lente', 'cod: luzeiro', 'luz'], [move('luz', 'Água/luz')])).toEqual(['cod: luzeiro', 'cod: Água/luz', 'cod: Água/luz/Lente', 'luz']);
  expect(movedTags(['cod: a', 'cod: b', 'x'], [move('a', 'b')])).toEqual(['cod: b', 'x']);
  expect(movedTags(['cod: a/b', 'cod: ab'], [move('a', null)])).toEqual(['cod: ab']);
  expect(movedTags(['cod: a'], [move('a', 'b'), move('b', 'c')])).toEqual(['cod: c']);
  const same = ['cod: a'];
  expect(movedTags(same, [move('b', 'c')])).toBe(same);
  // The types stay, and of two that become one, that of the hand.
  expect(retagged([{ tag: 'cod: a', type: 1 }, { tag: 'cod: b' }, { tag: 'lida', type: 1 }], move('a', 'b'))).toEqual([{ tag: 'cod: b' }, { tag: 'lida', type: 1 }]);
  expect(retagged([{ tag: 'cod: b' }], move('a', 'b'))).toBeNull();
});

test('a new name takes the colour and the memo, and joining keeps both memos and the colour of the one that stays', () => {
  const book = read(['cod: a/x', 'cod: b', 'cod: c'], { a: { color: '#e5484d', memo: 'um', updatedAt: 5 }, 'a/x': { memo: 'xis', updatedAt: 5 }, b: { color: '#30a46c', memo: 'dois', updatedAt: 5 } });
  expect(paths(applied(book, edits(move('a', 'novo'))))).toEqual(['b|#30a46c|dois', 'c', 'novo|#e5484d|um', 'novo/x|xis']);
  const joined = applied(book, edits(move('a', 'b')));
  expect(paths(joined)).toEqual(['b|#30a46c|dois\n\n---\n\num', 'b/x|xis', 'c']);
  expect(joined.meta.get('a')).toEqual({ color: '', memo: '', removed: true, updatedAt: NOW });
  expect(paths(applied(book, edits(move('a', 'b'), move('b', 'fim'))))).toEqual(['c', 'fim|#30a46c|dois\n\n---\n\num', 'fim/x|xis']);
  const gone = applied(book, edits(move('a', null)));
  expect(paths(gone)).toEqual(['b|#30a46c|dois', 'c']);
  expect([gone.meta.get('a')!.removed, gone.meta.get('a/x')!.removed]).toEqual([true, true]);
  expect(paths(book)).toHaveLength(4); // what was given is as it was
});

test('colours and memos: what is not said stays, and what somebody wrote later counts', () => {
  const book = read(['cod: a/x', 'cod: a/y', 'cod: b'], { 'a/x': { memo: 'xis', updatedAt: 5 }, b: { color: '#30a46c', updatedAt: NOW + 9 } });
  const done = applied(book, edits({ what: 'describe', tag: 'cod: a', color: '#e5484d' }, { what: 'describe', tag: 'cod: a', color: '#3b82f6', below: true }, { what: 'describe', tag: 'cod: b', memo: 'tarde' }));
  expect(paths(done)).toEqual(['a|#e5484d', 'a/x|#3b82f6|xis', 'a/y|#3b82f6', 'b|#30a46c']);
  expect(done.codes).toContain('cod: a'); // it has a colour: it stays when those under it go
  expect(paths(applied(done, edits(move('a/x', null), move('a/y', null))))).toEqual(['a|#e5484d', 'b|#30a46c']);
  // One that had been deleted comes back.
  const old = read(['cod: b'], { velho: { removed: true, updatedAt: NOW + 50 } });
  const back = applied(old, edits({ what: 'create', tag: 'cod: velho' }, { what: 'describe', tag: 'cod: velho', memo: 'de novo' }));
  expect(paths(back)).toEqual(['b', 'velho|de novo']);
  expect(back.meta.get('velho')!.updatedAt).toBeGreaterThan(NOW + 50);
  // And if the plugin empties it, because it saw it on a highlight first, it is written again, once.
  const watched = revivals(old.meta, back.meta);
  expect(Object.keys(watched)).toEqual(['velho']);
  const emptied = read(['cod: velho'], { velho: { updatedAt: NOW + 99 } });
  expect(revive(watched, emptied)).toEqual({ again: [{ what: 'describe', tag: 'cod: velho', color: '', memo: 'de novo' }], left: {} });
  expect(revive(watched, back)).toEqual({ again: [], left: watched });
  expect(revive(watched, read([], { velho: { removed: true, updatedAt: NOW + 99 } }))).toEqual({ again: [], left: {} });
});

test('names that cannot be, and those that join', () => {
  const codes = codesOf(read(['cod: Luz/lente', 'cod: Luz/lente/lente', 'cod: Terra']), []);
  expect(moveTo(codes, 'terra', 'Terra')).toBeNull();
  expect(moveTo(codes, 'terra', 'terra')).toEqual({ move: { what: 'move', from: 'terra', to: 'terra', head: 'cod: ' }, joins: false });
  expect(moveTo(codes, 'terra', 'LUZ / chão')).toEqual({ move: { what: 'move', from: 'terra', to: 'Luz/chão', head: 'cod: ' }, joins: false });
  expect(moveTo(codes, 'terra', 'luz')).toMatchObject({ move: { to: 'Luz' }, joins: true });
  expect(() => moveTo(codes, 'luz', 'luz/outro')).toThrow('dentro dele mesmo');
  expect(() => moveTo(codes, 'terra', ' / ')).toThrow('Escreva');
  expect(() => moveTo(codes, 'terra', 'x'.repeat(256))).toThrow('longo');
  expect(() => moveTo(codes, 'luz', 'x'.repeat(245))).toThrow('longo'); // for those under it
  expect(() => moveTo(codes, 'luz/lente', 'Luz')).toThrow('nome que este tem agora'); // to do it twice would be another thing
  expect(removal(codes, 'luz').to).toBeNull();
  expect(below(codes, 'luz').map((c) => c.path)).toEqual(['Luz/lente', 'Luz/lente/lente']);
});

test('the note says all of it, keeps what is of other prefixes, and is not written when it says the same', () => {
  const old = codebook(['cod: a', 'cod: b'], { a: { color: '#e5484d', memo: 'um & <dois>\n“três”', updatedAt: 5 } });
  const book = applied(read(['cod: a', 'cod: b'], { a: { color: '#e5484d', memo: 'um & <dois>\n“três”', updatedAt: 5 } }), edits(move('b', 'c/d')));
  const note = writeNote(book, old);
  expect(prefixesOf(note)['tema:']).toEqual({ codes: ['tema: x'], meta: {} });
  const again = readNotes([note], []);
  expect(again.meta.get('a')).toEqual({ color: '#e5484d', memo: 'um & <dois>\n“três”', updatedAt: 5, removed: false });
  expect(again.codes).toEqual(['cod: a', 'cod: c/d']);
  expect(note).toContain('<li><strong>a</strong> <em>(Red)</em><br/>um &amp; &lt;dois&gt;<br/>“três”</li>\n<li><strong>c</strong></li>\n<li><strong>c › d</strong></li>');
  expect([saysTheSame(note, book), saysTheSame(old, book), saysTheSame('', book)]).toEqual([true, false, false]);
  expect(readNotes([writeNote(book)], []).codes).toEqual(['cod: a', 'cod: c/d']);
});

test('a change that waits follows the names, and the tree counts each highlight once', () => {
  const state = (...tags: string[]): Saved => ({ kind: 'highlight', color: '#ffd400', comment: '', text: 'x', tags });
  const change = { book: 'b', key: 'K', was: state('cod: a'), now: state('cod: a', 'cod: z'), at: '1' };
  expect(movedChange(change, [move('a', 'b')])).toEqual({ ...change, was: state('cod: b'), now: state('cod: b', 'cod: z') });
  expect(movedChange(change, [move('q', 'b')])).toBe(change);
  expect([...countCodes([state('cod: a/x', 'cod: a/y'), state('cod: a'), state('lida')])]).toEqual([['a', 2], ['a/x', 1], ['a/y', 1]]);
  const codes = codesOf(read(['cod: a/x', 'cod: b/y', 'cod: c']), []);
  const seen = (what: Partial<Parameters<typeof shownCodes>[1]>) => shownCodes(codes, { found: null, open: new Set(), counts: null, ...what }).map((c) => c.path);
  expect(seen({})).toEqual(['a', 'b', 'c']);
  expect(seen({ open: new Set(['a']) })).toEqual(['a', 'a/x', 'b', 'c']);
  expect(seen({ counts: new Map([['b', 1]]) })).toEqual(['b']);
  expect(seen({ found: codes.filter((c) => c.path === 'b/y') })).toEqual(['b', 'b/y']);
});
