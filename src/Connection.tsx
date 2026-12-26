import { useSyncExternalStore } from 'react';
import { tr } from './lang';
import { useSync } from './sync';

const watch = (f: () => void) => { addEventListener('online', f); addEventListener('offline', f); return () => { removeEventListener('online', f); removeEventListener('offline', f); }; };
/** Whether there may be internet. Only a no is certain: there may be a network that leads nowhere. */
export const useOnline = () => useSyncExternalStore(watch, () => navigator.onLine);

/** Without internet, or talking to Zotero. Most of the time that is over at once, and `.late` says nothing of it. */
export function Connection({ small = false }: { /** Only the sign, over the corner of a button, which keeps its size. */ small?: boolean }) {
  const online = useOnline();
  const { busy } = useSync();
  const state = !online ? 'offline' : busy ? 'busy' : '';
  if (!state) return null;
  const said = online ? tr`Sincronizando` : tr`Sem internet`;
  const sign = online
    ? <span className="block w-3 h-3 rounded-full border-2 border-accent border-t-transparent animate-spin" />
    : <svg className="block w-4 h-4" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M8 5.2A4.6 4.6 0 0 1 14.6 8.6 3.4 3.4 0 0 1 16.6 14M13 15H6a3.7 3.7 0 0 1-.6-7.3M3 3l14 14" /></svg>;
  return small
    ? <span data-connection={state} className={`absolute -top-1.5 -right-1.5 rounded-full bg-card border border-line p-0.5 text-muted ${online ? 'late' : ''}`}>{sign}<span className="sr-only"> · {said}</span></span>
    : <span data-connection={state} className={`inline-flex items-center gap-1.5 text-sm text-muted whitespace-nowrap ${online ? 'late' : ''}`}>{sign}{said}</span>;
}
