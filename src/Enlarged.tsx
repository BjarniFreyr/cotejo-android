import { useEffect, useMemo, useRef, useState } from 'react';
import { tr } from './lang';
import { Picture, fill } from './pictures';
import { Scroller } from './Scroller';

const EDGE = 8;

/** A picture alone on the screen: whole at first, and then as large as the fingers make it. */
export function Enlarged({ file, picture, onClose }: { file: Blob; picture: Picture; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [view, setView] = useState({ width: 0, height: 0 });
  const [zoom, setZoom] = useState(1);
  useEffect(() => { dialog.current!.showModal(); }, []);
  const whole = Math.max(0.01, Math.min((view.width - 2 * EDGE) / picture.width, (view.height - 2 * EDGE) / picture.height));
  const [width, height] = [picture.width * whole * zoom, picture.height * whole * zoom];
  const tops = useMemo(() => [Math.max(EDGE, (view.height - height) / 2)], [view.height, height]);
  const change = (to: number) => setZoom(Math.min(4, Math.max(1, to)));
  return (
    <dialog ref={dialog} aria-label={picture.alt || tr`Figura`} onClose={onClose} className="m-0 p-0 w-full h-dvh max-w-none max-h-none bg-page text-white">
      <div className="h-full flex flex-col">
        <header className="flex items-center gap-2 p-2 border-b border-line bg-card [&_.btn]:!py-2 [&_.btn]:!px-3 [&_.btn]:!text-sm">
          <button className="btn" onClick={() => dialog.current!.close()}>{tr`Fechar a figura`}</button>
          <p className="flex-1 min-w-0 truncate text-sm text-muted">{picture.alt}</p>
          <button className="btn" aria-label={tr`Diminuir a figura`} onClick={() => change(zoom / 1.5)}>−</button>
          <button className="btn" aria-label={tr`Aumentar a figura`} onClick={() => change(zoom * 1.5)}>+</button>
        </header>
        <Scroller view={view} onView={setView} width={width} tops={tops} total={tops[0] + height + EDGE} zoom={zoom} target={null} topOf={() => 0} start={null} onZoom={change}
          onPlace={() => {}} onSheet={() => {}} onTap={() => {}} over={() => null}
          sheet={() => <Shown key="picture" file={file} picture={picture} style={{ top: tops[0], left: `max(${EDGE}px, calc(50% - ${width / 2}px))`, width, height }} />} />
      </div>
    </dialog>
  );
}

function Shown({ file, picture, style }: { file: Blob; picture: Picture; style: object }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => fill(box.current!, file, picture), [file, picture]);
  return <div ref={box} className="picture absolute" style={style} />;
}
