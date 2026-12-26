// A highlight as it is on one side or the other, and three versions of it made one: the rules are those of `highlights.py` of Cotejo.
import type { Mark } from './book';
import { tr } from './lang';

type Boxes = { page: number; boxes: [number, number, number, number][] }[];
/**
 * How a highlight is. Its place is the one of Zotero (`position`, `sort` and `label`), as Zotero writes it. `places`, in points of the page
 * as it is seen, is only for the packages of `FORMAT` 1, which do not tell how one becomes the other.
 */
export interface Saved extends Pick<Mark, 'kind' | 'color' | 'comment' | 'text' | 'tags' | 'label' | 'sort' | 'position'> { places?: Boxes }

/**
 * What was done to a highlight here and Zotero does not have yet: how it was there, or null if it was not, and how it is now, or null if
 * it was deleted.
 */
export interface Change {
  book: string; key: string; was: Saved | null; now: Saved | null; at: string;
  /** How it is in Zotero, or null if it was deleted there, when both sides changed the same thing. It waits for the user to choose. */
  theirs?: Saved | null;
  /** Why Zotero refused it. */
  problem?: string;
  /** What was last sent: if this is what Zotero has, the answer was lost on the way, and nobody else changed it. */
  tried?: Saved;
  /** It is in the trash of Zotero, and the user wants it out of there. */
  revived?: boolean;
}

/** A highlight in Zotero, when it was last asked. */
export interface There { book: string; key: string; state: Saved; tags: { tag: string; type?: number }[]; version: number; trashed: boolean }

type Unit = 'passage' | 'kind' | 'color' | 'comment';
export const UNITS: Record<Unit, string> = { passage: tr`o trecho`, kind: tr`o tipo`, color: tr`a cor`, comment: tr`o comentário` };

/** The same thing written in two ways, as JSON may be, is equal. */
const plain = (value: unknown): string => JSON.stringify(value, (_, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));
const position = (s: Saved) => { try { return plain(JSON.parse(s.position || '{}')); } catch { return s.position; } };

export function equalIn(unit: Unit, a: Saved, b: Saved): boolean {
  if (unit !== 'passage') return a[unit] === b[unit];
  if (a.text !== b.text) return false;
  return a.position || b.position ? position(a) === position(b) && a.label === b.label && a.sort === b.sort : plain(a.places) === plain(b.places);
}
const sameTags = (a: Saved, b: Saved) => plain([...new Set(a.tags)].sort()) === plain([...new Set(b.tags)].sort());
export const same = (a: Saved | null, b: Saved | null) => (a && b ? (Object.keys(UNITS) as Unit[]).every((u) => equalIn(u, a, b)) && sameTags(a, b) : a === b);

const passage = ({ text, label, sort, position, places }: Saved) => ({ text, label, sort, position, places });

/** What a highlight becomes, and what both sides changed in different ways, where the preferred one was taken. The tags of both stay. */
export function merge(base: Saved, mine: Saved, theirs: Saved, prefer: 'mine' | 'theirs' = 'mine'): [Saved, Unit[]] {
  const clashes: Unit[] = [];
  const from = (unit: Unit) => {
    if (equalIn(unit, mine, base)) return theirs;
    if (equalIn(unit, theirs, base) || equalIn(unit, mine, theirs)) return mine;
    clashes.push(unit);
    return prefer === 'mine' ? mine : theirs;
  };
  const tags = [...theirs.tags.filter((t) => mine.tags.includes(t) || !base.tags.includes(t)), ...mine.tags.filter((t) => !base.tags.includes(t))];
  const merged = { ...passage(from('passage')), kind: from('kind').kind, color: from('color').color, comment: from('comment').comment, tags: [...new Set(tags)].sort() };
  return [merged, clashes];
}

/** Leaves a highlight as the user wants it. `was` is how it is in Zotero, or in the package. Undefined is that there is nothing to send. */
export function nextChange(old: Change | undefined, about: { book: string; key: string; was: Saved | null; trashed: boolean }, now: Saved | null): Change | undefined {
  const { book, key } = about;
  const was = old ? old.was : about.was;
  if (same(was, now) && old?.theirs === undefined) return undefined;
  return { book, key, was, now, at: new Date().toISOString(), tried: old?.tried, theirs: old?.theirs, ...(old?.revived || (!old && about.trashed) ? { revived: true } : {}) };
}

export type Plan =
  | { what: 'done' }
  | { what: 'clash'; theirs: Saved | null }
  /** `now` is how it will be in Zotero; `was`, how it is there. */
  | { what: 'send'; was: Saved | null; now: Saved | null };

/** What to do with a change, over what Zotero has. Nothing that somebody changed there is replaced without the user choosing it. */
export function plan(c: Change, over: There | undefined): Plan {
  const theirs = over && !over.trashed ? over.state : null;
  const was = theirs && c.tried && same(c.tried, theirs) ? theirs : c.was;
  if (!c.now) return !theirs ? { what: 'done' } : was && !same(was, theirs) ? { what: 'clash', theirs } : { what: 'send', was: theirs, now: null };
  if (!theirs) return was || (over && !c.revived) ? { what: 'clash', theirs: null } : { what: 'send', was: null, now: c.now };
  if (!was) return same(c.now, theirs) ? { what: 'done' } : { what: 'clash', theirs };
  const [now, clashes] = merge(was, c.now, theirs);
  return clashes.length ? { what: 'clash', theirs } : same(now, theirs) ? { what: 'done' } : { what: 'send', was: theirs, now };
}

/** The user chose a side. The tags of both stay, whichever it is. Undefined is that Zotero already has what was chosen. */
export function chosen(c: Change, side: 'mine' | 'theirs', over: There | undefined, newKey: () => string): Change | undefined {
  const theirs = c.theirs ?? null;
  const own = side === 'mine' ? c.now : theirs;
  const now = !c.now || !theirs ? own : c.was ? merge(c.was, c.now, theirs, side)[0] : { ...own!, tags: [...new Set([...c.now.tags, ...theirs.tags])].sort() };
  if (same(now, theirs)) return undefined;
  // What was erased there, and is not even in the trash, comes back with another key: Zotero remembers those it erased.
  return { book: c.book, key: theirs || over ? c.key : newKey(), was: theirs, now, at: new Date().toISOString(), ...(!theirs && over ? { revived: true } : {}) };
}

/** Zotero has what was sent. What the user did meanwhile is still to be sent, over it. */
export function settled(latest: Change, sent: Saved | null, there: There): Change | undefined {
  const now = there.trashed ? null : there.state;
  if (same(latest.now, sent)) return undefined;
  const mine = latest.now && sent && now ? merge(sent, latest.now, now)[0] : latest.now;
  return same(mine, now) ? undefined : { book: latest.book, key: latest.key, was: now, now: mine, at: latest.at, ...(there.trashed ? { revived: true } : {}) };
}

// --------------------------------------------------------------------------- as Zotero writes it

/** An annotation as api.zotero.org gives it, in `data`. */
export interface Annotation {
  key: string; version: number; itemType: string; parentItem?: string; deleted?: boolean | number;
  annotationType: string; annotationText?: string; annotationComment?: string; annotationColor?: string; annotationPageLabel?: string; annotationSortIndex?: string; annotationPosition?: string;
  tags?: { tag: string; type?: number }[];
}
const FIELDS = { kind: 'annotationType', text: 'annotationText', comment: 'annotationComment', color: 'annotationColor', label: 'annotationPageLabel', sort: 'annotationSortIndex', position: 'annotationPosition' } as const;

export const thereOf = (book: string, d: Annotation): There => ({
  book, key: d.key, version: d.version, trashed: !!d.deleted, tags: d.tags ?? [],
  state: {
    kind: d.annotationType, text: d.annotationText ?? '', comment: d.annotationComment ?? '', color: d.annotationColor ?? '', label: d.annotationPageLabel ?? '', sort: d.annotationSortIndex ?? '',
    position: d.annotationPosition ?? '', tags: (d.tags ?? []).map((t) => t.tag).sort(),
  },
});

/** What to send for a highlight to become this: only what differs from what is there. */
export function bodyOf(key: string, attachment: string, now: Saved | null, over: There | undefined): Record<string, unknown> {
  if (!now) return { key, version: over!.version, deleted: 1 }; // to the trash of Zotero, from where it can come back
  const body: Record<string, unknown> = over ? { key, version: over.version } : { key, version: 0, itemType: 'annotation', parentItem: attachment };
  for (const [name, field] of Object.entries(FIELDS) as [keyof typeof FIELDS, string][]) {
    if (name === 'text' && now.kind !== 'highlight' && now.kind !== 'underline') continue;
    if (!over || (name === 'position' ? position(now) !== position(over.state) : now[name] !== over.state[name])) body[field] = now[name];
  }
  // The list goes whole, and each tag that was there keeps the type it had.
  if (!over || !sameTags(now, over.state)) body.tags = now.tags.map((tag) => over?.tags.find((t) => t.tag === tag) ?? { tag });
  if (over?.trashed) body.deleted = 0;
  return body;
}
