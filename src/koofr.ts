// The books that wait in the user's Koofr. The computer leaves them there (`pack/send.py`). All that is written from here is which books this device has,
// and what the user said of the citations: each device in files of its own, which the computer puts together.
import { useSyncExternalStore } from 'react';
import { tr } from './lang';
import { Shelved, allRequests, deviceHere, leaving, setSetting, setting } from './store';

const API = 'https://app.koofr.net'; // with that of Zotero, the only addresses the page may reach: see the CSP in index.html
const FOLDER = '/Leitor do Stacks';
const PART = 1 << 23;
const TRIES = 5;

/** The password is one that the user made in Koofr for this program. It was typed here, and goes nowhere but there. */
export interface Koofr { user: string; password: string; mount: string }

interface Sent { name: string; size: number }
/** A book of the list. `id` is what `idOf` gives for its PDF. */
export interface Waiting { id: string; title: string; authors: string | null; year: number; attachment: string; made: string; pdf: Sent; package: Sent & { sha256: string } }

const basic = (user: string, password: string) => `Basic ${btoa(String.fromCharCode(...new TextEncoder().encode(`${user}:${password}`)))}`;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The message is for the user. What went wrong on the way may be tried `again`. */
class Refused extends Error { constructor(message: string, readonly again = false, readonly status = 0) { super(message); } }

async function ask(who: Pick<Koofr, 'user' | 'password'>, path: string, range?: [start: number, end: number], form?: FormData): Promise<ArrayBuffer> {
  let answer: Response;
  let body: ArrayBuffer;
  try {
    answer = await fetch(API + path, {
      method: form ? 'POST' : 'GET', body: form,
      cache: 'no-store', referrerPolicy: 'no-referrer', credentials: 'omit', signal: AbortSignal.timeout(120000),
      headers: { Authorization: basic(who.user, who.password), ...(range ? { Range: `bytes=${range[0]}-${range[1] - 1}` } : {}) },
    });
    body = await answer.arrayBuffer();
  } catch {
    throw new Refused(tr`Sem internet, ou o Koofr não respondeu.`, true);
  }
  if (answer.status === 401) throw new Refused(tr`O Koofr não aceitou o e-mail ou a senha de aplicativo.`, false, 401);
  if (!answer.ok) throw new Refused(tr`O Koofr respondeu com um erro (${answer.status}).`, answer.status === 429 || answer.status >= 500, answer.status);
  if (range && body.byteLength !== range[1] - range[0]) throw new Refused(tr`O arquivo mudou no Koofr enquanto era baixado. Procure de novo.`);
  return body;
}
const read = (k: Koofr, name: string, range?: [number, number]) => ask(k, `/content/api/v2.1/mounts/${encodeURIComponent(k.mount)}/files/get?path=${encodeURIComponent(`${FOLDER}/${name}`)}`, range);
async function put(k: Koofr, name: string, what: object) {
  const form = new FormData();
  form.append('file', new Blob([JSON.stringify({ format: 1, at: new Date().toISOString().replace(/\.\d+/, ''), ...what })]), name);
  await ask(k, `/content/api/v2.1/mounts/${encodeURIComponent(k.mount)}/files/put?path=${encodeURIComponent(FOLDER)}&filename=${name}&overwrite=true&autorename=false`, undefined, form);
}
const json = (body: ArrayBuffer) => JSON.parse(new TextDecoder().decode(body));

/** Finds whether Koofr knows the user, and keeps the password if it does. */
export async function connect(user: string, password: string): Promise<Koofr> {
  const who = { user: user.trim(), password: password.trim() };
  const { mounts } = json(await ask(who, '/api/v2.1/mounts')) as { mounts: { id: string; isPrimary: boolean }[] };
  const mount = mounts.find((m) => m.isPrimary)?.id;
  if (!mount) throw new Error(tr`O Koofr não disse qual é a pasta principal da conta.`);
  await setSetting('koofr', { ...who, mount });
  return { ...who, mount };
}

/** What there is to download; nothing if the computer has not sent anything yet. */
export async function waiting(k: Koofr): Promise<Waiting[]> {
  let body: ArrayBuffer;
  try { body = await read(k, 'livros.json'); } catch (e) { if (e instanceof Refused && e.status === 404) return []; throw e; }
  const said = json(body) as { format: number; books: Waiting[] };
  if (said.format !== 1) throw new Error(tr`A lista de livros do Koofr é de outra versão. Atualize o leitor.`);
  return said.books;
}

/**
 * Tells the computer which books are here, so that Cotejo can say it. It is written only when it changed or when the user asks:
 * what they do with the books, as where they are reading, does not go.
 */
export async function tell(k: Koofr, books: Shelved[], always: boolean) {
  const here = books.map((b) => ({ id: b.id, title: b.title, attachment: b.attachment ?? '', size: b.pdfSize, made: b.packSize ? b.made ?? '' : '' })).sort((a, b) => (a.id < b.id ? -1 : 1));
  const { id, moved } = await deviceHere();
  const said = `${id} ${k.user} ${JSON.stringify(here)}`;
  if (!always && await setting('told') === said) return;
  await put(k, `tablet-${id}.json`, { books: here, moved });
  await setSetting('told', said);
}

/** A file there, to be read in parts. A part that does not come is asked again: the internet of a tablet comes and goes. */
export function there(k: Koofr, { name, size }: Sent) {
  return {
    size,
    async part(start: number, end: number): Promise<ArrayBuffer> {
      for (let n = 1; ; n++) {
        try { return await read(k, name, [start, end]); } catch (e) {
          if (e instanceof Refused && e.status === 404) throw new Error(tr`Este livro não está mais no Koofr. Procure de novo.`);
          if (!(e instanceof Refused && e.again) || n === TRIES) throw e;
          await pause(n * 2000);
        }
      }
    },
  };
}

/** The package of a book, whole and as it was sent. */
export async function packageOf(k: Koofr, book: Waiting): Promise<File> {
  const from = there(k, book.package);
  const parts: ArrayBuffer[] = [];
  for (let at = 0; at < from.size; at += PART) parts.push(await from.part(at, Math.min(at + PART, from.size)));
  const file = new File(parts, book.package.name);
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()))].map((b) => b.toString(16).padStart(2, '0')).join('');
  if (hash !== book.package.sha256) throw new Error(tr`O pacote mudou no Koofr enquanto era baixado. Procure de novo.`);
  return file;
}

export const account = () => setting('koofr');

// --------------------------------------------------------------------------- what the user said of the citations

const SOON = 3000;
const AGAIN = 60000;
export interface Asking { /** `off` is without Koofr: they go in the safety copy. */ state: 'off' | 'waiting' | 'sent'; trouble: string }
let asking: Asking = { state: 'off', trouble: '' };
let timer = 0;
const watching = new Set<() => void>();
const say = (state: Asking['state'], trouble = '') => { asking = { state, trouble }; watching.forEach((f) => f()); };
export const useAsking = () => useSyncExternalStore((f) => { watching.add(f); return () => { watching.delete(f); }; }, () => asking);

/** Leaves there all the requests that Cotejo has not answered, in place of the last ones. */
export async function sendRequests(): Promise<void> {
  clearTimeout(timer);
  timer = 0;
  // Another window of the program may be sending too.
  await navigator.locks.request('stacks-leitor-koofr', async () => {
    const k = await account();
    if (!k) return say('off');
    const last = await setting('asked');
    const { id } = await deviceHere();
    const now = async () => `${id} ${k.user} ${JSON.stringify((await allRequests()).map((r) => [r.id, !!r.withdrawn]).sort())}`;
    const these = await now();
    if (last === these || (!last && these.endsWith('[]'))) return say('sent');
    say('waiting');
    try {
      await put(k, `pedidos-${id}.json`, { requests: await leaving() });
      await setSetting('asked', these);
      if (await now() === these) say('sent'); else sendSoon();
    } catch (e) {
      say('waiting', e instanceof Error ? e.message : String(e));
      if (!timer) timer = window.setTimeout(sendRequests, AGAIN);
    }
  });
}
/** A little after the last one, as many come in a row. */
export function sendSoon() {
  clearTimeout(timer);
  timer = window.setTimeout(sendRequests, SOON);
  if (asking.state === 'sent') say('waiting');
}
export function startAsking() {
  addEventListener('online', () => { sendRequests().catch(() => {}); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && timer) sendRequests().catch(() => {}); }); // Android may close it when it leaves
  sendRequests().catch(() => {});
}
