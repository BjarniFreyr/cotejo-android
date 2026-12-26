// Correcting the citations: what the user says of them in the book, and how it reaches the computer.
import { expect, test } from 'bun:test';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pack } from './book';
import { wait } from './browser';
import { enter, koofr, start } from './koofr';
import { add, address, at, b, chosen, fine, folder, go, handle, library, press, quote, settled, text } from './setup';

type More = Parameters<typeof pack>[6];
const LIBRARY = [['ZOTERO01', 'Eva Luz; Rui Sá', 'A terra e a luz', 2001, 0], ['', 'Ana Prado', 'O arco', 1990, 7]];
const panel = () => b.run<string>('document.querySelector("aside")?.innerText ?? ""');
const has = (what: string) => b.until(what, async () => (await panel()).includes(what));
const place = () => b.run<string>('document.querySelector("[data-queue]")?.innerText ?? ""');
const said = (state: string) => b.until(`the requests to be ${state}`, () => b.run(`document.querySelector("[data-asked]")?.dataset.asked === "${state}"`));
async function type(id: string, value: string) {
  await b.run(`(() => { const i = document.getElementById('${id}'); i.focus(); i.select(); })()`);
  await b.send('Input.insertText', { text: value });
}
/** The same book with a package that has what these tests need. */
async function open(more: More, made?: string, marks: Parameters<typeof pack>[2] = []) {
  await press('Fechar');
  await library();
  writeFileSync(join(folder, 'cited.stacks'), pack(12, readFileSync(join(folder, 'book.pdf')).length, marks, undefined, 'ATTACH22', made, { library: LIBRARY, ...more }));
  await add('cited.stacks');
  await reopen();
}
async function reopen() {
  await press('An Invented Book');
  await settled();
}

test('the doubtful ones are checked one after the other, and what was said stays', async () => {
  await open({ low: [2, 5, 9] });
  await press('Conferir as 3 duvidosas');
  await has('p. 12');
  expect(await place()).toBe('1 de 3');
  await b.shot('correcting-queue');
  await press('Confirmar');
  await b.until('the second', async () => (await place()) === '2 de 3');
  await press('Não é citação');
  await b.until('the third', async () => (await place()) === '3 de 3');
  await press('Duvidosa anterior');
  await has('Você disse que não é citação');
  await press('Próxima duvidosa');
  await press('Confirmar');
  await b.until('the end', async () => (await text()).includes('Fim das duvidosas'));
  expect(await panel()).not.toContain('Conferir');
  expect(await panel()).toContain('3 correções feitas aqui.');
  // The last one, taken back, is doubtful again; and all is there when the book opens again.
  await press('Desfazer a última');
  await has('Conferir a duvidosa deste livro');
  await press('Fechar');
  await library();
  expect(await text()).toContain('2 correções feitas aqui.');
  await go(address());
  await library();
  await reopen();
  await has('2 correções feitas aqui.');
  await has('Conferir a duvidosa deste livro');
  fine();
});

test('the work cited is chosen from those of the computer, in one place or in all', async () => {
  await open({});
  await b.tap(await at(4, 1));
  await has('A Cited Work');
  await press('Corrigir…');
  await type('procura', 'terra eva');
  await has('no seu Zotero');
  await b.shot('correcting-form');
  await press('Eva Luz; Rui Sá');
  expect(await b.run<string[]>('["autor", "titulo", "ano"].map((i) => document.getElementById(i).value)')).toEqual(['Eva Luz', 'A terra e a luz', '2001']);
  expect(await panel()).toContain('nas outras 11 citações');
  await b.tap(await b.run('(() => { const e = document.querySelector("aside [type=checkbox]"); e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()'));
  await press('Salvar');
  await has('Você corrigiu a obra citada, em 12 lugares');
  await has('A terra e a luz, 2001');
  await b.shot('correcting-done');
  // Another thing is said of one of them, and undoing gives it back.
  await press('Não é citação');
  await has('Você disse que não é citação');
  await press('Desfazer a última');
  await has('Você corrigiu a obra citada');
  await press('Desfazer a última');
  await has('A Cited Work, 1901');
  expect(await panel()).not.toContain('Você corrigiu');
  // A work that is nowhere is written.
  await press('Corrigir…');
  await type('titulo', 'Um livro raro');
  await press('Salvar');
  await has('Um livro raro, 1901');
  await press('Voltar atrás');
  await has('A Cited Work, 1901');
  fine();
});

/** Takes a handle to the end of a word, or to its beginning. `by` is the word that it is at. */
async function pull(edge: 'start' | 'end', line: number, index: number, num = 1, by: [line: number, index: number] = edge === 'end' ? [4, 2] : [4, 0]) {
  const from = await handle(edge);
  const now = await at(...by, num, edge === 'end' ? 0.95 : 0.05);
  const to = await at(line, index, num, edge === 'end' ? 0.95 : 0.05);
  await b.drag(from, [{ x: from.x + to.x - now.x, y: from.y + to.y - now.y }]);
}

test('the passage of a citation has handles, and changes apart from the work', async () => {
  await start();
  await open({ low: [1] });
  await press('Conferir a duvidosa');
  await has('duvidosa');
  await settled();
  expect(await quote()).toBe('Here a sentence');
  await b.shot('passage-handles');
  await pull('end', 5, 2);
  expect(await quote()).toBe('Here a sentence has the number of its note. Line 5 is');
  expect(await chosen()).toBe(0);
  await has('Você mudou este trecho.');
  await b.shot('passage-moved');
  // It is still there to be checked, and what is said of the work leaves the passage alone.
  await press('Confirmar');
  await b.until('the end', async () => (await text()).includes('Fim das duvidosas'));
  await b.tap(await at(5, 1));
  await has('Você confirmou esta citação');
  expect(await quote()).toContain('Line 5 is');
  await pull('start', 3, 6);
  expect(await quote()).toBe('split between lines. Here a sentence has the number of its note. Line 5 is');
  await press('Desfazer a última');
  await b.until('the passage before', async () => (await quote()).startsWith('Here a sentence has'));
  await press('Desfazer a última');
  await b.until('only the passage', async () => !(await panel()).includes('Você confirmou'));
  expect(await quote()).toContain('Line 5 is');
  await press('Fechar');
  await library();
  await enter();
  await b.until('the request', () => koofr.requests.all.length === 1);
  expect(koofr.requests.all[0]).toMatchObject({ what: 'resize', of: [{ page: 1, quote: 'Here a sentence' }], passage: { was: 'Here a sentence', text: 'Here a sentence has the number of its note. Line 5 is', start: [1, expect.any(Number)], printed: '11' } });
  await reopen();
  await b.tap(await at(5, 1));
  await press('Voltar ao trecho de antes');
  await b.until('the first passage', async () => (await quote()) === 'Here a sentence');
  await b.until('what was taken back', () => koofr.requests.all.length === 1 && !!koofr.requests.all[0].withdrawn, 20000);
  fine();
});

test('a highlight over a citation keeps the handles, until the passage is asked for', async () => {
  await open({}, undefined, [[1, 4, 0, 1]]);
  await b.tap(await at(4, 1));
  await has('Seu destaque');
  await has('A Cited Work');
  await press('Ajustar o trecho');
  await b.until('the citation alone', async () => !(await panel()).includes('Seu destaque'));
  await wait(400);
  await pull('end', 4, 4);
  expect(await quote()).toBe('Here a sentence has the');
  // What is no citation has nothing to adjust.
  await press('Não é citação');
  await has('Você disse que não é citação');
  expect(await b.run<number>('document.querySelectorAll("[data-edge]").length')).toBe(0);
  fine();
});

test('what was rejected is no more under the finger, and the panel can take it back', async () => {
  await open({});
  await b.tap(await at(4, 0));
  await has('A Cited Work');
  await press('Não é citação');
  await has('Voltar atrás');
  await press('← Citações da página');
  await b.tap(await at(4, 0));
  expect(await panel()).toContain('Nesta página');
  expect(await panel()).toContain('não é citação');
  fine();
});

test('requests go to Koofr, one taken back is said to be, and Cotejo answers in the package', async () => {
  await start();
  await open({ low: [2] });
  await b.tap(await at(4, 1));
  await press('Confirmar');
  await press('← Citações da página');
  await said('off');
  await press('Fechar');
  await library();
  await enter();
  await b.until('the requests', () => koofr.requests.all.length === 1);
  const [first] = koofr.requests.all;
  expect(first).toMatchObject({ what: 'confirm', about: { title: 'An Invented Book', attachment: 'ATTACH22' }, of: [{ page: 1, cited: { author: 'Someone', title: 'A Cited Work', year: 1901, kind: 'work' }, review: '' }] });
  await said('sent');
  // Another, in the book, goes by itself; without internet it waits.
  await reopen();
  let tries = 0;
  koofr.before = (name) => (name.startsWith('pedidos-') && ++tries ? false : undefined);
  await press('Conferir a duvidosa');
  await press('Não é citação');
  await b.until('a try', () => tries > 0);
  await has('Esperando para ir ao Koofr');
  // It may have arrived, although the answer did not.
  koofr.before = () => {};
  await press('Desfazer a última');
  await b.until('the second taken back', () => koofr.requests.all.length === 2 && koofr.requests.all.some((r) => r.what === 'reject' && r.withdrawn), 20000);
  await said('sent');
  // The next package says what was dealt with, and has it done.
  await open({ answered: koofr.requests.all.map((r) => r.id), cited: { 2: { review: 'confirmed' } } }, '2026-05-01T00:00:00Z');
  await b.until('nothing to say', () => koofr.requests.all.length === 0, 20000);
  expect(await panel()).not.toContain('feita aqui');
  await b.tap(await at(4, 1, 2)); // where the reading was
  await has('Confirmada no Cotejo.');
  fine();
});

const field = (id: string) => b.run<string>(`document.getElementById('${id}')?.value ?? ''`);

test('a passage becomes a citation, which changes and goes away like the others', async () => {
  await start();
  await open({});
  await b.drag(await at(4, 0), [await at(4, 2, 1, 0.3)], { hold: 600 });
  await press('Criar citação');
  await has('Nova citação');
  expect(await quote()).toBe('Here a sentence');
  expect(await panel()).toContain('Someone, A Cited Work, 1901'); // the note called there
  await type('procura', 'terra eva');
  await has('no seu Zotero');
  await press('Eva Luz; Rui Sá');
  // Neither a touch on the text nor the handles lose what was said.
  await b.tap(await at(9, 2));
  await wait(500);
  await pull('end', 5, 2);
  expect(await quote()).toBe('Here a sentence has the number of its note. Line 5 is');
  expect(await field('titulo')).toBe('A terra e a luz');
  await b.shot('creating-form');
  await press('Salvar');
  await b.until('the citation', async () => (await text()).includes('Citação criada'));
  await has('1 correção feita aqui.');
  await b.shot('creating-done');
  await b.tap(await at(5, 1));
  await has('Você criou esta citação');
  expect(await panel()).toContain('A terra e a luz, 2001');
  // Its passage and its work change, a step each.
  await pull('end', 5, 4, 1, [5, 2]);
  await b.until('the passage', async () => (await quote()).endsWith('Line 5 is here only'));
  await press('Corrigir…');
  await type('titulo', 'O sal');
  await press('Salvar');
  await has('O sal, 2001');
  await press('Desfazer a última');
  await has('A terra e a luz, 2001');
  expect(await quote()).toContain('here only');
  await press('Fechar');
  await library();
  await enter();
  await b.until('the request', () => koofr.requests.all.length === 1);
  expect(koofr.requests.all[0]).toMatchObject({
    what: 'create', of: [], made: expect.any(Number), about: { attachment: 'ATTACH22' }, cited: { author: 'Eva Luz', title: 'A terra e a luz', year: 2001, key: 'ZOTERO01' },
    passage: { text: 'Here a sentence has the number of its note. Line 5 is here only', was: '', printed: '11', start: [1, expect.any(Number)] },
  });
  // It is there when the book opens again, and what may have reached the computer is taken back.
  await reopen();
  await b.tap(await at(5, 1));
  await press('Excluir');
  await b.until('it to go', async () => (await text()).includes('Citação excluída'));
  await b.until('what was taken back', () => koofr.requests.all.length === 1 && !!koofr.requests.all[0].withdrawn, 20000);
  await press('Desfazer a última');
  await has('1 correção feita aqui.');
  await b.tap(await at(5, 1));
  await has('Você criou esta citação');
  fine();
});

test('a citation that is being made may be given up, and leaves nothing', async () => {
  await open({});
  await b.drag(await at(9, 0), [await at(9, 3)], { hold: 600 });
  await press('Criar citação');
  await has('Nova citação');
  expect(await b.run<boolean>('[...document.querySelectorAll("aside button")].find((e) => e.innerText === "Salvar").disabled')).toBe(true);
  // Another passage takes the place of the first.
  await b.drag(await at(7, 0), [await at(7, 1)], { hold: 600 });
  await press('Criar citação');
  await b.until('the other passage', async () => (await quote()) === 'Line 7');
  await press('Cancelar');
  await has('Nesta página');
  expect(await b.run<number>('document.querySelectorAll("[data-edge], [data-selected]").length')).toBe(0);
  expect(await panel()).not.toContain('feita aqui');
  fine();
});

test('the safety copy has the requests, for the computer and for another tablet', async () => {
  await open({});
  await b.tap(await at(4, 1));
  await press('Não é citação');
  await has('Voltar atrás');
  await press('Fechar');
  await library();
  await b.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: folder });
  await press('Fazer uma cópia');
  const copy = await b.until('the copy', () => readdirSync(folder).find((f) => f.startsWith('cópia do leitor') && f.endsWith('.json')));
  const { format, requests } = JSON.parse(readFileSync(join(folder, copy), 'utf-8'));
  expect([format, requests.length, requests[0].what]).toEqual([1, 1, 'reject']);
  await go('about:blank');
  await b.send('Storage.clearDataForOrigin', { origin: new URL(address()).origin, storageTypes: 'all' });
  await go(address());
  await library();
  await add(copy, 'book.pdf', 'cited.stacks');
  expect(await text()).toContain('1 destaque, código ou correção recuperado');
  await reopen();
  await has('1 correção feita aqui.');
  fine();
});
