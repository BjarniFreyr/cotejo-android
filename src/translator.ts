// The translator that goes with the program: the one of Firefox, which works in any browser. Its files come once from where Mozilla has them, and what
// is translated does not leave the device.
import Engine from './engine.ts?worker&inline';
import type { Order, Reply } from './engine';
import files from './languages.json';
import { dropPiece, keepPiece, pieceOf, piecesKept } from './store';
import type { Language } from './translate';
import { stepsOf } from './translate';

const FROM = 'https://firefox-settings-attachments.cdn.mozilla.net/'; // with those of Zotero and Koofr, the only addresses the page may reach: see the CSP
const PART = 1 << 20; // what is lost when the internet goes, at most
const AT_ONCE = 4;
const TRIES = 3;
const IDLE = 90_000; // ms: then the memory it takes, some 300 MB, goes back

interface Piece { path: string; size: number; hash: string }
const steps = files.steps as Record<string, { model: Piece; lex: Piece; vocab: Piece }>;
const nameOf = (p: Piece) => p.hash.slice(0, 24);
const all: Piece[] = [files.engine, ...Object.values(steps).flatMap((s) => [s.model, s.lex, s.vocab])];
/** Two steps through English have files of their own but for the vocabulary, which is the same both ways. */
const needed = (from: Language, to: Language) => [...new Map([files.engine, ...stepsOf(from, to).flatMap((s) => [steps[s].model, steps[s].lex, steps[s].vocab])].map((p) => [p.hash, p])).values()];

/** The message is for the user. */
export class Failed extends Error {}

/** How many bytes are still to come before it can translate; 0 when it can, and not when all came and were not yet put together. */
export async function missing(from: Language, to: Language): Promise<number> {
  const left = await Promise.all(needed(from, to).map(async (p) => (await pieceOf(nameOf(p)) ? 0 : Math.max(1, sizeOf(await lacking(partsOf(p)))))));
  return left.reduce((sum, size) => sum + size, 0);
}
const partsOf = (p: Piece) => Array.from({ length: Math.ceil(p.size / PART) }, (_, i) => ({ of: p, name: `${nameOf(p)}.${i}`, start: i * PART, end: Math.min(p.size, (i + 1) * PART) }));
const lacking = async <T extends { name: string }>(all: T[]): Promise<T[]> => {
  const there = await Promise.all(all.map((p) => pieceOf(p.name)));
  return all.filter((_, i) => !there[i]);
};
const sizeOf = (parts: { start: number; end: number }[]) => parts.reduce((sum, p) => sum + p.end - p.start, 0);

async function fetched(path: string, start: number, end: number): Promise<ArrayBuffer> {
  for (let turn = 1; ; turn++) {
    let status = 0;
    try {
      const answer = await fetch(FROM + path, { headers: { Range: `bytes=${start}-${end - 1}` }, cache: 'no-store', referrerPolicy: 'no-referrer', credentials: 'omit', signal: AbortSignal.timeout(120_000) });
      status = answer.status;
      if (status === 206) {
        const body = await answer.arrayBuffer();
        if (body.byteLength === end - start) return body;
      } else await answer.body?.cancel();
    } catch { /* the internet went, or it takes too long */ }
    if (status === 404 || status === 410 || status === 403) throw new Failed('O servidor da Mozilla já não tem os arquivos deste idioma. Veja se há uma versão nova do leitor.');
    if (turn === TRIES) throw new Failed('Sem internet, ou o servidor não respondeu. O que já veio ficou guardado: tente de novo para continuar.');
    await new Promise((r) => setTimeout(r, turn * 1000));
  }
}
const digest = async (body: ArrayBuffer) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', body))].map((b) => b.toString(16).padStart(2, '0')).join('');
const noRoom = (e: unknown) => ((e as Error).name === 'QuotaExceededError' ? new Failed('Não há espaço neste aparelho para os idiomas.') : e);

const heard = new Set<(part: number) => void>();
/** Says how much of what was missing has come, from 0 to 1, until what it gives is called. */
export const onDownload = (then: (part: number) => void) => { heard.add(then); return () => { heard.delete(then); }; };

let bringing: Promise<void> = Promise.resolve();
let asked = 0;
/** Whether something is coming now: who asks for a translation meanwhile waits for it too. */
export const isBringing = () => asked > 0;
/** Brings what is missing. It goes on if nobody waits for it any more, and what is asked twice comes once. */
export function bring(from: Language, to: Language): Promise<void> {
  const mine = bringing.catch(() => {}).then(() => comes(needed(from, to)));
  bringing = mine;
  asked++;
  return mine.finally(() => { asked--; });
}
async function comes(wanted: Piece[]) {
  await navigator.storage.persist().catch(() => false);
  const now = new Set(all.flatMap((p) => [nameOf(p), ...partsOf(p).map((part) => part.name)]));
  for (const name of (await piecesKept()).keys()) if (!now.has(name)) await dropPiece(name); // of another version of the program
  const pieces = await lacking(wanted.map((p) => ({ ...p, name: nameOf(p) })));
  const parts = await lacking(pieces.flatMap(partsOf));
  const total = sizeOf(parts);
  let done = 0;
  const tell = () => heard.forEach((then) => then(total ? done / total : 1));
  tell();
  const waiting = [...parts];
  let wrong = false;
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let part = waiting.shift(); part && !wrong; part = waiting.shift()) {
      try {
        await keepPiece(part.name, await fetched(part.of.path, part.start, part.end));
      } catch (e) { wrong = true; throw noRoom(e); }
      done += part.end - part.start;
      tell();
    }
  }));
  for (const p of pieces) {
    const body = await new Blob((await Promise.all(partsOf(p).map((part) => pieceOf(part.name)))).map((part) => part ?? '')).arrayBuffer();
    const good = await digest(body) === p.hash;
    try {
      if (good) await keepPiece(nameOf(p), body);
    } catch (e) { throw noRoom(e); }
    for (const part of partsOf(p)) await dropPiece(part.name);
    if (!good) throw new Failed('Um arquivo chegou com defeito e foi descartado. Tente de novo.');
  }
}

/** How much the languages take here. */
export const taken = async () => [...(await piecesKept()).values()].reduce((sum, size) => sum + size, 0);
export async function forget() {
  rest();
  await bringing.catch(() => {});
  for (const name of (await piecesKept()).keys()) await dropPiece(name);
}

// --------------------------------------------------------------------------- translating

interface Running { worker: Worker; waiting: { then: (text: string) => void; fail: (e: Error) => void }[] }
let engine: Running | null = null;
let idle = 0;
function rest(why = new Failed('A tradução parou.')) {
  clearTimeout(idle);
  engine?.worker.terminate();
  engine?.waiting.forEach((w) => w.fail(why));
  engine = null;
}
function started(): Running {
  if (engine) return engine;
  const mine: Running = { worker: new Engine({ name: 'tradutor' }), waiting: [] };
  engine = mine;
  const broken = () => { if (engine === mine) rest(new Failed('O tradutor não conseguiu trabalhar. Pode ser falta de memória neste aparelho: feche outros programas e tente de novo.')); };
  mine.worker.onmessage = ({ data }: MessageEvent<Reply>) => {
    if ('error' in data) return broken(); // what is left of it cannot be trusted
    mine.waiting.shift()?.then(data.text);
    if (!mine.waiting.length) { clearTimeout(idle); idle = window.setTimeout(() => rest(), IDLE); }
  };
  mine.worker.onerror = (e) => { e.preventDefault(); broken(); };
  return mine;
}
/** What takes that much memory is the first thing for which Android closes a program that is not seen. */
export const restHidden = () => {
  const hide = () => { if (document.hidden && !engine?.waiting.length) rest(); };
  document.addEventListener('visibilitychange', hide);
  return () => { document.removeEventListener('visibilitychange', hide); rest(); };
};

/** With `html`, what is bold in the text is bold in the translation. */
export async function translate(from: Language, to: Language, text: string, html = false): Promise<string> {
  const file = async (p: Piece) => {
    const there = await pieceOf(nameOf(p));
    if (!there) throw new Failed('Os idiomas já não estão neste aparelho. Tente de novo para baixá-los.');
    return there;
  };
  const order: Order = {
    engine: await file(files.engine), text, html,
    steps: await Promise.all(stepsOf(from, to).map(async (name) => ({ name, model: await file(steps[name].model), lex: await file(steps[name].lex), vocab: await file(steps[name].vocab) }))),
  };
  clearTimeout(idle);
  const { worker, waiting } = started();
  return new Promise<string>((then, fail) => { waiting.push({ then, fail }); worker.postMessage(order); }).then((said) => said.trim());
}
