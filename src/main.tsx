import { ComponentProps, RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { LANG, LOCALE, mb, tr } from './lang';
import { pageLabel } from './types';
import { Range, beginningOf, citedKey, passageOf, wordAt } from './text';
import { Book, Mark, Page, Touched, isEpub, linkAt, openBook, touch } from './book';
import { Catalogue, CodeBox, MarkViews, OnEdit, Opened as OpenedCode, reveal } from './Catalogue';
import { codesOf, isCode, keyOf, withCode, withoutCode } from './codes';
import { Connection } from './Connection';
import { Move, NO_CODES, applied, hasUnder, movedKey, movedState, movesOf } from './edits';
import { Correct, Create } from './Correct';
import { Coding, MarkCodes, Picker } from './Picker';
import { sendSoon, startAsking } from './koofr';
import { Before, Cited as CitedWork, Making, Name, Passage, Request, Said, Wish, backTo, citedOf, doubtful, make, namesOf, noteOf, sameCited, wish, wishes, withRequests } from './requests';
import { Library, said } from './Library';
import { Cited, CitedList, Kept, MarkList, SOME, Search, nothingAsked } from './Lists';
import { COLORS, Kind, completed, findMark, lostFrom, newKey, newMark, onText, printedAt, rangeOfMark, statesOf, textOf, withChanges, withMoves, withZotero } from './marks';
import { Chapters } from './Chapters';
import { Counting, Goto } from './Goto';
import { EMPTY, Over, Pages, Target } from './Pages';
import { usePhone } from './phone';
import { Selected, Selection } from './Selection';
import { Toast } from './Toast';
import { Translation } from './Translation';
import { restHidden } from './translator';
import { LARGEST, SMALLEST, Theme, View } from './View';
import { watchVersions } from './pwa';
import { ALL_MARKS, NO_CODE, finder } from './search';
import { readUntil } from './shelf';
import { merge, nextChange } from './states';
import { nowReading, startSync, syncSoon, watch } from './sync';
import { Stuck, Zotero } from './Zotero';
import { Change, KeptCodes, Saved, Shelved, There, addEdits, allBooks, allChanges, changeRequests, complete, fileOf, forgetAnswered, isStuck, isWaiting, keepMark, kept, keptCodes, marksWith, setSetting, setting, takeBack, updateBook } from './store';
import { PDFDocumentProxy, openPdf } from './pdf';

/** `doc` is null in an EPUB, whose text comes in the package. */
interface Opened { file: File; doc: PDFDocumentProxy | null; count: number; book: Book | null; changes: Change[]; there: There[]; requests: Request[]; library: KeptCodes; shelved: Shelved; theme: Theme; hideEmpty: boolean; warning: string; bytesRead: () => number; ms: number }

/** The clipboard proper may be refused. */
async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.body.appendChild(Object.assign(document.createElement('textarea'), { value: text, className: 'fixed top-0 opacity-0' }));
    area.select();
    const done = document.execCommand('copy');
    area.remove();
    return done;
  }
}

async function openShelved(shelved: Shelved): Promise<Opened> {
  const start = performance.now();
  const [file, pack] = await Promise.all([fileOf(shelved.id, shelved.epub ? 'epub' : 'pdf'), shelved.packSize ? fileOf(shelved.id, 'stacks') : null]);
  const book = pack && await openBook(pack);
  // A safety copy may have brought back changes from before the package had what Zotero needs.
  if (book?.made) await complete(shelved.id, completed(book.contents, (await kept(shelved.id)).changes));
  // The same with requests that Cotejo had answered.
  const requests = await forgetAnswered(shelved.id, book?.answered);
  const { changes, there } = await kept(shelved.id);
  const { doc, bytesRead } = shelved.epub ? { doc: null, bytesRead: () => 0 } : await openPdf(file, (e) => alert(tr`Não consegui ler o PDF: ${said(e)}. Feche o livro e abra-o de novo.`));
  if (doc && book && book.sizes.length !== doc.numPages) {
    doc.loadingTask.destroy();
    throw new Error(tr`O pacote é de outro arquivo: tem ${book.sizes.length} páginas, e o PDF tem ${doc.numPages}.`);
  }
  const lost = book ? lostFrom(book.contents, new Map(changes.map((c) => [c.key, c]))).size : 0;
  const warning = [
    book && book.file.size !== file.size && (doc ? tr`O PDF não é igual ao que o Cotejo leu. As marcas podem estar fora do lugar.` : tr`O EPUB não é igual ao que o Cotejo leu. Os destaques podem sair do lugar no Zotero.`),
    lost > 0 && (lost === 1 ? tr`Você mudou um destaque que não está mais neste pacote. O que você fez continua guardado, mas não aparece.` : tr`Você mudou ${lost} destaques que não estão mais neste pacote. O que você fez continua guardado, mas não aparece.`),
  ].filter(Boolean).join(' ');
  return { file, doc, count: doc?.numPages ?? book!.contents.length, book, changes, there, requests, library: await keptCodes(), shelved, theme: (await setting('theme')) ?? 'white', hideEmpty: !!(await setting('hideEmpty')), bytesRead, warning, ms: performance.now() - start };
}

function App() {
  const [opened, setOpened] = useState<Opened | null>(null);
  const [wait, setWait] = useState(true);
  const [problem, setProblem] = useState('');
  const [update, setUpdate] = useState<(() => void) | null>(null);
  const open = async (book: Shelved) => {
    setWait(true);
    setProblem('');
    try {
      const o = await openShelved(book);
      setOpened(o);
      // Only a book that did open is opened again by itself, or a broken one would close the way to the others.
      await updateBook(book.id, { opened: new Date().toISOString(), pages: o.count });
      await setSetting('reading', book.id);
    } catch (e) {
      setProblem(tr`Não consegui abrir “${book.title}”: ${said(e)}`);
    }
    setWait(false);
  };
  useEffect(() => {
    watchVersions((apply) => setUpdate(() => apply));
    startSync();
    startAsking();
    (async () => {
      const id = await setting('reading');
      const book = id && (await allBooks()).find((b) => b.id === id);
      if (!book) return setWait(false);
      await setSetting('reading', '');
      await open(book);
    })().catch(() => setWait(false)); // the library says what is wrong
  }, []);
  if (opened) return <Reader opened={opened} onClose={() => { setOpened(null); setSetting('reading', '').catch(() => {}); opened.doc?.loadingTask.destroy(); }} />;
  return wait ? <p className="min-h-dvh flex items-center justify-center text-muted text-base">{tr`Abrindo…`}</p> : <Library problem={problem} update={update} onOpen={open} />;
}

const NO_PLACE = tr`Não dá para destacar neste capítulo`;
const MAX_RECENT = 8;
const MAX_PASSAGE = 6000; // characters: that of a citation in Cotejo
/**
 * What was done, to be undone: to a highlight, to what was wanted of some citations, to one that was made here (`was` is how it was, or null if it
 * was not there), or to the codes themselves. Of this last, `back` is what does
 * the contrary when Zotero already has it, and `past` the steps before it, with the codes as they were called then.
 */
type Step = { key: string; before: Saved | null; after: Saved | null; what: string } | { of: Before } | { made: number; was: Making | null } | { edits: string[]; back: Parameters<OnEdit>[2]; past: Step[] };
/** What the panel shows: the lists of the book, each in its tab, or something else that a button of the bar opens. What is touched goes over any of them. */
type Side = 'lists' | 'search' | 'zotero' | 'measures' | null;
type Tab = 'cited' | 'marks' | /** Those same highlights, by their codes: it has no tab of its own. */ 'codes' | 'outline';
const TABS: [Tab, string][] = [['cited', tr`Citações`], ['marks', tr`Destaques`], ['outline', tr`Sumário`]];
const reason = said; // where the name is taken by what a step says
const LONGER = 8000; // ms before the new name of a code goes to all that Zotero has: enough to undo it
const NEAR = 1500; // characters: about a screen of an EPUB

function Reader({ opened, onClose }: { opened: Opened; onClose: () => void }) {
  const { doc, count, shelved } = opened;
  const epub = isEpub(opened.book);
  /** The codes of the library as Zotero had them, what was done to them here, the last ones used, and those that wait to be sent, in any book. */
  const [library, setLibrary] = useState<KeptCodes & { recent: string[]; waiting: string[] }>({ ...opened.library, recent: [], waiting: [] });
  const [changes, setChanges] = useState(() => new Map(opened.changes.map((c) => [c.key, c])));
  /** What Zotero had when it was last asked, or null if it never was: then the highlights are those of the package. */
  const [there, setThere] = useState(() => (shelved.zotero?.at ? { marks: opened.there, at: shelved.zotero.at } : null));
  const base = useMemo(() => {
    const contents = opened.book?.contents ?? [];
    // Until Zotero has the new names of the codes, what comes from it has the old ones.
    return withMoves(there ? withZotero(contents, there.marks, (opened.book?.made ?? '') > there.at) : contents, movesOf(library.edits));
  }, [opened, there, library.edits]);
  const pages = useMemo(() => withChanges(base, changes), [base, changes]);
  const states = useMemo(() => statesOf(pages), [pages]);
  const [requests, setRequests] = useState(opened.requests);
  const names = useMemo(() => namesOf(opened.book?.citations ?? []), [opened]);
  const { citations, lost } = useMemo(() => withRequests(opened.book?.citations ?? [], names, requests, opened.book?.notes), [opened, names, requests]);
  const book = useMemo(() => opened.book && { ...opened.book, contents: pages, citations }, [opened, pages, citations]);
  const tags = useMemo(() => [...new Set([...states.values()].flatMap((s) => s.tags))].filter(isCode).sort().join('\n'), [states]);
  const codes = useMemo(() => codesOf({ library: '', version: 0, at: '', hidden: false, ...applied(library.book ?? NO_CODES, library.edits) }, [...library.waiting, ...tags.split('\n')]), [library, tags]);
  /** The box of a code, or of a new one. */
  const [coded, setCoded] = useState<OpenedCode | null>(null);
  const [hideEmpty, setHideEmpty] = useState(opened.hideEmpty);
  /** How each highlight was before and after it was changed, since the book was opened. */
  const [past, setPast] = useState<Step[]>([]);
  /** What the foot of the pages says of a step, and the highlight that was made in it. Only while it is the last one, or its *Desfazer* would undo something else. */
  const [told, setTold] = useState<{ step: Step; said: string; made?: string } | null>(null);
  const toast = told && past.at(-1) === told.step ? told : null;
  /** The highlight whose codes are chosen straight from there. */
  const [picking, setPicking] = useState('');
  /** The one whose comment takes the focus when it is shown. */
  const writing = useRef('');
  const [trouble, setTrouble] = useState('');
  const [color, setColor] = useState(COLORS[0][0]);
  const [notice, setNotice] = useState('');
  const [sizes, setSizes] = useState(() => book?.sizes ?? Array.from({ length: count }, () => ({ width: 595, height: 842, label: '' })));
  const [zoom, setZoom] = useState(shelved.zoom);
  const [page, setPage] = useState((shelved.place?.page ?? 0) + 1);
  /** In an EPUB, what is being read of the page, which is a whole chapter. */
  const [stretch, setStretch] = useState<[number, number] | null>(null);
  const [printed, setPrinted] = useState('');
  const [target, setTarget] = useState<Target | null>(null);
  const [back, setBack] = useState<Target[]>([]);
  const [theme, setTheme] = useState(opened.theme);
  const [box, setBox] = useState<'view' | 'goto' | null>(null);
  const [counting, setCounting] = useState<Counting>('printed');
  /** Only the pages, without the bar or the panel, except for what is touched. */
  const [alone, setAlone] = useState(false);
  /** On a small screen the pages have all of it until something is asked for. */
  const phone = usePhone();
  const [side, setSide] = useState<Side>(book && !phone ? 'lists' : null);
  const [tab, setTab] = useState<Tab>('cited');
  /** What each list was asked and how far it was scrolled, for when it comes back. The lists change it by themselves, so that writing in one does not render the pages. */
  const lists = useRef<Kept>(null as never);
  lists.current ??= nothingAsked();
  const search = useMemo(() => finder(opened.book?.contents ?? []), [opened]);
  /** What the search found and was gone to: it is marked on the page while the search is open. */
  const [found, setFound] = useState<Range | null>(null);
  const [touchedThen, setTouched] = useState<Touched | null>(null);
  /** The citations are as they are now, and not as they were when they were touched. One made here may be gone. */
  const touched = useMemo(() => {
    if (!touchedThen) return null;
    const now = touchedThen.citations.flatMap((c) => citations.find((o) => o.id === c.id) ?? (c.made ? [] : [c]));
    return touchedThen.citations.length && !now.length && touchedThen.mark === null ? null : { ...touchedThen, citations: now };
  }, [touchedThen, citations]);
  /** The doubtful citations being checked, one after the other, and which one it is. */
  const [queue, setQueue] = useState<{ ids: number[]; at: number } | null>(null);
  const drawn = useRef<{ page: number; ms: number }[]>([]);
  /** Remembers where the reading is, to come back. */
  const spot = (): { page: number; offset: number | null } => {
    const { place } = reading.current;
    return epub && place ? { page: place.page + 1, offset: Math.round(place.part * pages[place.page].text.length) } : { page, offset: null };
  };
  /** Where the last thing gone to from a list is. */
  const landed = useRef<{ page: number; offset: number | null } | null>(null);
  const leave = () => { const from = spot(); landed.current = null; setBack((b) => [...b.slice(-19), from]); };
  const go = (to: number, offset: number | null = null, top = false) => {
    if (!(to >= 1 && to <= count)) return;
    leave();
    setTarget({ page: to, offset, top });
  };
  /** To something of a list. Going from one to the next is leaving only once, unless one reads on from there: then one comes back also to that. */
  const visit = (to: number, offset: number | null) => {
    const [from, last] = [spot(), landed.current];
    if (!last || from.page !== last.page || Math.abs((from.offset ?? 0) - (epub ? last.offset ?? 0 : 0)) > NEAR) leave();
    landed.current = { page: to, offset };
    setTarget({ page: to, offset });
  };
  const comeBack = () => { landed.current = null; setTarget({ ...back[back.length - 1] }); setBack(back.slice(0, -1)); };
  /** However many places are looked at with `Goto` open, one comes back from it to where one was. */
  const left = useRef(false);
  const look = (to: number, offset: number | null) => {
    if (!left.current) leave();
    left.current = true;
    setTarget({ page: to, offset });
  };
  const panel = touched ? 'detail' : alone ? null : side;
  const show = (which: Side) => { setSide(side === which ? null : which); setTouched(null); setQueue(null); };
  const showSearch = () => { lists.current.fresh = true; show('search'); };
  // What is read stays where it is on the glass when what is over it comes or goes: the bar or, on a screen that stands, the search.
  const body = useRef<HTMLDivElement>(null);
  const pagesTop = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (pagesTop.current === null) return; // it has just opened
    const pages = body.current!.querySelector('[data-scroll]')!;
    pages.scrollTop += Math.min(pages.getBoundingClientRect().top - pagesTop.current, pages.scrollTop); // the beginning of the book stays at the top
  }, [alone, panel === 'search']);
  useLayoutEffect(() => { pagesTop.current = body.current!.querySelector('[data-scroll]')!.getBoundingClientRect().top; });
  // On a small screen the panel leaves little of the pages, which keep their size: what was touched is brought to what is seen of them, and goes back when the panel does.
  const tapped = useRef<{ x: number; y: number } | null>(null);
  const moved = useRef<{ from: [number, number]; to: [number, number] } | null>(null);
  useLayoutEffect(() => {
    const el = body.current!.querySelector('[data-scroll]')!;
    if (panel === 'detail' && phone) {
      const at = tapped.current ?? el.querySelector('[data-selected]')?.getBoundingClientRect();
      const { left, top, width, height } = el.getBoundingClientRect();
      const from: [number, number] = [el.scrollLeft, el.scrollTop];
      if (at && at.x > left + width - 48) el.scrollLeft += at.x - left - width * 0.6;
      if (at && at.y > top + height - 64) el.scrollTop += at.y - top - height / 2;
      moved.current = { from, to: [el.scrollLeft, el.scrollTop] };
    } else if (!panel && moved.current) {
      const { from, to } = moved.current;
      moved.current = null;
      // With more to be seen, the browser may have moved it by itself.
      if (Math.abs(el.scrollTop - to[1]) < 2 && Math.abs(el.scrollLeft - Math.min(to[0], el.scrollWidth - el.clientWidth)) < 2) el.scrollTo(...from);
    }
  }, [!panel]);
  const turnAlone = () => setAlone(!alone);
  // Each list comes back as far down as it was.
  const list = useRef<HTMLDivElement>(null);
  const listed = panel === 'lists' ? tab : panel;
  useLayoutEffect(() => { if (list.current && listed) list.current.scrollTop = lists.current.scrolled[listed] ?? 0; }, [listed]);
  const here = useMemo(() => {
    const [from, to] = stretch ?? [0, Infinity];
    const before = ([a, x]: [number, number], [b, y]: [number, number]) => a < b || (a === b && x < y);
    return (book?.citations ?? []).filter((c) => (c.start_page ? before([c.start_page, c.start_pos], [page, to]) && before([page, from], [c.end_page, c.end_pos]) : !stretch && c.page_num === page));
  }, [book, page, stretch]);
  const label = epub ? printed : sizes[page - 1]?.label;

  /** What is seen and what is kept change together. */
  const written = useRef(0);
  const put = (key: string, now: Saved | null) => {
    const known = there?.marks.find((t) => t.key === key);
    const about = { book: shelved.id, key, was: statesOf(base).get(key) ?? null, trashed: !!known?.trashed };
    const next = new Map(changes);
    const change = nextChange(changes.get(key), about, now);
    if (change) next.set(key, change); else next.delete(key);
    setChanges(next);
    written.current++;
    keepMark(about, now).then(() => { setTrouble(''); syncSoon(); }, (e) => setTrouble(tr`Não consegui guardar o destaque: ${said(e)}. Ele vai se perder se você fechar o livro.`));
  };
  /** A highlight becomes this, or goes away. Writing a comment is one step for undoing, however many letters it has. */
  const change = (key: string, now: Saved | null, what: string) => {
    const last = past.at(-1);
    const step: Step = { key, before: states.get(key) ?? null, after: now, what };
    if (what === 'comment' && last && 'key' in last && last.what === what && last.key === key) setPast([...past.slice(0, -1), { ...last, after: now }]);
    else setPast([...past, step]);
    put(key, now);
    if (what === 'add' || !now) setTold({ step, said: now ? (now.kind === 'underline' ? tr`Sublinhado##feito` : tr`Destacado`) : tr`Destaque excluído`, made: now ? key : undefined });
  };
  const code = (key: string, tag: string, on: boolean) => {
    const now = states.get(key)!;
    change(key, { ...now, tags: on ? withCode(now.tags, tag) : withoutCode(now.tags, keyOf(tag)) }, 'code');
    if (!on) return;
    const recent = [keyOf(tag), ...library.recent.filter((k) => k !== keyOf(tag))].slice(0, MAX_RECENT);
    setLibrary({ ...library, recent });
    setSetting('recent', recent).catch(() => {}); // the codes themselves are kept with the highlight
  };
  /** Changes the codes themselves. It is of all the library: what each highlight had goes with it. */
  const editCodes: OnEdit = async (edits, said, back) => {
    const moves = edits.filter((e): e is Move => e.what === 'move');
    try {
      const made = await addEdits(edits);
      const step: Step = { edits: made.map((e) => e.id), back, past };
      setPast([...past.map((s) => ('key' in s ? { ...s, before: movedState(s.before, moves), after: movedState(s.after, moves) } : s)), step]);
      setTold({ step, said });
      await follow(moves, edits.flatMap((e) => (e.what === 'create' ? keyOf(e.tag) : e.what === 'move' && e.to !== null ? movedKey(e.from, [e]) : [])));
      return true;
    } catch (e) {
      setTrouble(tr`Não consegui guardar a mudança nos códigos: ${reason(e)}. Tente de novo.`);
      return false;
    }
  };
  /** What the lists were asked, and the last codes used, go by the new names; and what is seen comes from what was kept. */
  const follow = async (moves: Move[], seen: string[] = []) => {
    const { marks, codes } = lists.current;
    const renamed = (keys: Iterable<string>) => [...new Set([...keys].map((k) => (k === NO_CODE ? k : movedKey(k, moves))).filter(Boolean))];
    marks.codes = renamed(marks.codes);
    codes.open = new Set(renamed(codes.open));
    codes.made = renamed(codes.made);
    seen.forEach((key) => reveal(lists.current, key));
    if (moves.length) await setSetting('recent', [...new Set(library.recent.map((k) => movedKey(k, moves)).filter(Boolean))]);
    await Promise.all([reload(), loadCodes()]);
    setTrouble('');
    syncSoon(moves.length ? LONGER : undefined);
  };
  const undoCodes = async ({ edits, back, past: before }: Extract<Step, { edits: string[] }>) => {
    try {
      const moves = library.edits.filter((e) => edits.includes(e.id) && e.what === 'move') as Move[];
      if (await takeBack(edits)) setPast(before);
      else if (back) { await addEdits(back); setPast(before); } else {
        setPast((past) => past.slice(0, -1));
        setNotice(tr`Isto já foi ao Zotero, e não dá para desfazer aqui`);
        return;
      }
      // Two that became one do not come apart in what was asked: that one is asked no more.
      lists.current.marks.codes = lists.current.marks.codes.filter((code) => code === NO_CODE || !moves.some((m) => m.to === null || hasUnder([`cod:${code}`], m.to.toLowerCase())));
      await follow(back?.filter((e): e is Move => e.what === 'move') ?? []);
    } catch (e) {
      setTrouble(tr`Não consegui desfazer: ${reason(e)}. Tente de novo.`);
    }
  };
  /** Takes back what a change did, and only that: what came later from Zotero to the same highlight stays. */
  const undo = () => {
    const last = past.at(-1)!;
    setTold(null);
    if ('edits' in last) { undoCodes(last); return; }
    if ('of' in last) {
      ask((old) => backTo(old, about, last.of, newKey)).then((done) => { if (done) setPast((past) => past.filter((s) => s !== last)); });
      return;
    }
    if ('made' in last) {
      ask((old) => make(old, about, last.made, last.was, newKey)).then((done) => { if (done) setPast((past) => past.filter((s) => s !== last)); });
      return;
    }
    const { key, before, after } = last;
    const now = states.get(key);
    put(key, before && after && now ? merge(after, before, now)[0] : before);
    setPast(past.slice(0, -1));
  };
  const about = { book: shelved.id, about: { title: opened.book?.work.title ?? shelved.title, attachment: opened.book?.file.attachment ?? '', size: shelved.pdfSize } };
  /** What is seen comes from what was kept. */
  const ask = async (work: (old: Request[]) => Request[]) => {
    try {
      setRequests(await changeRequests(shelved.id, work));
      setTrouble('');
      sendSoon();
      return true;
    } catch (e) {
      setTrouble(tr`Não consegui guardar a correção: ${said(e)}. Tente de novo.`);
      return false;
    }
  };
  /** The other citations of the same work, as the program read it, of which the user has said nothing. */
  const alike = (c: Said) => { const own = names.get(c.id); return own ? citations.filter((o) => o.id !== c.id && !o.request && names.has(o.id) && sameCited(names.get(o.id)!.cited, own.cited)) : []; };
  /** What a passage says, as Cotejo takes it, or null if it cannot be that of a citation. */
  const passageAt = (range: Range, was = ''): Passage | null => {
    const text = textOf(pages, range);
    if (!text || text.length > MAX_PASSAGE) { setNotice(text ? tr`O trecho é grande demais` : tr`O trecho está vazio`); return null; }
    return { start: range[0], end: range[1], text, was, printed: printedAt(pages[range[1][0] - 1], range[1][1] - 1) };
  };
  /** Makes a citation, changes one that was made here, or takes it away. */
  const makeOne = async (made: number, want: Making | null) => {
    const old = requests.find((r) => r.made === made && !r.withdrawn);
    if (!(await ask((all) => make(all, about, made, want, newKey)))) return;
    const step: Step = { made, was: old ? { cited: old.cited!, passage: old.passage! } : null };
    setPast((past) => [...past, step]);
    if (!old || !want) { setTouched(null); setTold({ step, said: want ? tr`Citação criada` : tr`Citação excluída` }); }
  };
  /** Asks which work a passage cites. The panel stays with that until it is said or given up. */
  const cite = (range: Range) => {
    if (!passageAt(range)) return;
    setTold(null);
    tapped.current = null; // it was on the bar, and what has to be seen is the passage
    setTouched({ citations: [], note: null, mark: null, making: range });
    setQueue(null);
  };
  const say = async (c: Said, want: Wish | null, everywhere: boolean) => {
    if (c.made) { makeOne(c.made, want?.what === 'update' ? { cited: want.cited!, passage: c.request!.passage! } : null); return; }
    const these = [c, ...(everywhere ? alike(c) : [])];
    const of: Name[] = !want && c.request ? c.request.of : these.flatMap((o) => names.get(o.id) ?? []);
    const before = wishes(requests, of);
    if (!(await ask((old) => wish(old, about, of, want, newKey)))) return;
    const step: Step = { of: before };
    setPast((past) => [...past, step]);
    if (want?.what === 'reject') setTold({ step, said: tr`Não é citação` });
    if (!want || !queue) return;
    const next = queue.ids.findIndex((id, i) => i > queue.at && !these.some((o) => o.id === id) && citations.some((o) => o.id === id && doubtful(o)));
    if (next >= 0) check(queue.ids, next);
    else { setQueue(null); setTouched(null); setNotice(tr`Fim das duvidosas`); }
  };
  /** Puts the passage of a citation somewhere else; null is where it was in the package. It says nothing of the work, so the queue stays where it is. */
  const resize = async (c: Said, range: Range | null) => {
    if (c.made) {
      const passage = range && passageAt(range);
      if (passage) makeOne(c.made, { cited: citedOf(c), passage });
      return;
    }
    const own = names.get(c.id);
    const as = opened.book!.citations.find((o) => o.id === c.id)!;
    if (!own) return;
    if (range?.flat().join() === passageOf(as)?.flat().join()) range = null;
    const passage = range && passageAt(range, as.quote_passage);
    if (range && !passage) return;
    const want: Wish | null = passage && { what: 'resize', passage };
    const before = wishes(requests, [own], 'passage');
    if (await ask((old) => wish(old, about, [own], want, newKey, 'passage'))) setPast((past) => [...past, { of: before }]);
  };
  /** What has handles: the highlight that was touched or, without one, the only citation. */
  const selected = useMemo((): Selected | null => {
    if (!touched) return null;
    if (touched.making) return { mark: null, range: touched.making, making: true };
    if (touched.mark) {
      const range = findMark(pages, touched.mark)?.embedded ? null : rangeOfMark(pages, touched.mark);
      return range && { mark: touched.mark, range };
    }
    const [c, other] = touched.citations;
    const range = c && !other && !c.gone && (c.made || names.has(c.id)) ? passageOf(c) : null;
    return range && { mark: null, range };
  }, [touched, pages, names]);
  const adjust = ({ mark: key, making }: Selected, range: Range) => {
    if (making) { if (passageAt(range)) setTouched((t) => (t?.making ? { ...t, making: range } : t)); return; }
    if (!key) { resize(touched!.citations[0], range); return; }
    const made = newMark(pages, range, 'highlight', color);
    if (!made) { setNotice(NO_PLACE); return; }
    const { text, label, sort, position, places } = made;
    change(key, { ...states.get(key)!, text, label, sort, position, places }, 'adjust');
  };
  const mark = (range: Range, kind: Kind, color: string) => {
    const made = newMark(pages, range, kind, color);
    if (!made) { setNotice(NO_PLACE); return; }
    change(newKey(), made, 'add');
    setColor(color);
    setTouched((t) => (t?.mark ? null : t));
  };
  const over: Over = (box, gesture, geometry) => book && (
    <Selection box={box} gesture={gesture} geometry={geometry} color={color} selected={selected} onBegin={() => setTold(null)} onAdjust={adjust} onMark={mark} onCite={cite}
      onCopy={(range) => copy(textOf(pages, range)).then((done) => setNotice(done ? tr`Trecho copiado` : tr`Não consegui copiar o trecho`))}
      translation={(range, onClose) => <Translation key={range.flat().join()} pages={pages} range={range} epub={epub} onClose={onClose}
        onCopy={(text) => copy(text).then((done) => setNotice(done ? tr`Tradução copiada` : tr`Não consegui copiar a tradução`))} />} />
  );
  /** What the panel had before a tap, for when another one follows it at once. */
  const had = useRef({ side, tab });
  const second = useRef(null) as NonNullable<ComponentProps<typeof Pages>['second']>;
  const twice = () => {
    if (touched?.making) return true;
    setTouched(null);
    setQueue(null);
    setSide(had.current.side);
    setTab(had.current.tab);
    return !alone && !!had.current.side;
  };
  const touchedAt = (content: Page | null, x: number, y: number, scale: number) => {
    if (touched?.making) return; // a slip of the finger must not lose what was written
    had.current = { side, tab };
    const t = content && touch(book!, content, x, y, 18 / scale);
    const to = content && !t ? linkAt(content, x, y) : null;
    if (to) go(...to, true);
    // Where there is nothing at all. If something was touched before, this only lets go of it.
    else if (!t && !touched && !(content && wordAt(content, x, y, EMPTY / scale))) turnAlone();
    setTouched(t);
    setQueue(null);
    writing.current = '';
    if (!t || alone || side === 'search' || (phone && !side)) return;
    setSide('lists');
    if (tab === 'outline') setTab('cited');
  };
  /** Opens the highlight that was just made at its comment. When it is let go of, what was there before comes back, also if it was only the pages. */
  const comment = (key: string) => {
    setTold(null);
    writing.current = key;
    tapped.current = null;
    setTouched({ citations: [], note: null, mark: key });
    setQueue(null);
    if (!side || side === 'search') return;
    setSide('lists');
    if (tab === 'outline') setTab('cited');
  };
  /** Why the codes cannot be changed now. Their colours and memos have to be known, or a new name would lose them. */
  const blocked = !library.account ? '' : !library.book ? tr`Para mudar os códigos, sincronize antes uma vez com o Zotero.` : library.book.hidden ? tr`Para mudar os códigos, a sua chave precisa ler notas, onde estão as cores e os memos. Veja como resolver no painel Zotero.` : '';
  const coding: Coding = { codes, recent: library.recent, hidden: !!library.book?.hidden, onCode: code };
  const doubts = useMemo(() => citations.filter(doubtful), [citations]);
  const check = (ids: number[], at: number) => {
    const c = citations.find((o) => o.id === ids[at])!;
    if (!queue) leave();
    setQueue({ ids, at });
    setTouched(ofCitation(book!, c));
    setTarget({ page: c.start_page || c.page_num, offset: c.start_page ? c.start_pos : null });
  };
  const gone = useRef(false);
  const known = useRef<KeptCodes | null>(null);
  const asking = useRef(0);
  const reload = async () => {
    for (;;) {
      const turn = written.current;
      const [{ changes, there }, book] = [await kept(shelved.id), (await allBooks()).find((b) => b.id === shelved.id)];
      if (gone.current) return;
      if (turn !== written.current) continue; // the user did something meanwhile, which this does not have
      setChanges(new Map(changes.map((c) => [c.key, c])));
      if (book?.zotero?.at) setThere({ marks: there, at: book.zotero.at });
      return;
    }
  };
  const loadCodes = async () => {
    const turn = ++asking.current;
    const [codes, recent = [], changes] = await Promise.all([keptCodes(), setting('recent'), allChanges()]);
    const stamp = ({ library, account, book, edits }: KeptCodes) => JSON.stringify([library, !!account, book?.at, edits.map((e) => [e.id, e.what === 'move' && e.stage])]);
    if (gone.current || (known.current?.book && stamp(known.current) === stamp(codes))) return;
    // Zotero has other names of the codes, and so has what is kept of it. That comes first, or the old ones would be seen for a moment.
    if (known.current && movesOf(known.current.edits).length > movesOf(codes.edits).length) await reload();
    if (turn !== asking.current) return; // it was asked again meanwhile, and that has what is newer
    known.current = codes;
    if (!gone.current) setLibrary({ ...codes, recent, waiting: changes.flatMap((c) => c.now?.tags ?? []) });
  };
  useEffect(() => {
    gone.current = false;
    const stop = watch((id) => { if (id === shelved.id) reload().catch(() => {}); else if (!id) loadCodes().catch(() => {}); });
    loadCodes().catch(() => {});
    nowReading(shelved.id);
    return () => { gone.current = true; stop(); nowReading(''); };
  }, []);
  useEffect(restHidden, []);
  const enlarge = (to: number) => setZoom(Math.min(LARGEST, Math.max(SMALLEST, to)));
  const waiting = useMemo(() => [...changes.values()].filter(isWaiting).length + library.edits.length, [changes, library.edits]);
  const stuck = useMemo(() => [...changes.values()].filter(isStuck).length, [changes]);

  // Where the reading is, kept a little after it changes, and at once when the program leaves the screen: Android may close it there.
  const reading = useRef({ place: shelved.place, zoom: shelved.zoom, timer: 0 });
  const keepPlace = () => {
    clearTimeout(reading.current.timer);
    const { place, zoom } = reading.current;
    updateBook(shelved.id, { place, zoom, ...(epub && place && { read: readUntil(place, pages.map((p) => p.text.length)) }) }).catch(() => {});
  };
  const later = (what: Partial<Pick<Shelved, 'place' | 'zoom'>>) => {
    clearTimeout(reading.current.timer);
    Object.assign(reading.current, what, { timer: setTimeout(keepPlace, 600) });
  };
  useEffect(() => { later({ zoom }); }, [zoom]);
  useEffect(() => {
    const leave = () => { if (document.hidden) keepPlace(); };
    document.addEventListener('visibilitychange', leave);
    return () => { document.removeEventListener('visibilitychange', leave); keepPlace(); };
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => setNotice(''), 2500);
    return () => clearTimeout(timer);
  }, [notice]);

  return (
    <div className="h-dvh flex flex-col text-base" data-theme={theme}>
      {!alone && <header className="flex flex-wrap small:flex-nowrap items-center gap-2 small:gap-1 p-2 small:p-1 border-b border-line bg-card [&_[aria-pressed=true]]:!border-accent [&_.btn]:min-h-10 [&_.btn]:!py-2 [&_.btn]:!px-3 small:portrait:[&_.btn]:!px-2.5 [&_.btn]:!text-sm">
        <button className="btn" onClick={onClose}><span className="small:portrait:sr-only">{tr`Fechar`}</span><span aria-hidden className="hidden small:portrait:inline">✕</span></button>
        {back.length > 0 && <button className="btn btn-primary" onClick={comeBack}>←<span className="small:sr-only"> {tr`Voltar`}</span></button>}
        {past.length > 0 && <button className="btn" aria-label={tr`Desfazer a última mudança`} onClick={undo}>↶<span className="small:sr-only"> {tr`Desfazer`}</span></button>}
        <p className="flex-1 min-w-24 small:min-w-0 truncate text-sm text-muted" role="status">{(!phone && notice) || (book?.work.title ?? shelved.title)}</p>
        <button className="btn tabular-nums" onClick={() => { left.current = false; setBox('goto'); }}>{label ? <>{tr`p. ${label}`}<span className="small:portrait:hidden"> · {page}/{count}</span></> : <><span className="small:portrait:hidden">{epub ? tr`Parte` : 'PDF'} · </span>{page}/{count}</>}</button>
        {book && <button className="btn" aria-label={tr`Buscar no livro`} aria-pressed={side === 'search'} onClick={showSearch}><svg className="w-5 h-5" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="8.5" cy="8.5" r="5.5" /><path d="M13 13l4.5 4.5" /></svg></button>}
        {book && <button className="btn" aria-pressed={side === 'lists'} onClick={() => show('lists')}><span className="small:portrait:sr-only">{tr`Painel`}</span><span aria-hidden className="hidden small:portrait:inline">☰</span></button>}
        {book && <button className="btn relative" aria-pressed={side === 'zotero'} onClick={() => show('zotero')}><span className="small:portrait:sr-only">Zotero</span><span aria-hidden className="hidden small:portrait:inline">Z</span>{waiting > 0 && ` · ${waiting}`}{stuck > 0 && <span className="text-[#ffb4b4]"> · {stuck}<span className="small:sr-only"> {tr`para escolher`}</span></span>}<Connection small /></button>}
        <button className="btn" aria-label={tr`Aparência`} aria-haspopup="dialog" onClick={() => setBox('view')}>Aa</button>
      </header>}
      {opened.warning && <p className="error !my-0 !rounded-none">{opened.warning}</p>}
      {trouble && <p className="error !my-0 !rounded-none" role="alert">{trouble}</p>}
      <div ref={body} className="relative flex-1 min-h-0 flex landscape:flex-row portrait:flex-col">
        {/* Apart from the panel, so that what is at the foot of the pages is never over it, nor under it. */}
        <div className="relative flex-1 min-w-0 min-h-0 flex" onClickCapture={(e) => { tapped.current = { x: e.clientX, y: e.clientY }; }}>
          {!doc ? <Chapters room={phone} second={second} file={opened.file} book={book!} zoom={zoom} target={target} touched={touched} found={side === 'search' ? found : null} start={shelved.place} onPlace={(place) => later({ place })} onZoom={setZoom} onPlaceSeen={(page, from, to) => { setPage(page); setStretch([from, to]); }} onPrinted={setPrinted}
            onDrawn={(n, ms) => { drawn.current.push({ page: n, ms }); }} onTouch={touchedAt} over={over} />
          : <Pages room={phone} second={second} onTwice={twice} doc={doc} book={book} sizes={sizes} zoom={zoom} target={target} touched={touched} found={side === 'search' ? found : null} start={shelved.place} onPlace={(place) => later({ place })} onZoom={setZoom} onPage={setPage}
            onSize={(n, s) => setSizes((all) => (all[n - 1].width === s.width && all[n - 1].height === s.height ? all : all.with(n - 1, { ...s, label: '' })))}
            onDrawn={(n, ms) => { drawn.current.push({ page: n, ms }); }}
            onTouch={touchedAt} over={over} />}
          {/* Neither is inside what scrolls, so a touch on them begins no selection. */}
          {alone && <button className="absolute left-0 top-0 z-20 w-11 h-11 flex items-center justify-center" aria-label={tr`Mostrar a barra`} onClick={turnAlone}><span className="w-8 h-8 rounded-full bg-raised border border-muted text-white text-sm leading-[30px] text-center opacity-60">▾</span></button>}
          <div className="absolute inset-x-2 bottom-4 z-20 flex flex-col items-center gap-2 pointer-events-none">
            {(alone || phone > 0) && notice && <p className="card px-4 py-2 text-sm shadow-xl" role="status">{notice}</p>}
            {toast && <Toast key={past.length} said={toast.said} onUndo={undo} onGone={() => setTold(null)}
              onCodes={toast.made ? () => { setTold(null); setPicking(toast.made!); } : undefined} onComment={toast.made ? () => comment(toast.made!) : undefined} />}
          </div>
        </div>
        {panel && (
          // On a screen that stands, the search is at the top, as the keyboard covers the bottom.
          <aside onClickCapture={(e) => { if (second.current?.(e) != null) e.stopPropagation(); /* the second of two taps, on what the first one opened */ }}
            className={`landscape:w-[360px] small:landscape:w-[46%] landscape:border-l portrait:h-[38%] small:portrait:h-1/2 ${panel === 'search' ? 'portrait:-order-1 portrait:border-b' : 'portrait:border-t'} border-line bg-card shrink-0 flex flex-col`}>
            {panel === 'lists' && (
              <div className="flex gap-1 p-2 border-b border-line shrink-0" role="group" aria-label={tr`Listas do livro`}>
                {TABS.filter(([t]) => t !== 'outline' || book!.outline.length).map(([t, name]) => <button key={t} className={`tab flex-1 min-h-10 text-sm ${(tab === 'codes' ? 'marks' : tab) === t ? 'bg-raised !text-white' : ''}`} aria-pressed={(tab === 'codes' ? 'marks' : tab) === t} onClick={() => setTab(t)}>{name}</button>)}
              </div>
            )}
            <div key={listed} ref={list} className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4" onScroll={(e) => { if (panel !== 'detail') lists.current.scrolled[listed!] = e.currentTarget.scrollTop; }}>
              {touched?.making ? <Create text={textOf(pages, touched.making)} note={noteOf(book!.notes, touched.making)} citations={citations} library={book!.library ?? NONE} onCancel={() => setTouched(null)}
                  onSave={(cited: CitedWork) => { const passage = passageAt(touched.making!); if (passage) makeOne(-Date.now(), { cited, passage }); }} />
              : touched ? <Detail book={book!} touched={touched} changes={changes} coding={coding} writing={writing}
                  onMark={(key, what) => { change(key, what && { ...states.get(key)!, ...what }, what?.comment === undefined ? 'change' : 'comment'); if (what?.color) setColor(what.color); }}
                  same={touched.citations.length === 1 ? alike(touched.citations[0]).length : 0} onWish={say} onResize={resize}
                  queue={queue && { ...queue, of: queue.ids.length, onStep: (by) => check(queue.ids, queue.at + by) }}
                  onGo={go} onChoose={(c) => { setTouched(ofCitation(book!, c)); setQueue(null); }}
                  close={alone || !side ? tr`Fechar` : side === 'search' ? tr`← Busca` : tab === 'marks' ? tr`← Destaques` : tab === 'codes' ? tr`← Códigos` : lists.current.cited.everywhere ? tr`← Citações do livro` : tr`← Citações da página`} onClose={() => { setTouched(null); setQueue(null); }} />
              : panel === 'search' ? <Search book={book!} finder={search} kept={lists} current={found} onGo={(range) => { setFound(range); visit(...range[0]); }} />
              : panel === 'zotero' ? <Zotero book={shelved.id} />
              : panel === 'measures' ? <Measures opened={opened} drawn={drawn.current} onClose={() => setSide(null)} />
              : tab === 'outline' ? book!.outline.map((o, i) => <button key={i} className="row block w-full text-left py-2 text-sm" style={{ paddingLeft: o.level * 12 }} onClick={() => go(o.page_num, o.offset ?? null, true)}>{o.title}</button>)
              : tab === 'marks' || tab === 'codes' ? (
                <>
                  <MarkViews codes={tab === 'codes'} onCodes={(on) => setTab(on ? 'codes' : 'marks')} />
                  {tab === 'marks' ? <MarkList book={book!} codes={codes} kept={lists} onChoose={(key, page, offset) => { setTouched({ citations: [], note: null, mark: key }); visit(page, offset); }}
                      onCode={blocked ? undefined : (key) => setCoded({ key })} onCopy={(text) => copy(text).then((done) => setNotice(done ? tr`Destaques copiados` : tr`Não consegui copiar os destaques`))} />
                    : <Catalogue book={book!} codes={codes} kept={lists} hide={hideEmpty} blocked={blocked} waiting={library.edits.length} onOpen={setCoded}
                      onHide={(hide) => { setHideEmpty(hide); setSetting('hideEmpty', hide).catch(() => {}); }}
                      onChoose={(codes) => { Object.assign(lists.current.marks, ALL_MARKS, { codes, shown: SOME }); lists.current.scrolled.marks = 0; setTab('marks'); }} />}
                </>
              )
              : <CitedList here={here} title={epub ? tr`Neste trecho` : tr`Nesta página`} citations={citations} kept={lists} doubts={doubts.length} asked={requests.filter((r) => !r.withdrawn).length} lost={lost} onCheck={() => check(doubts.map((c) => c.id), 0)}
                  onChoose={(c, going) => { setTouched(ofCitation(book!, c)); if (going) visit(c.start_page || c.page_num, c.start_page ? c.start_pos : null); }} />}
            </div>
          </aside>
        )}
      </div>
      {states.has(picking) && <Picker mark={picking} tags={states.get(picking)!.tags} coding={coding} onClose={() => setPicking('')} />}
      {coded && <CodeBox key={JSON.stringify(coded)} of={coded} codes={codes} onOpen={setCoded} onClose={() => setCoded(null)}
        uses={async (key) => new Set([...(await marksWith(key)), ...[...states].filter(([, s]) => hasUnder(s.tags, key)).map(([k]) => `${shelved.id}/${k}`)]).size}
        onEdit={editCodes} />}
      {box === 'view' && <View epub={epub} theme={theme} zoom={zoom} onTheme={(t) => { setTheme(t); setSetting('theme', t).catch(() => {}); }} onZoom={enlarge} onClose={() => setBox(null)}
        onFocus={() => { setBox(null); turnAlone(); setNotice(tr`A barra volta com um toque fora do texto`); }} onMeasures={() => { setBox(null); show('measures'); }} />}
      {box === 'goto' && <Goto book={book} epub={epub} count={count} from={spot()} counting={counting} zoom={zoom} onCounting={setCounting} onGo={look} onZoom={enlarge} onClose={() => setBox(null)} />}
    </div>
  );
}

const ofCitation = (book: Book, c: Said): Touched => ({ citations: [c], note: book.notes.find((n) => n.id === c.note_id) ?? null, mark: null });

type MarkChange = Partial<Pick<Mark, 'kind' | 'color' | 'comment'>> | null;

function MarkForm({ mark, stuck, coding, writing, onChange }: { mark: Mark; stuck: Change | undefined; coding: Coding; writing: RefObject<string>; onChange: (change: MarkChange) => void }) {
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { // each time, as it may be open already
    if (writing.current !== mark.key) return;
    writing.current = '';
    field.current?.focus();
  });
  if (mark.embedded) return (
    <section className="border-l-4 pl-3 space-y-2" style={{ borderColor: mark.color }}>
      <p className="quote">{mark.text}</p>
      {mark.comment && <p className="text-sm whitespace-pre-line break-words">{mark.comment}</p>}
      <p className="text-xs text-muted">{tr`Este destaque está dentro do arquivo PDF, feito em outro programa, e não pode ser mudado aqui. No Zotero do computador, abra o PDF e use Arquivo → Importar anotações.`}</p>
    </section>
  );
  const others = mark.tags.filter((t) => !isCode(t));
  return (
    <section className="border-l-4 pl-3 space-y-2" style={{ borderColor: mark.color }}>
      <p className="text-xs text-muted">{tr`Seu destaque`}{others.length ? ` · ${others.join(', ')}` : ''}</p>
      {stuck ? <Stuck change={stuck} /> : mark.text && <p className="quote">{mark.text}</p>}
      <div className="flex flex-wrap" role="group" aria-label={tr`Cor`}>
        {COLORS.map(([c, name]) => (
          <button key={c} className="w-1/8 h-10 flex items-center justify-center" aria-label={tr`Mudar para ${name}`} aria-pressed={mark.color === c} onClick={() => mark.color !== c && onChange({ color: c })}>
            <span className={`w-6 h-6 rounded-full ${mark.color === c ? 'outline-2 outline-offset-2 outline-white' : ''}`} style={{ background: c }} />
          </button>
        ))}
      </div>
      <MarkCodes mark={mark.key} tags={mark.tags} coding={coding} />
      <textarea ref={field} className="field !text-base" rows={3} aria-label={tr`Comentário`} placeholder={tr`Comentário`} value={mark.comment} onChange={(e) => onChange({ comment: e.target.value })} />
      <div className="flex flex-wrap gap-2">
        {onText(mark) && <button className="btn !py-2.5 !text-sm" onClick={() => onChange({ kind: mark.kind === 'underline' ? 'highlight' : 'underline' })}>{mark.kind === 'underline' ? tr`Trocar por destaque` : tr`Trocar por sublinhado`}</button>}
        <button className="btn btn-danger !py-2.5 !text-sm" onClick={() => onChange(null)}>{tr`Excluir`}</button>
      </div>
    </section>
  );
}

const NONE: never[] = [];
function Detail({ book, touched: { citations, note, mark: markKey }, changes, coding, writing, same: alike, queue, onWish, onResize, onMark, onGo, onChoose, close, onClose }: { /** What the button that lets go of it says. */ close: string; same: number; queue: { at: number; of: number; onStep: (by: number) => void } | null; onWish: (c: Said, want: Wish | null, everywhere: boolean) => void; onResize: (c: Said, range: null) => void; book: Book; touched: Touched; changes: Map<string, Change>; coding: Coding; /** The highlight whose comment takes the focus. */ writing: RefObject<string>; onMark: (key: string, change: MarkChange) => void; onGo: (page: number, offset: number | null) => void; onChoose: (c: Said) => void; onClose: () => void }) {
  const mark = markKey === null ? null : findMark(book.contents, markKey);
  const change = markKey === null ? undefined : changes.get(markKey);
  const one = citations.length === 1 ? citations[0] : null;
  const same = one ? book.citations.filter((c) => c.id !== one.id && !c.gone && citedKey(c) === citedKey(one)) : [];
  const passage = one && passageOf(one);
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 [&_.btn]:!py-2 [&_.btn]:!text-sm">
        <button className="btn" onClick={onClose}>{close}</button>
        {queue && (
          <>
            <span className="flex-1 text-center text-xs text-muted tabular-nums" data-queue>{tr`${queue.at + 1} de ${queue.of}`}</span>
            <button className="btn !px-4" aria-label={tr`Duvidosa anterior`} disabled={!queue.at} onClick={() => queue.onStep(-1)}>↑</button>
            <button className="btn !px-4" aria-label={tr`Próxima duvidosa`} disabled={queue.at + 1 === queue.of} onClick={() => queue.onStep(1)}>↓</button>
          </>
        )}
      </div>
      {mark && <MarkForm key={mark.key} mark={mark} stuck={change && isStuck(change) ? change : undefined} coding={coding} writing={writing} onChange={(what) => onMark(mark.key, what)} />}
      {markKey !== null && !mark && <p className="text-sm text-muted">{tr`Destaque excluído.`}</p>}
      {citations.map((c) => <button key={c.id} className="row block w-full text-left" disabled={!!one} onClick={() => onChoose(c)}><Cited c={c} /></button>)}
      {one && <Correct key={one.id} citation={one} same={alike} citations={book.citations} library={book.library ?? NONE} onWish={(want, everywhere) => onWish(one, want, everywhere)} />}
      {note && (
        <section>
          <p className="text-xs text-muted">{tr`Nota ${note.number}`}</p>
          <p className="text-sm leading-relaxed whitespace-pre-line break-words">{note.text}</p>
          {!citations.length && <p className="text-xs text-muted mt-1">{tr`Nenhuma citação reconhecida nesta nota.`}</p>}
          <div className="flex gap-2 mt-2">
            {note.marker_page > 0 && <button className="btn !py-2 !text-sm" onClick={() => onGo(note.marker_page, note.marker_start)}>{tr`Ver a chamada`}</button>}
            <button className="btn !py-2 !text-sm" onClick={() => onGo(...beginningOf(note))}>{tr`Ver a nota`}</button>
          </div>
        </section>
      )}
      {one?.quote_passage && (
        <section>
          <p className="text-xs text-muted">{tr`Trecho`}</p>
          <p className="quote">{one.quote_passage}</p>
          {one.resized && <p className="text-sm mt-1" role="status">{tr`Você mudou este trecho.`} <span className="text-muted">{tr`O Cotejo ainda vai receber.`}</span></p>}
          {passage && !one.gone && (one.made || !!one.origins?.length) && !mark && <p className="text-xs text-muted mt-1">{tr`Arraste as alças, na página, para mudar onde ele começa e termina.`}</p>}
          <div className="flex flex-wrap gap-2 mt-2 [&_.btn]:!py-2 [&_.btn]:!text-sm">
            {passage && <button className="btn" onClick={() => onGo(...passage[0])}>{tr`Ver o trecho`}</button>}
            {passage && !one.gone && (one.made || !!one.origins?.length) && mark && <button className="btn" onClick={() => { onChoose(one); onGo(...passage[0]); }}>{tr`Ajustar o trecho`}</button>}
            {one.resized && <button className="btn" onClick={() => onResize(one, null)}>{tr`Voltar ao trecho de antes`}</button>}
          </div>
        </section>
      )}
      {same.length > 0 && (
        <section>
          <p className="text-xs text-muted mb-1">{same.length === 1 ? tr`A mesma obra, mais uma vez` : tr`A mesma obra, mais ${same.length} vezes`}</p>
          <div className="flex flex-wrap gap-2">
            {same.slice(0, 40).map((c) => <button key={c.id} className="btn !py-2 !text-sm" onClick={() => { onChoose(c); onGo(c.start_page || c.page_num, c.start_page ? c.start_pos : null); }}>{pageLabel(c)}</button>)}
          </div>
        </section>
      )}
    </div>
  );
}

/** What the test is for: whether the tablet copes with the book. */
function Measures({ opened, drawn, onClose }: { opened: Opened; drawn: { page: number; ms: number }[]; onClose: () => void }) {
  const [copied, setCopied] = useState('');
  const times = drawn.map((d) => d.ms).sort((a, b) => a - b);
  const slowest = drawn.reduce((a, b) => (b.ms > a.ms ? b : a), { page: 0, ms: 0 });
  const text = [
    tr`Arquivo: ${[mb(opened.shelved.pdfSize), opened.doc ? tr`${opened.count} páginas` : tr`${opened.count} partes`, opened.book ? tr`${opened.book.citations.length} citações` : tr`sem pacote`].join(', ')}`,
    opened.book?.made ? tr`Pacote feito em ${new Date(opened.book.made).toLocaleString(LOCALE)}, leitura ${opened.book.reading! + 1} do Cotejo` : '',
    tr`Abrir: ${(opened.ms / 1000).toFixed(1)} s`,
    opened.doc ? tr`Lido do arquivo até agora: ${mb(opened.bytesRead())}` : '',
    times.length ? (opened.doc ? tr`Desenhar uma página: ${Math.round(times[times.length >> 1])} ms no meio, ${Math.round(slowest.ms)} ms na mais lenta (${slowest.page}); ${times.length} desenhadas` : tr`Medir um trecho do texto: ${Math.round(times[times.length >> 1])} ms no meio, ${Math.round(slowest.ms)} ms no mais lento (${slowest.page}); ${times.length} medidos`) : '',
    tr`Tela: ${innerWidth} × ${innerHeight}, densidade ${devicePixelRatio}`,
    navigator.userAgent,
  ].filter(Boolean).join('\n');
  return (
    <>
      <div className="flex items-center mb-2"><h2 className="title flex-1">{tr`Medidas`}</h2><button className="btn !py-2.5 !text-sm" aria-label={tr`Fechar as medidas`} onClick={onClose}>{tr`Fechar`}</button></div>
      <p className="text-sm whitespace-pre-line break-words select-text">{text}</p>
      <button className="btn !py-2 !text-sm mt-3" onClick={() => copy(text).then((done) => setCopied(done ? tr`Copiado` : tr`Selecione o texto e copie`))}>{copied || tr`Copiar`}</button>
    </>
  );
}

document.documentElement.lang = LANG === 'pt' ? 'pt-BR' : 'en';
document.title = tr`Leitor do Cotejo`;
// What Android calls it when it is installed.
if (LANG === 'en') document.querySelector<HTMLLinkElement>('link[rel=manifest]')!.href = './manifest.en.webmanifest';
createRoot(document.getElementById('root')!).render(<App />);
