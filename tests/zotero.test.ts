import { beforeEach, expect, test } from 'bun:test';
import { inZotero } from './book';
import { wait } from './browser';
import { add, agree, at, b, fine, inSettings, go, address, library, press, quote, settled, text } from './setup';
import { ATTACHMENT, BLUE, KEY, RED, YELLOW, addPack, connectTo, inTheComputer, mark, marks, only, open, panel, read, still, syncNow, write, zotero } from './zotero';

beforeEach(async () => {
  await open();
  await press('Fechar');
  await library();
});

test('a highlight made here goes to where Zotero would put it, only after the user lets it', async () => {
  await addPack();
  await connectTo(false);
  await read();
  await mark(6);
  await panel();
  await syncNow();
  expect(await text()).toContain('1 mudança espera o envio');
  expect(zotero.posts()).toEqual([]);
  await b.run('document.querySelector("input[type=checkbox]").click()');
  await agree(false);
  expect(await b.run('document.querySelector("input[type=checkbox]").checked')).toBe(false);
  expect(zotero.posts()).toEqual([]);
  await b.run('document.querySelector("input[type=checkbox]").click()');
  const said = await agree();
  expect(said).toContain('“leitora de teste”');
  expect(said).toContain('Há 1 mudança esperando.');
  await b.until('it to arrive', () => zotero.items.size);
  await still();
  const made = only();
  expect(made).toMatchObject({ itemType: 'annotation', parentItem: ATTACHMENT, annotationType: 'highlight', annotationColor: '#ff6666', annotationComment: '', tags: [], ...inZotero(1, 6, 0, 3) });
  expect(made.key).toMatch(/^[2-9A-NP-Z]{8}$/);
  expect(await text()).not.toContain('espera o envio');
  expect(await marks(RED)).toBe(1);
  await b.shot('zotero-panel');
  // Later changes go by themselves, only what changed; and the key is never in an address.
  await b.tap(await at(6, 1));
  await write('visto');
  await b.until('the comment', () => only().annotationComment === 'visto', 12000);
  expect(Object.keys(zotero.posts().at(-1)!.body[0]).sort()).toEqual(['annotationComment', 'key', 'version']);
  expect(zotero.asked.filter((a) => a.url.includes(KEY))).toEqual([]);
  fine();
});

test('what changed in the computer comes, and joins what was done here', async () => {
  inTheComputer('MARK0002', [1, 6, 0, 3]);
  inTheComputer('MARK0003', [1, 8, 0, 3]);
  await addPack([[1, 6, 0, 3], [1, 8, 0, 3], [1, 14, 0, 3, true]]);
  await connectTo();
  await read();
  expect(await marks(YELLOW)).toBe(3);
  inTheComputer('MADETH2E', [1, 10, 1, 4], { annotationColor: '#2ea8e5' });
  zotero.edit('MARK0002', { annotationComment: 'do computador', tags: [{ tag: 'cod: luz', type: 1 }] });
  zotero.edit('MARK0003', { deleted: true });
  await b.tap(await at(6, 1));
  await press('Mudar para vermelho');
  await panel();
  await syncNow();
  expect([await marks(YELLOW), await marks(RED), await marks(BLUE)]).toEqual([1, 1, 1]);
  await b.tap(await at(14, 1)); // the one inside the PDF is only shown
  expect(await text()).toContain('Este destaque está dentro do arquivo PDF');
  expect(await b.run('!!document.querySelector("textarea, [data-edge]")')).toBe(false);
  expect(zotero.items.get('MARK0002')).toMatchObject({ annotationColor: '#ff6666', annotationComment: 'do computador', tags: [{ tag: 'cod: luz', type: 1 }] });
  await b.tap(await at(6, 1));
  expect(await b.run<string>('document.querySelector("textarea").value')).toBe('do computador');
  expect(await b.run('!!document.querySelector("[data-code=luz]")')).toBe(true);
  await b.tap(await at(10, 2));
  expect(await quote()).toBe('10 is here only');
  // Nothing changed since: it asks, and takes nothing.
  const { length } = zotero.asked;
  await panel();
  await syncNow();
  expect(zotero.asked.length).toBe(length + 1);
  fine();
});

test('what is deleted goes to the trash, and comes back when undone', async () => {
  inTheComputer('MARK0002', [1, 6, 0, 3], { annotationComment: 'meu' });
  await addPack([[1, 6, 0, 3]]);
  await connectTo();
  await read();
  await b.tap(await at(6, 1));
  await press('Excluir');
  await panel();
  await syncNow();
  expect(only()).toMatchObject({ deleted: true, annotationComment: 'meu' });
  expect(await marks(YELLOW)).toBe(0);
  await press('Desfazer');
  expect(await marks(YELLOW)).toBe(1);
  await syncNow();
  expect(only().deleted).toBeUndefined();
  expect(only()).toMatchObject({ annotationComment: 'meu', ...inZotero(1, 6, 0, 3) });
  expect(await marks(YELLOW)).toBe(1);
  fine();
});

test('without internet it waits, and an answer that is lost does not make two', async () => {
  await addPack();
  await connectTo();
  await read();
  zotero.before = async () => false;
  await mark(6);
  await panel();
  await syncNow();
  expect(await text()).toContain('Sem internet');
  expect(await text()).toContain('1 mudança espera o envio');
  await go('about:blank');
  await go(address());
  await settled();
  zotero.before = async () => {};
  zotero.after = async (method) => method !== 'POST'; // it arrives, and nobody is told
  await b.tap(await at(6, 1));
  await b.until('it to arrive', () => zotero.items.size, 12000);
  await write('depois');
  zotero.after = async () => {};
  await panel();
  await syncNow();
  expect(only()).toMatchObject({ annotationColor: '#ff6666', annotationComment: 'depois' });
  expect(await text()).not.toContain('Aqui e no Zotero');
  expect(await text()).not.toContain('espera o envio');
  fine();
});

test('what was done with an old package goes when a new one comes', async () => {
  const { writeFileSync, readFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { folder } = await import('./setup');
  const { pack } = await import('./book');
  writeFileSync(join(folder, 'old.stacks'), pack(12, readFileSync(join(folder, 'book.pdf')).length, [[1, 6, 0, 3], [1, 8, 0, 3]]));
  await add('old.stacks');
  await read();
  await b.tap(await at(6, 1));
  await press('Mudar para vermelho');
  await mark(10);
  await press('Fechar');
  await library();
  inTheComputer('MARK0002', [1, 6, 0, 3]);
  inTheComputer('MARK0003', [1, 8, 0, 3]);
  await connectTo();
  await inSettings(async () => expect(await text()).toContain('o pacote é antigo'));
  expect(zotero.posts()).toEqual([]);
  await addPack([[1, 6, 0, 3], [1, 8, 0, 3]]);
  await syncNow();
  expect(zotero.items.size).toBe(3);
  expect(zotero.items.get('MARK0002')).toMatchObject({ annotationColor: '#ff6666', ...inZotero(1, 6, 0, 3) });
  expect([...zotero.items.values()].at(-1)).toMatchObject({ annotationColor: '#ff6666', ...inZotero(1, 10, 0, 3) });
  await read();
  expect([await marks(YELLOW), await marks(RED)]).toEqual([1, 2]);
  await wait(100);
  // The old one does not take its place again, and neither does that of another library.
  await press('Fechar');
  await library();
  await add('old.stacks');
  expect(await text()).toContain('é mais antigo que o que já está aqui');
  await addPack([], { attachment: 'OTHER222' });
  expect(await text()).toContain('está ligado a outro PDF do Zotero');
  fine();
});
