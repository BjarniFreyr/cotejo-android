import { useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { SOURCE_KINDS, STANCES, pageLabel } from './types';
import type { Citation } from './types';
import { beginningOf, citedKey, passageOf } from './text';
import { Book, Touched, openBook, touch } from './book';
import { Pages, Target } from './Pages';
import { PDFDocumentProxy, openPdf } from './pdf';

interface Opened { doc: PDFDocumentProxy; book: Book | null; name: string; warning: string; bytesRead: () => number; size: number; ms: number }

const mb = (bytes: number) => `${(bytes / 2 ** 20).toFixed(1).replace('.', ',')} MB`;
const said = (e: unknown) => (e instanceof Error ? e.message : String(e));

function App() {
  const [opened, setOpened] = useState<Opened | null>(null);
  return opened ? <Reader opened={opened} onClose={() => { opened.doc.loadingTask.destroy(); setOpened(null); }} /> : <Choose onOpen={setOpened} />;
}

/** The files stay where they are: the page reads them only while it is open. */
function Choose({ onOpen }: { onOpen: (o: Opened) => void }) {
  const [pdf, setPdf] = useState<File | null>(null);
  const [pack, setPack] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const add = async (files: File[]) => {
    setError('');
    for (const f of files) { // by what is in them, as Android may change the names
      try {
        const start = new Uint8Array(await f.slice(0, 1024).arrayBuffer());
        if (start[0] === 0x1f && start[1] === 0x8b) setPack(f);
        else if (new TextDecoder('latin1').decode(start).includes('%PDF-')) setPdf(f);
        else setError(`“${f.name}” não é um PDF nem um pacote do Stacks.`);
      } catch (e) {
        setError(`Não consegui ler “${f.name}”: ${said(e)}`);
      }
    }
  };
  const open = async () => {
    setBusy(true);
    setError('');
    const start = performance.now();
    try {
      const book = pack && await openBook(pack);
      const { doc, bytesRead } = await openPdf(pdf!, (e) => alert(`Perdi o acesso ao PDF: ${said(e)}. Abra-o de novo.`));
      if (book && book.sizes.length !== doc.numPages) throw new Error(`O pacote é de outro arquivo: tem ${book.sizes.length} páginas, e o PDF tem ${doc.numPages}.`);
      onOpen({ doc, book, name: pdf!.name, bytesRead, size: pdf!.size, ms: performance.now() - start, warning: book && book.file.size !== pdf!.size ? 'O PDF não é igual ao que o Stacks leu. As marcas podem estar fora do lugar.' : '' });
    } catch (e) {
      setError(said(e));
      setBusy(false);
    }
  };
  return (
    <main className="min-h-dvh flex items-center justify-center p-6">
      <div className="card p-6 w-full max-w-md space-y-4 text-base">
        <h1 className="title">Stacks no tablet: teste de leitura</h1>
        <p className="text-muted text-sm">Escolha o PDF e o pacote <b>.stacks</b> do livro, juntos ou um de cada vez. Nada sai do tablet. Sem o pacote, o PDF abre sem as citações.</p>
        <label className="btn btn-primary block text-center !py-3 !text-base cursor-pointer">Escolher arquivos
          <input type="file" multiple className="sr-only" onChange={(e) => { add([...e.target.files!]); e.target.value = ''; }} />
        </label>
        <p className="text-sm break-words">PDF: {pdf ? `${pdf.name} (${mb(pdf.size)})` : <span className="text-muted">falta escolher</span>}</p>
        <p className="text-sm break-words">Pacote: {pack ? `${pack.name} (${mb(pack.size)})` : <span className="text-muted">nenhum</span>}</p>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn w-full !py-3 !text-base" disabled={!pdf || busy} onClick={open}>{busy ? 'Abrindo…' : 'Abrir'}</button>
      </div>
    </main>
  );
}

type Side = 'cited' | 'outline' | 'measures' | null;

function Reader({ opened, onClose }: { opened: Opened; onClose: () => void }) {
  const { doc, book } = opened;
  const [sizes, setSizes] = useState(() => book?.sizes ?? Array.from({ length: doc.numPages }, () => ({ width: 595, height: 842, label: '' })));
  const [zoom, setZoom] = useState(1);
  const [page, setPage] = useState(1);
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

  return (
    <div className="h-dvh flex flex-col text-base">
      <header className="flex items-center gap-2 p-2 border-b border-line bg-card [&_.btn]:!py-2 [&_.btn]:!px-3 [&_.btn]:!text-sm">
        <button className="btn" onClick={onClose}>Fechar</button>
        {back.length > 0 && <button className="btn btn-primary" onClick={() => { setTarget({ page: back[back.length - 1], offset: null }); setBack(back.slice(0, -1)); }}>← Voltar</button>}
        <p className="flex-1 truncate text-sm text-muted">{book?.work.title ?? opened.name}</p>
        <button className="btn tabular-nums" onClick={() => { const n = Number(prompt(`Ir para a página do PDF (1 a ${doc.numPages})`)); if (n) go(Math.round(n)); }}>{label ? `p. ${label}` : 'PDF'} · {page}/{doc.numPages}</button>
        <button className="btn" aria-label="Diminuir" onClick={() => setZoom((z) => Math.max(0.5, z / 1.2))}>−</button>
        <button className="btn" aria-label="Aumentar" onClick={() => setZoom((z) => Math.min(4, z * 1.2))}>+</button>
        {book && <button className="btn" aria-pressed={side === 'cited'} onClick={() => show('cited')}>Citações</button>}
        {!!book?.outline.length && <button className="btn" aria-pressed={side === 'outline'} onClick={() => show('outline')}>Sumário</button>}
        <button className="btn" aria-pressed={side === 'measures'} onClick={() => show('measures')}>Medidas</button>
      </header>
      {opened.warning && <p className="error !my-0 !rounded-none">{opened.warning}</p>}
      <div className="flex-1 min-h-0 flex landscape:flex-row portrait:flex-col">
        <Pages doc={doc} book={book} sizes={sizes} zoom={zoom} target={target} touched={touched} onZoom={setZoom} onPage={setPage}
          onSize={(n, s) => setSizes((all) => (all[n - 1].width === s.width && all[n - 1].height === s.height ? all : all.with(n - 1, { ...s, label: '' })))}
          onDrawn={(n, ms) => { drawn.current.push({ page: n, ms }); }}
          onTouch={(content, x, y, scale) => { const t = touch(book!, content, x, y, 18 / scale); setTouched(t); if (t) setSide('cited'); }} />
        {side && (
          <aside className="landscape:w-[360px] landscape:border-l portrait:h-[38%] portrait:border-t border-line bg-card overflow-y-auto p-4 shrink-0">
            {side === 'outline' ? book!.outline.map((o, i) => <button key={i} className="row block w-full text-left py-2 text-sm" style={{ paddingLeft: o.level * 12 }} onClick={() => go(o.page_num)}>{o.title}</button>)
              : side === 'measures' ? <Measures opened={opened} drawn={drawn.current} />
              : touched ? <Detail book={book!} touched={touched} onGo={go} onChoose={(c) => setTouched(ofCitation(book!, c))} onClose={() => setTouched(null)} />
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

function Detail({ book, touched: { citations, note, mark }, onGo, onChoose, onClose }: { book: Book; touched: Touched; onGo: (page: number, offset: number | null) => void; onChoose: (c: Citation) => void; onClose: () => void }) {
  const one = citations.length === 1 ? citations[0] : null;
  const same = one ? book.citations.filter((c) => c.id !== one.id && citedKey(c) === citedKey(one)) : [];
  const passage = one && passageOf(one);
  return (
    <div className="space-y-4">
      <button className="btn !py-2 !text-sm" onClick={onClose}>← Citações da página</button>
      {mark && (
        <section className="border-l-4 pl-3" style={{ borderColor: mark.color }}>
          <p className="text-xs text-muted">Seu destaque{mark.tags.length ? ` · ${mark.tags.join(', ')}` : ''}</p>
          <p className="quote">{mark.text}</p>
          {mark.comment && <p className="text-sm mt-1 whitespace-pre-line">{mark.comment}</p>}
        </section>
      )}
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
    `Arquivo: ${mb(opened.size)}, ${opened.doc.numPages} páginas${opened.book ? `, ${opened.book.citations.length} citações` : ', sem pacote'}`,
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
      <button className="btn !py-2 !text-sm mt-3" onClick={() => navigator.clipboard?.writeText(text).then(() => setCopied('Copiado'), () => setCopied('Selecione o texto e copie')) ?? setCopied('Selecione o texto e copie')}>{copied || 'Copiar'}</button>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
