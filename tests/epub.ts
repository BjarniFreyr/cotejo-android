// An invented EPUB: a file that has the look of one, as the reader takes the text from the package, and the package that Stacks would make of it.
import { gzipSync } from 'bun';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Point, wait } from './browser';
import { add, b, folder, library, press } from './setup';
import { ATTACHMENT } from './zotero';

/** As `paragraph` writes it: the number of the note, after `Rui Sá.`, is that of the paragraph. */
const pieces = (chapter: number, n: number): [text: string, style?: 'i' | 'sup'][] =>
  [[`Parágrafo ${n} do capítulo ${chapter} fala do `], ['trabalho a bordo', 'i'], [' e cita Rui Sá.'], [String(n), 'sup'], [` Depois segue até o fim, com o que falta para encher as linhas da tela ${n}.`]];
/** The chapters before the notes, and how many paragraphs each has. */
const LONG = [40, 12];
const NOTE = (n: number) => `${n}. Rui Sá, Livro do mar (Rio: Editora, 1980), ${n}.`;
export const TITLES = ['O cais', 'A terra', 'Notas'];

export const epub = (extra = 0) => new TextEncoder().encode(`PK\x03\x04${'epub '.repeat(200)}${'x'.repeat(extra)}`);

/** Highlights made in Zotero: what they say and the address, which may be of another edition of the file. */
export interface Marked { key: string; text: string; cfi: string; sort: string; color?: string }

/** Printed pages begin at every tenth paragraph: 11 to 14 in the first chapter, and 21 and 22 in the second. The last chapter, of the notes, has no addresses. */
export function epubPack(size: number, { marks = [], title = 'An Invented EPUB', made = '2026-01-01T00:00:00Z' }: { marks?: Marked[]; title?: string; made?: string } = {}): Uint8Array {
  const notes: any[] = [];
  const pages = TITLES.map((title, i) => {
    const num = i + 1;
    let text = title;
    const format = { title, marks: [[0, title.length, 'h']] as [number, number, string][], breaks: [] as [number, string][] };
    // As `epub_address.py` of Stacks counts: elements are 2, 4, 6… and texts 1, 3, 5…, each apart, and the line ends between the paragraphs are texts.
    const address = { base: `/6/${2 * num}`, nodes: [['/4/2/1', title.length], ['/4/1', 1]] as [string, number][], runs: [[0, 0, 0, title.length]] as number[][] };
    const markers: [number, number][] = [];
    for (let n = 1; n <= (LONG[i] ?? 0); n++) {
      text += '\n';
      let [elements, texts] = [0, 0];
      if (n % 10 === 1) { format.breaks.push([text.length, String(10 * num + (n - 1) / 10 + 1)]); elements++; }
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
    return { page_num: num, printed_page: i ? `${10 * num + 1}` : '', text, body: [0, text.length], holes: [], markers, format, address: i === 2 ? null : address, highlights: [] as object[] };
  });
  marks.forEach(({ key, text, cfi, sort, color = '#ffd400' }, i) => {
    const page = pages[Number(/\/6\/(\d+)/.exec(cfi)![1]) / 2 - 1];
    const start = page.text.indexOf(text);
    page.highlights.push({ id: i + 1, kind: 'highlight', color, comment: '', tags: [], text, start, end: start + text.length, key, embedded: false, label: '', sort, position: JSON.stringify(selector(cfi)) });
  });
  const citations = notes.map((n) => {
    const { text } = pages[n.marker_page - 1];
    const start = text.lastIndexOf('\n', n.marker_start) + 1;
    return {
      id: n.id, cited_work_id: 1, cited_author_name: 'Rui Sá', cited_title: 'Livro do mar', cited_year: 1980, cited_kind: 'work', cited_zotero_key: '', stance: 'cites', engagement_depth: '', page_num: n.marker_page, printed_page: `“${TITLES[n.marker_page - 1]}”, § ${Number(n.number) + 1}`, document_id: 1,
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
export const covers = (style = 'true') => b.run<number>(`[...document.querySelectorAll('[data-chapter] > .mix-blend-multiply')].filter((e) => ${style}).length`);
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
