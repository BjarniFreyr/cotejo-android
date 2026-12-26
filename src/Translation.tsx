import { useEffect, useMemo, useRef, useState } from 'react';
import type { Page } from './book';
import { LANG, tr } from './lang';
import { setSetting, setting } from './store';
import type { Range } from './text';
import { ALL, LANGUAGES, LONGEST, Language, askedOf, bitsOf, marked, unmarked } from './translate';
import { Failed, bring, isBringing, missing, onDownload, translate } from './translator';

/** `ask` is that the languages have to come from the internet, and they are large: the user may not want it now. */
type Step = 'waiting' | 'ask' | 'bringing' | 'done' | 'which' | 'same' | 'long' | 'failed';
const nameOf = (l: Language) => LANGUAGES[l][0];

const WHY: Partial<Record<Step, string>> = {
  which: tr`Não reconheci o idioma do trecho. Escolha-o acima.`,
  long: tr`O trecho é longo demais para traduzir de uma vez. Escolha um menor.`,
};

/** The translation of what is chosen, in the place of its bar: the passage stays chosen, and closing this brings the bar back. */
export function Translation({ pages, range, epub, onCopy, onClose }: { pages: Page[]; range: Range; epub: boolean; onCopy: (text: string) => void; onClose: () => void }) {
  const asked = useMemo(() => askedOf(pages, range, epub), [pages, range, epub]);
  const [from, setFrom] = useState(asked.from);
  const [into, setInto] = useState<Language | null>(null); // until it is known what was chosen last time
  const [step, setStep] = useState<Step>('waiting');
  const [part, setPart] = useState(0);
  const [size, setSize] = useState(0);
  const [why, setWhy] = useState('');
  const [said, setSaid] = useState('');
  const [sentence, setSentence] = useState<ReturnType<typeof unmarked>['sentence']>([]); // that of a word
  const turn = useRef(0); // what an earlier choice of languages still brings is not shown

  useEffect(() => { setting('translateInto').catch(() => undefined).then((l) => setInto(l ?? LANG)); }, []);
  useEffect(() => onDownload(setPart), []);
  useEffect(() => () => { turn.current = -1; }, []);

  /** `coming` is that the user asked for what is missing. */
  const begin = async (coming = false) => {
    if (!into) return;
    const mine = ++turn.current;
    const still = () => turn.current === mine;
    setSaid('');
    setSentence([]);
    setPart(0);
    if (asked.text.length > LONGEST) return setStep('long');
    if (!from) return setStep('which');
    if (from === into) return setStep('same');
    setStep('waiting');
    try {
      const already = coming || isBringing(); // asked first: it may end while what is missing is counted
      const left = await missing(from, into);
      if (!still()) return;
      if (left && !already) { setSize(left); setStep('ask'); return; }
      if (left) {
        setStep('bringing');
        await bring(from, into);
        if (!still()) return;
        setStep('waiting');
      }
      if (asked.sentence) {
        const { word, sentence } = unmarked(await translate(from, into, marked(asked.sentence, asked.at), true));
        const alone = word || await translate(from, into, asked.text);
        if (!still()) return;
        setSaid(alone);
        setSentence(sentence);
      } else for (const bit of bitsOf(asked.text)) {
        const one = await translate(from, into, bit);
        if (!still()) return;
        setSaid((all) => (all ? `${all} ${one}` : one));
      }
      setStep('done');
    } catch (e) {
      if (!still()) return;
      setWhy(e instanceof Failed ? e.message : tr`Não consegui traduzir.`);
      setStep('failed');
    }
  };
  useEffect(() => { begin(); }, [from, into, asked]);

  const mb = `${Math.max(1, Math.round(size / 2 ** 20))} MB`;
  const select = (name: string, value: Language | null, onChange: (l: Language) => void) => (
    <select className="field !text-sm h-11 min-w-0 flex-1" aria-label={name} value={value ?? ''} onChange={(e) => onChange(e.target.value as Language)}>
      {!value && <option value="" disabled>{tr`idioma…`}</option>}
      {ALL.map((l) => <option key={l} value={l}>{nameOf(l)}</option>)}
    </select>
  );
  return (
    <>
      <div className="flex items-center gap-1.5 shrink-0">
        {select(tr`Traduzir de`, from, setFrom)}
        <span aria-hidden className="text-muted">→</span>
        {select(tr`Traduzir para`, into, (l) => { setInto(l); setSetting('translateInto', l).catch(() => {}); })}
        <button className="btn w-11 h-11 shrink-0" aria-label={tr`Fechar a tradução`} onClick={onClose}>✕</button>
      </div>
      <div className="min-h-0 overflow-y-auto overscroll-contain space-y-2 px-1.5" data-translation={step}>
        {said && <p className={`quote ${sentence.length ? 'font-semibold' : ''}`}>{said}</p>}
        {sentence.length > 0 && <p className="quote border-t border-line pt-2">{sentence.map((s, i) => (s.on ? <b key={i} className="text-white">{s.text}</b> : s.text))}</p>}
        {step === 'waiting' && <p className="text-sm text-muted">{tr`Traduzindo…`}</p>}
        {step === 'bringing' && <p className="text-sm text-muted tabular-nums">{tr`Baixando os idiomas… ${Math.floor(part * 100)}%. Pode fechar esta caixa e continuar a ler.`}</p>}
        {step === 'ask' && <p className="text-sm">{tr`Para traduzir de ${nameOf(from!)} para ${nameOf(into!)}, é preciso baixar ${mb}, do tradutor do Firefox. É só uma vez: depois funciona sem internet, e o texto não sai do aparelho.`}{!navigator.onLine && ` ${tr`Agora este aparelho está sem internet.`}`}</p>}
        {step === 'same' && <p className="text-sm">{tr`O trecho parece já estar em ${nameOf(into!)}. Se não está, escolha acima de qual idioma traduzir.`}</p>}
        {WHY[step] && <p className="text-sm">{WHY[step]}</p>}
        {step === 'failed' && <p className="text-sm">{why}</p>}
      </div>
      {step !== 'waiting' && step !== 'bringing' && (
        <div className="flex flex-wrap gap-1.5 shrink-0 [&_.btn]:h-11 [&_.btn]:!text-sm">
          {step === 'ask' && <button className="btn btn-primary" onClick={() => begin(true)}>{tr`Baixar e traduzir`}</button>}
          {step === 'done' && <button className="btn" onClick={() => onCopy(said)}>{tr`Copiar a tradução`}</button>}
          {step === 'failed' && <button className="btn" onClick={() => begin(true)}>{tr`Tentar de novo`}</button>}
          {/* Another translator may do better, or read what this one cannot. The text only leaves here by the user's hand, to the program that they choose in the list of Android. */}
          {'share' in navigator && <button className="btn" onClick={() => navigator.share({ text: asked.text }).catch(() => {})}>{tr`Abrir em outro aplicativo`}</button>}
        </div>
      )}
    </>
  );
}
