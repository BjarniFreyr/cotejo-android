// The rules for joining what was done in the tablet and in Zotero, which need no browser.
import { expect, test } from 'bun:test';
import { openBook } from '../src/book';
import { newMark, placesOf, rangeOfMark, withZotero } from '../src/marks';
import { inZotero, pack } from './book';
import { Change, Saved, There, bodyOf, chosen, merge, nextChange, plan, same, settled } from '../src/states';

const base: Saved = { kind: 'highlight', color: '#ffd400', comment: '', text: 'words', tags: ['cod: a'], label: '1', sort: '00000|000001|00010', position: '{"pageIndex":0,"rects":[[1,2,3,4]]}' };
const there = (state: Saved, trashed = false): There => ({ book: 'b', key: 'KEY22222', state, tags: state.tags.map((tag) => ({ tag, type: 1 })), version: 7, trashed });
const change = (was: Saved | null, now: Saved | null, more: Partial<Change> = {}): Change => ({ book: 'b', key: 'KEY22222', was, now, at: '1', ...more });

test('what only one side changed is kept, and codes are added up', () => {
  const [mine, theirs] = [{ ...base, color: '#ff6666', tags: ['cod: a', 'cod: mine'] }, { ...base, comment: 'there', tags: ['cod: theirs'] }];
  expect(merge(base, mine, theirs)).toEqual([{ ...base, color: '#ff6666', comment: 'there', tags: ['cod: mine', 'cod: theirs'] }, []]);
  expect(merge(base, { ...base, comment: 'x' }, { ...base, comment: 'y' })[1]).toEqual(['comment']);
  expect(merge(base, { ...base, comment: 'x' }, { ...base, comment: 'x' })[1]).toEqual([]);
  // The same place, written in another way.
  expect(same(base, { ...base, position: '{ "rects": [[1, 2, 3, 4.0]], "pageIndex": 0 }' })).toBe(true);
});

test('nothing that somebody did in Zotero is replaced without asking', () => {
  const mine = { ...base, comment: 'mine' };
  expect(plan(change(base, mine), there(base))).toEqual({ what: 'send', was: base, now: mine });
  expect(plan(change(base, mine), there({ ...base, comment: 'theirs' })).what).toBe('clash');
  expect(plan(change(base, mine), there(mine)).what).toBe('done');
  expect(plan(change(base, mine), there(base, true))).toEqual({ what: 'clash', theirs: null });
  expect(plan(change(base, mine), undefined)).toEqual({ what: 'clash', theirs: null });
  expect(plan(change(base, null), there(base))).toEqual({ what: 'send', was: base, now: null });
  expect(plan(change(base, null), there({ ...base, comment: 'theirs' })).what).toBe('clash');
  expect(plan(change(base, null), there(base, true)).what).toBe('done');
  expect(plan(change(null, mine), undefined).what).toBe('send');
  // An old safety copy: the highlight went, and changed there, or was deleted there.
  expect(plan(change(null, mine), there(base)).what).toBe('clash');
  expect(plan(change(null, mine), there(mine)).what).toBe('done');
  expect(plan(change(null, mine), there(mine, true)).what).toBe('clash');
  expect(plan(change(null, mine, { revived: true }), there(base, true)).what).toBe('send');
  // The answer was lost, and the user went on.
  expect(plan(change(base, { ...base, comment: 'more' }, { tried: mine }), there(mine))).toEqual({ what: 'send', was: mine, now: { ...base, comment: 'more' } });
});

test('what goes is only what differs, and tags keep their type', () => {
  expect(bodyOf('KEY22222', 'ATTACH22', { ...base, comment: 'x', tags: ['cod: a', 'cod: b'] }, there(base))).toEqual({ key: 'KEY22222', version: 7, annotationComment: 'x', tags: [{ tag: 'cod: a', type: 1 }, { tag: 'cod: b' }] });
  expect(bodyOf('KEY22222', 'ATTACH22', null, there(base))).toEqual({ key: 'KEY22222', version: 7, deleted: 1 });
  expect(bodyOf('KEY22222', 'ATTACH22', base, there(base, true))).toEqual({ key: 'KEY22222', version: 7, deleted: 0 });
  expect(bodyOf('KEY22222', 'ATTACH22', { ...base, kind: 'image' }, undefined)).not.toHaveProperty('annotationText');
});

test('choosing a side, and going on while it is sent', () => {
  const [mine, theirs] = [{ ...base, comment: 'mine', color: '#ff6666', tags: ['cod: a', 'cod: m'] }, { ...base, comment: 'theirs', tags: ['cod: a', 'cod: t'] }];
  const key = () => 'NEWKEY22';
  const all = ['cod: a', 'cod: m', 'cod: t'];
  expect(chosen(change(base, mine, { theirs }), 'mine', there(theirs), key)).toMatchObject({ was: theirs, now: { ...mine, tags: all } });
  // What only this side changed goes along with the comment of the other.
  expect(chosen(change(base, mine, { theirs }), 'theirs', there(theirs), key)).toMatchObject({ was: theirs, now: { ...theirs, color: '#ff6666', tags: all } });
  expect(chosen(change(base, null, { theirs }), 'theirs', there(theirs), key)).toBeUndefined();
  expect(chosen(change(base, mine, { theirs: null }), 'theirs', there(base, true), key)).toBeUndefined();
  expect(chosen(change(base, mine, { theirs: null }), 'mine', there(base, true), key)).toMatchObject({ key: 'KEY22222', was: null, now: mine, revived: true });
  expect(chosen(change(base, mine, { theirs: null }), 'mine', undefined, key)).toMatchObject({ key: 'NEWKEY22', was: null, now: mine });

  // From an old safety copy, it is not known how it was before.
  expect(chosen(change(null, mine, { theirs }), 'mine', there(theirs), key)).toMatchObject({ was: theirs, now: { ...mine, tags: all } });
  expect(chosen(change(null, mine, { theirs }), 'theirs', there(theirs), key)).toMatchObject({ was: theirs, now: { ...theirs, tags: all } });

  expect(settled(change(base, mine), mine, there(mine))).toBeUndefined();
  expect(settled(change(base, { ...mine, comment: 'later' }), mine, there(mine))).toMatchObject({ was: mine, now: { comment: 'later' } });
  expect(settled(change(base, mine), null, there(base, true))).toMatchObject({ was: null, now: mine, revived: true });
  const about = { book: 'b', key: 'KEY22222', was: base, trashed: false };
  expect(nextChange(change(base, mine), about, base)).toBeUndefined();
  expect(nextChange(undefined, { ...about, was: null, trashed: true }, base)).toMatchObject({ was: null, revived: true });
});

test('a passage is where Zotero would put it, also on two pages, without the notes and the running head', async () => {
  const { contents: pages } = await openBook(new Blob([pack(3, 1, [], 'A Book', 'ATTACH22') as BlobPart]));
  const [first, second] = pages;
  const made = newMark(pages, [[1, first.text.indexOf('Line 28')], [2, second.text.indexOf('page has')]], 'highlight', '#ffd400');
  expect(made.text).toBe('Line 28 is here only to fill the page with words The first line of this');
  const [last, next] = [inZotero(1, 28, 0, 10), inZotero(2, 1, 0, 4)];
  expect(JSON.parse(made.position!)).toEqual({ pageIndex: 0, rects: JSON.parse(last.annotationPosition).rects, nextPageRects: JSON.parse(next.annotationPosition).rects });
  expect([made.label, made.sort]).toEqual([last.annotationPageLabel, last.annotationSortIndex]);
  expect(placesOf(pages, made).map((p) => p.page)).toEqual([1, 2]);
  // Read back from Zotero, it is the same passage.
  const back = withZotero(pages, [there(made)], false);
  expect(rangeOfMark(back, 'KEY22222')).toEqual([[1, first.text.indexOf('Line 28')], [2, second.text.indexOf('this page') + 4]]);
  // One that begins inside a word is cut there.
  const at = first.text.indexOf('Line 7') + 2;
  const part = newMark(pages, [[1, at], [1, at + 4]], 'highlight', '#ffd400');
  expect(part.text).toBe('ne 7');
  expect(rangeOfMark(withZotero(pages, [there(part)], false), 'KEY22222')).toEqual([[1, at], [1, at + 4]]);
});
