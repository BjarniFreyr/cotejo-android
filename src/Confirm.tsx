import { ReactNode, useState } from 'react';
import { createPortal } from 'react-dom';
import { tr } from './lang';
import { Box } from './View';

export interface Question { title: string; /** What happens, a paragraph each. */ said: string[]; /** What the button that does it says: the act, and not “OK”. */ yes: string; /** It takes something away. */ danger?: boolean }

/** Asks before something that is not to be done by a slip of the finger. Closing the box, in any way, is a no. The first of what this gives has to be shown. */
export function useConfirm(): [box: ReactNode, confirm: (question: Question) => Promise<boolean>] {
  const [asked, setAsked] = useState<(Question & { answer: (yes: boolean) => void }) | null>(null);
  const done = (yes: boolean) => { asked?.answer(yes); setAsked(null); };
  // Outside of where it was asked, so that nothing there moves to give it a place.
  const box = asked && createPortal(
    <Box name={asked.title} className="!top-[16dvh] inset-x-0 mx-auto w-[460px]" onClose={() => done(false)}>
      <h2 className="title break-words">{asked.title}</h2>
      {asked.said.map((s) => <p key={s} className="text-sm leading-relaxed break-words">{s}</p>)}
      <div className="flex flex-wrap justify-end gap-2">
        <button className="btn !px-5" onClick={() => done(false)}>{tr`Cancelar`}</button>
        <button className={`btn !px-5 ${asked.danger ? 'btn-danger !border-[#7f2d2d]' : 'btn-primary'}`} data-yes onClick={() => done(true)}>{asked.yes}</button>
      </div>
    </Box>, document.body);
  return [box, (question) => new Promise((answer) => setAsked({ ...question, answer }))];
}
