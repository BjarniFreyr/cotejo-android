import { useEffect, useMemo, useRef, useState } from 'react';
import type { Page } from './book';
import { setSetting, setting } from './store';
import type { Range } from './text';
import { ALL, LANGUAGES, LONGEST, Language, askedOf, onDownload, readiness, translate, translatorOf } from './translate';

/** `ask` is that the languages have to come from the internet, which Chrome only does after a touch, and the user may not want now. */
type Step = 'waiting' | 'ask' | 'loading' | 'done' | 'which' | 'same' | 'long' | 'absent' | 'silent' | 'unavailable' | 'failed';
const nameOf = (l: Language) => LANGUAGES[l][0];

const WHY: Partial<Record<Step, string>> = {
  which: 'Não reconheci o idioma do trecho. Escolha-o acima.',
  long: 'O trecho é longo demais para traduzir de uma vez. Escolha um menor.',
  absent: 'Este navegador não tem tradutor. No Android, ele vem no Chrome a partir da versão 161: veja se há atualização na Play Store.',
  silent: 'O tradutor do Chrome não respondeu. Tente de novo daqui a pouco.',
  unavailable: 'O Chrome não oferece esta tradução neste aparelho agora. Pode ser o aparelho, falta de espaço, ou a Economia de dados ligada fora do Wi-Fi.',
  failed: 'Não consegui traduzir. Se os idiomas ainda não foram baixados, é preciso internet.',
};

/** The translation of what is chosen, in the place of its bar: the passage stays chosen, and closing this brings the bar back. */
export function Translation({ pages, range, epub, onCopy, onClose }: { pages: Page[]; range: Range; epub: boolean; onCopy: (text: string) => void; onClose: () => void }) {
  const asked = useMemo(() => askedOf(pages, range, epub), [pages, range, epub]);
  const [from, setFrom] = useState(asked.from);
  const [into, setInto] = useState<Language | null>(null); // until it is known what was chosen last time
  const [step, setStep] = useState<Step>('waiting');
  const [part, setPart] = useState<number | null>(null);
  const [said, setSaid] = useState<string[]>([]);
  const turn = useRef(0); // what an earlier choice of languages still brings is not shown

  useEffect(() => { setting('translateInto').catch(() => undefined).then((l) => setInto(l ?? 'pt')); }, []);
  useEffect(() => onDownload(setPart), []);
  useEffect(() => () => { turn.current = -1; }, []);

  const run = async (from: Language, into: Language, mine: number) => {
    const still = () => turn.current === mine;
    setStep('loading');
    try {
      const translator = await translatorOf(from, into);
      for (const text of [asked.text, asked.sentence].filter(Boolean)) {
        if (!still()) return;
        const one = await translate(translator, text);
        if (still()) setSaid((all) => [...all, one]);
      }
      if (still()) setStep('done');
    } catch (e) {
      const { name } = e as Error;
      if (still()) setStep(name === 'NotAllowedError' ? 'ask' : name === 'NotSupportedError' ? 'unavailable' : 'failed');
    }
  };
  const begin = async () => {
    if (!into) return;
    const mine = ++turn.current;
    setSaid([]);
    setPart(null);
    if (asked.text.length > LONGEST) return setStep('long');
    if (!from) return setStep('which');
    if (from === into) return setStep('same');
    setStep('waiting');
    const ready = await readiness(from, into);
    if (turn.current !== mine) return;
    if (ready === 'available' || ready === 'downloading') run(from, into, mine);
    else setStep(ready === 'downloadable' ? 'ask' : ready);
  };
  useEffect(() => { begin(); }, [from, into, asked]);

  const elsewhere = ['absent', 'silent', 'unavailable', 'failed'].includes(step);
  const select = (name: string, value: Language | null, onChange: (l: Language) => void) => (
    <select className="field !text-sm h-11 min-w-0 flex-1" aria-label={name} value={value ?? ''} onChange={(e) => onChange(e.target.value as Language)}>
      {!value && <option value="" disabled>idioma…</option>}
      {ALL.map((l) => <option key={l} value={l}>{nameOf(l)}</option>)}
    </select>
  );
  return (
    <>
      <div className="flex items-center gap-1.5 shrink-0">
        {select('Traduzir de', from, setFrom)}
        <span aria-hidden className="text-muted">→</span>
        {select('Traduzir para', into, (l) => { setInto(l); setSetting('translateInto', l).catch(() => {}); })}
        <button className="btn w-11 h-11 shrink-0" aria-label="Fechar a tradução" onClick={onClose}>✕</button>
      </div>
      <div className="min-h-0 overflow-y-auto overscroll-contain space-y-2 px-1.5" data-translation={step}>
        {said[0] && <p className={`quote whitespace-pre-line ${asked.sentence ? 'font-semibold' : ''}`}>{said[0]}</p>}
        {said[1] && <p className="quote border-t border-line pt-2">{said[1]}</p>}
        {step === 'waiting' && <p className="text-sm text-muted">Traduzindo…</p>}
        {step === 'loading' && (part === null || part >= 1 ? <p className="text-sm text-muted">Traduzindo…</p> : <p className="text-sm text-muted">Baixando os idiomas… {Math.round(part * 100)}%</p>)}
        {step === 'ask' && <p className="text-sm">Na primeira vez, o Chrome baixa os idiomas para traduzir de {nameOf(from!)} para {nameOf(into!)}. Depois, funciona sem internet.{!navigator.onLine && ' Agora este aparelho está sem internet.'}</p>}
        {step === 'same' && <p className="text-sm">O trecho parece já estar em {nameOf(into!)}. Se não está, escolha acima de qual idioma traduzir.</p>}
        {WHY[step] && <p className="text-sm">{WHY[step]}</p>}
      </div>
      {(step === 'ask' || step === 'done' || elsewhere) && (
        <div className="flex flex-wrap gap-1.5 shrink-0 [&_.btn]:h-11 [&_.btn]:!text-sm">
          {step === 'ask' && <button className="btn btn-primary" onClick={() => run(from!, into!, ++turn.current)}>Baixar e traduzir</button>}
          {step === 'done' && <button className="btn" onClick={() => onCopy(said[0])}>Copiar a tradução</button>}
          {(step === 'silent' || step === 'failed') && <button className="btn" onClick={() => begin()}>Tentar de novo</button>}
          {/* The text only leaves here by the user's hand, to the program that they choose in the list of Android. */}
          {elsewhere && 'share' in navigator && <button className="btn" onClick={() => navigator.share({ text: asked.text }).catch(() => {})}>Abrir em outro aplicativo</button>}
        </div>
      )}
    </>
  );
}
