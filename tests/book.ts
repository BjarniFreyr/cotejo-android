// An invented book, as the real ones cannot be used in tests: its PDF and the package Stacks would make of it.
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

export function pdf(pages: number): Uint8Array {
  const objects = ['<</Type/Catalog/Pages 2 0 R>>', `<</Type/Pages/Count ${pages}/Kids[${Array.from({ length: pages }, (_, i) => `${4 + 2 * i} 0 R`).join(' ')}]>>`, '<</Type/Font/Subtype/Type1/BaseFont/Courier>>'];
  for (let num = 1; num <= pages; num++) {
    const text = linesOf(num).map((l, i) => `BT /F 10 Tf ${LEFT} ${PAGE.height - baseline(i)} Td (${l}) Tj ET`).join('\n');
    objects.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${PAGE.width} ${PAGE.height}]/Resources<</Font<</F 3 0 R>>>>/Contents ${5 + 2 * (num - 1)} 0 R>>`, `<</Length ${text.length}>>stream\n${text}\nendstream`);
  }
  let file = '%PDF-1.4\n';
  const at = objects.map((o, i) => { const start = file.length; file += `${i + 1} 0 obj\n${o}\nendobj\n`; return start; });
  const xref = file.length;
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((a) => `${String(a).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(file);
}

/** `marks` are highlights made in Zotero: the page, the line and the words, first and last. */
export function pack(pages: number, size: number, marks: [page: number, line: number, first: number, last: number][] = [], title = 'An Invented Book'): Uint8Array {
  const contents = Array.from({ length: pages }, (_, i) => {
    const words: number[][] = [];
    let text = '';
    linesOf(i + 1).forEach((line, l) => {
      for (const w of line.matchAll(/\S+/g)) words.push([text.length + w.index, text.length + w.index + w[0].length, LEFT + w.index * LETTER, baseline(l) - 9, LEFT + (w.index + w[0].length) * LETTER, baseline(l) + 3]);
      text += `${line}\n`;
    });
    return { page_num: i + 1, printed_page: String(i + 11), ...PAGE, text, words, highlights: marks.flatMap(([page, line, first, last], id) => {
      if (page !== i + 1) return [];
      const on = words.filter((w) => w[3] === baseline(line) - 9).slice(first, last + 1);
      const [start, end] = [on[0][0], on.at(-1)![1]];
      return [{ id: id + 1, kind: 'highlight', color: '#ffd400', comment: '', tags: [], text: text.slice(start, end), start, end, boxes: [[on[0][2], on[0][3], on.at(-1)![4], on[0][5]]] }];
    }) };
  });
  const notes = contents.flatMap(({ page_num, text }) => NOTES.map((note, i) => {
    const start = text.indexOf(note);
    const marker = i ? 0 : text.indexOf('sentence1') + 8;
    return { id: page_num * 10 + i, number: String(i + 1), text: note, start_page: page_num, start_pos: start, marker_page: i ? 0 : page_num, marker_start: marker, marker_end: marker && marker + 1, parts: [[[page_num, start], [page_num, start + note.length]]] };
  }));
  const citations = contents.map(({ page_num, printed_page, text }) => ({
    id: page_num, cited_work_id: 1, cited_author_name: 'Someone', cited_title: 'A Cited Work', cited_year: 1901, cited_kind: 'work', stance: 'cites', engagement_depth: '', page_num, printed_page, document_id: 1,
    start_page: page_num, start_pos: text.indexOf('Here a'), end_page: page_num, end_pos: text.indexOf('sentence1') + 8, note_id: page_num * 10, confidence: 'high', review: '', quote_passage: 'Here a sentence', note_text: NOTES[0], explanation: '',
  }));
  return gzipSync(new TextEncoder().encode(JSON.stringify({ format: 1, work: { title, authors: 'Nobody', year: 2000 }, file: { size }, outline: [], pages: contents, notes, citations })));
}
