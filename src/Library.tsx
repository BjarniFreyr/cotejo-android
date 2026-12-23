import { useEffect, useState } from 'react';
import { isEpub, openBook } from './book';
import { completed } from './marks';
import { Downloads, Wanted } from './Downloads';
import { Asked } from './Correct';
import { Koofr, packageOf, sendSoon, there } from './koofr';
import { Zotero } from './Zotero';
import { useSync } from './sync';
import { Shelved, allBooks, allChanges, allRequests, complete, dropFile, fileOf, forgetAnswered, idOf, keepFile, kept, local, putBook, removeBook, restore, safetyCopy, setSetting, setting, updateBook } from './store';

const mb = (bytes: number) => (bytes < 2 ** 30 ? `${(bytes / 2 ** 20).toFixed(1).replace('.', ',')} MB` : `${(bytes / 2 ** 30).toFixed(1).replace('.', ',')} GB`);
const many = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;
export const said = (e: unknown) => (e instanceof DOMException && e.name === 'QuotaExceededError' ? 'não há espaço no tablet' : e instanceof Error ? e.message : String(e));

interface Pack { file: File; title: string; authors: string; year: number; pages: number; epub: boolean; pdfSize: number; attachment?: string; made?: string; answered?: string[] }

/** Why a package cannot take the place of the one of a book that is here. */
const refused = (old: Shelved | undefined, pack: Pack | null) =>
  !pack || old?.attachment === undefined ? '' : pack.attachment === undefined ? `O pacote de “${pack.title}” é mais antigo que o que já está aqui. Gere-o de novo no computador.`
    // Its highlights went to one library, and would seem to be lost in another.
    : old.attachment && old.attachment !== pack.attachment ? `“${pack.title}” está ligado a outro ${pack.epub ? 'EPUB' : 'PDF'} do Zotero, talvez de outra biblioteca. Se quiser mesmo trocar, exclua o livro do tablet antes.` : '';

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
        problems.push(restored ? `Cópia de segurança: ${many(restored, 'destaque ou correção recuperado', 'destaques e correções recuperados')}.` : 'O que há nesta cópia já estava aqui.');
      } else problems.push(`“${file.name}” não é um PDF, um EPUB nem um pacote do Stacks.`);
    } catch (e) {
      problems.push(`Não consegui ler “${file.name}”: ${said(e)}`);
    }
  }
  const take = ({ file, epub }: { file: File; epub: boolean }) => {
    const i = packs.findIndex((p) => p.epub === epub && p.pdfSize === file.size);
    // A single pair goes together even if the PDF is not the one Stacks read: the reader warns about it.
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
      if (epub && !pack && !old) { problems.push(`“${title}” é um EPUB, e só abre com o pacote do Stacks. Escolha os dois juntos.`); continue; }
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

interface Shelf { books: Shelved[]; marks: Map<string, number>; /** Corrections of citations that Stacks has not answered. */ asked: number; copied: string; since: number; total: number; used: number; free: number; safe: boolean }

async function look(): Promise<Shelf> {
  const [books, changes, requests, copied, { usage = 0, quota = 0 }, safe] = await Promise.all([allBooks(), allChanges(), allRequests(), setting('copied'), navigator.storage.estimate(), navigator.storage.persisted()]);
  const marks = new Map<string, number>();
  for (const c of changes) if (c.now && !c.was) marks.set(c.book, (marks.get(c.book) ?? 0) + 1);
  const last = (b: Shelved) => b.opened || b.added;
  books.sort((a, b) => (last(a) < last(b) ? 1 : -1));
  const done = [...changes, ...requests];
  return { books, marks, asked: requests.filter((r) => !r.withdrawn).length, copied: copied ?? '', since: done.filter((c) => c.at > (copied ?? '')).length, total: done.length, used: usage, free: quota - usage, safe };
}

/** Chrome offers to install by an event, which has no type yet. */
type Offer = Event & { prompt: () => Promise<unknown> };

export function Library({ problem, update, onOpen }: { problem: string; update: (() => void) | null; onOpen: (book: Shelved) => void }) {
  const [shelf, setShelf] = useState<Shelf | null>(null);
  const [busy, setBusy] = useState('');
  const [said_, setSaid] = useState<string[]>(problem ? [problem] : []);
  const [offer, setOffer] = useState<Offer | null>(null);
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
  const choose = (files: File[]) => files.length > 0 && run('Lendo…', async () => {
    await navigator.storage.persist(); // or the browser may throw the books away when the tablet is full
    return add(files, setBusy);
  });
  const remove = (b: Shelved, marks: number) => {
    const kept = marks ? ` ${many(marks, 'destaque feito aqui continua guardado, e volta', 'destaques feitos aqui continuam guardados, e voltam')} se você adicionar o livro de novo.` : '';
    if (confirm(`Excluir “${b.title}” do tablet?${kept}`)) run('Excluindo…', async () => { await removeBook(b.id); return []; });
  };
  const copy = () => run('Preparando a cópia…', async () => {
    const file = await safetyCopy();
    const url = URL.createObjectURL(file);
    Object.assign(document.createElement('a'), { href: url, download: file.name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    await setSetting('copied', new Date().toISOString());
    return [`A cópia foi para os downloads do tablet: ${file.name}`];
  });

  return (
    <main className="min-h-dvh p-4 max-w-3xl mx-auto space-y-4 text-base [&_.btn]:!text-sm [&_.btn]:!px-4 [&_.btn]:!py-2.5">
      <header className="flex flex-wrap items-center gap-2">
        <h1 className="title !text-xl flex-1">Biblioteca</h1>
        {offer && <button className="btn" onClick={() => { offer.prompt(); setOffer(null); }}>Instalar no tablet</button>}
        <label className={`btn btn-primary cursor-pointer ${busy ? 'opacity-50 pointer-events-none' : ''}`}>Adicionar livros
          <input type="file" multiple className="sr-only" disabled={!!busy} onChange={(e) => { choose([...e.target.files!]); e.target.value = ''; }} />
        </label>
      </header>
      {update && <p className="card p-3 flex items-center gap-3 text-sm"><span className="flex-1">Há uma versão nova do leitor. Seus livros e destaques ficam como estão.</span><button className="btn" disabled={!!busy} onClick={update}>Atualizar</button></p>}
      {busy && <p className="card p-3 text-sm" role="status">{busy} Não feche o leitor.</p>}
      {said_.map((s, i) => <p key={i} className="card p-3 text-sm break-words" role="alert">{s}</p>)}
      {shelf && !shelf.books.length && !busy && <p className="text-muted">Escolha o PDF ou EPUB e o pacote <b>.stacks</b> de cada livro; pode ser vários de uma vez. Eles são copiados para o leitor, e não saem do tablet. Sem o pacote, um PDF abre sem as citações, e não há como destacar.</p>}
      <ul className="space-y-2">
        {shelf?.books.map((b) => {
          const marks = shelf.marks.get(b.id) ?? 0;
          return (
            <li key={b.id} className="card flex items-center gap-2 pr-2">
              <button className="row flex-1 min-w-0 text-left p-3" disabled={!!busy} onClick={() => onOpen(b)}>
                <span className="block font-medium break-words">{b.title}</span>
                {(b.authors || b.year > 0) && <span className="block text-sm text-muted break-words">{[b.authors, b.year > 0 && b.year].filter(Boolean).join(', ')}</span>}
                <span className="block text-sm text-muted">{[
                  b.place ? `${b.epub ? 'Parte' : 'Página'} ${b.place.page + 1}${b.pages ? ` de ${b.pages}` : ''}` : 'Ainda não aberto',
                  marks > 0 && many(marks, 'destaque feito aqui', 'destaques feitos aqui'), mb(b.pdfSize + b.packSize), !b.packSize && 'sem o pacote',
                ].filter(Boolean).join(' · ')}</span>
              </button>
              <button className="btn btn-danger" aria-label={`Excluir ${b.title}`} disabled={!!busy} onClick={() => remove(b, marks)}>Excluir</button>
            </li>
          );
        })}
      </ul>
      {shelf && <Downloads books={shelf.books} busy={!!busy} mb={mb} onDownload={(from, wanted) => run('Baixando…', async () => { await navigator.storage.persist(); return download(from, wanted, setBusy); })} />}
      {shelf && shelf.asked > 0 && <section className="card p-3" aria-label="Correções"><Asked count={shelf.asked} copy="a cópia de segurança, abaixo," /></section>}
      {shelf && shelf.books.length > 0 && <div className="card p-3"><Zotero /></div>}
      {shelf && shelf.total > 0 && (
        <section className="card p-3 flex flex-wrap items-center gap-3 text-sm">
          <p className="flex-1 min-w-60">
            <b>Cópia de segurança dos destaques e das correções.</b> O que ainda não foi para o Zotero ou para o Stacks só existe neste tablet. {shelf.copied ? `Última cópia em ${new Date(shelf.copied).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}; ${shelf.since ? `${many(shelf.since, 'mudança', 'mudanças')} desde então` : 'nada mudou desde então'}.` : 'Você ainda não fez nenhuma.'}
            <span className="block text-muted">Para recuperar, adicione o arquivo da cópia como se fosse um livro.</span>
          </p>
          <button className="btn" disabled={!!busy} onClick={copy}>Fazer uma cópia</button>
        </section>
      )}
      {shelf && (
        <footer className="text-xs text-muted space-y-1">
          <p>{mb(shelf.used)} usados; {mb(shelf.free)} disponíveis para o leitor.</p>
          {shelf.books.length > 0 && !shelf.safe && <p>O Android pode apagar os livros e os destaques se faltar espaço. Instale o leitor no tablet para que isso não aconteça.</p>}
          <p>{navigator.serviceWorker?.controller ? 'Pronto para abrir sem internet' : 'Ainda não abre sem internet: espere um pouco, com internet'} · versão {document.documentElement.dataset.version}</p>
        </footer>
      )}
    </main>
  );
}
