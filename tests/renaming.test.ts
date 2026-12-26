// Other names for the codes, joining two and deleting them, in all that Zotero has.
import { beforeEach, expect, test } from 'bun:test';
import { readdirSync } from 'node:fs';
import { wait } from './browser';
import { add, address, agree, at, b, fine, folder, go, library, press, settled, text } from './setup';
import { closed, fill, has, library4, note, offline, online, pick, sent, submit, tagsOf, tree } from './tree';
import { connectTo, inTheComputer, noteOfCodes, open, panel, still, syncNow, zotero } from './zotero';

beforeEach(async () => {
  await open();
  await press('Fechar');
  await library();
});

test('another name, without internet: it is seen at once, and later it goes to all of the library before the note', async () => {
  await library4();
  await b.tap(await at(10, 1)); // one that has a change waiting, with the old name
  await offline();
  await press('Pôr códigos');
  await press('Códigos de luz');
  await press('luz/lente');
  await press('Pronto');
  await press('← Códigos');
  await press('Expandir todos');
  await has(['luz 3', 'luz/lente 2', 'luz/ponto 1', 'terra 1', 'vazio 0']);
  await press('Editar luz');
  await fill('input:not([type])', 'Água');
  await submit();
  await closed();
  await has(['água 3', 'água/lente 2', 'água/ponto 1', 'terra 1', 'vazio 0']);
  await b.shot('catalogue-renamed');
  await b.tap(await at(6, 1));
  expect(await b.run('[...document.querySelectorAll("[data-code]")].map((e) => e.dataset.code)')).toEqual(['terra', 'água/lente']);
  // It is there after closing the program.
  await go('about:blank');
  await go(address());
  await settled();
  await tree();
  await press('Expandir todos');
  await has(['água 3', 'água/lente 2', 'água/ponto 1', 'terra 1', 'vazio 0']);
  // Another highlight changes after the new name, and one changes in the computer meanwhile.
  await b.tap(await at(8, 1));
  await press('Tirar Água/ponto');
  zotero.edit('MARK0002', { annotationComment: 'do computador' });
  inTheComputer('MARK0007', [1, 16, 0, 3], { parentItem: 'OTHER222', tags: [{ tag: 'cod: luz/novo' }] });
  await online();
  expect(tagsOf('MARK0002')).toEqual(['cod: Água/lente', 'cod: terra', 'lida']);
  expect(zotero.items.get('MARK0002')!.tags[1]).toEqual({ tag: 'cod: terra', type: 1 });
  expect(tagsOf('MARK0003')).toEqual([]);
  expect(tagsOf('MARK0004')).toEqual(['cod: Água/lente']);
  expect(tagsOf('MARK0005')).toEqual(['cod: Água/lente']);
  expect(tagsOf('MARK0006')).toEqual(['cod: Água/lente']);
  expect(tagsOf('MARK0007')).toEqual(['cod: Água/novo']);
  expect(sent().at(-1)).toBe('CODEBK22');
  expect(note().meta.água).toMatchObject({ color: '#e5484d', memo: 'O que é da luz.' });
  expect(note().meta.luz).toMatchObject({ removed: true });
  expect(note().codes).toContain('cod: Água/lente');
  await has(['água 2', 'água/lente 2', 'água/novo 0', 'água/ponto 0', 'terra 1', 'vazio 0']);
  // Nothing is left: another time asks and sends nothing.
  const posts = zotero.posts().length;
  await panel();
  await syncNow();
  expect(zotero.posts()).toHaveLength(posts);
  fine();
});

test('a new name is undone before it goes, and after', async () => {
  await library4();
  await press('Expandir todos');
  const before = ['luz 2', 'luz/lente 1', 'luz/ponto 1', 'terra 1', 'vazio 0'];
  await press('Editar luz › lente');
  await pick('');
  await submit();
  await closed();
  await has(['lente 1', 'luz 1', 'luz/ponto 1', 'terra 1', 'vazio 0']);
  await press('Desfazer a última');
  await has(before);
  await panel();
  await syncNow();
  expect(zotero.posts()).toHaveLength(0);
  await tree();
  await press('Editar luz › lente');
  await pick('terra');
  await fill('input:not([type])', 'lua');
  await submit();
  await closed();
  await panel();
  await syncNow();
  expect(tagsOf('MARK0005')).toEqual(['cod: terra/lua']);
  expect(note().meta['terra/lua']).toMatchObject({ color: '#30a46c', memo: 'Só os de vela.' });
  // The plugin sees again in use what it had as deleted, and empties it: what was there is written again.
  await press('Desfazer a última');
  await syncNow();
  expect(tagsOf('MARK0005')).toEqual(['cod: luz/lente']);
  expect(note().meta['luz/lente']).toMatchObject({ color: '#30a46c', memo: 'Só os de vela.' });
  noteOfCodes(note().codes, { ...note().meta, 'luz/lente': { updatedAt: Date.now() + 5 } });
  await wait(20);
  await syncNow();
  expect(note().meta['luz/lente']).toMatchObject({ color: '#30a46c', memo: 'Só os de vela.' });
  await tree();
  await has(before);
  fine();
});

test('two codes become one, and one is deleted, only after saying what happens', async () => {
  await library4();
  await press('Editar terra');
  await press('Mesclar com outro');
  await b.shot('catalogue-join');
  await press('Mesclar em luz › lente');
  await b.until('the question', async () => (await text()).includes('Mesclar “terra” em “luz › lente”?'));
  expect(await text()).toContain('1 destaque tem este código');
  expect(await text()).toContain('Os dois memos ficam');
  await b.shot('catalogue-asking');
  await b.run('document.querySelector("dialog [data-yes]").click()');
  await closed();
  await press('Expandir todos');
  await has(['luz 2', 'luz/lente 1', 'luz/ponto 1', 'vazio 0']);
  await panel();
  await syncNow();
  expect(tagsOf('MARK0002')).toEqual(['cod: luz/lente', 'lida']);
  expect(note().meta['luz/lente']).toMatchObject({ color: '#30a46c', memo: 'Só os de vela.\n\n---\n\nO chão.' });
  expect(note().meta.terra).toMatchObject({ removed: true });
  await press('Desfazer a última');
  await b.until('the notice', async () => (await text()).includes('não dá para desfazer aqui'));
  // A name that another has asks the same.
  await tree();
  await press('Editar vazio');
  await fill('input:not([type])', 'LUZ');
  await submit();
  await b.until('the question', async () => (await text()).includes('Mesclar “vazio” em “luz”?'));
  await b.run('document.querySelector("dialog [data-yes]").click()');
  await closed();
  await has(['luz 2', 'luz/lente 1', 'luz/ponto 1']);
  await press('Editar luz');
  await press('Excluir');
  await b.until('the question', async () => (await text()).includes('Os 2 códigos que estão dentro dele também são excluídos.'));
  await b.run('document.querySelector("dialog [data-yes]").click()');
  await closed();
  await has([]);
  await panel();
  await syncNow();
  expect(['MARK0002', 'MARK0003', 'MARK0005', 'MARK0006'].map(tagsOf)).toEqual([['lida'], [], [], []]);
  expect(note().codes).toEqual([]);
  fine();
});

test('what changes in Zotero at that moment, and an answer that is lost, leave nothing half done', async () => {
  await library4();
  let times = 0;
  zotero.after = async (method) => { if (method === 'POST' && times++ === 0) return false; }; // the first is done there, and not known here
  await press('Editar luz');
  await fill('input:not([type])', 'Água');
  await submit();
  await closed();
  await panel();
  await syncNow();
  expect(await text()).toContain('1 mudança nos códigos espera');
  let edited = false;
  zotero.before = async (method) => { if (method === 'POST' && !edited) { edited = true; zotero.edit('MARK0003', { tags: [{ tag: 'cod: luz/ponto' }, { tag: 'cod: luz/arco' }] }); } };
  zotero.edit('MARK0003', { tags: [{ tag: 'cod: luz/ponto' }] });
  await syncNow();
  expect(['MARK0002', 'MARK0003', 'MARK0005'].map(tagsOf)).toEqual([['cod: Água/lente', 'cod: terra', 'lida'], ['cod: Água/ponto', 'cod: Água/arco'], ['cod: Água/lente']]);
  expect(note().meta.água).toMatchObject({ memo: 'O que é da luz.' });
  // The same with the note.
  edited = false;
  zotero.before = async (method) => { if (method === 'POST' && !edited) { edited = true; noteOfCodes([...note().codes, 'cod: do computador'], note().meta); } };
  await tree();
  await press('Editar vazio');
  await fill('textarea', 'nada ainda');
  await submit();
  await closed();
  await panel();
  await syncNow();
  expect(note().codes).toContain('cod: do computador');
  expect(note().meta.vazio).toMatchObject({ memo: 'nada ainda' });
  fine();
});

test('nothing goes while sending is off, and a key that does not read notes changes nothing', async () => {
  await library4(false);
  await press('Editar luz');
  await fill('input:not([type])', 'Água');
  await submit();
  await closed();
  await panel();
  await syncNow();
  expect(zotero.posts()).toHaveLength(0);
  expect(await text()).toContain('1 mudança nos códigos espera');
  await tree();
  await has(['água 2', 'terra 1', 'vazio 0']);
  await panel();
  await b.run('document.querySelector("aside input[type=checkbox]").click()');
  expect(await agree()).toContain('mudança nos códigos');
  await wait(100);
  await still();
  expect(tagsOf('MARK0005')).toEqual(['cod: Água/lente']);
  await tree();
  await has(['água 2', 'terra 1', 'vazio 0']);
  fine();
});

test('the safety copy has what was done to the codes and did not go', async () => {
  await library4(false);
  await press('Editar luz');
  await fill('input:not([type])', 'Água');
  await submit();
  await closed();
  await press('Fechar');
  await library();
  await b.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: folder });
  await press('Fazer uma cópia');
  const copy = await b.until('the copy', () => readdirSync(folder).find((f) => f.startsWith('cópia do leitor') && f.endsWith('.json')));
  await go('about:blank');
  await b.send('Storage.clearDataForOrigin', { origin: new URL(address()).origin, storageTypes: 'all' });
  await go(address());
  await library();
  await add(copy, 'book.pdf', 'zotero.stacks');
  await connectTo(true);
  expect(tagsOf('MARK0005')).toEqual(['cod: Água/lente']);
  expect(note().meta.água).toMatchObject({ memo: 'O que é da luz.' });
  fine();
});
