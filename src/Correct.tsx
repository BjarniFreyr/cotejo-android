import { FormEvent, useMemo, useState } from 'react';
import { useAsking } from './koofr';
import { Cited, Listed, Option, Said, Wish, citedOf, isOpen, sameCited, searcher } from './requests';
import { Note, SOURCE_KINDS } from './types';

const SOURCES: Record<Option['source'], string> = { acervo: 'no acervo', obra: 'já citada nesta obra', zotero: 'no seu Zotero' };
const REVIEW = { '': '', confirmed: 'Confirmada no Cotejo.', corrected: 'Corrigida no Cotejo.', created: 'Criada por você no Cotejo.' };
const DONE = { create: 'Você criou esta citação', confirm: 'Você confirmou esta citação', reject: 'Você disse que não é citação', update: 'Você corrigiu a obra citada', resize: 'Você mudou o trecho' };
const times = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;

/** What to do with a citation: it is right, it is of another work, or it is none. `same` is how many others are of the same work, as the program read it. */
export function Correct({ citation: c, same, citations, library, onWish }: { citation: Said; same: number; citations: Said[]; library: Listed[]; onWish: (want: Wish | null, everywhere: boolean) => void }) {
  const [editing, setEditing] = useState(false);
  if (!c.made && !c.origins?.length) return <p className="text-xs text-muted">Para corrigir citações aqui, gere de novo o pacote deste livro no computador.</p>;
  if (editing) return <Form name="Corrigir a obra citada" first={citedOf(c)} same={same} citations={citations} library={library} onCancel={() => setEditing(false)} onSave={(cited, everywhere) => { setEditing(false); onWish({ what: 'update', cited }, everywhere); }} />;
  const { request } = c;
  const many = request?.of.length ?? 0;
  return (
    <section className="space-y-2" aria-label="Correção">
      {request ? <p className="text-sm" role="status">{DONE[request.what]}{many > 1 && `, em ${many} lugares`}. <span className="text-muted">O Cotejo ainda vai receber.</span></p> : !c.resized && c.review && <p className="text-xs text-muted">{REVIEW[c.review]}</p>}
      <div className="flex flex-wrap gap-2 [&_.btn]:!py-2.5 [&_.btn]:!text-sm">
        {isOpen(c) && <button className="btn btn-primary" onClick={() => onWish({ what: 'confirm' }, false)}>Confirmar</button>}
        {!c.gone && <button className="btn" onClick={() => setEditing(true)}>Corrigir…</button>}
        {!c.gone && <button className="btn btn-danger" onClick={() => onWish({ what: 'reject' }, false)}>{c.made ? 'Excluir' : 'Não é citação'}</button>}
        {request && !c.made && <button className="btn" onClick={() => onWish(null, many > 1)}>{many > 1 ? `Voltar atrás nas ${many}` : 'Voltar atrás'}</button>}
      </div>
    </section>
  );
}

const NOTHING: Cited = { author: '', title: '', year: 0, kind: 'work', key: '', work: null };
/** Which work a passage cites, for a citation that the program did not find. */
export function Create({ text, note, citations, library, onCancel, onSave }: { /** What the passage says. */ text: string; /** The one called from it, which often says the work. */ note: Note | null; citations: Said[]; library: Listed[]; onCancel: () => void; onSave: (cited: Cited) => void }) {
  return (
    <section className="space-y-3">
      <h2 className="title">Nova citação</h2>
      <div>
        <p className="quote break-words line-clamp-4">{text}</p>
        <p className="text-xs text-muted mt-1">Arraste as alças, na página, para mudar onde o trecho começa e termina.</p>
      </div>
      {note && <p className="text-sm leading-relaxed whitespace-pre-line break-words"><span className="block text-xs text-muted">Nota {note.number}</span>{note.text}</p>}
      <Form name="Obra citada no trecho" first={NOTHING} same={0} citations={citations} library={library} onCancel={onCancel} onSave={onSave} />
    </section>
  );
}

function Form({ name, first, same, citations, library, onCancel, onSave }: { name: string; /** The work as it is now. */ first: Cited; same: number; citations: Said[]; library: Listed[]; onCancel: () => void; onSave: (cited: Cited, everywhere: boolean) => void }) {
  const [cited, setCited] = useState(first);
  const [everywhere, setEverywhere] = useState(false);
  const [q, setQ] = useState(`${first.author} ${first.title}`.trim());
  const search = useMemo(() => searcher(citations, library), [citations, library]);
  const found = useMemo(() => search(q), [search, q]);
  // Typing over the data of a work means it is not that work any more.
  const type = (change: Partial<Cited>) => setCited({ ...cited, key: '', work: null, ...change });
  const ready = !!cited.author.trim() && !!cited.title.trim() && !(sameCited(cited, first) && cited.key === first.key && cited.work === first.work);
  const save = (e: FormEvent) => { e.preventDefault(); if (ready) onSave({ ...cited, author: cited.author.trim(), title: cited.title.trim() }, everywhere); };
  return (
    <form className="space-y-3 [&_.field]:!text-base [&_.btn]:!text-sm [&_.btn]:!py-2.5" aria-label={name} onSubmit={save}>
      <div>
        <label className="label" htmlFor="procura">Procurar a obra citada</label>
        <div className="flex gap-2">
          <input id="procura" className="field min-w-0" value={q} enterKeyHint="search" autoComplete="off" placeholder="Autor, título ou ano" onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }} />
          {q && <button type="button" className="btn" onClick={() => setQ('')}>Limpar</button>}
        </div>
        <ul className="mt-1" aria-label="Obras encontradas">
          {found.map((o, i) => {
            const chosen = o.cited.title === cited.title && o.cited.key === cited.key && o.cited.work === cited.work;
            return (
              <li key={i}>
                <button type="button" className={`row block w-full min-h-11 text-left px-2 py-1.5 text-sm ${chosen ? 'bg-raised' : ''}`} aria-pressed={chosen} onClick={() => setCited({ ...o.cited, author: o.cited.author.split('; ')[0] })}>
                  <span className="block break-words">{o.cited.author || 'Sem autor'}</span>
                  <span className="block break-words text-xs text-muted">{o.cited.title} ({o.cited.year || 's.d.'}) · {SOURCES[o.source]}</span>
                </button>
              </li>
            );
          })}
          {q.trim() && !found.length && <li className="text-xs text-muted py-1">Nenhuma parecida. Escreva abaixo os dados da obra.</li>}
        </ul>
      </div>
      <div><label className="label" htmlFor="autor">Autor</label><input id="autor" className="field" maxLength={300} autoComplete="off" value={cited.author} onChange={(e) => type({ author: e.target.value })} /></div>
      <div><label className="label" htmlFor="titulo">Título</label><textarea id="titulo" className="field" rows={2} maxLength={600} value={cited.title} onChange={(e) => type({ title: e.target.value.replace(/\n/g, ' ') })} /></div>
      <div className="flex gap-2">
        <div className="w-24 shrink-0"><label className="label" htmlFor="ano">Ano</label><input id="ano" className="field" inputMode="numeric" autoComplete="off" value={cited.year || ''} onChange={(e) => type({ year: Math.min(2100, Number(e.target.value.replace(/\D/g, ''))) })} /></div>
        <label className="flex-1 min-w-0"><span className="label">O que é citado</span>
          <select className="field" value={cited.kind} onChange={(e) => type({ kind: e.target.value })}>{Object.entries(SOURCE_KINDS).map(([k, o]) => <option key={k} value={k}>{o.label}</option>)}</select>
        </label>
      </div>
      {same > 0 && (
        <label className="flex items-center gap-3 min-h-10 text-sm"><input type="checkbox" className="w-5 h-5 shrink-0" checked={everywhere} onChange={(e) => setEverywhere(e.target.checked)} />
          <span>Trocar também {same === 1 ? 'na outra citação' : `nas outras ${same} citações`} desta mesma obra</span></label>
      )}
      <div className="flex gap-2">
        <button className="btn btn-primary" disabled={!ready}>Salvar</button>
        <button type="button" className="btn" onClick={onCancel}>Cancelar</button>
      </div>
    </form>
  );
}

/** Where the requests are, in the library or in a book. */
export function Asked({ count, copy }: { count: number; /** What the safety copy is called where this is shown. */ copy: string }) {
  const { state, trouble } = useAsking();
  if (!count) return null;
  return (
    <p className="text-sm" data-asked={state}>
      <b>{times(count, 'correção feita aqui', 'correções feitas aqui')}.</b>{' '}
      {state === 'sent' ? 'O Koofr já tem: no Cotejo, abra “Livros no tablet” para aplicar.' : state === 'waiting' ? `Esperando para ir ao Koofr.${trouble ? ` ${trouble}` : ''}` : `Entre no Koofr, na biblioteca, para enviar ao Cotejo; ou leve ${copy} ao computador.`}
    </p>
  );
}
