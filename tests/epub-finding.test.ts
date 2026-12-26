// The search and the lists of the panel in an EPUB, where a page is a whole chapter.
import { beforeEach, expect, test } from 'bun:test';
import { wait } from './browser';
import { Marked, begin, find, leave, pull, read, ready } from './epub';
import { current, hits, listed, searchFor } from './lists';
import { b, fine, press, quote, scrolled, text } from './setup';

beforeEach(begin);
/** That some words are on the glass, about a third of the way down. */
const seen = async (chapter: number, words: string) => { const p = await find(chapter, words); expect(p?.y).toBeGreaterThan(100); expect(p?.y).toBeLessThan(400); };

test('the text of an EPUB is searched, and the very words are gone to', async () => {
  await read();
  await press('Buscar no livro');
  await searchFor('PARAGRAFO 35 do capitulo');
  expect(await hits()).toEqual([expect.stringMatching(/^p\. 14\n.*Parágrafo 35 do capítulo 1 fala/)]);
  await b.run('void document.querySelector("[data-hit]").click()');
  await wait(600);
  await seen(1, 'Parágrafo 35 do');
  const box = await b.run<{ left: number; top: number; bottom: number }>('(() => { const { left, top, bottom } = [...document.querySelectorAll(".cover")].find((e) => e.style.outline).getBoundingClientRect(); return { left, top, bottom }; })()');
  const word = (await find(1, 'Parágrafo 35 do'))!;
  expect(Math.abs(box.left - word.x)).toBeLessThan(12);
  expect(word.y).toBeGreaterThan(box.top);
  expect(word.y).toBeLessThan(box.bottom);
  await b.shot('epub-search');
  // In the same chapter, but not read on from there: one comes back to where the search began.
  await searchFor('Sá. Depois segue até o fim'); // around the number of the note
  expect(await text()).toContain('52 lugares');
  await searchFor('parágrafo 9 do capítulo 2');
  await b.run('void document.querySelector("[data-hit]").click()');
  await wait(600);
  await seen(2, 'Parágrafo 9 do');
  expect(await current()).toStartWith('p. 21');
  await press('← Voltar');
  await wait(600);
  expect(await scrolled()).toBeLessThan(31);
  expect(await text()).not.toContain('← Voltar');
  fine();
});

test('without printed pages, a place says its chapter', async () => {
  leave({ printed: false });
  await read();
  await press('Buscar no livro');
  await searchFor('parágrafo 9 do capítulo 2');
  expect((await hits())[0]).toStartWith('“A terra”, § 10');
  fine();
});

test('the highlights of an EPUB are listed, and opened where they are', async () => {
  const marks: Marked[] = [
    { key: 'MARK0003', text: 'Parágrafo 5 do capítulo 2', cfi: 'epubcfi(/6/4!/4/12,/1:0,/1:25)', sort: '00001|00000600', color: '#ff6666', comment: 'Sobre a terra', tags: ['cod: terra'] },
    { key: 'MARK0002', text: 'O arco', cfi: 'epubcfi(/6/2!/4/2,/1:0,/1:6)', sort: '00000|00000000' },
  ];
  leave({ marks });
  await read();
  await pull(1, 'Depois segue', 'até o fim');
  await press('Destacar em verde');
  await press('Destaques');
  expect((await listed()).map((l) => l.text.split('\n')[1])).toEqual(['O arco', 'Depois segue até o fim,', 'Parágrafo 5 do capítulo 2']);
  await b.shot('epub-marks-list');
  await press('Com comentário');
  await b.run('void document.querySelector("[data-listed]").click()');
  await wait(800);
  await seen(2, 'Parágrafo 5 do');
  expect(await quote()).toBe('Parágrafo 5 do capítulo 2');
  expect(await b.run('document.querySelector("aside textarea").value')).toBe('Sobre a terra');
  expect(await b.run<number>('document.querySelectorAll("[data-edge]").length')).toBe(2);
  await press('← Voltar');
  await wait(600);
  expect(await scrolled()).toBeLessThan(31);
  await press('← Destaques');
  expect(await listed()).toHaveLength(1);
  fine();
});

test('the citations of a whole EPUB are listed, some at a time, and opened', async () => {
  await read();
  const cited = () => b.run<string[]>('[...document.querySelectorAll("[data-cited]")].map((e) => e.innerText)');
  expect(await text()).toContain('Neste trecho');
  await press('No livro todo');
  expect(await text()).toContain('52 citações');
  expect(await cited()).toHaveLength(50);
  await press('Mostrar mais 2');
  expect(await cited()).toHaveLength(52);
  await searchFor('luz sa');
  expect(await text()).toContain('52 citações');
  await searchFor('terra');
  expect(await cited()).toEqual([]);
  await searchFor('');
  await b.run('void document.querySelectorAll("[data-cited]")[45].click()'); // the sixth of the second chapter
  await wait(800);
  await seen(2, 'Parágrafo 6 do');
  expect(await quote()).toStartWith('Parágrafo 6 do capítulo 2');
  await press('← Voltar');
  await wait(600);
  expect(await scrolled()).toBeLessThan(31);
  await ready();
  fine();
});
