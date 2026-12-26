// What the tests of the panel of the codes do in it.
import { prefixesOf } from '../src/codes';
import { wait } from './browser';
import { b, boxed, press } from './setup';
import { addPack, connectTo, inTheComputer, noteOfCodes, panel, read, syncNow, zotero } from './zotero';

export const META = { luz: { color: '#e5484d', memo: 'O que é da luz.', updatedAt: 5 }, 'luz/lente': { color: '#30a46c', memo: 'Só os de vela.', updatedAt: 5 }, terra: { color: '#3b82f6', memo: 'O chão.', updatedAt: 5 } };
export const CODES = ['cod: luz/lente', 'cod: luz/ponto', 'cod: terra', 'cod: vazio'];
/** Three highlights in the book, one of another book, and one in the trash. */
export async function library4(sending = true) {
  noteOfCodes(CODES, META);
  inTheComputer('MARK0002', [1, 6, 0, 3], { tags: [{ tag: 'cod: luz/lente' }, { tag: 'cod: terra', type: 1 }, { tag: 'lida' }] });
  inTheComputer('MARK0003', [1, 8, 0, 3], { tags: [{ tag: 'cod: luz/ponto' }], annotationComment: 'do arco' });
  inTheComputer('MARK0004', [1, 10, 0, 3]);
  inTheComputer('MARK0005', [1, 12, 0, 3], { parentItem: 'OTHER222', tags: [{ tag: 'cod: luz / lente' }] });
  inTheComputer('MARK0006', [1, 14, 0, 3], { deleted: true, tags: [{ tag: 'cod: luz/lente' }] });
  await addPack([[1, 6, 0, 3], [1, 8, 0, 3], [1, 10, 0, 3]]);
  await connectTo(sending);
  await read();
  await tree();
}
export async function tree() { if (!(await b.run('!!document.querySelector("aside [aria-label=\'Listas do livro\']")'))) await press('Painel'); await press('Destaques'); await press('Códigos'); }
/** The codes in the tree, with how many highlights each has. */
export const shown = () => b.run<string[]>(`[...document.querySelectorAll('[data-tree]')].map((e) => e.dataset.tree + ' ' + (e.querySelector('[aria-label^=Ver] > :last-child').innerText || 0))`);
export const has = (what: string[]) => b.until(`the tree to be ${what}`, async () => (await shown()).join() === what.join());
export const tagsOf = (key: string) => zotero.items.get(key)!.tags.map((t: { tag: string }) => t.tag);
export const note = () => prefixesOf(zotero.notes[0].note)['cod:'] as { codes: string[]; meta: Record<string, { color?: string; memo?: string; removed?: boolean }> };
export const pick = (what: string) => b.run(`(() => { const s = document.querySelector('dialog select'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, ${JSON.stringify(what)}); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
export async function fill(field: 'input:not([type])' | 'textarea', what: string) {
  await b.run(`(() => { const i = document.querySelector('dialog ${field}'); i.focus(); i.select(); })()`);
  if (what) await b.send('Input.insertText', { text: what }); else await b.run('void document.execCommand("delete")');
  await wait(60);
}
export const submit = () => b.run('document.querySelector("dialog form .btn-primary").click()');
export const closed = () => b.until('the box to close', async () => !(await boxed()));
export const sent = () => zotero.posts().flatMap((p) => p.body as { key: string }[]).map((i) => i.key);
export async function offline() { zotero.before = async () => false; }
export async function online() { zotero.before = async () => {}; await panel(); await syncNow(); await tree(); }
