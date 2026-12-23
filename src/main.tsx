import { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { SOURCE_KINDS, STANCES, pageLabel } from './types';
import type { Citation } from './types';
import { beginningOf, citedKey, passageOf } from './text';
import { Book, Mark, Touched, openBook, touch } from './book';
import { Codebook, codesOf, isCode, keyOf, withCode, withoutCode } from './codes';
import { Coding, MarkCodes } from './Picker';
import { Library, said } from './Library';
import { COLORS, completed, findMark, lostFrom, newKey, newMark, onText, statesOf, textOf, withChanges, withZotero } from './marks';
import { Pages, Target } from './Pages';
import { Selection } from './Selection';
import { watchVersions } from './pwa';
import { merge, nextChange } from './states';
import { nowReading, startSync, syncSoon, watch } from './sync';
import { Stuck, Zotero, isStuck } from './Zotero';
import { Change, Saved, Shelved, There, allBooks, allChanges, complete, fileOf, isWaiting, keepMark, kept, setSetting, setting, updateBook } from './store';
import { PDFDocumentProxy, openPdf } from './pdf';

interface Opened { doc: PDFDocumentProxy; book: Book | null; changes: Change[]; there: There[]; shelved: Shelved; warning: string; bytesRead: () => number; ms: number }

const mb = (bytes: number) => `${(bytes / 2 ** 20).toFixed(1).replace('.', ',')} MB`;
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
  const [pdf, pack] = await Promise.all([fileOf(shelved.id, 'pdf'), shelved.packSize ? fileOf(shelved.id, 'stacks') : null]);
  const book = pack && await openBook(pack);
  // A safety copy may have brought back changes from before the package had what Zotero needs.
  if (book?.made) await complete(shelved.id, completed(book.contents, (await kept(shelved.id)).changes));
  const { changes, there } = await kept(shelved.id);
  const { doc, bytesRead } = await openPdf(pdf, (e) => alert(`Não consegui ler o PDF: ${said(e)}. Feche o livro e abra-o de novo.`));
  if (book && book.sizes.length !== doc.numPages) {
    doc.loadingTask.destroy();
    throw new Error(`O pacote é de outro arquivo: tem ${book.sizes.length} páginas, e o PDF tem ${doc.numPages}.`);
  }
  const lost = book ? lostFrom(book.contents, new Map(changes.map((c) => [c.key, c]))).size : 0;
  const warning = [
    book && book.file.size !== pdf.size && 'O PDF não é igual ao que o Stacks leu. As marcas podem estar fora do lugar.',
    lost > 0 && `Você mudou ${lost === 1 ? 'um destaque que não está' : `${lost} destaques que não estão`} mais neste pacote. O que você fez continua guardado, mas não aparece.`,
  ].filter(Boolean).join(' ');
  return { doc, book, changes, there, shelved, bytesRead, warning, ms: performance.now() - start };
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
      await updateBook(book.id, { opened: new Date().toISOString(), pages: o.doc.numPages });
      await setSetting('reading', book.id);
    } catch (e) {
      setProblem(`Não consegui abrir “${book.title}”: ${said(e)}`);
    }
    setWait(false);
  };
  useEffect(() => {
    watchVersions((apply) => setUpdate(() => apply));
    startSync();
    (async () => {
      const id = await setting('reading');
      const book = id && (await allBooks()).find((b) => b.id === id);
      if (!book) return setWait(false);
      await setSetting('reading', '');
      await open(book);
    })().catch(() => setWait(false)); // the library says what is wrong
  }, []);
  if (opened) return <Reader opened={opened} onClose={() => { setOpened(null); setSetting('reading', '').catch(() => {}); opened.doc.loadingTask.destroy(); }} />;
  return wait ? <p className="min-h-dvh flex items-center justify-center text-muted text-base">Abrindo…</p> : <Library problem={problem} update={update} onOpen={open} />;
}

const MAX_RECENT = 8;
type Side = 'cited' | 'outline' | 'zotero' | 'measures' | null;

function Reader({ opened, onClose }: { opened: Opened; onClose: () => void }) {
  const { doc, shelved } = opened;
  const [changes, setChanges] = useState(() => new Map(opened.changes.map((c) => [c.key, c])));
  /** What Zotero had when it was last asked, or null if it never was: then the highlights are those of the package. */
  const [there, setThere] = useState(() => (shelved.zotero?.at ? { marks: opened.there, at: shelved.zotero.at } : null));
  const base = useMemo(() => {
    const contents = opened.book?.contents ?? [];
    return there ? withZotero(contents, there.marks, (opened.book?.made ?? '') > there.at) : contents;
  }, [opened, there]);
  const pages = useMemo(() => withChanges(base, changes), [base, changes]);
  const states = useMemo(() => statesOf(pages), [pages]);
  const book = useMemo(() => opened.book && { ...opened.book, contents: pages }, [opened, pages]);
  /** The codes of the library, the last ones used, and those that wait to be sent, in any book. */
  const [library, setLibrary] = useState<{ book?: Codebook; recent: string[]; waiting: string[] }>({ recent: [], waiting: [] });
  const tags = useMemo(() => [...new Set([...states.values()].flatMap((s) => s.tags))].filter(isCode).sort().join('\n'), [states]);
  const codes = useMemo(() => codesOf(library.book, [...library.waiting, ...tags.split('\n')]), [library, tags]);
  /** How each highlight was before and after it was changed, since the book was opened. */
  const [past, setPast] = useState<{ key: string; before: Saved | null; after: Saved | null; what: string }[]>([]);
  const [trouble, setTrouble] = useState('');
  const [color, setColor] = useState(COLORS[0][0]);
  const [notice, setNotice] = useState('');
  const [sizes, setSizes] = useState(() => book?.sizes ?? Array.from({ length: doc.numPages }, () => ({ width: 595, height: 842, label: '' })));
  const [zoom, setZoom] = useState(shelved.zoom);
  const [page, setPage] = useState((shelved.place?.page ?? 0) + 1);
  const [target, setTarget] = useState<Target | null>(null);
  const [back, setBack] = useState<number[]>([]);
  const [side, setSide] = useState<Side>(book ? 'cited' : null);
  const [touched, setTouched] = useState<Touched | null>(null);
  const drawn = useRef<{ page: number; ms: number }[]>([]);
  const go = (to: number, offset: number | null = null) => {
    if (!(to >= 1 && to <= doc.numPages)) return;
    setBack((b) => [...b.slice(-19), page]);
    setTarget({ page: to, offset });
  };
  const show = (which: Side) => { setSide(side === which ? null : which); setTouched(null); };
  const here = useMemo(() => (book?.citations ?? []).filter((c) => (c.start_page ? c.start_page <= page && page <= c.end_page : c.page_num === page)), [book, page]);
  const label = sizes[page - 1]?.label;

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
    keepMark(about, now).then(() => { setTrouble(''); syncSoon(); }, (e) => setTrouble(`Não consegui guardar o destaque: ${said(e)}. Ele vai se perder se você fechar o livro.`));
  };
  /** A highlight becomes this, or goes away. Writing a comment is one step for undoing, however many letters it has. */
  const change = (key: string, now: Saved | null, what: string) => {
    const last = past.at(-1);
    if (what === 'comment' && last?.what === what && last.key === key) setPast([...past.slice(0, -1), { ...last, after: now }]);
    else setPast([...past, { key, before: states.get(key) ?? null, after: now, what }]);
    put(key, now);
  };
  const code = (key: string, tag: string, on: boolean) => {
    const now = states.get(key)!;
    change(key, { ...now, tags: on ? withCode(now.tags, tag) : withoutCode(now.tags, keyOf(tag)) }, 'code');
    if (!on) return;
    const recent = [keyOf(tag), ...library.recent.filter((k) => k !== keyOf(tag))].slice(0, MAX_RECENT);
    setLibrary({ ...library, recent });
    setSetting('recent', recent).catch(() => {}); // the codes themselves are kept with the highlight
  };
  /** Takes back what a change did, and only that: what came later from Zotero to the same highlight stays. */
  const undo = () => {
    const { key, before, after } = past.at(-1)!;
    const now = states.get(key);
    put(key, before && after && now ? merge(after, before, now)[0] : before);
    setPast(past.slice(0, -1));
  };
  useEffect(() => {
    let gone = false;
    const reload = async () => {
      for (;;) {
        const turn = written.current;
        const [{ changes, there }, book] = [await kept(shelved.id), (await allBooks()).find((b) => b.id === shelved.id)];
        if (gone) return;
        if (turn !== written.current) continue; // the user did something meanwhile, which this does not have
        setChanges(new Map(changes.map((c) => [c.key, c])));
        if (book?.zotero?.at) setThere({ marks: there, at: book.zotero.at });
        return;
      }
    };
    const loadCodes = async () => {
      const [book, recent = [], changes] = await Promise.all([setting('codebook'), setting('recent'), allChanges()]);
      if (!gone) setLibrary((old) => (old.book && old.book.at === book?.at ? old : { book, recent, waiting: changes.flatMap((c) => c.now?.tags ?? []) }));
    };
    const stop = watch((id) => { if (id === shelved.id) reload().catch(() => {}); else if (!id) loadCodes().catch(() => {}); });
    loadCodes().catch(() => {});
    nowReading(shelved.id);
    return () => { gone = true; stop(); nowReading(''); };
  }, []);
  const waiting = useMemo(() => [...changes.values()].filter(isWaiting).length, [changes]);
  const stuck = useMemo(() => [...changes.values()].filter(isStuck).length, [changes]);

  // Where the reading is, kept a little after it changes, and at once when the program leaves the screen: Android may close it there.
  const reading = useRef({ place: shelved.place, zoom: shelved.zoom, timer: 0 });
  const keepPlace = () => {
    clearTimeout(reading.current.timer);
    const { place, zoom } = reading.current;
    updateBook(shelved.id, { place, zoom }).catch(() => {});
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
    <div className="h-dvh flex flex-col text-base">
      <header className="flex flex-wrap items-center gap-2 p-2 border-b border-line bg-card [&_.btn]:!py-2 [&_.btn]:!px-3 [&_.btn]:!text-sm">
        <button className="btn" onClick={onClose}>Fechar</button>
        {back.length > 0 && <button className="btn btn-primary" onClick={() => { setTarget({ page: back[back.length - 1], offset: null }); setBack(back.slice(0, -1)); }}>← Voltar</button>}
        {past.length > 0 && <button className="btn" aria-label="Desfazer a última mudança nos destaques" onClick={undo}>↶ Desfazer</button>}
        <p className="flex-1 min-w-24 truncate text-sm text-muted" role="status">{notice || (book?.work.title ?? shelved.title)}</p>
        <button className="btn tabular-nums" onClick={() => { const n = Number(prompt(`Ir para a página do PDF (1 a ${doc.numPages})`)); if (n) go(Math.round(n)); }}>{label ? `p. ${label}` : 'PDF'} · {page}/{doc.numPages}</button>
        <button className="btn" aria-label="Diminuir" onClick={() => setZoom((z) => Math.max(0.5, z / 1.2))}>−</button>
        <button className="btn" aria-label="Aumentar" onClick={() => setZoom((z) => Math.min(4, z * 1.2))}>+</button>
        {book && <button className="btn" aria-pressed={side === 'cited'} onClick={() => show('cited')}>Citações</button>}
        {!!book?.outline.length && <button className="btn" aria-pressed={side === 'outline'} onClick={() => show('outline')}>Sumário</button>}
        {book && <button className="btn" aria-pressed={side === 'zotero'} onClick={() => show('zotero')}>Zotero{waiting > 0 && ` · ${waiting}`}{stuck > 0 && <span className="text-[#ffb4b4]"> · {stuck} para escolher</span>}</button>}
        <button className="btn" aria-pressed={side === 'measures'} onClick={() => show('measures')}>Medidas</button>
      </header>
      {opened.warning && <p className="error !my-0 !rounded-none">{opened.warning}</p>}
      {trouble && <p className="error !my-0 !rounded-none" role="alert">{trouble}</p>}
      <div className="flex-1 min-h-0 flex landscape:flex-row portrait:flex-col">
        <Pages doc={doc} book={book} sizes={sizes} zoom={zoom} target={target} touched={touched} start={shelved.place} onPlace={(place) => later({ place })} onZoom={setZoom} onPage={setPage}
          onSize={(n, s) => setSizes((all) => (all[n - 1].width === s.width && all[n - 1].height === s.height ? all : all.with(n - 1, { ...s, label: '' })))}
          onDrawn={(n, ms) => { drawn.current.push({ page: n, ms }); }}
          onTouch={(content, x, y, scale) => { const t = touch(book!, content, x, y, 18 / scale); setTouched(t); if (t) setSide('cited'); }}
          over={(box, gesture, geometry) => book && (
            <Selection box={box} gesture={gesture} book={book} geometry={geometry} color={color} selected={touched?.mark ? findMark(pages, touched.mark) : null}
              onAdjust={(key, range) => { const { kind: _, color: __, comment: ___, tags: ____, ...passage } = newMark(pages, range, 'highlight', color); change(key, { ...states.get(key)!, ...passage }, 'adjust'); }}
              onMark={(range, kind, c) => { change(newKey(), newMark(pages, range, kind, c), 'add'); setColor(c); setTouched((t) => (t?.mark ? null : t)); }}
              onCopy={(range) => copy(textOf(pages, range)).then((done) => setNotice(done ? 'Trecho copiado' : 'Não consegui copiar o trecho'))} />
          )} />
        {side && (
          <aside className="landscape:w-[360px] landscape:border-l portrait:h-[38%] portrait:border-t border-line bg-card overflow-y-auto p-4 shrink-0">
            {side === 'outline' ? book!.outline.map((o, i) => <button key={i} className="row block w-full text-left py-2 text-sm" style={{ paddingLeft: o.level * 12 }} onClick={() => go(o.page_num)}>{o.title}</button>)
              : side === 'zotero' ? <Zotero book={shelved.id} />
              : side === 'measures' ? <Measures opened={opened} drawn={drawn.current} />
              : touched ? <Detail book={book!} touched={touched} changes={changes} coding={{ codes, recent: library.recent, hidden: !!library.book?.hidden, onCode: code }}
                  onMark={(key, what) => { change(key, what && { ...states.get(key)!, ...what }, what?.comment === undefined ? 'change' : 'comment'); if (what?.color) setColor(what.color); }}
                  onGo={go} onChoose={(c) => setTouched(ofCitation(book!, c))} onClose={() => setTouched(null)} />
              : <List citations={here} onChoose={(c) => { setTouched(ofCitation(book!, c)); }} />}
          </aside>
        )}
      </div>
    </div>
  );
}

const ofCitation = (book: Book, c: Citation): Touched => ({ citations: [c], note: book.notes.find((n) => n.id === c.note_id) ?? null, mark: null });

function Cited({ c }: { c: Citation }) {
  return (
    <>
      <span className="block text-xs text-muted">{[c.cited_kind !== 'work' && SOURCE_KINDS[c.cited_kind]?.label, pageLabel(c), STANCES[c.stance]?.label, !c.review && c.confidence === 'low' && 'duvidosa'].filter(Boolean).join(' · ')}</span>
      <span className="block font-medium break-words">{c.cited_author_name || 'Autor não identificado'}</span>
      <span className="block text-sm text-muted break-words">{c.cited_title || 'Título não identificado'}{c.cited_year ? `, ${c.cited_year}` : ''}</span>
    </>
  );
}

function List({ citations, onChoose }: { citations: Citation[]; onChoose: (c: Citation) => void }) {
  return (
    <>
      <h2 className="title mb-2">Nesta página</h2>
      {!citations.length && <p className="text-sm text-muted">Nenhuma citação. Toque no número de uma nota ou em um trecho sublinhado.</p>}
      {citations.map((c) => <button key={c.id} className="row block w-full text-left py-2.5 border-b border-line" onClick={() => onChoose(c)}><Cited c={c} /></button>)}
    </>
  );
}

type MarkChange = Partial<Pick<Mark, 'kind' | 'color' | 'comment'>> | null;

function MarkForm({ mark, stuck, coding, onChange }: { mark: Mark; stuck: Change | undefined; coding: Coding; onChange: (change: MarkChange) => void }) {
  if (mark.embedded) return (
    <section className="border-l-4 pl-3 space-y-2" style={{ borderColor: mark.color }}>
      <p className="quote">{mark.text}</p>
      {mark.comment && <p className="text-sm whitespace-pre-line break-words">{mark.comment}</p>}
      <p className="text-xs text-muted">Este destaque está dentro do arquivo PDF, feito em outro programa, e não pode ser mudado aqui. No Zotero do computador, abra o PDF e use Arquivo → Importar anotações.</p>
    </section>
  );
  const others = mark.tags.filter((t) => !isCode(t));
  return (
    <section className="border-l-4 pl-3 space-y-2" style={{ borderColor: mark.color }}>
      <p className="text-xs text-muted">Seu destaque{others.length ? ` · ${others.join(', ')}` : ''}</p>
      {stuck ? <Stuck change={stuck} /> : mark.text && <p className="quote">{mark.text}</p>}
      <div className="flex flex-wrap" role="group" aria-label="Cor">
        {COLORS.map(([c, name]) => (
          <button key={c} className="w-1/8 h-10 flex items-center justify-center" aria-label={`Mudar para ${name}`} aria-pressed={mark.color === c} onClick={() => mark.color !== c && onChange({ color: c })}>
            <span className={`w-6 h-6 rounded-full ${mark.color === c ? 'outline-2 outline-offset-2 outline-white' : ''}`} style={{ background: c }} />
          </button>
        ))}
      </div>
      <MarkCodes mark={mark.key} tags={mark.tags} coding={coding} />
      <textarea className="field !text-base" rows={3} aria-label="Comentário" placeholder="Comentário" value={mark.comment} onChange={(e) => onChange({ comment: e.target.value })} />
      <div className="flex flex-wrap gap-2">
        {onText(mark) && <button className="btn !py-2.5 !text-sm" onClick={() => onChange({ kind: mark.kind === 'underline' ? 'highlight' : 'underline' })}>{mark.kind === 'underline' ? 'Trocar por destaque' : 'Trocar por sublinhado'}</button>}
        <button className="btn btn-danger !py-2.5 !text-sm" onClick={() => onChange(null)}>Excluir</button>
      </div>
    </section>
  );
}

function Detail({ book, touched: { citations, note, mark: markKey }, changes, coding, onMark, onGo, onChoose, onClose }: { book: Book; touched: Touched; changes: Map<string, Change>; coding: Coding; onMark: (key: string, change: MarkChange) => void; onGo: (page: number, offset: number | null) => void; onChoose: (c: Citation) => void; onClose: () => void }) {
  const mark = markKey === null ? null : findMark(book.contents, markKey);
  const change = markKey === null ? undefined : changes.get(markKey);
  const one = citations.length === 1 ? citations[0] : null;
  const same = one ? book.citations.filter((c) => c.id !== one.id && citedKey(c) === citedKey(one)) : [];
  const passage = one && passageOf(one);
  return (
    <div className="space-y-4">
      <button className="btn !py-2 !text-sm" onClick={onClose}>← Citações da página</button>
      {mark && <MarkForm key={mark.key} mark={mark} stuck={change && isStuck(change) ? change : undefined} coding={coding} onChange={(what) => onMark(mark.key, what)} />}
      {markKey !== null && !mark && <p className="text-sm text-muted">Destaque excluído.</p>}
      {citations.map((c) => <button key={c.id} className="row block w-full text-left" disabled={!!one} onClick={() => onChoose(c)}><Cited c={c} /></button>)}
      {note && (
        <section>
          <p className="text-xs text-muted">Nota {note.number}</p>
          <p className="text-sm leading-relaxed whitespace-pre-line break-words">{note.text}</p>
          {!citations.length && <p className="text-xs text-muted mt-1">Nenhuma citação reconhecida nesta nota.</p>}
          <div className="flex gap-2 mt-2">
            {note.marker_page > 0 && <button className="btn !py-2 !text-sm" onClick={() => onGo(note.marker_page, note.marker_start)}>Ver a chamada</button>}
            <button className="btn !py-2 !text-sm" onClick={() => onGo(...beginningOf(note))}>Ver a nota</button>
          </div>
        </section>
      )}
      {one?.quote_passage && (
        <section>
          <p className="text-xs text-muted">Trecho</p>
          <p className="quote">{one.quote_passage}</p>
          {passage && <button className="btn !py-2 !text-sm mt-2" onClick={() => onGo(...passage[0])}>Ver o trecho</button>}
        </section>
      )}
      {same.length > 0 && (
        <section>
          <p className="text-xs text-muted mb-1">A mesma obra, mais {same.length === 1 ? 'uma vez' : `${same.length} vezes`}</p>
          <div className="flex flex-wrap gap-2">
            {same.slice(0, 40).map((c) => <button key={c.id} className="btn !py-2 !text-sm" onClick={() => { onChoose(c); onGo(c.start_page || c.page_num, c.start_page ? c.start_pos : null); }}>{pageLabel(c)}</button>)}
          </div>
        </section>
      )}
    </div>
  );
}

/** What the test is for: whether the tablet copes with the book. */
function Measures({ opened, drawn }: { opened: Opened; drawn: { page: number; ms: number }[] }) {
  const [copied, setCopied] = useState('');
  const times = drawn.map((d) => d.ms).sort((a, b) => a - b);
  const slowest = drawn.reduce((a, b) => (b.ms > a.ms ? b : a), { page: 0, ms: 0 });
  const text = [
    `Arquivo: ${mb(opened.shelved.pdfSize)}, ${opened.doc.numPages} páginas${opened.book ? `, ${opened.book.citations.length} citações` : ', sem pacote'}`,
    opened.book?.made ? `Pacote feito em ${new Date(opened.book.made).toLocaleString('pt-BR')}, leitura ${opened.book.reading! + 1} do Stacks` : '',
    `Abrir: ${(opened.ms / 1000).toFixed(1)} s`,
    `Lido do arquivo até agora: ${mb(opened.bytesRead())}`,
    times.length ? `Desenhar uma página: ${Math.round(times[times.length >> 1])} ms no meio, ${Math.round(slowest.ms)} ms na mais lenta (${slowest.page}); ${times.length} desenhadas` : '',
    `Tela: ${innerWidth} × ${innerHeight}, densidade ${devicePixelRatio}`,
    navigator.userAgent,
  ].filter(Boolean).join('\n');
  return (
    <>
      <h2 className="title mb-2">Medidas</h2>
      <p className="text-sm whitespace-pre-line break-words select-text">{text}</p>
      <button className="btn !py-2 !text-sm mt-3" onClick={() => copy(text).then((done) => setCopied(done ? 'Copiado' : 'Selecione o texto e copie'))}>{copied || 'Copiar'}</button>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
