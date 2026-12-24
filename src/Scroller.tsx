import { MouseEvent, ReactNode, RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Gesture } from './Selection';

export interface View { width: number; height: number }
/** Another tap at once, about where the one before was. */
const [SOON, NEAR] = [350, 40]; // ms and px
/** What is left beside a column. */
export const MARGIN = 10;
/** The tap that another one followed: where it was on its sheet, and how much of the pages was seen then. */
export interface Tap { sheet: number; x: number; y: number; wide: number; left: number }
/** Where two taps lead: another zoom, with the width that the sheets have then, how far in them the left side goes, and the width of what is seen. */
export interface Closer { zoom: number; width: number; across: number; wide: number }
type Second = (e: { clientX: number; clientY: number; timeStamp: number }) => boolean | null;
/** A sheet, from 0, and how far down it, from 0 to 1. */
export interface Spot { page: number; part: number }

/**
 * Sheets, one under the other, of which only those near the screen exist: the pages of a PDF, or stretches of an EPUB. It has the scroll and
 * the pinch, and keeps what is being read where it is when the sizes change.
 */
export function Scroller({ view, onView, width, tops, total, zoom, target, topOf, start, onPlace, onZoom, onSheet, onTap, onTwice, second, room, acrossOf, onBeside, onShown, sheet, over }: {
  view: View;
  onView: (view: View) => void;
  /** That of the sheets. */
  width: number;
  /** Where each one begins; a new list says that the sizes changed. */
  tops: number[];
  total: number;
  zoom: number;
  /** Where to go; a new object means going there again. */
  target: object | null;
  /** The scroll that shows the target. */
  topOf: () => number;
  /** Where the reading stopped, a third of the way down the screen. */
  start: Spot | null;
  onPlace: (place: Spot) => void;
  onZoom: (zoom: number) => void;
  onSheet: (sheet: number) => void;
  /** In pixels, from the corner of the sheet. */
  onTap: (sheet: number, x: number, y: number) => void;
  /** Two taps in the same place; null is that they are only two taps. */
  onTwice?: (tap: Tap) => Closer | null;
  /** Says whether a tap is the second of two, also one that falls on what the first one opened: null if it is not, and otherwise whether something came of it. */
  second?: RefObject<Second | null>;
  /** How wide what scrolls is at least, if not as what is seen of it: see `room` in `Pages`. */
  room?: number;
  /** From where to where the target is across, in pixels from the side of its sheet. */
  acrossOf?: () => [left: number, right: number] | null;
  /** A tap that was not on a sheet. */
  onBeside?: () => void;
  /** The sheets were rendered, and are not seen yet: their sizes may still change. */
  onShown?: () => void;
  /** Each has its number, from 1, in `data-page`. `after` is how many sheets it is after the one being read, or before it if negative. */
  sheet: (sheet: number, onScreen: boolean, after: number) => ReactNode;
  /** What goes over the sheets and scrolls with them. */
  over: (box: RefObject<HTMLDivElement | null>, gesture: RefObject<Gesture | null>, left: number, sheetAt: (y: number) => number) => ReactNode;
}) {
  const gesture = useRef<Gesture | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const observer = new ResizeObserver(() => onView({ width: box.current!.clientWidth, height: box.current!.clientHeight }));
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);

  const [scrolled, setScrolled] = useState({ top: 0, tops });
  const setTop = (top: number) => setScrolled({ top, tops });
  const sheetAt = (y: number) => {
    const i = tops.findIndex((t) => t > y);
    return Math.max(0, (i < 0 ? tops.length : i) - 1);
  };

  // The point that stays where it is on the screen when the size changes: under the fingers, or a third of the way down.
  const held = useRef({ page: 0, part: 0, x: 0.5, atX: 0, atY: start ? NaN : 0, ...start });
  const pinch = useRef<{ distance: number; ratio: number } | null>(null);
  const hold = (atX: number, atY: number) => {
    const el = box.current!;
    const page = sheetAt(el.scrollTop + atY);
    held.current = { page, part: (el.scrollTop + atY - tops[page]) / ((tops[page + 1] ?? total) - tops[page]), x: (el.scrollLeft + atX) / inner.current!.offsetWidth, atX, atY };
  };
  const heldTop = () => {
    const { page, part, atY } = held.current;
    return tops[page] + part * ((tops[page + 1] ?? total) - tops[page]) - (Number.isNaN(atY) ? view.height / 3 : atY);
  };
  // Right after the size changes, the last scroll is of the old size: with it, the pages on the screen would be thrown away and drawn again.
  const top = scrolled.tops === tops ? scrolled.top : Math.max(0, heldTop());
  useLayoutEffect(() => {
    const { x, atX } = held.current;
    if (!view.width) return;
    inner.current!.style.transform = '';
    box.current!.scrollTop = heldTop();
    box.current!.scrollLeft = x * inner.current!.offsetWidth - atX;
    setTop(box.current!.scrollTop);
  }, [width, tops]);

  const whole = Math.max(width + 16, room || view.width);
  const aside = Math.max(8, (whole - width) / 2);
  useLayoutEffect(() => { if (view.width) onShown?.(); });

  const now = useRef({ hold, zoom, onZoom });
  now.current = { hold, zoom, onZoom };
  useEffect(() => { // not through React, whose listeners cannot stop the browser from scrolling
    const el = box.current!;
    const between = (e: TouchEvent) => {
      const [a, b] = [e.touches[0], e.touches[1]];
      const rect = el.getBoundingClientRect();
      return { distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), x: (a.clientX + b.clientX) / 2 - rect.left, y: (a.clientY + b.clientY) / 2 - rect.top };
    };
    const start = (e: TouchEvent) => {
      if (e.touches.length !== 2 || gesture.current?.on || gesture.current?.pen) return; // a hand that rests while the other selects
      e.preventDefault();
      const { distance, x, y } = between(e);
      now.current.hold(x, y);
      pinch.current = { distance, ratio: 1 };
      inner.current!.style.transformOrigin = `${el.scrollLeft + x}px ${el.scrollTop + y}px`;
    };
    const move = (e: TouchEvent) => {
      if (!pinch.current || e.touches.length !== 2) return;
      e.preventDefault();
      const wanted = now.current.zoom * (between(e).distance / pinch.current.distance);
      pinch.current.ratio = Math.min(4, Math.max(0.5, wanted)) / now.current.zoom;
      inner.current!.style.transform = `scale(${pinch.current.ratio})`;
    };
    const end = () => {
      if (!pinch.current) return;
      const { ratio } = pinch.current;
      pinch.current = null;
      if (Math.abs(ratio - 1) < 0.02) inner.current!.style.transform = '';
      else now.current.onZoom(now.current.zoom * ratio);
    };
    el.addEventListener('touchstart', start, { passive: false });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
    return () => { el.removeEventListener('touchstart', start); el.removeEventListener('touchmove', move); el.removeEventListener('touchend', end); el.removeEventListener('touchcancel', end); };
  }, []);

  useLayoutEffect(() => {
    if (!target || !view.width) return;
    const el = box.current!;
    el.scrollTop = topOf();
    const across = acrossOf?.();
    if (across) {
      const [left, right] = across.map((x) => x + aside);
      if (left < el.scrollLeft || right > el.scrollLeft + el.clientWidth) el.scrollLeft = right - left + 2 * MARGIN > el.clientWidth / 2 ? left - MARGIN : left - el.clientWidth / 3;
    }
    hold(view.width / 2, view.height / 3); // now, as the sizes may change again before the scroll is told
  }, [target, !view.width]);

  const first = sheetAt(top - view.height / 2);
  const last = sheetAt(top + 2.5 * view.height); // further ahead than behind: a scanned page may take seconds to draw
  const seen = [sheetAt(top), sheetAt(top + view.height)];
  const current = sheetAt(top + view.height / 3);
  useEffect(() => onSheet(current), [current]);

  const before = useRef<(Tap & { clientX: number; clientY: number; atY: number; since: number }) | null>(null);
  const twice: Second = (e) => {
    const tap = before.current;
    if (!tap || e.timeStamp - tap.since > SOON || Math.hypot(e.clientX - tap.clientX, e.clientY - tap.clientY) > NEAR) return null;
    before.current = null;
    const to = onTwice?.(tap);
    if (!to) return false;
    const { sheet: page, y, atY } = tap;
    const whole = Math.max(to.width + 16, room || to.wide);
    const left = Math.max(8, (whole - to.width) / 2) + to.across;
    // What was touched stays as far down the screen as it was, and its column begins at the side.
    held.current = { page, part: y / ((tops[page + 1] ?? total) - tops[page]), x: left / whole, atX: MARGIN, atY };
    if (to.zoom === zoom) box.current!.scrollLeft = left - MARGIN; else onZoom(to.zoom);
    return true;
  };
  if (second) second.current = twice;

  const tap = (e: MouseEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest('[data-bar], [data-edge]')) return;
    const on = target.closest<HTMLElement>('[data-page]');
    if (twice(e)) return;
    if (!on) return onBeside?.();
    const rect = on.getBoundingClientRect();
    const [sheet, x, y] = [Number(on.dataset.page) - 1, e.clientX - rect.left, e.clientY - rect.top];
    const el = box.current!;
    before.current = { sheet, x, y, wide: el.clientWidth, left: el.scrollLeft, clientX: e.clientX, clientY: e.clientY, atY: e.clientY - el.getBoundingClientRect().top, since: e.timeStamp };
    onTap(sheet, x, y);
  };

  return (
    <div ref={box} data-scroll className="flex-1 min-h-0 min-w-0 overflow-auto relative touch-pan-x touch-pan-y overscroll-contain select-none [overflow-anchor:none]" onClick={tap}
      onScroll={(e) => { setTop(e.currentTarget.scrollTop); if (!pinch.current) { hold(view.width / 2, view.height / 3); onPlace({ page: held.current.page, part: held.current.part }); } }}>
      <div ref={inner} className="relative" style={{ height: total, width: whole }}>
        {view.width > 0 && tops.slice(first, last + 1).map((_, i) => sheet(first + i, first + i >= seen[0] && first + i <= seen[1], first + i - current))}
        {view.width > 0 && over(box, gesture, aside, sheetAt)}
      </div>
    </div>
  );
}
