// The real translator, in the real page. Its files are large, so this is only tried when asked: after `bun run copies`, with `IDIOMAS=dist/idiomas`, or
// over the published reader, with `ADDRESS`. Do it with `WINDOW=1` and the browser of the user in `BROWSER`: one without a window is not proof.
import { expect, test } from 'bun:test';
import { REAL, fresh, start } from './mozilla';
import { at, b, fine, press } from './setup';

test.skipIf(!REAL && !process.env.ADDRESS)('the translator of Firefox works in the page, with its rules', async () => {
  await start();
  await fresh();
  const until = async (name: string) => {
    const now = await b.until(name, async () => { const at = await b.run<string>('document.querySelector("[data-translation]")?.dataset.translation'); return (at === name || at === 'failed') && at; }, 50000);
    if (now !== name) throw new Error(await b.run('document.querySelector("[data-translation]").innerText'));
  };
  const box = () => b.run<string>('document.querySelector("[data-translation]").innerText');
  await b.drag(await at(4, 2), [], { hold: 600 });
  await press('Traduzir');
  await until('ask');
  await press('Baixar e traduzir');
  await until('done');
  await b.shot('real-word');
  console.log(await box());
  expect(await box()).toMatch(/^(frase|sentença)/i);
  // It is slowed four times: about what a tablet does.
  await press('Fechar a tradução');
  await b.tap(await at(8, 1));
  await b.drag(await at(1, 0), [await at(4, 8)], { hold: 600 });
  const from = Date.now();
  await press('Traduzir');
  await until('done');
  console.log(Date.now() - from, 'ms:', await box());
  expect(await box()).toMatch(/linha/);
  fine();
});
