// Translating a passage with the translator that Chrome has inside: the text does not leave the device, and there is no key. What is asked of it is
// worked out as `translation.py` of Cotejo does, but for the context, which this translator does not take.
import type { Page } from './book';
import { textOf } from './marks';
import type { Range } from './text';

/** By the names Chrome gives them. The words are those of `LANGUAGE_WORDS`, in `engine.py` of Cotejo. */
export const LANGUAGES = {
  pt: ['português', 'que não uma para com dos como pelo são também sua mais foi ao das'],
  en: ['inglês', 'the of and to that was with for his were which from had by not'],
  es: ['espanhol', 'que una para con los del como por las también su más fue y el'],
  fr: ['francês', 'les des une dans que pour qui par sur est plus au avec du pas'],
  de: ['alemão', 'der die und den von das mit sich des auf für ist nicht ein dem'],
  it: ['italiano', 'che di della una per con sono del dei nel gli più alla le non'],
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
function sentenceAround(text: string, start: number, end: number): string {
  const begins = [...text.slice(0, start).matchAll(END)].map((m) => m.index + m[0].length).filter((at) => !SHORT.test(text.slice(0, at)));
  const after = [...text.slice(end).matchAll(END)][0];
  let [a, b] = [begins.at(-1) ?? 0, after ? end + after.index + 1 : text.length];
  if (start - a > MOST) a = text.indexOf(' ', start - MOST) + 1;
  if (b - end > MOST) b = text.lastIndexOf(' ', end + MOST);
  return text.slice(Math.min(a, start), Math.max(b, end)).trim();
}

const inside = (at: number, [a, b]: readonly [number, number]) => a <= at && at < b;

/** What to translate of a passage. `epub` is that each page is a chapter, and no sentence goes from one to the next. */
export function askedOf(pages: Page[], range: Range, epub: boolean): Asked {
  let [[first, start], [last, end]] = range;
  const [page, final] = [pages[first - 1], pages[last - 1]];
  const few = (text: string) => text.split(/\s+/).length <= FEW_WORDS && [...text].some((c) => !MARKS.includes(c));
  let raw = textOf(pages, range);
  if (!few(raw)) return { text: raw, sentence: '', from: seems(raw) ?? seems(page.text) };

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
  const sentence = sentenceAround(whole, left.length + a, left.length + b);
  return { text, sentence: sentence === text || [...sentence].filter((c) => !MARKS.includes(c)).join('') === [...text].filter((c) => !MARKS.includes(c)).join('') ? '' : sentence, from: seems(sentence) ?? seems(whole) ?? seems(page.text) };
}

// --------------------------------------------------------------------------- the translator of Chrome

interface Pair { sourceLanguage: string; targetLanguage: string }
interface Translator { translate: (text: string) => Promise<string>; destroy: () => void }
interface Translators {
  availability: (pair: Pair) => Promise<'unavailable' | 'downloadable' | 'downloading' | 'available'>;
  create: (options: Pair & { monitor: (m: EventTarget) => void }) => Promise<Translator>;
}
const translators = () => (self as unknown as { Translator?: Translators }).Translator;

/**
 * Whether it can translate now. `absent` is a browser without a translator, `silent` one that does not answer, and `unavailable` a device, or two
 * languages, that it does not serve. Chrome says `downloadable` of all it has not translated here before, even if it has the languages.
 */
export type Readiness = 'absent' | 'silent' | 'unavailable' | 'downloadable' | 'downloading' | 'available';
const PATIENCE = 8000; // ms

let held: { pair: string; made: Promise<Translator>; done: boolean } | null = null; // one only, as each takes memory
const pairOf = (from: Language, to: Language) => `${from}-${to}`;

export async function readiness(from: Language, to: Language): Promise<Readiness> {
  const all = translators();
  if (!all) return 'absent';
  if (held?.pair === pairOf(from, to)) return held.done ? 'available' : 'downloading';
  let timer = 0;
  const silent = new Promise<'silent'>((then) => { timer = window.setTimeout(() => then('silent'), PATIENCE); });
  try {
    return await Promise.race([all.availability({ sourceLanguage: from, targetLanguage: to }), silent]);
  } catch {
    return 'unavailable';
  } finally {
    clearTimeout(timer);
  }
}

const heard = new Set<(part: number) => void>();
/** Says how much of the languages has come, from 0 to 1, until what it gives is called. */
export const onDownload = (then: (part: number) => void) => { heard.add(then); return () => { heard.delete(then); }; };

/** Where a language has to come from the internet, this only works right after a touch. */
export function translatorOf(from: Language, to: Language): Promise<Translator> {
  const pair = pairOf(from, to);
  if (held?.pair === pair) return held.made;
  held?.made.then((t) => t.destroy(), () => {});
  const made = translators()!.create({ sourceLanguage: from, targetLanguage: to, monitor: (m) => m.addEventListener('downloadprogress', (e) => heard.forEach((then) => then((e as ProgressEvent).loaded))) });
  const mine = { pair, made, done: false };
  held = mine;
  made.then(() => { mine.done = true; }, () => { if (held === mine) held = null; });
  return made;
}

/** A device may take less at once than there is to translate: then it goes in two, between sentences where there are any. */
export async function translate(translator: Translator, text: string): Promise<string> {
  try {
    return (await translator.translate(text)).trim();
  } catch (e) {
    if ((e as Error).name !== 'QuotaExceededError' || text.length < 200) throw e;
    const half = text.length / 2;
    const cuts = [...text.matchAll(END)].map((m) => m.index + m[0].length);
    const cut = cuts.length ? cuts.reduce((a, b) => (Math.abs(b - half) < Math.abs(a - half) ? b : a)) : text.lastIndexOf(' ', half) + 1 || Math.round(half);
    return `${await translate(translator, text.slice(0, cut).trim())} ${await translate(translator, text.slice(cut).trim())}`;
  }
}
