// Browser-safe screen grid for the heatmap: the chosen time window always fills the plot, whatever its length.
// Second-by-second columns are joined into evenly spaced time slots (at least one screen pixel each), and the
// price rows are joined until each one is thick enough to read. No sockets, no canvas, no React.
import { ROWS, type Column, type HeatTrade } from './heatmap-data';
import { niceStep } from './tool-layout';
import { savedDepth } from './heatmap-saved';

export const SLOT_MIN_PX = 1; // a slot never gets thinner than this
export const ROW_MIN_PX = 2.5; // nor a price row: an order is a line of a few pixels with softer rows around it, not a brick
const SLOT_SECS = [1, 2, 3, 5, 10, 15, 20, 30, 60, 120, 300, 600, 900, 1800, 3600];

/** Seconds per slot: the finest step (a multiple of what the data has) that still gives every slot SLOT_MIN_PX. */
export function slotSeconds(windowMin: number, width: number, base = 1): number {
  const total = windowMin * 60, w = Math.max(1, width);
  const list = SLOT_SECS.filter(s => s >= base && s % base === 0);
  return list.find(s => w / (total / s) >= SLOT_MIN_PX) ?? list[list.length - 1] ?? base;
}

const isBook = (c: Column) => !c.gap && !c.priceOnly && !c.empty && c.data.length > 0;

/** Mean of the books in one slot. Books saved less far from the price than others say nothing about the rows they don't
 *  reach: such a row is the mean of the books that reach furthest there, so an order doesn't fade where one of them ends. */
function meanBook(books: readonly Column[], origin: number, bucket: number): Float32Array {
  const data = new Float32Array(ROWS), partial = books.length > 1 && books.some(b => b.cover);
  if (!partial) {
    for (const b of books) { const shift = b.origin - origin, from = Math.max(0, -shift), to = Math.min(b.data.length, ROWS - shift); for (let i = from; i < to; i++) data[i + shift]! += b.data[i]!; }
    if (books.length > 1) for (let i = 0; i < ROWS; i++) data[i]! /= books.length;
    return data;
  }
  // Between two edges of what was saved, the same books count for every row.
  const edges = new Set([0, ROWS]);
  for (const b of books) for (const r of b.cover ?? []) for (const p of r) { const i = Math.ceil(p / bucket - .5 - 1e-6) - origin; if (i > 0 && i < ROWS) edges.add(i); }
  const at = [...edges].sort((x, y) => x - y);
  for (let e = 1; e < at.length; e++) {
    const from = at[e - 1]!, to = at[e]!, mid = (origin + from + .5) * bucket, depth = books.map(b => savedDepth(b.cover, mid)), most = Math.max(...depth);
    let n = 0;
    for (let k = 0; k < books.length; k++) {
      if (depth[k] !== most) continue;
      n++; const d = books[k]!.data, shift = books[k]!.origin - origin, end = Math.min(to, d.length + shift);
      for (let i = Math.max(from, shift); i < end; i++) data[i]! += d[i - shift]!;
    }
    if (n > 1) for (let i = from; i < to; i++) data[i]! /= n;
  }
  return data;
}
/** What the books of one slot were saved for together; nothing to say when one of them is known everywhere. */
function coverOfAll(books: readonly Column[]): Column['cover'] {
  const first = books[0]?.cover; if (!first || books.some(b => !b.cover)) return undefined;
  const most = Math.max(...books.map(b => b.cover!.length));
  return Array.from({ length: most }, (_, k) => {
    let lo = Infinity, hi = -Infinity;
    for (const b of books) { const r = b.cover![k]; if (r && r[1] > r[0]) { lo = Math.min(lo, r[0]); hi = Math.max(hi, r[1]); } }
    return hi > lo ? [lo, hi] as const : [0, 0] as const;
  });
}

/** One slot from the columns inside it: mean book (live ones and taller saved rows are not mixed, the live ones count), all trades, every price in order. */
export function joinColumns(part: readonly Column[], time: number, bucket: number): Column {
  const only = part[0]!;
  if (part.length === 1) return only.time === time ? only : { ...only, time };
  const last = part[part.length - 1]!, all = part.filter(isBook), fine = all.filter(c => !c.rowStep), books = fine.length ? fine : all, priced = part.filter(c => !c.gap && !c.empty && Number.isFinite(c.price));
  const price = (priced[priced.length - 1] ?? last).price;
  let origin = last.origin, data: Float32Array = last.data;
  if (books.length) {
    origin = Math.floor(books[books.length - 1]!.price / bucket) - ROWS / 2; data = meanBook(books, origin, bucket);
  }
  const trades = new Map<number, HeatTrade>();
  for (const c of part) for (const [k, t] of c.trades) {
    const cur = trades.get(k);
    if (!cur) { trades.set(k, { ...t }); continue; }
    const a = cur.buy + cur.sell, b = t.buy + t.sell, mid = (k + .5) * bucket;
    if (a + b > 0) cur.price = ((cur.price ?? mid) * a + (t.price ?? mid) * b) / (a + b);
    cur.buy += t.buy; cur.sell += t.sell; cur.count = (cur.count ?? 0) + (t.count ?? 0);
    cur.buyCoin = (cur.buyCoin ?? 0) + (t.buyCoin ?? 0); cur.sellCoin = (cur.sellCoin ?? 0) + (t.sellCoin ?? 0);
  }
  const pricePath: number[] = [];
  for (const c of priced) if (c.pricePath?.length) pricePath.push(...c.pricePath); else pricePath.push(c.price);
  const bar = part.find(c => c.bar)?.bar;
  const out: Column = { time, origin, data, trades, price, gap: !books.length && !priced.length && part.some(c => c.gap), pricePath };
  if (!books.length && priced.length) out.priceOnly = true;
  if (part.every(c => c.empty)) out.empty = true;
  if (part.some(c => c.recorded)) out.recorded = true;
  if (books.length && books.every(c => c.rowStep)) out.rowStep = Math.max(...books.map(c => c.rowStep!));
  const cover = coverOfAll(books); if (cover) out.cover = cover;
  if (bar) out.bar = bar;
  if (part.some(c => c.mixed)) out.mixed = true;
  return out;
}

const NO_DATA = new Float32Array(0);
type Slot = { n: number; first: number; last: number; trades: number; books: number; col: Column };

/** Keeps finished slots, so a new second only rebuilds the slot it falls in. */
export class SlotGrid {
  private slots = new Map<number, Slot>();
  private key = '';
  /** `count` slots ending with slot number `endSlot`; times nothing is known for come back as `empty`. */
  build(raw: readonly Column[], endSlot: number, count: number, stepMs: number, bucket: number): Column[] {
    const key = `${stepMs}:${bucket}`;
    if (key !== this.key) { this.slots.clear(); this.key = key; }
    const first = endSlot - count + 1, out: Column[] = new Array(count);
    for (const k of this.slots.keys()) if (k < first || k > endSlot) this.slots.delete(k);
    let i = 0;
    while (i < raw.length && Math.floor(raw[i]!.time / stepMs) < first) i++;
    let prev: Column | null = null;
    for (let s = first; s <= endSlot; s++) {
      const from = i; let trades = 0, books = 0;
      while (i < raw.length && Math.floor(raw[i]!.time / stepMs) <= s) { trades += raw[i]!.trades.size; if (isBook(raw[i]!)) books++; i++; }
      let col: Column;
      if (i === from) {
        // The one-second timer sometimes skips a beat; one missing slot between two book columns keeps the book it had.
        const next = raw[i], jitter = stepMs <= 2000 && prev && isBook(prev) && next && isBook(next) && Math.floor(next.time / stepMs) === s + 1;
        col = jitter ? { ...prev!, time: s * stepMs, trades: new Map(), pricePath: undefined } as unknown as Column : { time: s * stepMs, origin: 0, data: NO_DATA, trades: new Map(), price: NaN, gap: false, empty: true };
      } else {
        const a = raw[from]!.time, b = raw[i - 1]!.time, n = i - from, hit = this.slots.get(s);
        if (hit && hit.n === n && hit.first === a && hit.last === b && hit.trades === trades && hit.books === books) col = hit.col;
        else { col = joinColumns(raw.slice(from, i), s * stepMs, bucket); this.slots.set(s, { n, first: a, last: b, trades, books, col }); }
      }
      out[s - first] = prev = col;
    }
    return out;
  }
  clear() { this.slots.clear(); this.key = ''; }
}

/** Rows per screen row: 1, 2, 5, 10 … times the picked grouping, until a row is at least ROW_MIN_PX tall. */
export function rowGrouping(band: number, bucket: number, height: number, picked = 1): number {
  const most = Math.max(20, height / ROW_MIN_PX), need = band / (bucket * picked) / most;
  if (!(need > 1)) return picked;
  const nice = niceStep(need) < need * .999 ? niceStep(need * 1.6) : niceStep(need);
  return picked * Math.max(1, Math.round(nice));
}

export type PriceView = { center: number; band: number };
export const FIT_FILL = .62; // the price movement fills about this much of the height
export const FIT_MIN_PCT = .0011; // never closer than this share of the price, so quiet minutes stay calm

/** Highest and lowest price on screen, including the wicks of history candles. */
export function priceExtent(cols: readonly Column[]): { lo: number; hi: number } | null {
  let lo = Infinity, hi = -Infinity;
  const take = (p: number) => { if (p > 0 && Number.isFinite(p)) { if (p < lo) lo = p; if (p > hi) hi = p; } };
  for (const c of cols) { if (c.gap || c.empty) continue; if (c.bar) { take(c.bar.low); take(c.bar.high); } take(c.price); if (c.pricePath) for (const p of c.pricePath) take(p); }
  return hi >= lo ? { lo, hi } : null;
}

/** The range the automatic fit wants: price movement in the middle, far walls left to zooming out or dragging. */
export function fitPriceView(extent: { lo: number; hi: number }, price: number, bucket: number, depthSpan: number): PriceView {
  const lo = Math.min(extent.lo, price), hi = Math.max(extent.hi, price);
  const least = Math.max(price * FIT_MIN_PCT, bucket * 40), most = Math.max(least, depthSpan * 1.15);
  const band = Math.max(least, Math.min(Math.max(most, (hi - lo) * 1.15), (hi - lo) / FIT_FILL));
  return { center: (lo + hi) / 2, band };
}

/** Keep the current range until it is clearly wrong, so the picture does not breathe with every tick. */
export function steadyPriceView(current: PriceView, wanted: PriceView, extent: { lo: number; hi: number }, price: number): PriceView {
  if (!Number.isFinite(current.center) || !(current.band > 0)) return wanted;
  const ratio = wanted.band / current.band, top = current.center + current.band / 2, bottom = top - current.band, edge = current.band * .08;
  const inside = Math.max(extent.hi, price) <= top - edge && Math.min(extent.lo, price) >= bottom + edge;
  return inside && ratio > .72 && ratio < 1.3 ? current : wanted;
}

/** What a wheel turn over the heatmap does: over the plot it zooms time, on the price axis (or with a pinch) price. */
export const wheelAct = (sx: number, sy: number, shift: boolean, ctrl: boolean, overPlot: boolean): 'move' | 'price' | 'zoom' =>
  shift || Math.abs(sx) > Math.abs(sy) ? 'move' : ctrl || !overPlot ? 'price' : 'zoom';

export const ZOOM_MIN = 2, ZOOM_MAX = 60, ZOOM_MAX_RECORDED = 240; // minutes on screen: the closest look, the live hour, and with recorded history
/** How far from the prices on screen a far picture still looks, as a share of the price: about where a saved book ends. */
export const FAR_REACH = .005;
/** The price range of a picture zoomed far out: never taller than the prices on screen with the book's reach on both sides,
 *  because beyond it nothing was ever seen and empty space would read as "no orders". The prices stay inside it. */
export function farPriceView(view: PriceView, wanted: number, extent: { lo: number; hi: number }, reach: number, most: number): PriceView {
  const cap = Math.max(most, extent.hi - extent.lo + reach * 2);
  if (!(wanted > cap)) return view;
  const pad = Math.max(0, (cap - (extent.hi - extent.lo)) / 2 * .9), mid = (extent.lo + extent.hi) / 2;
  return { center: Math.max(mid - pad, Math.min(mid + pad, view.center)), band: cap };
}
/** Minutes on screen after a wheel turn: about a tenth per notch as on the candle chart, less for the small steps of a touchpad. */
export function wheelZoom(windowMin: number, dy: number, max: number): number {
  return clampWindow(windowMin * Math.exp(Math.max(-1, Math.min(1, dy / 100)) * .1), max);
}
/** Minutes on screen, kept between the closest look and the longest window. */
export const clampWindow = (windowMin: number, max: number): number => Math.max(ZOOM_MIN, Math.min(max, windowMin));

/** Two fingers on the plot: `dx` and `dy` are how far apart they are. Each direction zooms its own axis, sideways time and
 *  up/down price, and a slanted pair both. A direction the fingers hardly reach is left alone, because a few px of
 *  shaking there would be a large part of it; it joins in, from where it is, once they open that way. */
export type Pinch = { dx: number; dy: number; time: boolean; price: boolean };
const PINCH_LEAST = 24, PINCH_SHARE = .5;
const pinched = (own: number, other: number) => own >= PINCH_LEAST && own >= other * PINCH_SHARE;
export const pinchStart = (dx: number, dy: number): Pinch => ({ dx, dy, time: pinched(dx, dy), price: pinched(dy, dx) });
/** `time` and `price`: how much of the first range is left, half as much with the fingers twice as far apart and 1 for a
 *  direction left alone. A new `from` means a direction just joined in: count from here, and from the picture as it is now. */
export function pinchZoom(from: Pinch, dx: number, dy: number): { from: Pinch; time: number; price: number } {
  const time = from.time || pinched(dx, dy), price = from.price || pinched(dy, dx);
  if (time !== from.time || price !== from.price) return { from: { dx, dy, time, price }, time: 1, price: 1 };
  return { from, time: time ? from.dx / Math.max(PINCH_LEAST, dx) : 1, price: price ? from.dy / Math.max(PINCH_LEAST, dy) : 1 };
}
/** Where a paused picture ends after a zoom, so the moment under the pointer (0 left, 1 right) stays under it. */
export const zoomedEnd = (end: number, fromMs: number, toMs: number, at: number): number => end + (1 - Math.max(0, Math.min(1, at))) * (toMs - fromMs);
/** A wheel zoom of the picture that ends live, as on the candle chart: the moment under the pointer stays under it. `now` is
 *  where the present stands (px from the left), `least` where it stands with all of its room to the right, `width` the whole
 *  plot. Zooming in on the past moves the present to the right until it leaves the picture, which is then back in time and
 *  ends `behind` ms ago; zooming out brings it back. To the right of the present there is nothing to hold, so it stays put. */
export function liveZoom(windowMin: number, factor: number, x: number, now: number, least: number, width: number): { windowMin: number; now: number; behind: number } {
  const perPx = windowMin / now * factor, at = Math.max(0, Math.min(now, x)), to = Math.max(least, at + (now - at) / factor);
  return to > width ? { windowMin: perPx * width, now: least, behind: (to - width) * perPx * 60000 } : { windowMin: perPx * to, now: to, behind: 0 };
}
/** History is loaded for a few fixed spans, so zooming does not ask for it again at every step. */
export const loadSpan = (windowMin: number): number => [5, 15, 30, 60].find(m => m >= windowMin) ?? ZOOM_MAX_RECORDED;
export function windowLabel(windowMin: number): string {
  const m = Math.round(windowMin), h = Math.floor(m / 60);
  if (h >= 24) { const d = Math.floor(h / 24); return h % 24 ? `${d}d ${h % 24}h` : `${d}d`; }
  return m <= 60 ? `${m}m` : m % 60 ? `${h}h ${m % 60}m` : `${h}h`;
}
/** Dragging the price axis from `from` to `to` (px from the top): how much the price range grows, by the candle chart's own rule. */
export function axisDragScale(from: number, to: number, height: number): number {
  const pad = Math.max(1, height - 1) * .2, up = (y: number) => Math.max(0, height - y) + pad;
  return Math.max(.1, up(from) / up(to));
}

/** The price is in the range, not on its very edge. */
export const holdsPrice = (view: PriceView, price: number) => Math.abs(price - view.center) <= view.band * .46;
/** A range set by hand keeps its height; it only moves on when the price leaves it. */
export const followPriceView = (current: PriceView, price: number): PriceView => holdsPrice(current, price) ? current : { center: price, band: current.band };
/** The range moved just so far that the price is inside it, well off the edge. */
export const keepPrice = (view: PriceView, price: number): PriceView => ({ center: Math.max(price - view.band * .3, Math.min(price + view.band * .3, view.center)), band: view.band });
/** True while any price on screen, or a book reaching `reach` to both sides of it, can be seen in the range. */
export const showsMarket = (view: PriceView, extent: { lo: number; hi: number }, reach: number) =>
  view.center + view.band / 2 > extent.lo - reach && view.center - view.band / 2 < extent.hi + reach;

/** Moving back in time stops while this share of the picture still has recorded data; what lies before it is only empty. */
export const KEEP_RECORDED = .25;
export const earliestEnd = (oldest: number, windowMs: number, now: number) => Math.min(now, oldest + windowMs * KEEP_RECORDED);
