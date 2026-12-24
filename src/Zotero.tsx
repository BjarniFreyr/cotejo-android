import { useEffect, useState } from 'react';
import { useConfirm } from './Confirm';
import { useOnline } from './Connection';
import { said } from './Library';
import { UNITS, merge } from './states';
import { Account, Change, Saved, Shelved, allBooks, allChanges, decide, isStuck, isWaiting, keptCodes, setSetting, setting } from './store';
import { connect, sync, syncSoon, tell, useSync } from './sync';

const when = (at: string) => new Date(at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

const settle = async (c: Change, what: Parameters<typeof decide>[1]) => { await decide(c, what); tell(c.book); syncSoon(); };

function Version({ title, state, other, button, onChoose }: { title: string; state: Saved | null; other: Saved | null; button: string; onChoose: () => void }) {
  return (
    <div className="flex-1 min-w-56 space-y-2 border border-line rounded p-3">
      <p className="text-xs text-muted">{title}</p>
      {!state ? <p>Excluído.</p> : (
        <>
          {(!other || other.text !== state.text) && <p className="quote break-words">{state.text}</p>}
          <p className="flex items-center gap-2 break-words"><span className="w-4 h-4 rounded-full shrink-0" style={{ background: state.color }} />{state.kind === 'underline' ? 'Sublinhado' : 'Destaque'}</p>
          <p className="whitespace-pre-line break-words">{state.comment || <span className="text-muted">Sem comentário</span>}</p>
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
    if (await confirm(c.was ? { title: 'Deixar o destaque como está no Zotero?', said: ['O que você mudou nele aqui se perde.'], yes: 'Deixar como está lá', danger: true }
      : { title: 'Excluir este destaque?', said: ['Ele só existe neste aparelho.'], yes: 'Excluir', danger: true })) go('drop');
  };
  const theirs = c.theirs ?? null;
  const units = c.now && theirs ? merge(c.was ?? theirs, c.now, theirs)[1].map((u) => UNITS[u]) : [];
  return (
    <section className="space-y-2 text-sm" data-stuck>
      {title && <p className="text-xs text-muted break-words">{title}</p>}
      <p className="quote break-words line-clamp-3">{(c.now ?? c.was ?? theirs)?.text}</p>
      {c.theirs !== undefined ? (
        <>
          <p>{!c.now ? 'Você excluiu este destaque aqui, e ele mudou no Zotero.' : !theirs ? 'Você mudou este destaque aqui, e ele foi excluído no Zotero.' : units.length ? `Aqui e no Zotero, mudou ${units.join(' e ')}.` : 'Este destaque está diferente aqui e no Zotero.'} Com qual você quer ficar?</p>
          <div className="flex flex-wrap gap-2">
            <Version title="Aqui" state={c.now} other={theirs} button="Ficar com o daqui" onChoose={() => go('mine')} />
            <Version title="No Zotero" state={theirs} other={c.now} button="Ficar com o do Zotero" onChoose={() => go('theirs')} />
          </div>
          {!!(c.now?.tags.length || theirs?.tags.length) && <p className="text-xs text-muted">Os códigos dos dois ficam, qualquer que seja a escolha.</p>}
        </>
      ) : (
        <>
          <p className="break-words">O Zotero recusou esta mudança: {c.problem}</p>
          <div className="flex flex-wrap gap-2">
            <button className="btn !py-2.5 !text-sm" onClick={() => go('again')}>Tentar de novo</button>
            <button className="btn btn-danger !py-2.5 !text-sm" onClick={drop}>{c.was ? 'Deixar como está lá' : 'Excluir o destaque'}</button>
          </div>
        </>
      )}
      {problem && <p className="error" role="alert">{problem}</p>}
      {box}
    </section>
  );
}

interface Kept { account: Account | undefined; changes: Change[]; books: Shelved[]; /** The key does not read the note with the colours and memos of the codes. */ hidden: boolean; /** How many changes to the codes themselves wait to be sent. */ edits: number }

/** The account, what waits to be sent, and what the user has to choose. In the library, of every book; in the reader, of the one that is open. */
export function Zotero({ book }: { book?: string }) {
  const status = useSync();
  const online = useOnline();
  const [box, confirm] = useConfirm();
  const [kept, setKept] = useState<Kept | null>(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const load = async () => {
    const [account, changes, books, codebook] = await Promise.all([setting('account'), allChanges(), allBooks(), keptCodes()]);
    const mine = (id: string) => !book || id === book;
    setKept({ account, changes: changes.filter((c) => mine(c.book)), books: books.filter((b) => mine(b.id)), hidden: !!codebook.book?.hidden, edits: codebook.edits.length });
  };
  useEffect(() => { load().catch((e) => setProblem(said(e))); }, [status.turn]);
  if (!kept) return null;
  const { account, changes, books, hidden, edits } = kept;

  const run = async (what: () => Promise<unknown>) => {
    setBusy(true);
    setProblem('');
    try { await what(); tell(''); await load(); } catch (e) { setProblem(said(e)); }
    setBusy(false);
  };
  const waiting = changes.filter(isWaiting);
  const codes = edits === 1 ? '1 mudança nos códigos espera' : `${edits} mudanças nos códigos esperam`;
  const stuck = changes.filter(isStuck);
  const old = books.filter((b) => b.packSize > 0 && b.attachment === undefined);
  const outside = books.filter((b) => b.attachment === '');
  const missing = books.filter((b) => b.attachment && b.zotero?.missing);
  const last = books.map((b) => b.zotero?.at ?? '').sort().at(-1);
  const names = (list: Shelved[]) => list.map((b) => `“${b.title}”`).join(', ');
  const send = async (sending: boolean) => {
    if (sending && !(await confirm({
      title: 'Enviar ao Zotero?', yes: 'Enviar',
      said: [`O que você destacar aqui é gravado na biblioteca de “${account!.name}”.`, ...(waiting.length ? [waiting.length === 1 ? 'Há 1 mudança esperando.' : `Há ${waiting.length} mudanças esperando.`] : []), ...(edits ? [`${edits === 1 ? 'Há 1 mudança nos códigos' : `Há ${edits} mudanças nos códigos`}, que vale para toda a biblioteca, e não só para os livros daqui.`] : [])],
    }))) return;
    run(async () => { await setSetting('account', { ...account!, sending }); if (sending) sync(true).catch(() => {}); });
  };

  const leave = async () => {
    const left = waiting.length === 1 ? '1 mudança ainda não foi enviada, e espera aqui até você conectar de novo.' : `${waiting.length} mudanças ainda não foram enviadas, e esperam aqui até você conectar de novo.`;
    if (await confirm({ title: 'Desconectar a conta?', said: ['A chave é apagada deste aparelho. Os destaques ficam.', ...(waiting.length ? [left] : []), ...(edits ? [`${codes} aqui, para esta mesma conta.`] : [])], yes: 'Desconectar', danger: true })) run(() => setSetting('account', undefined));
  };

  return (
    <section className="space-y-3 text-sm [&_.btn]:!text-sm [&_.btn]:!px-4 [&_.btn]:!py-2.5" aria-label="Zotero">
      <h2 className="title">Zotero</h2>
      {!account ? (
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); run(async () => { await connect(typed); setTyped(''); sync(true).catch(() => {}); }); }}>
          <p>Conecte a sua conta do zotero.org para trazer os destaques de lá e enviar os daqui. Crie uma chave em <b className="select-text">zotero.org/settings/keys/new</b>, com permissão para ler e gravar na biblioteca e para ler as notas, onde estão as cores e os memos dos códigos. Ela fica só neste aparelho.</p>
          <div className="flex gap-2">
            <input className="field !text-base flex-1 min-w-0" type="password" autoComplete="off" aria-label="Chave do Zotero" placeholder="Chave do Zotero" value={typed} onChange={(e) => setTyped(e.target.value)} />
            <button className="btn btn-primary" disabled={busy || !typed.trim()}>{busy ? 'Conectando…' : 'Conectar'}</button>
          </div>
        </form>
      ) : (
        <>
          <p>Conta <b>{account.name}</b>. {last ? `Sincronizado em ${when(last)}.` : 'Ainda não sincronizado.'} {waiting.length > 0 && (waiting.length === 1 ? '1 mudança espera o envio.' : `${waiting.length} mudanças esperam o envio.`)} {edits > 0 && `${codes} o envio.`}</p>
          {account.writes ? (
            <label className="flex items-center gap-3 min-h-10">
              <input type="checkbox" className="w-5 h-5" checked={account.sending} disabled={busy} onChange={(e) => send(e.target.checked)} />
              <span>Enviar ao Zotero o que eu fizer aqui</span>
            </label>
          ) : <p className="text-muted">Esta chave só lê: os destaques vêm do Zotero, e os daqui não vão para lá.</p>}
          {!online ? <p className="text-muted" data-offline>Sem internet. O que você fizer fica guardado aqui, e a sincronização continua sozinha quando ela voltar.</p>
            : status.trouble && <p className="error" role="alert">{status.trouble}</p>}
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-primary" disabled={busy || status.busy} onClick={() => { sync(true).catch((e) => setProblem(said(e))); }}>{status.busy ? 'Sincronizando…' : 'Sincronizar agora'}</button>
            <button className="btn" disabled={busy || status.busy} onClick={leave}>Desconectar</button>
          </div>
          {hidden && <p>As cores e os memos dos códigos não vieram: esta chave não lê notas. Em <b className="select-text">zotero.org/settings/keys</b>, edite a chave, marque “Allow notes access” e sincronize de novo aqui.</p>}
          {missing.length > 0 && <p>{names(missing)}: o PDF não está na biblioteca desta conta. Se é a conta certa, sincronize o Zotero do computador.</p>}
          {old.length > 0 && <p>{names(old)}: o pacote é antigo e não diz onde o livro está no Zotero. Gere-o de novo no computador e adicione-o aqui; seus destaques ficam.</p>}
          {outside.length > 0 && <p>{names(outside)}: não veio do Zotero, e os destaques ficam só neste aparelho.</p>}
        </>
      )}
      {problem && <p className="error" role="alert">{problem}</p>}
      {stuck.map((c) => <Stuck key={`${c.book}/${c.key}`} change={c} title={book ? undefined : books.find((b) => b.id === c.book)?.title ?? 'Livro que não está mais aqui'} />)}
      {box}
    </section>
  );
}
