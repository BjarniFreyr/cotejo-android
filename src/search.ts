// Finding things in a book: words in its text, its highlights, and its citations. It has no page, database or network.
import type { Book, Mark, Page } from './book';
import { isCode, keyOf, pathOf } from './codes';
import { tr } from './lang';
import { printedAt } from './marks';
import { Said, doubtful } from './requests';
import { markerOf, onPage } from './text';
import { pageLabel } from './types';

// --------------------------------------------------------------------------- text as it is compared

/** A text as it is compared, and where in the real one each of its letters comes from. */
interface Folded { text: string; at: number[] }

const ALIKE: Record<string, string> = { '‘': "'", '’': "'", '‚': "'", '‛': "'", '“': '"', '”': '"', '„': '"', '«': '"', '»': '"', '—': ' ', '―': ' ' };
/** The hyphen that splits a word between lines cannot be told from its own, so none counts: `guarda-roupa` is found also where the line ends in it. */
const HYPHEN = /^[-\xad\u2010-\u2013]$/;
const letters = new Map<string, string>();
/** A letter without its accent, small; ligatures become the letters they are made of. */
function plainLetter(letter: string): string {
  let plain = letters.get(letter);
  if (plain === undefined) {
    plain = HYPHEN.test(letter) ? '' : ALIKE[letter] ?? letter.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '').replace(/\s/g, ' ');
    letters.set(letter, plain);
  }
  return plain;
}

/** `skip` are stretches that are not part of what the text says, in order, as the numbers that call the notes. */
export function fold(text: string, skip: [start: number, end: number][] = []): Folded {
  const at: number[] = [];
  let [folded, next, spaced] = ['', 0, false]; // to look at the end of `folded` would make the browser copy it whole, once for each word
  for (let i = 0; i < text.length;) {
    while (next < skip.length && skip[next][1] <= i) next++;
    if (next < skip.length && skip[next][0] <= i) { i = skip[next][1]; continue; }
    const letter = String.fromCodePoint(text.codePointAt(i)!);
    const plain = plainLetter(letter);
    if (plain === ' ') {
      if (!spaced) { folded += ' '; at.push(i); }
      spaced = true;
    } else if (plain) {
      spaced = false;
      folded += plain;
      for (let k = 0; k < plain.length; k++) at.push(i);
    }
    i += letter.length;
    if (text[i] === '\n' && HYPHEN.test(letter)) i++; // the word goes on in the next line
  }
  return { text: folded, at };
}
export const plain = (text: string) => fold(text).text.trim();
/** Whether a text, as `plain` gives it, has all the words of what was asked. */
export const hasAll = (text: string, asked: string) => asked.split(' ').every((word) => text.includes(word));

// --------------------------------------------------------------------------- the text of the book

export interface Hit { page: number; start: number; end: number }
export interface Found { hits: Hit[]; total: number }
export const SHORTEST = 2; // letters: with one, everything is found

const LETTER = /[\p{L}\p{N}]/u;
/** Whether a word ends here, with nothing or something else than a letter after it (or before). In `sul-americano` there are two. */
const ends = (folded: string | undefined, real: string | undefined, after: string | undefined) => !folded || !LETTER.test(folded) || (!!real && HYPHEN.test(real) && after !== '\n');

/** Searches the text of a book, which is made ready a page at a time: `prepare` does it before it is needed, for as long as it may. */
export function finder(pages: Page[]) {
  const ready: Folded[] = [];
  const readyOf = (i: number) => ready[i] ??= fold(pages[i].text, pages[i].layout?.markers ?? pages[i].notes.map((n) => onPage(markerOf(n), pages[i])).filter((m) => m !== null).sort((a, b) => a[0] - b[0]));
  let next = 0;
  return {
    /** Gives whether there is more to do. */
    prepare(mayGoOn: () => boolean): boolean {
      do if (next < pages.length) readyOf(next++); while (next < pages.length && mayGoOn());
      return next < pages.length;
    },
    /** The first places, in the order of the book, and how many there are. A running head is not one, as it is on every page. */
    find(asked: string, whole: boolean, limit: number): Found {
      const wanted = plain(asked);
      const hits: Hit[] = [];
      let total = 0;
      if (wanted.length >= SHORTEST) pages.forEach((page, i) => {
        const { text, at } = readyOf(i);
        const [low, high] = page.layout?.body ?? [0, page.text.length];
        for (let k = text.indexOf(wanted); k >= 0; k = text.indexOf(wanted, k + wanted.length)) {
          const start = at[k];
          let end = at[k + wanted.length - 1];
          end += page.text.codePointAt(end)! > 0xffff ? 2 : 1;
          while (/\p{M}/u.test(page.text[end] ?? '')) end++; // an accent that is written apart
          if (start < low || start >= high) continue;
          if (whole && !(ends(text[k - 1], page.text[start - 1], page.text[start]) && ends(text[k + wanted.length], page.text[end], page.text[end + 1]))) continue;
          if (total++ < limit) hits.push({ page: page.page_num, start, end });
        }
      });
      return { hits, total };
    },
  };
}
export type Finder = ReturnType<typeof finder>;

const [BEFORE, AFTER] = [70, 110]; // letters around what was found
/** As it is read: a word split between lines is made whole, also when only one part of it is here. */
const joined = (text: string) => text.replace(/(^|\p{L})[-\u2010]\n(?=\p{Ll}|$)/gu, '$1').replace(/\xad\n?/g, '').replace(/\s+/g, ' ');
/** What was found, with some of what is around it, cut between words. */
export function around({ text }: Page, { start, end }: Hit): [before: string, found: string, after: string] {
  let [from, to] = [Math.max(0, start - BEFORE), Math.min(text.length, end + AFTER)];
  if (from) from += /^\S*\s+/.exec(text.slice(from, start))?.[0].length ?? 0;
  if (to < text.length) to -= /\s+\S*$/.exec(text.slice(end, to))?.[0].length ?? 0;
  return [(from ? '… ' : '') + joined(text.slice(from, start)).trimStart(), joined(text.slice(start, end)), joined(text.slice(end, to)).trimEnd() + (to < text.length ? ' …' : '')];
}

/** The page to cite, or the place in a book that does not have them. */
export const labelAt = (book: Book, page: number, offset: number) =>
  pageLabel({ page_num: page, printed_page: printedAt(book.contents[page - 1], offset) || book.sizes[page - 1]?.label });
/** The number of the note that a place is in. */
export const noteAt = (page: Page, offset: number) =>
  page.notes.find((n) => n.parts.some((p) => { const part = onPage(p, page); return !!part && part[0] <= offset && offset < part[1]; }))?.number;

// --------------------------------------------------------------------------- the highlights

/** A highlight in the list of them, and where to go to see it. */
export interface Listed { mark: Mark; page: number; offset: number | null; plain: string }

/** The highlights of a book in the order of reading, each once, although one may be on two pages. */
export function marksOf(pages: Page[]): Listed[] {
  const seen = new Set<string>();
  return pages.flatMap((page) => {
    const here = page.highlights.filter((m) => !seen.has(m.key) && seen.add(m.key)).map((mark): Listed => {
      const top = Math.min(...(mark.boxes ?? []).map((b) => b[1]));
      // A drawing or a picture is at no place of the text: it goes with the line beside it.
      return { mark, page: page.page_num, offset: mark.start ?? page.words.find((w) => w[5] > top)?.[0] ?? null, plain: plain(`${mark.text} ${mark.comment}`) };
    });
    return here.sort((a, b) => (a.offset ?? Infinity) - (b.offset ?? Infinity) || 0);
  });
}

/** What is asked of the highlights. `codes` are the keys of some, each with those under it, or `NO_CODE`: a highlight needs one of them. No colours, or no codes, are all of them. */
export interface MarkFilter { said: string; colors: string[]; codes: string[]; commented: boolean }
export const NO_CODE = '/';
export const ALL_MARKS: MarkFilter = { said: '', colors: [], codes: [], commented: false };
export function filterMarks(all: Listed[], { said, colors, codes, commented }: MarkFilter): Listed[] {
  const asked = plain(said);
  return all.filter(({ mark, plain }) => {
    const own = mark.tags.filter(isCode).map(keyOf);
    return (!colors.length || colors.includes(mark.color)) && (!commented || !!mark.comment.trim()) && hasAll(plain, asked)
      && (!codes.length || codes.some((code) => (code === NO_CODE ? !own.length : own.some((c) => c === code || c.startsWith(`${code}/`)))));
  });
}

/** Highlights to be pasted somewhere else: each with its page, its codes and its comment. */
export const asText = (book: Book, marks: Listed[]) => [`${[book.work.authors, book.work.title, book.work.year || ''].filter(Boolean).join(', ')}`, ...marks.map(({ mark, page, offset }) => {
  const codes = [...new Map(mark.tags.filter(isCode).map((t) => [keyOf(t), pathOf(t).split('/').join(' › ')])).values()];
  return [`${mark.text ? `“${mark.text.replace(/\s+/g, ' ').trim()}”` : tr`(sem texto)`} (${[labelAt(book, page, offset ?? 0), codes.join('; ')].filter(Boolean).join('; ')})`, mark.comment.trim() && tr`Comentário: ${mark.comment.trim()}`].filter(Boolean).join('\n');
})].join('\n\n');

// --------------------------------------------------------------------------- the citations

/** What is asked of the citations. One that was looked at here is not doubtful any more, so of those two it is one or the other. */
export interface CitedFilter { said: string; state: '' | 'doubtful' | 'here'; primary: boolean }
export const ALL_CITED: CitedFilter = { said: '', state: '', primary: false };
export const lookedAtHere = (c: Said) => !!(c.request || c.resized);
export const isPrimary = (c: Said) => c.cited_kind !== 'work';

/** The citations in the order of the book. One whose passage was not found goes after the others of its page. */
export function inOrder(citations: Said[]): Said[] {
  const place = (c: Said) => [c.start_page || c.page_num, c.start_page ? c.start_pos : Infinity];
  return citations.map((c) => ({ c, at: place(c) })).sort((a, b) => a.at[0] - b.at[0] || (a.at[1] === b.at[1] ? 0 : a.at[1] - b.at[1])).map(({ c }) => c);
}
export function filterCited(citations: Said[], { said, state, primary }: CitedFilter): Said[] {
  const asked = plain(said);
  return citations.filter((c) => (state !== 'doubtful' || doubtful(c)) && (state !== 'here' || lookedAtHere(c)) && (!primary || isPrimary(c))
    && (!asked || hasAll(plain(`${c.cited_author_name} ${c.cited_title} ${c.cited_year || ''}`), asked)));
}
