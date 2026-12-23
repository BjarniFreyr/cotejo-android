import { beforeEach, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { idOf } from '../src/store';
import { pack, pdf } from './book';
import { wait } from './browser';
import { add, address, at, b, fine, folder, go, library, press, settled, text } from './setup';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// A Koofr of our own, as the real one answered to `bun run koofr`.
const [USER, PASSWORD] = ['leitora@exemplo.org', 'senha de aplicação'];
const FOLDER = '/Leitor do Stacks/';
const files = new Map<string, Uint8Array>();
let asked: { url: string; range?: string }[] = [];
/** What the tablet said that it has, the last time and how many times. */
let told: { times: number; books: { id: string; title: string; attachment: string; size: number; made: string }[] } = { times: 0, books: [] };
/** Does something in the middle: gives false for the answer to be lost, or a number to answer with that error. */
let before: (name: string, range?: string) => boolean | number | void = () => {};

beforeEach(async () => {
  files.clear();
  asked = [];
  told = { times: 0, books: [] };
  before = () => {};
  await b.send('Fetch.enable', { patterns: [{ urlPattern: 'https://app.koofr.net/*' }] });
  b.on('Fetch.requestPaused', async ({ requestId, networkId, request }) => {
    const headers = Object.fromEntries(Object.entries(request.headers as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
    const url = new URL(request.url);
    const name = url.searchParams.get('path')?.replace(FOLDER, '') ?? '';
    const answer = (responseCode: number, body: Uint8Array | string = '') => b.send('Fetch.fulfillRequest', {
      requestId, responseCode, body: Buffer.from(body).toString('base64'),
      responseHeaders: Object.entries({ 'Access-Control-Allow-Origin': headers.origin ?? '*', 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Authorization, Range' }).map(([name, value]) => ({ name, value })),
    }).catch(() => {}); // the page was left
    if (request.method === 'OPTIONS') return answer(200);
    asked.push({ url: request.url, range: headers.range });
    if (headers.authorization !== `Basic ${Buffer.from(`${USER}:${PASSWORD}`).toString('base64')}`) return answer(401);
    const wrong = before(name, headers.range);
    if (wrong === false) return b.send('Fetch.failRequest', { requestId, errorReason: 'InternetDisconnected' }).catch(() => {});
    if (typeof wrong === 'number') return answer(wrong);
    if (url.pathname === '/api/v2.1/mounts') return answer(200, JSON.stringify({ mounts: [{ id: 'other', isPrimary: false }, { id: 'm-1', isPrimary: true }] }));
    if (request.method === 'POST') {
      const { filename, overwrite, autorename } = Object.fromEntries(url.searchParams);
      if (url.pathname !== '/content/api/v2.1/mounts/m-1/files/put' || filename !== 'tablet.json' || overwrite !== 'true' || autorename !== 'false') return answer(400);
      const { postData } = request.postData ? request : await b.send('Network.getRequestPostData', { requestId: networkId });
      const said = JSON.parse(/\{.*\}/s.exec(postData)![0]);
      if (said.format !== 1 || !/^\d{4}-.*T[\d:]+Z$/.test(said.at)) return answer(400);
      told = { times: told.times + 1, books: said.books };
      return answer(200, '{}');
    }
    const file = files.get(name);
    if (url.pathname !== '/content/api/v2.1/mounts/m-1/files/get' || !file) return answer(404, '{"error":{"code":"NotFound"}}');
    const range = /^bytes=(\d+)-(\d+)$/.exec(headers.range ?? '');
    return range ? answer(206, file.slice(Number(range[1]), Number(range[2]) + 1)) : answer(200, file);
  });
  await press('Fechar');
  await library();
});

/** Leaves a book there, as `pack/send.py` does. */
async function leave(title: string, file: Uint8Array, made: string, marks: Parameters<typeof pack>[2] = []) {
  const id = await idOf(new File([file as Uint8Array<ArrayBuffer>], 'x'));
  const package_ = pack(12, file.length, marks, title, 'ATTACH22', made);
  const name = `${title} [${id.slice(0, 6)}]`;
  files.set(`${name}.pdf`, file);
  files.set(`${name}.stacks`, package_);
  const index = files.has('livros.json') ? JSON.parse(new TextDecoder().decode(files.get('livros.json'))) : { format: 1, books: [] };
  index.books = [...index.books.filter((o: { id: string }) => o.id !== id), {
    id, title, authors: 'Nobody', year: 2000, attachment: 'ATTACH22', made, content: made,
    pdf: { name: `${name}.pdf`, size: file.length }, package: { name: `${name}.stacks`, size: package_.length, sha256: createHash('sha256').update(package_).digest('hex') },
  }];
  files.set('livros.json', new TextEncoder().encode(JSON.stringify(index)));
  return name;
}
async function enter(password = PASSWORD) {
  await b.until('the form', () => b.run('!!document.querySelector("[aria-label^=E-mail]")'));
  for (const [label, typed] of [['E-mail do Koofr', USER], ['Senha de aplicativo do Koofr', password]]) {
    await b.run(`(() => { const i = document.querySelector('[aria-label="${label}"]'); i.focus(); i.select(); })()`);
    await b.send('Input.insertText', { text: typed });
  }
  await press('Entrar no Koofr');
  await still();
}
/** Until it is neither looking nor downloading. */
async function still(ms = 20000) {
  await wait(150);
  await b.until('Koofr', () => b.run('!document.querySelector("[role=status]") && ![...document.querySelectorAll("button")].some((e) => ["Procurando…", "Entrando…"].includes(e.innerText))'), ms);
  await wait(150);
}
const own = () => readFileSync(join(folder, 'book.pdf'));
const kept = () => b.run<string[]>('navigator.storage.getDirectory().then((d) => d.getDirectoryHandle("stacks-leitor")).then(async (d) => { const all = []; for await (const k of d.keys()) all.push(k); return all.sort(); })');
const RED = 'rgb(255, 102, 102)';
const reds = () => b.run<number>(`[...document.querySelectorAll('[data-page] > .mix-blend-multiply')].filter((e) => e.style.background === "${RED}").length`);

test('a book comes without a cable, in parts, also when the internet fails on the way', async () => {
  const large = pdf(12, 9 << 20);
  await leave('A Large Book', large, '2026-02-01T00:00:00Z');
  await enter();
  await b.shot('koofr-list');
  let failures = 2;
  before = (name, range) => (name.endsWith('.pdf') && range?.startsWith('bytes=8388608-') && failures-- > 0 ? (failures ? false : 503) : undefined);
  await press('Baixar A Large Book');
  await still();
  expect(asked.filter((a) => a.url.includes('.pdf')).map((a) => a.range)).toEqual(['bytes=0-8388607', ...Array(3).fill(`bytes=8388608-${large.length - 1}`)]);
  expect(await text()).toContain('Tudo o que está no Koofr já está neste tablet.');
  expect(asked.filter((a) => /senha|leitora|exemplo/.test(decodeURIComponent(a.url)))).toEqual([]);
  await b.until('the news', () => told.books.length === 2);
  expect(told.books.find((o) => o.title === 'A Large Book')).toMatchObject({ attachment: 'ATTACH22', size: large.length, made: '2026-02-01T00:00:00Z' });
  await press('A Large Book');
  await settled();
  expect(await text()).not.toContain('sem o pacote');
  await b.tap(await at(4, 1));
  expect(await text()).toContain('A Cited Work');
  // It is known the next time, without the password being typed again.
  await go(address());
  await settled();
  await press('Fechar');
  await library();
  await still();
  expect(await text()).toContain('Tudo o que está no Koofr já está neste tablet.');
  // The computer is told again only when something changed, or the user asks.
  const { times } = told;
  await press('Procurar de novo');
  await still();
  expect(told.times).toBe(times + 1);
  await press('Excluir A Large Book');
  await b.until('the news', () => told.books.length === 1);
  expect(told.times).toBe(times + 2);
  fine();
});

test('of a book that is here, only a newer package comes, and what was done here stays', async () => {
  await press('An Invented Book');
  await settled();
  await b.drag(await at(6, 0), [await at(6, 3)], { hold: 600 });
  await press('Destacar em vermelho');
  await press('Fechar');
  await library();
  await leave('The Same Book', own(), '2026-03-01T00:00:00Z', [[1, 8, 0, 3]]);
  await enter();
  expect(await text()).toContain('O Stacks tem dados mais novos deste livro.');
  await press('Atualizar The Same Book');
  await still();
  expect(asked.some((a) => a.url.includes('.pdf'))).toBe(false);
  expect(await text()).toContain('Tudo o que está no Koofr já está neste tablet.');
  await press('The Same Book');
  await settled();
  expect(await reds()).toBe(1);
  fine();
});

test('what cannot be had is explained, and leaves nothing behind', async () => {
  const here = await kept();
  await enter('outra');
  expect(await text()).toContain('O Koofr não aceitou o e-mail ou a senha de aplicativo.');
  await enter();
  expect(await text()).toContain('O computador ainda não enviou nenhum livro.');
  const name = await leave('Another Book', pdf(3), '2026-02-01T00:00:00Z');
  before = () => false;
  await press('Procurar de novo');
  await still();
  expect(await text()).toContain('Sem internet, ou o Koofr não respondeu.');
  before = () => {};
  await press('Procurar de novo');
  await still();

  const whole = files.get(`${name}.pdf`)!;
  files.set(`${name}.pdf`, whole.map((c, i) => (i === 50 ? c + 1 : c)));
  await press('Baixar Another Book');
  await still();
  expect(await text()).toContain('o PDF não chegou como saiu do computador');
  files.delete(`${name}.pdf`);
  await press('Baixar Another Book');
  await still();
  expect(await text()).toContain('Este livro não está mais no Koofr.');
  files.set(`${name}.stacks`, pack(1, 1));
  await press('Baixar Another Book');
  await still();
  expect(await text()).toContain('mudou no Koofr enquanto era baixado');
  expect(await kept()).toEqual(here);
  fine();
});

test('all come at once, a book of another library is refused, and leaving forgets the password', async () => {
  writeFileSync(join(folder, 'zotero.stacks'), pack(12, own().length, [], 'An Invented Book', 'OTHERLIB'));
  await add('zotero.stacks');
  await leave('The Same Book', own(), '2026-03-01T00:00:00Z');
  await leave('Another Book', pdf(3), '2026-02-01T00:00:00Z');
  await enter();
  await press('Baixar tudo');
  await still();
  expect(await text()).toContain('está ligado a outro PDF do Zotero');
  expect((await kept()).length).toBe(4);
  await press('Sair do Koofr');
  await still();
  expect(b.dialogs.at(-1)?.message).toContain('A senha é apagada deste tablet');
  expect(await b.run('new Promise((r) => { indexedDB.open("stacks-leitor").onsuccess = (e) => { const q = e.target.result.transaction("settings").objectStore("settings").get("koofr"); q.onsuccess = () => r(q.result === undefined); }; })')).toBe(true);
  expect(await b.run('!!document.querySelector("[aria-label=\'E-mail do Koofr\']")')).toBe(true);
  fine();
});

test('a book has the name that the computer gives it', async () => {
  // The same bytes and the same answer are in `pack/test_send.py`.
  const said = await Promise.all([1000, 1500000, 3000000].map((size) => idOf(new File([Uint8Array.from({ length: size }, (_, i) => i % 251)], 'x.pdf'))));
  expect(said).toEqual(['d510b2e76b2c8f2b25240d57', '1c65ab76e0c7c3d4bce97f0a', '0a4e44d8ef0e36c82b71a860']);
});
