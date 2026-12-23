// What the tablet keeps. The names are of this program alone: other apps at the same address share the storage of the browser.
import type { Mark } from './book';

const NAME = 'stacks-leitor';

export interface Shelved {
  /** Made from the PDF itself: the same file, added again, is the same book, with its highlights. */
  id: string;
  title: string;
  authors: string;
  year: number;
  /** How many pages it has; 0 until a PDF without a package is opened. */
  pages: number;
  pdfSize: number;
  /** 0 when there is no package. */
  packSize: number;
  added: string;
  opened: string;
  /** Where the reading stopped: the page, from 0, and how far down it, from 0 to 1. */
  place: { page: number; part: number } | null;
  zoom: number;
}

/** A highlight as it is kept: only places in the PDF, as the offsets in the text change when Stacks reads the book again. */
export interface Saved extends Pick<Mark, 'kind' | 'color' | 'comment' | 'text' | 'tags'> { places: { page: number; boxes: [number, number, number, number][] }[] }

/** What was done to a highlight here: how it was in the package, or null if it was made here, and how it is now, or null if it was deleted. */
export interface Change { book: string; key: string; was: Saved | null; now: Saved | null; at: string }

let opening: Promise<IDBDatabase> | undefined;
const database = () => opening ??= new Promise<IDBDatabase>((resolve, reject) => {
  const request = indexedDB.open(NAME, 1);
  // A new version of the program only adds here: what is there may not have been sent to Zotero yet.
  request.onupgradeneeded = () => {
    request.result.createObjectStore('books', { keyPath: 'id' });
    request.result.createObjectStore('changes', { keyPath: ['book', 'key'] });
    request.result.createObjectStore('settings');
  };
  request.onsuccess = () => {
    request.result.onversionchange = () => { request.result.close(); opening = undefined; };
    resolve(request.result);
  };
  request.onerror = () => { opening = undefined; reject(request.error); };
});

type Store = 'books' | 'changes' | 'settings';
async function read<T>(store: Store, what: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const request = what((await database()).transaction(store).objectStore(store));
  return new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
}
/** It ends when what was written is on the disk. */
async function write(store: Store, what: (s: IDBObjectStore) => void): Promise<void> {
  const change = (await database()).transaction(store, 'readwrite', { durability: 'strict' });
  what(change.objectStore(store));
  return new Promise((resolve, reject) => { change.oncomplete = () => resolve(); change.onabort = change.onerror = () => reject(change.error); });
}

export const allBooks = () => read<Shelved[]>('books', (s) => s.getAll());
export const putBook = (b: Shelved) => write('books', (s) => s.put(b));
/** Changes some fields, and only if the book is still here. */
export const updateBook = (id: string, fields: Partial<Shelved>) => write('books', (s) => {
  const request = s.get(id) as IDBRequest<Shelved | undefined>;
  request.onsuccess = () => { if (request.result) s.put({ ...request.result, ...fields }); };
});

export const allChanges = () => read<Change[]>('changes', (s) => s.getAll());
export const changesOf = (book: string) => read<Change[]>('changes', (s) => s.getAll(IDBKeyRange.bound([book], [book, []])));
export const keepChange = (book: string, key: string, change: Change | undefined) => write('changes', (s) => { if (change) s.put(change); else s.delete([book, key]); });

/** `reading` is the book that is open, and `copied` when the last safety copy was made. */
export const setting = (name: 'reading' | 'copied') => read<string | undefined>('settings', (s) => s.get(name));
export const setSetting = (name: 'reading' | 'copied', value: string) => write('settings', (s) => s.put(value, name));

// --------------------------------------------------------------------------- files

const folder = async () => (await navigator.storage.getDirectory()).getDirectoryHandle(NAME, { create: true });
export const fileOf = async (id: string, kind: 'pdf' | 'stacks') => (await (await folder()).getFileHandle(`${id}.${kind}`)).getFile();

/** Copies a file, a part at a time. The one that was there stays until the new one is whole. */
export async function keepFile(id: string, kind: 'pdf' | 'stacks', file: File, progress: (part: number) => void) {
  const to = await (await (await folder()).getFileHandle(`${id}.${kind}`, { create: true })).createWritable();
  try {
    for (let at = 0; at < file.size; at += 1 << 23) {
      progress(at / file.size);
      await to.write(await file.slice(at, at + (1 << 23)).arrayBuffer());
    }
    await to.close();
  } catch (e) {
    await to.abort().catch(() => {});
    throw e;
  }
}

/** The book leaves; what was highlighted in it stays, and is there if it comes back. */
export async function removeBook(id: string) {
  await write('books', (s) => s.delete(id));
  const files = await folder();
  for (const kind of ['pdf', 'stacks']) await files.removeEntry(`${id}.${kind}`).catch(() => {});
}

/** The same PDF gives the same id: its size, and what is in its beginning and its end, where every change to a PDF shows. */
export async function idOf(pdf: File): Promise<string> {
  const part = 1 << 20;
  const said = new Blob([`${pdf.size}:`, pdf.slice(0, part), pdf.slice(Math.max(part, pdf.size - part))]);
  const hash = await crypto.subtle.digest('SHA-256', await said.arrayBuffer());
  return [...new Uint8Array(hash).slice(0, 12)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// --------------------------------------------------------------------------- safety copy

interface Copy { program: typeof NAME; format: 1; at: string; books: Pick<Shelved, 'id' | 'title' | 'authors' | 'year' | 'pdfSize'>[]; changes: Change[] }

export async function safetyCopy(): Promise<File> {
  const at = new Date().toISOString();
  const books = (await allBooks()).map(({ id, title, authors, year, pdfSize }) => ({ id, title, authors, year, pdfSize }));
  const copy: Copy = { program: NAME, format: 1, at, books, changes: await allChanges() };
  return new File([JSON.stringify(copy)], `destaques do leitor ${at.slice(0, 16).replace('T', ' ').replace(':', 'h')}.json`, { type: 'application/json' });
}

/** Puts back what a copy has. What is here is kept, unless the copy has something newer. */
export async function restore(file: File): Promise<number> {
  let copy: Copy;
  try { copy = JSON.parse(await file.text()); } catch { throw new Error(`“${file.name}” não é uma cópia dos destaques.`); }
  if (copy?.program !== NAME || !Array.isArray(copy.changes)) throw new Error(`“${file.name}” não é uma cópia dos destaques.`);
  if (copy.format !== 1) throw new Error('Esta cópia é de uma versão mais nova do leitor. Atualize-o primeiro.');
  const here = new Map((await allChanges()).map((c) => [`${c.book}/${c.key}`, c.at]));
  const newer = copy.changes.filter((c) => (here.get(`${c.book}/${c.key}`) ?? '') < c.at);
  await write('changes', (s) => newer.forEach((c) => s.put(c)));
  return newer.length;
}
