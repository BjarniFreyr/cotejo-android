import { beforeEach, expect, test } from 'bun:test';
import { wait } from './browser';
import { begin, covers, epub, find, leave, read, red, where } from './epub';
import { b, copied, fine, folder, press, scrolled } from './setup';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

beforeEach(begin);

interface Seen { x: number; y: number; width: number; height: number; loaded: number; missing: boolean }
const pictures = (chapter: number, kind = '.my-picture') => b.run<Seen[]>(`[...document.querySelectorAll('[data-chapter="${chapter}"] ${kind}')].map((e) => { const { x, y, width, height } = e.getBoundingClientRect(); return { x, y, width, height, loaded: e.querySelector('img')?.naturalWidth ?? 0, missing: 'missing' in e.dataset }; })`);
const box = 'document.querySelector("[data-page]").closest(".overflow-auto")';

test('the pictures are where the book has them, with the size they will have', async () => {
  leave({ pictures: true });
  await read();
  const [map] = await pictures(1);
  expect(map.loaded).toBe(300);
  expect(Math.abs(map.width / map.height - 1.5)).toBeLessThan(0.01);
  expect(Math.round(map.width)).toBe(Math.round((300 / 16) * 19)); // as large as the letters make it
  const [second, third] = [await where(1, 'Parágrafo 2 do'), await where(1, 'Parágrafo 3 do')];
  expect(second.y < map.y && map.y + map.height < third.y).toBe(true);
  // The one in the line is there, and the words around it are where they are seen.
  await b.run(`void (${box}.scrollTop += 250)`);
  await wait(300);
  const [sign] = await pictures(1, '.inline-picture');
  const [cites, name] = [await where(1, 'cita Rui Sá.5', false), await where(1, 'Rui Sá.5')];
  expect(sign.loaded).toBe(40);
  expect(cites.x < sign.x && sign.x < name.x && Math.abs(sign.y + sign.height / 2 - name.y) < 15).toBe(true);
  await b.shot('epub-pictures');
  const across = async () => b.drag(await where(1, 'cita Rui Sá.5'), [await where(1, 'Rui Sá.5')], { hold: 600 });
  await across();
  expect(await copied()).toBe('cita Rui');
  await across();
  await press('Destacar em vermelho');
  expect(await covers(red)).toBeGreaterThan(0);
  fine();
});

test('many pictures together, and a page that has no text', async () => {
  leave({ pictures: true });
  await read();
  await b.run(`void (${box}.scrollTop = 1e9)`);
  await wait(500);
  const last = await pictures(4);
  expect(last.map((p) => p.loaded)).toEqual([300]);
  await b.run(`void (${box}.scrollTop -= 700)`);
  await wait(500);
  const five = await pictures(3);
  expect(five.length).toBeGreaterThan(1);
  expect(five.every((p) => p.loaded === 300)).toBe(true);
  // They do not go over each other, also from one stretch to the next.
  const all = [...five].sort((a, b) => a.y - b.y);
  all.slice(1).forEach((p, i) => expect(p.y).toBeGreaterThan(all[i].y + all[i].height));
  fine();
});

test('a picture that is touched is shown alone, and grows', async () => {
  leave({ pictures: true });
  await read();
  const before = await scrolled();
  const [map] = await pictures(1);
  await b.tap({ x: map.x + 20, y: map.y + 20 });
  await wait(300);
  const alone = () => b.run<{ width: number; height: number; title: string; middle: number }>(`(() => { const r = document.querySelector('dialog .picture img').getBoundingClientRect(); return { width: r.width, height: r.height, title: document.querySelector('dialog p').innerText, middle: r.x + r.width / 2 }; })()`);
  const whole = await alone();
  expect(whole.title).toBe('Mapa do cais');
  expect(whole.height).toBeGreaterThan(450); // as much as the screen has
  expect(whole.height).toBeLessThan(612);
  await b.shot('epub-picture-alone');
  await b.touch('touchStart', [{ x: 550, y: 300 }, { x: 650, y: 300 }]);
  for (let i = 1; i <= 6; i++) { await b.touch('touchMove', [{ x: 550 - 10 * i, y: 300 }, { x: 650 + 10 * i, y: 300 }]); await wait(16); }
  await b.touch('touchEnd', []);
  await wait(300);
  const grown = await alone();
  expect(grown.width / whole.width).toBeGreaterThan(1.8);
  expect(Math.abs(grown.middle - whole.middle)).toBeLessThan(30); // around the fingers
  await press('Diminuir a figura');
  await press('Diminuir a figura');
  await wait(200);
  expect((await alone()).width).toBeCloseTo(whole.width, 0);
  await press('Fechar a figura');
  expect(await b.run('!document.querySelector("dialog")')).toBe(true);
  expect(await scrolled()).toBe(before);
  // Text beside it is still text: a hold chooses it.
  await b.tap(await where(1, 'Parágrafo 1 do'));
  expect(await b.run('!document.querySelector("dialog")')).toBe(true);
  fine();
});

test('without its bytes a picture leaves its place, and the book is read', async () => {
  leave({ pictures: true });
  const other = epub();
  other.fill(0, 60, 200); // inside the map
  writeFileSync(join(folder, 'livro.epub'), other);
  await read();
  const [map] = await pictures(1);
  expect([map.missing, map.loaded]).toEqual([true, 0]);
  expect(map.height).toBeGreaterThan(200);
  expect(await find(1, 'Parágrafo 1 do')).not.toBeNull();
  await b.tap({ x: map.x + 20, y: map.y + 20 });
  expect(await b.run('!document.querySelector("dialog")')).toBe(true);
  fine();
});
