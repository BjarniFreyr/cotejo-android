import { expect, test } from 'bun:test';
import { wait } from './browser';
import { at, b, bar, began, chosen, copied, fine, handle, scrolled, text } from './setup';

test('a finger that holds a word chooses, and the pages stay where they are', async () => {
  await b.drag(await at(2, 1), [await at(3, 2)], { hold: 600 });
  expect(await scrolled()).toBe(began);
  expect(await chosen()).toBe(2);
  expect(await bar()).toBe(true);
  await b.shot('chosen');
  // The word split between two lines is whole again.
  expect(await copied()).toBe('the second one follows it to give an example of a');
  expect(await chosen()).toBe(0);
  fine();
});

test('a finger that holds a word is not forgotten while the page is busy', async () => {
  const [from, to] = [await at(6, 1), await at(6, 3)];
  await b.touch('touchStart', [from]);
  await wait(100);
  b.run('void ((end) => { while (performance.now() < end); })(performance.now() + 900)');
  await wait(600);
  for (const part of [0.3, 0.6, 1]) b.touch('touchMove', [{ x: from.x + (to.x - from.x) * part, y: from.y }]);
  await wait(500);
  await b.touch('touchEnd', []);
  await wait(200);
  expect(await copied()).toBe('6 is here');
  fine();
});

test('the handles change the passage, and can cross', async () => {
  await b.drag(await at(6, 3), [], { hold: 600 });
  expect(await chosen()).toBe(1);
  const move = async (edge: 'start' | 'end', line: number, index: number) => {
    const side = edge === 'start' ? 0.05 : 0.95;
    const [from, own, to] = [await handle(edge), await at(6, 3, 1, side), await at(line, index, 1, side)];
    await b.drag(from, [{ x: from.x + to.x - own.x, y: from.y + to.y - own.y }]);
  };
  await move('end', 6, 5);
  expect(await chosen()).toBe(1);
  await move('start', 6, 1);
  await b.shot('handles');
  expect(await copied()).toBe('6 is here only to');
  expect(await scrolled()).toBe(began);
  await b.drag(await at(6, 3), [], { hold: 600 });
  await move('end', 5, 3);
  expect(await copied()).toBe('here only to fill the page with words Line 6 is here');
  fine();
});

test('a pen chooses as it goes, just under the line too, and does not scroll', async () => {
  await b.pen(true);
  await b.drag(await at(7, 0, 1, 0.1, 1.1), [await at(7, 4, 1, 0.5, 1.15)]);
  expect(await scrolled()).toBe(began);
  expect(await copied()).toBe('Line 7 is here only');
  // Down the page, where a finger would scroll.
  await b.drag(await at(8, 2), [await at(12, 2)]);
  expect(await scrolled()).toBe(began);
  expect(await chosen()).toBe(5);
  // A touch is still a touch: the first one lets the passage go, the second opens the note.
  await b.tap(await at(5, 3));
  expect(await chosen()).toBe(0);
  await b.tap(await at(4, 2, 1, 0.95));
  expect(await text()).toContain('Nota 1');
  // On the margin there is nothing to choose, and it scrolls.
  await b.drag({ x: (await at(10, 0)).x - 65, y: 400 }, [{ x: (await at(10, 0)).x - 65, y: 200 }]);
  expect(await scrolled()).toBeGreaterThan(100);
  fine();
});

test('a finger that held still selects, even if the page was too busy to see it before it left', async () => {
  const p = await at(6, 2);
  await b.touch('touchStart', [p]);
  await wait(100);
  const busy = b.run('void ((end) => { while (performance.now() < end); })(performance.now() + 900)');
  await wait(650);
  const left = b.touch('touchEnd', []);
  await Promise.all([busy, left]);
  await b.until('the bar', bar);
  expect(await chosen()).toBe(1);
  fine();
});
