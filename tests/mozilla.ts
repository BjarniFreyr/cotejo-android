// Languages of our own, in the place of those of Mozilla that the site has beside the reader, and a translator that only says what it was asked. The files are small and
// invented, and the page is changed to expect them. With the real ones in the folder that `IDIOMAS` names, each by its SHA-256, both are the real ones.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { address, at, b, go, press, settled, site } from './setup';
import { wait } from './browser';

export const REAL = process.env.IDIOMAS ?? '';
const nothing = () => ({
  asked: [] as { path: string; range: string }[],
  /** Does something in the middle: gives false for the answer to be cut short, or a number to answer with that error. */
  before: (() => {}) as (path: string) => boolean | number | void,
  slow: 0,
  /** What comes is not what it should be. */
  damaged: false,
});
export const mozilla = nothing();
const files = new Map<string, Uint8Array>();
const hashes = new Map<Uint8Array, string>();
const hashOf = (file: Uint8Array) => hashes.get(file) ?? hashes.set(file, createHash('sha256').update(file).digest('hex')).get(file)!;
/** Models have three parts, and the others one. */
const invented = (path: string, size: number) => new Uint8Array(Buffer.alloc(size > 1e7 ? 2.5 * 2 ** 20 : 5000, path));

/** Once, before any page is open. */
export const pretend = () => REAL ? undefined : b.send('Page.addScriptToEvaluateOnNewDocument', { source: `
  window.told = [];
  window.engines = 0;
  window.engine_ = { breaks: false, wait: 0 };
  const Real = Worker;
  window.Worker = class { constructor(url, options) {
    if (options?.name !== 'tradutor') return new Real(url, options);
    engines++;
    this.addEventListener = () => {}; // what Vite puts around a worker calls it
    this.terminate = () => { engines--; };
    this.postMessage = async ({ engine, steps, text, html }) => {
      const whole = [engine, ...steps.flatMap((s) => [s.model, s.lex, s.vocab])].every((f) => f instanceof File && f.size);
      told.push(text);
      if (engine_.wait) await new Promise((r) => setTimeout(r, engine_.wait));
      this.onmessage({ data: engine_.breaks || !whole ? { error: 'it broke' } : { text: '[' + steps.map((s) => s.name).join('+') + '] ' + (html ? text : text.toUpperCase()) } });
    };
  } static [Symbol.hasInstance](o) { return o instanceof Real; } };` }); // pdf.js looks for whose its worker is

export async function start() {
  Object.assign(mozilla, nothing());
  site.change = (name, text) => name !== 'index.html' || REAL ? text : text.replace(/path:"([^"]+)",size:(\d+),hash:"[0-9a-f]{64}"/g, (_, path, size) => {
    if (!files.has(path)) files.set(path, invented(path, Number(size)));
    const file = files.get(path)!;
    return `path:"${path}",size:${file.length},hash:"${hashOf(file)}"`;
  });
  if (REAL) for (const { path, hash } of listed()) if (!files.has(path) && existsSync(`${REAL}/${hash}.bin`)) files.set(path, readFileSync(`${REAL}/${hash}.bin`));
  // As GitHub Pages answers.
  site.languages = async (name, asked) => {
    if (mozilla.slow) await new Promise((r) => setTimeout(r, mozilla.slow));
    mozilla.asked.push({ path: name, range: asked });
    const wrong = mozilla.before(name);
    if (wrong === false) return new Response('the int', { status: 206 });
    if (typeof wrong === 'number') return new Response('', { status: wrong });
    const range = /^bytes=(\d+)-(\d+)$/.exec(asked);
    const file = [...files.values()].find((f) => `${hashOf(f)}.bin` === name);
    if (!file || !range) return new Response('', { status: file ? 400 : 404 });
    const part = Uint8Array.from(file.subarray(Number(range[1]), Number(range[2]) + 1));
    if (mozilla.damaged) part[0] ^= 1;
    return new Response(part, { status: 206 });
  };
}
/** Opens the reader again, as the server has it now: the service worker would give the page it kept. */
export async function fresh() {
  await go('about:blank');
  await b.send('Storage.clearDataForOrigin', { origin: new URL(address()).origin, storageTypes: 'service_workers,cache_storage' });
  await go(address());
  await settled();
  await wait(700); // what begins with the page is over, and a finger is seen when it comes
}
/** Those the program has. */
export function listed(): { path: string; size: number; hash: string }[] {
  const { engine, steps } = JSON.parse(readFileSync(`${import.meta.dir}/../src/languages.json`, 'utf8'));
  return [engine, ...Object.values(steps).flatMap((s) => Object.values(s as object))];
}

// What the tests of the translation do with its box.
export const box = () => b.run<string>('document.querySelector("[aria-label=Tradução]")?.innerText ?? ""');
export const step = async (name: string, ms = 15000) => {
  try { await b.until(`the step ${name}`, () => b.run(`!!document.querySelector("[data-translation=${name}]")`), ms); }
  catch (e) { throw new Error(`${(e as Error).message}, and it says: ${(await box()).split('✕').pop()} (${mozilla.asked.length} asked)`); }
};
export const says = (what: string) => b.until(what, async () => (await box()).includes(what), 15000);
export const pick = (name: string, value: string) => b.run(`(() => { const e = document.querySelector('[aria-label="${name}"]'); e.value = '${value}'; e.dispatchEvent(new Event('change', { bubbles: true })); })()`);
export const word = async (line: number, index: number) => { await b.drag(await at(line, index), [], { hold: 600 }); await wait(100); };
/** In the place of the list of Android, which the browser of the tests may not have. */
export const share = () => b.run('void (navigator.share = async ({ text }) => { window.shared = text; })');
/** Translates a word, with the languages at hand from there on. */
export async function ready(line = 6, index = 2) {
  await word(line, index);
  await press('Traduzir');
  await step('ask');
  await press('Baixar e traduzir');
  await step('done');
}
