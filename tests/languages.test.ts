// Bringing the languages of the translator, keeping them, and what is done when something goes wrong.
import { beforeAll, beforeEach, expect, test } from 'bun:test';
import { box, fresh, mozilla, pick, pretend, ready, says, share, start, step, word } from './mozilla';
import { agree, at, b, fine, library, press, text } from './setup';

beforeAll(async () => { await pretend(); });
beforeEach(async () => { await start(); await fresh(); });

test('the languages come once, in parts, and it then works without internet', async () => {
  mozilla.slow = 150;
  await word(6, 2);
  await press('Traduzir');
  await step('ask');
  await press('Baixar e traduzir');
  await step('bringing');
  await b.until('how much came', async () => /[1-9]\d?%/.test(await box()));
  await b.shot('downloading');
  // Closed and open again, it is still coming, and nothing is asked again.
  await press('Fechar a tradução');
  await press('Traduzir');
  await step('done');
  expect(mozilla.asked.length).toBe(6); // the engine, the vocabulary, the short list and the three parts of the model
  expect(new Set(mozilla.asked.map((a) => a.path + a.range)).size).toBe(6);
  mozilla.before = () => false;
  await fresh();
  await word(6, 2);
  await press('Traduzir');
  await step('done');
  expect(mozilla.asked.length).toBe(6);
  // From another language it goes through English, whose half is already here.
  mozilla.before = () => {};
  await pick('Traduzir de', 'de');
  await step('ask');
  await press('Baixar e traduzir');
  await says('[deen+enpt]');
  expect(mozilla.asked.length).toBe(11);
  fine();
});

test('what came before the internet went is kept, and what comes damaged is not used', async () => {
  let left = 3;
  mozilla.before = () => (left-- > 0 ? undefined : false);
  await word(6, 2);
  await press('Traduzir');
  await step('ask');
  await press('Baixar e traduzir');
  await step('failed');
  expect(await box()).toContain('O que já veio ficou guardado');
  mozilla.before = () => {};
  const before = mozilla.asked.length;
  await fresh();
  await word(6, 2);
  await press('Traduzir');
  await step('ask');
  await press('Baixar e traduzir');
  await step('done');
  expect(mozilla.asked.length - before).toBe(3);
  // Gone from the server.
  mozilla.before = () => 404;
  await pick('Traduzir de', 'fr');
  await step('ask');
  await press('Baixar e traduzir');
  await says('já não tem os arquivos');
  fine();
});

test('a file that is not what it should be is thrown away', async () => {
  mozilla.damaged = true;
  await word(6, 2);
  await press('Traduzir');
  await step('ask');
  await press('Baixar e traduzir');
  await step('failed');
  expect(await box()).toContain('com defeito');
  expect(await b.run<string[]>('told')).toEqual([]);
  fine();
});

test('a translator that breaks says so, can be tried again, and the passage can go to another program', async () => {
  await share();
  await ready();
  await press('Fechar a tradução');
  await b.run('void (engine_.breaks = true)');
  await press('Traduzir');
  await step('failed');
  expect(await box()).toContain('falta de memória');
  expect(await b.run<number>('engines')).toBe(0);
  await press('Abrir em outro aplicativo');
  expect(await b.run<string>('shared')).toBe('is');
  await b.run('void (engine_.breaks = false)');
  await press('Tentar de novo');
  await step('done');
  expect(await b.run<number>('engines')).toBe(1);
  // Its memory goes back when the book closes, and the languages can go too.
  await press('Fechar a tradução');
  await b.tap(await at(2, 1));
  await press('Fechar');
  await library();
  expect(await b.run<number>('engines')).toBe(0);
  await press('Configurações');
  await b.until('what they take', async () => (await text()).includes('Os idiomas para traduzir ocupam'));
  await b.shot('languages');
  await press('Apagar os idiomas');
  await agree();
  await b.until('them to go', async () => !(await text()).includes('Os idiomas para traduzir'));
  expect(await b.run('!!document.querySelector("dialog")')).toBe(true); // the question went, and not the settings
  fine();
});
