// The names of the codes, and reading the note with the codebook: what is done to it is in `edits.ts`. The rules are those of `codebook.py` of
// Cotejo and of `qda-codes.js`, of the plugin: a code is a tag, `cod: theme/subtheme`, and its colour and memo are in the note. No page, database or network.

export const PREFIX = 'cod:';
export const NOTE_TAG = '_qda-codes-codebook';
const MAX_TAG = 255; // characters: Zotero refuses a highlight with a longer one
export const tooLong = (tag: string) => [...tag].length > MAX_TAG;

// --------------------------------------------------------------------------- names

export const isCode = (tag: string) => tag.length > PREFIX.length && tag.toLowerCase().startsWith(PREFIX);

/** `cod: theme/sub` is `theme/sub`. */
export function pathOf(tag: string): string {
  const label = tag.slice(PREFIX.length).trim();
  const parts = label.split('/').map((p) => p.trim());
  return parts.every(Boolean) ? parts.join('/') : label;
}
/** Two tags are one code when this is equal, whatever the capitals and the spaces. */
export const keyOf = (tag: string) => pathOf(tag).toLowerCase();

/** The path in what the user wrote. */
export function clean(name: string): string {
  const said = name.normalize().trim();
  return (said.toLowerCase().startsWith(PREFIX) ? said.slice(PREFIX.length) : said).split('/').map((p) => p.trim().replace(/\s+/g, ' ')).filter(Boolean).join('/');
}

/** The codes this one is under, from the top: `a/b/c` is under `a` and `a/b`. */
export function above(path: string): string[] {
  const parts = path.split('/');
  return parts.every(Boolean) ? parts.slice(1).map((_, i) => parts.slice(0, i + 1).join('/')) : [];
}
export const nameOf = (path: string) => { const up = above(path).at(-1); return up === undefined ? path : path.slice(up.length + 1); };

/** Whether this library writes `cod: theme` or `cod:theme`. */
export function headOf(tags: string[]): string {
  const spaced = tags.filter((t) => t[PREFIX.length] === ' ').length;
  return PREFIX + (!tags.length || spaced > tags.length / 2 ? ' ' : '');
}

const collator = new Intl.Collator('pt', { sensitivity: 'base', numeric: true });
/** As people sort, each code right before those under it. */
function compare(a: string, b: string): number {
  const [x, y] = [a.split('/'), b.split('/')];
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    if (x[i] !== y[i]) return collator.compare(x[i], y[i]) || (x[i] < y[i] ? -1 : 1);
  }
  return x.length - y.length;
}

/** Every code, each once, with those that exist only as the parent of another: `cod: a` when there is only `cod: a/b`. */
export function allCodes(tags: Iterable<string>): string[] {
  const found = new Map<string, string>();
  for (const tag of [...new Set(tags)].sort()) if (!found.has(keyOf(tag))) found.set(keyOf(tag), tag);
  const own = [...found.values()];
  for (const tag of own) for (const path of above(pathOf(tag))) if (!found.has(path.toLowerCase())) found.set(path.toLowerCase(), headOf(own) + path);
  return [...found].sort(([a], [b]) => compare(a, b)).map(([, tag]) => tag);
}

/**
 * The tag of a code by its name: the one there is or, if it is new, one written as the others, also in what it has of them (`TEMA/novo` is
 * `Tema/novo`). `known` comes from `allCodes`. Empty when it cannot be a name.
 */
export function tagFor(name: string, known: string[]): string {
  const path = clean(name);
  if (!path) return '';
  const names = new Map(known.map((t) => [keyOf(t), t]));
  const there = names.get(path.toLowerCase());
  if (there) return there;
  const start = above(path).reverse().find((up) => names.has(up.toLowerCase()));
  const tag = headOf(known) + (start === undefined ? path : pathOf(names.get(start.toLowerCase())!) + path.slice(start.length));
  return tooLong(tag) ? '' : tag;
}

/** The tags of a highlight with a code, or as they are if it has it, however it is written. */
export const withCode = (tags: string[], tag: string) => (tags.some((t) => isCode(t) && keyOf(t) === keyOf(tag)) ? tags : [...tags, tag].sort());
export const withoutCode = (tags: string[], key: string) => tags.filter((t) => !isCode(t) || keyOf(t) !== key);

// --------------------------------------------------------------------------- the note

export interface Meta { color: string; memo: string; updatedAt: number; removed: boolean }

/** The codes of a library when it was last asked: those on something, and what the note says, by key. */
export interface Codebook {
  library: string; version: number; at: string;
  used: string[]; codes: string[]; meta: Map<string, Meta>;
  /** There may be a note, but the key of the user does not read notes. */
  hidden: boolean;
  /** Codes that had been deleted and came back here, with what the plugin may erase: see `revivals`. */
  revived?: Record<string, { color: string; memo: string; at: number }>;
}

const NAMED: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'", nbsp: '\u00a0' };
const plainText = (html: string) => html.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '').replace(/&(?:#x([0-9a-f]+)|#([0-9]+)|([a-z]+));/gi, (all, hex, number, name) => {
  if (name) return NAMED[name.toLowerCase()] ?? all;
  const code = hex ? parseInt(hex, 16) : Number(number);
  return code <= 0x10ffff ? String.fromCodePoint(code) : all;
});

/** What a note says, by prefix; empty when it says nothing. The editor of notes may take the mark off the <pre>. */
export function prefixesOf(note: string): Record<string, any> {
  for (const kind of [/<pre\b[^>]*data-qdacodes-store[^>]*>([\s\S]*?)<\/pre>/gi, /<pre\b[^>]*>([\s\S]*?)<\/pre>/gi]) for (const [, block] of note.matchAll(kind)) {
    try {
      const data = JSON.parse(plainText(block).trim());
      if (data?.qdaCodesCodebook) return data.prefixes && typeof data.prefixes === 'object' ? data.prefixes : {};
    } catch { /* it is something else */ }
  }
  return {};
}
export const sectionOf = (note: string): { codes?: unknown; meta?: unknown } => prefixesOf(note)[PREFIX] ?? {};

export function metaOf(value: any): Meta | null {
  if (!value || typeof value !== 'object') return null;
  const removed = !!value.removed;
  return {
    color: !removed && typeof value.color === 'string' && /^#[0-9a-f]{6}$/i.test(value.color) ? value.color.toLowerCase() : '',
    memo: !removed && typeof value.memo === 'string' ? value.memo : '', updatedAt: Number(value.updatedAt) || 0, removed,
  };
}

/** What the notes say, from the oldest: normally there is one. Codes are added up, and of each colour and memo the latest counts. */
export function readNotes(notes: string[], used: string[]): Pick<Codebook, 'codes' | 'meta'> {
  const codes = new Set<string>();
  const meta = new Map<string, Meta>();
  for (const { codes: listed, meta: said } of notes.map(sectionOf)) {
    for (const [key, value] of Object.entries(said ?? {})) {
      const [theirs, ours] = [metaOf(value), meta.get(key)];
      if (key && theirs && (!ours || theirs.updatedAt > ours.updatedAt)) meta.set(key, theirs);
    }
    if (Array.isArray(listed)) for (const t of listed) if (typeof t === 'string' && isCode(t)) codes.add(t);
  }
  // One that was deleted stays while something has it.
  return { codes: [...codes].filter((t) => !meta.get(keyOf(t))?.removed || used.includes(t)), meta };
}

// --------------------------------------------------------------------------- to choose from

export interface Code { key: string; tag: string; path: string; color: string; memo: string }

/** The codes there are to choose: those of the library, and those only the tablet has yet. */
export const codesOf = (book: Codebook | undefined, here: Iterable<string>): Code[] =>
  allCodes([...(book?.codes ?? []), ...(book?.used ?? []), ...[...here].filter(isCode)]).map((tag) => {
    const { color = '', memo = '' } = book?.meta.get(keyOf(tag)) ?? {};
    return { key: keyOf(tag), tag, path: pathOf(tag), color, memo };
  });

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** The codes that have all the words, first the one with that very name, and then those where a word begins with each. */
export function search(codes: Code[], said: string): Code[] {
  const name = clean(said);
  const words = fold(name).split(/[\s/]+/).filter(Boolean);
  const rank = (c: Code) => (c.key === name.toLowerCase() ? -1
    : 2 * words.filter((w) => !fold(c.path).split(/[^\p{L}\p{N}]+/u).some((p) => p.startsWith(w))).length + (fold(nameOf(c.path)).startsWith(words.at(-1)!) ? 0 : 1));
  return codes.filter((c) => words.every((w) => fold(c.path).includes(w))).map((c) => ({ c, r: rank(c) })).sort((a, b) => a.r - b.r).map(({ c }) => c);
}
