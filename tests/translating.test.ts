// The translation of a passage, in its box, with a translator that only says what it was asked. Its languages are in `languages.test.ts`.
import { afterEach, beforeAll, beforeEach, expect, test } from 'bun:test';
import { wait } from './browser';
import { begin, pull, read } from './epub';
import { box, fresh, mozilla, pick, pretend, ready, says, share, start, step, word } from './mozilla';
import { address, at, b, bar, chosen, fine, go, handle, press, settled } from './setup';

beforeAll(async () => { await pretend(); });
beforeEach(async () => { await start(); await fresh(); });
afterEach(() => b.send('Emulation.setDeviceMetricsOverride', { width: 1204, height: 612, deviceScaleFactor: 2.125, mobile: true }));

test('a word is translated by its sentence, in the place of the bar, and closing it brings the bar back', async () => {
  await share();
  await word(4, 2);
  await press('Traduzir');
  await step('ask');
  await b.shot('ask');
  expect(await box()).toContain('de inglês para português');
  expect(mozilla.asked).toEqual([]);
  await press('Baixar e traduzir');
  await step('done');
  await b.shot('word');
  expect(await box()).toContain('sentence\n');
  expect(await box()).toContain('[enpt] Here a sentence has the number of its note.');
  expect(await b.run<string[]>('told')).toEqual(['Here a <b>sentence</b> has the number of its note.']);
  expect(await b.run<string>('document.querySelector("[data-translation] b").innerText')).toBe('sentence');
  expect(await chosen()).toBe(1);
  await press('Copiar a tradução');
  expect(await b.run<string>('window.copy')).toBe('sentence');
  // Another translator gets what was chosen, and not what this one made of it, and the box stays.
  await press('Abrir em outro aplicativo');
  expect(await b.run<string>('shared')).toBe('sentence');
  expect(await box()).toContain('[enpt]');
  await press('Fechar a tradução');
  expect(await box()).toBe('');
  expect(await bar()).toBe(true);
  await press('Destacar em verde');
  expect(await chosen()).toBe(0);
  // Another passage begins with the bar, and not with a translation nobody asked for.
  await word(7, 2);
  expect(await box()).toBe('');
  expect(await bar()).toBe(true);
  fine();
});

test('the handles change what is translated, and a touch on the page closes it', async () => {
  await ready();
  await press('Fechar a tradução');
  await b.tap(await at(2, 1));
  await b.drag(await at(6, 0), [await at(6, 4)], { hold: 600 });
  await press('Traduzir');
  await says('[enpt] LINE 6 IS HERE ONLY');
  const [from, own, to] = [await handle('end'), await at(6, 4, 1, 0.95), await at(6, 7, 1, 0.95)];
  await b.drag(from, [{ x: from.x + to.x - own.x, y: from.y }]);
  await says('LINE 6 IS HERE ONLY TO FILL THE');
  await b.tap(await at(2, 1));
  expect(await box()).toBe('');
  expect(await chosen()).toBe(0);
  fine();
});

test('the languages can be chosen, and the one to translate into is remembered', async () => {
  await ready();
  await pick('Traduzir para', 'es');
  await step('ask');
  await press('Baixar e traduzir');
  await says('[enes]');
  await pick('Traduzir de', 'es');
  await step('same');
  await wait(200);
  await fresh();
  await word(6, 2);
  await press('Traduzir');
  await says('[enes]');
  fine();
});

test('in an EPUB too', async () => {
  await begin();
  await read();
  await pull(1, 'ensaio sem ponto', 'e cita');
  await press('Traduzir');
  await wait(300);
  await pick('Traduzir de', 'fr');
  await step('ask');
  await press('Baixar e traduzir');
  await says('[fren+enpt] ENSAIO SEM PONTO E CITA');
  fine();
});

test('on a phone, lying and standing, all of it is on the screen and high enough for a finger', async () => {
  await ready();
  for (const [name, size] of Object.entries({ lying: { width: 780, height: 360 }, standing: { width: 393, height: 760 } })) {
    await go('about:blank');
    await b.send('Emulation.setDeviceMetricsOverride', { ...size, deviceScaleFactor: 2.75, mobile: true });
    await go(address());
    await settled();
    await wait(700);
    await share();
    await word(6, 2);
    const inside = async () => {
      const r = await b.run<{ left: number; right: number; bottom: number; small: number }>('(() => { const e = document.querySelector("[data-bar]"); const { left, right, bottom } = e.getBoundingClientRect(); return { left, right, bottom, small: Math.min(...[...e.querySelectorAll("button, select")].map((x) => x.getBoundingClientRect().height)) }; })()');
      expect(r.left).toBeGreaterThanOrEqual(0);
      expect(r.right).toBeLessThanOrEqual(size.width);
      expect(r.bottom).toBeLessThanOrEqual(size.height);
      expect(r.small).toBeGreaterThanOrEqual(40);
    };
    await inside();
    await press('Traduzir');
    await step('done');
    expect(await box()).toContain('Abrir em outro aplicativo');
    await b.shot(`phone-done-${name}`);
    await inside();
    await pick('Traduzir de', 'de');
    await step('ask');
    await b.shot(`phone-${name}`);
    await inside();
  }
  fine();
});
