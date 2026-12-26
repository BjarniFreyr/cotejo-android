// The interface in English and in Portuguese, and the settings, where it is chosen.
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { EN } from '../src/lang/en';
import { wait } from './browser';
import { enter, leave, start } from './koofr';
import { add, address, agree, at, b, closeSettings, fine, go, library, press, settled, shut, text } from './setup';
import { addPack, inTheComputer, open, zotero } from './zotero';

const TABLET = { width: 1204, height: 612, deviceScaleFactor: 2.125, mobile: true };
const PHONES = { lying: { width: 780, height: 360 }, standing: { width: 393, height: 760 } };
const screen = (size: object) => b.send('Emulation.setDeviceMetricsOverride', { ...TABLET, ...size });
const page = () => b.run<{ lang: string; title: string; manifest: string }>('({ lang: document.documentElement.lang, title: document.title, manifest: document.querySelector("link[rel=manifest]").getAttribute("href") })');
const choose = (language: string) => b.run(`(() => { const s = document.querySelector('dialog select'); s.value = '${language}'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
const again = async () => { await go('about:blank'); await go(address()); };
const has = (what: string) => b.until(`“${what}”`, async () => (await text()).includes(what));

/** What there is of Portuguese on the screen, also in the names of the buttons: whole texts, and the long parts of those with something in them. */
const PARTS = Object.entries(EN).flatMap(([pt, en]) => pt.replace(/##.*/, '').split(/\{\d\}/).map((s) => s.trim())
  .filter((s) => (s === pt.replace(/##.*/, '') ? s.length > 3 : s.length > 11) && !en.includes(s)));
const ENGLISH = new Set(Object.values(EN));
async function noPortuguese(where: string) {
  const all = await b.run<string[]>(`(() => {
    const got = [];
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) if (!walk.currentNode.parentElement.closest('script, style, [data-page], [lang=pt-BR]')) got.push(walk.currentNode.data);
    for (const e of document.querySelectorAll('[aria-label], [placeholder], [title]')) for (const a of ['aria-label', 'placeholder', 'title']) if (e.getAttribute(a)) got.push(e.getAttribute(a));
    return got.map((s) => s.trim()).filter(Boolean);
  })()`);
  expect(all.length).toBeGreaterThan(3);
  const found = all.filter((s) => !ENGLISH.has(s) && PARTS.some((p) => (p.length > 11 ? s.includes(p) : s === p)));
  expect({ where, found }).toEqual({ where, found: [] });
}
/** Whether every button is inside the screen, and high enough for a finger. */
const fits = () => b.run<string[]>(`[...document.querySelectorAll('button, select, input:not([type=file]):not([type=checkbox])')].filter((e) => {
  const r = e.getBoundingClientRect();
  return r.width && (r.left < -1 || r.right > innerWidth + 1 || r.height < 38);
}).map((e) => e.getAttribute('aria-label') ?? e.innerText)`);

beforeEach(async () => { await press('Fechar'); await library(); });
afterEach(async () => { await b.speak('pt-BR'); await screen(TABLET); });

test('it is in the language of the browser until the user chooses, and then in that one', async () => {
  expect(await page()).toEqual({ lang: 'pt-BR', title: 'Leitor do Cotejo', manifest: './manifest.webmanifest' });
  for (const [browser, lang] of [['pt-PT', 'pt-BR'], ['en-US', 'en'], ['fr-FR', 'en']]) {
    await b.speak(browser);
    await again();
    await library();
    expect((await page()).lang).toBe(lang);
  }
  expect(await page()).toEqual({ lang: 'en', title: 'Cotejo Reader', manifest: './manifest.en.webmanifest' });
  const { data, errors } = await b.send('Page.getAppManifest');
  expect(errors).toEqual([]);
  expect(JSON.parse(data)).toMatchObject({ id: './', name: 'Cotejo Reader', lang: 'en' });
  await has('Add books');
  await press('Settings');
  await choose('pt');
  await has('Adicionar livros');
  await again();
  await has('Adicionar livros'); // though the browser is French
  await press('Configurações');
  await choose('en');
  await has('Add books');
  await b.speak('pt-BR');
  await again();
  await has('Add books');
  await has('An Invented Book'); // the books are the same
  fine();
});

test('in English nothing is left in Portuguese, from the library to the accounts', async () => {
  await open();
  inTheComputer('MARK0002', [1, 6, 0, 3], { tags: [{ tag: 'cod: light/lens' }] });
  await addPack([[1, 6, 0, 3]]);
  await b.speak('en-US');
  await again();
  await library();
  await has('Add books');
  await noPortuguese('library');
  await press('Settings');
  await noPortuguese('settings');
  await b.run('document.querySelector("[aria-label=\'Zotero key\']").focus()');
  await b.send('Input.insertText', { text: zotero.key });
  await press('Connect');
  await has('leitora de teste');
  await has('Synchronise now');
  await b.run('document.querySelector("input[type=checkbox]").click()');
  await b.until('the question', () => b.run('!!document.querySelector("dialog [data-yes]")'));
  await noPortuguese('question');
  expect(await agree()).toContain('Send to Zotero?');
  await b.until('it to be sent', async () => /Synchronised on \d\d\/\d\d\/\d{4}/.test(await text()));
  await noPortuguese('account');
  // The settings have the account, and the library what is done every day.
  const inTheBox = await b.run<string>('document.querySelector("dialog").innerText');
  expect(inTheBox).toContain('Disconnect');
  expect(inTheBox).not.toContain('Synchronise now');
  await press('Close');
  for (const [name, size] of Object.entries({ tablet: TABLET, ...PHONES })) {
    await screen(size);
    await b.run('document.querySelector("section[aria-label=Zotero]").scrollIntoView({ block: "center" })');
    await wait(200);
    expect({ name, out: await fits() }).toEqual({ name, out: [] });
    await b.shot(`zotero-${name}`);
  }
  await screen(TABLET);
  const asked = zotero.asked.length;
  await press('Synchronise now');
  await b.until('Zotero to be asked', () => zotero.asked.length > asked);

  await press('An Invented Book');
  await settled();
  for (const name of ['Citations', 'Highlights', 'Codes', 'Zotero', 'Appearance']) {
    await press(name);
    await wait(200);
    await noPortuguese(name);
  }
  await shut();
  await b.drag(await at(8, 0), [await at(8, 3)], { hold: 600 });
  await noPortuguese('bar');
  await press('Highlight in red');
  await noPortuguese('toast');
  await b.tap(await at(8, 1));
  await noPortuguese('highlight');
  await press('Add codes…');
  await noPortuguese('codes to choose');
  await press('Done');
  await b.tap(await at(4, 1));
  await noPortuguese('citation');
  await press('Correct…');
  await noPortuguese('correcting');
  await press('Cancel');
  await b.drag(await at(12, 0), [await at(12, 3)], { hold: 600 });
  await press('Translate');
  await wait(400);
  await noPortuguese('translation');
  await b.until('the highlight to be sent', () => zotero.posts().length > 0, 15000);
  fine();
});

test('the settings have the accounts, and the library what waits, on every screen and in both languages', async () => {
  await start();
  await leave('Another Book', new Uint8Array(await Bun.file(import.meta.path).arrayBuffer()), '2026-02-01T00:00:00Z');
  expect(await text()).not.toContain('Koofr'); // there is a book, and nobody came into Koofr
  await press('Configurações');
  await b.shot('settings-pt');
  await enter();
  await has('Livros no Koofr');
  expect(await b.run('!!document.querySelector("[aria-label^=E-mail]")')).toBe(false);
  for (const language of ['pt', 'en']) {
    await press('Configurações');
    if (language === 'en') { await choose('en'); await has('Books on Koofr'); } else await closeSettings();
    for (const [name, size] of Object.entries({ tablet: TABLET, ...PHONES })) {
      await screen(size);
      await wait(200);
      expect({ name, language, out: await fits() }).toEqual({ name, language, out: [] });
      await b.shot(`library-${name}-${language}`);
      await press(language === 'en' ? 'Settings' : 'Configurações');
      await wait(300);
      expect({ name, language, out: await fits() }).toEqual({ name, language, out: [] });
      await b.shot(`settings-${name}-${language}`);
      await b.run('document.querySelector("dialog").scrollTo(0, 9999)');
      await b.shot(`settings-${name}-${language}-end`);
      await press(language === 'en' ? 'Close' : 'Fechar');
    }
    await screen(TABLET);
    await wait(200);
  }
  fine();
});

test('an empty library says where Koofr is, and leads there', async () => {
  await press('Excluir An Invented Book');
  await agree();
  await has('conecte o Koofr nas configurações');
  await b.shot('library-empty');
  await press('Abrir as configurações');
  await b.until('the settings', () => b.run(`!!document.querySelector('dialog[aria-label="Configurações"]')`));
  await closeSettings();
  await add('book.pdf', 'book.stacks');
  expect(await text()).not.toContain('conecte o Koofr');
  fine();
});
