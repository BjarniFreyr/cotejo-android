// The highlights and the codes between the tablet and zotero.org. Nobody asked for it and nothing leaves the tablet until the user gives a key, and then lets it send.
import { useSyncExternalStore } from 'react';
import { NOTE_TAG, isCode, readNotes } from './codes';
import { Annotation, bodyOf, thereOf } from './states';
import { Account, Shelved, allBooks, allChanges, compare, isWaiting, keepThere, kept, refuse, setSetting, setting, settle, trying, updateBook } from './store';

const API = 'https://api.zotero.org'; // with that of Koofr, the only addresses the page may reach: see the CSP in index.html
const BATCH = 50; // the most Zotero takes at a time
const SOON = 3000;
const AGAIN = 60000;

/** Nothing can be done now. The message is for the user. */
class NotNow extends Error {}

// --------------------------------------------------------------------------- asking

let notBefore = 0; // Zotero asks for a pause when it has too much to do

async function ask(key: string, path: string, { version, body }: { version?: number; body?: unknown } = {}): Promise<Response> {
  const pause = notBefore - Date.now();
  if (pause > 10000) throw new NotNow('O Zotero pediu para esperar um pouco. Tento de novo sozinho.');
  if (pause > 0) await new Promise((r) => setTimeout(r, pause));
  let answer: Response;
  try {
    answer = await fetch(API + path, {
      method: body ? 'POST' : 'GET', cache: 'no-store', referrerPolicy: 'no-referrer', credentials: 'omit', signal: AbortSignal.timeout(45000), body: body ? JSON.stringify(body) : undefined,
      headers: { 'Zotero-API-Version': '3', 'Zotero-API-Key': key, ...(version ? { 'If-Modified-Since-Version': String(version) } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    });
  } catch {
    throw new NotNow('Sem internet, ou o Zotero não respondeu. O que você fez espera aqui.');
  }
  const wait = Number(answer.headers.get('Backoff') ?? answer.headers.get('Retry-After') ?? 0);
  if (wait > 0) notBefore = Date.now() + wait * 1000;
  if (answer.status === 429 || answer.status === 503) {
    if (!wait) notBefore = Date.now() + 30000;
    throw new NotNow('O Zotero está ocupado. Tento de novo sozinho.');
  }
  if (answer.status === 403) throw new NotNow(body ? 'Esta chave não pode mais gravar no Zotero. Conecte de novo, com uma chave que possa.' : 'O Zotero não aceita mais esta chave. Conecte de novo.');
  if (!answer.ok && answer.status !== 304 && answer.status !== 404) throw new NotNow(`O Zotero respondeu com um erro (${answer.status}). O que você fez espera aqui.`);
  return answer;
}

interface Key { userID: number; username: string; access?: { user?: { library?: boolean; notes?: boolean; write?: boolean } } }

/** Finds whose key this is. */
export async function connect(typed: string): Promise<Account> {
  const key = typed.trim();
  if (!/^[A-Za-z0-9]{10,}$/.test(key)) throw new Error('Isto não parece uma chave do Zotero: são só letras e números.');
  const answer = await ask(key, '/keys/current').catch((e) => { throw /chave/.test(e.message) ? new Error('O Zotero não conhece esta chave.') : e; });
  if (!answer.ok) throw new Error('O Zotero não conhece esta chave.');
  const { userID, username, access } = await answer.json() as Key;
  if (!access?.user?.library) throw new Error('Esta chave não pode ler a sua biblioteca. Crie outra, com “Allow library access”.');
  const account = { key, user: String(userID), name: username, writes: !!access.user.write, sending: false };
  await setSetting('account', account);
  return account;
}

/** All that a question to the library of the user gives, however many pages it takes, or that nothing changed there since `version`. */
async function all<T>(account: Account, path: string, version?: number): Promise<{ found: T[]; version: number } | 'same' | 'missing'> {
  const found: T[] = [];
  for (let first = 0; ;) {
    const answer = await ask(account.key, `/users/${account.user}/${path}&limit=100&start=${found.length}`, { version });
    if (answer.status === 304) return 'same';
    if (answer.status === 404) return 'missing';
    const page = await answer.json() as T[];
    first ||= Number(answer.headers.get('Last-Modified-Version')); // what changes while the others come is seen the next time
    found.push(...page);
    if (!page.length || found.length >= Number(answer.headers.get('Total-Results'))) return { found, version: first };
  }
}

// --------------------------------------------------------------------------- one book

type Report = Partial<Record<'successful' | 'unchanged' | 'failed', Record<string, any>>>;

/** Sends what waits. True is that something changed there at this very moment, and has to be compared again. */
async function send(account: Account, book: Shelved): Promise<boolean> {
  for (;;) {
    await compare(book.id);
    const { changes, there } = await kept(book.id);
    const known = new Map(there.map((t) => [t.key, t]));
    const waiting = changes.filter(isWaiting).sort((a, b) => (a.at < b.at ? -1 : 1)).slice(0, BATCH);
    if (!waiting.length) return false;
    await trying(waiting);
    const answer = await ask(account.key, `/users/${account.user}/items`, { body: waiting.map((c) => bodyOf(c.key, book.attachment!, c.now, known.get(c.key))) });
    if (!answer.ok) throw new NotNow(`O Zotero recusou o envio (${answer.status}). O que você fez espera aqui.`);
    const report = await answer.json() as Report;
    let again = false;
    for (const [n, c] of waiting.entries()) {
      const failed = report.failed?.[n];
      if (report.successful?.[n]) await settle(c, thereOf(book.id, report.successful[n].data));
      else if (report.unchanged?.[n]) await settle(c, { ...known.get(c.key)!, trashed: !c.now, state: c.now ?? known.get(c.key)!.state });
      else if (failed?.code === 412 || failed?.code === 404) again = true;
      else await refuse(c, String(failed?.message ?? 'O Zotero não disse por quê.').slice(0, 300));
    }
    tell(book.id);
    if (again) return true;
  }
}

/** Gives the version of the library, or 0 if the book is not there. */
async function syncBook(account: Account, book: Shelved): Promise<number> {
  const { attachment } = book;
  const library = `users/${account.user}`;
  for (let round = 0; round < 4; round++) {
    const last = book.zotero?.library === library && !book.zotero.missing ? book.zotero : undefined;
    // Also those in the trash.
    const answer = await all<{ data: Annotation }>(account, `items/${attachment}/children?includeTrashed=1&sort=dateAdded&direction=asc`, round ? undefined : last?.version);
    const at = new Date().toISOString();
    if (answer === 'missing') {
      // What is known of the book stays as it is, as this may be another library.
      await updateBook(book.id, { zotero: { ...(book.zotero ?? { library, version: 0, at: '' }), missing: true } });
      tell(book.id);
      return 0;
    }
    if (answer !== 'same') await keepThere(book.id, answer.found.filter((i) => i.data.itemType === 'annotation').map((i) => thereOf(book.id, i.data)));
    book = { ...book, zotero: { library, version: answer === 'same' ? last!.version : answer.version, at } };
    await updateBook(book.id, { zotero: book.zotero });
    await compare(book.id);
    tell(book.id);
    if (!account.sending || !account.writes || !(await send(account, book))) break;
  }
  return book.zotero!.version;
}

// --------------------------------------------------------------------------- the codes

/**
 * The codes of the library, with the note that has their colours and memos. Nothing is written there: what is put on a highlight goes with it.
 * `seen` is the version of the library that the books gave: if the codes are not older, there is nothing to ask. `again` is that the user
 * asked for it, perhaps after letting the key read notes, which does not change the version.
 */
async function syncCodebook(account: Account, seen: number, again: boolean) {
  const library = `users/${account.user}`;
  const last = await setting('codebook');
  if (last?.library === library && last.version >= seen && !(again && last.hidden)) return;
  const tags = await all<{ tag: string }>(account, 'tags?q=cod:&qmode=startsWith&sort=title');
  const notes = await all<{ data: { note?: string; dateAdded?: string } }>(account, `items?itemType=note&tag=${NOTE_TAG}&sort=dateAdded&direction=asc`);
  if (typeof tags === 'string' || typeof notes === 'string') return;
  // Zotero does not say that it hides the notes.
  const hidden = !notes.found.length && !(await (await ask(account.key, '/keys/current')).json() as Key).access?.user?.notes;
  const used = [...new Set(tags.found.map((t) => t.tag).filter(isCode))]; // one put by hand and by a program comes twice
  await setSetting('codebook', { library, version: tags.version, at: new Date().toISOString(), used, ...readNotes(notes.found.map((n) => n.data.note ?? ''), used), hidden });
  say({});
}

// --------------------------------------------------------------------------- when

export interface Status { busy: boolean; /** Why the last time did not work. */ trouble: string; /** Raised each time something kept changed. */ turn: number }
let status: Status = { busy: false, trouble: '', turn: 0 };
const watching = new Set<(book: string) => void>();
const say = (what: Partial<Status>, book = '') => { status = { ...status, ...what, turn: status.turn + 1 }; watching.forEach((f) => f(book)); };
/** What is kept of a book changed, and not by the page that shows it. */
export const tell = (book: string) => say({}, book);
export const watch = (f: (book: string) => void) => { watching.add(f); return () => { watching.delete(f); }; };
export const useSync = () => useSyncExternalStore(watch, () => status);

let reading = ''; // the book that is open
let timer = 0;
let turn: Promise<unknown> = Promise.resolve();

/** Asks and sends, one book at a time: all of them, or the one that is open and those with something to send. */
export function sync(whole = false): Promise<void> {
  clearTimeout(timer);
  timer = 0;
  const work = async () => {
    const account = await setting('account');
    if (!account) return;
    const waiting = new Set((await allChanges()).filter(isWaiting).map((c) => c.book));
    const books = (await allBooks()).filter((b) => b.attachment && (whole || b.id === reading || waiting.has(b.id)));
    if (!books.length) return;
    say({ busy: true });
    let trouble = '';
    try {
      let seen = 0;
      for (const book of books) seen = Math.max(seen, await syncBook(account, book));
      await syncCodebook(account, seen, whole);
    } catch (e) {
      trouble = e instanceof NotNow ? e.message : `Não consegui sincronizar: ${e instanceof Error ? e.message : e}`;
      if (!timer) timer = window.setTimeout(sync, AGAIN);
    }
    say({ busy: false, trouble });
  };
  // Another window of the program may be sending too.
  const next = turn.then(async () => { await navigator.locks.request('stacks-leitor-zotero', work); });
  turn = next.catch(() => {});
  return next;
}
/** A little after the last change, so that a comment does not go letter by letter. */
export const syncSoon = () => { clearTimeout(timer); timer = window.setTimeout(sync, SOON); };
export const nowReading = (book: string) => { reading = book; if (book) syncSoon(); };

export function startSync() {
  addEventListener('online', () => { sync().catch(() => {}); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden || timer) sync().catch(() => {}); }); // Android may close it when it leaves
  sync().catch(() => {});
}
