import { beforeEach, expect, test } from 'bun:test';
import { wait } from './browser';
import { NAME, begin, covers, find, leave, pull, read, ready, red, selector, where } from './epub';
import { add, b, bar, chosen, copied, fine, handle, press, quote, text } from './setup';
import { ATTACHMENT, connectTo, open, panel, syncNow, zotero } from './zotero';

beforeEach(begin);

test('a passage is chosen, copied, and highlighted for Zotero', async () => {
  await open();
  zotero.epub = true;
  await add('livro.epub', 'livro.stacks');
  await connectTo();
  await press(NAME);
  await ready();
  await pull(1, 'ensaio sem ponto', 'e cita');
  expect(await chosen()).toBe(1);
  expect(await bar()).toBe(true);
  await b.shot('epub-chosen');
  expect(await copied()).toBe('ensaio sem ponto e cita');
  await pull(1, 'ensaio sem ponto', 'e cita');
  await press('Destacar em vermelho');
  expect(await covers(red)).toBe(1);
  await b.until('it to arrive', () => zotero.items.size, 15000);
  // The address, the label and the order are those that `epub_address.py` of Cotejo gave for a file like this one.
  expect([...zotero.items.values()][0]).toMatchObject({
    parentItem: ATTACHMENT, annotationText: 'ensaio sem ponto e cita', annotationPageLabel: '11', annotationSortIndex: '00000|00000041',
    annotationPosition: JSON.stringify(selector('epubcfi(/6/2!/4/4,/4/1:0,/3:7)')),
  });
  // It is found again by a finger, and changed with its handles, and the change goes too.
  await b.tap(await where(1, 'ponto'));
  expect(await quote()).toBe('ensaio sem ponto e cita');
  const [from, own, to] = [await handle('end'), await where(1, 'e cita', true), await where(1, 'Rui Sá', true)];
  await b.drag(from, [{ x: from.x + to.x - own.x + 2, y: from.y + to.y - own.y }]);
  expect(await quote()).toBe('ensaio sem ponto e cita Rui Sá.');
  await b.until('the change', () => [...zotero.items.values()][0].annotationPosition.includes('/3:15'), 15000);
  await press('Desfazer');
  expect(await quote()).toBe('ensaio sem ponto e cita');
  fine();
});

test('highlights of Zotero are shown where their address says', async () => {
  await open();
  zotero.epub = true;
  const mark = (key: string, said: string, cfi: string, sort: string, color: string) => zotero.edit(key, {
    itemType: 'annotation', parentItem: ATTACHMENT, annotationType: 'highlight', annotationComment: '', annotationColor: color, tags: [], annotationText: said, annotationPageLabel: '', annotationSortIndex: sort, annotationPosition: JSON.stringify(selector(cfi)),
  });
  const marks = [{ key: 'MARK0002', text: 'O arco', cfi: 'epubcfi(/6/2!/4/2,/1:0,/1:6)', sort: '00000|00000000' }];
  mark('MARK0002', 'O arco', marks[0].cfi, marks[0].sort, '#ffd400');
  mark('MARK0003', 'ponto', 'epubcfi(/6/2!/4/6/2,/1:11,/1:16)', '00000|00000200', '#ff6666'); // the second paragraph: the words are in all of them
  mark('MARK0004', 'Parágrafo 3 do capítulo', 'epubcfi(/6/2!/4/900,/1:0,/1:23)', '00000|00000300', '#2ea8e5'); // of another edition of the file
  leave({ marks });
  await add('livro.epub', 'livro.stacks');
  await connectTo(false);
  await press(NAME);
  await ready();
  expect([await covers('e.style.background === "rgb(255, 212, 0)"'), await covers(red), await covers('e.style.background === "rgb(46, 168, 229)"')]).toEqual([1, 1, 1]);
  const [over, words] = [await b.run<{ x: number; y: number; right: number; bottom: number }>(`(() => { const { x, y, right, bottom } = [...document.querySelectorAll('[data-chapter] > .cover')].find((e) => ${red}).getBoundingClientRect(); return { x, y, right, bottom }; })()`), await find(1, 'ponto e cita Rui Sá.2')];
  expect(over.x < words!.x && over.right > words!.x && over.y < words!.y && over.bottom > words!.y).toBe(true);
  await b.tap(words!);
  expect(await quote()).toBe('ponto');
  zotero.edit('MARK0003', { deleted: true });
  await panel();
  await syncNow();
  expect(await covers(red)).toBe(0);
  fine();
});

test('a passage goes from one stretch to another, but not to another chapter', async () => {
  await read();
  const box = 'document.querySelector("[data-page]").closest(".overflow-auto")';
  // The first stretch ends in the paragraph after which the text of the next sheet begins.
  await b.run(`void (() => { const s = document.querySelector('[data-page="2"]'); ${box}.scrollTop += s.getBoundingClientRect().top - 350; })()`);
  await wait(300);
  const [end, begin] = await b.run<string[]>(`['[data-page="1"] p:last-child', '[data-page="2"] p:first-child'].map((q) => /^Parágrafo \\d+/.exec(document.querySelector(q).textContent)[0])`);
  await pull(1, `${end} do`, `${begin} do`);
  const said = await copied();
  expect(said).toStartWith(end);
  expect(said).toEndWith(`${begin} do`);
  expect(said).toContain('ensaio sem ponto e cita Rui Sá. Depois segue'); // without the number of the note
  // To the next chapter: it stops at the end of the first.
  await press('Sumário');
  await press('A terra');
  await wait(400);
  await b.run(`void (${box}.scrollTop -= 250)`);
  await wait(300);
  await b.drag(await where(1, 'Parágrafo 40'), [await where(2, 'Parágrafo 1 do')], { hold: 600 });
  const over = await copied();
  expect(over).toStartWith('Parágrafo 40');
  expect(over).toEndWith('linhas da tela 40.');
  fine();
});

test('a chapter without addresses says that it takes no highlight, and an EPUB alone says what it needs', async () => {
  await add('livro.epub');
  expect(await text()).toContain('só abre com o pacote do Cotejo');
  await read();
  await press('Sumário');
  await press('Notas');
  await wait(400);
  await b.drag(await where(3, 'Livro da luz'), [await where(3, 'Editora', true)], { hold: 600 });
  await press('Destacar em vermelho');
  expect(await text()).toContain('Não dá para destacar neste capítulo');
  expect(await covers(red)).toBe(0);
  fine();
});

test('the passage of a citation is changed, and a highlight gets a code', async () => {
  await read();
  await b.tap(await where(1, 'Parágrafo 2 do'));
  const [from, own, to] = [await handle('end'), await where(1, 'Rui Sá.2'), await where(1, 'ponto e cita Rui Sá.2')];
  await b.drag(from, [{ x: from.x + to.x - own.x - 45, y: from.y }]);
  expect(await quote()).toBe('Parágrafo 2 do capítulo 1 fala do ensaio sem ponto');
  await press('Desfazer');
  expect(await quote()).toBe('Parágrafo 2 do capítulo 1 fala do ensaio sem ponto e cita Rui Sá.');
  await pull(1, 'Depois segue', 'até o fim');
  await press('Destacar em vermelho');
  await b.tap(await where(1, 'segue até'));
  await press('Pôr códigos');
  await b.run('document.querySelector("dialog input").focus()');
  await b.send('Input.insertText', { text: 'luz' });
  await wait(200);
  await b.shot('epub-code');
  await press('Criar');
  await press('Pronto');
  // It is all there when the book is opened again.
  await press('Fechar');
  await press(NAME);
  await ready();
  expect(await covers(red)).toBe(2); // one passage, in two lines
  await b.tap(await where(1, 'segue até'));
  expect(await quote()).toBe('Depois segue até o fim,');
  expect(await b.run('document.querySelector("aside").innerText.includes("luz")')).toBe(true);
  fine();
});

test('a passage becomes a citation, also where no highlight can be made', async () => {
  await read();
  await press('Sumário');
  await press('Notas');
  await wait(400);
  await b.drag(await where(3, 'Livro da luz'), [await where(3, 'Editora', true)], { hold: 600 });
  const said = await copied();
  await b.drag(await where(3, 'Livro da luz'), [await where(3, 'Editora', true)], { hold: 600 });
  await press('Criar citação');
  await b.until('the form', async () => (await text()).includes('Nova citação'));
  expect(await quote()).toBe(said);
  for (const [id, what] of [['autor', 'Eva Luz'], ['titulo', 'A terra']]) {
    await b.run(`document.getElementById('${id}').focus()`);
    await b.send('Input.insertText', { text: what });
  }
  await press('Salvar');
  await b.until('the citation', async () => (await text()).includes('Citação criada'));
  await press('Citações');
  await press('No livro todo');
  await press('Conferidas aqui');
  await b.until('it in the list', async () => (await text()).includes('criada aqui'));
  await press('Fechar');
  await press(NAME);
  await ready();
  await press('No livro todo');
  await press('Conferidas aqui');
  await b.until('it is still there', async () => (await text()).includes('criada aqui'));
  fine();
});
