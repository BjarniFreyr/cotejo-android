// Puts the files with which the reader translates beside it, in `dist/idiomas`: the server of Mozilla gives them to Firefox alone, among the browsers,
// and their licence lets them be given again. What the site has already comes from there (`SITE`), so that the reader does not lose what Mozilla takes
// away, and the rest from Mozilla. Only what has the SHA-256 of `src/languages.json` is taken, and one that is missing stops the publication.
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { engine, steps } from '../src/languages.json';

const TO = `${import.meta.dir}/../dist/idiomas`;
const SITE = process.env.SITE?.replace(/\/?$/, '/');
const from = { site: 0, mozilla: 0 };
const waiting = [...new Map([engine, ...Object.values(steps).flatMap((s) => Object.values(s))].map((f) => [f.hash, f])).values()];

async function body(address: string, hash: string): Promise<Uint8Array | null> {
  for (let turn = 1; turn <= 3; turn++) {
    try {
      const answer = await fetch(address, { signal: AbortSignal.timeout(120_000) });
      if (answer.status === 404) return null;
      const file = answer.ok && new Uint8Array(await answer.arrayBuffer());
      if (file && createHash('sha256').update(file).digest('hex') === hash) return file;
    } catch { /* tried again */ }
  }
  return null;
}
mkdirSync(TO, { recursive: true });
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let f = waiting.shift(); f; f = waiting.shift()) {
    const here = SITE ? await body(`${SITE}idiomas/${f.hash}.bin`, f.hash) : null;
    const file = here ?? await body(`https://firefox-settings-attachments.cdn.mozilla.net/${f.path}`, f.hash);
    if (!file) throw new Error(`Neither the site nor Mozilla has ${f.path} as it should be`);
    writeFileSync(`${TO}/${f.hash}.bin`, file);
    from[here ? 'site' : 'mozilla']++;
  }
}));
writeFileSync(`${TO}/LEIAME.txt`, `Cópias, sem mudança, do tradutor do Firefox (Bergamot) e de seus idiomas, feitos pela Mozilla.
Licença: Mozilla Public License 2.0, https://mozilla.org/MPL/2.0/ (também em ../licencas.txt).
Código-fonte, e como os modelos são feitos: https://github.com/mozilla/translations
Este leitor não é da Mozilla, nem tem o apoio dela.

Cada arquivo tem por nome o seu SHA-256. Como se chamam na Mozilla:
${[engine, ...Object.values(steps).flatMap((s) => Object.values(s))].map((f) => `${f.hash}  ${f.path}`).filter((l, i, all) => all.indexOf(l) === i).join('\n')}
`);
console.log(`${from.site} files from the site, ${from.mozilla} from Mozilla`);
