import { expect, test } from 'bun:test';
import { Line, STAY, Turn } from '../src/line';
import { wait } from './browser';

/** A line whose pages take `ms` to draw, and what was done with them. */
function drawing(ms: number) {
  const line = new Line();
  const [began, ended, stopped]: number[][] = [[], [], []];
  const ask = (page: number, turn: Turn) => line.ask(turn, (done) => {
    began.push(page);
    const timer = setTimeout(() => { ended.push(page); done(); }, ms);
    return () => { stopped.push(page); clearTimeout(timer); };
  });
  return { line, ask, began, ended, stopped };
}
const near = (after: number): Turn => ({ onScreen: false, after });
const seen = (after = 0): Turn => ({ onScreen: true, after });

test('what is on the screen is drawn first, then the next pages, and those before last', async () => {
  const { ask, began, ended } = drawing(20);
  ask(3, near(-1)); ask(6, near(2)); ask(5, near(1)); ask(4, seen());
  await wait(STAY.seen + 80);
  expect(ended).toEqual([4]);
  await wait(STAY.near + 150);
  expect(began).toEqual([4, 5, 3, 6]);
});

test('one page at a time, but one on the screen does not wait for one that is not', async () => {
  const { ask, began } = drawing(400);
  ask(5, near(1)); ask(6, near(2));
  await wait(STAY.near + 60);
  expect(began).toEqual([5]);
  ask(9, seen()); ask(10, seen(1));
  await wait(STAY.seen + 60);
  expect(began).toEqual([5, 9]);
  await wait(400);
  expect(began).toEqual([5, 9, 10]);
});

test('a page that comes to the screen passes ahead, and one that left it is not drawn', async () => {
  const { ask, began, stopped } = drawing(150);
  const [a, b, c] = [ask(1, seen()), ask(2, near(1)), ask(3, near(2))];
  await wait(20);
  a.leave(); b.move(near(-1)); c.move(seen());
  await wait(STAY.seen + 60);
  expect(began).toEqual([3]);
  c.leave();
  expect(stopped).toEqual([3]);
  await wait(STAY.near);
  expect(began).toEqual([3, 2]);
});

test('while pages pass faster than they are drawn, none is; a jump waits for nothing', async () => {
  const { line, ask, began } = drawing(400);
  ask(1, seen()).move(seen());
  await wait(STAY.seen + 460);
  expect(began).toEqual([1]);
  line.turn();
  await wait(60);
  line.turn();
  const page = ask(20, seen());
  for (let i = 0; i < 5; i++) { await wait(60); line.turn(); } // it stays on the screen for longer than asked, but others pass
  expect(began).toEqual([1]);
  await wait(150);
  expect(began).toEqual([1, 20]);
  page.leave();
  await wait(700);
  line.turn();
  ask(90, seen());
  await wait(STAY.seen + 50);
  expect(began).toEqual([1, 20, 90]);
});
