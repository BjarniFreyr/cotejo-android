// The library with many books, what each one has waiting, and what is said without internet.
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pack, pdf } from './book';
import { wait } from './browser';
import { NAME, leave as leaveEpub } from './epub';
import { enter, koofr, leave, start } from './koofr';
import { add, address, agree, at, b, boxed, fine, inSettings, folder, go, library, press, settled, shut, text } from './setup';
import { addPack, connectTo, inTheComputer, mark, open, read, still, syncNow, zotero } from './zotero';

beforeEach(async () => {
  await b.send('Network.enable');
  await press('Fechar');
  await library();
});

// Or the next test would not find the program.
afterEach(() => offline(false));

const offline = async (on: boolean) => {
  await b.send('Network.emulateNetworkConditions', { offline: on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await b.until('the browser to know it', () => b.run(`navigator.onLine === ${!on}`));
};
const shown = () => b.run<string[]>('[...document.querySelectorAll("[data-book] .font-medium")].map((e) => e.innerText)');
const badges = (title = 'An Invented Book') => b.run<string[]>(`[...[...document.querySelectorAll('[data-book]')].find((e) => e.innerText.startsWith(${JSON.stringify(title)})).querySelectorAll('[data-badge]')].map((e) => e.dataset.badge + ': ' + e.innerText.replace(/^\\S\\s*/, ''))`);
const card = (title: string) => b.run<string>(`[...document.querySelectorAll('[data-book]')].find((e) => e.innerText.startsWith(${JSON.stringify(title)})).innerText`);
const connection = () => b.run<string>('document.querySelector("[data-connection]")?.dataset.connection ?? ""');
const searched = (what: string) => b.until(`the answer to “${what}”`, () => b.run(`document.querySelector('[role=search]').dataset.said === ${JSON.stringify(what)}`));
const search = async (what: string) => {
  await b.run('(() => { const i = document.querySelector("[role=search] input"); i.focus(); i.select(); })()');
  await b.send('Input.insertText', { text: what });
  await searched(what);
};
const order = async (value: string) => {
  await b.run(`(() => { const s = document.querySelector('[role=search] select'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, '${value}'); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await b.until('the order', () => b.run(`document.querySelector('[role=search] select').value === '${value}'`));
};

test('many books are searched and put in order, and few of them have nothing over them', async () => {
  const searching = () => b.run<boolean>('!!document.querySelector("[role=search]")');
  const book = (title: string, pages: number, extra: number) => {
    const file = pdf(pages, extra);
    writeFileSync(join(folder, `${title}.pdf`), file);
    writeFileSync(join(folder, `${title}.stacks`), pack(pages, file.length, [], title));
    return [`${title}.pdf`, `${title}.stacks`];
  };
  await add(...book('Zebras', 2, 900000), ...book('Água', 3, 300000));
  expect(await searching()).toBe(false);
  await add(...book('Memória', 4, 600000));
  expect(await searching()).toBe(true);
  await order('title');
  expect(await shown()).toEqual(['Água', 'An Invented Book', 'Memória', 'Zebras']);
  await order('size');
  expect(await shown()).toEqual(['Zebras', 'Memória', 'Água', 'An Invented Book']);
  await b.shot('library-many');
  await search('memoria');
  expect(await shown()).toEqual(['Memória']);
  await search('nobody book');
  expect(await shown()).toEqual(['An Invented Book']);
  await search('nada disto');
  expect(await text()).toContain('Nenhum livro com “nada disto”');
  await press('Limpar');
  await searched('');
  expect((await shown()).length).toBe(4);
  // What comes is never hidden by a search.
  await search('zebras');
  await add(...book('Novo', 5, 100));
  await searched('');
  expect((await shown()).length).toBe(5);
  // The order is kept, and the targets are large enough for a finger.
  await go(address());
  await library();
  await b.until('the books', async () => (await shown()).length === 5);
  expect((await shown())[0]).toBe('Zebras');
  expect(await b.run<number>('Math.min(...[...document.querySelectorAll("[role=search] input, [role=search] select, [data-book] button")].map((e) => e.getBoundingClientRect().height))')).toBeGreaterThanOrEqual(40);
  fine();
});

test('a card says the format and how much was read', async () => {
  leaveEpub();
  await add('livro.epub', 'livro.stacks');
  expect(await card('An Invented Book')).toMatch(/PDF\s*Página 1 de 12 · 8%/);
  expect(await card(NAME)).toMatch(/EPUB\s*Ainda não aberto/);
  const bar = (title: string) => b.run<string | null>(`[...document.querySelectorAll('[data-book]')].find((e) => e.innerText.startsWith('${title}')).querySelector('[data-read]')?.dataset.read ?? null`);
  expect(await bar(NAME)).toBeNull();
  await press('An Invented Book');
  await settled();
  await b.run('void (document.querySelector("[data-page]").closest(".overflow-auto").scrollTop = 1e6)');
  await wait(300);
  await press('Fechar');
  await library();
  await b.until('the end', async () => (await bar('An Invented Book')) === '100');
  expect(await card('An Invented Book')).toContain('Página 12 de 12 · 100%');
  // The chapters of an EPUB are not all as long, so it is by the text.
  await press(NAME);
  await b.until('the text', () => b.run('!!document.querySelector("[data-chapter] p")'));
  await wait(800);
  await b.run('void (document.querySelector("[data-page]").closest(".overflow-auto").scrollTop += 600)');
  await wait(900);
  await press('Fechar');
  await library();
  const book = await b.run<{ read: number; place: { page: number; part: number }; pages: number }>(`new Promise((r) => { indexedDB.open('stacks-leitor').onsuccess = (e) => { const q = e.target.result.transaction('books').objectStore('books').getAll(); q.onsuccess = () => r(q.result.find((b) => b.epub)); }; })`);
  expect(book.read).toBeGreaterThan(0);
  expect(book.read).toBeLessThan(1);
  await b.until('how much', async () => (await bar(NAME)) === String(Math.round(book.read * 100)));
  fine();
});

test('each book says what waits for Zotero, what is to be chosen, and what waits for Cotejo', async () => {
  await open();
  inTheComputer('MARK0002', [1, 6, 0, 3]);
  await addPack([[1, 6, 0, 3]]);
  expect(await badges()).toEqual([]);
  // Without an account nothing waits to go: it is only said that it is here.
  await read();
  await mark(10);
  await press('Fechar');
  await library();
  await b.until('the highlight', async () => (await card('An Invented Book')).includes('1 destaque feito aqui'));
  expect(await badges()).toEqual([]);
  await connectTo(false);
  await b.until('it to wait', async () => (await badges()).join() === 'waiting: 1 mudança a enviar ao Zotero');
  expect(await card('An Invented Book')).not.toContain('feito aqui');
  await press('Excluir An Invented Book');
  expect(await agree(false)).toContain('1 mudança ainda não foi para o Zotero');

  await read();
  await b.tap(await at(6, 1));
  await press('Mudar para vermelho');
  await b.tap(await at(4, 1));
  await press('Confirmar');
  await b.until('the correction', async () => (await text()).includes('Você confirmou'));
  await press('Fechar');
  await library();
  await b.until('all of it', async () => (await badges()).length === 2);
  expect(await badges()).toEqual(['waiting: 2 mudanças a enviar ao Zotero', 'asked: 1 correção para o Cotejo']);
  zotero.edit('MARK0002', { annotationColor: '#2ea8e5' });
  await syncNow();
  expect(await badges()).toEqual(['stuck: 1 conflito com o Zotero', 'waiting: 1 mudança a enviar ao Zotero', 'asked: 1 correção para o Cotejo']);
  await b.shot('library-waiting');
  await press('Ficar com o daqui');
  await b.until('it to be settled', async () => !(await badges()).some((s) => s.startsWith('stuck')));
  await inSettings(async () => { await b.run('document.querySelector("input[type=checkbox]").click()'); await agree(); });
  await b.until('all to go', async () => (await badges()).join() === 'asked: 1 correção para o Cotejo', 15000);
  expect(await card('An Invented Book')).not.toContain('feito aqui');
  fine();
});

test('a newer package in Koofr is said in the book, once Koofr was asked', async () => {
  await start();
  await leave('An Invented Book', readFileSync(join(folder, 'book.pdf')), '2026-03-01T00:00:00Z');
  await leave('Another Book', pdf(3), '2026-02-01T00:00:00Z');
  expect(await badges()).toEqual([]);
  await enter();
  expect(await badges()).toEqual(['news: Pacote mais novo no Koofr']);
  expect(await shown()).toEqual(['An Invented Book']);
  await press('Atualizar An Invented Book');
  await b.until('it to come', async () => !(await badges()).length);
  fine();
});

test('without internet it is said calmly, and all goes on when it comes back', async () => {
  await start();
  await leave('Another Book', pdf(3), '2026-02-01T00:00:00Z');
  await enter();
  expect(await connection()).toBe('');
  await press('An Invented Book');
  await settled();
  const wide = () => b.run<number>('[...document.querySelectorAll("header button")].find((e) => e.innerText.startsWith("Zotero")).getBoundingClientRect().width');
  const before = await wide();
  koofr.before = () => false; // the one of the tests would answer all the same
  await offline(true);
  await b.until('the sign', async () => (await connection()) === 'offline');
  expect(await wide()).toBe(before); // nothing in the bar moves
  await b.shot('reader-offline');
  await press('Fechar');
  await library();
  await wait(500);
  expect(await b.run<string>('document.querySelector("header").innerText')).toContain('Sem internet');
  expect(await b.run<string>('document.querySelector("[aria-label=Koofr]").innerText')).toContain('A lista do Koofr aparece quando ela voltar.');
  expect(await b.run('!!document.querySelector("[role=alert]")')).toBe(false);
  await b.shot('library-offline');
  koofr.before = () => {};
  await offline(false);
  await b.until('the list', async () => (await text()).includes('Another Book'));
  expect(await connection()).toBe('');
  expect(koofr.asked.length).toBeGreaterThan(0);
  fine();
});

test('talking to Zotero is shown only if it takes some time', async () => {
  await open();
  await addPack();
  await connectTo();
  await read();
  let release = () => {};
  const held = new Promise<void>((r) => { release = r; });
  zotero.before = async () => { await held; };
  await mark(6);
  await b.until('the sign', async () => (await connection()) === 'busy', 12000);
  const seen = () => b.run<string>('getComputedStyle(document.querySelector("[data-connection]")).opacity');
  expect(await seen()).toBe('0');
  await wait(1000);
  expect(await seen()).toBe('1');
  await b.shot('reader-busy');
  await press('Fechar');
  await library();
  await b.until('it there too', async () => (await connection()) === 'busy');
  release();
  await b.until('the end', async () => (await connection()) === '', 12000);
  await still();
  expect(await badges()).toEqual([]);
  fine();
});

test('a question is a no unless its button is touched, and moves nothing behind it', async () => {
  const height = () => b.run<number>('document.documentElement.scrollHeight');
  const before = await height();
  await press('Excluir An Invented Book');
  await b.until('the question', boxed);
  expect(await b.run('document.activeElement.tagName')).toBe('DIALOG'); // so that a key pressed by mistake does nothing
  expect(await b.run<string>('document.querySelector("dialog").innerText')).toContain('Isto libera');
  expect(await height()).toBe(before);
  await b.shot('question');
  await shut();
  expect(await shown()).toEqual(['An Invented Book']);
  await press('Excluir An Invented Book');
  await b.until('the question', boxed);
  await b.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await b.until('it to go', async () => !(await boxed()));
  expect(await shown()).toEqual(['An Invented Book']);
  await press('Excluir An Invented Book');
  await agree();
  await b.until('the book to go', async () => !(await shown()).length);
  expect(b.dialogs).toEqual([]); // none of the browser itself
  fine();
});
