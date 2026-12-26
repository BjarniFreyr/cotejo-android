import { beforeEach, expect, test } from 'bun:test';
import { wait } from './browser';
import { begin, covers, find, leave, pull, read, ready, red, where } from './epub';
import { b, copied, fine, press, text } from './setup';

beforeEach(begin);

const css = (chapter: number, words: string, name: string, piece = false) => b.run<string>(`(() => {
  const p = [...document.querySelectorAll('[data-chapter="${chapter}"] .paper-text > *')].find((p) => p.textContent.includes(${JSON.stringify(words)}));
  const el = ${piece} ? [...p.children].find((c) => c.textContent && ${JSON.stringify(words)}.startsWith(c.textContent)) : p;
  return getComputedStyle(el).${name};
})()`);

test('the text looks as the book wants it, and is still the same text', async () => {
  leave({ look: true });
  await read();
  await b.shot('epub-look');
  expect(await css(1, 'O arco', 'fontSize')).toBe('38px');
  expect(await css(1, 'O arco', 'textAlign')).toBe('center');
  expect(await css(1, 'O arco', 'fontStyle', true)).toBe('italic');
  expect(await css(1, 'Parágrafo 1 do', 'textAlign')).toBe('justify');
  expect(await css(1, 'Parágrafo 1 do', 'textTransform', true)).toBe('uppercase');
  expect(await css(1, 'tela 3', 'color', true)).toBe('rgb(29, 78, 216)');
  // The item is further in than the paragraph after it, whose first line is further in than the others.
  const [one, two, three] = [await where(1, 'Parágrafo 1 do'), await where(1, 'Parágrafo 2 do'), await where(1, 'Parágrafo 3 do')];
  expect(two.x - three.x).toBeGreaterThan(30);
  expect(one.y < two.y && two.y < three.y).toBe(true);
  // Two lines down, inside the paragraph.
  const lines = await b.run<number[]>(`(() => { const p = [...document.querySelectorAll('[data-chapter] p')].find((p) => p.textContent.includes('Parágrafo 4 do')); return [...p.childNodes].filter((n) => n.nodeType === 3).slice(0, 2).map((n) => { const r = document.createRange(); r.selectNode(n); return r.getClientRects()[0].top; }); })()`);
  expect(Math.round(lines[1] - lines[0])).toBe(Math.round(2 * 19 * 1.6));
  // What is chosen is what is in the text of the book, whatever the letters look like.
  await pull(1, 'Parágrafo 1 do', 'Parágrafo 1 do');
  expect(await copied()).toBe('Parágrafo 1 do');
  await pull(1, 'Parágrafo 2 do', 'Parágrafo 2 do');
  await press('Destacar em vermelho');
  expect(await covers(red)).toBeGreaterThan(0);
  fine();
});

test('a link of the book is followed, and one comes back', async () => {
  leave({ look: true });
  await read();
  const link = await where(1, 'tela 3');
  await b.tap(link);
  await wait(600);
  await ready();
  const there = await where(2, 'Parágrafo 6 do');
  expect(there.y).toBeLessThan(250);
  expect(await text()).toContain('2/3');
  await press('← Voltar');
  await wait(600);
  expect(await find(1, 'Parágrafo 3 do')).not.toBeNull();
  // Other words do not lead anywhere.
  await b.tap(await where(1, 'segue até o fim'));
  await wait(300);
  expect(await b.run(`document.body.innerText.includes('Voltar')`)).toBe(false);
  fine();
});
