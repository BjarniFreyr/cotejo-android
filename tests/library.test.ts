import { expect, test } from 'bun:test';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pack } from './book';
import { add, address, agree, at, b, fine, folder, go, handle, library, press, quote, settled, text } from './setup';

const RED = 'rgb(255, 102, 102)';
const YELLOW = 'rgb(255, 212, 0)';
const marks = (color: string) => b.run<number>(`[...document.querySelectorAll('[data-page] > .cover')].filter((e) => e.style.background === "${color}").length`);
const mark = async (line = 4) => { await b.drag(await at(line, 0), [await at(line, 3)], { hold: 600 }); await press('Destacar em vermelho'); };

test('a new package takes the place of the old one, and what was done here stays over it', async () => {
  const size = readFileSync(join(folder, 'book.pdf')).length;
  await press('Fechar');
  await library();
  writeFileSync(join(folder, 'zotero.stacks'), pack(12, size, [[1, 6, 0, 3], [1, 8, 0, 3]]));
  await add('zotero.stacks');
  expect(await text()).toContain('Pacote de “An Invented Book” atualizado.');
  await press('An Invented Book');
  await settled();
  expect(await marks(YELLOW)).toBe(2);
  await b.tap(await at(6, 1));
  await press('Mudar para vermelho');
  await b.tap(await at(8, 1));
  await press('Excluir');
  await mark(10);
  expect([await marks(YELLOW), await marks(RED)]).toEqual([0, 2]);
  await press('Fechar');
  await library();
  // Cotejo gives other numbers to the same highlights, and one more came.
  writeFileSync(join(folder, 'zotero.stacks'), pack(12, size, [[1, 12, 0, 3], [1, 8, 0, 3], [1, 6, 0, 3]], 'The Same Book'));
  await add('zotero.stacks');
  await press('The Same Book');
  await settled();
  expect([await marks(YELLOW), await marks(RED)]).toEqual([1, 2]);
  await press('Fechar');
  await library();
  // Without them in Zotero, what was changed has where to be kept, but not where to be shown.
  await add('book.stacks');
  await press('An Invented Book');
  await settled();
  expect(await text()).toContain('2 destaques que não estão mais neste pacote');
  expect(await marks(RED)).toBe(1);
  fine();
});

test('a highlight of Zotero can cover another passage, also after a new package', async () => {
  const size = readFileSync(join(folder, 'book.pdf')).length;
  const again = async () => {
    await press('Fechar');
    await library();
    writeFileSync(join(folder, 'zotero.stacks'), pack(12, size, [[1, 6, 0, 3]]));
    await add('zotero.stacks');
    await press('An Invented Book');
    await settled();
  };
  await again();
  await b.tap(await at(6, 1));
  const [from, own, to] = [await handle('end'), await at(6, 3, 1, 0.95), await at(6, 6, 1, 0.95)];
  await b.drag(from, [{ x: from.x + to.x - own.x, y: from.y }]);
  expect(await quote()).toBe('Line 6 is here only to fill');
  await again();
  expect(await marks(YELLOW)).toBe(1);
  await b.tap(await at(6, 6));
  expect(await quote()).toBe('Line 6 is here only to fill');
  await press('Excluir');
  expect(await marks(YELLOW)).toBe(0);
  await press('Desfazer');
  expect(await marks(YELLOW)).toBe(1);
  fine();
});

test('the highlights survive the book being deleted, and all being lost when there is a copy', async () => {
  await mark();
  await press('Fechar');
  await library();
  await b.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: folder });
  await press('Fazer uma cópia');
  const copy = await b.until('the copy', () => readdirSync(folder).find((f) => f.startsWith('cópia do leitor') && f.endsWith('.json')));
  await b.until('what it says', async () => (await text()).includes('nada mudou desde então'));

  await press('Excluir An Invented Book');
  expect(await agree(false)).toContain('1 destaque feito aqui continua guardado');
  expect(await text()).toContain('An Invented Book');
  await press('Excluir An Invented Book');
  await agree();
  await b.until('the book to go', async () => !(await text()).includes('An Invented Book ') && (await text()).includes('Escolha o PDF'));
  expect(await b.run<number>('navigator.storage.getDirectory().then((d) => d.getDirectoryHandle("stacks-leitor")).then(async (d) => { let n = 0; for await (const _ of d.keys()) n++; return n; })')).toBe(0);
  await add('book.pdf', 'book.stacks');
  expect(await text()).toContain('1 destaque feito aqui');

  await go('about:blank');
  await b.send('Storage.clearDataForOrigin', { origin: new URL(address()).origin, storageTypes: 'all' });
  await go(address());
  await library();
  await add(copy, 'book.pdf', 'book.stacks');
  expect(await text()).toContain('1 destaque, código ou correção recuperado');
  await press('An Invented Book');
  await settled();
  expect(await marks(RED)).toBe(1);
  fine();
});

test('files that do not go together are refused, with the reason', async () => {
  await press('Fechar');
  await library();
  writeFileSync(join(folder, 'other.stacks'), pack(3, 999, [], 'Another Book'));
  writeFileSync(join(folder, 'letter.txt'), 'Dear reader');
  await add('other.stacks', 'letter.txt');
  expect(await text()).toContain('Falta o PDF de “Another Book”');
  expect(await text()).toContain('“letter.txt” não é um PDF, um EPUB nem um pacote do Cotejo.');
  // A PDF alone opens, without citations and without highlights.
  writeFileSync(join(folder, 'alone.pdf'), Buffer.concat([readFileSync(join(folder, 'book.pdf')), Buffer.from('\n')]));
  await add('alone.pdf');
  expect(await text()).toContain('sem o pacote');
  await press('alone');
  await settled();
  expect(await text()).toContain('alone');
  fine();
});
