// What is asked of the translator, as data: it has no page, database or network. It is worked out as `translation.py` of Cotejo does, but for the
// context, which this translator does not take.
import type { Page } from './book';
import { tr } from './lang';
import { textOf } from './marks';
import type { Range } from './text';

/** The words are those of `LANGUAGE_WORDS`, in `engine.py` of Cotejo. */
export const LANGUAGES = {
  pt: [tr`português`, 'que não uma para com dos como pelo são também sua mais foi ao das'],
  en: [tr`inglês`, 'the of and to that was with for his were which from had by not'],
  es: [tr`espanhol`, 'que una para con los del como por las también su más fue y el'],
  fr: [tr`francês`, 'les des une dans que pour qui par sur est plus au avec du pas'],
  de: [tr`alemão`, 'der die und den von das mit sich des auf für ist nicht ein dem'],
  it: [tr`italiano`, 'che di della una per con sono del dei nel gli più alla le non'],
} as const;
export type Language = keyof typeof LANGUAGES;
export const ALL = Object.keys(LANGUAGES) as Language[];

export const LONGEST = 6000; // characters: about two pages
const FEW_WORDS = 3;
const NEAR = 600; // characters on each side where the sentence of a word is looked for
const MARKS = ' \n.,;:!?…()[]“”‘’"\'«»„‚–—';

export interface Asked {
  text: string;
  /** The one it is in, when it is only one or a few words: alone, they say little. */
  sentence: string;
  /** Where in the sentence they are. */
  at: [start: number, end: number];
  /** What it seems to be in, or null. */
  from: Language | null;
}

/** The language of a text, even of one sentence, when its small words leave no doubt. */
export function seems(text: string): Language | null {
  const words = text.toLowerCase().split(/\s+/);
  const [[best, name], [next]] = ALL.map((l): [number, Language] => { const common = new Set<string>(LANGUAGES[l][1].split(' ')); return [words.filter((w) => common.has(w)).length, l]; }).sort((a, b) => b[0] - a[0]);
  return best >= 3 && best >= 2 * next ? name : null;
}

const END = /[.!?][”’"]?\d{0,3}\s+(?=[“"‘(]?[A-ZÀ-Ý])/g;
const SHORT = /\b(?:p|pp|al|cf|ed|org|n|v|vol|[A-Z])\.\s*$/;
const MOST = 400; // characters on each side: the text of a PDF does not always have a full stop
/** The sentence that holds a stretch, as `_sentence_around` of Cotejo. */
function sentenceAround(text: string, start: number, end: number): [start: number, end: number] {
  const begins = [...text.slice(0, start).matchAll(END)].map((m) => m.index + m[0].length).filter((at) => !SHORT.test(text.slice(0, at)));
  const after = [...text.slice(end).matchAll(END)][0];
  let [a, b] = [begins.at(-1) ?? 0, after ? end + after.index + 1 : text.length];
  if (start - a > MOST) a = text.indexOf(' ', start - MOST) + 1;
  if (b - end > MOST) b = text.lastIndexOf(' ', end + MOST);
  [a, b] = [Math.min(a, start), Math.max(b, end)];
  while (/\s/.test(text[a]) && a < start) a++;
  while (/\s/.test(text[b - 1]) && b > end) b--;
  return [a, b];
}

const inside = (at: number, [a, b]: readonly [number, number]) => a <= at && at < b;

/** What to translate of a passage. `epub` is that each page is a chapter, and no sentence goes from one to the next. */
export function askedOf(pages: Page[], range: Range, epub: boolean): Asked {
  let [[first, start], [last, end]] = range;
  const [page, final] = [pages[first - 1], pages[last - 1]];
  const few = (text: string) => text.split(/\s+/).length <= FEW_WORDS && [...text].some((c) => !MARKS.includes(c));
  let raw = textOf(pages, range);
  if (!few(raw)) return { text: raw, sentence: '', at: [0, 0], from: seems(raw) ?? seems(page.text) };

  // Half of a word that two lines split means nothing: the other half goes with it.
  if (/[-\xad\u2010]\s*$/.test(final.text.slice(0, end))) end += /^\s*\S*/.exec(final.text.slice(end))![0].length;
  start -= /(?:\S*[^\s\d][-\xad\u2010]\n\s*)?$/.exec(page.text.slice(0, start))![0].length;
  raw = textOf(pages, [[first, start], [last, end]]);

  // The text around it, without what the running text leaves out, unless it is there that the passage is.
  const holesOf = (p: Page) => p.layout?.holes ?? [];
  const bodyOf = (p: Page): readonly [number, number] => p.layout?.body ?? [0, p.text.length];
  const region = (p: Page, at: number) => holesOf(p).find((h) => inside(at, h)) ?? (inside(at, bodyOf(p)) ? bodyOf(p) : [0, p.text.length] as const);
  const running = (p: Page, at: number) => inside(at, bodyOf(p)) && !holesOf(p).some((h) => inside(at, h));
  const clear = (p: Page, at: number, by: 1 | -1) => { const hole = holesOf(p).find((h) => inside(by > 0 ? at : at - 1, h)); return hole ? hole[by > 0 ? 1 : 0] : at; };
  const bit = (p: Page, from: number, to: number) => (from < to ? textOf(pages, [[p.page_num, from], [p.page_num, to]]) : '');
  const [low, high] = [region(page, start)[0], region(final, end - 1)[1]];
  let before = bit(page, running(page, start) ? clear(page, Math.max(low, start - NEAR), 1) : low, start);
  let after = bit(final, end, running(final, end - 1) ? clear(final, Math.min(high, end + NEAR), -1) : high);
  const [previous, next] = [pages[first - 2], pages[last]];
  if (!epub && previous && running(page, start) && start - low < NEAR) { const [a, b] = bodyOf(previous); before = `${bit(previous, clear(previous, Math.max(a, b - NEAR), 1), clear(previous, b, -1))} ${before}`; }
  if (!epub && next && running(final, end - 1) && high - end < NEAR) { const [a, b] = bodyOf(next); after += ` ${bit(next, clear(next, a, 1), clear(next, Math.min(b, a + NEAR), -1))}`; }

  const left = before.trim() + (/\S/.test(page.text[start - 1] ?? ' ') ? '' : ' ');
  const whole = left + raw + (/\S/.test(final.text[end] ?? ' ') ? '' : ' ') + after.trim();
  // A word is chosen with the comma after it, which is not of it, and a full stop would hide where its sentence ends.
  let [a, b] = [0, raw.length];
  while (MARKS.includes(raw[a])) a++;
  while (MARKS.includes(raw[b - 1])) b--;
  const text = raw.slice(a, b);
  const [from, to] = sentenceAround(whole, left.length + a, left.length + b);
  const sentence = whole.slice(from, to);
  const bare = (t: string) => [...t].filter((c) => !MARKS.includes(c)).join('');
  const alone = bare(sentence) === bare(text);
  return { text, sentence: alone ? '' : sentence, at: alone ? [0, 0] : [left.length + a - from, left.length + b - from], from: seems(sentence) ?? seems(whole) ?? seems(page.text) };
}

/** English is in the middle of any two others: there is no translator from one to the other. */
export const stepsOf = (from: Language, to: Language) => (from === 'en' || to === 'en' ? [from + to] : [`${from}en`, `en${to}`]);

const BIT = 350; // characters
const TITLE = /\b(?:Mrs?|Ms|Dr|St|Sr|Sra|Mme|Hr|Fr|Prof|No|Nr|fig)\.\s*$/; // a full stop after these ends nothing either
/** A long passage goes some sentences at a time, so that the beginning can be read while the rest comes. */
export function bitsOf(text: string): string[] {
  const bits: string[] = [];
  let from = 0;
  for (const at of [...[...text.matchAll(END)].map((m) => m.index + m[0].length).filter((at) => !SHORT.test(text.slice(0, at)) && !TITLE.test(text.slice(0, at))), text.length]) {
    if (at - from < BIT && at < text.length) continue;
    bits.push(text.slice(from, at).trim());
    from = at;
  }
  return bits.filter(Boolean);
}

const SAFE: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };
const safe = (text: string) => text.replace(/[&<>]/g, (c) => SAFE[c]);
const REAL: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", nbsp: ' ' };
/** The sentence with the word in bold: the translator keeps the bold on what the word became, and so says what it means there. */
export const marked = (sentence: string, [a, b]: [number, number]) => `${safe(sentence.slice(0, a))}<b>${safe(sentence.slice(a, b))}</b>${safe(sentence.slice(b))}`;
/** What came back, in stretches, and those of the word together; they are empty if it became nothing of its own, as many small words do. */
export function unmarked(html: string): { word: string; sentence: { text: string; on: boolean }[] } {
  let on = false;
  const sentence = html.split(/(<\/?b>)/).flatMap((bit) => {
    if (bit === '<b>' || bit === '</b>') { on = bit === '<b>'; return []; }
    const text = bit.replace(/<[^>]*>/g, '').replace(/&(#39|\w+);/g, (all, name) => REAL[name] ?? all);
    return text ? [{ text, on: on && !!text.trim() }] : [];
  });
  return { sentence, word: sentence.filter((s) => s.on).map((s) => s.text.trim()).join(' … ').replace(/^[\s.,;:!?]+|[\s.,;:!?]+$/g, '') };
}
