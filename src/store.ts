// What the tablet keeps. The names are of this program alone: other apps at the same address share the storage of the browser.
import type { Codebook } from './codes';
import type { Koofr } from './koofr';
import { Change, Saved, There, chosen, nextChange, plan, settled } from './states';
import type { Request } from './requests';
import type { Order } from './shelf';
import type { Theme } from './View';
import { newKey, ofZotero } from './marks';

export type { Change, Saved, There };

const NAME = 'stacks-leitor';

export interface Shelved {
  /** Made from the PDF itself: the same file, added again, is the same book, with its highlights. */
  id: string;
  title: string;
  authors: string;
  year: number;
  /** It is an EPUB, and not a PDF. What the names here call the PDF is then the EPUB. */
  epub?: boolean;
  /** How many pages it has; 0 until a PDF without a package is opened. */
  pages: number;
  pdfSize: number;
  /** 0 when there is no package. */
  packSize: number;
  added: string;
  opened: string;
  /** Where the reading stopped: the page, from 0, and how far down it, from 0 to 1. In an EPUB, how far in the text of the chapter. */
  place: { page: number; part: number } | null;
  /** Of an EPUB, how much of its whole text is before that, from 0 to 1. */
  read?: number;
  zoom: number;
  /** The key of the PDF in Zotero, which came with the package; empty if it is not there, and missing if the package is of `FORMAT` 1. */
  attachment?: string;
  /** When the package was made. */
  made?: string;
  /** When Zotero was last asked about this book: in whose library, and the version it had then. `missing` is that the PDF is not there. */
  zotero?: { library: string; version: number; at: string; missing?: boolean };
}

/** The user in zotero.org. The key was typed here, and goes nowhere but there. */
export interface Account { key: string; user: string; name: string; writes: boolean; /** Whether the user lets what is done here be sent. */ sending: boolean }

let opening: Promise<IDBDatabase> | undefined;
const database = () => opening ??= new Promise<IDBDatabase>((resolve, reject) => {
  const request = indexedDB.open(NAME, 3);
  // A new version of the program only adds here: what is there may not have been sent to Zotero yet.
  request.onupgradeneeded = ({ oldVersion }) => {
    if (oldVersion < 1) {
      request.result.createObjectStore('books', { keyPath: 'id' });
      request.result.createObjectStore('changes', { keyPath: ['book', 'key'] });
      request.result.createObjectStore('settings');
    }
    if (oldVersion < 2) request.result.createObjectStore('zotero', { keyPath: ['book', 'key'] });
    if (oldVersion < 3) request.result.createObjectStore('requests', { keyPath: ['book', 'id'] });
  };
  request.onsuccess = () => {
    request.result.onversionchange = () => { request.result.close(); opening = undefined; };
    resolve(request.result);
  };
  request.onerror = () => { opening = undefined; reject(request.error); };
});

type Store = 'books' | 'changes' | 'settings' | 'zotero' | 'requests';
async function read<T>(store: Store, what: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const request = what((await database()).transaction(store).objectStore(store));
  return new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
}
/** It ends when what was written is on the disk. */
async function write(store: Store, what: (s: IDBObjectStore) => void): Promise<void> {
  const change = (await database()).transaction(store, 'readwrite', { durability: 'strict' });
  what(change.objectStore(store));
  return ended(change);
}
const ended = (change: IDBTransaction) => new Promise<void>((resolve, reject) => { change.oncomplete = () => resolve(); change.onabort = change.onerror = () => reject(change.error); });
const got = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });

export const allBooks = () => read<Shelved[]>('books', (s) => s.getAll());
export const putBook = (b: Shelved) => write('books', (s) => s.put(b));
/** Changes some fields, and only if the book is still here. */
export const updateBook = (id: string, fields: Partial<Shelved>) => write('books', (s) => {
  const request = s.get(id) as IDBRequest<Shelved | undefined>;
  request.onsuccess = () => { if (request.result) s.put({ ...request.result, ...fields }); };
});

const ofBook = (book: string) => IDBKeyRange.bound([book], [book, []]);
export const allChanges = () => read<Change[]>('changes', (s) => s.getAll());
/** What was done here to a book, and how Zotero had it, as they are at one moment. */
export async function kept(book: string): Promise<{ changes: Change[]; there: There[] }> {
  const at = (await database()).transaction(['changes', 'zotero']);
  const [changes, there] = await Promise.all([got<Change[]>(at.objectStore('changes').getAll(ofBook(book))), got<There[]>(at.objectStore('zotero').getAll(ofBook(book)))]);
  return { changes, there };
}

/**
 * Reads and writes the changes and what Zotero has with nobody else in between: the user may change a highlight while it is being sent.
 * `work` waits for nothing but the database, or the transaction would end before it.
 */
async function together(work: (changes: IDBObjectStore, zotero: IDBObjectStore) => Promise<void>) {
  const change = (await database()).transaction(['changes', 'zotero'], 'readwrite', { durability: 'strict' });
  const end = ended(change);
  try { await work(change.objectStore('changes'), change.objectStore('zotero')); } catch (e) { end.catch(() => {}); try { change.abort(); } catch { /* it had already failed */ } throw e; }
  await end;
}
const put = (changes: IDBObjectStore, book: string, key: string, change: Change | undefined) => { if (change) changes.put(change); else changes.delete([book, key]); };

/** Leaves a highlight as the user wants it. `was` is how the page had it before anything was done here: what Zotero is known to have wins over it. */
export const keepMark = (about: { book: string; key: string; was: Saved | null; trashed: boolean }, now: Saved | null) => together(async (changes, zotero) => {
  const id = [about.book, about.key];
  const [old, there] = [await got<Change | undefined>(changes.get(id)), await got<There | undefined>(zotero.get(id))];
  put(changes, about.book, about.key, nextChange(old, there ? { ...about, was: there.trashed ? null : there.state, trashed: there.trashed } : about, now));
});

/** Changes that now have what Zotero needs, by the key they had. */
export const complete = (book: string, done: Map<string, Change>) => together(async (changes) => {
  for (const [key, change] of done) {
    const old = await got<Change | undefined>(changes.get([book, key]));
    if (old?.at !== change.at) continue; // it changed meanwhile, and is completed the next time
    if (key !== change.key) {
      changes.delete([book, key]);
      const other = await got<Change | undefined>(changes.get([book, change.key]));
      if (other && other.at >= change.at) continue;
    }
    changes.put(change);
  }
});

/** Whether a change has all that Zotero needs. One made with a package of `FORMAT` 1 waits for a new one. */
export const canGo = (c: Change) => ofZotero(c.key) && (!c.now || !!c.now.position);
export const isWaiting = (c: Change) => canGo(c) && c.theirs === undefined && !c.problem;
/** It did not go, and only the user can say what to do. */
export const isStuck = (c: Change) => canGo(c) && !isWaiting(c);

/** What Zotero has of a book, just read. */
export const keepThere = (book: string, there: There[]) => write('zotero', (s) => { s.delete(ofBook(book)); there.forEach((t) => s.put(t)); });

/** Looks at the changes of a book over what Zotero has: some it already has, some go over what somebody did there, and some the user must choose. */
export const compare = (book: string) => together(async (changes, zotero) => {
  for (const c of await got<Change[]>(changes.getAll(ofBook(book)))) {
    if (!canGo(c)) continue;
    const { theirs: _, ...rest } = c;
    const p = plan(c, await got<There | undefined>(zotero.get([book, c.key])));
    if (p.what === 'done') changes.delete([book, c.key]);
    else changes.put(p.what === 'clash' ? { ...c, theirs: p.theirs } : { ...rest, was: p.was, now: p.now });
  }
});

/** About to be sent: if the answer is lost, it is known that what Zotero has came from here. */
export const trying = (sent: Change[]) => together(async (changes) => {
  for (const c of sent) {
    const latest = await got<Change | undefined>(changes.get([c.book, c.key]));
    if (latest && c.now) changes.put({ ...latest, tried: c.now });
  }
});

/** Zotero has this now. */
export const settle = (sent: Change, there: There) => together(async (changes, zotero) => {
  zotero.put(there);
  const latest = await got<Change | undefined>(changes.get([sent.book, sent.key]));
  if (latest) put(changes, sent.book, sent.key, settled(latest, sent.now, there));
});

/** Zotero refused this, unless it changed while it was being sent. */
export const refuse = (sent: Change, problem: string) => together(async (changes) => {
  const latest = await got<Change | undefined>(changes.get([sent.book, sent.key]));
  if (latest?.at === sent.at) changes.put({ ...latest, problem });
});

/** What the user decided about a change that could not go: one side or, of what was refused, to try again or to leave it as it is in Zotero. */
export const decide = ({ book, key }: Change, what: 'mine' | 'theirs' | 'again' | 'drop') => together(async (changes, zotero) => {
  const c = await got<Change | undefined>(changes.get([book, key]));
  if (!c) return;
  if (what === 'drop') return void changes.delete([book, key]);
  if (what === 'again') { const { problem: _, ...rest } = c; return void changes.put(rest); }
  const next = chosen(c, what, await got<There | undefined>(zotero.get([book, key])), newKey);
  changes.delete([book, key]);
  if (next) changes.put(next);
});

// --------------------------------------------------------------------------- requests to correct citations

export const allRequests = () => read<Request[]>('requests', (s) => s.getAll());
/** Changes the requests of a book, as they are at that moment: they may be on their way to the computer. Gives them as they were left. */
export async function changeRequests(book: string, work: (old: Request[]) => Request[]): Promise<Request[]> {
  const change = (await database()).transaction('requests', 'readwrite', { durability: 'strict' });
  const end = ended(change);
  const store = change.objectStore('requests');
  const old = await got<Request[]>(store.getAll(ofBook(book)));
  const next = work(old);
  old.filter((r) => !next.some((n) => n.id === r.id)).forEach((r) => store.delete([book, r.id]));
  next.filter((n) => !old.includes(n)).forEach((n) => store.put(n));
  await end;
  return next;
}
/** All of them, about to leave: from now on the computer may have them, even if the answer is lost. */
export async function leaving(): Promise<Request[]> {
  const change = (await database()).transaction('requests', 'readwrite', { durability: 'strict' });
  const end = ended(change);
  const store = change.objectStore('requests');
  const all = (await got<Request[]>(store.getAll())).map((r) => ({ ...r, sent: true }));
  all.forEach((r) => store.put(r));
  await end;
  return all;
}
/** What Stacks has dealt with is in the package, as it was left there, and is not asked any more. */
export const forgetAnswered = (book: string, ids: string[] = []) => changeRequests(book, (old) => old.filter((r) => !ids.includes(r.id)));

/** `reading` is the book that is open, `copied` when the last safety copy was made, `recent` the keys of the last codes used, `told` the last list of books that went to Koofr, `asked` the last requests, `device` which one of the user's devices this is, `theme` the paper that books are read on, and `order` that of the books in the library. */
interface Settings { reading: string; copied: string; account: Account; codebook: Codebook; recent: string[]; koofr: Koofr; told: string; asked: string; device: Device; theme: Theme; order: Order }
export const setting = <K extends keyof Settings>(name: K) => read<Settings[K] | undefined>('settings', (s) => s.get(name));
export const setSetting = <K extends keyof Settings>(name: K, value: Settings[K] | undefined) => write('settings', (s) => { if (value === undefined) s.delete(name); else s.put(value, name); });

/** `moved` is that, before each device had files of its own in Koofr, this one wrote those that were for all. */
export interface Device { id: string; moved: boolean }
/** Which device this is, for the computer to tell them apart: a number drawn the first time, that says nothing of it. */
export async function deviceHere(): Promise<Device> {
  const change = (await database()).transaction('settings', 'readwrite', { durability: 'strict' }); // one alone, or two that ask at once would draw two
  const end = ended(change);
  const store = change.objectStore('settings');
  let device = await got<Device | undefined>(store.get('device'));
  if (!device) {
    const id = [...crypto.getRandomValues(new Uint8Array(4))].map((b) => b.toString(16).padStart(2, '0')).join('');
    device = { id, moved: await got(store.get('told')) !== undefined };
    store.put(device, 'device');
  }
  await end;
  return device;
}

// --------------------------------------------------------------------------- files

const folder = async () => (await navigator.storage.getDirectory()).getDirectoryHandle(NAME, { create: true });
type FileKind = 'pdf' | 'epub' | 'stacks';
export const fileOf = async (id: string, kind: FileKind) => (await (await folder()).getFileHandle(`${id}.${kind}`)).getFile();

/** Something to be kept, read a part at a time: a file, or one that is still far. */
export interface Source { size: number; part: (start: number, end: number) => Promise<ArrayBuffer> }
export const local = (file: File): Source => ({ size: file.size, part: (start, end) => file.slice(start, end).arrayBuffer() });

/** Copies a file, a part at a time. The one that was there stays until the new one is whole. */
export async function keepFile(id: string, kind: FileKind, from: Source, progress: (part: number) => void) {
  const files = await folder();
  const name = `${id}.${kind}`;
  const handle = await files.getFileHandle(name, { create: true });
  const to = await handle.createWritable();
  try {
    for (let at = 0; at < from.size; at += 1 << 23) {
      progress(at / from.size);
      await to.write(await from.part(at, Math.min(at + (1 << 23), from.size)));
    }
    await to.close();
  } catch (e) {
    await to.abort().catch(() => {});
    if (!(await handle.getFile()).size) await files.removeEntry(name).catch(() => {}); // there was none before
    throw e;
  }
}
/** Takes away a file that turned out not to be of the book. */
export const dropFile = async (id: string, kind: FileKind) => (await folder()).removeEntry(`${id}.${kind}`).catch(() => {});

/** The book leaves; what was done in it and is not in Zotero stays, and is there if it comes back. */
export async function removeBook(id: string) {
  await write('books', (s) => s.delete(id));
  await write('zotero', (s) => s.delete(ofBook(id)));
  const files = await folder();
  for (const kind of ['pdf', 'epub', 'stacks']) await files.removeEntry(`${id}.${kind}`).catch(() => {});
}

/** The same file gives the same id: its size, and what is in its beginning and its end, where every change to a PDF shows, and to an EPUB, as the list of what is in it is at the end. */
export async function idOf(pdf: File): Promise<string> {
  const part = 1 << 20;
  const said = new Blob([`${pdf.size}:`, pdf.slice(0, part), pdf.slice(Math.max(part, pdf.size - part))]);
  const hash = await crypto.subtle.digest('SHA-256', await said.arrayBuffer());
  return [...new Uint8Array(hash).slice(0, 12)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// --------------------------------------------------------------------------- safety copy

interface Copy { program: typeof NAME; format: 1; at: string; books: Pick<Shelved, 'id' | 'title' | 'authors' | 'year' | 'pdfSize'>[]; changes: Change[]; requests?: Request[] }

/** Stacks reads the requests of this same file, for who does not use Koofr. */
export async function safetyCopy(): Promise<File> {
  const at = new Date().toISOString();
  const books = (await allBooks()).map(({ id, title, authors, year, pdfSize }) => ({ id, title, authors, year, pdfSize }));
  const copy: Copy = { program: NAME, format: 1, at, books, changes: await allChanges(), requests: await leaving() };
  return new File([JSON.stringify(copy)], `cópia do leitor ${at.slice(0, 16).replace('T', ' ').replace(':', 'h')}.json`, { type: 'application/json' });
}

/** Puts back what a copy has. What is here is kept, unless the copy has something newer. */
export async function restore(file: File): Promise<number> {
  let copy: Copy;
  try { copy = JSON.parse(await file.text()); } catch { throw new Error(`“${file.name}” não é uma cópia do leitor.`); }
  if (copy?.program !== NAME || !Array.isArray(copy.changes)) throw new Error(`“${file.name}” não é uma cópia do leitor.`);
  if (copy.format !== 1) throw new Error('Esta cópia é de uma versão mais nova do leitor. Atualize-o primeiro.');
  const here = new Map((await allChanges()).map((c) => [`${c.book}/${c.key}`, c.at]));
  const newer = copy.changes.filter((c) => (here.get(`${c.book}/${c.key}`) ?? '') < c.at);
  // Only what was done: how it stood with Zotero then says nothing about now.
  await write('changes', (s) => newer.forEach(({ book, key, was, now, at }) => s.put({ book, key, was, now, at })));
  // If the user has said anything else of the citations of a book since, that is what counts.
  const asked = new Set((await allRequests()).map((r) => r.book));
  const requests = (copy.requests ?? []).filter((r) => !asked.has(r.book));
  await write('requests', (s) => requests.forEach((r) => s.put(r)));
  return newer.length + requests.filter((r) => !r.withdrawn).length;
}
