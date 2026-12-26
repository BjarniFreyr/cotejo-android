import { useEffect, useMemo, useState } from 'react';
import { useOnline } from './Connection';
import { Koofr, Waiting, account, connect, sendRequests, tell, waiting } from './koofr';
import { mb, tr } from './lang';
import { said } from './Library';
import { Shelved, setSetting } from './store';

/** What is there and not here: a book, or a newer package for one that is here. */
export const newer = (there: Waiting[], here: Shelved[]) => there.flatMap((w) => {
  const book = here.find((b) => b.id === w.id);
  return !book ? [{ ...w, whole: true }] : !book.packSize || (book.made ?? '') < w.made ? [{ ...w, whole: false }] : [];
});
export type Wanted = ReturnType<typeof newer>[number];

/** The user's Koofr, for the list of what waits there, in the library, and for coming in and leaving, in the settings. It is looked at when the library opens, and when the user asks. */
export function useKoofr(books: Shelved[] | undefined) {
  const [who, setWho] = useState<Koofr | null | undefined>(); // undefined until it is known
  /** What is in Koofr, or null if it was not asked yet. */
  const [there, setThere] = useState<Waiting[] | null>(null);
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState('');
  const online = useOnline();

  const run = async (what: () => Promise<unknown>) => {
    setAsking(true);
    setProblem('');
    try { await what(); } catch (e) { setProblem(said(e)); }
    setAsking(false);
  };
  const look = async (from: Koofr) => { sendRequests().catch(() => {}); setThere(await waiting(from)); };
  useEffect(() => { run(async () => { const known = await account(); setWho(known ?? null); if (known) await look(known); }); }, []);
  useEffect(() => { if (online && who && !there) run(() => look(who)); }, [online]); // it was opened without internet, which came back
  // Also after a book came or went. Without internet it goes another time, and `look` has already said so.
  useEffect(() => { if (who && there && books) tell(who, books, false).catch(() => {}); }, [who, there, books]);
  return {
    who, there, asking, problem, online,
    found: useMemo(() => newer(there ?? [], books ?? []), [there, books]),
    enter: (user: string, password: string) => run(async () => { const now = await connect(user, password); setWho(now); await look(now); }),
    leave: () => run(async () => { await setSetting('koofr', undefined); await sendRequests(); setWho(null); setThere(null); }),
    again: () => run(async () => { await look(who!); await tell(who!, books ?? [], true); }),
  };
}
export type InKoofr = ReturnType<typeof useKoofr>;

/** The books that the computer left in Koofr. */
export function Downloads({ koofr: { who, there, found, asking, problem, online, again }, busy, onDownload }: { koofr: InKoofr; busy: boolean; onDownload: (from: Koofr, wanted: Wanted[]) => void }) {
  if (!who) return null;
  const size = (w: Wanted) => w.package.size + (w.whole ? w.pdf.size : 0);
  return (
    <section className="card p-3 space-y-3 text-sm" aria-label="Koofr">
      <h2 className="title">{tr`Livros no Koofr`}</h2>
      {there && !found.length && <p>{there.length ? tr`Tudo o que está no Koofr já está neste aparelho.` : tr`O computador ainda não enviou nenhum livro.`}</p>}
      {found.length > 0 && (
        <ul className="space-y-2">
          {found.map((w) => (
            <li key={w.id} className="flex items-center gap-3">
              <span className="flex-1 min-w-0 break-words"><b>{w.title}</b>{w.authors && `, ${w.authors}`}{!w.whole && <span className="block text-muted">{tr`O Cotejo tem dados mais novos deste livro.`}</span>}</span>
              <button className="btn" aria-label={w.whole ? tr`Baixar ${w.title}` : tr`Atualizar ${w.title}`} disabled={busy || asking} onClick={() => onDownload(who, [w])}>{w.whole ? tr`Baixar` : tr`Atualizar`} · {mb(size(w))}</button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        {found.length > 1 && <button className="btn btn-primary" disabled={busy || asking} onClick={() => onDownload(who, found)}>{tr`Baixar tudo`} · {mb(found.reduce((n, w) => n + size(w), 0))}</button>}
        <button className="btn" disabled={busy || asking} onClick={again} data-looking={asking || undefined}>{asking ? tr`Procurando…` : tr`Procurar de novo`}</button>
      </div>
      {!online ? <p className="text-muted" data-offline>{there ? tr`Sem internet. Para baixar, espere ela voltar.` : tr`Sem internet. A lista do Koofr aparece quando ela voltar.`}</p> : problem && <p className="error" role="alert">{problem}</p>}
    </section>
  );
}
