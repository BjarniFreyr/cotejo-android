// The translator of Firefox, in a worker of its own: it takes seconds and a lot of memory, and only leaves both when the worker ends. What it is told
// comes from `translator.ts`, and how it is set up is as in `translations-engine.worker.js` of Firefox.
import { decompress } from 'fzstd';
import { Bergamot, loadBergamot } from './bergamot';

export interface Order { engine: Blob; steps: { name: string; model: Blob; lex: Blob; vocab: Blob }[]; text: string; html: boolean }
export type Reply = { text: string } | { error: string };

const CONFIG = `\n${Object.entries({
  'beam-size': 1, normalize: '1.0', 'word-penalty': 0, 'max-length-break': 128, 'mini-batch-words': 1024, workspace: 128, 'max-length-factor': '2.0', 'skip-cost': true,
  'cpu-threads': 0, quiet: true, 'quiet-translation': true, 'gemm-precision': 'int8shiftAlphaAll', alignment: 'soft',
}).map(([name, value]) => `            ${name}: ${value}\n`).join('')}            `;

let engine: Promise<Bergamot> | null = null;
let service: InstanceType<Bergamot['BlockingService']> | null = null;
const models = new Map<string, { free: () => void; model: { delete: () => void } }>();

const start = async (from: Blob) => {
  const wasmBinary = await from.arrayBuffer();
  return new Promise<Bergamot>((then, fail) => {
    const made: Bergamot = loadBergamot({ INITIAL_MEMORY: 40 * 2 ** 20, wasmBinary, print() {}, onAbort: () => fail(new Error('abort')), onRuntimeInitialized: () => { Promise.resolve().then(() => then(made)); } });
  });
};

async function load(b: Bergamot, { name, model, lex, vocab }: Order['steps'][number]) {
  const memory = async (from: Blob, alignment: number) => {
    const bytes = decompress(new Uint8Array(await from.arrayBuffer()));
    const to = new b.AlignedMemory(bytes.length, alignment);
    to.getByteArrayView().set(bytes);
    return to;
  };
  const [weights, short, words] = [await memory(model, 256), await memory(lex, 64), await memory(vocab, 64)];
  const list = new b.AlignedMemoryList();
  list.push_back(words);
  const made = new b.TranslationModel(name.slice(0, 2), name.slice(2), CONFIG, weights, short, list, null);
  models.set(name, { model: made, free: () => { for (const o of [made, list, words, short, weights]) o.delete(); } });
}

async function translate({ engine: from, steps, text, html }: Order): Promise<string> {
  const b = await (engine ??= start(from));
  service ??= new b.BlockingService({ cacheSize: 0 });
  for (const [name, { free }] of models) if (!steps.some((s) => s.name === name)) { free(); models.delete(name); }
  for (const step of steps) if (!models.has(step.name)) await load(b, step);
  const [texts, options] = [new b.VectorString(), new b.VectorResponseOptions()];
  try {
    texts.push_back(text);
    options.push_back({ qualityScores: false, alignment: html, html });
    const [first, second] = steps.map((s) => models.get(s.name)!.model);
    const answers = second ? service.translateViaPivoting(first, second, texts, options) : service.translate(first, texts, options);
    const answer = answers.get(0);
    const said = answer.getTranslatedText();
    answer.delete();
    answers.delete();
    return said;
  } finally {
    texts.delete();
    options.delete();
  }
}

// The loader starts some things that nobody waits for: without this, what goes wrong there would never be known.
addEventListener('unhandledrejection', (e) => (self as unknown as Worker).postMessage({ error: String(e.reason) } satisfies Reply));

let last: Promise<unknown> = Promise.resolve(); // one at a time
addEventListener('message', ({ data }: MessageEvent<Order>) => {
  const reply = (r: Reply) => (self as unknown as Worker).postMessage(r);
  last = last.then(() => translate(data)).then((text) => reply({ text }), (e) => reply({ error: String(e) }));
});
