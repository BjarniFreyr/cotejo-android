import { beforeEach, expect, test } from 'bun:test';
import { wait } from './browser';
import { NAME, begin, epub, epubPack, find, read, ready, where } from './epub';
import { enter, put, start, still as downloaded } from './koofr';
import { address, b, fine, go, press, quote, scrolled, shut, text, type } from './setup';

beforeEach(begin);

test('an EPUB is read as text, with its notes and citations', async () => {
  await read();
  expect(await b.run('getComputedStyle(document.querySelector("[data-chapter] h2")).fontWeight')).toBe('600');
  expect(await b.run('document.querySelector("[data-chapter] i").textContent')).toBe('trabalho a bordo');
  expect(await text()).toContain('p. 11 · 1/3');
  const { x, y } = await where(1, '2 Depois'); // the number of the second note
  await b.tap({ x, y });
  expect(await text()).toContain('Livro do mar');
  expect(await text()).toContain('2. Rui Sá, Livro do mar');
  await b.shot('epub-note');
  await b.tap(await where(1, 'Parágrafo 3 do')); // the passage of a citation
  expect(await quote()).toBe('Parágrafo 3 do capítulo 1 fala do trabalho a bordo e cita Rui Sá.');
  fine();
});

test('titles, printed pages and the way back', async () => {
  await read();
  await press('Sumário');
  await press('A terra');
  await wait(400);
  const top = () => b.run<number>('Math.round(document.querySelector(\'[data-chapter="2"]\').getBoundingClientRect().top - document.querySelector("header").getBoundingClientRect().bottom)');
  expect(await top()).toBe(12); // the title is at the top, and stays there while the rest is measured
  await wait(800);
  expect(await top()).toBe(12);
  expect(await text()).toContain('p. 21 · 2/3');
  await b.shot('epub-chapter');
  await press('p. 21');
  expect(await b.run<string>('document.querySelector("dialog form input").placeholder')).toBe('Página impressa: 11 a 22');
  await type('13');
  await press('Ir');
  await wait(400);
  expect(await text()).toContain('p. 13 · 1/3');
  expect(await find(1, 'Parágrafo 21 do')).not.toBeNull();
  await press('← Voltar');
  await wait(300);
  expect(await text()).toContain('p. 21 · 2/3');
  await press('← Voltar');
  await wait(300);
  expect(await scrolled()).toBeLessThan(31); // to the same line, give or take one
  fine();
});

test('what is being read stays when the letters change, and when the book is opened again', async () => {
  await read();
  await press('Sumário');
  await press('Sumário'); // closed: the column is wider
  const line = (await b.run<number>('(innerHeight - document.querySelector("header").offsetHeight) / 3 + document.querySelector("header").offsetHeight'));
  /** Which paragraph is a third of the way down the screen, or the next one between two, and where its first line is. */
  const here = async () => {
    const [n, top] = await b.run<[number, number]>(`(() => { for (const p of document.querySelectorAll('[data-chapter="1"] p')) { const r = p.getBoundingClientRect(); if (r.bottom >= ${line}) return [Number(/\\d+/.exec(p.textContent)[0]), r.top]; } })()`);
    return { n, top };
  };
  await b.run('void (document.querySelector("[data-page]").closest(".overflow-auto").scrollTop = 1500)');
  await wait(700);
  const before = await here();
  expect(before.n).toBeGreaterThan(10);
  // With other letters the lines are others: the same paragraph, or the one beside it.
  const near = async () => expect(Math.abs((await here()).n - before.n)).toBeLessThanOrEqual(1);
  await press('Aparência');
  await press('Aumentar');
  await shut();
  await wait(800);
  await near();
  expect(await b.run<string>('getComputedStyle(document.querySelector("[data-chapter] p")).fontSize')).toBe('22.8px');
  // The pinch too, and the lines still fit the screen.
  await b.touch('touchStart', [{ x: 500, y: line }, { x: 600, y: line }]);
  for (let i = 1; i <= 6; i++) { await b.touch('touchMove', [{ x: 500 - 8 * i, y: line }, { x: 600 + 8 * i, y: line }]); await wait(16); }
  await b.touch('touchEnd', []);
  await wait(800);
  await near();
  expect(parseFloat(await b.run<string>('getComputedStyle(document.querySelector("[data-chapter] p")).fontSize'))).toBeGreaterThan(30);
  expect(await b.run('(() => { const e = document.querySelector("[data-page]").closest(".overflow-auto"); return e.scrollWidth - e.clientWidth; })()')).toBe(0);
  await wait(700);
  const left = await here();
  await go('about:blank');
  await go(address()); // the last book opens by itself
  await ready();
  const again = await here();
  expect(again.n).toBe(left.n);
  expect(Math.abs(again.top - left.top)).toBeLessThan(60); // a line
  // Turned, the tablet has other lines, and the same reading.
  await b.send('Emulation.setDeviceMetricsOverride', { width: 612, height: 1204, deviceScaleFactor: 2.125, mobile: true });
  await wait(800);
  expect(await b.run(`(() => { const p = [...document.querySelectorAll('[data-chapter] p')].find((p) => p.textContent.startsWith('Parágrafo ${left.n} ')); const r = p.getBoundingClientRect(); return r.bottom > 60 && r.top < innerHeight * 0.6; })()`)).toBe(true);
  await b.shot('epub-portrait');
  await b.send('Emulation.setDeviceMetricsOverride', { width: 1204, height: 612, deviceScaleFactor: 2.125, mobile: true });
  fine();
});

test('it comes from Koofr as the EPUB it is', async () => {
  await start();
  const file = epub();
  await put(NAME, file, '2026-02-01T00:00:00Z', epubPack(file.length, { made: '2026-02-01T00:00:00Z' }), 'epub');
  await enter();
  await press(`Baixar ${NAME}`);
  await downloaded();
  const kept = await b.run<string[]>('navigator.storage.getDirectory().then((d) => d.getDirectoryHandle("stacks-leitor")).then(async (d) => { const all = []; for await (const k of d.keys()) all.push(k); return all; })');
  expect(kept.filter((k) => k.endsWith('.epub')).length).toBe(1);
  await press(NAME);
  await ready();
  expect(await find(1, 'Parágrafo 1 do')).not.toBeNull();
  fine();
});
