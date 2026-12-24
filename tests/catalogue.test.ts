// The panel of the codes: the tree, and making and changing them, with what zotero.org gets.
import { beforeEach, expect, test } from 'bun:test';
import { prefixesOf } from '../src/codes';
import { wait } from './browser';
import { address, b, fine, go, library, press, settled, text } from './setup';
import { CODES, META, closed, fill, has, library4, note, offline, online, sent, shown, submit, tree } from './tree';
import { noteOfCodes, open, zotero } from './zotero';

beforeEach(async () => {
  await open();
  await press('Fechar');
  await library();
});

test('the tree opens and closes whole, leaves out the empty ones, and a touch lists the highlights with the memo', async () => {
  await library4();
  expect(await shown()).toEqual(['mar 2', 'terra 1', 'vazio 0']);
  expect(await text()).toContain('5 códigos · 4 neste livro');
  await press('Expandir todos');
  expect(await shown()).toEqual(['mar 2', 'mar/navio 1', 'mar/porto 1', 'terra 1', 'vazio 0']);
  await b.shot('catalogue-tree');
  await press('Ocultar vazios');
  expect(await shown()).toEqual(['mar 2', 'mar/navio 1', 'mar/porto 1', 'terra 1']);
  await press('Recolher todos');
  expect(await shown()).toEqual(['mar 2', 'terra 1']);
  await press('Expandir mar');
  await b.run(`(() => { const i = document.querySelector('aside input'); i.focus(); })()`);
  await b.send('Input.insertText', { text: 'PORT' });
  await has(['mar 2', 'mar/porto 1']); // with what it is under
  await press('Limpar');
  await has(['mar 2', 'mar/navio 1', 'mar/porto 1', 'terra 1']);
  await press('Ver mar');
  const listed = () => b.run<string[]>('[...document.querySelectorAll("[data-listed]")].map((e) => e.dataset.listed)');
  expect(await listed()).toEqual(['MARK0002', 'MARK0003']);
  expect(await b.run('document.querySelector("[data-chosen-code]").innerText')).toContain('O que é do mar.');
  await b.shot('catalogue-list');
  await press('Copiar estes destaques');
  const copy = await b.run<string>('window.copy');
  expect(copy).toContain('mar › navio; terra)');
  expect(copy).toContain('Comentário: do cais');
  await press('Códigos');
  await press('Destaques sem código');
  expect(await listed()).toEqual(['MARK0004']);
  // What was chosen stays, also in the next time.
  await go('about:blank');
  await go(address());
  await settled();
  await tree();
  expect(await shown()).toEqual(['mar 2', 'terra 1']);
  fine();
});

test('a new code is seen at once, whatever the tree was showing', async () => {
  await library4();
  const make = async (name: string) => { await press('+ Novo'); await b.send('Input.insertText', { text: name }); await submit(); await closed(); };
  await press('Ocultar vazios');
  await has(['mar 2', 'terra 1']);
  expect(await text()).toContain('1 oculto');
  await make('Céu/nuvem'); // empty, and under one that is empty too
  await has(['céu 0', 'céu/nuvem 0', 'mar 2', 'terra 1']);
  await press('Recolher todos');
  await b.run(`document.querySelector('aside input').focus()`);
  await b.send('Input.insertText', { text: 'terra' });
  await has(['terra 1']);
  await make('mar/peixe'); // that search does not have it
  expect(await b.run('document.querySelector("aside input").value')).toBe('');
  await has(['céu 0', 'mar 2', 'mar/navio 1', 'mar/peixe 0', 'mar/porto 1', 'terra 1']);
  // One that has another name stays too, and hiding them again hides them.
  await press('Editar mar › peixe');
  await fill('input:not([type])', 'alga');
  await submit();
  await closed();
  await has(['céu 0', 'mar 2', 'mar/alga 0', 'mar/navio 1', 'mar/porto 1', 'terra 1']);
  await press('Ocultar vazios');
  await press('Ocultar vazios');
  await has(['mar 2', 'mar/navio 1', 'mar/porto 1', 'terra 1']);
  // In a long tree it is brought into view.
  await press('Ocultar vazios');
  for (const name of ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'zebra']) await make(name);
  const seen = (key: string) => b.run<boolean>(`(() => { const [r, p] = [document.querySelector('[data-tree="${key}"]').getBoundingClientRect(), document.querySelector('aside > :last-child').getBoundingClientRect()]; return r.top >= p.top && r.bottom <= p.bottom; })()`);
  expect([await seen('zebra'), await seen('céu')]).toEqual([true, false]);
  await b.shot('catalogue-made');
  await make('areia');
  expect([await seen('areia'), await seen('zebra')]).toEqual([true, false]);
  // While several are chosen, what shows them stays at hand.
  await press('Selecionar');
  await press('Escolher mar');
  await press('Escolher zebra');
  expect(await b.run(`(() => { const r = document.querySelector('aside .btn-primary').getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.innerText; })()`)).toBe('Ver 2 destaques');
  await b.shot('catalogue-picking-long');
  fine();
});

test('several codes are chosen, and the list has the highlights of any of them', async () => {
  await library4();
  const listed = () => b.run<string[]>('[...document.querySelectorAll("[data-listed]")].map((e) => e.dataset.listed)');
  const chosen = () => b.run<string[]>('[...document.querySelectorAll("[data-tree] [aria-pressed=true]")].map((e) => e.closest("li").dataset.tree)');
  await press('Expandir todos');
  await press('Selecionar');
  expect(await b.run('document.querySelector("aside .btn-primary").disabled')).toBe(true);
  await press('Escolher mar › porto');
  await press('Escolher terra');
  expect(await chosen()).toEqual(['mar/porto', 'terra']);
  expect(await text()).toContain('2 escolhidos');
  await b.shot('catalogue-picking');
  await press('Ver 2 destaques');
  expect(await listed()).toEqual(['MARK0002', 'MARK0003']);
  expect(await b.run('document.querySelector("aside select").selectedOptions[0].innerText')).toBe('2 códigos escolhidos');
  await b.shot('catalogue-picked');
  await press('Tirar mar › porto da escolha');
  expect(await listed()).toEqual(['MARK0002']);
  // Back in the tree the choice is as it was left. One takes those under it along.
  await press('Códigos');
  expect(await chosen()).toEqual(['terra']);
  await press('Escolher mar › navio');
  await press('Escolher mar');
  expect(await chosen()).toEqual(['mar', 'mar/navio', 'mar/porto', 'terra']);
  await press('Escolher terra');
  await press('Destaques sem código');
  await press('Ver 3 destaques');
  expect(await listed()).toEqual(['MARK0002', 'MARK0003', 'MARK0004']);
  await press('Códigos');
  await press('Cancelar');
  await press('Ver mar › navio');
  expect(await listed()).toEqual(['MARK0002']);
  fine();
});

test('a code and those under it are made in one box, and go to the note without touching the rest of it', async () => {
  await library4();
  await press('+ Novo');
  expect(await b.run('document.activeElement.id')).toBe('nome-do-codigo');
  await b.send('Input.insertText', { text: 'Céu' });
  await press('Roxo');
  await fill('textarea', 'O que está acima.\nE além.');
  await b.shot('catalogue-new');
  await submit();
  await closed();
  await has(['céu 0', 'mar 2', 'terra 1', 'vazio 0']);
  await press('Editar Céu');
  await press('Novo subcódigo');
  await b.send('Input.insertText', { text: 'nuvem' });
  await press('Criar e continuar');
  await b.until('the first', async () => (await text()).includes('Criado: Céu › nuvem'));
  await b.send('Input.insertText', { text: 'nuvem' });
  await press('Criar e continuar');
  expect(await text()).toContain('Já existe um código com esse nome');
  await fill('input:not([type])', 'estrela');
  await submit();
  await closed();
  await has(['céu 0', 'céu/estrela 0', 'céu/nuvem 0', 'mar 2', 'terra 1', 'vazio 0']);
  await b.until('the note', () => note().codes.includes('cod: Céu/estrela'), 12000);
  expect(note().codes).toEqual(['cod: Céu', 'cod: Céu/estrela', 'cod: Céu/nuvem', ...CODES]);
  expect(note().meta.céu).toMatchObject({ color: '#a855f7', memo: 'O que está acima.\nE além.' });
  expect(note().meta.mar).toEqual(META.mar);
  expect(prefixesOf(zotero.notes[0].note)['tema:']).toEqual({ codes: ['tema: x'], meta: {} });
  expect(new Set(sent())).toEqual(new Set(['CODEBK22']));
  // It has nothing left to send, and says so.
  await b.until('the count', async () => !(await text()).includes('o envio'));
  fine();
});

test('the colour and the memo change, also of those under it, and nothing written is lost by a slip', async () => {
  await library4();
  await press('Editar mar');
  await fill('textarea', 'Outro memo.');
  await b.tap({ x: 20, y: 560 });
  await b.until('the question', async () => (await text()).includes('Sair sem guardar?'));
  await b.shot('catalogue-leaving');
  await b.run(`[...document.querySelectorAll('dialog button')].findLast((e) => e.innerText === 'Cancelar' && e.nextElementSibling?.dataset.yes !== undefined).click()`);
  await wait(200);
  expect(await b.run('document.querySelector("dialog textarea").value')).toBe('Outro memo.');
  await press('Laranja');
  await b.run('document.querySelector("dialog input[type=checkbox]").click()');
  await b.shot('catalogue-edit');
  await submit();
  await closed();
  await b.until('the note', () => note().meta['mar/porto']?.color === '#f76b15', 12000);
  expect(note().meta.mar).toMatchObject({ color: '#f76b15', memo: 'Outro memo.' });
  expect(note().meta['mar/navio']).toMatchObject({ color: '#f76b15', memo: 'Só os de vela.' });
  // Undone after Zotero has it: it is written as it was.
  await press('Desfazer');
  await b.until('the note', () => note().meta.mar.color === '#e5484d', 12000);
  expect([note().meta.mar.memo, note().meta['mar/navio'].color, note().meta['mar/porto'].color]).toEqual(['O que é do mar.', '#30a46c', undefined]);
  // Of what was changed in the computer later, that is what counts.
  await offline();
  await press('Editar terra');
  await fill('textarea', 'daqui');
  await submit();
  await closed();
  noteOfCodes(note().codes, { ...note().meta, terra: { color: '#64748b', memo: 'do computador', updatedAt: Date.now() + 1000 } });
  await online();
  expect(note().meta.terra).toMatchObject({ color: '#64748b', memo: 'do computador' });
  fine();
});

test('a key that does not read notes shows the codes, and cannot change them', async () => {
  zotero.readsNotes = false;
  await library4();
  await b.until('the codes', async () => (await shown()).length === 2);
  expect(await text()).toContain('precisa ler notas');
  expect(await b.run('[...document.querySelectorAll("[aria-label^=Editar], aside .btn-primary")].every((e) => e.disabled)')).toBe(true);
  fine();
});

test('on the screen of a phone, lying down or standing', async () => {
  await library4();
  for (const [name, width, height] of [['lying', 800, 360], ['standing', 360, 740]] as const) {
    await b.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true });
    await wait(300);
    await b.shot(`catalogue-phone-${name}`);
    await press('Editar mar');
    await b.shot(`catalogue-phone-${name}-edit`);
    expect(await b.run('(() => { const d = document.querySelector("dialog"); return d.scrollWidth <= d.clientWidth && d.getBoundingClientRect().right <= innerWidth; })()')).toBe(true);
    await press('Cancelar');
    await closed();
  }
  await b.send('Emulation.setDeviceMetricsOverride', { width: 1204, height: 612, deviceScaleFactor: 2.125, mobile: true });
  fine();
});
