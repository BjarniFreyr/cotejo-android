// What the search and the filters find, as data. No browser.
import { expect, test } from 'bun:test';
import type { Mark, Page } from '../src/book';
import type { Said } from '../src/requests';
import { ALL_CITED, ALL_MARKS, NO_CODE, around, filterCited, filterMarks, finder, fold, inOrder, marksOf } from '../src/search';

const page = (page_num: number, text: string, more: object = {}) => ({ page_num, text, words: [], notes: [], highlights: [], format: null, ...more }) as unknown as Page;
/** What was found, as it is in the text of the page. */
const said = (pages: Page[], asked: string, whole = false) => finder(pages).find(asked, whole, 100).hits.map((h) => pages[h.page - 1].text.slice(h.start, h.end));

test('capitals and accents do not count, and each place is the one in the real text', () => {
  const text = 'ÀS vezes a ação, e a AÇÃO; a ac\u0327a\u0303o decomposta, o ﬁm e o 𝒜ção.';
  expect(said([page(1, text)], 'acao')).toEqual(['ação', 'AÇÃO', 'ac\u0327a\u0303o', '𝒜ção']);
  expect(said([page(1, text)], 'AÇÃO')).toHaveLength(4);
  expect(said([page(1, text)], ' às  vezes ')).toEqual(['ÀS vezes']);
  expect(said([page(1, text)], 'fim e')).toEqual(['ﬁm e']); // one sign that is two letters, and what comes after it
  expect(said([page(1, text)], 'decomposta')).toEqual(['decomposta']);
  const { text: folded, at } = fold(text);
  expect(at).toHaveLength(folded.length);
});

test('words split between lines, quotation marks and the numbers of the notes do not get in the way', () => {
  const text = 'a ilumina-\nção e o guarda-\nroupa\nnovo, “dito”12 assim, em 1822–1831 e a cons\xad\ntituição d’água';
  const pages = [page(1, text, { layout: { body: [0, 200], holes: [], markers: [[text.indexOf('12'), text.indexOf('12') + 2]] } })];
  expect(said(pages, 'iluminacao')).toEqual(['ilumina-\nção']);
  expect(said(pages, 'guarda-roupa novo')).toEqual(['guarda-\nroupa\nnovo']);
  expect(said(pages, '"dito" assim')).toEqual(['“dito”12 assim']);
  expect(said(pages, '1822-1831')).toEqual(['1822–1831']);
  expect(said(pages, 'constituição')).toEqual(['cons\xad\ntituição']);
  expect(said(pages, "d'agua")).toEqual(['d’água']);
  const [hit] = finder(pages).find('iluminação', false, 1).hits;
  expect(around(pages[0], hit)).toEqual(['a ', 'iluminação', ' e o guardaroupa novo, “dito”12 assim, em 1822–1831 e a constituição d’água']);
});

test('whole words, running heads, and only the first of many', () => {
  const head = 'Da luz 7\n';
  const pages = [1, 2, 3].map((n) => page(n, `${head}Reluz a luz, a luzi-\ndia e a meia-luz. Reluz à luz`, { layout: { body: [head.length, 99], holes: [], markers: [] } }));
  expect(said(pages.slice(0, 1), 'luz')).toHaveLength(6);
  expect(said(pages.slice(0, 1), 'luz', true)).toHaveLength(3); // also after its own hyphen
  expect(said(pages.slice(0, 1), 'dia', true)).toEqual([]); // the end of a word that began in another line
  const found = finder(pages).find('luz', true, 4);
  expect([found.total, found.hits.map((h) => h.page)]).toEqual([9, [1, 1, 1, 2]]);
  expect(finder(pages).find('m', false, 9).total).toBe(0);
  expect(finder(pages).find(' - ', false, 9).total).toBe(0);
});

test('what is around is cut between words', () => {
  const text = `${'palavra '.repeat(40)}agulha${' depois'.repeat(40)}`;
  const [before, found, after] = around(page(1, text), finder([page(1, text)]).find('agulha', false, 1).hits[0]);
  expect(found).toBe('agulha');
  expect(before).toMatch(/^… (palavra )+$/);
  expect(after).toMatch(/^( depois)+ …$/);
});

const mark = (key: string, more: object) => ({ key, id: 0, kind: 'highlight', color: '#ffd400', comment: '', text: '', tags: [], ...more }) as unknown as Mark;
test('the highlights are in the order of reading, each once, and are filtered', () => {
  const boxes = [[0, 50, 10, 60]];
  const pages = [
    page(1, 'um dois', { highlights: [mark('B', { start: 4, end: 7, text: 'Ação', tags: ['cod: Luz/lente'] }), mark('A', { start: 0, end: 2, comment: 'É do Cenário', color: '#ff6666', tags: ['lida'] })] }),
    page(2, 'três quatro', { words: [[0, 4, 0, 10, 10, 20], [5, 11, 0, 45, 10, 58]], highlights: [mark('D', { kind: 'image', boxes }), mark('C', { start: 0, end: 4, tags: ['cod:luz'] }), mark('B', { start: 0, end: 2 })] }),
  ];
  const all = marksOf(pages);
  expect(all.map((l) => [l.mark.key, l.page, l.offset])).toEqual([['A', 1, 0], ['B', 1, 4], ['C', 2, 0], ['D', 2, 5]]);
  const keys = (filter: Partial<typeof ALL_MARKS>) => filterMarks(all, { ...ALL_MARKS, ...filter }).map((l) => l.mark.key).join('');
  expect([keys({}), keys({ said: 'acao' }), keys({ said: 'cenario e' }), keys({ colors: ['#ff6666'] }), keys({ commented: true })]).toEqual(['ABCD', 'B', 'A', 'A', 'A']);
  expect([keys({ codes: ['luz'] }), keys({ codes: ['luz/lente'] }), keys({ codes: [NO_CODE] }), keys({ codes: ['luz'], said: 'acao' })]).toEqual(['BC', 'B', 'AD', 'B']);
  expect([keys({ codes: ['luz/lente', NO_CODE] }), keys({ codes: ['luz', 'luz/lente'] }), keys({ codes: ['terra'] })]).toEqual(['ABD', 'BC', '']);
});

test('the citations are in the order of the book, and are filtered', () => {
  const cited = (id: number, more: object) => ({ id, cited_author_name: 'Rui Sá', cited_title: 'O cenário', cited_year: 1901, cited_kind: 'work', page_num: 1, start_page: 1, start_pos: id, review: '', confidence: 'high', ...more }) as unknown as Said;
  const all = inOrder([
    cited(5, { page_num: 2, start_page: 2 }), cited(4, { start_page: 0, start_pos: 0, cited_kind: 'letter' }), cited(3, { confidence: 'low' }),
    cited(2, { request: { what: 'confirm' }, review: 'confirmed', cited_author_name: 'Ana Prado' }), cited(1, { resized: { what: 'resize' }, cited_kind: 'law' }),
  ]);
  expect(all.map((c) => c.id)).toEqual([1, 2, 3, 4, 5]);
  const ids = (filter: Partial<typeof ALL_CITED>) => filterCited(all, { ...ALL_CITED, ...filter }).map((c) => c.id);
  expect([ids({ said: 'CENARIO sa' }), ids({ said: 'prado 1901' }), ids({ said: 'prado sá' })]).toEqual([[1, 3, 4, 5], [2], []]);
  expect([ids({ state: 'doubtful' }), ids({ state: 'here' }), ids({ primary: true }), ids({ primary: true, state: 'here' })]).toEqual([[3], [1, 2], [1, 4], [1]]);
});
