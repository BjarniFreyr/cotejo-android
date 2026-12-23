import { expect, test } from 'bun:test';
import { wait } from './browser';
import { at, b, chosen, copied, fine, press, quote, text } from './setup';

test('highlights are made, changed, deleted and undone', async () => {
  const covers = (style: string) => b.run<number>(`[...document.querySelectorAll('[data-page="1"] > .mix-blend-multiply')].filter((e) => ${style}).length`);
  const red = 'e.style.background === "rgb(255, 102, 102)"';
  await b.drag(await at(4, 0), [await at(4, 3)], { hold: 600 });
  await press('Destacar em vermelho');
  expect(await chosen()).toBe(0);
  expect(await covers(red)).toBe(1);

  await b.tap(await at(4, 1));
  expect(await quote()).toBe('Here a sentence has'); // without the number of the note
  await b.shot('mark');
  await press('Mudar para azul');
  expect(await covers(red)).toBe(0);
  expect(await covers('e.style.background === "rgb(46, 168, 229)"')).toBe(1);
  await press('Trocar por sublinhado');
  expect(await covers('e.style.borderBottom.startsWith("2px solid rgb(46, 168, 229)")')).toBe(1);

  await b.run('document.querySelector("textarea").focus()');
  for (const letter of 'ab') await b.send('Input.insertText', { text: letter });
  expect(await b.run<string>('document.querySelector("textarea").value')).toBe('ab');
  await press('Desfazer'); // the two letters are one change
  expect(await b.run<string>('document.querySelector("textarea").value')).toBe('');

  await press('Excluir');
  expect(await covers('e.style.borderBottom.startsWith("2px solid")')).toBe(0);
  await press('Desfazer');
  expect(await covers('e.style.borderBottom.startsWith("2px solid")')).toBe(1);
  for (let i = 0; i < 3; i++) await press('Desfazer');
  expect(await covers('e.style.borderBottom.startsWith("2px solid")')).toBe(0);
  expect(await text()).not.toContain('Desfazer');
  fine();
});

test('a passage goes on to the next page, around the notes, and no further', async () => {
  await b.run('void (document.querySelector("[data-page]").closest(".overflow-auto").scrollTop = 600)');
  await wait(400);
  const from = await at(28, 9);
  await b.drag(from, [{ x: from.x, y: 606 }], { hold: 600, rest: 700 });
  await b.shot('two-pages');
  const said = await copied();
  expect(said).toStartWith('with words Running head 2 The first line');
  expect(said).not.toContain('nobody calls');
  await b.drag(await at(12, 3, 2), [{ x: from.x, y: 606 }], { hold: 600, rest: 2500 });
  expect(await copied()).not.toContain('Running head 4');
  fine();
});
