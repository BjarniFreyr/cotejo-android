// The highlights and the codes between the tablet and zotero.org. Nobody asked for it and nothing leaves the tablet until the user gives a key, and then lets it send.
import { useSyncExternalStore } from 'react';
import { Codebook, NOTE_TAG, isCode, readNotes } from './codes';
import { Edit, Move, applied, movedTag, newNote, retagged, revivals, revive, saysTheSame, writeNote } from './edits';
import { tr } from './lang';
import { newKey } from './marks';
import { Annotation, bodyOf, thereOf } from './states';
import { Account, Shelved, addEdits, allBooks, allChanges, compare, isWaiting, keepCodebook, keepThere, kept, keptCodes, moveIs, refuse, setSetting, setting, settle, trying, updateBook } from './store';

const API = 'https://api.zotero.org'; // with that of Koofr, the only addresses the page may reach: see the CSP in index.html
const BATCH = 50; // the most Zotero takes at a time
const SOON = 3000;
const AGAIN = 60000;

/** Nothing can be done now. The message is for the user. `refused` is that the key is not good for it. */
class NotNow extends Error { constructor(message: string, readonly refused = false) { super(message); } }

// --------------------------------------------------------------------------- asking

let notBefore = 0; // Zotero asks for a pause when it has too much to do

async function ask(key: string, path: string, { version, body }: { version?: number; body?: unknown } = {}): Promise<Response> {
  const pause = notBefore - Date.now();
  if (pause > 10000) throw new NotNow(tr`O Zotero pediu para esperar um pouco. Tento de novo sozinho.`);
  if (pause > 0) await new Promise((r) => setTimeout(r, pause));
  let answer: Response;
  try {
    answer = await fetch(API + path, {
      method: body ? 'POST' : 'GET', cache: 'no-store', referrerPolicy: 'no-referrer', credentials: 'omit', signal: AbortSignal.timeout(45000), body: body ? JSON.stringify(body) : undefined,
      headers: { 'Zotero-API-Version': '3', 'Zotero-API-Key': key, ...(version ? { 'If-Modified-Since-Version': String(version) } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    });
  } catch {
    throw new NotNow(tr`Sem internet, ou o Zotero não respondeu. O que você fez espera aqui.`);
  }
  const wait = Number(answer.headers.get('Backoff') ?? answer.headers.get('Retry-After') ?? 0);
  if (wait > 0) notBefore = Date.now() + wait * 1000;
  if (answer.status === 429 || answer.status === 503) {
    if (!wait) notBefore = Date.now() + 30000;
    throw new NotNow(tr`O Zotero está ocupado. Tento de novo sozinho.`);
  }
  if (answer.status === 403) throw new NotNow(body ? tr`Esta chave não pode mais gravar no Zotero. Conecte de novo, com uma chave que possa.` : tr`O Zotero não aceita mais esta chave. Conecte de novo.`, true);
  if (!answer.ok && answer.status !== 304 && answer.status !== 404) throw new NotNow(tr`O Zotero respondeu com um erro (${answer.status}). O que você fez espera aqui.`);
  return answer;
}

interface Key { userID: number; username: string; access?: { user?: { library?: boolean; notes?: boolean; write?: boolean } } }

/** Finds whose key this is. */
export async function connect(typed: string): Promise<Account> {
  const key = typed.trim();
  if (!/^[A-Za-z0-9]{10,}$/.test(key)) throw new Error(tr`Isto não parece uma chave do Zotero: são só letras e números.`);
  const answer = await ask(key, '/keys/current').catch((e) => { throw e instanceof NotNow && e.refused ? new Error(tr`O Zotero não conhece esta chave.`) : e; });
  if (!answer.ok) throw new Error(tr`O Zotero não conhece esta chave.`);
  const { userID, username, access } = await answer.json() as Key;
  if (!access?.user?.library) throw new Error(tr`Esta chave não pode ler a sua biblioteca. Crie outra, com “Allow library access”.`);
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
    if (!answer.ok) throw new NotNow(tr`O Zotero recusou o envio (${answer.status}). O que você fez espera aqui.`);
    const report = await answer.json() as Report;
    let again = false;
    for (const [n, c] of waiting.entries()) {
      const failed = report.failed?.[n];
      if (report.successful?.[n]) await settle(c, thereOf(book.id, report.successful[n].data));
      else if (report.unchanged?.[n]) await settle(c, { ...known.get(c.key)!, trashed: !c.now, state: c.now ?? known.get(c.key)!.state });
      else if (failed?.code === 412 || failed?.code === 404) again = true;
      else await refuse(c, String(failed?.message ?? tr`O Zotero não disse por quê.`).slice(0, 300));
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

const codeTags = (account: Account) => all<{ tag: string }>(account, 'tags?q=cod:&qmode=startsWith&sort=title');
const AT_ONCE = 10; // tags in one address

/** Puts the new tags on everything in the library that has the old ones, also outside of the books that are here, and in the trash. Gives whether there may be more. */
async function retag(account: Account, move: Move): Promise<boolean> {
  const tags = await codeTags(account);
  if (typeof tags === 'string') return false;
  const names = [...new Set(tags.found.map((t) => t.tag))].filter((t) => movedTag(t, move) !== t);
  let more = false;
  for (let n = 0; n < names.length; n += AT_ONCE) {
    const items = await all<{ data: { key: string; version: number; tags?: { tag: string; type?: number }[] } }>(account, `items?includeTrashed=1&tag=${encodeURIComponent(names.slice(n, n + AT_ONCE).join(' || '))}&sort=dateAdded&direction=asc`);
    if (typeof items === 'string') continue;
    const bodies = items.found.flatMap(({ data }) => { const tags = retagged(data.tags ?? [], move); return tags ? [{ key: data.key, version: data.version, tags }] : []; });
    for (let k = 0; k < bodies.length; k += BATCH) {
      const answer = await ask(account.key, `/users/${account.user}/items`, { body: bodies.slice(k, k + BATCH) });
      if (!answer.ok) throw new NotNow(tr`O Zotero recusou a mudança nos códigos (${answer.status}). Ela espera aqui.`);
      for (const failed of Object.values((await answer.json() as Report).failed ?? {})) {
        if (failed.code !== 412 && failed.code !== 404) throw new NotNow(tr`O Zotero recusou a mudança nos códigos: ${String(failed.message).slice(0, 300)}`);
        more = true; // it changed there at this very moment
      }
    }
  }
  return more;
}

/** The other names of the codes, one at a time and in order. They go before the highlights, whose changes already have the new names. */
async function sendMoves(account: Account) {
  for (;;) {
    const move = (await keptCodes()).edits.find((e): e is Edit & Move => e.what === 'move' && e.stage !== 'done');
    if (!move) return;
    if (!(await moveIs(move.id, 'started'))) continue; // it was undone meanwhile
    for (let round = 0; await retag(account, move); round++) if (round === 4) throw new NotNow(tr`Os destaques estão mudando no Zotero neste momento. Tento de novo sozinho.`);
    await moveIs(move.id, 'done');
    say({});
  }
}

/**
 * The codes of the library, with the note that has their colours and memos. `seen` is the version of the library that the books gave: if the codes
 * are not older, there is nothing to ask. `again` is that the user asked for it, perhaps after letting the key read notes, which does not change
 * the version. `sends` is whether what was done to the codes may be written in the note. It is written over what is there at that moment.
 */
async function syncCodebook(account: Account, seen: number, again: boolean, sends: boolean): Promise<Codebook | undefined> {
  const { library, book: last, edits } = await keptCodes();
  if (last && last.version >= seen && !(again && last.hidden) && !(sends && edits.length)) return last;
  for (let round = 0; ; round++) {
    const tags = await codeTags(account);
    const notes = await all<{ data: { key: string; version: number; note?: string; dateAdded?: string } }>(account, `items?itemType=note&tag=${NOTE_TAG}&sort=dateAdded&direction=asc`);
    if (typeof tags === 'string' || typeof notes === 'string') return last;
    // Zotero does not say that it hides the notes. One that is not seen is not written either, or there would be two.
    const hidden = !notes.found.length && !(await (await ask(account.key, '/keys/current')).json() as Key).access?.user?.notes;
    const used = [...new Set(tags.found.map((t) => t.tag).filter(isCode))]; // one put by hand and by a program comes twice
    const read = { used, ...readNotes(notes.found.map((n) => n.data.note ?? ''), used) };
    let watched = last?.revived ?? {};
    if (!hidden && sends) {
      const { again, left } = revive(watched, read);
      if (again.length) await addEdits(again);
      watched = left;
    }
    // One that has a new name goes to the note only after the highlights have it: the plugin would find the old one still in use.
    const waiting = !hidden && sends ? (await keptCodes()).edits : [];
    const until = waiting.findIndex((e) => e.what === 'move' && e.stage !== 'done');
    const ready = until < 0 ? waiting : waiting.slice(0, until);
    const next = applied(read, ready);
    const [note] = notes.found;
    if (ready.length && !saysTheSame(note?.data.note ?? '', next)) {
      const body = note ? { key: note.data.key, version: note.data.version } : newNote(newKey());
      const answer = await ask(account.key, `/users/${account.user}/items`, { body: [{ ...body, note: writeNote(next, note?.data.note) }] });
      if (!answer.ok) throw new NotNow(tr`O Zotero recusou o catálogo de códigos (${answer.status}). O que você fez espera aqui.`);
      const failed = (await answer.json() as Report).failed?.[0];
      if (failed?.code === 412 && round < 4) continue; // somebody wrote it meanwhile
      if (failed) throw new NotNow(tr`O Zotero recusou o catálogo de códigos: ${String(failed.message).slice(0, 300)}`);
    }
    const now: Codebook = { library, version: tags.version, at: new Date().toISOString(), ...next, hidden, revived: { ...watched, ...revivals(read.meta, next.meta) } };
    await keepCodebook(now, ready.map((e) => e.id));
    say({});
    return now;
  }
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
    const { book: codes, edits } = await keptCodes();
    const sends = account.sending && account.writes;
    if (!books.length && !whole && codes && !(sends && edits.length)) return;
    say({ busy: true });
    let trouble = '';
    try {
      let seen = 0;
      // Without having read the note, or without being able to, it is not known what the codes have.
      if (sends && edits.some((e) => e.what === 'move') && !(await syncCodebook(account, 0, true, false))?.hidden) await sendMoves(account);
      for (const book of books) seen = Math.max(seen, await syncBook(account, book));
      await syncCodebook(account, seen, whole, sends);
    } catch (e) {
      trouble = e instanceof NotNow ? e.message : tr`Não consegui sincronizar: ${e instanceof Error ? e.message : String(e)}`;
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
export const syncSoon = (after = SOON) => { clearTimeout(timer); timer = window.setTimeout(sync, after); };
export const nowReading = (book: string) => { reading = book; if (book) syncSoon(); };

export function startSync() {
  addEventListener('online', () => { sync().catch(() => {}); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden || timer) sync().catch(() => {}); }); // Android may close it when it leaves
  sync().catch(() => {});
}
