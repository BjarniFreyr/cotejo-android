// What every test file starts with: a browser and an address of its own, with nothing kept there, and the invented book open.
import { afterAll, beforeAll, beforeEach, expect, setDefaultTimeout } from 'bun:test';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { PAGE, pack, pdf, wordBox } from './book';
import { Point, launch, wait } from './browser';

setDefaultTimeout(60000);
const PAGES = 12;
const DIST = resolve(import.meta.dir, '../dist');
export let b: Awaited<ReturnType<typeof launch>>;
export let folder = '';
export let began = 0; // where the scroll was when the book opened

export const text = () => b.run<string>('document.body.innerText');
export const scrolled = () => b.run<number>('document.querySelector("[data-page]").closest(".overflow-auto").scrollTop');
export const chosen = () => b.run<number>('document.querySelectorAll("[data-chosen]").length');
export const bar = () => b.run<boolean>('!!document.querySelector("[data-bar]")');
/** Where a word is on the screen: at the part of its width and height asked. */
export async function at(line: number, index: number, num = 1, partX = 0.5, partY = 0.5): Promise<Point> {
  const sheet = await b.run<{ x: number; y: number; width: number }>(`(() => { const r = document.querySelector('[data-page="${num}"]').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width }; })()`);
  const { x0, x1, y0, y1 } = wordBox(line, index, num);
  const scale = sheet.width / PAGE.width;
  return { x: sheet.x + (x0 + (x1 - x0) * partX) * scale, y: sheet.y + (y0 + (y1 - y0) * partY) * scale };
}
export async function press(name: string) {
  const p = await b.run<Point | null>(`(() => {
    const el = [...document.querySelectorAll('button')].find((e) => (e.getAttribute('aria-label') ?? e.innerText).startsWith(${JSON.stringify(name)}));
    if (!el) return null;
    el.scrollIntoView({ block: 'nearest' });
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`);
  if (!p) throw new Error(`There is no button “${name}” ${await b.run('[document.querySelectorAll("[data-chosen]").length, document.querySelector("[data-page]")?.closest(".overflow-auto").scrollTop, document.body.innerText.slice(0,300)].join(" # ")')}`);
  await b.tap(p);
}
export const handle = (edge: 'start' | 'end') => b.run<Point>(`(() => { const r = document.querySelector('[data-edge="${edge}"] span').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
/** Writes in the box that is open. */
export async function type(what: string) {
  await b.run('document.querySelector("dialog input:not([type=range])").focus()');
  await b.send('Input.insertText', { text: what });
}
/** Closes the box that is open by a touch outside it. */
export async function shut() {
  await b.tap({ x: 20, y: 560 });
  await b.until('the box to close', () => b.run('!document.querySelector("dialog")'));
}
/** Says yes to what is asked, or no, and gives what the question said. */
export async function agree(yes = true) {
  const { said, x, y } = await b.until('the question', () => b.run<{ said: string; x: number; y: number } | null>(`(() => {
    const e = document.querySelector('dialog [data-yes]');
    if (!e) return null;
    const r = (${yes} ? e : e.previousElementSibling).getBoundingClientRect();
    return { said: e.closest('dialog').innerText, x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`));
  await b.tap({ x, y });
  await b.until('the question to go', () => b.run('!document.querySelector("dialog [data-yes]")'));
  return said;
}
/** Does something in the settings, which are opened in the library and closed after it. In a book, or with them open, it is only done. */
export async function inSettings<T>(what: () => Promise<T>) {
  const open = () => b.run<boolean>(`!!document.querySelector('dialog[aria-label="Configurações"]')`);
  if (await open() || !(await b.run('!!document.querySelector("input[type=file]")'))) return what();
  await press('Configurações');
  await b.until('the settings', open);
  const got = await what();
  await closeSettings();
  return got;
}
export async function closeSettings() {
  await press('Fechar');
  await b.until('the settings to close', () => b.run('!document.querySelector("dialog")'));
}
export const css = (selector: string, name: string) => b.run<string>(`getComputedStyle(document.querySelector(${JSON.stringify(selector)})).${name}`);
export const header = () => b.run<boolean>('!!document.querySelector("header")');
export const panel = () => b.run<boolean>('!!document.querySelector("aside")');
export const boxed = () => b.run<boolean>('!!document.querySelector("dialog")');
/** Puts another paper under the text. */
export const paper = async (name: string) => { await press('Aparência'); await press(name); await shut(); };
/** Along the slider, from 0 to 1. */
export async function slide(to: number) {
  const { from, y, left, width } = await b.run<{ from: number; y: number; left: number; width: number }>('(() => { const e = document.querySelector("dialog input[type=range]"); const r = e.getBoundingClientRect(); return { from: r.x + 15 + (r.width - 30) * e.value / e.max, y: r.y + r.height / 2, left: r.x + 15, width: r.width - 30 }; })()');
  await b.drag({ x: from, y }, [{ x: left + width * to, y }]);
  await wait(400);
}
export const along = () => b.run<string>('document.querySelector("[data-along]").innerText');
export const quote = () => b.run<string>('document.querySelector("aside .quote")?.innerText ?? ""');
/** What the bar copies: `browser.ts` keeps it in the page, so that the clipboard of the computer is left alone. */
export async function copied() {
  await press('Copiar');
  return b.run<string>('window.copy');
}

// The program at an address, in a folder, as in GitHub Pages. A test may take it away or put another version in its place.
export const site = { on: true, change: (_: string, text: string) => text, languages: null as ((name: string, range: string) => Promise<Response>) | null };
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
const serve = () => Bun.serve({
  port: 0,
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (!site.on || !path.startsWith('/leitor/')) return new Response('', { status: 503 });
    const name = path.slice(8) || 'index.html';
    if (site.languages && name.startsWith('idiomas/')) return site.languages(name.slice(8), request.headers.get('range') ?? '');
    const file = Bun.file(join(DIST, name));
    if (!(await file.exists())) return new Response('', { status: 404 });
    const kind = extname(name);
    return new Response(kind === '.png' ? file : site.change(name, await file.text()), { headers: { 'content-type': TYPES[kind] } });
  },
});
let server: ReturnType<typeof serve>;
/** `ADDRESS` is for a test to see the published reader, and not the one built here. */
export const address = () => process.env.ADDRESS ?? `http://localhost:${server.port}/leitor/`;

/** Gives files to the library, and waits until it is done with them. */
export async function add(...names: string[]) {
  await b.files('input[type=file]', names.map((n) => join(folder, n)));
  await wait(100);
  await b.until('the files', () => b.run('!document.querySelector("[role=status]")'));
  await wait(100);
}
/** Waits for the first page and for everything to settle: a finger that comes while the pages move only stops them. */
export async function settled() {
  await b.until('a page', () => b.run('!!document.querySelector("[data-page] canvas")'));
  await wait(300);
}
export const library = () => b.until('the library', () => b.run('!!document.querySelector("input[type=file]")'));
export async function go(to: string) {
  await b.send('Page.navigate', { url: to });
  await wait(100);
}

beforeAll(async () => {
  if (!existsSync(DIST)) throw new Error('Build the reader first: bun run build');
  folder = mkdtempSync(join(tmpdir(), 'leitor-livro-'));
  const file = pdf(PAGES);
  writeFileSync(join(folder, 'book.pdf'), file);
  writeFileSync(join(folder, 'book.stacks'), pack(PAGES, file.length));
  server = serve();
  b = await launch();
});
afterAll(async () => {
  await b?.close();
  server?.stop(true);
  rmSync(folder, { recursive: true, force: true });
});
beforeEach(async () => {
  b.problems.length = b.dialogs.length = 0;
  Object.assign(site, { on: true, change: (_: string, text: string) => text, languages: null });
  await go('about:blank');
  await b.send('Storage.clearDataForOrigin', { origin: new URL(address()).origin, storageTypes: 'all' });
  await go(address());
  await library();
  await add('book.pdf', 'book.stacks');
  await press('An Invented Book');
  await settled();
  began = await scrolled();
});
export const fine = () => expect(b.problems).toEqual([]);
