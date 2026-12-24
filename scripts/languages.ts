// Writes `src/languages.json`: the files with which the reader translates, as Firefox has them now, each with its size and its SHA-256. They stay
// where Mozilla has them, and the reader takes only what has these. Run it (`bun run languages`) if one of them is no longer there, and try the result.
import { writeFileSync } from 'node:fs';
import { ALL } from '../src/translate';

const read = async (name: string) => (await (await fetch(`https://firefox.settings.services.mozilla.com/v1/buckets/main/collections/${name}/records`)).json()).data as any[];
/** `3.0a1` is not for everybody yet. */
const ready = (r: any) => /^\d+(\.\d+)*$/.test(r.version) && !r.filter_expression;
const newest = (all: any[]) => all.filter(ready).sort((a, b) => b.version.localeCompare(a.version, 'en', { numeric: true }))[0];
const file = ({ attachment: { location, size, hash } }: any) => ({ path: location, size, hash });

const [engines, models] = await Promise.all([read('translations-wasm'), read('translations-models-v2')]);
const steps: Record<string, object> = {};
for (const other of ALL.filter((l) => l !== 'en')) for (const [from, to] of [[other, 'en'], ['en', other]]) {
  const of = (type: string) => file(newest(models.filter((r) => r.sourceLanguage === from && r.targetLanguage === to && r.fileType === type && r.architecture === 'base-memory')));
  steps[from + to] = { model: of('model'), lex: of('lex'), vocab: of('vocab') };
}
// The engine goes with `src/bergamot.js`: a new version of one asks for the other.
const engine = newest(engines.filter((r) => r.name === 'bergamot-translator' && r.release === 'v0.6.0'));
writeFileSync(`${import.meta.dir}/../src/languages.json`, `${JSON.stringify({ engine: file(engine), steps }, null, 1)}\n`);
