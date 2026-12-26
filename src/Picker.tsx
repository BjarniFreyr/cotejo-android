import { useEffect, useRef, useState } from 'react';
import { Code, above, clean, isCode, keyOf, nameOf, pathOf, search, tagFor } from './codes';
import { tr, trn } from './lang';

/** What there is to choose from, and what is done with it. `on` is whether the code goes or comes off. */
export interface Coding { codes: Code[]; recent: string[]; /** The key of the user does not read the note with the colours and memos. */ hidden: boolean; onCode: (mark: string, tag: string, on: boolean) => void }

export const Dot = ({ color }: { color?: string }) => <span className="inline-block w-3 h-3 rounded-full shrink-0 border" style={{ background: color || 'transparent', borderColor: color || 'var(--color-muted)' }} />;
/** A code by its name, with what it is under in a lighter tone. */
export function Path({ path }: { path: string }) {
  const name = nameOf(path);
  return <span className="min-w-0 break-words">{path !== name && <span className="text-muted">{path.slice(0, -name.length).split('/').join(' › ')}</span>}{name}</span>;
}

const QUICK = 4; // codes to put with one touch, without the list
/** The codes among the tags of a highlight, each once: one put by hand and by a program comes twice. */
const ownOf = (tags: string[]) => [...new Set(tags.filter(isCode))];

/**
 * The codes of a highlight, each with what takes it off; the last ones used that it did not have, to put with a touch; and the button that opens the
 * list. Those last ones stay where they are while the highlight is open, also once they are put, so that nothing moves under the finger and no code
 * is there twice. They are in the order of the list, which changes less than that of use.
 */
export function MarkCodes({ mark, tags, coding }: { mark: string; tags: string[]; coding: Coding }) {
  const [open, setOpen] = useState(false);
  const own = ownOf(tags);
  const applied = own.map(keyOf);
  const [last] = useState(() => coding.recent.filter((key) => !applied.includes(key) && coding.codes.some((c) => c.key === key)).slice(0, QUICK));
  const quick = coding.codes.filter((c) => last.includes(c.key));
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label={tr`Códigos do destaque`}>
      {own.filter((tag) => !quick.some((c) => c.key === keyOf(tag))).map((tag) => (
        <span key={tag} data-code={keyOf(tag)} className="inline-flex items-center gap-2 max-w-full bg-raised border border-line rounded pl-2.5 text-sm">
          <Dot color={coding.codes.find((c) => c.key === keyOf(tag))?.color} /><Path path={pathOf(tag)} />
          <button className="w-10 h-10 shrink-0 text-lg text-muted" aria-label={tr`Tirar ${pathOf(tag)}`} onClick={() => coding.onCode(mark, tag, false)}>×</button>
        </span>
      ))}
      {quick.map((c) => {
        const on = applied.includes(c.key);
        return (
          <button key={c.key} data-quick={c.key} data-code={on ? c.key : undefined} aria-label={tr`Pôr ${c.path}`} aria-pressed={on} onClick={() => coding.onCode(mark, c.tag, !on)}
            className={`min-h-11 max-w-full inline-flex items-center gap-2 border rounded px-2.5 py-1 text-sm text-left ${on ? 'bg-raised border-accent' : 'border-dashed border-muted'}`}>
            <Dot color={c.color} /><Path path={c.path} /><span className={`w-3 shrink-0 text-center ${on ? 'text-accent' : 'text-muted'}`} aria-hidden>{on ? '✓' : '+'}</span>
          </button>
        );
      })}
      <button className="btn min-h-11 !text-sm" onClick={() => setOpen(true)}>{own.length ? tr`Códigos…` : tr`Pôr códigos…`}</button>
      {open && <Picker mark={mark} tags={tags} coding={coding} onClose={() => setOpen(false)} />}
    </div>
  );
}

/** How much of the screen the keyboard leaves. */
function useRoom() {
  const [room, setRoom] = useState(visualViewport!.height);
  useEffect(() => {
    const change = () => setRoom(visualViewport!.height);
    visualViewport!.addEventListener('resize', change);
    return () => visualViewport!.removeEventListener('resize', change);
  }, []);
  return room;
}

/** What was open in the tree, for the next highlight. */
let lastOpen: Set<string> = new Set();

/** Puts codes on a highlight and takes them off, one touch each, and stays until it is closed. It begins at the top, where the keyboard does not reach. */
export function Picker({ mark, tags, coding: { codes, recent, hidden, onCode }, onClose }: { mark: string; tags: string[]; coding: Coding; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [said, setSaid] = useState('');
  const own = ownOf(tags);
  const applied = own.map(keyOf);
  const [branches, setBranches] = useState(() => new Set([...lastOpen, ...applied.flatMap(above)]));
  const [memo, setMemo] = useState('');
  const [first] = useState(recent); // so that they do not change places under the finger
  const room = useRoom();
  useEffect(() => { dialog.current!.showModal(); }, []);
  useEffect(() => { lastOpen = branches; }, [branches]);

  const name = clean(said);
  const fresh = name && !codes.some((c) => c.key === name.toLowerCase()) ? tagFor(name, codes.map((c) => c.tag)) : '';
  const found = name ? search(codes, said) : [];
  const quick = first.map((key) => codes.find((c) => c.key === key)).filter((c) => !!c);
  const toggle = (c: Code) => onCode(mark, c.tag, !applied.includes(c.key));
  const create = () => {
    onCode(mark, fresh, true);
    setBranches(new Set([...branches, ...above(keyOf(fresh))]));
    setSaid('');
  };
  const turn = (key: string) => { const next = new Set(branches); if (!next.delete(key)) next.add(key); setBranches(next); };

  const row = (c: Code, tree: boolean) => {
    const on = applied.includes(c.key);
    const inside = tree && codes.some((o) => o.key.startsWith(`${c.key}/`));
    const hiding = inside && !branches.has(c.key) ? applied.filter((k) => k.startsWith(`${c.key}/`)).length : 0;
    return (
      <li key={c.key} style={{ paddingLeft: tree ? above(c.key).length * 20 : 0 }}>
        <div className="flex items-stretch">
          {inside ? <button className="w-11 shrink-0 text-2xl leading-none text-muted" aria-expanded={branches.has(c.key)} aria-label={tr`Códigos de ${c.path}`} onClick={() => turn(c.key)}>{branches.has(c.key) ? '▾' : '▸'}</button> : tree && <span className="w-11 shrink-0" />}
          <button className="row flex-1 min-w-0 min-h-11 px-2 py-1.5 flex items-center gap-2.5 text-left" aria-label={c.path} aria-pressed={on} onClick={() => toggle(c)}>
            <Dot color={c.color} />
            <span className={`flex-1 min-w-0 ${on ? 'font-semibold' : ''}`}>{tree ? <span className="break-words">{nameOf(c.path)}</span> : <Path path={c.path} />}</span>
            {hiding > 0 && <span className="text-xs text-accent whitespace-nowrap">{tr`${hiding} dentro`}</span>}
            {on && <span className="text-accent text-lg leading-none">✓</span>}
          </button>
          {c.memo && <button className="w-11 shrink-0 flex items-center justify-center" aria-expanded={memo === c.key} aria-label={tr`Memo de ${c.path}`} onClick={() => setMemo(memo === c.key ? '' : c.key)}><span className="w-5 h-5 rounded-full border border-muted text-muted text-xs leading-[18px] text-center">i</span></button>}
        </div>
        {c.memo && memo === c.key && <p className={`text-sm text-muted whitespace-pre-line break-words pb-2 pr-3 ${tree ? 'pl-[74px]' : 'pl-[30px]'}`}>{c.memo}</p>}
      </li>
    );
  };

  return (
    <dialog ref={dialog} aria-label={tr`Códigos`} onClose={onClose} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      className="card m-0 fixed top-2 right-2 left-auto p-0 w-[460px] max-w-[calc(100vw-16px)] flex flex-col text-[#e8ecf3] text-base shadow-xl backdrop:bg-black/35" style={{ height: Math.min(room - 16, 760), maxHeight: 'none' }}>
      <div className="p-2 pl-4 flex items-center gap-3 shrink-0">
        <h2 className="title shrink-0">{tr`Códigos`}</h2>
        <p className="flex-1 min-w-0 truncate text-sm text-muted" role="status">{own.length ? own.map((t) => nameOf(pathOf(t))).join(', ') : tr`Nenhum neste destaque`}</p>
        {/* The first that takes the focus: the search would open the keyboard. */}
        <button className="btn btn-primary !text-sm h-11 !px-4" onClick={onClose}>{tr`Pronto`}</button>
      </div>
      <div className="px-2 pb-2 flex gap-2 shrink-0 border-b border-line">
        <input className="field !text-base h-11" enterKeyHint="done" autoComplete="off" autoCapitalize="none" aria-label={tr`Procurar ou criar um código`} placeholder={tr`Procure, ou escreva um novo: tema/subtema`} value={said}
          onChange={(e) => setSaid(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
        {said && <button className="btn !text-sm h-11 !px-4" onClick={() => setSaid('')}>{tr`Limpar`}</button>}
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-2">
        {name ? (
          <ul>
            {found.map((c) => row(c, false))}
            {fresh && <li><button className="row w-full min-h-11 px-2 py-1.5 text-left break-words" onClick={create}>{trn`Criar ${<b>{pathOf(fresh).split('/').join(' › ')}</b>}`}</button></li>}
            {!fresh && !found.length && <li className="p-2 text-sm text-muted">{tr`Este nome é longo demais.`}</li>}
          </ul>
        ) : (
          <>
            {quick.length > 0 && (
              <section aria-label={tr`Recentes`} className="mb-3">
                <h3 className="label px-2">{tr`Recentes`}</h3>
                <div className="flex flex-wrap gap-2 px-2">
                  {quick.map((c) => (
                    <button key={c.key} className={`btn !whitespace-normal !text-sm min-h-11 max-w-full flex items-center gap-2 text-left ${applied.includes(c.key) ? '!border-accent' : ''}`} aria-label={c.path} aria-pressed={applied.includes(c.key)} onClick={() => toggle(c)}>
                      <Dot color={c.color} /><Path path={c.path} />{applied.includes(c.key) && <span className="text-accent">✓</span>}
                    </button>
                  ))}
                </div>
              </section>
            )}
            {quick.length > 0 && <h3 className="label px-2">{tr`Todos`}</h3>}
            <ul aria-label={tr`Todos`}>{codes.filter((c) => above(c.key).every((up) => branches.has(up))).map((c) => row(c, true))}</ul>
            {!codes.length && <p className="p-2 text-sm text-muted">{trn`Ainda não há códigos aqui. Escreva o nome do primeiro, como ${<b>{tr`tema/subtema`}</b>}; os do Zotero vêm quando você sincroniza.`}</p>}
            {hidden && codes.length > 0 && <p className="p-2 text-sm text-muted">{tr`As cores e os memos não vieram: a sua chave não lê notas. Veja como resolver no painel Zotero.`}</p>}
          </>
        )}
      </div>
    </dialog>
  );
}
