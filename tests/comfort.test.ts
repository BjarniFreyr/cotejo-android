// The paper, the pages alone on the screen, and going to a page of a PDF.
import { expect, test } from 'bun:test';
import { wait } from './browser';
import { address, along, at, b, bar, boxed, chosen, css, fine, go, header, panel, paper, press, quote, scrolled, settled, slide, text, type } from './setup';

const theme = () => b.run<string>('document.querySelector("#root [data-theme]").dataset.theme');
/** The margin of the first page on the screen, where nothing is. */
const margin = () => b.run<{ x: number; y: number }>('(() => { const r = [...document.querySelectorAll("[data-page]")].map((e) => e.getBoundingClientRect()).find((r) => r.bottom > 350); return { x: r.x + 12, y: 330 }; })()');

test('the paper of a PDF changes without drawing it again, and is kept', async () => {
  expect(await theme()).toBe('white');
  expect(await css('.drawn canvas', 'filter')).toBe('none');
  await b.run('void (window.drawn = document.querySelector(".drawn canvas"))');
  const before = await scrolled();
  await paper('Sépia');
  expect(await css('[data-page]', 'backgroundColor')).toBe('rgb(244, 234, 213)');
  expect(await css('.drawn canvas', 'mixBlendMode')).toBe('multiply');
  expect(await css('.cover', 'mixBlendMode')).toBe('multiply');
  await b.shot('pdf-sepia');
  await paper('Noturno');
  expect(await css('.drawn canvas', 'filter')).toContain('invert(1)');
  expect(await css('.cover', 'mixBlendMode')).toBe('screen'); // or it would be black on black
  expect(await header()).toBe(true); // the touch outside the box only closed it
  await b.tap(await at(4, 1));
  await b.shot('pdf-night');
  expect(await b.run('window.drawn === document.querySelector(".drawn canvas")')).toBe(true);
  expect(await scrolled()).toBe(before);
  await go('about:blank');
  await go(address());
  await settled();
  expect(await theme()).toBe('night');
  fine();
});

test('a touch where there is nothing hides the bar and the panel, and brings them back', async () => {
  await press('Citações'); // closed, so that the pages keep their size
  await wait(400);
  await b.run('void (document.querySelector("[data-scroll]").scrollTop = 500)');
  await wait(400);
  const line = async () => (await at(24, 0)).y;
  const before = await line();
  await b.tap(await margin());
  expect(await header()).toBe(false);
  expect(Math.abs((await line()) - before)).toBeLessThan(1.5); // what is read does not move
  await b.shot('alone');
  await wait(300);
  await b.tap(await margin());
  expect(await header()).toBe(true);
  expect(Math.abs((await line()) - before)).toBeLessThan(1.5);
  // Text without anything on it is not an empty place, nor is a hand that rests on the margin.
  await wait(300);
  await b.tap(await at(24, 3));
  expect(await header()).toBe(true);
  const palm = { ...(await margin()), radiusX: 60, radiusY: 60 };
  await b.tap(palm);
  expect(await header()).toBe(true);
  // From the menu, and back by the button.
  await press('Aparência');
  await press('Ocultar a barra');
  expect(await header()).toBe(false);
  expect(await text()).toContain('A barra volta');
  await press('Mostrar a barra');
  expect(await header()).toBe(true);
  fine();
});

test('with the pages alone, a touch still means what it did', async () => {
  await b.tap(await margin());
  await wait(500);
  expect([await header(), await panel()]).toEqual([false, false]); // the list of citations also left
  await b.tap(await at(4, 2, 1, 0.95));
  expect(await text()).toContain('Nota 1');
  expect(await header()).toBe(false);
  await wait(500);
  await b.tap(await margin()); // lets go of the note, and only that
  expect([await header(), await panel()]).toEqual([false, false]);
  await wait(500);
  // A passage being chosen: the touch outside it only cancels.
  await b.drag(await at(6, 0), [await at(6, 3)], { hold: 600 });
  expect(await bar()).toBe(true);
  await wait(450);
  await b.tap(await margin());
  expect([await chosen(), await header()]).toEqual([0, false]);
  await b.drag(await at(6, 0), [await at(6, 3)], { hold: 600 });
  await press('Destacar em vermelho');
  await wait(450);
  expect([await header(), await panel()]).toEqual([false, false]);
  await b.tap(await at(6, 1));
  expect(await quote()).toBe('Line 6 is here');
  expect(await header()).toBe(false);
  await wait(500);
  await b.tap(await margin());
  await wait(500);
  await b.tap(await margin());
  await wait(300);
  expect([await header(), await panel()]).toEqual([true, true]);
  fine();
});

test('going to a page of a PDF, by either number or along it', async () => {
  await press('p. 11');
  expect(await b.run('document.activeElement.tagName')).toBe('DIALOG'); // no keyboard until it is asked for
  await b.shot('goto');
  await type('99');
  await press('Ir');
  expect(await text()).toContain('Este livro não tem a página 99');
  await b.run('void document.querySelector("dialog form input").select()');
  await type('15');
  await press('Ir');
  await wait(400);
  expect(await boxed()).toBe(false);
  expect(await text()).toContain('p. 15 · 5/12');
  await press('p. 15');
  await press('Página do PDF');
  await type('13');
  await press('Ir');
  expect(await text()).toContain('Escreva um número de 1 a 12');
  await b.run('void document.querySelector("dialog form input").select()');
  await type('3');
  await press('Ir');
  await wait(400);
  expect(await text()).toContain('p. 13 · 3/12');
  // Along the book it stays open, and however many places are seen, one comes back at once.
  await press('p. 13');
  await slide(1);
  expect(await along()).toContain('p. 22 · 12/12');
  await slide(0.5);
  expect(await along()).toMatch(/p\. 1[67] · [67]\/12/);
  expect(await boxed()).toBe(true);
  await press('Fechar');
  await wait(300);
  expect(await text()).toMatch(/p\. 1[67] · [67]\/12/);
  await press('← Voltar');
  await wait(400);
  expect(await text()).toContain('p. 13 · 3/12');
  await press('← Voltar');
  await wait(400);
  expect(await text()).toContain('p. 15 · 5/12');
  fine();
});

test('the size goes back to the usual one', async () => {
  const width = () => b.run<number>('document.querySelector("[data-page]").offsetWidth');
  const before = await width();
  await press('Aparência');
  await press('Aumentar');
  await press('Aumentar');
  expect(await b.run('document.querySelector("[data-zoom]").innerText')).toBe('144%');
  await wait(300);
  expect(await width()).toBeGreaterThan(before * 1.3);
  await b.shot('view');
  await press('Ajustar à largura');
  await wait(300);
  expect(await width()).toBe(before);
  await press('Medidas');
  expect(await text()).toContain('Desenhar uma página');
  await press('Fechar as medidas');
  expect(await panel()).toBe(false);
  fine();
});
