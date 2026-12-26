// What was done to the codes themselves, and not to a highlight: new ones, their colours and memos, other names, joining two, deleting. The rules are
// those of `Book`, in `codebook.py` of Cotejo, and of `qda-codes.js`, of the plugin. No page, database or network.
import { Code, Codebook, Meta, NOTE_TAG, PREFIX, above, allCodes, clean, headOf, isCode, keyOf, nameOf, pathOf, sectionOf, prefixesOf, metaOf, tagFor, tooLong } from './codes';
import { tr } from './lang';
import type { Change, Saved } from './states';

/** The colours of the plugin, and what each is called, here and in the note. */
export const CODE_COLORS: [color: string, name: string, inNote: string][] = [
  ['#e5484d', tr`vermelho`, 'Red'], ['#f76b15', tr`laranja`, 'Orange'], ['#e8a317', tr`âmbar`, 'Amber'], ['#30a46c', tr`verde`, 'Green'], ['#12a594', tr`turquesa`, 'Teal'], ['#3b82f6', tr`azul`, 'Blue'],
  ['#6366f1', tr`índigo`, 'Indigo'], ['#a855f7', tr`roxo`, 'Purple'], ['#ec4899', tr`rosa`, 'Pink'], ['#64748b', tr`cinza`, 'Slate'], ['#9a6b4b', tr`marrom`, 'Brown'],
];
const MEMO_SEPARATOR = '\n\n---\n\n';

/** A code, with those under it, gets another name or place, or goes away (`to` is null). `from` is its key; `head` is how this library begins its tags. */
export interface Move { what: 'move'; from: string; to: string | null; head: string }
export type NewEdit =
  | { what: 'create'; tag: string }
  /** What is not said stays as it is. `below` is that it is for the codes under this one, and not for it. */
  | { what: 'describe'; tag: string; color?: string; memo?: string; below?: boolean }
  | Move;
/**
 * Something that Zotero does not have yet. They count one over the other, in order, over what the library has at that moment (`applied`), as others
 * may have changed the codes meanwhile. `library` is empty when it was not known which one it was: it is of the first there is.
 */
export type Edit = NewEdit & {
  id: string; library: string; at: number;
  /** Of a move: Zotero may already have it in some highlights, or has it in all of them and only the note is missing. */
  stage?: 'started' | 'done';
  /** Of a move: the changes to highlights that it rewrote, as they were, for undoing it. */
  before?: Change[];
};

// --------------------------------------------------------------------------- the codes of a highlight

const isUnder = (key: string, from: string) => key === from || key.startsWith(`${from}/`);

/** A tag after a move, or null if it goes. */
export function movedTag(tag: string, { from, to, head }: Move): string | null {
  if (!isCode(tag) || !isUnder(keyOf(tag), from)) return tag;
  if (to === null) return null;
  const path = pathOf(tag);
  // By its parts, as a small letter may be longer than its capital. A name with an empty part has only one.
  const rest = above(path).length ? path.split('/').slice(from.split('/').length) : [];
  return head + [to, ...rest].join('/');
}
/** The tags of a highlight after some moves, one after the other: the same list if none is about it. */
export function movedTags(tags: string[], moves: Move[]): string[] {
  let next = tags;
  for (const move of moves) if (next.some((t) => movedTag(t, move) !== t)) next = [...new Set(next.map((t) => movedTag(t, move)).filter((t) => t !== null))].sort();
  return next;
}
export function movedState<S extends Saved | null | undefined>(state: S, moves: Move[]): S {
  if (!state) return state;
  const tags = movedTags(state.tags, moves);
  return tags === state.tags ? state : { ...state, tags };
}
/** All that a change says of a highlight, after some moves. */
export const movedChange = (c: Change, moves: Move[]): Change => {
  const next = { ...c, was: movedState(c.was, moves), now: movedState(c.now, moves), ...(c.theirs !== undefined && { theirs: movedState(c.theirs, moves) }), ...(c.tried && { tried: movedState(c.tried, moves) }) };
  return next.was === c.was && next.now === c.now && next.theirs === c.theirs && next.tried === c.tried ? c : next;
};
/** The key of a code after some moves; empty if it went. */
export const movedKey = (key: string, moves: Move[]) => { const [tag] = movedTags([PREFIX + key], moves); return tag === undefined ? '' : keyOf(tag); };

/** The tags as Zotero has them, each with its type, after a move; null if it changes nothing. One put by hand wins over one put by a program. */
export function retagged(tags: { tag: string; type?: number }[], move: Move): { tag: string; type?: number }[] | null {
  if (!tags.some((t) => movedTag(t.tag, move) !== t.tag)) return null;
  const next = new Map<string, { tag: string; type?: number }>();
  for (const t of tags) {
    const tag = movedTag(t.tag, move);
    if (tag !== null && !(next.has(tag) && (next.get(tag)!.type ?? 0) <= (t.type ?? 0))) next.set(tag, { ...t, tag });
  }
  return [...next.values()];
}

/** Those that the highlights of Zotero, as they were read, do not have yet. */
export const movesOf = (edits: Edit[]): Move[] => edits.filter((e) => e.what === 'move' && e.stage !== 'done') as (Edit & Move)[];

// --------------------------------------------------------------------------- the codebook

type Known = Pick<Codebook, 'used' | 'codes' | 'meta'>;
export const NO_CODES: Known = { used: [], codes: [], meta: new Map() };

/** The codebook with what was done here over it. */
export function applied<B extends Known>(book: B, edits: Edit[]): B {
  if (!edits.length) return book;
  let used = book.used;
  let codes = new Set(book.codes);
  const meta = new Map(book.meta);
  const ours = new Set<string>();
  const all = () => allCodes([...codes, ...used]);
  const live = (key: string) => { const m = meta.get(key); return m && !m.removed ? m : null; };
  for (const e of edits) {
    const put = (key: string, color = '', memo = '', removed = false) => {
      ours.add(key);
      meta.set(key, { color, memo, removed, updatedAt: Math.max(e.at, (meta.get(key)?.updatedAt ?? 0) + 1) });
    };
    /** It is there even if nothing has it, or if it had been deleted. */
    const remember = (tag: string) => {
      const key = keyOf(tag);
      if (![...codes].some((t) => keyOf(t) === key)) codes.add(tag);
      if (meta.get(key)?.removed) put(key);
    };
    if (e.what === 'create') remember(e.tag);
    else if (e.what === 'describe') {
      const own = keyOf(e.tag);
      for (const tag of e.below ? all().filter((t) => keyOf(t) !== own && isUnder(keyOf(t), own)) : [e.tag]) {
        const key = keyOf(tag);
        if (!ours.has(key) && (meta.get(key)?.updatedAt ?? 0) > e.at) continue; // somebody wrote it later, in another program
        const was = live(key) ?? { color: '', memo: '' };
        const [color, memo] = [e.color ?? was.color, e.memo ?? was.memo];
        if (color === was.color && memo === was.memo) continue;
        put(key, color, memo);
        if (color || memo) remember(tag); // a parent that was only the beginning of other names stays when they go
      }
    } else {
      const names = new Map([...new Set([...codes, ...used, ...all()])].map((t) => [t, movedTag(t, e)]));
      const [moves, gone] = [new Map<string, string>(), new Set<string>()];
      for (const [old, now] of names) if (now === null) gone.add(keyOf(old)); else if (keyOf(old) !== keyOf(now) && !moves.has(keyOf(old))) moves.set(keyOf(old), keyOf(now));
      const results = new Map<string, { color: string; memo: string }>();
      for (const [old, now] of moves) {
        const target = results.get(now) ?? (moves.has(now) ? null : live(now));
        const source = live(old);
        results.set(now, { color: target?.color || source?.color || '', memo: [...new Set([target?.memo, source?.memo].filter(Boolean))].join(MEMO_SEPARATOR) });
      }
      const after = (tags: Iterable<string>) => [...new Set([...tags].map((t) => names.get(t)!).filter((t) => t !== null))];
      codes = new Set(after(codes));
      used = after(used);
      const left = new Set(all().map(keyOf));
      for (const old of [...moves.keys(), ...gone]) if (!results.has(old) && !left.has(old)) put(old, '', '', true);
      for (const [key, { color, memo }] of results) put(key, color, memo);
    }
  }
  return { ...book, used, codes: [...codes], meta };
}

// --------------------------------------------------------------------------- what may be done

/** What it takes for a code to have this name, with where it is; null if it has it already. An error is for the user. `joins` is that there is one with it, and the two become one. */
export function moveTo(codes: Code[], from: string, name: string): { move: Move; joins: boolean } | null {
  const path = clean(name);
  const own = codes.find((c) => c.key === from)!;
  if (!path) throw new Error(tr`Escreva o nome do código.`);
  if (path === own.path) return null;
  if (path.toLowerCase() !== from && isUnder(path.toLowerCase(), from)) throw new Error(tr`Um código não pode ficar dentro dele mesmo.`);
  const others = codes.filter((c) => !isUnder(c.key, from)).map((c) => c.tag);
  const spelled = tagFor(path, others);
  if (!spelled) throw new Error(tr`Este nome é longo demais.`);
  const move: Move = { what: 'move', from, to: pathOf(spelled), head: headOf(codes.map((c) => c.tag)) };
  for (const c of codes) {
    const now = movedTag(c.tag, move)!;
    if (now !== c.tag && tooLong(now)) throw new Error(tr`Com este nome, o de “${nameOf(c.path)}” ficaria longo demais.`);
    // Each move is done again until Zotero has all of it, so doing it twice has to be as doing it once.
    if (movedTag(now, move) !== now) throw new Error(tr`“${c.path.split('/').join(' › ')}” ficaria com o nome que este tem agora. Mude o nome dele primeiro.`);
  }
  return { move, joins: keyOf(spelled) !== from && others.some((t) => keyOf(t) === keyOf(spelled)) };
}
export const removal = (codes: Code[], from: string): Move => ({ what: 'move', from, to: null, head: headOf(codes.map((c) => c.tag)) });
/** The codes under this one. */
export const below = (codes: Code[], key: string) => codes.filter((c) => c.key !== key && isUnder(c.key, key));

/** How many highlights have each code, or one under it, by key. */
export function countCodes(marks: Iterable<{ tags: string[] }>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { tags } of marks) for (const key of new Set(tags.filter(isCode).map(keyOf).flatMap((k) => [...above(k), k]))) counts.set(key, (counts.get(key) ?? 0) + 1);
  return counts;
}
export const hasUnder = (tags: string[], key: string) => tags.some((t) => isCode(t) && isUnder(keyOf(t), key));

/** What is shown of the tree: with a search, the codes that have it and what they are under; without one, those whose parents are all open. */
export function shownCodes(codes: Code[], { found, open, counts }: { found: Code[] | null; open: Set<string>; /** Only those with something, if it is given. */ counts: Map<string, number> | null }): Code[] {
  const some = counts ? codes.filter((c) => counts.has(c.key)) : codes;
  if (!found) return some.filter((c) => above(c.key).every((up) => open.has(up)));
  const wanted = new Set(found.flatMap((c) => [c.key, ...above(c.key)]));
  return some.filter((c) => wanted.has(c.key));
}

// --------------------------------------------------------------------------- the note, written

const written = ({ color, memo, updatedAt, removed }: Meta) => ({ ...(color && { color }), ...(memo && { memo }), updatedAt, ...(removed && { removed }) });
const inOrder = (texts: Iterable<string>) => [...texts].sort();
const section = ({ codes, meta }: Known) => ({ codes: inOrder(new Set(codes)), meta: Object.fromEntries(inOrder(meta.keys()).map((k) => [k, written(meta.get(k)!)])) });
/** Whether a note already says this. */
export function saysTheSame(note: string, book: Known): boolean {
  const { codes, meta } = sectionOf(note);
  const own = new Map(Object.entries(meta ?? {}).flatMap(([k, v]) => { const m = metaOf(v); return m ? [[k, m] as const] : []; }));
  return JSON.stringify(section({ used: [], codes: Array.isArray(codes) ? codes : [], meta: own })) === JSON.stringify(section(book));
}

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** The note as the plugin writes it, to go in place of `old`. What that one has of other prefixes stays. */
export function writeNote(book: Known, old = ''): string {
  const codes = allCodes([...book.codes, ...book.used]);
  const rows = codes.map((tag) => {
    const { color = '', memo = '' } = book.meta.get(keyOf(tag)) ?? {};
    const path = pathOf(tag);
    return `<li><strong>${escape(above(path).length ? path.split('/').join(' › ') : path)}</strong>${color && ` <em>(${escape(CODE_COLORS.find(([c]) => c === color)?.[2] ?? color)})</em>`}${memo && `<br/>${escape(memo).replace(/\n/g, '<br/>')}`}</li>`;
  });
  const data = JSON.stringify({ qdaCodesCodebook: 1, prefixes: { ...prefixesOf(old), [PREFIX]: section(book) } });
  return '<h1>QDA Codes — Codebook (do not delete)</h1>\n'
    + '<p>This note is kept up to date by the QDA Codes plugin. It stores the codebook (including codes no annotation uses yet), code colors '
    + 'and code memos, so they sync to your other computers and group members. Edit codes in the Codes panel: changes made here are overwritten.</p>\n'
    + `<h2>Codes with the prefix “${PREFIX}” (${codes.length})</h2>\n${rows.length ? `<ul>\n${rows.join('\n')}\n</ul>\n` : '<p><em>No codes yet.</em></p>\n'}`
    + `<p>Data used by the plugin:</p>\n<pre data-qdacodes-store="1">${escape(data)}</pre>`;
}
export const newNote = (key: string) => ({ key, version: 0, itemType: 'note', tags: [{ tag: NOTE_TAG }] });

/**
 * The plugin, when it finds in use a code that it had as deleted, gives it an empty record with the time of that moment, before it reads the note: the
 * colour and the memo of a code that came back here (renamed, undone) would be lost to a later record that nobody wrote. So those that came back are
 * remembered, and the first empty one over them is taken as that. As `revived` of Cotejo.
 */
export function revivals(before: Map<string, Meta>, now: Map<string, Meta>): NonNullable<Codebook['revived']> {
  return Object.fromEntries([...now].filter(([key, m]) => before.get(key)?.removed && !m.removed && (m.color || m.memo)).map(([key, { color, memo, updatedAt }]) => [key, { color, memo, at: updatedAt }]));
}
/** What to write again, and what is still to be watched. */
export function revive(watched: NonNullable<Codebook['revived']>, { codes, used, meta }: Known): { again: NewEdit[]; left: NonNullable<Codebook['revived']> } {
  const again: NewEdit[] = [];
  const left: NonNullable<Codebook['revived']> = {};
  for (const [key, { color, memo, at }] of Object.entries(watched)) {
    const m = meta.get(key);
    if (!m || m.updatedAt <= at) left[key] = { color, memo, at };
    else if (!m.removed && !m.color && !m.memo) again.push({ what: 'describe', tag: [...codes, ...used].find((t) => keyOf(t) === key) ?? `${PREFIX} ${key}`, color, memo });
  }
  return { again, left };
}
