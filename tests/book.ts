// An invented book, as the real ones cannot be used in tests: its PDF and the package Cotejo would make of it.
import { deflateSync } from 'node:zlib';
import { gzipSync } from 'bun';

export const PAGE = { width: 420, height: 600 };
const [LEFT, TOP, STEP, LETTER] = [40, 50, 14, 6]; // Courier at 10 points: every letter is as wide as the others

/** `exam-` and `ple` are one word in two lines, and the 1 after `sentence` calls the note. */
export const LINES = [
  'The first line of this page has nine words',
  'and the second one follows it to give an exam-',
  'ple of a word that was split between lines.',
  'Here a sentence1 has the number of its note.',
  ...Array.from({ length: 24 }, (_, i) => `Line ${i + 5} is here only to fill the page with words`),
];
const NOTES = ['1 Someone, A Cited Work, 1901, p. 12.', '2 Another note, that nobody calls.'];

const baseline = (line: number) => TOP + line * STEP;
const linesOf = (num: number) => [`Running head ${num}`, ...LINES, ...NOTES];

/** The box of a word, by the line it is on (0 is the running head) and its place in it. */
export function wordBox(line: number, index: number, num = 1) {
  const words = [...linesOf(num)[line].matchAll(/\S+/g)];
  const w = words.at(index)!;
  return { x0: LEFT + w.index * LETTER, x1: LEFT + (w.index + w[0].length) * LETTER, y0: baseline(line) - 9, y1: baseline(line) + 3 };
}

/** `extra` is how much the file has that no page uses, to make it as large as a real one. */
export function pdf(pages: number, extra = 0): Uint8Array {
  const objects = ['<</Type/Catalog/Pages 2 0 R>>', `<</Type/Pages/Count ${pages}/Kids[${Array.from({ length: pages }, (_, i) => `${4 + 2 * i} 0 R`).join(' ')}]>>`, '<</Type/Font/Subtype/Type1/BaseFont/Courier>>'];
  for (let num = 1; num <= pages; num++) {
    const text = linesOf(num).map((l, i) => `BT /F 10 Tf ${LEFT} ${PAGE.height - baseline(i)} Td (${l}) Tj ET`).join('\n');
    objects.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${PAGE.width} ${PAGE.height}]/Resources<</Font<</F 3 0 R>>>>/Contents ${5 + 2 * (num - 1)} 0 R>>`, `<</Length ${text.length}>>stream\n${text}\nendstream`);
  }
  if (extra) objects.push(`<</Length ${extra}>>stream\n${'x'.repeat(extra)}\nendstream`);
  return fileOf(objects);
}

/** A PDF with these objects, the first of them its catalog. */
function fileOf(objects: string[]): Uint8Array {
  let file = '%PDF-1.4\n';
  const at = objects.map((o, i) => { const start = file.length; file += `${i + 1} 0 obj\n${o}\nendobj\n`; return start; });
  const xref = file.length;
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((a) => `${String(a).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(file);
}

/**
 * A page that is one image, as those of a scan: white, with `lines` black upright lines, each as wide as the white between them. With 1 bit it is
 * as most scans in black and white; with 8, as those in grey. The image says nothing else, and packs to almost nothing.
 */
export function scan(width: number, height: number, lines: number, bits: 1 | 8): Uint8Array {
  const dark = (x: number) => Math.floor((x * lines * 2) / width) % 2 === 1;
  const row = new Uint8Array(Math.ceil((width * bits) / 8)).fill(255);
  for (let x = 0; x < width; x++) if (dark(x)) { if (bits === 8) row[x] = 0; else row[x >> 3] &= ~(128 >> (x & 7)); }
  const all = new Uint8Array(row.length * height);
  for (let y = 0; y < height; y++) all.set(row, y * row.length);
  const image = Buffer.from(deflateSync(all)).toString('hex') + '>';
  const [w, h] = [PAGE.width, (PAGE.width * height) / width];
  const draw = `${w} 0 0 ${h} 0 0 cm /I Do`;
  return fileOf(['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Count 1/Kids[3 0 R]>>', `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${w} ${h}]/Resources<</XObject<</I 4 0 R>>>>/Contents 5 0 R>>`,
    `<</Type/XObject/Subtype/Image/Width ${width}/Height ${height}/ColorSpace/DeviceGray/BitsPerComponent ${bits}/Filter[/ASCIIHexDecode/FlateDecode]/Length ${image.length}>>stream\n${image}\nendstream`,
    `<</Length ${draw.length}>>stream\n${draw}\nendstream`]);
}

/**
 * A page in layers, as some programs leave a scan: the grey of the ink, one half dark and the other lighter, at half the size, and over it a mask of
 * one bit with `lines` upright lines, through which it is seen on white.
 */
export function layered(width: number, height: number, lines: number): Uint8Array {
  const [w, h] = [width / 2, height / 2];
  const ink = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) ink.fill(20, y * w, y * w + w / 2).fill(120, y * w + w / 2, (y + 1) * w);
  const row = new Uint8Array(Math.ceil(width / 8)).fill(255);
  for (let x = 0; x < width; x++) if (Math.floor((x * lines * 2) / width) % 2 === 1) row[x >> 3] &= ~(128 >> (x & 7));
  const mask = new Uint8Array(row.length * height);
  for (let y = 0; y < height; y++) mask.set(row, y * row.length);
  const packed = (bytes: Uint8Array) => Buffer.from(deflateSync(bytes)).toString('hex') + '>';
  const [a, b] = [packed(ink), packed(mask)];
  const size = [PAGE.width, (PAGE.width * height) / width];
  const draw = `${size[0]} 0 0 ${size[1]} 0 0 cm /I Do`;
  return fileOf(['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Count 1/Kids[3 0 R]>>', `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${size[0]} ${size[1]}]/Resources<</XObject<</I 4 0 R>>>>/Contents 6 0 R>>`,
    `<</Type/XObject/Subtype/Image/Width ${w}/Height ${h}/ColorSpace/DeviceGray/BitsPerComponent 8/Mask 5 0 R/Filter[/ASCIIHexDecode/FlateDecode]/Length ${a.length}>>stream\n${a}\nendstream`,
    `<</Type/XObject/Subtype/Image/Width ${width}/Height ${height}/ImageMask true/BitsPerComponent 1/Filter[/ASCIIHexDecode/FlateDecode]/Length ${b.length}>>stream\n${b}\nendstream`,
    `<</Length ${draw.length}>>stream\n${draw}\nendstream`]);
}

/** Where some words of a line are, as Zotero writes it. */
export function inZotero(page: number, line: number, first: number, last: number) {
  const said = linesOf(page)[line];
  const [a, b] = [wordBox(line, first, page), wordBox(line, last, page)];
  const before = linesOf(page).slice(0, line).join('') + said.slice(0, (a.x0 - LEFT) / LETTER);
  const top = PAGE.height - a.y0;
  return {
    annotationText: said.slice((a.x0 - LEFT) / LETTER, (b.x1 - LEFT) / LETTER), annotationPageLabel: String(page + 10),
    annotationSortIndex: [String(page - 1).padStart(5, '0'), String(before.replace(/\s/g, '').length).padStart(6, '0'), String(PAGE.height - top).padStart(5, '0')].join('|'),
    annotationPosition: JSON.stringify({ pageIndex: page - 1, rects: [[a.x0, PAGE.height - a.y1, b.x1, top]] }),
  };
}

/** `low` are the pages whose citation is doubtful; `cited`, what Cotejo changed in the citation of a page; `marked`, what each highlight has that is not usual. */
interface More { marked?: Record<number, object>; low?: number[]; library?: unknown[]; answered?: string[]; cited?: Record<number, object> }

/**
 * `marks` are highlights made in Zotero: the page, the line and the words, first and last. With an `attachment` it is a package of `FORMAT` 2,
 * where the first of them has the key `MARK0002`, the second `MARK0003`… The `embedded` ones are inside the PDF, and Zotero never sends them.
 */
export function pack(pages: number, size: number, marks: [page: number, line: number, first: number, last: number, embedded?: boolean][] = [], title = 'An Invented Book', attachment?: string, made = '2026-01-01T00:00:00Z', { marked = {}, low = [], library, answered, cited = {} }: More = {}): Uint8Array {
  const now = attachment !== undefined;
  const contents = Array.from({ length: pages }, (_, i) => {
    const words: number[][] = [];
    let text = '';
    linesOf(i + 1).forEach((line, l) => {
      for (const w of line.matchAll(/\S+/g)) words.push([text.length + w.index, text.length + w.index + w[0].length, LEFT + w.index * LETTER, baseline(l) - 9, LEFT + (w.index + w[0].length) * LETTER, baseline(l) + 3]);
      text += `${line}\n`;
    });
    const lines = linesOf(i + 1);
    const layout = {
      matrix: [1, 0, 0, -1, 0, PAGE.height], body: [lines[0].length + 1, text.length - 1], holes: [[text.indexOf(NOTES[0]), text.length - 1]], markers: [[text.indexOf('sentence1') + 8, text.indexOf('sentence1') + 9]],
    };
    return { page_num: i + 1, printed_page: String(i + 11), ...PAGE, text, words, ...(now ? layout : {}), highlights: marks.flatMap(([page, line, first, last, embedded = false], id) => {
      if (page !== i + 1) return [];
      const on = words.filter((w) => w[3] === baseline(line) - 9).slice(first, last + 1);
      const [start, end] = [on[0][0], on.at(-1)![1]];
      const { annotationPageLabel: label, annotationSortIndex: sort, annotationPosition: position } = inZotero(page, line, first, last);
      return [{ ...(now ? { key: `MARK000${id + 2}`, embedded, label, sort, position } : {}), id: id + 1, kind: 'highlight', color: '#ffd400', comment: '', tags: [], text: text.slice(start, end), start, end, boxes: [[on[0][2], on[0][3], on.at(-1)![4], on[0][5]]], ...marked[id] }];
    }) };
  });
  const notes = contents.flatMap(({ page_num, text }) => NOTES.map((note, i) => {
    const start = text.indexOf(note);
    const marker = i ? 0 : text.indexOf('sentence1') + 8;
    return { id: page_num * 10 + i, number: String(i + 1), text: note, start_page: page_num, start_pos: start, marker_page: i ? 0 : page_num, marker_start: marker, marker_end: marker && marker + 1, parts: [[[page_num, start], [page_num, start + note.length]]] };
  }));
  const citations = contents.map(({ page_num, printed_page, text }) => ({
    id: page_num, cited_work_id: 1, cited_author_name: 'Someone', cited_title: 'A Cited Work', cited_year: 1901, cited_kind: 'work', stance: 'cites', engagement_depth: '', page_num, printed_page, document_id: 1,
    start_page: page_num, start_pos: text.indexOf('Here a'), end_page: page_num, end_pos: text.indexOf('sentence1') + 8, note_id: page_num * 10, confidence: low.includes(page_num) ? 'low' : 'high', review: '', quote_passage: 'Here a sentence', note_text: NOTES[0], explanation: '',
    ...(now ? { cited_zotero_key: '', origins: [{ page: page_num, pos: text.indexOf('sentence1') + 8, note: '1', raw: NOTES[0] }] } : {}), ...cited[page_num],
  }));
  return gzipSync(new TextEncoder().encode(JSON.stringify({ ...(now ? { format: 2, made, reading: 0 } : { format: 1 }), work: { title, authors: 'Nobody', year: 2000 }, file: { size, attachment }, outline: [], pages: contents, notes, citations, library, answered })));
}

/** A note with the codebook, as the plugin writes it. */
export const codebook = (codes: string[], meta: Record<string, unknown> = {}) => {
  const data = JSON.stringify({ qdaCodesCodebook: 1, prefixes: { 'cod:': { codes, meta }, 'tema:': { codes: ['tema: x'], meta: {} } } });
  return `<div class="zotero-note znv1"><h1>QDA Codes — Codebook (do not delete)</h1>\n<pre>nada</pre><pre data-qdacodes-store="1">${data.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')}</pre></div>`;
};
