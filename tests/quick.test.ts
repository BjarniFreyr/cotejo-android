// What comes right after a highlight or a deletion: the foot of the pages, with one touch for each thing, and the last codes used.
import { expect, test } from 'bun:test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pack } from './book';
import { Point, wait } from './browser';
import { add, at, b, bar, began, boxed, chosen, css, fine, folder, header, library, panel, press, quote, scrolled, settled, text } from './setup';
import { RED, inTheComputer, addPack, connectTo, mark, marks, noteOfCodes, open, read } from './zotero';

const toast = () => b.run<string>('document.querySelector("[data-toast]")?.innerText.replace(/\\s*\\n\\s*/g, " | ") ?? ""');
const NEW = 'Destacado | Códigos | Comentar | Desfazer';
const place = (code: string) => b.run<{ x: number; y: number; top: number; bottom: number; left: number; right: number; height: number }>(`(() => { const { left, right, top, bottom, height } = ${code}.getBoundingClientRect(); return { x: (left + right) / 2, y: (top + bottom) / 2, left, right, top, bottom, height }; })()`);
const button = (name: string) => place(`[...document.querySelectorAll('[data-toast] button')].find((e) => e.innerText === '${name}')`);
const does = async (name: string) => b.tap(await button(name));
const covers = () => marks(RED);
const tags = () => b.run<string[]>('[...document.querySelectorAll("aside [data-code]")].map((e) => e.dataset.code)');
const offered = () => b.run<string[]>('[...document.querySelectorAll("[data-quick]")].map((e) => e.dataset.quick + (e.getAttribute("aria-pressed") === "true" ? " ✓" : ""))');
/** A code that does not exist yet, in the list that is open. */
async function create(name: string) {
  await b.run('document.querySelector("dialog input").focus()');
  await b.send('Input.insertText', { text: name });
  await wait(100);
  await press('Criar');
}
/** Where nothing is, beside the first page on the screen. */
const margin = () => b.run<Point>('(() => { const r = [...document.querySelectorAll("[data-page]")].map((e) => e.getBoundingClientRect()).find((r) => r.bottom > 350); return { x: r.x + 12, y: 330 }; })()');

test('highlighting one after the other goes on as before, and what is offered is always of the last', async () => {
  await mark(6);
  expect(await toast()).toBe(NEW);
  await b.shot('quick-made');
  expect(await b.run('document.querySelectorAll("[data-selected]").length')).toBe(0); // it is not opened
  expect(await text()).toContain('Nesta página');
  expect(await b.run('!document.querySelector("[data-toast]").closest("[data-scroll]")')).toBe(true);
  for (const name of ['Códigos', 'Comentar', 'Desfazer']) expect((await button(name)).height).toBeGreaterThanOrEqual(44);
  // It leaves as soon as the next passage begins, as it may be over it.
  await b.touch('touchStart', [await at(8, 0)]);
  await b.until('the passage', async () => (await chosen()) === 1);
  expect(await toast()).toBe('');
  await b.touch('touchEnd', []);
  await wait(150);
  await press('Sublinhar');
  expect(await toast()).toBe('Sublinhado | Códigos | Comentar | Desfazer');
  await does('Desfazer');
  expect(await toast()).toBe('');
  expect(await covers()).toBe(1); // the first is still there
  await mark(10);
  expect(await covers()).toBe(2);
  await wait(2500);
  expect(await toast()).toBe(NEW);
  await b.until('it to leave by itself', async () => (await toast()) === '', 6000);
  expect(await covers()).toBe(2);
  expect(await scrolled()).toBe(began);
  fine();
});

test('the codes of the highlight just made are chosen without opening it, also with the pages alone', async () => {
  await b.tap(await margin());
  await wait(300);
  expect([await header(), await panel()]).toEqual([false, false]);
  await mark(6);
  expect(await toast()).toBe(NEW);
  await does('Códigos');
  expect(await boxed()).toBe(true);
  expect(await toast()).toBe('');
  await create('luz');
  expect(await b.run('document.querySelector("dialog [role=status]").innerText')).toBe('luz');
  await press('Pronto');
  expect([await boxed(), await header(), await panel()]).toEqual([false, false, false]); // on with the reading
  await wait(300);
  await b.tap(await at(6, 1));
  expect(await quote()).toBe('Line 6 is here');
  expect(await tags()).toEqual(['luz']);
  fine();
});

test('the comment is written at once, and letting go brings back what there was', async () => {
  await press('Painel'); // closed
  await wait(300);
  await mark(6);
  await does('Comentar');
  expect(await quote()).toBe('Line 6 is here');
  expect(await b.run('document.activeElement.getAttribute("aria-label")')).toBe('Comentário');
  await b.send('Input.insertText', { text: 'para o capítulo 2' });
  expect(await toast()).toBe('');
  await b.shot('quick-comment');
  await press('Fechar'); // the first is that of the book
  await library();
  await press('An Invented Book');
  await settled();
  await b.tap(await at(6, 1));
  expect(await b.run('document.querySelector("textarea").value')).toBe('para o capítulo 2');
  expect(await b.run('document.activeElement.tagName')).not.toBe('TEXTAREA'); // a touch does not open the keyboard
  // With another one open, or this very one.
  await mark(8);
  await b.tap(await at(8, 1));
  expect(await toast()).toBe(NEW);
  await does('Comentar');
  expect(await quote()).toBe('Line 8 is here');
  expect(await b.run('document.activeElement.tagName')).toBe('TEXTAREA');
  await b.run('document.activeElement.blur()');
  await press('← Citações da página');
  await press('Painel');
  await mark(10);
  await does('Comentar');
  await b.run('[...document.querySelectorAll("aside button")].find((e) => e.innerText === "Fechar").click()');
  await wait(100);
  expect(await panel()).toBe(false);
  fine();
});

test('what is deleted comes back from the foot of the pages, and an old offer never undoes something else', async () => {
  await mark(6);
  await mark(8);
  await b.tap(await at(6, 1));
  await press('Excluir');
  expect(await toast()).toBe('Destaque excluído | Desfazer');
  await b.shot('quick-deleted');
  expect(await covers()).toBe(1);
  await does('Desfazer');
  expect([await covers(), await toast()]).toEqual([2, '']);
  expect(await quote()).toBe('Line 6 is here'); // it was still open
  // Another change takes it away, whatever it is, and undoing that does not bring it back.
  await press('Excluir');
  await b.tap(await at(8, 1));
  expect(await toast()).toBe('Destaque excluído | Desfazer');
  await press('Mudar para azul');
  expect(await toast()).toBe('');
  await press('Desfazer a última');
  expect([await toast(), await covers()]).toEqual(['', 1]);
  await press('Desfazer a última');
  expect(await covers()).toBe(2);
  // Undone at the top, there is nothing left to undo below.
  await press('Excluir');
  await press('Desfazer a última');
  expect([await covers(), await toast()]).toEqual([2, '']);
  await press('Excluir');
  await b.run('document.querySelector("textarea")?.focus()');
  await does('Desfazer');
  await b.run('document.querySelector("textarea").focus()');
  await b.send('Input.insertText', { text: 'a' });
  expect(await toast()).toBe('');
  fine();
});

test('a citation that was said to be none comes back from there, also from the middle of the doubtful ones', async () => {
  await press('Fechar');
  await library();
  writeFileSync(join(folder, 'cited.stacks'), pack(12, readFileSync(join(folder, 'book.pdf')).length, [], undefined, 'ATTACH22', undefined, { low: [2, 5] }));
  await add('cited.stacks');
  await press('An Invented Book');
  await settled();
  await press('Conferir as 2 duvidosas');
  await wait(400);
  await press('Não é citação');
  await b.until('the offer', async () => (await toast()) === 'Não é citação | Desfazer');
  expect(await b.run('document.querySelector("[data-queue]").innerText')).toBe('2 de 2');
  await does('Desfazer');
  await b.until('it to be back', async () => !(await text()).includes('Desfazer'));
  // Confirming is no loss, and has the button at the top.
  await press('Não é citação');
  await b.until('the offer', async () => (await toast()) !== '');
  await press('Conferir a duvidosa');
  await wait(400);
  await press('Confirmar');
  await b.until('the end', async () => (await text()).includes('Fim das duvidosas'));
  expect(await toast()).toBe('');
  fine();
});

test('on a screen that stands it is over the pages, and a touch on it is only of its buttons', async () => {
  await b.send('Emulation.setDeviceMetricsOverride', { width: 612, height: 1204, deviceScaleFactor: 2.125, mobile: true });
  try {
    await wait(500);
    await mark(6);
    await b.shot('quick-standing');
    const [own, aside] = [await place('document.querySelector("[data-toast]")'), await place('document.querySelector("aside")')];
    expect(own.bottom).toBeLessThan(aside.top);
    expect(own.left >= 0 && own.right <= 612).toBe(true);
    // What it says is no button, nor an empty place of the page: neither a touch nor a finger held still does anything.
    const words = await place('document.querySelector("[data-toast] p")');
    await b.tap(words);
    expect(await header()).toBe(true);
    await b.drag(words, [{ x: words.x + 60, y: words.y - 60 }], { hold: 600 });
    expect([await chosen(), await bar(), await header()]).toEqual([0, false, true]);
    // The hand that holds the pen.
    await b.tap({ ...(await button('Desfazer')), radiusX: 60, radiusY: 60 } as Point);
    expect([await covers(), await toast()]).toEqual([1, NEW]);
    // With the pages alone it is at the foot of the screen.
    await b.tap(await margin());
    await wait(500);
    expect(await panel()).toBe(false);
    await mark(8);
    expect((await place('document.querySelector("[data-toast]")')).bottom).toBeGreaterThan(1150);
    await does('Desfazer');
    expect([await covers(), await header()]).toEqual([1, false]);
  } finally {
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1204, height: 612, deviceScaleFactor: 2.125, mobile: true });
  }
  fine();
});

test('the last codes used go on and off with a touch, where they are', async () => {
  await open();
  await press('Fechar');
  await library();
  noteOfCodes(['cod: a', 'cod: b', 'cod: c', 'cod: luz/lente', 'cod: terra'], { terra: { color: '#30a46c', updatedAt: 5 } });
  inTheComputer('MARK0002', [1, 6, 0, 3], { tags: [{ tag: 'cod: terra' }] });
  await addPack([[1, 6, 0, 3]]);
  await connectTo(false);
  await read();
  await mark(8);
  await b.tap(await at(8, 1));
  expect(await offered()).toEqual([]); // none was used yet
  await press('Pôr códigos');
  await press('Códigos de luz');
  for (const name of ['a', 'terra', 'b', 'luz/lente', 'c']) await press(name);
  await press('Pronto');
  expect(await tags()).toEqual(['a', 'b', 'c', 'luz/lente', 'terra']);
  expect(await offered()).toEqual([]);

  // On the next one, the last four, in the order of the list and with its colours.
  await mark(10);
  await b.tap(await at(10, 1));
  expect(await offered()).toEqual(['b', 'c', 'luz/lente', 'terra']);
  expect(await css('[data-quick=terra] span', 'backgroundColor')).toBe('rgb(48, 164, 108)');
  const spot = (key: string) => place(`document.querySelector('[data-quick="${key}"]')`);
  const before = await spot('terra');
  expect(before.height).toBeGreaterThanOrEqual(44);
  await b.tap(before);
  expect(await offered()).toEqual(['b', 'c', 'luz/lente', 'terra ✓']);
  expect(await tags()).toEqual(['terra']); // once, and not also among the others
  expect(await spot('terra')).toEqual(before);
  await b.shot('quick-codes');
  await b.tap(await spot('luz/lente'));
  expect(await tags()).toEqual(['luz/lente', 'terra']);
  await b.tap(await spot('terra'));
  expect(await tags()).toEqual(['luz/lente']);
  await press('Desfazer a última'); // each touch is a step
  expect(await tags()).toEqual(['luz/lente', 'terra']);
  await press('Desfazer a última');
  await press('Desfazer a última');
  expect(await tags()).toEqual([]);

  // One that has some of them is offered the others, and its own are as they were.
  await wait(300);
  await b.tap(await at(6, 1));
  expect(await tags()).toEqual(['terra']);
  expect(await offered()).toEqual(['a', 'b', 'c', 'luz/lente']);
  await press('Tirar terra');
  expect(await tags()).toEqual([]);
  fine();
});
