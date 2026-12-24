import { ReactNode, useEffect, useMemo, useState } from 'react';
import { isEpub, openBook } from './book';
import { completed } from './marks';
import { useConfirm } from './Confirm';
import { Connection } from './Connection';
import { Downloads, Wanted, newer } from './Downloads';
import { Asked } from './Correct';
import { Koofr, Waiting, packageOf, sendSoon, there } from './koofr';
import { Field } from './Lists';
import { MANY, ORDERS, Order, arrange, progressOf, sizeOf } from './shelf';
import { Zotero } from './Zotero';
import { useSync } from './sync';
import { forget, taken } from './translator';
import { Shelved, allBooks, allChanges, allRequests, complete, dropFile, fileOf, forgetAnswered, idOf, isStuck, isWaiting, keepFile, kept, local, putBook, removeBook, restore, safetyCopy, setSetting, setting, updateBook } from './store';

const mb = (bytes: number) => (bytes < 2 ** 30 ? `${(bytes / 2 ** 20).toFixed(1).replace('.', ',')} MB` : `${(bytes / 2 ** 30).toFixed(1).replace('.', ',')} GB`);
const many = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;
export const said = (e: unknown) => (e instanceof DOMException && e.name === 'QuotaExceededError' ? 'não há espaço no aparelho' : e instanceof Error ? e.message : String(e));

interface Pack { file: File; title: string; authors: string; year: number; pages: number; epub: boolean; pdfSize: number; attachment?: string; made?: string; answered?: string[] }

/** Why a package cannot take the place of the one of a book that is here. */
const refused = (old: Shelved | undefined, pack: Pack | null) =>
  !pack || old?.attachment === undefined ? '' : pack.attachment === undefined ? `O pacote de “${pack.title}” é mais antigo que o que já está aqui. Gere-o de novo no computador.`
    // Its highlights went to one library, and would seem to be lost in another.
    : old.attachment && old.attachment !== pack.attachment ? `“${pack.title}” está ligado a outro ${pack.epub ? 'EPUB' : 'PDF'} do Zotero, talvez de outra biblioteca. Se quiser mesmo trocar, exclua o livro do aparelho antes.` : '';

async function packOf(file: File): Promise<Pack> {
  const book = await openBook(file);
  return { file, title: book.work.title, authors: book.work.authors ?? '', year: book.work.year, pages: book.contents.length, epub: isEpub(book), pdfSize: book.file.size, attachment: book.file.attachment, made: book.made, answered: book.answered };
}
const aboutPack = (p: Pack) => ({ title: p.title, authors: p.authors, year: p.year, pages: p.pages, epub: p.epub, packSize: p.file.size, attachment: p.attachment, made: p.made });
const fresh = (id: string, title: string, pdfSize: number): Shelved => ({ id, title, authors: '', year: 0, pages: 0, pdfSize, packSize: 0, added: new Date().toISOString(), opened: '', place: null, zoom: 1 });

/** Puts a package in its place, and gives to what was done here before what this one has and the old one did not. */
async function keepPack(id: string, pack: Pack) {
  await keepFile(id, 'stacks', local(pack.file), () => {});
  await forgetAnswered(id, pack.answered);
  sendSoon();
  if (pack.attachment !== undefined) await complete(id, completed((await openBook(pack.file)).contents, (await kept(id)).changes));
}

/** Puts files in the library, each package with its PDF: together, or a package alone for a book that is already there. */
async function add(files: File[], say: (text: string) => void): Promise<string[]> {
  const problems: string[] = [];
  const books: { file: File; epub: boolean }[] = [];
  const packs: Pack[] = [];
  let restored = 0;
  for (const file of files) { // by what is in them, as Android may change the names
    say(`Lendo “${file.name}”…`);
    try {
      const start = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
      if (start[0] === 0x1f && start[1] === 0x8b) packs.push(await packOf(file));
      else if (new TextDecoder('latin1').decode(start).includes('%PDF-')) books.push({ file, epub: false });
      else if (start[0] === 0x50 && start[1] === 0x4b && (/\.epub$/i.test(file.name) || new TextDecoder('latin1').decode(start).includes('application/epub+zip'))) books.push({ file, epub: true });
      else if (start[0] === 0x7b) {
        restored += await restore(file);
        sendSoon();
        problems.push(restored ? `Cópia de segurança: ${many(restored, 'destaque, código ou correção recuperado', 'destaques, códigos e correções recuperados')}.` : 'O que há nesta cópia já estava aqui.');
      } else problems.push(`“${file.name}” não é um PDF, um EPUB nem um pacote do Cotejo.`);
    } catch (e) {
      problems.push(`Não consegui ler “${file.name}”: ${said(e)}`);
    }
  }
  const take = ({ file, epub }: { file: File; epub: boolean }) => {
    const i = packs.findIndex((p) => p.epub === epub && p.pdfSize === file.size);
    // A single pair goes together even if the PDF is not the one Cotejo read: the reader warns about it.
    return i >= 0 ? packs.splice(i, 1)[0] : books.length === 1 && packs.length === 1 && packs[0].epub === epub ? packs.splice(0, 1)[0] : null;
  };
  for (const { file: pdf, epub } of books) {
    const pack = take({ file: pdf, epub });
    const title = pack?.title ?? pdf.name.replace(/\.(pdf|epub)$/i, '');
    try {
      const id = await idOf(pdf);
      const old = (await allBooks()).find((b) => b.id === id);
      const why = refused(old, pack);
      if (why) { problems.push(why); continue; }
      if (epub && !pack && !old) { problems.push(`“${title}” é um EPUB, e só abre com o pacote do Cotejo. Escolha os dois juntos.`); continue; }
      const progress = (part: number) => say(`Guardando “${title}”… ${Math.round(part * 100)}%`);
      if (!old) await keepFile(id, epub ? 'epub' : 'pdf', local(pdf), progress);
      if (pack) await keepPack(id, pack);
      await putBook({ ...fresh(id, title, pdf.size), ...old, ...(pack && aboutPack(pack)) });
    } catch (e) {
      problems.push(`Não consegui guardar “${title}”: ${said(e)}.`);
    }
  }
  for (const pack of packs) {
    const book = (await allBooks()).find((b) => b.pdfSize === pack.pdfSize);
    if (!book) { problems.push(`Falta o ${pack.epub ? 'EPUB' : 'PDF'} de “${pack.title}”. Escolha o ${pack.epub ? 'EPUB' : 'PDF'} e o pacote juntos.`); continue; }
    const why = refused(book, pack);
    if (why) { problems.push(why); continue; }
    try {
      await keepPack(book.id, pack);
      await updateBook(book.id, aboutPack(pack));
      problems.push(`Pacote de “${pack.title}” atualizado.`);
    } catch (e) {
      problems.push(`Não consegui guardar o pacote de “${pack.title}”: ${said(e)}.`);
    }
  }
  return problems;
}

/** Brings books from Koofr. The package comes first: it is small, and says whether the book may be here. */
async function download(from: Koofr, wanted: Wanted[], say: (text: string) => void): Promise<string[]> {
  const problems: string[] = [];
  const awake = await navigator.wakeLock?.request('screen').catch(() => null); // Android stops what is being downloaded when the screen goes off
  for (const w of wanted) {
    try {
      say(`Baixando “${w.title}”…`);
      const pack = await packOf(await packageOf(from, w));
      const old = (await allBooks()).find((b) => b.id === w.id);
      const why = refused(old, pack);
      if (why) { problems.push(why); continue; }
      const kind = pack.epub ? 'epub' : 'pdf';
      if (!old) {
        await keepFile(w.id, kind, there(from, w.pdf), (part) => say(`Baixando “${w.title}”… ${Math.round(part * 100)}%`));
        if (await idOf(await fileOf(w.id, kind)) !== w.id) throw new Error(`o ${pack.epub ? 'EPUB' : 'PDF'} não chegou como saiu do computador. Tente de novo.`);
      }
      await keepPack(w.id, pack);
      await putBook({ ...fresh(w.id, pack.title, w.pdf.size), ...(await allBooks()).find((b) => b.id === w.id), ...aboutPack(pack) });
    } catch (e) {
      problems.push(`Não consegui baixar “${w.title}”: ${said(e)}`);
      if (!(await allBooks()).some((b) => b.id === w.id)) for (const kind of ['pdf', 'epub', 'stacks'] as const) await dropFile(w.id, kind); // nothing is left of half a book
    }
  }
  await awake?.release().catch(() => {});
  return problems;
}

/** What was done in a book and is only here. */
interface Pending {
  /** Highlights made here that Zotero does not have, whether or not they may go there. */
  made: number;
  /** All the changes to highlights that go to Zotero, the next time or when the user lets them; without an account that takes them, none. */
  waiting: number;
  /** Those that did not go, and wait for the user to choose. */
  stuck: number;
  /** Corrections of citations that Cotejo has not answered. */
  asked: number;
}
const NOTHING: Pending = { made: 0, waiting: 0, stuck: 0, asked: 0 };
interface Shelf { books: Shelved[]; pending: Map<string, Pending>; /** The corrections of all the books, also of those that left. */ asked: number; order: Order; copied: string; since: number; total: number; used: number; free: number; safe: boolean; /** What the languages to translate take. */ languages: number }

async function look(): Promise<Shelf> {
  const [books, changes, requests, account, order, copied, edits = [], { usage = 0, quota = 0 }, safe, languages] = await Promise.all([allBooks(), allChanges(), allRequests(), setting('account'), setting('order'), setting('copied'), setting('edits'), navigator.storage.estimate(), navigator.storage.persisted(), taken().catch(() => 0)]);
  const pending = new Map(books.map((b) => [b.id, { ...NOTHING }]));
  const goes = new Set(books.filter((b) => b.attachment && account?.writes).map((b) => b.id));
  for (const c of changes) {
    const of = pending.get(c.book);
    if (!of) continue; // the book left, and what was done in it waits for it
    if (c.now && !c.was) of.made++;
    if (isStuck(c)) of.stuck++;
    else if (isWaiting(c) && goes.has(c.book)) of.waiting++;
  }
  const open = requests.filter((r) => !r.withdrawn);
  for (const r of open) { const of = pending.get(r.book); if (of) of.asked++; }
  const done = [...changes, ...requests, ...edits.map((e) => ({ at: new Date(e.at).toISOString() }))];
  return { books, pending, asked: open.length, order: order ?? 'opened', copied: copied ?? '', since: done.filter((c) => c.at > (copied ?? '')).length, total: done.length, used: usage, free: quota - usage, safe, languages };
}

/** Something of a book that waits. The sign says which way it goes. */
const Badge = ({ name, sign, urgent, children }: { name: string; sign: string; urgent?: boolean; children: ReactNode }) =>
  <span data-badge={name} className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 text-xs leading-6 ${urgent ? 'border-[#7f2d2d] bg-[#2a1416] text-[#ffb4b4]' : 'border-line bg-raised'}`}><span aria-hidden className={urgent ? 'font-bold' : 'text-accent'}>{sign}</span>{children}</span>;

function Card({ book: b, pending: { made, waiting, stuck, asked }, news, busy, onOpen, onRemove }: { book: Shelved; pending: Pending; /** Koofr has a package that is newer than the one here. */ news: boolean; busy: boolean; onOpen: () => void; onRemove: () => void }) {
  const read = progressOf(b);
  const percent = read === null ? null : Math.round(read * 100);
  return (
    <li className="card flex items-center gap-2 pr-2" data-book={b.id}>
      <button className="row flex-1 min-w-0 text-left p-3" disabled={busy} onClick={onOpen}>
        <span className="block font-medium break-words">{b.title}</span>
        {(b.authors || b.year > 0) && <span className="block text-sm text-muted break-words">{[b.authors, b.year > 0 && b.year].filter(Boolean).join(', ')}</span>}
        <span className="block text-sm text-muted mt-1"><span className="tag mr-2">{b.epub ? 'EPUB' : 'PDF'}</span>{[
          b.place ? `${b.epub ? 'Parte' : 'Página'} ${b.place.page + 1}${b.pages ? ` de ${b.pages}` : ''}` : 'Ainda não aberto', percent !== null && `${percent}%`, mb(sizeOf(b)), !b.packSize && 'sem o pacote',
          // Where they go to Zotero, those that did not go are said below.
          made > 0 && !waiting && !stuck && many(made, 'destaque feito aqui', 'destaques feitos aqui'),
        ].filter(Boolean).join(' · ')}</span>
        {(waiting > 0 || stuck > 0 || asked > 0 || news) && (
          <span className="flex flex-wrap gap-1.5 mt-2">
            {stuck > 0 && <Badge name="stuck" sign="!" urgent>{many(stuck, 'conflito', 'conflitos')} com o Zotero</Badge>}
            {waiting > 0 && <Badge name="waiting" sign="↑">{many(waiting, 'mudança', 'mudanças')} a enviar ao Zotero</Badge>}
            {asked > 0 && <Badge name="asked" sign="↑">{many(asked, 'correção', 'correções')} para o Cotejo</Badge>}
            {news && <Badge name="news" sign="↓">{b.packSize ? 'Pacote mais novo no Koofr' : 'Pacote no Koofr'}</Badge>}
          </span>
        )}
        {percent !== null && <span className="block h-1 mt-2.5 rounded-full bg-line overflow-hidden" data-read={percent}><span className="block h-full rounded-full bg-accent/70" style={{ width: `${percent}%` }} /></span>}
      </button>
      <button className="btn btn-danger min-h-11" aria-label={`Excluir ${b.title}`} disabled={busy} onClick={onRemove}>Excluir</button>
    </li>
  );
}

/** Chrome offers to install by an event, which has no type yet. */
type Offer = Event & { prompt: () => Promise<unknown> };

export function Library({ problem, update, onOpen }: { problem: string; update: (() => void) | null; onOpen: (book: Shelved) => void }) {
  const [shelf, setShelf] = useState<Shelf | null>(null);
  const [busy, setBusy] = useState('');
  const [said_, setSaid] = useState<string[]>(problem ? [problem] : []);
  const [offer, setOffer] = useState<Offer | null>(null);
  /** What is in Koofr, once it was asked. */
  const [inKoofr, setInKoofr] = useState<Waiting[] | null>(null);
  /** What is searched. The turn empties the field. */
  const [asked, setAsked] = useState({ said: '', turn: 0 });
  const [box, confirm] = useConfirm();
  const refresh = () => look().then(setShelf, (e) => setSaid([`Não consegui abrir a biblioteca: ${said(e)}. Abra o leitor pelo endereço dele, no Chrome.`]));
  const { turn } = useSync();
  useEffect(() => { refresh(); }, [turn]);
  useEffect(() => {
    const offered = (e: Event) => { e.preventDefault(); setOffer(e as Offer); };
    addEventListener('beforeinstallprompt', offered);
    navigator.serviceWorker?.addEventListener('controllerchange', refresh); // from here on it opens without internet
    return () => { removeEventListener('beforeinstallprompt', offered); navigator.serviceWorker?.removeEventListener('controllerchange', refresh); };
  }, []);

  /** One thing at a time, with what it is doing and what went wrong. */
  const run = async (doing: string, what: () => Promise<string[]>) => {
    setBusy(doing);
    setSaid([]);
    try { setSaid(await what()); } catch (e) { setSaid([said(e)]); }
    setBusy('');
    await refresh();
  };
  /** All the books are shown again, or those that come could be hidden by a search. */
  const showAll = () => setAsked(({ turn }) => ({ said: '', turn: turn + 1 }));
  const choose = (files: File[]) => files.length > 0 && run('Lendo…', async () => {
    showAll();
    await navigator.storage.persist(); // or the browser may throw the books away when the tablet is full
    return add(files, setBusy);
  });
  const remove = async (b: Shelved, { made, waiting, stuck }: Pending) => {
    const unsent = waiting + stuck;
    const kept = unsent ? `${many(unsent, 'mudança ainda não foi para o Zotero. Ela continua guardada, mas só vai', 'mudanças ainda não foram para o Zotero. Elas continuam guardadas, mas só vão')} se você adicionar o livro de novo.`
      : made ? `${many(made, 'destaque feito aqui continua guardado, e volta', 'destaques feitos aqui continuam guardados, e voltam')} se você adicionar o livro de novo.` : '';
    if (await confirm({ title: `Excluir “${b.title}” do aparelho?`, said: [`Isto libera ${mb(sizeOf(b))}. No Zotero e no Cotejo, nada muda.`, ...(kept ? [kept] : [])], yes: 'Excluir do aparelho', danger: true })) run('Excluindo…', async () => { await removeBook(b.id); return []; });
  };
  const forgetLanguages = async () => {
    if (await confirm({ title: 'Apagar os idiomas baixados?', said: [`Isto libera ${mb(shelf!.languages)}. Para traduzir de novo, será preciso baixá-los outra vez.`], yes: 'Apagar os idiomas', danger: true })) run('Apagando…', async () => { await forget(); return []; });
  };
  const copy = () => run('Preparando a cópia…', async () => {
    const file = await safetyCopy();
    const url = URL.createObjectURL(file);
    Object.assign(document.createElement('a'), { href: url, download: file.name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    await setSetting('copied', new Date().toISOString());
    return [`A cópia foi para os downloads do aparelho: ${file.name}`];
  });

  const news = useMemo(() => new Set(newer(inKoofr ?? [], shelf?.books ?? []).filter((w) => !w.whole).map((w) => w.id)), [inKoofr, shelf]);
  const crowded = !!shelf && shelf.books.length >= MANY;
  const shown = useMemo(() => (shelf ? arrange(shelf.books, crowded ? asked.said : '', crowded ? shelf.order : 'opened') : []), [shelf, asked.said]);
  const sort = (order: Order) => { setShelf({ ...shelf!, order }); setSetting('order', order).catch(() => {}); };

  return (
    <main className="min-h-dvh p-4 max-w-3xl mx-auto space-y-4 text-base [&_.btn]:!text-sm [&_.btn]:!px-4 [&_.btn]:!py-2.5">
      <header className="flex flex-wrap items-center gap-2">
        <h1 className="title !text-xl">Biblioteca</h1>
        <span className="flex-1 min-w-32 pl-2"><Connection /></span>
        {offer && <button className="btn" onClick={() => { offer.prompt(); setOffer(null); }}>Instalar no aparelho</button>}
        <label className={`btn btn-primary cursor-pointer ${busy ? 'opacity-50 pointer-events-none' : ''}`}>Adicionar livros
          <input type="file" multiple className="sr-only" disabled={!!busy} onChange={(e) => { choose([...e.target.files!]); e.target.value = ''; }} />
        </label>
      </header>
      {update && <p className="card p-3 flex items-center gap-3 text-sm"><span className="flex-1">Há uma versão nova do leitor. Seus livros e destaques ficam como estão.</span><button className="btn" disabled={!!busy} onClick={update}>Atualizar</button></p>}
      {busy && <p className="card p-3 text-sm" role="status">{busy} Não feche o leitor.</p>}
      {said_.map((s, i) => <p key={i} className="card p-3 text-sm break-words" role="alert">{s}</p>)}
      {shelf && !shelf.books.length && !busy && <p className="text-muted">Escolha o PDF ou EPUB e o pacote <b>.stacks</b> de cada livro; pode ser vários de uma vez. Eles são copiados para o leitor, e não saem do aparelho. Sem o pacote, um PDF abre sem as citações, e não há como destacar.</p>}
      {crowded && (
        <div className="flex flex-wrap gap-2" role="search" data-said={asked.said}>
          <div className="flex-1 min-w-60"><Field key={asked.turn} name="Buscar por título ou autor" value={asked.said} onSay={(said) => setAsked((a) => ({ ...a, said }))} /></div>
          <select className="field !text-sm !w-auto h-11" aria-label="Ordem dos livros" value={shelf.order} onChange={(e) => sort(e.target.value as Order)}>{ORDERS.map(([o, name]) => <option key={o} value={o}>{name}</option>)}</select>
        </div>
      )}
      {crowded && !shown.length && <p className="text-muted" aria-live="polite">Nenhum livro com “{asked.said.trim()}” no título ou no autor.</p>}
      <ul className="space-y-2">
        {shown.map((b) => { const pending = shelf!.pending.get(b.id)!; return <Card key={b.id} book={b} pending={pending} news={news.has(b.id)} busy={!!busy} onOpen={() => onOpen(b)} onRemove={() => remove(b, pending)} />; })}
      </ul>
      {shelf && <Downloads books={shelf.books} there={inKoofr} onThere={setInKoofr} busy={!!busy} mb={mb} onDownload={(from, wanted) => run('Baixando…', async () => { showAll(); await navigator.storage.persist(); return download(from, wanted, setBusy); })} />}
      {shelf && shelf.asked > 0 && <section className="card p-3" aria-label="Correções"><Asked count={shelf.asked} copy="a cópia de segurança, abaixo," /></section>}
      {shelf && shelf.books.length > 0 && <div className="card p-3"><Zotero /></div>}
      {shelf && shelf.total > 0 && (
        <section className="card p-3 flex flex-wrap items-center gap-3 text-sm">
          <p className="flex-1 min-w-60">
            <b>Cópia de segurança dos destaques, dos códigos e das correções.</b> O que ainda não foi para o Zotero ou para o Cotejo só existe neste aparelho. {shelf.copied ? `Última cópia em ${new Date(shelf.copied).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}; ${shelf.since ? `${many(shelf.since, 'mudança', 'mudanças')} desde então` : 'nada mudou desde então'}.` : 'Você ainda não fez nenhuma.'}
            <span className="block text-muted">Para recuperar, adicione o arquivo da cópia como se fosse um livro.</span>
          </p>
          <button className="btn" disabled={!!busy} onClick={copy}>Fazer uma cópia</button>
        </section>
      )}
      {shelf && (
        <footer className="text-xs text-muted space-y-1">
          <p>{mb(shelf.used)} usados; {mb(shelf.free)} disponíveis para o leitor.</p>
          {shelf.languages > 0 && <p className="flex flex-wrap items-center gap-2">Os idiomas para traduzir ocupam {mb(shelf.languages)}. <button className="btn" disabled={!!busy} onClick={forgetLanguages}>Apagar os idiomas</button></p>}
          {shelf.books.length > 0 && !shelf.safe && <p>O Android pode apagar os livros e os destaques se faltar espaço. Instale o leitor no aparelho para que isso não aconteça.</p>}
          <p>{navigator.serviceWorker?.controller ? 'Pronto para abrir sem internet' : 'Ainda não abre sem internet: espere um pouco, com internet'} · versão {document.documentElement.dataset.version}</p>
        </footer>
      )}
      {box}
    </main>
  );
}
