// What the tests of the search and of the lists do in the panel.
import { b } from './setup';

/** Writes in the field of the panel, in place of what is there, and waits for the answer. */
export async function searchFor(what: string) {
  await b.run('(() => { const i = document.querySelector("aside input"); i.focus(); i.select(); })()');
  if (what) await b.send('Input.insertText', { text: what });
  else await b.run('void document.execCommand("delete")');
  await b.until(`the answer to “${what}”`, () => b.run(`document.querySelector('aside [data-said]').dataset.said === ${JSON.stringify(what)}`));
}
export const hits = () => b.run<string[]>('[...document.querySelectorAll("[data-hit]")].map((e) => e.innerText)');
export const current = () => b.run<string>('document.querySelector("[data-hit][aria-current]")?.innerText ?? ""');
export const listed = () => b.run<{ key: string; text: string }[]>('[...document.querySelectorAll("[data-listed]")].map((e) => ({ key: e.dataset.listed, text: e.innerText }))');
export const listScroll = () => b.run<number>('document.querySelector("aside > :last-child").scrollTop');
