// The ink of a scan in layers: a picture of one grey after another, and a mask of one bit with the shape of the letters. `vite.config.ts` puts this
// in the worker of pdf.js, which makes it smaller point by point, and took half of the time of a page there. What it gives is the same.

/** What is used of a `PDFImage` of pdf.js. */
export interface Layer {
  width: number;
  height: number;
  numComps: number;
  bpc: number;
  needsDecode: boolean;
  getImageBytes: (length: number, how: { internal: boolean }) => Promise<Uint8Array | Uint8ClampedArray>;
}
export interface Ink extends Layer {
  colorSpace?: { name: string };
  smask?: unknown;
  /** A picture, or the colours that are not seen. */
  mask?: Layer | number[] | null;
}

const bytesOf = (layer: Layer) => layer.getImageBytes(((layer.width * layer.numComps * layer.bpc + 7) >> 3) * layer.height, { internal: true });

/** For the 8 points of a byte, how many of each two are on, a byte for each two: what is added are four counts at once. */
const TWOS = Uint32Array.from({ length: 256 }, (_, v) => [6, 4, 2, 0].reduce((all, shift, i) => all | ((((v >> shift) & 1) + ((v >> (shift + 1)) & 1)) << (8 * i)), 0));
/** How opaque is a point of which so many of 4 are on. */
const ALPHA = [0, 64, 128, 191, 255].map((v) => v << 24);

/**
 * Puts in `dest` the ink at half the size of its mask, as RGBA. It says no, and does nothing, if the picture is not such: then pdf.js does as it always
 * did. An odd line or column at the end of the mask is left out.
 */
export async function inked(image: Ink, dest: Uint8ClampedArray, width: number, height: number): Promise<boolean> {
  const { width: w, height: h, numComps: n, mask, colorSpace } = image;
  if (!mask || Array.isArray(mask) || image.smask || mask.bpc !== 1 || mask.numComps !== 1 || width !== mask.width >> 1 || height !== mask.height >> 1) return false;
  if (image.bpc !== 8 || image.needsDecode || n !== ({ DeviceGray: 1, DeviceRGB: 3 } as Record<string, number>)[colorSpace?.name ?? '']) return false;
  if (w > width + 1 || h > height + 1) return false; // its own points would have to be put together too
  const ink = await bytesOf(image);
  const bits = await bytesOf(mask);
  const row = (mask.width + 7) >> 3;
  const off = mask.needsDecode ? 0 : 0xff; // a point is on where the bit is 0, unless the file says the contrary
  const out = new Uint32Array(dest.buffer, dest.byteOffset, width * height);
  const from = Uint32Array.from({ length: width }, (_, x) => Math.floor((x * w) / width) * n);
  // A file may end before it should.
  const rows = Math.min(height, Math.floor(((ink.length / (w * n)) * height) / h), Math.floor(bits.length / row / 2));
  for (let y = 0; y < rows; y++) {
    const over = 2 * y * row;
    const under = over + row;
    const line = Math.floor((y * h) / height) * w * n;
    for (let x = 0, i = 0; x < width; x += 4, i++) {
      const a = bits[over + i] ^ off;
      const b = bits[under + i] ^ off;
      if (!(a | b)) continue; // most of a page is paper
      let counts = TWOS[a] + TWOS[b];
      for (let k = x, end = Math.min(x + 4, width); k < end; k++, counts >>>= 8) {
        const on = counts & 7;
        if (!on) continue;
        const at = line + from[k];
        out[y * width + k] = ALPHA[on] | (n === 1 ? ink[at] * 0x10101 : ink[at] | (ink[at + 1] << 8) | (ink[at + 2] << 16));
      }
    }
  }
  return true;
}
