// What is asked of the translator, as data: no browser here.
import { expect, test } from 'bun:test';
import type { Page } from '../src/book';
import { askedOf, bitsOf, marked, seems, stepsOf, unmarked } from '../src/translate';

const page = (text: string, num = 1, layout: Partial<{ body: [number, number]; holes: [number, number][]; markers: [number, number][] }> = {}) =>
  ({ page_num: num, printed_page: '', text, words: [], notes: [], highlights: [], layout: { body: [0, text.length], holes: [], markers: [], ...layout } }) as unknown as Page;
/** What is asked of these words, on the page they are first on. */
const ask = (pages: Page[], words: string, epub = false) => {
  const at = pages.findIndex((p) => p.text.includes(words));
  const start = pages[at].text.indexOf(words);
  return askedOf(pages, [[at + 1, start], [at + 1, start + words.length]], epub);
};

const GERMAN = 'Der Vorhang fiel. Die Zensur wurde erst im Jahre 1848 aufgehoben, doch die Theater\nblieben überwacht. Das Haus war mit dem Hof verbunden.';

test('a language is told by its small words, and only without a doubt', () => {
  expect(seems('Das Haus war nicht mit dem Hof verbunden, und die Schauspieler')).toBe('de');
  expect(seems('It is an exercise to ask what would have happened to the house that was closed by the manager')).toBe('en');
  expect(seems('que não foi uma questão para os atores, mas também para o público')).toBe('pt');
  expect(seems('Theater')).toBeNull();
});

test('a word goes without the comma after it, and with its sentence', () => {
  expect(ask([page(GERMAN)], 'aufgehoben,')).toMatchObject({ text: 'aufgehoben', sentence: 'Die Zensur wurde erst im Jahre 1848 aufgehoben, doch die Theater blieben überwacht.', from: 'de' });
  expect(ask([page(GERMAN)], 'überwacht.').sentence).toBe('Die Zensur wurde erst im Jahre 1848 aufgehoben, doch die Theater blieben überwacht.');
  expect(ask([page(GERMAN)], 'Der Vorhang fiel.').sentence).toBe(''); // it is the sentence already
});

test('a longer passage goes as it is', () => {
  expect(ask([page(GERMAN)], 'doch die Theater\nblieben überwacht')).toMatchObject({ text: 'doch die Theater blieben überwacht', sentence: '', from: 'de' });
});

test('half of a word that two lines split goes with the other half', () => {
  const split = page('The curtain fell. The mana-\nger of the house was not there, and that was the end of it.');
  for (const half of ['mana-', 'ger']) expect(ask([split], half)).toMatchObject({ text: 'manager', sentence: 'The manager of the house was not there, and that was the end of it.' });
});

test('a sentence goes on to the next page of a PDF, around the notes and the running heads, and not to the next chapter', () => {
  const [one, note, two] = ['HEAD 1\nThe curtain fell. The manager of the', '\n1 A note about the money.', 'HEAD 2\nhouse was not there. He had left.'];
  const pages = [page(one + note, 1, { body: [7, one.length + note.length], holes: [[one.length + 1, one.length + note.length]] }), page(two, 2, { body: [7, two.length] })];
  expect(ask(pages, 'manager').sentence).toBe('The manager of the house was not there.');
  expect(ask(pages, 'house').sentence).toBe('The manager of the house was not there.');
  expect(ask(pages, 'manager', true).sentence).toBe('The manager of the');
  // Inside the note, what is around is the note.
  expect(ask(pages, 'money.').sentence).toBe('1 A note about the money.');
});

test('without a full stop near, what goes with a word has an end', () => {
  const { sentence } = ask([page(`${'the curtain of the house '.repeat(60)}manager ${'and the actors that were there '.repeat(60)}`)], 'manager');
  expect(sentence).toContain(' manager ');
  expect(sentence.length).toBeGreaterThan(700);
  expect(sentence.length).toBeLessThanOrEqual(810);
  expect(sentence.startsWith('the ') || sentence.startsWith('curtain ') || sentence.startsWith('of ') || sentence.startsWith('house ')).toBe(true);
});

test('the number of a note is not in the sentence', () => {
  const text = 'The curtain fell. The manager1 of the house was not there.';
  const at = text.indexOf('1');
  expect(ask([page(text, 1, { markers: [[at, at + 1]] })], 'house').sentence).toBe('The manager of the house was not there.');
});

test('a long passage goes some sentences at a time, and loses nothing', () => {
  const text = Array.from({ length: 30 }, (_, i) => `The curtain fell for the ${i}th time, as Mr. J. Someone said (p. 12).`).join(' ');
  const bits = bitsOf(text);
  expect(bits.length).toBeGreaterThan(3);
  expect(bits.join(' ')).toBe(text);
  expect(bits.every((t) => t.startsWith('The') && t.endsWith('.'))).toBe(true);
  expect(bitsOf('house')).toEqual(['house']);
});

test('between two languages that are not English, it goes through it', () => {
  expect(stepsOf('en', 'pt')).toEqual(['enpt']);
  expect(stepsOf('de', 'en')).toEqual(['deen']);
  expect(stepsOf('de', 'pt')).toEqual(['deen', 'enpt']);
});

test('the word goes in bold, and what is bold when it comes back is what it means', () => {
  const { sentence, at } = ask([page('The curtain fell. Smith & Sons <sold> the house to the manager, that was not there.')], 'house');
  expect(sentence.slice(...at)).toBe('house');
  expect(marked(sentence, at)).toBe('Smith &amp; Sons &lt;sold&gt; the <b>house</b> to the manager, that was not there.');
  expect(unmarked('Smith &amp; Sons vendeu a <b>casa,</b> ao &quot;gerente&quot;.')).toEqual({ word: 'casa', sentence: [{ text: 'Smith & Sons vendeu a ', on: false }, { text: 'casa,', on: true }, { text: ' ao "gerente".', on: false }] });
  expect(unmarked('O <b>fechou</b> a casa <b>de vez</b>.').word).toBe('fechou … de vez');
  expect(unmarked('Ele <b></b>saiu.')).toEqual({ word: '', sentence: [{ text: 'Ele ', on: false }, { text: 'saiu.', on: false }] });
});
