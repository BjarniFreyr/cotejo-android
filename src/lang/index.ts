import { Fragment, ReactNode, createElement } from 'react';
import { EN } from './en';

/**
 * The language of the interface, as in Cotejo (`frontend/src/lang`). The texts are written in Portuguese where they are used, and `en.ts` has each
 * of them in English:
 *
 *   tr`Pacote de “${title}” atualizado.`   a text; the key in `en.ts` is `Pacote de “{0}” atualizado.`
 *   trn`Criar ${<b>isto</b>}`              the same, when what goes inside is not only text
 *
 * After `##` comes the sense of a word that has two in English, which is never shown: tr`Destaque##tipo`.
 * `bun run lang` says what is missing in `en.ts`, and what nobody uses there any more.
 *
 * It is kept in `localStorage`, and not by `store.ts`, as it is needed before anything is asked, and read only once: changing it opens the page
 * again. So nothing may be compared with a text that was already translated.
 */
export type Interface = 'pt' | 'en';

const KEPT = 'stacks-leitor.idioma'; // other programs at the same address share the storage
function chosen(): Interface {
  if (typeof document === 'undefined') return 'pt'; // the tests without a browser
  const kept = localStorage.getItem(KEPT);
  return kept === 'pt' || kept === 'en' ? kept : /^pt\b/i.test(navigator.language) ? 'pt' : 'en';
}
export const LANG = chosen();
/** For numbers and dates. */
export const LOCALE = LANG === 'pt' ? 'pt-BR' : 'en-GB';

/** Keeps the language, and opens the page again if it is not the one it is in. */
export function keepLanguage(language: Interface) {
  if (language === LANG) return;
  localStorage.setItem(KEPT, language);
  if (localStorage.getItem(KEPT) === language) location.reload();
}

type Said = [text: string, values: number[]]; // the pieces of text are divided by \0, and between them go these values
const known = new WeakMap<TemplateStringsArray, Said>();

function said(pieces: TemplateStringsArray): Said {
  let it = known.get(pieces);
  if (!it) {
    const key = pieces.reduce((all, piece, i) => `${all}{${i - 1}}${piece}`);
    let text = key;
    if (LANG === 'en') {
      const [, before, inside, after] = /^(\s*)([^]*?)(\s*)$/.exec(key)!;
      const english = EN[inside];
      if (english === undefined) console.warn(`Without English: ${inside}`);
      else text = before + english + after;
    }
    const values: number[] = [];
    text = text.replace(/##[^{}]*$/, '').replace(/\{(\d+)\}/g, (_, n) => { values.push(Number(n)); return '\0'; });
    known.set(pieces, (it = [text, values]));
  }
  return it;
}

type Value = string | number | false | null | undefined;

export function tr(pieces: TemplateStringsArray, ...values: Value[]): string {
  const [text, order] = said(pieces);
  let i = 0;
  // As in JSX, what is false or null is not shown.
  return text.replace(/\0/g, () => { const v = values[order[i++]]; return v === false || v == null ? '' : String(v); });
}

export function trn(pieces: TemplateStringsArray, ...values: ReactNode[]): ReactNode {
  const [text, order] = said(pieces);
  return createElement(Fragment, null, ...text.split('\0').flatMap((piece, i) => (i ? [values[order[i - 1]], piece] : [piece])));
}

// --------------------------------------------------------------------------- numbers and dates

export const number = (n: number) => n.toLocaleString(LOCALE);
export const many = (n: number, one: string, more: string) => `${number(n)} ${n === 1 ? one : more}`;
const tenths = (n: number) => n.toLocaleString(LOCALE, { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false });
export const mb = (bytes: number) => (bytes < 2 ** 30 ? `${tenths(bytes / 2 ** 20)} MB` : `${tenths(bytes / 2 ** 30)} GB`);
export const when = (at: string) => new Date(at).toLocaleString(LOCALE, { dateStyle: 'short', timeStyle: 'short' });
