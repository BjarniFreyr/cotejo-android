import { beforeEach, expect, test } from 'bun:test';
import { idOf } from '../src/store';
import { pack, pdf } from './book';
import { enter, files, koofr, leave, start, still } from './koofr';
import { add, address, at, b, fine, folder, go, library, press, settled, text } from './setup';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

beforeEach(async () => {
  await start();
  await press('Fechar');
  await library();
});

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
  koofr.before = (name, range) => (name.endsWith('.pdf') && range?.startsWith('bytes=8388608-') && failures-- > 0 ? (failures ? false : 503) : undefined);
  await press('Baixar A Large Book');
  await still();
  expect(koofr.asked.filter((a) => a.url.includes('.pdf')).map((a) => a.range)).toEqual(['bytes=0-8388607', ...Array(3).fill(`bytes=8388608-${large.length - 1}`)]);
  expect(await text()).toContain('Tudo o que está no Koofr já está neste tablet.');
  expect(koofr.asked.filter((a) => /senha|leitora|exemplo/.test(decodeURIComponent(a.url)))).toEqual([]);
  await b.until('the news', () => koofr.told.books.length === 2);
  expect(koofr.told.books.find((o) => o.title === 'A Large Book')).toMatchObject({ attachment: 'ATTACH22', size: large.length, made: '2026-02-01T00:00:00Z' });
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
  const { times } = koofr.told;
  await press('Procurar de novo');
  await still();
  expect(koofr.told.times).toBe(times + 1);
  await press('Excluir A Large Book');
  await b.until('the news', () => koofr.told.books.length === 1);
  expect(koofr.told.times).toBe(times + 2);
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
  expect(koofr.asked.some((a) => a.url.includes('.pdf'))).toBe(false);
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
  koofr.before = () => false;
  await press('Procurar de novo');
  await still();
  expect(await text()).toContain('Sem internet, ou o Koofr não respondeu.');
  koofr.before = () => {};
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
