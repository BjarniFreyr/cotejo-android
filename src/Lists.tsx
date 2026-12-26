import { ReactNode, RefObject, useEffect, useMemo, useRef, useState } from 'react';
import type { Book } from './book';
import { Code, allCodes, isCode, keyOf, pathOf } from './codes';
import { Asked } from './Correct';
import { many, number as n, tr } from './lang';
import { COLORS } from './marks';
import { Dot, Path } from './Picker';
import { Said, doubtful } from './requests';
import { ALL_CITED, ALL_MARKS, CitedFilter, Finder, Hit, MarkFilter, NO_CODE, SHORTEST, around, asText, filterCited, filterMarks, inOrder, isPrimary, labelAt, lookedAtHere, marksOf, noteAt } from './search';
import type { Range } from './text';
import { SOURCE_KINDS, STANCES, pageLabel } from './types';

/** What each list was asked, and how much of it is shown. */
export interface Kept {
  search: { said: string; whole: boolean; shown: number };
  marks: MarkFilter & { shown: number };
  cited: CitedFilter & { everywhere: boolean; shown: number };
  /**
   * The tree of the codes, and which of them are open in it. While `picking`, a touch chooses one more, and those chosen are the ones that the list
   * is asked (`marks.codes`). Those in `made` were made or got their name here, and are shown also if empty; `look` is the one to bring into view.
   * `cleared` counts the times that the search was emptied by something else than its field.
   */
  codes: { said: string; open: Set<string>; picking: boolean; made: string[]; look: string; cleared: number; shown: number };
  /** How far down each one is, by its name. */
  scrolled: Record<string, number>;
  /** The search was opened by its button: only then does it open the keyboard. */
  fresh: boolean;
}
export const SOME = 50; // of a list at a time
export const nothingAsked = (): Kept => ({ search: { said: '', whole: false, shown: SOME }, marks: { ...ALL_MARKS, shown: SOME }, cited: { ...ALL_CITED, everywhere: false, shown: SOME }, codes: { said: '', open: new Set(), picking: false, made: [], look: '', cleared: 0, shown: SOME }, scrolled: {}, fresh: false });

/** Something of `Kept`, for the list that shows it. Asking something else shows the beginning again. */
export function useAsked<K extends 'search' | 'marks' | 'cited' | 'codes'>(kept: RefObject<Kept>, which: K): [Kept[K], (change: Partial<Kept[K]>) => void] {
  const [, turn] = useState(0);
  return [kept.current[which], (change) => { kept.current[which] = { ...kept.current[which], shown: SOME, ...change }; turn((n) => n + 1); }];
}

const PAUSE = 200; // milliseconds without writing
/** What is written is searched after a pause, or at once with the key of the keyboard, which then leaves the screen. */
export function Field({ name, value, onSay, fresh }: { name: string; value: string; onSay: (said: string) => void; /** Takes the focus if this is on, and turns it off. */ fresh?: RefObject<Kept> }) {
  const [typed, setTyped] = useState(value);
  const input = useRef<HTMLInputElement>(null);
  const waiting = useRef({ timer: 0, say: () => {} });
  const say = (text: string, pause = PAUSE) => {
    clearTimeout(waiting.current.timer);
    setTyped(text);
    waiting.current.say = () => { waiting.current.say = () => {}; onSay(text); };
    waiting.current.timer = window.setTimeout(() => waiting.current.say(), pause);
  };
  useEffect(() => {
    if (fresh?.current.fresh && !value) input.current!.focus({ preventScroll: true });
    if (fresh) fresh.current.fresh = false;
    return () => { clearTimeout(waiting.current.timer); waiting.current.say(); }; // it is there when the list comes back
  }, []);
  return (
    <div className="flex gap-2">
      <input ref={input} className="field !text-base h-11 min-w-0" enterKeyHint="search" autoComplete="off" autoCapitalize="none" aria-label={name} placeholder={name} value={typed}
        onChange={(e) => say(e.target.value)} onKeyDown={(e) => { if (e.key !== 'Enter') return; clearTimeout(waiting.current.timer); waiting.current.say(); e.currentTarget.blur(); }} />
      {typed && <button className="btn !text-sm h-11 !px-4" onClick={() => { say('', 0); input.current!.focus(); }}>{tr`Limpar`}</button>}
    </div>
  );
}

export const Chip = ({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) =>
  <button className={`btn !text-sm min-h-10 !px-3 ${on ? '!border-accent !text-white' : ''}`} aria-pressed={on} onClick={onClick}>{children}</button>;
export const Count = ({ children }: { children: ReactNode }) => <p className="text-xs text-muted my-3" data-count aria-live="polite">{children}</p>;
const More = ({ shown, total, onMore }: { shown: number; total: number; onMore: (shown: number) => void }) =>
  shown < total && <button className="btn !text-sm min-h-11 w-full mt-3" onClick={() => onMore(shown + SOME)}>{tr`Mostrar mais ${Math.min(SOME, total - shown)}`}</button>;
const ROW = 'row block w-full min-h-11 text-left py-2.5 border-b border-line';

// --------------------------------------------------------------------------- the text of the book

export function Search({ book, finder, kept, current, onGo }: { book: Book; finder: Finder; kept: RefObject<Kept>; /** What was last gone to. */ current: Range | null; onGo: (range: Range) => void }) {
  const [{ said, whole, shown }, ask] = useAsked(kept, 'search');
  // The text is made ready while the first letters are being written.
  useEffect(() => {
    let handle = requestIdleCallback(function work(idle) { if (finder.prepare(() => idle.timeRemaining() > 4)) handle = requestIdleCallback(work); });
    return () => cancelIdleCallback(handle);
  }, [finder]);
  const { hits, total } = useMemo(() => finder.find(said, whole, shown), [finder, said, whole, shown]);
  const rangeOf = ({ page, start, end }: Hit): Range => [[page, start], [page, end]];
  const rows = useMemo(() => hits.map((hit) => {
    const page = book.contents[hit.page - 1];
    const [before, found, after] = around(page, hit);
    const note = noteAt(page, hit.start);
    return { hit, before, found, after, label: labelAt(book, hit.page, hit.start) + (note ? ` · ${tr`nota ${note}`}` : '') };
  }), [hits]);
  return (
    <section aria-label={tr`Buscar no livro`} data-said={said}>
      <Field name={tr`Buscar no livro`} value={said} fresh={kept} onSay={(said) => ask({ said })} />
      <div className="mt-2"><Chip on={whole} onClick={() => ask({ whole: !whole })}>{tr`Só palavras inteiras`}</Chip></div>
      {said.trim() && <Count>{said.trim().length < SHORTEST ? tr`Escreva pelo menos duas letras.` : !total ? tr`Não encontrei no texto do livro.` : many(total, tr`lugar`, tr`lugares`)}</Count>}
      {!said.trim() && <p className="text-sm text-muted mt-3">{tr`Maiúsculas, acentos e hífens não fazem diferença.`}</p>}
      {rows.map(({ hit, before, found, after, label }) => {
        const on = current?.flat().join() === rangeOf(hit).flat().join();
        return (
          <button key={`${hit.page}-${hit.start}`} data-hit className={`${ROW} ${on ? 'bg-raised' : ''}`} aria-current={on || undefined} onClick={() => onGo(rangeOf(hit))}>
            <span className="block text-xs text-muted">{label}</span>
            <span className="block text-sm break-words">{before}<mark className="bg-accent/30 text-white rounded-sm">{found}</mark>{after}</span>
          </button>
        );
      })}
      <More shown={shown} total={total} onMore={(shown) => ask({ shown })} />
    </section>
  );
}

// --------------------------------------------------------------------------- the highlights

const SEVERAL = '//'; // in the list to choose from: no code has this key
const KINDS: Record<string, string> = { underline: tr`sublinhado`, note: tr`nota na página`, text: tr`texto na página`, image: tr`imagem`, ink: tr`desenho` };

export function MarkList({ book, codes, kept, onChoose, onCode, onCopy }: { book: Book; codes: Code[]; kept: RefObject<Kept>; onChoose: (key: string, page: number, offset: number | null) => void; /** Opens a code, to be changed; undefined when they cannot be. */ onCode?: (key: string) => void; onCopy: (text: string) => void }) {
  const [asked, ask] = useAsked(kept, 'marks');
  const all = useMemo(() => marksOf(book.contents), [book.contents]);
  const colors = useMemo(() => { const own = new Set(all.map((l) => l.mark.color)); return [...COLORS.filter(([c]) => own.delete(c)), ...[...own].map((c): [string, string] => [c, tr`cor ${c}`])]; }, [all]);
  const chosen = useMemo(() => codes.filter((c) => asked.codes.includes(c.key)), [codes, asked.codes]);
  const used = useMemo(() => allCodes([...all.flatMap((l) => l.mark.tags.filter(isCode)), ...chosen.map((c) => c.tag)]), [all, chosen]); // also one that came from the tree and nothing here has
  // What nothing has any more is not asked, as the list no longer shows it to be turned off.
  const filter: MarkFilter = { said: asked.said, commented: asked.commented, colors: asked.colors.filter((c) => colors.some(([o]) => o === c)), codes: asked.codes.filter((c) => c === NO_CODE || used.some((t) => keyOf(t) === c)) };
  const found = useMemo(() => filterMarks(all, filter), [all, JSON.stringify(filter)]);
  const [one] = filter.codes.length === 1 ? chosen : [];
  if (!all.length && !chosen.length) return <p className="text-sm text-muted">{tr`Este livro ainda não tem destaques. Segure o dedo sobre uma palavra, ou risque com a caneta, para escolher um trecho.`}</p>;
  return (
    <section aria-label={tr`Destaques do livro`} data-said={asked.said}>
      <Field name={tr`Buscar no trecho ou no comentário`} value={asked.said} onSay={(said) => ask({ said })} />
      {colors.length > 1 && (
        <div className="flex flex-wrap mt-2" role="group" aria-label={tr`Filtrar por cor`}>
          {colors.map(([c, name]) => {
            const on = filter.colors.includes(c);
            return <button key={c} className="w-10 h-10 flex items-center justify-center" aria-label={tr`Só ${name}`} aria-pressed={on} onClick={() => ask({ colors: on ? filter.colors.filter((o) => o !== c) : [...filter.colors, c] })}><span className={`w-6 h-6 rounded-full ${on ? 'outline-2 outline-offset-2 outline-white' : filter.colors.length ? 'opacity-40' : ''}`} style={{ background: c }} /></button>;
          })}
        </div>
      )}
      <div className="flex gap-2 mt-2">
        {used.length > 0 && (
          <select className="field !text-sm h-10 min-w-0 flex-1" aria-label={tr`Filtrar por código`} value={filter.codes.length > 1 ? SEVERAL : filter.codes[0] ?? ''} onChange={(e) => { if (e.target.value !== SEVERAL) ask({ codes: e.target.value ? [e.target.value] : [] }); }}>
            <option value="">{tr`Todos os códigos`}</option>
            {filter.codes.length > 1 && <option value={SEVERAL}>{tr`${filter.codes.length} códigos escolhidos`}</option>}
            <option value={NO_CODE}>{tr`Sem código`}</option>
            {used.map((t) => <option key={keyOf(t)} value={keyOf(t)}>{pathOf(t).split('/').join(' › ')}</option>)}
          </select>
        )}
        <Chip on={filter.commented} onClick={() => ask({ commented: !filter.commented })}>{tr`Com comentário`}</Chip>
      </div>
      {filter.codes.length > 1 && (
        <ul className="flex flex-wrap gap-2 mt-3" aria-label={tr`Com qualquer destes códigos`}>
          {filter.codes.map((key) => {
            const code = chosen.find((c) => c.key === key);
            const path = code?.path ?? tr`Sem código`;
            return (
              <li key={key} data-picked={key} className="flex items-center max-w-full bg-raised border border-line rounded pl-2.5 text-sm">
                {code && <Dot color={code.color} />}<span className={`min-w-0 flex ${code ? 'ml-2' : ''}`}><Path path={path} /></span>
                <button className="w-10 h-10 shrink-0 text-lg text-muted" aria-label={tr`Tirar ${path.split('/').join(' › ')} da escolha`} onClick={() => ask({ codes: filter.codes.filter((c) => c !== key) })}>×</button>
              </li>
            );
          })}
        </ul>
      )}
      {one && (
        <div data-chosen-code className="mt-3 border border-line rounded p-3 space-y-2 text-sm">
          <div className="flex items-center gap-2">
            <Dot color={one.color} /><span className="flex-1 min-w-0 flex"><Path path={one.path} /></span>
            {onCode && <button className="btn !text-sm min-h-10 !px-3" onClick={() => onCode(one.key)}>{tr`Editar o código`}</button>}
          </div>
          {one.memo && <p className="text-muted whitespace-pre-line break-words">{one.memo}</p>}
        </div>
      )}
      <div className="flex items-center gap-2 mt-2">
        <div className="flex-1"><Count>{found.length === all.length ? many(all.length, tr`destaque`, tr`destaques`) : tr`${n(found.length)} de ${n(all.length)} destaques`}</Count></div>
        {found.length > 0 && <button className="btn !text-sm min-h-10 !px-3" aria-label={tr`Copiar estes destaques`} onClick={() => onCopy(asText(book, found))}>{tr`Copiar`}</button>}
      </div>
      {found.slice(0, asked.shown).map(({ mark, page, offset }) => {
        const own = [...new Map(mark.tags.filter(isCode).map((t) => [keyOf(t), t])).values()];
        return (
          <button key={mark.key} data-listed={mark.key} className={ROW} onClick={() => onChoose(mark.key, page, offset)}>
            <span className="block border-l-4 pl-3 space-y-1" style={{ borderColor: mark.color }}>
              <span className="block text-xs text-muted">{[labelAt(book, page, offset ?? 0), KINDS[mark.kind], mark.embedded && tr`dentro do PDF`].filter(Boolean).join(' · ')}</span>
              {mark.text && <span className="quote break-words line-clamp-4">{mark.text}</span>}
              {mark.comment.trim() && <span className="text-sm text-muted whitespace-pre-line break-words line-clamp-3">{mark.comment.trim()}</span>}
              {own.length > 0 && (
                <span className="flex flex-wrap gap-1.5">
                  {own.map((t) => <span key={t} className="inline-flex items-center gap-1.5 max-w-full bg-raised border border-line rounded px-2 py-0.5 text-xs"><Dot color={codes.find((c) => c.key === keyOf(t))?.color} /><Path path={pathOf(t)} /></span>)}
                </span>
              )}
            </span>
          </button>
        );
      })}
      <More shown={asked.shown} total={found.length} onMore={(shown) => ask({ shown })} />
    </section>
  );
}

// --------------------------------------------------------------------------- the citations

export function Cited({ c }: { c: Said }) {
  return (
    <span className={c.gone ? 'block line-through opacity-60' : 'block'}>
      <span className="block text-xs text-muted">{[c.cited_kind !== 'work' && SOURCE_KINDS[c.cited_kind]?.label, pageLabel(c), STANCES[c.stance]?.label, !c.review && c.confidence === 'low' && tr`duvidosa`, c.gone ? tr`não é citação` : c.made ? tr`criada aqui` : (c.request || c.resized) && tr`conferida aqui`].filter(Boolean).join(' · ')}</span>
      <span className="block font-medium break-words">{c.cited_author_name || tr`Autor não identificado`}</span>
      <span className="block text-sm text-muted break-words">{c.cited_title || tr`Título não identificado`}{c.cited_year ? `, ${c.cited_year}` : ''}</span>
    </span>
  );
}

/** The citations of what is on the screen, or those of the whole book. */
export function CitedList({ here, title, citations, kept, doubts, asked: requests, lost, onCheck, onChoose }: {
  here: Said[]; /** What `here` is called. */ title: string; citations: Said[]; kept: RefObject<Kept>; doubts: number; asked: number; lost: number;
  onCheck: () => void; /** `going` is whether it may be somewhere else in the book. */ onChoose: (c: Said, going: boolean) => void;
}) {
  const [asked, ask] = useAsked(kept, 'cited');
  const { everywhere, state, primary, said, shown } = asked;
  const all = useMemo(() => inOrder(citations), [citations]);
  const found = useMemo(() => (everywhere ? filterCited(all, { said, state, primary }) : here), [all, here, everywhere, said, state, primary]);
  const counts = useMemo(() => ({ doubtful: all.filter(doubtful).length, here: all.filter(lookedAtHere).length, primary: all.filter(isPrimary).length }), [all]);
  const check = doubts > 0 && <button className="btn !py-2.5 !text-sm" onClick={onCheck}>{doubts === 1 ? tr`Conferir a duvidosa deste livro` : tr`Conferir as ${doubts} duvidosas deste livro`}</button>;
  const sent = (
    <>
      <Asked count={requests} copy={tr`a cópia de segurança, que se faz na biblioteca,`} />
      {lost > 0 && <p className="text-sm text-muted">{lost === 1 ? tr`Uma delas é de uma citação que mudou no Cotejo. Ele vai perguntar o que fazer.` : tr`${lost} delas são de citações que mudaram no Cotejo. Ele vai perguntar o que fazer.`}</p>}
    </>
  );
  // One that is on, but has nothing left, stays to be turned off.
  const states = ([['doubtful', tr`Duvidosas`], ['here', tr`Conferidas aqui`]] as const).filter(([s]) => counts[s] || state === s);
  return (
    <section aria-label={tr`Citações`} data-said={said}>
      <div className="flex gap-2 mb-2" role="group" aria-label={tr`Citações de onde`}>
        <Chip on={!everywhere} onClick={() => ask({ everywhere: false })}>{title}</Chip>
        <Chip on={everywhere} onClick={() => ask({ everywhere: true })}>{tr`No livro todo`}</Chip>
      </div>
      {everywhere ? (
        <>
          <Field name={tr`Buscar autor ou título citado`} value={said} onSay={(said) => ask({ said })} />
          <div className="flex flex-wrap gap-2 mt-2" role="group" aria-label={tr`Filtrar as citações`}>
            {states.map(([s, name]) => <Chip key={s} on={state === s} onClick={() => ask({ state: state === s ? '' : s })}>{name} · {n(counts[s])}</Chip>)}
            {(counts.primary > 0 || primary) && <Chip on={primary} onClick={() => ask({ primary: !primary })}>{tr`Fontes primárias`} · {n(counts.primary)}</Chip>}
          </div>
          <Count>{found.length === all.length ? many(all.length, tr`citação`, tr`citações`) : tr`${n(found.length)} de ${n(all.length)} citações`}</Count>
          <div className="space-y-3">{state === 'doubtful' ? check : state === 'here' && sent}</div>
        </>
      ) : !here.length && <p className="text-sm text-muted">{tr`Nenhuma citação. Toque no número de uma nota ou em um trecho sublinhado. Para criar uma, escolha um trecho.`}</p>}
      {(everywhere ? found.slice(0, shown) : found).map((c) => <button key={c.id} data-cited={c.id} className={ROW} onClick={() => onChoose(c, everywhere)}><Cited c={c} /></button>)}
      {everywhere ? <More shown={shown} total={found.length} onMore={(shown) => ask({ shown })} /> : <div className="mt-4 space-y-3">{check}{sent}</div>}
    </section>
  );
}
