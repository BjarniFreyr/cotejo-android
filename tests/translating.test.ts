// The translation of a passage, with a translator of our own in the place of the one Chrome has. What the real one says is not told here.
import { afterEach, beforeAll, expect, test } from 'bun:test';
import { wait } from './browser';
import { begin, pull, read } from './epub';
import { address, at, b, bar, chosen, fine, go, handle, press, settled } from './setup';

const box = () => b.run<string>('document.querySelector("[aria-label=Tradução]")?.innerText ?? ""');
const step = (name: string) => b.until(`the step ${name}`, () => b.run(`document.querySelector("[data-translation=${name}]") && true`));
const asked = () => b.run<string[]>('window.asked');
const pick = (name: string, value: string) => b.run(`(() => { const e = document.querySelector('[aria-label="${name}"]'); e.value = '${value}'; e.dispatchEvent(new Event('change', { bubbles: true })); })()`);
const set = (what: string) => b.run(`void Object.assign(window.chrome_, ${what})`);
const word = async (line: number, index: number) => { await b.drag(await at(line, index), [], { hold: 600 }); await wait(100); };
const shared = () => b.run<string>('window.shared ?? ""');

beforeAll(async () => {
  await b.send('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.asked = [];
    window.chrome_ = { answer: 'available', fails: '', slow: 0 };
    navigator.share = async ({ text }) => { window.shared = text; };
    window.Translator = {
      availability: async ({ sourceLanguage, targetLanguage }) => { asked.push('? ' + sourceLanguage + '-' + targetLanguage); return chrome_.answer; },
      create: async ({ sourceLanguage: from, targetLanguage: to, monitor }) => {
        const m = new EventTarget();
        monitor(m);
        const come = (loaded) => m.dispatchEvent(new ProgressEvent('downloadprogress', { loaded, total: 1 }));
        if (chrome_.slow) { come(0.4); await new Promise((r) => setTimeout(r, chrome_.slow)); come(1); }
        if (chrome_.fails) throw new DOMException('', chrome_.fails);
        return { destroy() {}, translate: async (text) => { asked.push(text); return '[' + from + '-' + to + '] ' + text; } };
      },
    };` });
});
afterEach(() => b.send('Emulation.setDeviceMetricsOverride', { width: 1204, height: 612, deviceScaleFactor: 2.125, mobile: true }));

test('a word is translated with its sentence, in the place of the bar, and closing it brings the bar back', async () => {
  await word(4, 2);
  await b.shot('bar');
  await press('Traduzir');
  await step('done');
  await b.shot('word');
  expect(await box()).toContain('[en-pt] sentence\n');
  expect(await box()).toContain('has the number of its note.');
  expect(await chosen()).toBe(1);
  await press('Copiar a tradução');
  expect(await b.run<string>('window.copy')).toBe('[en-pt] sentence');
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
  await b.drag(await at(6, 0), [await at(6, 4)], { hold: 600 });
  await press('Traduzir');
  await step('done');
  expect(await box()).toContain('[en-pt] Line 6 is here only');
  const [from, own, to] = [await handle('end'), await at(6, 4, 1, 0.95), await at(6, 7, 1, 0.95)];
  await b.drag(from, [{ x: from.x + to.x - own.x, y: from.y }]);
  await b.until('the new translation', async () => (await box()).includes('Line 6 is here only to fill the'));
  await b.tap(await at(2, 1));
  expect(await box()).toBe('');
  expect(await chosen()).toBe(0);
  fine();
});

test('languages that have to come from the internet wait for a touch, and say how much came', async () => {
  await set("{ answer: 'downloadable', slow: 700 }");
  await word(6, 2);
  await press('Traduzir');
  await step('ask');
  expect(await box()).toContain('de inglês para português');
  expect((await asked()).filter((t) => !t.startsWith('?'))).toEqual([]);
  await press('Baixar e traduzir');
  await b.until('how much came', async () => (await box()).includes('40%'));
  await b.shot('downloading');
  await step('done');
  await press('Fechar a tradução');
  await press('Traduzir'); // the same languages are at hand
  await step('done');
  fine();
});

test('the languages can be chosen, and the one to translate into is remembered', async () => {
  await word(6, 2);
  await press('Traduzir');
  await step('done');
  await pick('Traduzir para', 'es');
  await b.until('Spanish', async () => (await box()).includes('[en-es]'));
  await pick('Traduzir de', 'es');
  await step('same');
  await pick('Traduzir de', 'de');
  await b.until('from German', async () => (await box()).includes('[de-es]'));
  await wait(200);
  await go(address());
  await settled();
  await word(6, 2);
  await press('Traduzir');
  await b.until('Spanish again', async () => (await box()).includes('[en-es]'));
  fine();
});

test('where there is no translation it says why, and the passage can go to another program', async () => {
  await set("{ answer: 'unavailable' }");
  await word(6, 2);
  await press('Traduzir');
  await step('unavailable');
  await press('Abrir em outro aplicativo');
  expect(await shared()).toBe('is');
  await press('Fechar a tradução');
  await set("{ answer: 'available', fails: 'NetworkError' }");
  await press('Traduzir');
  await step('failed');
  await set("{ fails: '' }");
  await press('Tentar de novo');
  await step('done');
  // Chrome took the touch as too old: it asks for another.
  await set("{ fails: 'NotAllowedError' }");
  await pick('Traduzir de', 'de');
  await step('ask');
  await set("{ fails: '' }");
  await press('Baixar e traduzir');
  await step('done');
  // It never answers, as that of an Edge without a window.
  await set('{ answer: new Promise(() => {}) }');
  await pick('Traduzir de', 'fr');
  await b.until('it to give up', () => b.run('!!document.querySelector("[data-translation=silent]")'), 12000);
  await b.run('delete window.Translator');
  await pick('Traduzir de', 'it');
  await step('absent');
  expect(await box()).toContain('161');
  fine();
});

test('in an EPUB too', async () => {
  await begin();
  await read();
  await pull(1, 'trabalho a bordo', 'e cita');
  await press('Traduzir');
  await wait(300);
  await pick('Traduzir de', 'fr');
  await step('done');
  expect(await box()).toContain('[fr-pt] trabalho a bordo e cita');
  fine();
});

test('on a phone, lying and standing, all of it is on the screen and high enough for a finger', async () => {
  for (const [name, size] of Object.entries({ lying: { width: 780, height: 360 }, standing: { width: 393, height: 760 } })) {
    await go('about:blank');
    await b.send('Emulation.setDeviceMetricsOverride', { ...size, deviceScaleFactor: 2.75, mobile: true });
    await go(address());
    await settled();
    await word(6, 2);
    await b.shot(`phone-bar-${name}`);
    const inside = async () => {
      const r = await b.run<{ left: number; right: number; top: number; bottom: number; small: number }>('(() => { const e = document.querySelector("[data-bar]"); const { left, right, top, bottom } = e.getBoundingClientRect(); return { left, right, top, bottom, small: Math.min(...[...e.querySelectorAll("button, select")].map((x) => x.getBoundingClientRect().height)) }; })()');
      expect(r.left).toBeGreaterThanOrEqual(0);
      expect(r.right).toBeLessThanOrEqual(size.width);
      expect(r.bottom).toBeLessThanOrEqual(size.height);
      expect(r.small).toBeGreaterThanOrEqual(40);
    };
    await inside();
    await press('Traduzir');
    await step('done');
    await b.shot(`phone-${name}`);
    await inside();
  }
  fine();
});
