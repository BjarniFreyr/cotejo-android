// Which column of a page a finger means, as data: there is no page, database or network here.
import type { PageContent } from './types';
import { wordAt } from './text';

type Word = PageContent['words'][number];

/** The words in a row on one line, up to a space as wide as those between columns. */
function rowsOf(words: Word[]): { left: number; right: number; words: Word[] }[] {
  const rows: { left: number; right: number; words: Word[] }[] = [];
  let last: Word | null = null;
  for (const w of words) {
    const [, , x0, y0, x1, y1] = w;
    const row = rows.at(-1);
    const high = last ? Math.min(y1 - y0, last[5] - last[3]) : 0;
    if (row && last && Math.min(y1, last[5]) - Math.max(y0, last[3]) > high / 2 && x0 - last[4] < high && x0 - last[4] > -high) {
      row.words.push(w);
      row.left = Math.min(row.left, x0);
      row.right = Math.max(row.right, x1);
    } else rows.push({ left: x0, right: x1, words: [w] });
    last = w;
  }
  return rows;
}

/**
 * From where to where the column at a point goes. The rows over and under the one there say it, but not each of them: a title may go over two
 * columns, and a line may stick out. Null where the page has no words.
 */
export function columnAt(page: PageContent, x: number, y: number): [left: number, right: number] | null {
  const word = wordAt(page, x, y, Infinity);
  if (!word) return null;
  const rows = rowsOf(page.words);
  const own = rows.find((r) => r.words.includes(word))!;
  const same = rows.filter((r) => Math.min(r.right, own.right) > Math.max(r.left, own.left));
  const few = Math.floor(same.length / 10);
  const left = same.map((r) => r.left).sort((a, b) => a - b)[few];
  const right = same.map((r) => r.right).sort((a, b) => b - a)[few];
  return right > left ? [left, right] : [own.left, own.right];
}
