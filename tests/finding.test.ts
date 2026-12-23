// The search and the lists of the panel, in a PDF: `epub-finding.test.ts` has what is different in an EPUB.
import { beforeEach, expect, test } from 'bun:test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pack } from './book';
import { wait } from './browser';
import { current, hits, listed, listScroll, searchFor } from './lists';
import { add, at, b, fine, folder, header, library, panel, press, quote, scrolled, settled, text } from './setup';

/** Words that are only on one page. */
const CITED = {
  3: { cited_author_name: 'Júlia Ávila', cited_title: 'O império', cited_year: 1950 }, 7: { cited_kind: 'letter', cited_author_name: 'Barão de Sá' }, 9: { cited_kind: 'law', cited_title: 'Lei de 1831' },
  11: { start_page: 0, start_pos: 0, end_page: 0, end_pos: 0 },
};
const MARKED = { 0: { color: '#ff6666', comment: 'Ver também a Ação', tags: ['cod: mar/navio', 'lida'] }, 1: { tags: ['cod: terra'] }, 2: { color: '#ff6666', comment: 'De outro programa' } };
beforeEach(async () => {
  await press('Fechar');
  await library();
  const made = pack(12, readFileSync(join(folder, 'book.pdf')).length, [[8, 6, 0, 3], [2, 7, 0, 3], [5, 9, 0, 4, true], [2, 5, 0, 1]], undefined, 'ATTACH22', undefined, { marked: MARKED, low: [2, 5], cited: CITED });
  writeFileSync(join(folder, 'finding.stacks'), made);
  await add('finding.stacks');
  await press('An Invented Book');
  await settled();
});
const label = async () => /p\. \d+ · \d+\/12/.exec(await text())?.[0];

test('the text is searched without accents, a place found is gone to, and one comes back at once', async () => {
  await press('Buscar no livro');
  await b.until('the keyboard to be asked for', () => b.run('document.activeElement.tagName === "INPUT"'));
  await searchFor('ÉXAMPLE of  a word'); // split between two lines in the book
  expect(await text()).toContain('12 lugares');
  const all = await hits();
  expect(all).toHaveLength(12);
  expect(all[4]).toStartWith('p. 15');
  expect(all[4]).toContain('to give an example of a word that was split');
  expect(await b.run('document.querySelector("[data-hit] mark").innerText')).toBe('example of a word');
  await b.shot('search');
  await press('p. 15');
  await wait(500);
  expect(await label()).toBe('p. 15 · 5/12');
  expect(await current()).toStartWith('p. 15');
  // It is marked in both lines, exactly over the words.
  const boxes = await b.run<number[][]>('[...document.querySelectorAll("[data-page=\'5\'] .cover")].filter((e) => e.style.outline).map((e) => { const r = e.getBoundingClientRect(); return [r.left, r.right, r.top]; })');
  const [exam, ple, word] = [await at(2, 9, 5, 0), await at(3, 0, 5, 0), await at(3, 3, 5, 1)];
  expect(boxes).toHaveLength(2);
  expect(Math.abs(boxes[0][0] - exam.x)).toBeLessThan(3);
  expect(Math.abs(boxes[1][0] - ple.x)).toBeLessThan(3);
  expect(Math.abs(boxes[1][1] - word.x)).toBeLessThan(3);
  await b.shot('search-found');
  // From one place to another is leaving once.
  await b.run('void document.querySelectorAll("[data-hit]")[8].scrollIntoView({ block: "center" })');
  await press('p. 19');
  await wait(500);
  expect(await label()).toBe('p. 19 · 9/12');
  await press('← Voltar');
  await wait(400);
  expect(await label()).toBe('p. 11 · 1/12');
  expect(await text()).not.toContain('← Voltar');
  // Back from there to the same place, which is leaving again.
  await press('p. 19');
  await wait(500);
  expect(await text()).toContain('← Voltar');
  fine();
});

test('a place in a note says so, a running head is not found, and only some of many are shown', async () => {
  await press('Buscar no livro');
  await searchFor('running head');
  expect(await text()).toContain('Não encontrei no texto do livro.');
  await searchFor('cited work, 1901');
  expect((await hits())[0]).toStartWith('p. 11 · nota 1');
  await searchFor('li');
  expect(await text()).toContain('Mostrar mais 50');
  expect(await hits()).toHaveLength(50);
  await press('Mostrar mais 50');
  expect(await hits()).toHaveLength(100);
  await press('Só palavras inteiras');
  expect(await text()).toContain('Não encontrei');
  await searchFor('l');
  expect(await text()).toContain('Escreva pelo menos duas letras.');
  fine();
});

test('what is touched goes over the search, which comes back as it was', async () => {
  await press('Buscar no livro');
  await searchFor('sentence has the number'); // the number of the note is between them
  await b.run('void document.querySelectorAll("[data-hit]")[7].scrollIntoView({ block: "start" })');
  await wait(100);
  const down = await listScroll();
  expect(down).toBeGreaterThan(100);
  await press('p. 18');
  await wait(600);
  await b.tap(await at(4, 1, 8));
  expect(await quote()).toBe('Here a sentence');
  await press('← Busca');
  expect(await listScroll()).toBe(down);
  expect(await hits()).toHaveLength(12);
  expect(await b.run('document.querySelector("aside input").value')).toBe('sentence has the number');
  expect(await b.run('document.activeElement.tagName')).not.toBe('INPUT'); // no keyboard this time
  // Closed, nothing is marked any more.
  const marked = () => b.run<number>('[...document.querySelectorAll(".cover")].filter((e) => e.style.outline).length');
  expect(await marked()).toBe(1);
  await press('Buscar no livro');
  expect([await panel(), await marked()]).toEqual([false, 0]);
  fine();
});

test('with the screen standing, the search is at the top and the text stays where it was', async () => {
  await b.send('Emulation.setDeviceMetricsOverride', { width: 752, height: 1064, deviceScaleFactor: 2.125, mobile: true });
  try {
    await wait(600);
    await b.run('void (document.querySelector("[data-scroll]").scrollTop = 1500)');
    await wait(600);
    const line = () => b.run<number>('document.querySelector("[data-page=\'3\']").getBoundingClientRect().top');
    const before = await line();
    await press('Buscar no livro');
    await wait(300);
    expect(Math.abs((await line()) - before)).toBeLessThan(1.5);
    const [low, page] = await b.run<number[]>('[document.querySelector("aside").getBoundingClientRect().bottom, document.querySelector("[data-scroll]").getBoundingClientRect().top]');
    expect(low).toBeLessThanOrEqual(page);
    await searchFor('example');
    await b.shot('search-standing');
    await press('Painel');
    await wait(300);
    expect(Math.abs((await line()) - before)).toBeLessThan(1.5);
    await press('Destaques');
    await b.shot('marks-standing');
    expect(await b.run('document.querySelector("header").offsetHeight')).toBeLessThan(62); // the bar has one line
  } finally {
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1204, height: 612, deviceScaleFactor: 2.125, mobile: true });
  }
  fine();
});

test('the highlights of the book are listed, filtered, and opened where they are', async () => {
  await press('Destaques');
  expect((await listed()).map((l) => l.key)).toEqual(['MARK0005', 'MARK0003', 'MARK0004', 'MARK0002']);
  expect(await text()).toContain('4 destaques');
  const [, , inside, last] = await listed();
  expect(inside.text).toContain('p. 15 · dentro do PDF');
  expect(last.text).toContain('Ver também a Ação');
  expect(last.text).toContain('mar › navio');
  await b.shot('marks');
  const keys = async () => (await listed()).map((l) => l.key.slice(-1)).join('');
  await press('Só vermelho');
  expect(await keys()).toBe('42');
  expect(await text()).toContain('2 de 4 destaques');
  await searchFor('acao');
  expect(await keys()).toBe('2');
  await searchFor('');
  await press('Só vermelho');
  await press('Com comentário');
  expect(await keys()).toBe('42');
  await press('Com comentário');
  const code = async (value: string) => { await b.run(`(() => { const s = document.querySelector('aside select'); s.value = ${JSON.stringify(value)}; s.dispatchEvent(new Event('change', { bubbles: true })); })()`); await wait(100); };
  expect(await b.run<string[]>('[...document.querySelectorAll("aside option")].map((o) => o.text)')).toEqual(['Todos os códigos', 'Sem código', 'mar', 'mar › navio', 'terra']);
  await code('/');
  expect(await keys()).toBe('54');
  await code('mar'); // also what is under it
  expect(await keys()).toBe('2');
  // Opened: the page, the highlight with its handles, and its form.
  await press('p. 18');
  await wait(600);
  expect(await label()).toBe('p. 18 · 8/12');
  expect(await quote()).toBe('Line 6 is here');
  expect(await b.run('document.querySelector("aside textarea").value')).toBe('Ver também a Ação');
  expect(await b.run<number>('document.querySelectorAll("[data-edge]").length')).toBe(2);
  const [edge, word] = [await b.run<number>('document.querySelector("[data-page=\'8\']").getBoundingClientRect().top'), await at(6, 0, 8)];
  expect(word.y).toBeGreaterThan(edge);
  expect(word.y).toBeLessThan(400);
  // What is changed there is in the list, which is filtered as before.
  await press('Mudar para azul');
  await press('← Destaques');
  expect(await keys()).toBe('2');
  await code('');
  expect(await b.run('getComputedStyle(document.querySelector("[data-listed=MARK0002] > span")).borderLeftColor')).toBe('rgb(46, 168, 229)');
  // One inside the PDF opens, and has nothing to change.
  await press('p. 15');
  await wait(500);
  expect(await text()).toContain('Este destaque está dentro do arquivo PDF');
  expect(await b.run<number>('document.querySelectorAll("[data-edge]").length')).toBe(0);
  await press('← Voltar');
  await wait(400);
  expect(await label()).toBe('p. 11 · 1/12');
  fine();
});

test('a new highlight is in the list, and one deleted from it leaves', async () => {
  await b.drag(await at(6, 0), [await at(6, 3)], { hold: 600 });
  await press('Destacar em verde');
  await press('Destaques');
  expect((await listed())[0].text).toContain('Line 6 is here');
  await b.run('void document.querySelector("[data-listed]").click()');
  await wait(300);
  await press('Excluir');
  await press('← Destaques');
  expect(await listed()).toHaveLength(4);
  await press('Desfazer');
  expect(await listed()).toHaveLength(5);
  fine();
});

test('the citations of the whole book are searched, filtered and opened, and one comes back', async () => {
  const cited = () => b.run<string[]>('[...document.querySelectorAll("[data-cited]")].map((e) => e.innerText)');
  expect(await cited()).toHaveLength(1);
  await press('No livro todo');
  expect(await cited()).toHaveLength(12);
  expect(await text()).toContain('12 citações');
  await searchFor('avila IMPERIO');
  expect(await cited()).toHaveLength(1);
  expect(await text()).toContain('1 de 12 citações');
  await press('p. 13');
  await wait(500);
  expect(await label()).toBe('p. 13 · 3/12');
  expect(await quote()).toBe('Here a sentence');
  expect(await text()).toContain('Júlia Ávila');
  await press('← Citações do livro');
  expect(await cited()).toHaveLength(1);
  await press('← Voltar');
  await wait(400);
  expect(await label()).toBe('p. 11 · 1/12');
  await searchFor('');
  await press('Fontes primárias');
  expect((await cited()).map((c) => c.split('\n')[0])).toEqual(['Carta ou ofício · p. 17 · Cita', 'Legislação · p. 19 · Cita']);
  await press('Fontes primárias');
  await press('Duvidosas');
  expect(await cited()).toHaveLength(2);
  await b.shot('cited-book');
  await press('p. 12');
  await wait(400);
  await press('Confirmar');
  await wait(200);
  await press('← Citações do livro');
  expect(await cited()).toHaveLength(1);
  await press('Conferidas aqui');
  expect(await cited()).toHaveLength(1);
  expect(await text()).toContain('1 correção feita aqui.');
  await press('Desfazer');
  await b.until('none', async () => (await cited()).length === 0);
  await press('Conferidas aqui'); // it can still be turned off
  expect(await cited()).toHaveLength(12);
  // One whose passage was not found goes to its page.
  await b.run('void document.querySelector("[data-cited=\'11\']").click()');
  await wait(500);
  expect(await label()).toBe('p. 21 · 11/12');
  await press('← Citações do livro');
  await press('Nesta página');
  expect(await cited()).toHaveLength(1);
  fine();
});

test('with the pages alone the lists leave, and come back as they were', async () => {
  await press('Destaques');
  await press('Com comentário');
  await press('Aparência');
  await press('Ocultar a barra');
  expect([await header(), await panel()]).toEqual([false, false]);
  await b.tap(await at(4, 0));
  expect(await quote()).toBe('Here a sentence');
  await press('Fechar');
  expect([await header(), await panel()]).toEqual([false, false]);
  await press('Mostrar a barra');
  expect(await listed()).toHaveLength(2);
  const before = await scrolled();
  await press('Painel');
  expect(await panel()).toBe(false);
  await press('Painel');
  expect(await listed()).toHaveLength(2);
  await wait(300);
  expect(Math.abs((await scrolled()) - before)).toBeLessThan(2);
  fine();
});
