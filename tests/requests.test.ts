import { expect, test } from 'bun:test';
import { Listed, Making, Name, Request, Wish, backTo, doubtful, isOpen, make as made, namesOf, noteOf, searcher, wish, wishes, withRequests } from '../src/requests';
import type { Citation, Note } from '../src/types';

let last = 0;
const id = () => `R${++last}`;
const about = { book: 'b', about: { title: 'Um livro', attachment: 'ATTACH22', size: 9 } };
const make = (n: number, more: Partial<Citation> = {}): Citation => ({
  id: n, page_num: n, printed_page: String(n + 10), cited_work_id: null, cited_author_name: 'Ana Prado', cited_title: 'O mar', cited_year: 1990, cited_zotero_key: '', cited_kind: 'work', confidence: 'low', review: '',
  quote_passage: 'Um trecho', origins: [{ page: n, pos: 5, note: String(n), raw: 'Prado, O mar' }], ...more,
}) as Citation;
const ALL = [1, 2, 3, 4].map((n) => make(n));
const names = namesOf(ALL);
const name = (...ids: number[]): Name[] => ids.map((n) => names.get(n)!);
const over = (requests: Request[], citations = ALL) => withRequests(citations, namesOf(citations), requests);
const OTHER: Wish = { what: 'update', cited: { author: 'Eva Luz', title: 'A terra', year: 2001, kind: 'work', key: 'ZOTERO01', work: 7 } };

test('what the user said goes over the package, and only the last word on each citation counts', () => {
  let r = wish([], about, name(1), { what: 'confirm' }, id);
  r = wish(r, about, name(2), { what: 'reject' }, id);
  r = wish(r, about, name(3, 4), OTHER, id);
  expect(over(r).citations.map((c) => [c.review, !!c.gone, c.cited_title, c.cited_work_id])).toEqual([['confirmed', false, 'O mar', null], ['', true, 'O mar', null], ['corrected', false, 'A terra', 7], ['corrected', false, 'A terra', 7]]);
  expect(over(r).citations.some(doubtful)).toBe(false);
  r = wish(r, about, name(1), { what: 'reject' }, id);
  expect(r.map((x) => [x.what, x.of.length])).toEqual([['reject', 1], ['update', 2], ['reject', 1]]);
  // One of many leaves the others as they were.
  r = wish(r, about, name(4), null, id);
  expect(over(r).citations.map((c) => c.request?.what)).toEqual(['reject', 'reject', 'update', undefined]);
  expect(over([]).citations).toEqual(ALL);
});

test('what may have reached the computer is withdrawn, and does not vanish', () => {
  const sent = wish([], about, name(1, 2), OTHER, id).map((r) => ({ ...r, sent: true }));
  const r = wish(sent, about, name(1), { what: 'confirm' }, id);
  expect(r.map((x) => [x.what, x.of.length, !!x.withdrawn, !!x.sent])).toEqual([['update', 2, true, true], ['update', 1, false, false], ['confirm', 1, false, false]]);
  expect(new Set(r.map((x) => x.id)).size).toBe(3);
  expect(over(r).citations.map((c) => c.request?.what)).toEqual(['confirm', 'update', undefined, undefined]);
  // What was withdrawn is not withdrawn again.
  expect(wish(r, about, name(1, 2), null, id)).toEqual([r[0]]);
});

test('what is said of the passage and what is said of the work leave each other alone', () => {
  const moved: Wish = { what: 'resize', passage: { start: [1, 0], end: [2, 9], text: 'Outro trecho', was: 'Um trecho', printed: '12' } };
  const both = wish(wish([], about, name(1), moved, id), about, name(1, 2), OTHER, id);
  expect(over(both).citations[0]).toMatchObject({ cited_title: 'A terra', quote_passage: 'Outro trecho', start_page: 1, end_page: 2, printed_page: '12', review: 'corrected' });
  expect(over(wish(both, about, name(1, 2), null, id)).citations[0]).toMatchObject({ cited_title: 'O mar', quote_passage: 'Outro trecho' });
  expect(over(wish(both, about, name(1), null, id, 'passage')).citations[0]).toMatchObject({ cited_title: 'A terra', quote_passage: 'Um trecho' });
  // A passage alone leaves the work to be confirmed.
  const [c] = over(wish([], about, name(1), moved, id)).citations;
  expect([isOpen(c), doubtful(c), isOpen(over(both).citations[0])]).toEqual([true, false, false]);
  // The next package has the passage, and the citation reviewed for it: what was said of the work is still of it.
  expect(over(wish([], about, name(1), { what: 'reject' }, id), [make(1, { review: 'corrected', quote_passage: 'Outro trecho' })])).toMatchObject({ citations: [{ gone: true }], lost: 0 });
  const before = wishes(both, name(1), 'passage');
  expect(over(backTo(wish(both, about, name(1), null, id, 'passage'), about, before, id)).citations[0].quote_passage).toBe('Outro trecho');
});

test('a citation made here is one more, and each change of it is a request in place of the last', () => {
  const luz: Making = { cited: OTHER.cited!, passage: { start: [1, 4], end: [2, 9], text: 'Outro trecho', was: '', printed: '12' } };
  const note = (id: number, marker_page: number, marker_start: number) => ({ id, number: String(id), text: 'Luz, A terra', marker_page, marker_start }) as Note;
  const notes = [note(1, 1, 3), note(2, 1, 4), note(3, 2, 12), note(4, 2, 13), note(5, 0, 0)];
  expect([noteOf(notes, [[1, 4], [2, 9]])?.id, noteOf(notes, [[1, 4], [1, 9]])?.id, noteOf(notes, [[3, 0], [3, 9]])]).toEqual([3, 2, null]);
  let r = made(wish([], about, name(1), { what: 'confirm' }, id), about, -5, luz, id);
  expect(r[1]).toMatchObject({ what: 'create', of: [], made: -5, ...luz });
  const all = withRequests(ALL, names, r, notes);
  expect([all.lost, all.citations.length, all.citations[0].review]).toEqual([0, 5, 'confirmed']);
  expect(all.citations[4]).toMatchObject({ id: -5, made: -5, cited_title: 'A terra', cited_work_id: 7, quote_passage: 'Outro trecho', start_page: 1, end_pos: 9, page_num: 2, printed_page: '12', review: 'created', note_id: 3 });
  expect([isOpen(all.citations[4]), doubtful(all.citations[4])]).toEqual([false, false]);
  // While nobody may have it, it is only replaced; after that, what it was is taken back.
  r = made(r, about, -5, { ...luz, cited: { ...luz.cited, title: 'O sal' } }, id);
  expect(r.map((x) => [x.what, x.cited?.title])).toEqual([['confirm', undefined], ['create', 'O sal']]);
  r = made(r.map((x) => ({ ...x, sent: true })), about, -5, luz, id);
  expect(r.map((x) => [x.what, x.cited?.title, !!x.withdrawn])).toEqual([['confirm', undefined, false], ['create', 'O sal', true], ['create', 'A terra', false]]);
  expect(over(r).citations.length).toBe(5);
  expect(over(made(r, about, -5, null, id)).citations.length).toBe(4);
  // What is said of the others leaves it alone.
  expect(over(wish(r, about, name(1, 2), { what: 'reject' }, id)).citations.length).toBe(5);
});

test('undoing puts back what was wanted of each one', () => {
  const first = wish(wish([], about, name(1), { what: 'confirm' }, id), about, name(2, 3), { what: 'reject' }, id);
  const before = wishes(first, name(1, 2, 3, 4));
  const after = wish(first, about, name(1, 2, 3, 4), OTHER, id);
  expect(over(after).citations.every((c) => c.cited_title === 'A terra')).toBe(true);
  expect(over(backTo(after, about, before, id)).citations.map((c) => c.request?.what)).toEqual(['confirm', 'reject', 'reject', undefined]);
});

test('a citation is known in another package, whatever its number, and one that changed is not', () => {
  const r = wish(wish([], about, name(1), { what: 'reject' }, id), about, name(2), { what: 'confirm' }, id);
  const again = [make(2, { id: 91, origins: [{ page: 2, pos: 80, note: '2', raw: 'Prado, O mar' }] }), make(1, { id: 92, cited_title: 'O mar alto' })];
  expect(over(r, again)).toMatchObject({ citations: [{ id: 91, review: 'confirmed' }, { id: 92, cited_title: 'O mar alto' }], lost: 1 });
  // Two that are the same in everything are still two, and one without an origin cannot be named.
  const twins = [make(1), make(1, { id: 2 }), make(3, { origins: undefined })];
  const own = namesOf(twins);
  expect([...own.keys()]).toEqual([1, 2]);
  expect(withRequests(twins, own, wish([], about, [own.get(2)!], { what: 'reject' }, id)).citations.map((c) => !!c.gone)).toEqual([false, true, false]);
});

test('the work is found among those of Cotejo, of this book and of Zotero', () => {
  const library: Listed[] = [['KEY1', 'David Hale', 'Children at Sea', 1998, 4], ['KEY2', 'Júlia Hale; Rui Sá', 'Crianças no mar', 2003, 0]];
  const search = searcher([make(1, { cited_author_name: 'Carla Nunes', cited_title: 'Livro 3 do mar', cited_year: 1983, confidence: 'high' }), make(2, { cited_title: 'Lixo do mar' })], library);
  const found = (q: string) => search(q).map((o) => [o.cited.title, o.source]);
  expect(found('hale children')[0]).toEqual(['Children at Sea', 'acervo']);
  expect(found('CRIANCAS')).toEqual([['Crianças no mar', 'zotero']]);
  expect(found('livro nunes 1983')[0]).toEqual(['Livro 3 do mar', 'obra']);
  expect(found('lixo')).toEqual([]); // what is doubtful is not offered
  expect([found('zz'), found('xadrez')]).toEqual([[], []]);
});
