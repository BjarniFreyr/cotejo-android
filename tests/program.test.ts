import { expect, test } from 'bun:test';
import { wait } from './browser';
import { address, at, b, fine, go, library, press, quote, scrolled, settled, site, text } from './setup';

const RED = 'rgb(255, 102, 102)';
const marks = (color: string) => b.run<number>(`[...document.querySelectorAll('[data-page] > .cover')].filter((e) => e.style.background === "${color}").length`);
const mark = async (line = 4) => { await b.drag(await at(line, 0), [await at(line, 3)], { hold: 600 }); await press('Destacar em vermelho'); };
const ready = () => b.until('the program to be kept', () => b.run('navigator.serviceWorker.ready.then(() => !!navigator.serviceWorker.controller)'));

test('the program and the book open without internet, where the reading stopped, with the highlights', async () => {
  await mark();
  await b.tap(await at(4, 1));
  await b.run('document.querySelector("textarea").focus()');
  await b.send('Input.insertText', { text: 'um comentário' });
  await b.run('void (document.querySelector("[data-page]").closest(".overflow-auto").scrollTop = 4000)');
  await wait(1200);
  await ready();
  const place = await scrolled();
  site.on = false;
  await go('about:blank');
  await go(address());
  await settled();
  expect(Math.abs((await scrolled()) - place)).toBeLessThan(3);
  expect(await text()).toContain('An Invented Book');
  await b.run('void (document.querySelector("[data-page]").closest(".overflow-auto").scrollTop = 0)');
  await wait(600);
  expect(await marks(RED)).toBe(1);
  await b.tap(await at(4, 1));
  expect(await quote()).toBe('Here a sentence has');
  expect(await b.run<string>('document.querySelector("textarea").value')).toBe('um comentário');
  await press('Fechar');
  await library();
  await b.until('the list', async () => (await text()).includes('1 destaque feito aqui'));
  expect(await text()).toContain('Pronto para abrir sem internet');
  await b.shot('library');
  fine();
});

test('a new version waits to be asked, and leaves the books and the highlights', async () => {
  await mark();
  await ready();
  await press('Fechar');
  await library();
  const version = await b.run<string>('document.documentElement.dataset.version');
  site.change = (_, t) => t.replaceAll(version, 'another');
  await b.run('caches.open("qda-codes-android-v10")'); // of another program at the same address
  await go(address());
  await b.until('the new version', async () => (await text()).includes('Há uma versão nova'));
  expect(await b.run<string>('document.documentElement.dataset.version')).toBe(version);
  await press('Atualizar');
  await b.until('the change', () => b.run('document.documentElement?.dataset.version === "another"'));
  await library();
  await b.until('the books', async () => (await text()).includes('1 destaque feito aqui'));
  expect((await b.run<string[]>('caches.keys()')).sort()).toEqual(['qda-codes-android-v10', 'stacks-leitor-another']);
  await press('An Invented Book');
  await settled();
  expect(await marks(RED)).toBe(1);
  fine();
});

test('when another program empties the cache, it is filled again', async () => {
  await ready();
  await b.run('caches.keys().then((all) => Promise.all(all.map((k) => caches.delete(k)))).then(() => 0)');
  await go(address());
  await settled();
  await b.until('the cache', () => b.run('caches.match("./").then((r) => !!r)'));
  site.on = false;
  await go('about:blank');
  await go(address());
  await settled();
  fine();
});

test('what the first version kept is there after the database changes', async () => {
  await mark();
  await wait(300);
  await go(`${address()}manifest.webmanifest`); // the same storage, without the program
  // The database as the first version made it, with what is in this one.
  await b.run(`(async () => {
    const done = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    const db = await done(indexedDB.open('stacks-leitor'));
    const kept = {};
    for (const name of ['books', 'changes', 'settings']) { const s = db.transaction(name).objectStore(name); kept[name] = [await done(s.getAll()), await done(s.getAllKeys())]; }
    db.close();
    await done(indexedDB.deleteDatabase('stacks-leitor'));
    const request = indexedDB.open('stacks-leitor', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('books', { keyPath: 'id' });
      request.result.createObjectStore('changes', { keyPath: ['book', 'key'] });
      request.result.createObjectStore('settings');
    };
    const old = await done(request);
    for (const [name, [values, keys]] of Object.entries(kept)) {
      const s = old.transaction(name, 'readwrite').objectStore(name);
      for (const [i, v] of values.entries()) await done(name === 'settings' ? s.put(v, keys[i]) : s.put(v));
    }
    old.close();
  })()`);
  await go(address());
  await settled();
  expect(await marks(RED)).toBe(1);
  expect(await b.run('indexedDB.databases().then((all) => all.find((d) => d.name === "stacks-leitor").version)')).toBe(3);
  fine();
});
