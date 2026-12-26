import { beforeEach, expect, test } from 'bun:test';
import { wait } from './browser';
import { begin, leave, read, ready, where } from './epub';
import { along, b, boxed, css, fine, header, panel, paper, press, quote, scrolled, slide, text, type } from './setup';

beforeEach(begin);

test('the paper of an EPUB changes only its colours', async () => {
  leave({ look: true, pictures: true });
  await read();
  const shape = () => b.run<string>('[...document.querySelectorAll("[data-page], [data-page] p, .picture")].map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].join(); }).join("|")');
  const before = await shape();
  await b.run(`void (window.kept = document.querySelector('[data-chapter] p'))`);
  expect(await css('[data-ink]', 'color')).toBe('rgb(128, 0, 0)');
  const light = async (selector: string, name: string) => b.run<number>(`(() => { const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); c.fillStyle = getComputedStyle(document.querySelector(${JSON.stringify(selector)})).${name}; c.fillRect(0, 0, 1, 1); const [r, g, b] = [...c.getImageData(0, 0, 1, 1).data].map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; })()`);
  const contrast = async (selector: string) => { const [a, c] = [await light(selector, 'color'), await light('[data-page]', 'backgroundColor')]; return (Math.max(a, c) + 0.05) / (Math.min(a, c) + 0.05); };
  for (const name of ['Sépia', 'Noturno']) {
    await paper(name);
    expect(await contrast('[data-page]')).toBeGreaterThan(10);
    expect(await contrast('h2 [data-ink]')).toBeGreaterThan(4.5);
    expect(await contrast('[data-goes]')).toBeGreaterThan(4.5);
    expect(await css('.my-picture img', 'filter')).toBe(name === 'Noturno' ? 'brightness(0.85)' : 'none');
    expect(await shape()).toBe(before);
    await b.shot(`epub-${name}`);
  }
  expect(await b.run(`window.kept === document.querySelector('[data-chapter] p')`)).toBe(true); // it was not painted again
  expect(await css('.my-picture img', 'backgroundColor')).toBe('rgb(255, 255, 255)');
  await b.run('void (document.querySelector("[data-scroll]").scrollTop += 250)');
  await wait(400);
  await b.shot('epub-night-inline');
  fine();
});

test('in an EPUB, pictures, links and citations are not empty places', async () => {
  leave({ look: true, pictures: true });
  await read();
  const beside = { x: 6, y: 300 }; // beside the column of text
  const picture = await b.run<{ x: number; y: number }>('(() => { const r = document.querySelector(".my-picture").getBoundingClientRect(); return { x: r.x + 20, y: Math.min(r.y + 20, 590) }; })()');
  await b.tap(picture);
  await wait(300);
  expect([await boxed(), await header()]).toEqual([true, true]);
  await press('Fechar a figura');
  await b.tap(beside);
  expect(await header()).toBe(false);
  await wait(500);
  await b.tap(await where(1, 'Parágrafo 2 do'));
  expect([await quote(), await header()]).toEqual(['Parágrafo 2 do capítulo 1 fala do ensaio sem ponto e cita Rui Sá.', false]);
  await wait(500);
  await b.tap(beside);
  await wait(500);
  expect([await panel(), await header()]).toEqual([false, false]);
  await b.run('void (document.querySelector("[data-scroll]").scrollTop += 200)');
  await wait(500);
  await b.tap(await where(1, 'tela 3'));
  await wait(600);
  expect(await header()).toBe(false);
  await where(2, 'Parágrafo 6 do');
  await b.tap(beside);
  await wait(300);
  expect(await header()).toBe(true);
  await press('← Voltar');
  fine();
});

test('an EPUB without printed pages is gone through by its parts, and along its text', async () => {
  leave({ printed: false });
  await read();
  await press('Parte');
  expect(await text()).not.toContain('Página impressa');
  expect(await b.run<string>('document.querySelector("dialog form input").inputMode')).toBe('numeric');
  await slide(0.35); // inside the first chapter, which is the longest
  expect(await along()).toContain('Parte · 1/3');
  expect(await along()).toContain('O arco');
  await b.shot('epub-goto');
  const moved = await scrolled();
  expect(moved).toBeGreaterThan(1000);
  await type('2');
  await press('Ir');
  await wait(500);
  await ready();
  expect(await text()).toContain('Parte · 2/3');
  await press('← Voltar');
  await wait(500);
  expect(await scrolled()).toBeLessThan(31); // where it was before the box opened
  fine();
});

test('on a phone lying down, the panel leaves the text as wide as it was, and two taps are only two', async () => {
  try {
    await b.send('Emulation.setDeviceMetricsOverride', { width: 780, height: 360, deviceScaleFactor: 2.75, mobile: true });
    await read();
    const shape = () => b.run<string>('(() => { const e = document.querySelector("[data-chapter]"); return [e.offsetWidth, e.offsetHeight, e.offsetLeft].join(); })()');
    const open = () => b.run<boolean>('!!document.querySelector("aside")');
    const [before, there] = [await shape(), await scrolled()];
    expect(await open()).toBe(false);
    await b.tap(await where(1, 'Parágrafo 3 do'));
    await b.until('the panel', open);
    expect(await shape()).toBe(before);
    await b.shot('epub-phone');
    await b.run('[...document.querySelectorAll("aside button")].find((e) => e.innerText === "Fechar").click()');
    await wait(300);
    expect([await open(), await shape(), await scrolled()]).toEqual([false, before, there]);
    const p = await where(1, 'Parágrafo 2 do');
    for (let i = 0; i < 2; i++) { await b.touch('touchStart', [p]); await b.touch('touchEnd', []); }
    await wait(400);
    expect(await shape()).toBe(before);
    fine();
  } finally {
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1204, height: 612, deviceScaleFactor: 2.125, mobile: true });
  }
});
