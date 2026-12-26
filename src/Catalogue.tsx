// The codes themselves: the tree of them, beside the list of the highlights, and the boxes to make, change, join and delete them. What each does is in `edits.ts`.
import { FormEvent, RefObject, useEffect, useMemo, useRef, useState } from 'react';
import type { Book } from './book';
import { Code, above, clean, keyOf, nameOf, pathOf, search, tagFor } from './codes';
import { useConfirm } from './Confirm';
import { CODE_COLORS, Move, NewEdit, below, countCodes, moveTo, removal, shownCodes } from './edits';
import { many, number, tr } from './lang';
import { Chip, Count, Field, Kept, useAsked } from './Lists';
import { Dot, Path } from './Picker';
import { ALL_MARKS, NO_CODE, filterMarks, marksOf } from './search';
import { Box } from './View';

const pretty = (path: string) => path.split('/').join(' › ');

/** The two ways of seeing the highlights: one after the other, or by the codes they have. */
export const MarkViews = ({ codes, onCodes }: { codes: boolean; onCodes: (codes: boolean) => void }) => (
  <div className="flex gap-2 mb-2" role="group" aria-label={tr`Ver os destaques`}>
    <Chip on={!codes} onClick={() => onCodes(false)}>{tr`Lista`}</Chip>
    <Chip on={codes} onClick={() => onCodes(true)}>{tr`Códigos`}</Chip>
  </div>
);

/** What was just made, or has a new name, is there to be seen in the tree: with what it is under open, also if it is empty, and with no search that leaves it out. */
export function reveal({ codes }: Kept, key: string) {
  above(key).forEach((up) => codes.open.add(up));
  codes.made.push(key);
  codes.look = key;
  if (clean(codes.said) && !search([{ key, tag: '', path: key, color: '', memo: '' }], codes.said).length) { codes.said = ''; codes.cleared++; }
}

const Icon = ({ d }: { d: string }) => <svg className="w-5 h-5" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;

/** The codes as a tree, with how many highlights of the book have each, or one under it. A touch on one lists them, or chooses it with others. */
export function Catalogue({ book, codes, kept, hide, blocked, waiting, onHide, onChoose, onOpen }: {
  book: Book; codes: Code[]; kept: RefObject<Kept>; /** Only the codes that this book has. */ hide: boolean; /** Why they cannot be changed now; empty when they can. */ blocked: string; /** How many changes to the codes Zotero does not have. */ waiting: number;
  onHide: (hide: boolean) => void; /** The keys of some codes, or `NO_CODE`. */ onChoose: (keys: string[]) => void; onOpen: (what: Opened) => void;
}) {
  const [{ said, open, picking, made, cleared }, ask] = useAsked(kept, 'codes');
  const [{ codes: picked }, pick] = useAsked(kept, 'marks');
  const root = useRef<HTMLElement>(null);
  const all = useMemo(() => marksOf(book.contents), [book.contents]);
  const counts = useMemo(() => countCodes(all.map((l) => l.mark)), [all]);
  const bare = useMemo(() => all.filter((l) => !l.mark.tags.some((t) => counts.has(keyOf(t)))).length, [all, counts]);
  const parents = useMemo(() => new Set(codes.flatMap((c) => above(c.key))), [codes]);
  const found = clean(said) ? search(codes, said) : null;
  const full = new Map([...made.flatMap((key) => [key, ...above(key)]).map((key): [string, number] => [key, 0]), ...counts]);
  const shown = shownCodes(codes, { found, open, counts: hide ? full : null });
  const hidden = hide ? codes.filter((c) => !full.has(c.key)).length : 0;
  const listed = useMemo(() => (picked.length ? filterMarks(all, { ...ALL_MARKS, codes: picked }).length : 0), [all, picked]);
  const turn = (key: string) => { const next = new Set(open); if (!next.delete(key)) next.add(key); ask({ open: next }); };
  /** One more, or one less. What is under it goes with it, and is not chosen by itself. */
  const choose = (key: string) => pick({ codes: picked.includes(key) ? picked.filter((k) => k !== key) : [...picked.filter((k) => !above(k).includes(key)), key] });
  // It may take a moment to be in the tree, and then it is looked for once.
  useEffect(() => {
    const row = kept.current.codes.look && root.current!.querySelector(`[data-tree="${CSS.escape(kept.current.codes.look)}"]`);
    if (!row) return;
    kept.current.codes.look = '';
    row.scrollIntoView({ block: 'nearest' });
    row.animate([{ backgroundColor: '#1d5fb8a0' }, { backgroundColor: 'transparent' }], { duration: 2500, easing: 'ease-in' });
  });
  const tick = (on: boolean, faded = false) => <span className={`w-5 h-5 shrink-0 rounded border text-sm leading-[18px] text-center ${on ? 'bg-[#1d5fb8] border-[#1d5fb8] text-white' : 'border-muted'} ${faded ? 'opacity-50' : ''}`} aria-hidden>{on ? '✓' : ''}</span>;
  return (
    <section ref={root} aria-label={tr`Códigos`} data-said={said}>
      {codes.length > 0 && <Field key={cleared} name={tr`Buscar um código`} value={said} onSay={(said) => ask({ said })} />}
      <div className={`flex flex-wrap gap-2 py-2 [&_.btn]:!text-sm [&_.btn]:min-h-10 ${picking ? 'sticky -top-4 z-10 bg-card' : ''}`}>
        {picking ? (
          <>
            <button className="btn btn-primary !px-3" disabled={!picked.length} onClick={() => onChoose(picked)}>{picked.length ? listed === 1 ? tr`Ver 1 destaque` : tr`Ver ${number(listed)} destaques` : tr`Escolha códigos`}</button>
            <button className="btn !px-3" onClick={() => { pick({ codes: [] }); ask({ picking: false }); }}>{tr`Cancelar`}</button>
          </>
        ) : (
          <>
            <button className="btn btn-primary !px-3" disabled={!!blocked} onClick={() => onOpen({ under: '' })}>+ {tr`Novo##código`}</button>
            {codes.length > 1 && <button className="btn !px-3" onClick={() => { pick({ codes: [] }); ask({ picking: true }); }}>{tr`Selecionar`}</button>}
          </>
        )}
        {parents.size > 0 && !found && (
          <div className="flex gap-2 ml-auto">
            <button className="btn w-10 !px-0 flex items-center justify-center" aria-label={tr`Expandir todos`} title={tr`Expandir todos`} disabled={[...parents].every((key) => open.has(key))} onClick={() => ask({ open: new Set(parents) })}><Icon d="M6 7l4-4 4 4M6 13l4 4 4-4" /></button>
            <button className="btn w-10 !px-0 flex items-center justify-center" aria-label={tr`Recolher todos`} title={tr`Recolher todos`} disabled={!open.size} onClick={() => ask({ open: new Set() })}><Icon d="M6 3l4 4 4-4M6 17l4-4 4 4" /></button>
          </div>
        )}
      </div>
      {blocked && <p className="text-sm text-muted mt-3">{blocked}</p>}
      {!codes.length ? <p className="text-sm text-muted mt-3">{tr`Ainda não há códigos. Crie o primeiro aqui, ou ao tocar num destaque.`}</p>
        : (
          <div className="flex items-center gap-2">
            <div className="flex-1 min-w-0"><Count>{[picked.length > 0 && picking && many(picked.length, tr`escolhido##código`, tr`escolhidos##códigos`), many(codes.length, tr`código`, tr`códigos`), tr`${number(codes.filter((c) => counts.has(c.key)).length)} neste livro`, hidden > 0 && many(hidden, tr`oculto`, tr`ocultos`), waiting > 0 && many(waiting, tr`mudança espera o envio`, tr`mudanças esperam o envio`)].filter(Boolean).join(' · ')}</Count></div>
            <Chip on={hide} onClick={() => { ask({ made: [] }); onHide(!hide); }}>{tr`Ocultar vazios`}</Chip>
          </div>
        )}
      {bare > 0 && !found && (
        <button className="row w-full min-h-11 px-2 py-1.5 flex items-center gap-2.5 text-left text-sm text-muted" aria-pressed={picking ? picked.includes(NO_CODE) : undefined} onClick={() => (picking ? choose(NO_CODE) : onChoose([NO_CODE]))}><span className="flex-1">{tr`Destaques sem código`}</span><span className="tabular-nums">{bare}</span>{picking && <span className="w-11 -mr-2 flex justify-center">{tick(picked.includes(NO_CODE))}</span>}</button>
      )}
      <ul aria-label={tr`Códigos`}>
        {shown.map((c) => {
          const n = counts.get(c.key) ?? 0;
          const inside = parents.has(c.key);
          const isOpen = !!found || open.has(c.key);
          const within = picking && above(c.key).some((up) => picked.includes(up)); // it goes with what it is under
          const on = picking && (within || picked.includes(c.key));
          return (
            <li key={c.key} data-tree={c.key} className="flex items-stretch border-b border-line scroll-my-16" style={{ paddingLeft: Math.min(above(c.key).length, 5) * 16 }}>
              {inside && !found ? <button className="w-10 shrink-0 text-2xl leading-none text-muted" aria-expanded={isOpen} aria-label={isOpen ? tr`Recolher ${pretty(c.path)}` : tr`Expandir ${pretty(c.path)}`} onClick={() => turn(c.key)}>{isOpen ? '▾' : '▸'}</button> : <span className="w-10 shrink-0" />}
              <button className={`row flex-1 min-w-0 min-h-11 pr-1 py-1.5 flex items-center gap-2 text-left text-sm ${n ? '' : 'text-muted'}`} aria-label={picking ? tr`Escolher ${pretty(c.path)}` : tr`Ver ${pretty(c.path)}`} aria-pressed={picking ? on : undefined} disabled={within} onClick={() => (picking ? choose(c.key) : onChoose([c.key]))}>
                <Dot color={c.color} />
                <span className="flex-1 min-w-0">
                  <span className="block break-words">{nameOf(c.path)}</span>
                  {c.memo && <span className="block truncate text-xs text-muted">{c.memo}</span>}
                </span>
                <span className="tabular-nums text-muted">{n || ''}</span>
                {picking && <span className="w-10 flex justify-center">{tick(on, within)}</span>}
              </button>
              {!picking && <button className="w-11 shrink-0 text-xl leading-none text-muted disabled:opacity-40" disabled={!!blocked} aria-label={tr`Editar ${pretty(c.path)}`} aria-haspopup="dialog" onClick={() => onOpen({ key: c.key })}>⋮</button>}
            </li>
          );
        })}
      </ul>
      {codes.length > 0 && !shown.length && <p className="text-sm text-muted">{!found ? tr`Nenhum código neste livro.` : hide ? tr`Nenhum código com esse nome neste livro.` : tr`Nenhum código com esse nome.`}</p>}
    </section>
  );
}

// --------------------------------------------------------------------------- the boxes

/** The box that is open: of a code, or for a new one, maybe under another. */
export type Opened = { key: string } | { under: string };
/** Does it, says it, and knows what does the contrary once it has reached Zotero: null is that nothing does. */
export type OnEdit = (edits: NewEdit[], said: string, back: NewEdit[] | null) => Promise<boolean>;

function Colors({ value, onPick }: { value: string; onPick: (color: string) => void }) {
  const others = value && !CODE_COLORS.some(([c]) => c === value) ? [[value, tr`cor ${value}`]] : [];
  return (
    <div className="flex flex-wrap" role="group" aria-label={tr`Cor do código`}>
      {[['', tr`sem cor`], ...CODE_COLORS, ...others].map(([c, name]) => (
        <button key={c} type="button" className={`${others.length ? 'w-1/7' : 'w-1/12 small:portrait:w-1/6'} h-10 flex items-center justify-center`} aria-label={name[0].toUpperCase() + name.slice(1)} aria-pressed={value === c} onClick={() => onPick(c)}>
          <span className={`w-7 h-7 rounded-full leading-[26px] text-center text-muted ${c ? '' : 'border border-muted'} ${value === c ? 'outline-2 outline-offset-2 outline-white' : ''}`} style={{ background: c || 'transparent' }}>{c ? '' : '×'}</span>
        </button>
      ))}
    </div>
  );
}

/** Makes a code, or changes one: its name, what it is under, its colour and its memo, all in one place. */
export function CodeBox({ of, codes: now, uses: count, onEdit, onOpen, onClose }: { of: Opened; codes: Code[]; /** How many highlights of the books here have a code, or one under it. */ uses: (key: string) => Promise<number>; onEdit: OnEdit; onOpen: (what: Opened) => void; onClose: () => void }) {
  const [then] = useState(now); // one is changed over what was seen when it was opened, whatever comes from Zotero meanwhile
  const code = 'key' in of ? then.find((c) => c.key === of.key) : undefined;
  const codes = code ? then : now;
  const start = { name: code ? nameOf(code.path) : '', under: code ? above(code.key).at(-1) ?? '' : 'under' in of ? of.under : '', color: code?.color ?? '', memo: code?.memo ?? '', children: false };
  const [form, setForm] = useState(start);
  const [joining, setJoining] = useState(false);
  const [problem, setProblem] = useState('');
  const [made, setMade] = useState('');
  const [turn, setTurn] = useState(0);
  const [box, confirm] = useConfirm();
  const name = useRef<HTMLInputElement>(null);
  const busy = useRef(false);
  const change = (what: Partial<typeof form>) => { setProblem(''); setForm({ ...form, ...what }); };
  const own = code ? below(codes, code.key) : [];
  const parents = codes.filter((c) => c !== code && !own.includes(c));
  const upper = codes.find((c) => c.key === form.under)?.path ?? '';
  const path = clean(form.name) && [upper, clean(form.name)].filter(Boolean).join('/');
  const memo = form.memo.replace(/\r\n?/g, '\n').trim();
  const dirty = form.name !== start.name || form.under !== start.under || form.color !== start.color || memo !== start.memo || form.children;

  // Closing it by a slip would lose a memo that was being written. The box may be closed already, by the gesture of going back: then it is shown again.
  const close = async () => {
    if (!dirty || await confirm({ title: tr`Sair sem guardar?`, said: [tr`O que você escreveu neste código se perde.`], yes: tr`Sair sem guardar`, danger: true })) onClose();
    else setTurn((n) => n + 1);
  };
  /** One thing at a time, however many touches. */
  const once = async (work: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    try { await work(); } catch (e) { setProblem(e instanceof Error ? e.message : String(e)); }
    busy.current = false;
  };

  const create = (another: boolean) => once(async () => {
    const tag = tagFor(path, codes.map((c) => c.tag));
    if (!path) throw new Error(tr`Escreva o nome do código.`);
    if (!tag) throw new Error(tr`Este nome é longo demais.`);
    if (codes.some((c) => c.key === keyOf(tag))) throw new Error(tr`Já existe um código com esse nome.`);
    const { color } = form;
    const done = await onEdit([{ what: 'create', tag }, ...(color || memo ? [{ what: 'describe', tag, color, memo } as const] : [])], tr`Código criado: ${pretty(pathOf(tag))}`, [removal(codes, keyOf(tag))]);
    if (!done) return;
    if (!another) return onClose();
    setMade(pretty(pathOf(tag)));
    setForm({ ...form, name: '', memo: '' });
    name.current?.focus();
  });

  const uses = async (key: string) => {
    const n = await count(key);
    const these = own.length ? many(n, tr`destaque tem este código ou um dos que estão dentro dele`, tr`destaques têm este código ou um dos que estão dentro dele`) : many(n, tr`destaque tem este código`, tr`destaques têm este código`);
    return n ? tr`Nos livros deste aparelho, ${these}. Os do resto da sua biblioteca do Zotero mudam também.` : tr`Nenhum destaque dos livros deste aparelho tem este código. Se houver no resto da sua biblioteca do Zotero, eles mudam também.`;
  };
  const LAST = tr`Dá para desfazer só enquanto isto não vai ao Zotero.`;
  const join = async (move: Move) => {
    const target = codes.find((c) => c.key === move.to!.toLowerCase())!;
    return confirm({
      title: tr`Mesclar “${pretty(code!.path)}” em “${pretty(target.path)}”?`, yes: tr`Mesclar`,
      said: [
        await uses(code!.key),
        ...(own.length ? [own.length === 1 ? tr`“${nameOf(own[0].path)}”, que está dentro dele, vai junto.` : tr`Os ${own.length} códigos que estão dentro dele vão junto.`] : []),
        [target.color ? tr`Fica o nome “${pretty(target.path)}”, com a cor dele.` : tr`Fica o nome “${pretty(target.path)}”.`, code!.memo && target.memo && tr`Os dois memos ficam, um depois do outro.`].filter(Boolean).join(' '), LAST,
      ],
    });
  };
  const save = () => once(async () => {
    const { tag, key } = code!;
    const moved = moveTo(codes, key, path);
    if (moved?.joins && !(await join(moved.move))) return;
    const [color, text] = [form.color !== code!.color, memo !== code!.memo];
    const edits: NewEdit[] = [
      ...(color || text ? [{ what: 'describe', tag, ...(color && { color: form.color }), ...(text && { memo }) } as const] : []),
      ...(form.children ? [{ what: 'describe', tag, color: form.color, below: true } as const] : []),
      ...(moved ? [moved.move] : []),
    ];
    if (!edits.length) return onClose();
    const back: NewEdit[] | null = moved?.joins ? null : [
      ...(moved ? [{ ...moved.move, from: moved.move.to!.toLowerCase(), to: code!.path }] : []),
      ...(color || text ? [{ what: 'describe', tag, color: code!.color, memo: code!.memo } as const] : []),
      ...(form.children ? own.map((c) => ({ what: 'describe', tag: c.tag, color: c.color }) as const) : []),
    ];
    if (await onEdit(edits, moved?.joins ? tr`Códigos mesclados` : tr`Código mudado`, back)) onClose();
  });
  const remove = () => once(async () => {
    if (!(await confirm({
      title: tr`Excluir o código “${pretty(code!.path)}”?`, yes: tr`Excluir`, danger: true,
      said: [...(own.length ? [own.length === 1 ? tr`“${nameOf(own[0].path)}”, que está dentro dele, também é excluído.` : tr`Os ${own.length} códigos que estão dentro dele também são excluídos.`] : []), await uses(code!.key), `${own.length ? tr`Os destaques ficam, sem esses códigos.` : tr`Os destaques ficam, sem ele.`} ${LAST}`],
    }))) return;
    if (await onEdit([removal(codes, code!.key)], tr`Código excluído`, null)) onClose();
  });
  if (joining && code) return <>{box}<Join code={code} codes={parents} onBack={() => setJoining(false)} onChoose={(target) => once(async () => {
    const { move } = moveTo(codes, code.key, target.path)!;
    if (await join(move) && await onEdit([move], tr`Códigos mesclados`, null)) onClose();
  })} problem={problem} /></>;

  const submit = (e: FormEvent) => { e.preventDefault(); if (code) save(); else create(false); };
  return (
    <>
      {box}
      <Box key={turn} name={code ? tr`Editar o código` : tr`Novo código`} className="left-auto right-2 w-[480px]" first={code ? undefined : name} onClose={close}>
        <form className="space-y-4 [&_.field]:!text-base" onSubmit={submit}>
          <h2 className="title break-words">{code ? pretty(code.path) : tr`Novo código`}</h2>
          {code && (
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn" disabled={dirty} onClick={() => onOpen({ under: code.key })}>{tr`Novo subcódigo`}</button>
              {parents.length > 0 && <button type="button" className="btn" disabled={dirty} onClick={() => { setProblem(''); setJoining(true); }}>{tr`Mesclar com outro…`}</button>}
              <button type="button" className="btn btn-danger" disabled={dirty} onClick={remove}>{tr`Excluir`}</button>
            </div>
          )}
          <div className="flex flex-wrap gap-3">
            <div className="flex-1 min-w-44">
              <label className="label" htmlFor="nome-do-codigo">{tr`Nome`}</label>
              <input ref={name} id="nome-do-codigo" className="field h-11" autoComplete="off" autoCapitalize="none" enterKeyHint="done" placeholder={code ? undefined : tr`Um tema, ou tema/subtema`} value={form.name} onChange={(e) => change({ name: e.target.value })}
                onKeyDown={(e) => { if (e.key === 'Enter' && code) { e.preventDefault(); e.currentTarget.blur(); } }} />
            </div>
            {parents.length > 0 && (
              <div className="flex-1 min-w-44">
                <label className="label" htmlFor="dentro-de">{tr`Dentro de`}</label>
                <select id="dentro-de" className="field h-11" value={form.under} onChange={(e) => change({ under: e.target.value })}>
                  <option value="">{tr`Nenhum outro`}</option>
                  {parents.map((c) => <option key={c.key} value={c.key}>{pretty(c.path)}</option>)}
                </select>
              </div>
            )}
          </div>
          <div>
            <p className="label">{tr`Cor`}</p>
            <Colors value={form.color} onPick={(color) => change({ color })} />
            {own.length > 0 && (
              <label className="flex items-center gap-3 min-h-10 text-sm">
                <input type="checkbox" className="w-5 h-5" checked={form.children} onChange={(e) => change({ children: e.target.checked })} />
                <span>{own.length === 1 ? tr`Também no código que está dentro dele` : tr`Também nos ${own.length} códigos que estão dentro dele`}</span>
              </label>
            )}
          </div>
          <div>
            <label className="label" htmlFor="memo-do-codigo">{tr`Memo`}</label>
            <textarea id="memo-do-codigo" className="field" rows={code?.memo ? 4 : 3} placeholder={tr`O que este código quer dizer, e quando usá-lo`} value={form.memo} onChange={(e) => change({ memo: e.target.value })} />
          </div>
          {problem ? <p className="error" role="alert">{problem}</p> : made && !form.name && <p className="text-sm text-muted" role="status">{tr`Criado: ${made}. Escreva o próximo.`}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            {!code && <button type="button" className="btn" onClick={() => create(true)}>{tr`Criar e continuar`}</button>}
            <button type="button" className="btn" onClick={close}>{!code && made ? tr`Pronto` : tr`Cancelar`}</button>
            <button className="btn btn-primary !px-5" disabled={!!code && !dirty}>{code ? tr`Guardar` : tr`Criar`}</button>
          </div>
        </form>
      </Box>
    </>
  );
}

/** The code that another becomes. */
function Join({ code, codes, problem, onChoose, onBack }: { code: Code; codes: Code[]; problem: string; onChoose: (target: Code) => void; onBack: () => void }) {
  const [said, setSaid] = useState('');
  const found = clean(said) ? search(codes, said) : codes;
  return (
    <Box name={tr`Mesclar códigos`} className="left-auto right-2 w-[480px]" onClose={onBack}>
      <h2 className="title break-words">{tr`Mesclar “${pretty(code.path)}” em qual?`}</h2>
      <p className="text-sm text-muted">{tr`Os destaques passam a ter o código que você escolher, e este deixa de existir.`}</p>
      <div className="flex gap-2">
        <input className="field !text-base h-11 min-w-0" enterKeyHint="search" autoComplete="off" autoCapitalize="none" aria-label={tr`Procurar o outro código`} placeholder={tr`Procurar o outro código`} value={said} onChange={(e) => setSaid(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
        <button className="btn" onClick={onBack}>{tr`Voltar`}</button>
      </div>
      {problem && <p className="error" role="alert">{problem}</p>}
      <ul>
        {found.map((c) => <li key={c.key}><button className="row w-full min-h-11 px-2 py-1.5 flex items-center gap-2.5 text-left" aria-label={tr`Mesclar em ${pretty(c.path)}`} onClick={() => onChoose(c)}><Dot color={c.color} /><Path path={c.path} /></button></li>)}
        {!found.length && <li className="p-2 text-sm text-muted">{tr`Nenhum código com esse nome.`}</li>}
      </ul>
    </Box>
  );
}
