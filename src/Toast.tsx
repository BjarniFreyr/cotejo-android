import { useEffect, useRef } from 'react';
import { tr } from './lang';
import { isPalm } from './Selection';

const STAYS = 5000; // ms

/**
 * What was just done, at the foot of the pages, with what most often comes next, for some seconds. Whoever shows it takes it away when something
 * else is done, so its undoing is always of what it says.
 */
export function Toast({ said, onCodes, onComment, onUndo, onGone }: { said: string; /** Only for a highlight that was just made. */ onCodes?: () => void; onComment?: () => void; onUndo: () => void; onGone: () => void }) {
  const timer = useRef(0);
  const palm = useRef(false);
  const stay = () => {
    clearTimeout(timer.current);
    timer.current = window.setTimeout(onGone, STAYS);
  };
  useEffect(() => { stay(); return () => clearTimeout(timer.current); }, []);
  return (
    // A finger on it begins its time again, so that it does not leave from under it. The hand that holds the pen rests about here, and says nothing.
    <div data-toast className="card pointer-events-auto max-w-full p-1.5 pl-4 flex items-center gap-1.5 shadow-xl select-none [&_.btn]:h-11 [&_.btn]:!px-3.5 [&_.btn]:!text-sm"
      onPointerDown={(e) => { palm.current = isPalm(e); stay(); }} onClickCapture={(e) => { if (palm.current) e.stopPropagation(); }}>
      <p className="min-w-0 truncate mr-1.5 text-sm" role="status">{said}</p>
      {onCodes && <button className="btn" onClick={onCodes}>{tr`Códigos`}</button>}
      {onComment && <button className="btn" onClick={onComment}>{tr`Comentar`}</button>}
      <button className="btn" onClick={onUndo}>{tr`Desfazer`}</button>
    </div>
  );
}
