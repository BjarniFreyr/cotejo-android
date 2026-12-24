// What `ink.ts` does in the place of pdf.js, against how pdf.js does it, point by point. It needs no browser.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Ink, Layer, inked } from '../src/ink';

let seed = 7;
const some = (most: number) => { seed = (seed * 48271) % 2147483647; return seed % most; };
const layer = (width: number, height: number, numComps: number, bpc: number, bytes: Uint8Array, more = {}): Layer => ({ width, height, numComps, bpc, needsDecode: false, getImageBytes: async (length) => bytes.subarray(0, length), ...more });
function page(width: number, height: number, w: number, h: number, colors: 1 | 3, { decode = false, cut = 0 } = {}): Ink {
  const bits = Uint8Array.from({ length: ((width + 7) >> 3) * height }, () => [0, 255, some(256)][some(3)]);
  const ink = Uint8Array.from({ length: w * h * colors - cut }, () => some(256));
  return { ...layer(w, h, colors, 8, ink), colorSpace: { name: colors === 1 ? 'DeviceGray' : 'DeviceRGB' }, mask: layer(width, height, 1, 1, bits, { needsDecode: decode }) };
}

/** The class of pdf.js itself, without what it does not need here, so that the comparison is with the version that is installed. */
const source = readFileSync(join(import.meta.dir, '../node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs'), 'utf8');
const between = (from: string, to: string) => { const start = source.indexOf(from); return source.slice(start, source.indexOf(to, start + from.length)); };
const theirs = new Function(`
  const MathClamp = (v, min, max) => Math.min(Math.max(v, min), max);
  class FormatError extends Error {}
  ${between('function sumOpaqueRow', 'class PDFImage {')}
  return class {
    get drawWidth() { return Math.max(this.width, this.mask?.width ?? 0); }
    get drawHeight() { return Math.max(this.height, this.mask?.height ?? 0); }
    ${between('  getComponents(buffer) {', '  async fillOpacity(')}
    ${between('  async _fillDownscaledRgba(', '  createBitmap(').replace('this.#fillDownscaledColorMapImage(dest, comps, width, height, rows);', '')}
    ${between('  async fillGrayBuffer(', '  static #') .split('  #fillDownscaledColorMapImage')[0].split('  async _fillDownscaledRgba')[0]}
  }`)() as { new (): any };
async function asPdfjs(image: Ink, width: number, height: number) {
  const of = (l: object) => Object.assign(Object.create(theirs.prototype), l);
  const n = image.numComps;
  const colorSpace = { ...image.colorSpace, fillRgb: (dest: Uint8ClampedArray, _w: number, _h: number, _a: number, _b: number, _c: number, _d: number, comps: Uint8Array) => {
    for (let i = 0; i < comps.length / n; i++) for (let c = 0; c < 3; c++) dest[i * 3 + c] = comps[i * n + (n === 1 ? 0 : c)];
  } };
  const dest = new Uint8ClampedArray(width * height * 4);
  await of({ ...image, colorSpace, mask: of(image.mask as Layer) })._fillDownscaledRgba(dest, width, height);
  return dest;
}

test('it gives what pdf.js gives', async () => {
  for (const [width, height, w, h, colors, more] of [
    [64, 40, 32, 20, 1, {}], [64, 40, 32, 20, 3, {}], [90, 50, 45, 25, 1, { decode: true }], // a line that ends inside a byte
    [130, 36, 65, 18, 3, { decode: true }], [64, 40, 32, 20, 1, { cut: 32 * 5 }], // the file ends before the picture does
  ] as [number, number, number, number, 1 | 3, object][]) {
    const image = page(width, height, w, h, colors, more);
    const ours = new Uint8ClampedArray(width * height); // half of each side, and four bytes a point
    expect(await inked(image, ours, width >> 1, height >> 1)).toBe(true);
    expect(ours.some((v) => v > 0)).toBe(true);
    expect(ours).toEqual(await asPdfjs(image, width >> 1, height >> 1));
  }
});

test('the odd line and column at the end change nothing of the others', async () => {
  const image = page(91, 51, 46, 26, 1); // as the picture is when it was read at half its size
  const [ours, all] = [new Uint8ClampedArray(45 * 25 * 4), await asPdfjs(image, 45, 25)];
  expect(await inked(image, ours, 45, 25)).toBe(true);
  for (let y = 0; y < 24; y++) for (let x = 0; x < 44; x++) expect(ours[(y * 45 + x) * 4 + 3]).toBe(all[(y * 45 + x) * 4 + 3]);
});

test('any other picture is left to pdf.js', async () => {
  const good = page(64, 40, 32, 20, 1);
  const no = async (image: Ink, width = 32, height = 20) => {
    const dest = new Uint8ClampedArray(width * height * 4);
    expect(await inked(image, dest, width, height)).toBe(false);
    expect(dest.some((v) => v > 0)).toBe(false);
  };
  await no({ ...good, mask: null });
  await no({ ...good, mask: [0, 0] });
  await no({ ...good, smask: {} });
  await no({ ...good, needsDecode: true });
  await no({ ...good, bpc: 4 });
  await no({ ...good, colorSpace: { name: 'Indexed' } });
  await no({ ...good, mask: { ...(good.mask as Layer), bpc: 8 } });
  await no(good, 16, 10); // a quarter of the size
  await no(page(64, 40, 64, 40, 1));
});
