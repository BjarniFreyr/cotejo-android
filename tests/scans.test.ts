import { expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { scan } from './book';
import { add, b, fine, folder, library, press, settled } from './setup';

/** Opens a scan, and gives the lightest and the darkest grey along its middle, from 0 to 255, how many times it goes from one to the other, and how much of it is neither. */
async function drawn(name: string, file: Uint8Array) {
  writeFileSync(join(folder, `${name}.pdf`), file);
  await press('Fechar');
  await library();
  await add(`${name}.pdf`);
  await press(name);
  await settled();
  return b.run<{ width: number; light: number; dark: number; turns: number; pale: number }>(`(() => {
    const c = document.querySelector('[data-page] canvas');
    const own = document.createElement('canvas');
    [own.width, own.height] = [c.width, 1];
    const pen = own.getContext('2d');
    pen.drawImage(c, 0, -(c.height >> 1));
    const all = pen.getImageData(0, 0, c.width, 1).data.filter((_, i) => i % 4 === 0);
    let turns = 0;
    all.forEach((v, i) => { if (i && (v > 127) !== (all[i - 1] > 127)) turns++; });
    return { width: c.width, light: Math.max(...all), dark: Math.min(...all), turns, pale: all.filter((v) => v > 40 && v < 215).length / all.length };
  })()`);
}

// 35 million points: more than what is read whole.
test('a large scan in grey is read smaller, and nothing of it is lost', async () => {
  const { width, light, dark, turns } = await drawn('grey', scan(5000, 7000, 300, 8));
  expect(width).toBeGreaterThan(2000);
  expect(light).toBeGreaterThan(250);
  expect(dark).toBeLessThan(5);
  expect(turns).toBe(599);
  fine();
});

test('a large scan of one bit is as sharp as it was', async () => {
  const { light, dark, turns, pale } = await drawn('bits', scan(5000, 7000, 500, 1));
  expect(light).toBeGreaterThan(250);
  expect(dark).toBeLessThan(5);
  expect(turns).toBeGreaterThan(995); // the last line is on the edge of the page
  expect(pale).toBeLessThan(0.48); // 0.41 as it is, and 0.57 when pdf.js makes it smaller
  fine();
});
