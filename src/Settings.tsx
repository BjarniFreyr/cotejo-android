import { FormEvent, useEffect, useState } from 'react';
import { useConfirm } from './Confirm';
import type { InKoofr } from './Downloads';
import { Interface, LANG, keepLanguage, mb, tr, trn } from './lang';
import { said } from './Library';
import { forget, taken } from './translator';
import { Box } from './View';
import { Zotero } from './Zotero';

/** What is set once and seldom changed: the language, the accounts, and what the translator takes. What waits for the user is in the library itself. */
export function Settings({ koofr, busy, onChanged, onClose }: { koofr: InKoofr; /** The library is doing something with the books. */ busy: boolean; /** The room that is used changed. */ onChanged: () => void; onClose: () => void }) {
  const [own, other] = LANG === 'pt' ? ['Idioma', 'Language'] : ['Language', 'Idioma'];
  return (
    <Box name={tr`Configurações`} className="inset-x-0 mx-auto w-[640px]" onClose={onClose}>
      <div className="flex items-center gap-2">
        <h2 className="title flex-1">{tr`Configurações`}</h2>
        <button className="btn" onClick={onClose}>{tr`Fechar`}</button>
      </div>
      {/* In both languages, for who cannot read the one it is in. */}
      <label className="block">
        <span className="title block mb-2">{own} <span className="text-muted font-normal" lang={LANG === 'pt' ? 'en' : 'pt-BR'}>· {other}</span></span>
        <select className="field !text-base h-11" disabled={busy || koofr.asking} value={LANG} onChange={(e) => keepLanguage(e.target.value as Interface)}>
          <option value="pt" lang="pt-BR">Português (Brasil)</option>
          <option value="en" lang="en">English</option>
        </select>
      </label>
      <Account koofr={koofr} busy={busy} />
      <div className="border-t border-line pt-4"><Zotero /></div>
      <Languages busy={busy} onChanged={onChanged} />
    </Box>
  );
}

/** Coming into Koofr, and leaving it. */
function Account({ koofr: { who, asking, problem, online, enter, leave }, busy }: { koofr: InKoofr; busy: boolean }) {
  const [typed, setTyped] = useState({ user: '', password: '' });
  const [box, confirm] = useConfirm();
  if (who === undefined) return null;
  const submit = (e: FormEvent) => { e.preventDefault(); enter(typed.user, typed.password); };
  const out = async () => {
    if (await confirm({ title: tr`Sair do Koofr?`, said: [tr`A senha é apagada deste aparelho. Os livros ficam.`], yes: tr`Sair do Koofr`, danger: true })) { setTyped({ user: '', password: '' }); leave(); }
  };
  return (
    <section className="border-t border-line pt-4 space-y-3 text-sm" aria-label={tr`Conta do Koofr`}>
      <h2 className="title">Koofr</h2>
      {!who ? (
        <form className="space-y-2" onSubmit={submit}>
          <p>{trn`Baixe sem cabo os livros que o computador enviou. O computador fica sabendo quais livros estão aqui, e recebe as suas correções de citações. Crie uma senha de aplicativo só para este aparelho em ${<b className="select-text break-all">app.koofr.net/app/admin/preferences/password</b>}; não use a senha da sua conta. Ela fica só neste aparelho.`}</p>
          <div className="flex flex-wrap gap-2">
            <input className="field !text-base flex-1 min-w-56" type="email" autoComplete="off" aria-label={tr`E-mail do Koofr`} placeholder={tr`E-mail do Koofr`} value={typed.user} onChange={(e) => setTyped({ ...typed, user: e.target.value })} />
            <input className="field !text-base flex-1 min-w-56" type="password" autoComplete="off" aria-label={tr`Senha de aplicativo do Koofr`} placeholder={tr`Senha de aplicativo`} value={typed.password} onChange={(e) => setTyped({ ...typed, password: e.target.value })} />
            <button className="btn btn-primary" disabled={asking || !typed.user.trim() || !typed.password.trim()} data-looking={asking || undefined}>{asking ? tr`Entrando…` : tr`Entrar no Koofr`}</button>
          </div>
          {!online ? <p className="text-muted" data-offline>{tr`Sem internet. Para entrar no Koofr, espere ela voltar.`}</p> : problem && <p className="error" role="alert">{problem}</p>}
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <p className="flex-1 min-w-56 break-words">{trn`Conta ${<b>{who.user}</b>}. Os livros que o computador enviou aparecem na biblioteca.`}</p>
          <button className="btn" disabled={busy || asking} onClick={out}>{tr`Sair do Koofr`}</button>
        </div>
      )}
      {box}
    </section>
  );
}

/** The languages that were downloaded to translate, when there are any. */
function Languages({ busy, onChanged }: { busy: boolean; onChanged: () => void }) {
  const [size, setSize] = useState(0);
  const [problem, setProblem] = useState('');
  const [box, confirm] = useConfirm();
  const count = () => taken().then(setSize, () => {});
  useEffect(() => { count(); }, []);
  const erase = async () => {
    if (!(await confirm({ title: tr`Apagar os idiomas baixados?`, said: [tr`Isto libera ${mb(size)}. Para traduzir de novo, será preciso baixá-los outra vez.`], yes: tr`Apagar os idiomas`, danger: true }))) return;
    setProblem('');
    try { await forget(); } catch (e) { setProblem(said(e)); }
    await count();
    onChanged();
  };
  if (!size && !problem) return null;
  return (
    <section className="border-t border-line pt-4 space-y-3 text-sm" aria-label={tr`Tradução`}>
      <h2 className="title">{tr`Tradução`}</h2>
      <div className="flex flex-wrap items-center gap-3">
        <p className="flex-1 min-w-56">{tr`Os idiomas para traduzir ocupam ${mb(size)}.`}</p>
        <button className="btn" disabled={busy} onClick={erase}>{tr`Apagar os idiomas`}</button>
      </div>
      {problem && <p className="error" role="alert">{problem}</p>}
      {box}
    </section>
  );
}
