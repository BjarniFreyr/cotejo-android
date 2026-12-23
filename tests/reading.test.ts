import { expect, test } from 'bun:test';
import { wait } from './browser';
import { at, b, began, chosen, copied, fine, press, scrolled, text } from './setup';

test('opens the book, with the citations of the page', async () => {
  expect(await text()).toContain('An Invented Book');
  expect(await text()).toContain('A Cited Work, 1901');
  await b.shot('open');
  fine();
});

test('a touch on the number of a note opens it', async () => {
  await b.tap(await at(4, 2, 1, 0.95));
  expect(await text()).toContain('Nota 1');
  expect(await text()).toContain('Someone, A Cited Work, 1901, p. 12.');
  fine();
});

test('a pinch never leaves a page blank', async () => {
  const before = await b.run<number>('document.querySelector("[data-page]").offsetWidth');
  await b.run(`void (() => {
    window.blank = window.frames_ = 0;
    const look = () => {
      window.frames_++;
      const box = document.querySelector('[data-page]').closest('.overflow-auto').getBoundingClientRect();
      const seen = [...document.querySelectorAll('[data-page]')].filter((s) => { const r = s.getBoundingClientRect(); return r.bottom > box.top + 1 && r.top < box.bottom - 1; });
      if (!seen.length || seen.some((s) => !s.querySelector('canvas'))) window.blank++;
      requestAnimationFrame(look);
    };
    look();
  })()`);
  for (const [near, far] of [[60, 150], [150, 80]]) {
    for (let i = 0; i <= 12; i++) {
      const half = near + ((far - near) * i) / 12;
      await b.touch(i ? 'touchMove' : 'touchStart', [{ x: 400 - half, y: 330 }, { x: 400 + half, y: 330 }]);
      await wait(16);
    }
    await b.touch('touchEnd', []);
    await wait(900);
  }
  expect(await b.run<number>('document.querySelector("[data-page]").offsetWidth')).toBeGreaterThan(before * 1.1);
  expect(await b.run<number>('window.frames_')).toBeGreaterThan(20);
  expect(await b.run<number>('window.blank')).toBe(0);
  expect(await chosen()).toBe(0);
  fine();
});

test('a finger that drags scrolls, and chooses nothing', async () => {
  const from = await at(10, 3);
  await b.drag(from, [{ x: from.x, y: from.y - 200 }]);
  expect(await scrolled()).toBeGreaterThan(100);
  expect(await chosen()).toBe(0);
  fine();
});

test('the hand that rests while the pen writes neither zooms nor scrolls', async () => {
  const width = await b.run<number>('document.querySelector("[data-page]").offsetWidth');
  const [from, to] = [await at(7, 0), await at(7, 4)];
  const palm = { x: from.x + 150, y: from.y + 200 };
  await b.pen(true);
  await b.touch('touchStart', [from]);
  await b.pen(false);
  await b.touch('touchStart', [from, palm]);
  for (let i = 1; i <= 12; i++) {
    await b.touch('touchMove', [{ x: from.x + ((to.x - from.x) * i) / 12, y: from.y }, { x: palm.x, y: palm.y - 5 * i }]);
    await wait(16);
  }
  await b.touch('touchEnd', []);
  await wait(200);
  expect(await b.run<number>('document.querySelector("[data-page]").offsetWidth')).toBe(width);
  expect(await scrolled()).toBe(began);
  expect(await copied()).toBe('Line 7 is here only');
  fine();
});
