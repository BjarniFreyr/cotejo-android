import { ReactNode, RefObject, useEffect, useRef } from 'react';
import { tr } from './lang';

/** The paper that a book is read on. Its colours are in `index.css`, by `data-theme`, and nothing else knows of them: with another one, nothing is painted, drawn or measured again. */
export type Theme = 'white' | 'sepia' | 'night';
const THEMES: [Theme, string][] = [['white', tr`Branco`], ['sepia', tr`Sépia`], ['night', tr`Noturno`]];
export const [SMALLEST, LARGEST] = [0.5, 4];

/** A box over the page. A touch outside only closes it: the page under it does not get the touch. */
export function Box({ name, className, first, onClose, children }: { name: string; className: string; /** What takes the focus, when the box is only for writing in it. */ first?: RefObject<HTMLElement | null>; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current!.showModal();
    (first?.current ?? dialog.current!).focus(); // and not any field, which would open the keyboard over the page
  }, []);
  return (
    <dialog ref={dialog} tabIndex={-1} aria-label={name} onClose={(e) => { if (e.target === e.currentTarget) onClose(); /* and not that of a question asked from it, which React brings here too */ }} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      className={`card m-0 fixed top-16 small:top-2 p-0 max-w-[calc(100vw-16px)] max-h-[calc(100dvh-72px)] small:max-h-[calc(100dvh-16px)] overflow-y-auto text-[#e8ecf3] text-base shadow-xl outline-none ${className}`}>
      <div className="p-4 space-y-4 [&_.btn]:min-h-11 [&_.btn]:!text-sm [&_.btn]:!px-3">{children}</div>
    </dialog>
  );
}

/** What of the reading is seldom changed: the paper, the size, hiding the bar, and what the program measured. */
export function View({ epub, theme, zoom, onTheme, onZoom, onFocus, onMeasures, onClose }: { epub: boolean; theme: Theme; zoom: number; onTheme: (theme: Theme) => void; onZoom: (zoom: number) => void; onFocus: () => void; onMeasures: () => void; onClose: () => void }) {
  return (
    <Box name={tr`Aparência`} className="left-auto right-2 w-[340px] backdrop:bg-transparent" onClose={onClose}>
      <div role="group" aria-label={tr`Fundo da página`}>
        <p className="label">{tr`Fundo da página`}</p>
        <div className="flex gap-2">
          {THEMES.map(([t, name]) => (
            <button key={t} data-theme={t} aria-pressed={theme === t} className={`sheet flex-1 h-14 rounded border border-line text-sm ${theme === t ? 'outline-2 outline-offset-2 outline-accent font-semibold' : ''}`} onClick={() => onTheme(t)}>{name}</button>
          ))}
        </div>
      </div>
      <div role="group" aria-label={epub ? tr`Letra` : 'Zoom'}>
        <p className="label">{epub ? tr`Letra` : 'Zoom'}</p>
        <div className="flex items-center gap-2">
          <button className="btn w-12 !text-lg" aria-label={tr`Diminuir`} disabled={zoom <= SMALLEST} onClick={() => onZoom(zoom / 1.2)}>−</button>
          <span className="w-14 text-center text-sm tabular-nums" data-zoom>{Math.round(zoom * 100)}%</span>
          <button className="btn w-12 !text-lg" aria-label={tr`Aumentar`} disabled={zoom >= LARGEST} onClick={() => onZoom(zoom * 1.2)}>+</button>
          <Reset epub={epub} zoom={zoom} onZoom={onZoom} />
        </div>
      </div>
      <div className="flex gap-2">
        <button className="btn flex-1" onClick={onFocus}>{tr`Ocultar a barra`}</button>
        <button className="btn" onClick={onMeasures}>{tr`Medidas`}</button>
      </div>
      <p className="text-xs text-muted">{tr`Um toque numa parte da página sem texto também oculta e mostra a barra.`}</p>
    </Box>
  );
}

export const Reset = ({ epub, zoom, onZoom }: { epub: boolean; zoom: number; onZoom: (zoom: number) => void }) =>
  <button className="btn" disabled={zoom === 1} onClick={() => onZoom(1)}>{epub ? tr`Letra normal` : tr`Ajustar à largura`}</button>;
