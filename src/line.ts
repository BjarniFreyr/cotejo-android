/** The line of the pages to draw: what is on the screen goes first, whatever was asked before. It has no page, database or network. */

/** `after` is how many pages it is after the one being read, or before it if negative. */
export interface Turn { onScreen: boolean; after: number }
/** Begins to draw, calls `done` when it ends, well or not, and gives what stops it. */
type Draw = (done: () => void) => () => void;
interface Asked { turn: Turn; since: number; draw: Draw; stop?: () => void }

/** For how long, in ms, a page has to stay on the screen, or near it, before it is drawn: those that only pass by in a fast scroll are not. */
export const STAY = { seen: 80, near: 350 };

const ripe = ({ turn, since }: Asked) => since + (turn.onScreen ? STAY.seen : STAY.near);
/** The next pages are more likely to be read than those before. */
const rank = ({ turn: { onScreen, after } }: Asked) => (onScreen ? 0 : 1e6) + (after < 0 ? 0.5 - after : after);

export class Line {
  private waiting = new Set<Asked>();
  private drawing = new Set<Asked>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** When the reading went to another page, how long after the time before, and how long the last drawing took. */
  private turned = -Infinity;
  private gap = Infinity;
  private took = 0;

  ask(turn: Turn, draw: Draw) {
    const asked: Asked = { turn, since: performance.now(), draw };
    this.waiting.add(asked);
    this.look();
    return {
      /** The reading went on, and the page is in another place of it. */
      move: (to: Turn) => {
        if (to.onScreen !== asked.turn.onScreen) asked.since = performance.now();
        asked.turn = to;
        this.look();
      },
      leave: () => {
        this.waiting.delete(asked);
        if (this.drawing.delete(asked)) asked.stop?.();
        this.look();
      },
    };
  }

  /** The reading went to another page. */
  turn() {
    const now = performance.now();
    this.gap = now - this.turned;
    this.turned = now;
  }

  /** Until when to wait because the pages pass faster than they are drawn. A jump is one turn alone, and waits for nothing. */
  private hurried() { return this.gap < Math.min(this.took / 2, 300) ? this.turned + 1.5 * this.gap : 0; }

  /** Later, even if at once: the pages move one by one, and it is to choose when all have. */
  private look(ms = 0) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.next(), ms);
  }

  private next() {
    // One at a time, as the worker of pdf.js cannot leave an image halfway; but what is on the screen does not wait for what is not.
    const busy = [...this.drawing];
    const first = [...this.waiting].sort((a, b) => rank(a) - rank(b))[0];
    if (!first || busy.some((d) => d.turn.onScreen || !first.turn.onScreen)) return;
    const now = performance.now();
    const left = Math.max(ripe(first), this.hurried()) - now;
    if (left > 0) return this.look(left);
    this.waiting.delete(first);
    this.drawing.add(first);
    first.stop = first.draw(() => {
      this.took = performance.now() - now;
      if (this.drawing.delete(first)) this.look();
    });
    this.look();
  }
}
