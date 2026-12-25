// What the user says of a citation here is a request, which Cotejo carries out (`services/tablet_requests.py` there, which reads these shapes).
// This has no page, database or network. A citation has at most two requests that count: one about the work it is of, or whether it is a citation,
// and one about its passage. Neither depends on the other. One that was made here has a single request, which says all there is of it.
import type { Range } from './text';
import type { Citation, Note, Origin, Place } from './types';

/** Which work is cited. `key` is the one of Zotero, and `work` the number in Cotejo: either may be missing. */
export interface Cited { author: string; title: string; year: number; kind: string; key: string; work: number | null }
/** A citation as the package had it, as its id changes when Cotejo reads the work again. `n` tells apart those that are the same in everything. */
export interface Name { origins: Origin[]; page: number; printed: string; cited: Cited; review: string; quote: string; n: number }

/** What a citation supports now: `was` is what the package had, by which Cotejo knows whether it changed there. */
export interface Passage { start: Place; end: Place; text: string; was: string; /** The number of the page where it ends. */ printed: string }
/** What the user wants of a citation. `cited` comes only with `update`, and `passage` with `resize`; `create`, which goes through `make`, has both. */
export interface Wish { what: 'confirm' | 'reject' | 'update' | 'resize' | 'create'; cited?: Cited; passage?: Passage }
/** What there is to say of a citation that the user makes. */
export interface Making { cited: Cited; passage: Passage }
type Lane = 'work' | 'passage';
const laneOf = ({ what }: Pick<Wish, 'what'>): Lane => (what === 'resize' ? 'passage' : 'work');
export interface Request extends Wish {
  book: string; id: string; at: string;
  /** Which PDF it is, also if the book leaves the tablet. */
  about: { title: string; attachment: string; size: number };
  /** The citations it is about: many when a cited work is corrected everywhere, and none with `create`. */
  of: Name[];
  /** Only with `create`: which citation it is while no package has it. It stays the same when the citation changes, unlike the `id` of the request. */
  made?: number;
  /** It may have reached the computer, so it cannot just vanish: it is `withdrawn`, and Cotejo undoes what it did. */
  sent?: boolean;
  withdrawn?: boolean;
}

export const citedOf = (c: Citation): Cited => ({ author: c.cited_author_name, title: c.cited_title, year: c.cited_year, kind: c.cited_kind, key: c.cited_zotero_key ?? '', work: c.cited_work_id });
export const sameCited = (a: Cited, b: Cited) => a.author === b.author && a.title === b.title && a.year === b.year && a.kind === b.kind;

/** Not its review: once Cotejo has changed the passage it is reviewed, and what was said of its work still stands. */
const plain = ({ origins, cited }: Pick<Name, 'origins' | 'cited'>) => JSON.stringify([origins.map((o) => [o.page, o.note, o.raw]), cited.author, cited.title, cited.year, cited.kind]);
const keyOf = (n: Name) => `${plain(n)}${n.n}`;

/** The name of each citation of a package, by its id. Those of an old package, which does not say where they came from, have none. */
export function namesOf(citations: Citation[]): Map<number, Name> {
  const seen = new Map<string, number>();
  const names = new Map<number, Name>();
  for (const c of citations) {
    if (!c.origins?.length) continue;
    const name = { origins: c.origins, page: c.page_num, printed: c.printed_page, cited: citedOf(c), review: c.review, quote: c.quote_passage.slice(0, 300), n: 0 };
    const n = seen.get(plain(name)) ?? 0;
    seen.set(plain(name), n + 1);
    names.set(c.id, { ...name, n });
  }
  return names;
}

/** A citation with what the user said of it. One that they say is none stays, `gone`, so that they can change their mind. */
export interface Said extends Citation { request?: Request; resized?: Request; gone?: boolean; /** It was made here, and no package has it. */ made?: number }

/** The note called at the end of a passage, or inside it, which is the one of a citation made there: `create` of `corrections.py` has the same rule. */
export const noteOf = (notes: Note[], [[from, a], [to, b]]: Range): Note | null => notes
  .filter(({ marker_page: p, marker_start: at }) => p > 0 && (p > from || (p === from && at >= a)) && (p < to || (p === to && at <= b + 3)))
  .reduce<Note | null>((last, n) => (!last || n.marker_page > last.marker_page || (n.marker_page === last.marker_page && n.marker_start > last.marker_start) ? n : last), null);

/** The citations made here, as Cotejo will have them. */
const madeHere = (requests: Request[], notes: Note[]): Said[] => requests.flatMap((request) => {
  const { made, cited, passage, withdrawn } = request;
  if (request.what !== 'create' || withdrawn || !made || !cited || !passage) return [];
  const { start, end, text, printed } = passage;
  const note = noteOf(notes, [start, end]);
  return [{
    id: made, made, request, review: 'created', confidence: 'high', explanation: '', resolved: 1, stance: 'cites', engagement_depth: 'undetermined', section_name: '', document_id: null,
    cited_author_name: cited.author, cited_title: cited.title, cited_year: cited.year, cited_kind: cited.kind, cited_zotero_key: cited.key, cited_work_id: cited.work, cited_thinker_id: null,
    start_page: start[0], start_pos: start[1], end_page: end[0], end_pos: end[1], page_num: end[0], printed_page: printed, quote_passage: text,
    note_id: note?.id ?? null, note_text: note ? `[${note.number}] ${note.text}` : '',
  }];
});

/** The citations with the requests over them and those made here, and how many of the requests are about none of these. */
export function withRequests(citations: Citation[], names: Map<number, Name>, requests: Request[], notes: Note[] = []): { citations: Said[]; lost: number } {
  const made = madeHere(requests, notes);
  const wanted = new Map(requests.filter((r) => !r.withdrawn).flatMap((r) => r.of.map((n) => [laneOf(r) + keyOf(n), r] as const)));
  if (!wanted.size) return { citations: made.length ? [...citations, ...made] : citations, lost: 0 };
  const found = new Set<Request>();
  const said = citations.map((as): Said => {
    const name = names.get(as.id);
    const [request, resized] = name ? (['work', 'passage'] as const).map((lane) => wanted.get(lane + keyOf(name))) : [];
    let c: Said = as;
    if (resized?.passage) {
      found.add(resized);
      const { start, end, text, printed } = resized.passage;
      c = { ...c, resized, review: c.review === 'created' ? c.review : 'corrected', start_page: start[0], start_pos: start[1], end_page: end[0], end_pos: end[1], page_num: end[0], printed_page: printed, quote_passage: text };
    }
    if (!request) return c;
    found.add(request);
    if (request.what === 'reject') return { ...c, request, gone: true };
    if (request.what === 'confirm' || !request.cited) return { ...c, request, review: c.review || 'confirmed' };
    const { author, title, year, kind, key, work } = request.cited;
    return { ...c, request, review: 'corrected', cited_author_name: author, cited_title: title, cited_year: year, cited_kind: kind, cited_zotero_key: key, cited_work_id: work };
  });
  return { citations: [...said, ...made], lost: new Set(wanted.values()).size - found.size };
}

/** Who has not been looked at, also if its passage was changed meanwhile. */
export const isOpen = (c: Said) => !c.request && !c.gone && !(c.resized ? c.resized.of[0].review : c.review);

export interface Before { lane: Lane; was: [Name, Wish | null][] }
const wishOf = (r: Request | undefined): Wish | null => (r ? { what: r.what, ...(r.cited ? { cited: r.cited } : {}), ...(r.passage ? { passage: r.passage } : {}) } : null);
/** What is wanted of some citations now, to put it back when the user undoes. */
export const wishes = (requests: Request[], of: Name[], lane: Lane = 'work'): Before => ({ lane, was: of.map((n) => [n, wishOf(requests.find((r) => !r.withdrawn && laneOf(r) === lane && r.of.some((o) => keyOf(o) === keyOf(n))))]) });

type About = Pick<Request, 'book' | 'about'>;
/** The requests of a book once this is what the user wants of these citations; null is nothing, as in the package. What was said of the other thing stays. */
export function wish(requests: Request[], about: About, of: Name[], want: Wish | null, newId: () => string, lane: Lane = want ? laneOf(want) : 'work', at = new Date().toISOString()): Request[] {
  const these = new Set(of.map(keyOf));
  const next: Request[] = [];
  for (const r of requests) {
    const left = r.of.filter((n) => !these.has(keyOf(n)));
    if (r.withdrawn || laneOf(r) !== lane || left.length === r.of.length) { next.push(r); continue; }
    if (r.sent) next.push({ ...r, withdrawn: true, at });
    if (left.length) { const { sent: _, ...rest } = r; next.push({ ...rest, id: newId(), of: left }); }
  }
  if (want) next.push({ ...about, id: newId(), at, ...want, of });
  return next;
}

/** The requests of a book once this is what there is to say of a citation made here; null is that there is none. Cotejo undoes what may have reached it, and makes the citation again. */
export function make(requests: Request[], about: About, made: number, want: Making | null, newId: () => string, at = new Date().toISOString()): Request[] {
  const next = requests.flatMap((r) => (r.made !== made || r.withdrawn ? [r] : r.sent ? [{ ...r, withdrawn: true, at }] : []));
  if (want) next.push({ ...about, id: newId(), at, what: 'create', cited: want.cited, passage: want.passage, made, of: [] });
  return next;
}

/** Puts back what was wanted before, all that was the same in one request. */
export function backTo(requests: Request[], about: About, before: Before, newId: () => string): Request[] {
  const groups = new Map<string, Before['was']>();
  for (const b of before.was) groups.set(JSON.stringify(b[1]), [...(groups.get(JSON.stringify(b[1])) ?? []), b]);
  return [...groups.values()].reduce((all, g) => wish(all, about, g.map(([n]) => n), g[0][1], newId, before.lane), requests);
}

/** Who has to look at it: the rule is that of `doubtsOf` of Cotejo, without the opinions of its model. */
export const doubtful = (c: Said) => !c.review && !c.gone && c.confidence === 'low';

// --------------------------------------------------------------------------- choosing the work

/** A work of Cotejo or of Zotero, as the package has it. */
export type Listed = [key: string, author: string, title: string, year: number, work: number];
export interface Option { cited: Cited; source: 'acervo' | 'obra' | 'zotero' }

const wordsOf = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const MAX_OPTIONS = 12;

/** The works that may be the one cited, ready to be searched as `suggest_cited` of Cotejo does: the words need not all match, as they usually come from a reference that was read badly. */
export function searcher(citations: Said[], library: Listed[]) {
  const listed = library.map(([key, author, title, year, work]): Option => ({ source: work ? 'acervo' : 'zotero', cited: { author, title, year, kind: 'work', key, work: work || null } }));
  const keys = new Set(library.map(([key]) => key).filter(Boolean));
  const own = new Map<string, Option>();
  for (const c of citations) {
    const cited = citedOf(c);
    if (c.gone || cited.work || keys.has(cited.key) || doubtful(c) || !cited.author || !cited.title) continue;
    own.set(JSON.stringify(cited), { source: 'obra', cited });
  }
  const options = [...listed.filter((o) => o.source === 'acervo'), ...own.values(), ...listed.filter((o) => o.source === 'zotero')]
    .map((option) => ({ option, words: wordsOf(`${option.cited.author} ${option.cited.title} ${option.cited.year || ''}`) }));
  return (q: string): Option[] => {
    const wanted = [...new Set(wordsOf(q).filter((w) => w.length > 2))];
    if (!wanted.length) return [];
    const score = (words: string[]) => wanted.reduce((n, w) => n + (words.includes(w) ? w.length : words.some((t) => t.startsWith(w)) ? 0.7 * w.length : 0), 0) - 0.02 * words.join(' ').length;
    const ranked = options.map(({ option, words }) => ({ option, score: score(words) })).filter((o) => o.score >= 2).sort((a, b) => b.score - a.score);
    return ranked.slice(0, MAX_OPTIONS).filter((o) => o.score >= ranked[0].score * 0.4).map((o) => o.option);
  };
}
