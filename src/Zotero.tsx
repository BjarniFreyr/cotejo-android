import { ReactNode, useEffect, useState } from 'react';
import { useConfirm } from './Confirm';
import { useOnline } from './Connection';
import { many, number, tr, trn, when } from './lang';
import { said } from './Library';
import { UNITS, merge } from './states';
import { Account, Change, Saved, Shelved, allBooks, allChanges, decide, isStuck, isWaiting, keptCodes, setSetting, setting } from './store';
import { connect, sync, syncSoon, tell, useSync } from './sync';

const settle = async (c: Change, what: Parameters<typeof decide>[1]) => { await decide(c, what); tell(c.book); syncSoon(); };

function Version({ title, state, other, button, onChoose }: { title: string; state: Saved | null; other: Saved | null; button: string; onChoose: () => void }) {
  return (
    <div className="flex-1 min-w-56 space-y-2 border border-line rounded p-3">
      <p className="text-xs text-muted">{title}</p>
      {!state ? <p>{tr`Excluído.`}</p> : (
        <>
          {(!other || other.text !== state.text) && <p className="quote break-words">{state.text}</p>}
          <p className="flex items-center gap-2 break-words"><span className="w-4 h-4 rounded-full shrink-0" style={{ background: state.color }} />{state.kind === 'underline' ? tr`Sublinhado##tipo` : tr`Destaque`}</p>
          <p className="whitespace-pre-line break-words">{state.comment || <span className="text-muted">{tr`Sem comentário`}</span>}</p>
        </>
      )}
      <button className="btn !py-2.5 !text-sm" onClick={onChoose}>{button}</button>
    </div>
  );
}

/** A change that did not go: both sides changed the highlight, or Zotero refused it. Nothing is lost until the user decides. */
export function Stuck({ change: c, title }: { change: Change; title?: string }) {
  const [problem, setProblem] = useState('');
  const go = (what: Parameters<typeof decide>[1]) => settle(c, what).catch((e) => setProblem(said(e)));
  const [box, confirm] = useConfirm();
  const drop = async () => {
    if (await confirm(c.was ? { title: tr`Deixar o destaque como está no Zotero?`, said: [tr`O que você mudou nele aqui se perde.`], yes: tr`Deixar como está lá`, danger: true }
      : { title: tr`Excluir este destaque?`, said: [tr`Ele só existe neste aparelho.`], yes: tr`Excluir`, danger: true })) go('drop');
  };
  const theirs = c.theirs ?? null;
  const units = c.now && theirs ? merge(c.was ?? theirs, c.now, theirs)[1].map((u) => UNITS[u]) : [];
  return (
    <section className="space-y-2 text-sm" data-stuck>
      {title && <p className="text-xs text-muted break-words">{title}</p>}
      <p className="quote break-words line-clamp-3">{(c.now ?? c.was ?? theirs)?.text}</p>
      {c.theirs !== undefined ? (
        <>
          <p>{!c.now ? tr`Você excluiu este destaque aqui, e ele mudou no Zotero.` : !theirs ? tr`Você mudou este destaque aqui, e ele foi excluído no Zotero.` : units.length ? tr`Aqui e no Zotero, mudou ${units.join(tr` e `)}.` : tr`Este destaque está diferente aqui e no Zotero.`} {tr`Com qual você quer ficar?`}</p>
          <div className="flex flex-wrap gap-2">
            <Version title={tr`Aqui`} state={c.now} other={theirs} button={tr`Ficar com o daqui`} onChoose={() => go('mine')} />
            <Version title={tr`No Zotero`} state={theirs} other={c.now} button={tr`Ficar com o do Zotero`} onChoose={() => go('theirs')} />
          </div>
          {!!(c.now?.tags.length || theirs?.tags.length) && <p className="text-xs text-muted">{tr`Os códigos dos dois ficam, qualquer que seja a escolha.`}</p>}
        </>
      ) : (
        <>
          <p className="break-words">{tr`O Zotero recusou esta mudança: ${c.problem}`}</p>
          <div className="flex flex-wrap gap-2">
            <button className="btn !py-2.5 !text-sm" onClick={() => go('again')}>{tr`Tentar de novo`}</button>
            <button className="btn btn-danger !py-2.5 !text-sm" onClick={drop}>{c.was ? tr`Deixar como está lá` : tr`Excluir o destaque`}</button>
          </div>
        </>
      )}
      {problem && <p className="error" role="alert">{problem}</p>}
      {box}
    </section>
  );
}

interface Kept { account: Account | undefined; changes: Change[]; books: Shelved[]; /** The key does not read the note with the colours and memos of the codes. */ hidden: boolean; /** How many changes to the codes themselves wait to be sent. */ edits: number }

/** What is kept of every book or, with `book`, of that one, each time that it changes. */
function useKept(book: string | undefined, onProblem: (problem: string) => void): [kept: Kept | null, load: () => Promise<void>] {
  const { turn } = useSync();
  const [kept, setKept] = useState<Kept | null>(null);
  const load = async () => {
    const [account, changes, books, codebook] = await Promise.all([setting('account'), allChanges(), allBooks(), keptCodes()]);
    const mine = (id: string) => !book || id === book;
    setKept({ account, changes: changes.filter((c) => mine(c.book)), books: books.filter((b) => mine(b.id)), hidden: !!codebook.book?.hidden, edits: codebook.edits.length });
  };
  useEffect(() => { load().catch((e) => onProblem(said(e))); }, [turn]);
  return [kept, load];
}

/** What the user has to choose, one after the other. In the library it is of every book, and there only when there is any. */
export function Conflicts({ book }: { book?: string }) {
  const [kept] = useKept(book, () => {});
  const stuck = kept?.changes.filter(isStuck) ?? [];
  if (!stuck.length) return null;
  const all = stuck.map((c) => <Stuck key={`${c.book}/${c.key}`} change={c} title={book ? undefined : kept!.books.find((b) => b.id === c.book)?.title ?? tr`Livro que não está mais aqui`} />);
  return book ? all : <section className="card p-3 space-y-4" aria-label={tr`Conflitos com o Zotero`}><h2 className="title">{tr`Conflitos com o Zotero`}</h2>{all}</section>;
}

/** When it was last synchronised, what waits to be sent and what did not go well, with the button to do it now and those that come after it. */
function Syncing({ book, children }: { book?: string; children?: ReactNode }) {
  const status = useSync();
  const online = useOnline();
  const [problem, setProblem] = useState('');
  const [kept] = useKept(book, setProblem);
  if (!kept?.account) return null;
  const { changes, books, hidden, edits } = kept;
  const waiting = changes.filter(isWaiting);
  const old = books.filter((b) => b.packSize > 0 && b.attachment === undefined);
  const outside = books.filter((b) => b.attachment === '');
  const missing = books.filter((b) => b.attachment && b.zotero?.missing);
  const last = books.map((b) => b.zotero?.at ?? '').sort().at(-1);
  const names = (list: Shelved[]) => list.map((b) => `“${b.title}”`).join(', ');
  return (
    <>
      <p>{last ? tr`Sincronizado em ${when(last)}.` : tr`Ainda não sincronizado.`} {waiting.length > 0 && many(waiting.length, tr`mudança espera o envio.`, tr`mudanças esperam o envio.`)} {edits > 0 && many(edits, tr`mudança nos códigos espera o envio.`, tr`mudanças nos códigos esperam o envio.`)}</p>
      {!online ? <p className="text-muted" data-offline>{tr`Sem internet. O que você fizer fica guardado aqui, e a sincronização continua sozinha quando ela voltar.`}</p>
        : status.trouble && <p className="error" role="alert">{status.trouble}</p>}
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-primary" disabled={status.busy} onClick={() => { sync(true).catch((e) => setProblem(said(e))); }}>{status.busy ? tr`Sincronizando…` : tr`Sincronizar agora`}</button>
        {children}
      </div>
      {hidden && <p>{trn`As cores e os memos dos códigos não vieram: esta chave não lê notas. Em ${<b className="select-text">zotero.org/settings/keys</b>}, edite a chave, marque “Allow notes access” e sincronize de novo aqui.`}</p>}
      {missing.length > 0 && <p>{tr`${names(missing)}: o PDF não está na biblioteca desta conta. Se é a conta certa, sincronize o Zotero do computador.`}</p>}
      {old.length > 0 && <p>{tr`${names(old)}: o pacote é antigo e não diz onde o livro está no Zotero. Gere-o de novo no computador e adicione-o aqui; seus destaques ficam.`}</p>}
      {outside.length > 0 && <p>{tr`${names(outside)}: não veio do Zotero, e os destaques ficam só neste aparelho.`}</p>}
      {problem && <p className="error" role="alert">{problem}</p>}
    </>
  );
}

/** The synchronising of every book, in the library, once there is an account. */
export function Synced() {
  const [kept] = useKept(undefined, () => {});
  if (!kept?.account) return null;
  return <section className="card p-3 space-y-3 text-sm" aria-label="Zotero"><h2 className="title">Zotero</h2><Syncing /></section>;
}

/** The account, and whether what is done here is sent. In the settings that is all; in the reader come too the synchronising of the book that is open, and what there is to choose of it. */
export function Zotero({ book }: { book?: string }) {
  const status = useSync();
  const [box, confirm] = useConfirm();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [kept, load] = useKept(book, setProblem);
  if (!kept) return null;
  const { account, changes, edits } = kept;

  const run = async (what: () => Promise<unknown>) => {
    setBusy(true);
    setProblem('');
    try { await what(); tell(''); await load(); } catch (e) { setProblem(said(e)); }
    setBusy(false);
  };
  const waiting = changes.filter(isWaiting);
  const send = async (sending: boolean) => {
    if (sending && !(await confirm({
      title: tr`Enviar ao Zotero?`, yes: tr`Enviar`,
      said: [
        tr`O que você destacar aqui é gravado na biblioteca de “${account!.name}”.`,
        ...(waiting.length ? [waiting.length === 1 ? tr`Há 1 mudança esperando.` : tr`Há ${number(waiting.length)} mudanças esperando.`] : []),
        ...(edits ? [edits === 1 ? tr`Há 1 mudança nos códigos, que vale para toda a biblioteca, e não só para os livros daqui.` : tr`Há ${number(edits)} mudanças nos códigos, que valem para toda a biblioteca, e não só para os livros daqui.`] : []),
      ],
    }))) return;
    run(async () => { await setSetting('account', { ...account!, sending }); if (sending) sync(true).catch(() => {}); });
  };

  const leave = async () => {
    const left = many(waiting.length, tr`mudança ainda não foi enviada, e espera aqui até você conectar de novo.`, tr`mudanças ainda não foram enviadas, e esperam aqui até você conectar de novo.`);
    const codes = many(edits, tr`mudança nos códigos espera aqui, para esta mesma conta.`, tr`mudanças nos códigos esperam aqui, para esta mesma conta.`);
    if (await confirm({ title: tr`Desconectar a conta?`, said: [tr`A chave é apagada deste aparelho. Os destaques ficam.`, ...(waiting.length ? [left] : []), ...(edits ? [codes] : [])], yes: tr`Desconectar`, danger: true })) run(() => setSetting('account', undefined));
  };

  const out = <button className="btn" disabled={busy || status.busy} onClick={leave}>{tr`Desconectar`}</button>;
  return (
    <section className="space-y-3 text-sm [&_.btn]:!text-sm [&_.btn]:!px-4 [&_.btn]:!py-2.5" aria-label="Zotero">
      <h2 className="title">Zotero</h2>
      {!account ? (
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); run(async () => { await connect(typed); setTyped(''); sync(true).catch(() => {}); }); }}>
          <p>{trn`Conecte a sua conta do zotero.org para trazer os destaques de lá e enviar os daqui. Crie uma chave em ${<b className="select-text">zotero.org/settings/keys/new</b>}, com permissão para ler e gravar na biblioteca e para ler as notas, onde estão as cores e os memos dos códigos. Ela fica só neste aparelho.`}</p>
          <div className="flex gap-2">
            <input className="field !text-base flex-1 min-w-0" type="password" autoComplete="off" aria-label={tr`Chave do Zotero`} placeholder={tr`Chave do Zotero`} value={typed} onChange={(e) => setTyped(e.target.value)} />
            <button className="btn btn-primary" disabled={busy || !typed.trim()}>{busy ? tr`Conectando…` : tr`Conectar`}</button>
          </div>
        </form>
      ) : (
        <>
          <p>{trn`Conta ${<b>{account.name}</b>}.`}{!book && <> {tr`O botão para sincronizar está na biblioteca.`}</>}</p>
          {account.writes ? (
            <label className="flex items-center gap-3 min-h-10">
              <input type="checkbox" className="w-5 h-5" checked={account.sending} disabled={busy} onChange={(e) => send(e.target.checked)} />
              <span>{tr`Enviar ao Zotero o que eu fizer aqui`}</span>
            </label>
          ) : <p className="text-muted">{tr`Esta chave só lê: os destaques vêm do Zotero, e os daqui não vão para lá.`}</p>}
          {book ? <Syncing book={book}>{out}</Syncing> : out}
        </>
      )}
      {problem && <p className="error" role="alert">{problem}</p>}
      {book && <Conflicts book={book} />}
      {box}
    </section>
  );
}
