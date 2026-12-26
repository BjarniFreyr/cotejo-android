// An invented EPUB: a file that has the look of one, as the reader takes the text from the package, and the package that Cotejo would make of it.
import { gzipSync } from 'bun';
import { deflateRawSync, deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Point, wait } from './browser';
import { add, b, folder, library, press } from './setup';
import { ATTACHMENT } from './zotero';

/** As `paragraph` writes it: the number of the note, after `Rui Sá.`, is that of the paragraph. */
const pieces = (chapter: number, n: number): [text: string, style?: 'i' | 'sup'][] =>
  [[`Parágrafo ${n} do capítulo ${chapter} fala do `], ['ensaio sem ponto', 'i'], [' e cita Rui Sá.'], [String(n), 'sup'], [` Depois segue até o fim, com o que falta para encher as linhas da tela ${n}.`]];
/** The chapters before the notes, and how many paragraphs each has. */
const LONG = [40, 12];
const NOTE = (n: number) => `${n}. Rui Sá, Livro da luz (Rio: Editora, 1980), ${n}.`;
export const TITLES = ['O arco', 'A terra', 'Notas'];

/** A picture of one colour. */
function png(width: number, height: number, colour: [number, number, number]): Uint8Array {
  const chunk = (kind: string, data: Uint8Array) => {
    const body = Buffer.concat([Buffer.from(kind), data]);
    const [length, crc] = [Buffer.alloc(4), Buffer.alloc(4)];
    length.writeUInt32BE(data.length);
    crc.writeUInt32BE(Bun.hash.crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 2], 8);
  const row = Buffer.from([0, ...Array.from({ length: width }, () => colour).flat()]);
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.concat(Array(height).fill(row)))), chunk('IEND', Buffer.alloc(0))]);
}
const DRAWING = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="green"/></svg>');

/** The two pictures of the book, as an EPUB has them: one compressed and one not. */
const [FILE_, PLACES] = (() => {
  const entries = [{ name: 'O/mapa.png', bytes: png(300, 200, [200, 30, 30]), compressed: true }, { name: 'O/letra.svg', bytes: DRAWING, compressed: false }];
  let file = Buffer.alloc(0);
  const places = entries.map(({ name, bytes, compressed }) => {
    const data = compressed ? deflateRawSync(bytes) : bytes;
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50);
    head.writeUInt16LE(compressed ? 8 : 0, 8);
    head.writeUInt16LE(name.length, 26);
    head.writeUInt16LE(4, 28); // with something extra, which is not always as long as what the list at the end of the file says
    const start = file.length;
    file = Buffer.concat([file, head, Buffer.from(name), Buffer.alloc(4), data]);
    return [start, data.length, compressed] as [number, number, boolean];
  });
  return [file, places];
})();
export const epub = (extra = 0) => new Uint8Array(Buffer.concat([FILE_, Buffer.from('epub '.repeat(200) + 'x'.repeat(extra))]));
const MAP = { width: 300, height: 200, type: 'image/png', data: PLACES[0] };
const SIGN = { width: 40, height: 20, type: 'image/svg+xml', data: PLACES[1], inline: true };

/** Highlights made in Zotero: what they say and the address, which may be of another edition of the file. */
export interface Marked { key: string; text: string; cfi: string; sort: string; color?: string; comment?: string; tags?: string[] }

/** Printed pages begin at every tenth paragraph: 11 to 14 in the first chapter, and 21 and 22 in the second. The last chapter, of the notes, has no addresses.
 * With `pictures`: a map before the third paragraph, a sign inside the fifth, five maps after the notes, and a page more, with only a map.
 * Without `printed`, the book has none of those pages.
 * With `look`: how the first chapter looks, with a heading, an item of a list, a link to the second chapter, and an empty line inside a paragraph. */
export function epubPack(size: number, { marks = [], title = 'An Invented EPUB', made = '2026-01-01T00:00:00Z', pictures = false, look = false, printed = true }: { marks?: Marked[]; title?: string; made?: string; pictures?: boolean; look?: boolean; printed?: boolean } = {}): Uint8Array {
  const notes: any[] = [];
  const pages = TITLES.map((title, i) => {
    const num = i + 1;
    let text = title;
    const format = { title, marks: [[0, title.length, 'h']] as [number, number, string][], breaks: [] as [number, string][] };
    // As `epub_address.py` of Cotejo counts: elements are 2, 4, 6… and texts 1, 3, 5…, each apart, and the line ends between the paragraphs are texts.
    const address = { base: `/6/${2 * num}`, nodes: [['/4/2/1', title.length], ['/4/1', 1]] as [string, number][], runs: [[0, 0, 0, title.length]] as number[][] };
    const markers: [number, number][] = [];
    for (let n = 1; n <= (LONG[i] ?? 0); n++) {
      text += '\n';
      let [elements, texts] = [0, 0];
      if (printed && n % 10 === 1) { format.breaks.push([text.length, String(10 * num + (n - 1) / 10 + 1)]); elements++; }
      for (const [said, style] of pieces(num, n)) {
        const [at, node] = [text.length, address.nodes.length];
        text += said;
        address.nodes.push([`/4/${2 * n + 2}/${style ? `${2 * ++elements}/${style === 'sup' ? '2/' : ''}1` : 2 * texts++ + 1}`, said.length]);
        const from = said.length - said.trimStart().length;
        address.runs.push([at + from, node, from, said.trim().length]);
        if (style) format.marks.push([at, text.length, style]);
        if (style === 'sup') { format.marks.push([at, text.length, 'note']); markers.push([at, text.length]); }
      }
      address.nodes.push([`/4/${2 * n + 1}`, 1]);
      notes.push({ id: notes.length + 1, number: String(n), marker_page: num, marker_start: markers.at(-1)![0], marker_end: markers.at(-1)![1] });
    }
    if (i === 2) for (const note of notes) {
      text += '\n';
      Object.assign(note, { text: NOTE(Number(note.number)), start_page: num, start_pos: text.length });
      text += note.text;
      note.parts = [[[num, note.start_pos], [num, text.length]]];
    }
    return { page_num: num, printed_page: i && printed ? `${10 * num + 1}` : '', text, body: [0, text.length], holes: [], markers, format, address: i === 2 ? null : address, highlights: [] as object[] };
  });
  marks.forEach(({ key, text, cfi, sort, color = '#ffd400', comment = '', tags = [] }, i) => {
    const page = pages[Number(/\/6\/(\d+)/.exec(cfi)![1]) / 2 - 1];
    const start = page.text.indexOf(text);
    page.highlights.push({ id: i + 1, kind: 'highlight', color, comment, tags, text, start, end: start + text.length, key, embedded: false, label: '', sort, position: JSON.stringify(selector(cfi)) });
  });
  if (look) {
    const { text } = pages[0];
    const at = (words: string) => text.indexOf(words);
    const lines = [...text.matchAll(/^/gm)].map(({ index }, i): [number, number] => [index, i === 0 ? 0 : i === 2 ? 2 : 1]);
    Object.assign(pages[0], { look: {
      kinds: [{ size: 2, align: 'center', gap: 3 }, { align: 'justify', indent: 1.5 }, { left: 4, gap: 1, item: '•', rule: true }, { italic: true, color: '#800000' }, { bold: true, case: 'uppercase' }, { color: '#1d4ed8', under: true }],
      lines, runs: [[0, text.indexOf('\n'), 3], [at('Parágrafo 1 do'), at('Parágrafo 1 do') + 9, 4], [at('tela 3'), at('tela 3') + 6, 5]],
      links: [[at('tela 3'), at('tela 3') + 6, 2, pages[1].text.indexOf('Parágrafo 6 do')]], breaks: Array(2).fill(text.indexOf('fala do', at('Parágrafo 4 do'))),
    } });
  }
  if (pictures) {
    const { text } = pages[0];
    Object.assign(pages[0], { pictures: [{ ...MAP, at: text.indexOf('Parágrafo 3 do'), alt: 'Mapa do arco' }, { ...SIGN, at: text.indexOf(' Rui Sá.5') }] });
    Object.assign(pages[2], { pictures: Array(5).fill({ ...MAP, at: pages[2].text.length }) });
    pages.push({ ...pages[2], page_num: 4, printed_page: '', text: '', body: [0, 0], format: { title: 'Notas', marks: [], breaks: [] }, highlights: [], pictures: [{ ...MAP, at: 0 }] } as typeof pages[number]);
  }
  const citations = notes.map((n) => {
    const { text } = pages[n.marker_page - 1];
    const start = text.lastIndexOf('\n', n.marker_start) + 1;
    return {
      id: n.id, cited_work_id: 1, cited_author_name: 'Rui Sá', cited_title: 'Livro da luz', cited_year: 1980, cited_kind: 'work', cited_zotero_key: '', stance: 'cites', engagement_depth: '', page_num: n.marker_page, printed_page: `“${TITLES[n.marker_page - 1]}”, § ${Number(n.number) + 1}`, document_id: 1,
      start_page: n.marker_page, start_pos: start, end_page: n.marker_page, end_pos: n.marker_start, note_id: n.id, confidence: 'high', review: '', quote_passage: text.slice(start, n.marker_start), note_text: n.text, explanation: '',
      origins: [{ page: n.marker_page, pos: n.marker_start, note: n.number, raw: n.text }],
    };
  });
  return gzipSync(new TextEncoder().encode(JSON.stringify({
    format: 3, made, reading: 1, work: { title, authors: 'Nobody', year: 2000 }, file: { size, attachment: ATTACHMENT }, outline: TITLES.map((title, i) => ({ level: 1, title, page_num: i + 1, offset: 0 })), pages, notes, citations, library: [], answered: [],
  })));
}
export const selector = (cfi: string) => ({ type: 'FragmentSelector', conformsTo: 'http://www.idpf.org/epub/linking/cfi/epub-cfi.html', value: cfi });

/** Where some words are on the screen, or null if they are not on a sheet that exists: at the part of the width asked of the first, or of the last, of their letters. */
export const find = (chapter: number, words: string, last = false) => b.run<Point | null>(`(() => {
  for (const sheet of document.querySelectorAll('[data-chapter="${chapter}"] .paper-text')) for (const p of sheet.children) {
    let at = p.textContent.indexOf(${JSON.stringify(words)});
    if (at < 0) continue;
    if (${last}) at += ${words.length - 1};
    const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (at < node.length) { const r = document.createRange(); r.setStart(node, at); r.setEnd(node, at + 1); const { x, y, width, height } = r.getBoundingClientRect(); return { x: x + width / 2, y: y + height / 2 }; }
      at -= node.length;
    }
  }
  return null;
})()`);

// --------------------------------------------------------------------------- what the tests of it do

const FILE = epub();
export const NAME = 'An Invented EPUB';
/** Leaves the two files for the library to take. */
export const leave = (how?: Parameters<typeof epubPack>[1]) => {
  writeFileSync(join(folder, 'livro.epub'), FILE);
  writeFileSync(join(folder, 'livro.stacks'), epubPack(FILE.length, how));
};
/** Until the sheets are there and all of them were measured. */
export const ready = async () => { await b.until('the text', () => b.run('!!document.querySelector("[data-chapter] p")')); await wait(800); };
export const read = async () => { await add('livro.epub', 'livro.stacks'); await press(NAME); await ready(); };
export const covers = (style = 'true') => b.run<number>(`[...document.querySelectorAll('[data-chapter] > .cover')].filter((e) => ${style}).length`);
export const red = 'e.style.background === "rgb(255, 102, 102)"';
export const where = async (chapter: number, words: string, last = false) => { const p = await find(chapter, words, last); if (!p) throw new Error(`“${words}” is not on the screen`); return p; };
/** Chooses from some words to others. */
export const pull = async (chapter: number, from: string, to: string) => b.drag(await where(chapter, from), [await where(chapter, to, true)], { hold: 600 });
/** What the tests of it begin with, in the library. */
export async function begin() {
  await press('Fechar');
  await library();
  leave();
}
