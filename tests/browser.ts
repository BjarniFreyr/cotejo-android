// Edge without a window (with one, if `WINDOW` is set: some servers tell the two apart), driven by its own protocol. The touches go in where those of a screen do, so what scrolls is the browser itself.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PLACES = [process.env.BROWSER, 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'];
export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
export interface Point { x: number; y: number }

export async function launch() {
  const program = PLACES.find((p) => p && existsSync(p));
  if (!program) throw new Error('No Edge or Chrome: say where it is in BROWSER.');
  const folder = mkdtempSync(join(tmpdir(), 'leitor-'));
  const child = spawn(program, [...(process.env.WINDOW ? [] : ['--headless=new']), '--remote-debugging-port=0', `--user-data-dir=${folder}`, '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: 'ignore' });
  const until = async <T>(what: string, get: () => T | Promise<T>, ms = 8000): Promise<NonNullable<T>> => {
    for (const end = Date.now() + ms; ; await wait(50)) {
      const got = await get();
      if (got) return got;
      if (Date.now() > end) throw new Error(`Waited too long for ${what}`);
    }
  };
  const port = await until('the browser', () => { try { return readFileSync(join(folder, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch { return ''; } });
  const target = await until('a page', async () => ((await (await fetch(`http://127.0.0.1:${port}/json`)).json()) as { type: string; webSocketDebuggerUrl: string }[]).find((t) => t.type === 'page'));
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => socket.addEventListener('open', r));

  const waiting = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  const problems: string[] = [];
  const heard = new Map<string, (params: any) => void>();
  const dialogs: { message: string; accept: boolean }[] = [];
  let acceptDialogs = true;
  let last = 0;
  const send = (method: string, params: object = {}): Promise<any> => new Promise((resolve, reject) => {
    waiting.set(++last, { resolve, reject });
    socket.send(JSON.stringify({ id: last, method, params }));
  });
  socket.addEventListener('message', ({ data }) => {
    const m = JSON.parse(String(data));
    if (m.id) {
      const w = waiting.get(m.id)!;
      waiting.delete(m.id);
      if (m.error) w.reject(new Error(m.error.message)); else w.resolve(m.result);
    } else if (heard.has(m.method)) heard.get(m.method)!(m.params);
    else if (m.method === 'Runtime.exceptionThrown') problems.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    else if (m.method === 'Page.javascriptDialogOpening') {
      dialogs.push({ message: m.params.message, accept: acceptDialogs });
      send('Page.handleJavaScriptDialog', { accept: acceptDialogs });
    }
  });

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1204, height: 612, deviceScaleFactor: 2.125, mobile: true }); // the user's tablet
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const { userAgent } = await send('Browser.getVersion');
  /** The language of the browser, from the next page on: what the interface is in until the user chooses. */
  const speak = (acceptLanguage: string) => send('Emulation.setUserAgentOverride', { userAgent, acceptLanguage });
  await speak('pt-BR');
  // The protocol has no pen that touches: this makes pens of the touches that begin while `nextIsPen` is on.
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.nextIsPen = false;
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text) => { window.copy = text; } } });
    const pens = new Set();
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) addEventListener(type, (e) => {
      if (type === 'pointerdown' && window.nextIsPen) pens.add(e.pointerId);
      if (pens.has(e.pointerId)) Object.defineProperty(e, 'pointerType', { value: 'pen' });
    }, true);` });

  const run = async <T>(code: string): Promise<T> => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', points: Point[]) => send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p, id) => ({ ...p, id })) });

  return {
    send, run, until, problems, dialogs, touch, speak,
    on: (event: string, what: (params: any) => void) => { heard.set(event, what); },
    onDialogs: (accept: boolean) => { acceptDialogs = accept; },
    /** Whether the next touches are of a pen. */
    pen: (on: boolean) => run(`void (window.nextIsPen = ${on})`),
    async tap(at: Point) {
      await touch('touchStart', [at]);
      await wait(40);
      await touch('touchEnd', []);
      await wait(120);
    },
    /** From one point to others, holding still at first and at the end for some time. */
    async drag(from: Point, to: Point[], { hold = 0, rest = 0 } = {}) {
      await touch('touchStart', [from]);
      await wait(hold);
      let at = from;
      for (const next of to) {
        for (let i = 1; i <= 12; i++) {
          await touch('touchMove', [{ x: at.x + ((next.x - at.x) * i) / 12, y: at.y + ((next.y - at.y) * i) / 12 }]);
          await wait(16);
        }
        at = next;
      }
      await wait(rest);
      await touch('touchEnd', []);
      await wait(150);
    },
    async files(selector: string, files: string[]) {
      const { root } = await send('DOM.getDocument');
      const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector });
      await send('DOM.setFileInputFiles', { nodeId, files });
    },
    /** A picture, only when the folder for them is in SHOTS. */
    async shot(name: string) {
      if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, `${name}.png`), Buffer.from((await send('Page.captureScreenshot')).data, 'base64'));
    },
    async close() {
      const gone = new Promise((r) => child.once('exit', r));
      await send('Browser.close').catch(() => {});
      await Promise.race([gone, wait(5000)]);
      await wait(300);
      try { rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* the browser still has a file open; the system cleans its own folder */ }
    },
  };
}
