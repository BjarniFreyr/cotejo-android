// The screen of a phone, lying down and standing. What a real one does with the keyboard, or how a gesture feels, is not told here.
import { afterEach, expect, test } from 'bun:test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'bun';
import { columnAt } from '../src/column';
import type { PageContent } from '../src/types';
import { Point, wait } from './browser';
import { pack } from './book';
import { add, address, at, b, fine, folder, go, header, library, panel, press, scrolled, settled, text } from './setup';

const [LYING, STANDING] = [{ width: 780, height: 360 }, { width: 393, height: 760 }];
const size = (to: { width: number; height: number }) => b.send('Emulation.setDeviceMetricsOverride', { ...to, deviceScaleFactor: 2.75, mobile: true });
const box = <T>(what: string) => b.run<T>(`(() => { const e = document.querySelector('[data-scroll]'); const r = e.getBoundingClientRect(); return ${what}; })()`);
const wide = () => b.run<number>('document.querySelector("[data-page]").getBoundingClientRect().width');
const across = () => box<number>('e.scrollLeft');
/** Opens the book on a phone, as it was left. */
async function open(to = LYING, title = 'An Invented Book') {
  await go('about:blank');
  await size(to);
  await go(address());
  await b.until('the book or the library', () => b.run(`!!document.querySelector("[data-scroll]") || document.body.innerText.includes('${title}')`));
  await wait(200);
  if (await b.run('!document.querySelector("[data-scroll]")')) await press(title);
  await settled();
}
async function twice(p: Point) {
  for (let i = 0; i < 2; i++) {
    await b.touch('touchStart', [p]);
    await b.touch('touchEnd', []);
    await wait(30);
  }
  await wait(500);
}
/** The buttons of the bar are in one line, all of them on the screen, and high enough for a finger. */
async function oneLine(width: number) {
  const all = await b.run<{ top: number; left: number; right: number; height: number }[]>('[...document.querySelectorAll("header button")].map((e) => { const { top, left, right, height } = e.getBoundingClientRect(); return { top, left, right, height }; })');
  expect(new Set(all.map((r) => r.top)).size).toBe(1);
  expect(Math.min(...all.map((r) => r.left))).toBeGreaterThanOrEqual(0);
  expect(Math.max(...all.map((r) => r.right))).toBeLessThanOrEqual(width);
  expect(Math.min(...all.map((r) => r.height))).toBeGreaterThanOrEqual(40);
  return all.length;
}

/** The buttons of the bar of a passage, in the lines they are in. */
const tools = () => b.run<{ name: string; top: number; left: number; right: number; height: number }[]>('[...document.querySelectorAll("[data-bar] button")].map((e) => { const { top, left, right, height } = e.getBoundingClientRect(); return { name: e.getAttribute("aria-label"), top, left, right, height }; })');

afterEach(() => b.send('Emulation.setDeviceMetricsOverride', { width: 1204, height: 612, deviceScaleFactor: 2.125, mobile: true }));

test('the book opens with only its pages, and the bar is one line, with all that it may have', async () => {
  await open();
  expect(await panel()).toBe(false);
  expect(await oneLine(780)).toBe(6);
  await b.shot('phone-lying');
  // A highlight, to undo, and a page gone to, to come back.
  await b.drag(await at(6, 1), [await at(6, 4)], { hold: 600 });
  await press('Destacar em');
  await press('Buscar no livro');
  await b.run('document.querySelector("aside input").focus()');
  await b.send('Input.insertText', { text: 'Line 9' });
  await b.until('results', async () => (await b.run<number>('document.querySelectorAll("aside mark").length')) > 0);
  await b.run('document.querySelector("aside mark").closest("button").click()');
  await b.until('the way back', () => b.run('document.querySelector("header").textContent.includes("Voltar")'));
  await press('Buscar no livro');
  expect(await oneLine(780)).toBe(8);
  await b.shot('phone-lying-all');
  await size({ width: 640, height: 340 });
  await wait(300);
  await oneLine(640);
  await size(STANDING);
  await wait(300);
  expect(await oneLine(393)).toBe(8);
  await b.shot('phone-standing-all');
  await size({ width: 360, height: 640 });
  await wait(300);
  await oneLine(360);
  fine();
});

test('what may be done with a passage fits in two lines standing and in one lying down, and a citation is made there', async () => {
  for (const [to, lines] of [[{ width: 360, height: 740 }, 2], [STANDING, 2], [LYING, 1]] as const) {
    await open(to);
    await b.drag(await at(3, 0), [await at(3, 2)], { hold: 600 });
    const all = await tools();
    expect(all.length).toBe(13);
    expect(new Set(all.map((r) => r.top)).size).toBe(lines);
    expect(Math.min(...all.map((r) => r.left))).toBeGreaterThanOrEqual(0);
    expect(Math.max(...all.map((r) => r.right))).toBeLessThanOrEqual(to.width);
    expect(Math.min(...all.map((r) => r.height))).toBeGreaterThanOrEqual(44);
    await b.shot(`phone-tools-${to.width}`);
    await press('Cancelar');
  }
  await open(STANDING);
  await b.drag(await at(24, 0), [await at(24, 2)], { hold: 600 });
  await press('Criar citação');
  await b.until('the form', async () => (await text()).includes('Nova citação'));
  await wait(400);
  // What is being cited is still seen over the form.
  expect(await b.run<boolean>('document.querySelector("[data-selected]").getBoundingClientRect().bottom < document.querySelector("aside").getBoundingClientRect().top')).toBe(true);
  await b.shot('phone-creating');
  await b.run('document.getElementById("autor").focus()');
  await b.send('Input.insertText', { text: 'Eva Luz' });
  await b.run('document.getElementById("titulo").focus()');
  await b.send('Input.insertText', { text: 'A terra' });
  await b.run('[...document.querySelectorAll("aside button")].find((e) => e.innerText === "Salvar").scrollIntoView({ block: "center" })');
  await press('Salvar');
  await b.until('only the pages', async () => !(await panel()) && (await text()).includes('Citação criada'));
  fine();
});

test('lying down, the panel leaves the page as large as it was, and what was touched is seen', async () => {
  await open();
  const before = await wide();
  const canvas = 'document.querySelector("[data-page] canvas")';
  await b.run(`void (window.same = ${canvas})`);
  // The end of the passage of the citation, on the side where the panel comes.
  await b.run('document.querySelector("[data-scroll]").scrollTop = 0');
  await wait(300);
  const p = await at(4, 2);
  await b.tap(p);
  await b.until('the panel', panel);
  expect(await text()).toContain('A Cited Work');
  expect([await wide(), await b.run(`${canvas} === window.same`)]).toEqual([before, true]);
  fine();
});

test('what is touched under where the panel comes is brought to its side, and goes back', async () => {
  await open();
  await b.drag(await at(6, 7), [await at(6, 9)], { hold: 600 });
  await press('Destacar em');
  await b.until('the toast to go', () => b.run('!document.querySelector("[data-toast]")'), 9000);
  const [top, left] = [await scrolled(), await across()];
  const p = await at(6, 9);
  expect(p.x).toBeGreaterThan(780 * 0.54);
  await b.tap(p);
  await b.until('the panel', panel);
  const now = await at(6, 9);
  expect(now.x).toBeLessThan(await box<number>('r.right'));
  expect(now.x).toBeGreaterThan(0);
  await b.shot('phone-touched');
  await b.run('[...document.querySelectorAll("aside button")].find((e) => e.innerText === "Fechar").click()');
  await wait(300);
  expect(await panel()).toBe(false);
  expect(Math.abs(await scrolled() - top)).toBeLessThan(2);
  expect(await across()).toBe(left);
  // Standing, the panel comes from below.
  await size(STANDING);
  await wait(500);
  await b.run(`document.querySelector("[data-scroll]").scrollTop += ${(await at(6, 9, 3)).y - 700}`);
  await wait(500);
  const low = await at(4, 1, 3);
  expect(low.y).toBeGreaterThan(420);
  await b.tap(low);
  await b.until('the panel', panel);
  expect((await at(4, 1, 3)).y).toBeLessThan(await box<number>('r.bottom'));
  await b.shot('phone-standing-touched');
  fine();
});

test('two taps on the text make it as wide as the screen, and two more show the page', async () => {
  await open();
  const before = await wide();
  const p = await at(8, 3);
  await twice(p);
  const [left, right] = [(await at(8, 0, 1, 0)).x, (await at(8, -1, 1, 1)).x];
  expect(left).toBeGreaterThan(0);
  expect(right).toBeLessThan(780);
  expect(await wide()).toBeGreaterThan(before * 1.1);
  expect(Math.abs((await at(8, 3)).y - p.y)).toBeLessThan(12); // the line stays under the finger
  expect([await header(), await panel()]).toEqual([true, false]);
  await b.shot('phone-column');
  await twice(await at(8, 3));
  expect(await wide()).toBeCloseTo(before, 0);
  fine();
});

test('two taps on a citation also do it, and leave no panel; slow ones are two taps', async () => {
  await open();
  const before = await wide();
  for (const word of [1, 2]) { // the second may be where the panel comes
    await twice(await at(4, word));
    expect(await panel()).toBe(false);
    expect(await wide()).toBeGreaterThan(before * 1.1);
    await twice(await at(4, word));
    expect(await panel()).toBe(false);
    expect(await wide()).toBeCloseTo(before, 0);
  }
  await b.tap(await at(8, 3));
  await wait(400);
  await b.tap(await at(8, 3));
  expect(await wide()).toBeCloseTo(before, 0);
  fine();
});

test('in a page of two columns each one has its turn, and what is gone to is seen', async () => {
  const data = JSON.parse(new TextDecoder().decode(gunzipSync(new Uint8Array(pack(12, readFileSync(join(folder, 'book.pdf')).length)))));
  for (const page of data.pages) { // each line in two halves, with a white strip between them; the first goes over both
    page.words = page.words.map((w: number[]) => (w[3] < 45 ? [w[0], w[1], 40 + (w[2] - 40) * 3, w[3], 45 + (w[4] - 40) * 3, w[5]] : w[2] < 180 ? w : [w[0], w[1], w[2] + 50, w[3], w[4] + 50, w[5]]));
  }
  writeFileSync(join(folder, 'book.stacks'), gzipSync(new TextEncoder().encode(JSON.stringify(data))));
  await go('about:blank');
  await b.send('Storage.clearDataForOrigin', { origin: new URL(address()).origin, storageTypes: 'all' });
  await go(address());
  await library();
  await add('book.pdf', 'book.stacks');
  await open();
  const scale = (await wide()) / 420;
  const r = await b.run<Point>('(() => { const { x, y } = document.querySelector("[data-page]").getBoundingClientRect(); return { x, y }; })()');
  await twice({ x: r.x + 80 * scale, y: r.y + 150 * scale });
  const one = [await wide(), await across()];
  expect(one[0]).toBeGreaterThan(764 * 1.8);
  // The other one, whose side is seen.
  await b.run('document.querySelector("[data-scroll]").scrollLeft += 600');
  await wait(400);
  await twice({ x: 700, y: 200 });
  expect(await across()).toBeGreaterThan(one[1] + 700);
  expect(await wide()).toBeLessThan(764 * 4);
  await b.shot('phone-second-column');
  await b.run('document.querySelector("[data-scroll]").scrollLeft = 0');
  await press('Buscar no livro');
  await b.run('document.querySelector("aside input").focus()');
  await b.send('Input.insertText', { text: 'Line 9 is here only to fill the page with words' });
  await b.until('results', () => b.run('!!document.querySelector("aside mark")'));
  await b.run('document.querySelector("aside mark").closest("button").click()');
  await wait(500);
  expect((await at(9, 0)).x).toBeGreaterThan(0);
  await b.run('document.querySelector("[data-scroll]").scrollLeft = 2000'); // where that line is not
  await wait(300);
  expect((await at(9, 0)).x).toBeLessThan(0);
  await b.run('document.querySelector("aside mark").closest("button").click()');
  await wait(500);
  expect((await at(9, 0)).x).toBeGreaterThan(0);
  expect((await at(9, 0)).x).toBeLessThan(await box<number>('r.right'));
  await press('Buscar no livro');
  await wait(300);
  await b.run('document.querySelector("[data-scroll]").scrollTop = 700');
  await b.run('document.querySelector("[data-scroll]").scrollLeft = 2000');
  await wait(400);
  await twice({ x: 300, y: 200 }); // this puts the column in its place, and the next two show the page
  expect(await wide()).toBeGreaterThan(764 * 1.8);
  await twice({ x: 300, y: 200 });
  expect(await wide()).toBeCloseTo(764, 0);
  fine();
});

test('a number alone by the side goes no nearer than one can, and one comes back from it', async () => {
  const data = JSON.parse(new TextDecoder().decode(gunzipSync(new Uint8Array(pack(12, readFileSync(join(folder, 'book.pdf')).length)))));
  data.pages[0].words = [[0, 3, 400, 100, 418, 112]];
  writeFileSync(join(folder, 'book.stacks'), gzipSync(new TextEncoder().encode(JSON.stringify(data))));
  await go('about:blank');
  await b.send('Storage.clearDataForOrigin', { origin: new URL(address()).origin, storageTypes: 'all' });
  await go(address());
  await library();
  await add('book.pdf', 'book.stacks');
  await open();
  const { x, y } = await b.run<Point>('(() => { const { x, y } = document.querySelector("[data-page]").getBoundingClientRect(); return { x, y }; })()');
  await twice({ x: x + 409 * (764 / 420), y: y + 106 * (764 / 420) });
  expect(await wide()).toBeCloseTo(764 * 4, 0);
  const now = await b.run<Point>('(() => { const { x, y } = document.querySelector("[data-page]").getBoundingClientRect(); return { x, y }; })()');
  await twice({ x: now.x + 409 * (764 * 4 / 420), y: now.y + 106 * (764 * 4 / 420) });
  expect(await wide()).toBeCloseTo(764, 0);
  fine();
});

test('the column at a point', () => {
  const row = (y: number, from: number, to: number) => Array.from({ length: Math.floor((to - from) / 30) }, (_, i) => [0, 0, from + i * 30, y, Math.min(to, from + i * 30 + 26), y + 10] as [number, number, number, number, number, number]);
  const page = (...words: ReturnType<typeof row>[]) => ({ words: words.flat() }) as unknown as PageContent;
  const lines = Array.from({ length: 30 }, (_, i) => 60 + i * 14);
  const two = page(row(20, 50, 530), ...lines.flatMap((y) => [row(y, 50, 260), row(y, 290, 530)]));
  expect(columnAt(two, 100, 200)).toEqual([50, 256]);
  expect(columnAt(two, 400, 200)).toEqual([290, 526]);
  expect(columnAt(two, 270, 25)).toEqual([50, 526]); // on the title, both
  // A list of works, whose lines begin further in, and one that sticks out.
  const one = page(...lines.map((y, i) => row(y, i % 3 ? 90 : 60, 510)), row(500, 10, 590));
  expect(columnAt(one, 300, 200)).toEqual([60, 506]);
  expect(columnAt(page(), 1, 1)).toBeNull();
});
