// Putting codes on the highlights with a finger, and what zotero.org gets.
import { beforeEach, expect, test } from 'bun:test';
import { wait } from './browser';
import { add, address, at, b, fine, go, library, press, settled, text } from './setup';
import { addPack, connectTo, inTheComputer, mark, noteOfCodes, only, open, panel, read, syncNow, zotero } from './zotero';

beforeEach(async () => {
  await open();
  await press('Fechar');
  await library();
});

const COLOURS = { mar: { color: '#e5484d', memo: 'O que é do mar.\nNão o porto.', updatedAt: 5 }, 'mar/navio': { color: '#30a46c', updatedAt: 5 }, velho: { removed: true, updatedAt: 9 } };
const CODES = ['cod: mar/navio', 'cod: mar/porto', 'cod: terra', 'cod: velho'];
const picker = <T>(code: string) => b.run<T>(`(() => { const d = document.querySelector('dialog'); ${code} })()`);
/** The codes that the tree shows, in order, with a mark on those of the highlight. */
const shown = () => picker<string[]>(`return [...d.querySelectorAll('[aria-label=Todos] button[aria-pressed]')].map((e) => e.getAttribute('aria-label') + (e.getAttribute('aria-pressed') === 'true' ? ' ✓' : ''))`);
const listed = () => picker<string[]>(`return [...d.querySelectorAll('li')].map((e) => e.innerText.trim())`);
const chips = () => b.run<string[]>(`[...document.querySelectorAll('[data-code]')].map((e) => e.dataset.code)`);
const said = async (what: string) => {
  await b.run(`(() => { const i = document.querySelector('dialog input'); i.focus(); i.select(); })()`);
  await b.send('Input.insertText', { text: what });
  await wait(100);
};
const tagsOf = (key: string) => zotero.items.get(key)!.tags.map((t: { tag: string }) => t.tag);

test('a code goes on and off with a touch, and Zotero gets the tag as the plugin writes it', async () => {
  noteOfCodes(CODES, COLOURS);
  inTheComputer('MARK0002', [1, 6, 0, 3], { tags: [{ tag: 'lida', type: 1 }] });
  inTheComputer('MARK0003', [1, 8, 0, 3], { tags: [{ tag: 'cod: céu' }, { tag: 'cod: céu', type: 1 }] });
  await addPack([[1, 6, 0, 3], [1, 8, 0, 3]]);
  await connectTo();
  await read();
  await b.tap(await at(6, 1));
  expect(await text()).toContain('Seu destaque · lida');
  await press('Pôr códigos');
  // The search does not take the focus, which would open the keyboard; and a deleted code is not there.
  expect(await b.run('document.activeElement.tagName')).toBe('BUTTON');
  expect(await shown()).toEqual(['céu', 'mar', 'terra']);
  await press('Memo de mar');
  expect(await picker<string>('return d.innerText')).toContain('Não o porto.');
  await press('Códigos de mar');
  expect(await shown()).toEqual(['céu', 'mar', 'mar/navio', 'mar/porto', 'terra']);
  await b.shot('codes-tree');
  await press('mar/navio');
  await press('terra');
  expect(await shown()).toEqual(['céu', 'mar', 'mar/navio ✓', 'mar/porto', 'terra ✓']);
  await press('Códigos de mar');
  expect(await picker<string>('return d.innerText')).toContain('1 dentro');
  await press('Pronto');
  expect(await chips()).toEqual(['mar/navio', 'terra']);
  expect(await b.run('getComputedStyle(document.querySelector("[data-code] span")).backgroundColor')).toBe('rgb(48, 164, 108)');
  await b.shot('codes-mark');
  await panel();
  await syncNow();
  expect(zotero.posts().at(-1)!.body).toEqual([{ key: 'MARK0002', version: expect.any(Number), tags: [{ tag: 'cod: mar/navio' }, { tag: 'cod: terra' }, { tag: 'lida', type: 1 }] }]);

  // The last ones used come first for the next highlight; taking off and undoing are one step each.
  await b.tap(await at(8, 1));
  await press('Códigos…');
  expect(await picker<string[]>(`return [...d.querySelectorAll('[aria-label=Recentes] button')].map((e) => e.getAttribute('aria-label'))`)).toEqual(['terra', 'mar/navio']);
  await press('terra');
  await b.shot('codes-recent');
  await press('Pronto');
  await press('Tirar céu');
  expect(await chips()).toEqual(['terra']);
  await press('Desfazer');
  expect(await chips()).toEqual(['céu', 'terra']);
  await panel();
  await syncNow();
  expect(tagsOf('MARK0003')).toEqual(['cod: céu', 'cod: terra']);
  await b.tap(await at(8, 1));
  await press('Tirar céu');
  await press('Tirar terra');
  await panel();
  await syncNow();
  expect(tagsOf('MARK0003')).toEqual([]);
  // The note is only read.
  expect(zotero.posts().flatMap((p) => p.body).every((i) => i.key.startsWith('MARK'))).toBe(true);
  fine();
});

test('searching, and a code that did not exist', async () => {
  noteOfCodes(CODES, COLOURS);
  await addPack();
  await connectTo();
  await read();
  await mark(6);
  await b.tap(await at(6, 1));
  await press('Pôr códigos');
  await said('NAV');
  expect(await listed()).toEqual(['mar › navio', 'Criar NAV']);
  await b.shot('codes-search');
  await said('Mar / Navio'); // another spelling is the same code
  expect(await listed()).toEqual(['mar › navio']);
  await press('mar/navio');
  await said('MAR/baía/ norte');
  await press('Criar');
  expect(await shown()).toEqual(['mar', 'mar/baía', 'mar/baía/norte ✓', 'mar/navio ✓', 'mar/porto', 'terra']);
  await press('Pronto');
  await b.until('the codes', () => zotero.items.size && only().tags.length === 2, 12000);
  expect(only().tags).toEqual([{ tag: 'cod: mar/baía/norte' }, { tag: 'cod: mar/navio' }]);
  fine();
});

test('codes put here and in the computer are added up, and what was renamed there does not come back', async () => {
  noteOfCodes(CODES, COLOURS);
  inTheComputer('MARK0002', [1, 6, 0, 3], { tags: [{ tag: 'cod: terra' }] });
  await addPack([[1, 6, 0, 3]]);
  await connectTo();
  await read();
  zotero.before = async () => false; // without internet
  await b.tap(await at(6, 1));
  await press('Códigos…');
  await press('mar');
  await press('Pronto');
  zotero.edit('MARK0002', { tags: [{ tag: 'cod: chão' }, { tag: 'cod: lá' }], annotationComment: 'do computador' });
  noteOfCodes(['cod: chão', 'cod: mar/navio'], { terra: { removed: true, updatedAt: 9 }, chão: { color: '#3b82f6', updatedAt: 9 } });
  zotero.before = async () => {};
  await panel();
  await syncNow();
  expect(tagsOf('MARK0002')).toEqual(['cod: chão', 'cod: lá', 'cod: mar']);
  await b.tap(await at(6, 1));
  expect(await chips()).toEqual(['chão', 'lá', 'mar']);
  await press('Códigos…');
  await press('Códigos de mar');
  expect(await shown()).toEqual(['chão ✓', 'lá ✓', 'mar ✓', 'mar/navio']);
  fine();
});

test('without internet the codes are there, and a new one can be used in another highlight', async () => {
  noteOfCodes(CODES, COLOURS);
  await addPack();
  await connectTo();
  await read();
  zotero.before = async () => false;
  await go('about:blank');
  await go(address());
  await settled();
  await mark(6);
  await b.tap(await at(6, 1));
  await press('Pôr códigos');
  await said('novo');
  await press('Criar');
  await press('Pronto');
  await go('about:blank');
  await go(address());
  await settled();
  await mark(8);
  await b.tap(await at(8, 1));
  await press('Pôr códigos');
  await b.until('the codes', async () => (await shown()).length > 2);
  expect(await shown()).toEqual(['mar', 'novo', 'terra']);
  expect(await picker<string>(`return getComputedStyle(d.querySelector('[aria-label=Todos] button[aria-label=mar] span')).backgroundColor`)).toBe('rgb(229, 72, 77)');
  fine();
});

test('a key that does not read notes gives the codes without colours, and the panel says so', async () => {
  zotero.readsNotes = false;
  noteOfCodes(CODES, COLOURS);
  inTheComputer('MARK0002', [1, 6, 0, 3], { tags: [{ tag: 'cod: mar/navio' }] });
  await addPack([[1, 6, 0, 3]]);
  await connectTo();
  expect(await text()).toContain('Allow notes access');
  await read();
  await b.tap(await at(6, 1));
  await press('Códigos…');
  expect(await shown()).toEqual(['mar', 'mar/navio ✓']);
  expect(await picker<string>('return d.innerText')).toContain('não lê notas');
  await press('Pronto');
  zotero.readsNotes = true; // the user changed the key, and nothing in the library
  await panel();
  await syncNow();
  expect(await text()).not.toContain('Allow notes access');
  // From here on, a library where nothing changed is asked only once.
  const { length } = zotero.asked;
  await syncNow();
  expect(zotero.asked.length).toBe(length + 1);
  fine();
});

test('without an account, the codes are those of the package and those made here', async () => {
  await add('book.pdf', 'book.stacks');
  await read();
  await mark(6);
  await b.tap(await at(6, 1));
  await press('Pôr códigos');
  expect(await picker<string>('return d.innerText')).toContain('Ainda não há códigos aqui');
  await said('primeiro');
  await press('Criar');
  expect(await shown()).toEqual(['primeiro ✓']);
  // A touch outside closes it.
  await b.tap({ x: 60, y: 300 });
  expect(await b.run('!!document.querySelector("dialog")')).toBe(false);
  expect(await chips()).toEqual(['primeiro']);
  fine();
});
