import { useEffect, useState } from 'react';
import { useConfirm } from './Confirm';
import { useOnline } from './Connection';
import { Koofr, Waiting, account, connect, sendRequests, tell, waiting } from './koofr';
import { said } from './Library';
import { Shelved, setSetting } from './store';

/** What is there and not here: a book, or a newer package for one that is here. */
export const newer = (there: Waiting[], here: Shelved[]) => there.flatMap((w) => {
  const book = here.find((b) => b.id === w.id);
  return !book ? [{ ...w, whole: true }] : !book.packSize || (book.made ?? '') < w.made ? [{ ...w, whole: false }] : [];
});
export type Wanted = ReturnType<typeof newer>[number];

/** The books that the computer left in Koofr. It is looked at when the library opens, and when the user asks. */
export function Downloads({ books, there, onThere, busy, mb, onDownload }: { books: Shelved[]; /** What is in Koofr, or null if it was not asked yet. */ there: Waiting[] | null; onThere: (there: Waiting[] | null) => void; busy: boolean; mb: (bytes: number) => string; onDownload: (from: Koofr, wanted: Wanted[]) => void }) {
  const [who, setWho] = useState<Koofr | null | undefined>();
  const [typed, setTyped] = useState({ user: '', password: '' });
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState('');
  const online = useOnline();
  const [box, confirm] = useConfirm();

  const run = async (what: () => Promise<unknown>) => {
    setAsking(true);
    setProblem('');
    try { await what(); } catch (e) { setProblem(said(e)); }
    setAsking(false);
  };
  const look = async (from: Koofr) => { sendRequests().catch(() => {}); onThere(await waiting(from)); };
  useEffect(() => { run(async () => { const known = await account(); setWho(known ?? null); if (known) await look(known); }); }, []);
  useEffect(() => { if (online && who && !there) run(() => look(who)); }, [online]); // it was opened without internet, which came back
  // Also after a book came or went. Without internet it goes another time, and `look` has already said so.
  useEffect(() => { if (who && there) tell(who, books, false).catch(() => {}); }, [who, there, books]);
  if (who === undefined) return null;

  const found = newer(there ?? [], books);
  const size = (w: Wanted) => w.package.size + (w.whole ? w.pdf.size : 0);
  const leave = async () => {
    if (await confirm({ title: 'Sair do Koofr?', said: ['A senha é apagada deste aparelho. Os livros ficam.'], yes: 'Sair do Koofr', danger: true })) run(async () => { await setSetting('koofr', undefined); await sendRequests(); setWho(null); onThere(null); });
  };
  return (
    <section className="card p-3 space-y-3 text-sm" aria-label="Koofr">
      <h2 className="title">Livros no Koofr</h2>
      {!who ? (
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); run(async () => { const now = await connect(typed.user, typed.password); setTyped({ user: '', password: '' }); setWho(now); await look(now); }); }}>
          <p>Baixe sem cabo os livros que o computador enviou. O computador fica sabendo quais livros estão aqui, e recebe as suas correções de citações. Crie uma senha de aplicativo só para este aparelho em <b className="select-text">app.koofr.net/app/admin/preferences/password</b>; não use a senha da sua conta. Ela fica só neste aparelho.</p>
          <div className="flex flex-wrap gap-2">
            <input className="field !text-base flex-1 min-w-56" type="email" autoComplete="off" aria-label="E-mail do Koofr" placeholder="E-mail do Koofr" value={typed.user} onChange={(e) => setTyped({ ...typed, user: e.target.value })} />
            <input className="field !text-base flex-1 min-w-56" type="password" autoComplete="off" aria-label="Senha de aplicativo do Koofr" placeholder="Senha de aplicativo" value={typed.password} onChange={(e) => setTyped({ ...typed, password: e.target.value })} />
            <button className="btn btn-primary" disabled={asking || !typed.user.trim() || !typed.password.trim()}>{asking ? 'Entrando…' : 'Entrar no Koofr'}</button>
          </div>
        </form>
      ) : (
        <>
          {there && !found.length && <p>{there.length ? 'Tudo o que está no Koofr já está neste aparelho.' : 'O computador ainda não enviou nenhum livro.'}</p>}
          {found.length > 0 && (
            <ul className="space-y-2">
              {found.map((w) => (
                <li key={w.id} className="flex items-center gap-3">
                  <span className="flex-1 min-w-0 break-words"><b>{w.title}</b>{w.authors && `, ${w.authors}`}{!w.whole && <span className="block text-muted">O Cotejo tem dados mais novos deste livro.</span>}</span>
                  <button className="btn" aria-label={`${w.whole ? 'Baixar' : 'Atualizar'} ${w.title}`} disabled={busy || asking} onClick={() => onDownload(who, [w])}>{w.whole ? 'Baixar' : 'Atualizar'} · {mb(size(w))}</button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap gap-2">
            {found.length > 1 && <button className="btn btn-primary" disabled={busy || asking} onClick={() => onDownload(who, found)}>Baixar tudo · {mb(found.reduce((n, w) => n + size(w), 0))}</button>}
            <button className="btn" disabled={busy || asking} onClick={() => run(async () => { await look(who); await tell(who, books, true); })}>{asking ? 'Procurando…' : 'Procurar de novo'}</button>
            <button className="btn" disabled={busy || asking} onClick={leave}>Sair do Koofr</button>
          </div>
        </>
      )}
      {!online ? <p className="text-muted" data-offline>Sem internet. {!who ? 'Para entrar no Koofr, espere ela voltar.' : there ? 'Para baixar, espere ela voltar.' : 'A lista do Koofr aparece quando ela voltar.'}</p> : problem && <p className="error" role="alert">{problem}</p>}
      {box}
    </section>
  );
}
