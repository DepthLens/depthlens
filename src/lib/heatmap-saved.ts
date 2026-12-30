// Browser-safe rules for order books read back from a recording: how far from the price each book was saved, which rows
// belong together, and a steady size for an order that stayed. What was not saved is never drawn and never read as an
// order that was taken away. No sockets, no canvas.
import type { Column } from './heatmap-data';

/** Saved price ranges of a column, one per exchange: [from, to). */
export type Cover = readonly (readonly [number, number])[];
/** A book that is missing altogether for a moment covers nothing. */
export const NOTHING_SAVED: readonly [number, number] = [0, 0];

/** The prices a saved book surely holds: its first and last rows can be cut off by the edge of the book, so they don't count. */
export function coverOf(s: { base: number; step: number; bids: readonly number[]; asks: readonly number[] }): readonly [number, number] {
  const n = Math.max(s.bids.length, s.asks.length);
  return n > 2 ? [s.base + s.step, s.base + (n - 1) * s.step] : NOTHING_SAVED;
}

/** How many exchanges' books were saved at this price. Everything that was looked at (a live book, or all of them) is `Infinity`. */
export function savedDepth(cover: Cover | undefined, price: number): number {
  if (!cover) return Infinity;
  let n = 0; for (const [lo, hi] of cover) if (price >= lo - 1e-9 && price < hi - 1e-9) n++;
  return n === cover.length ? Infinity : n;
}

/** Buckets per saved row, when the rows are taller than a bucket and line up with the buckets; 1 otherwise. */
export function rowBuckets(col: Pick<Column, 'rowStep'>, bucket: number): number {
  if (!col.rowStep) return 1;
  const q = col.rowStep / bucket, n = Math.round(q);
  return n > 1 && Math.abs(q - n) < 1e-6 ? n : 1;
}

const isBook = (c: Column | undefined): c is Column => !!c && !c.gap && !c.empty && !c.priceOnly && c.data.length > 0;
/** Sizes within this factor of each other are one order that was refilled or partly taken, not a new one. */
export const STEADY_BAND = 1.6;
/** At most this many columns on each side are looked at. */
export const STEADY_REACH = 8;
type Kept = { left: Column; right: Column; l: number; r: number; col: Column };

/** The picture of a recorded book: a size that only wavers is drawn as one even line, as long as it was there. A column
 *  where the order was gone, much smaller or much larger keeps exactly what was saved, and nothing is drawn where the
 *  recording holds nothing. Hover, walls and the ladder keep the saved sizes. */
export class SteadyRows {
  private kept = new WeakMap<Column, Kept>();
  apply(cols: readonly Column[], bucket: number): readonly Column[] {
    let out: Column[] | null = null;
    const like = (a: Column, b: Column | undefined) => isBook(b) && b.rowStep === a.rowStep;
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i]!;
      if (!isBook(c) || !c.rowStep) continue;
      let l = 0, r = 0;
      while (l < STEADY_REACH && like(c, cols[i - l - 1])) l++;
      while (r < STEADY_REACH && like(c, cols[i + r + 1])) r++;
      const left = cols[i - l]!, right = cols[i + r]!, hit = this.kept.get(c);
      // At the left edge the window slides: what was made with columns that have since left it is still right.
      const same = hit && hit.r === r && hit.right === right && ((hit.l === l && hit.left === left) || (i - l === 0 && hit.l > l));
      const col = same ? hit.col : steady(cols, i, l, r, rowBuckets(c, bucket));
      if (!same) this.kept.set(c, { left, right, l, r, col });
      (out ??= cols.slice())[i] = col;
    }
    return out ?? cols;
  }
}

function steady(cols: readonly Column[], at: number, l: number, r: number, q: number): Column {
  const c = cols[at]!, { origin, data: own } = c, len = own.length, data = new Float32Array(len);
  const books: Float32Array[] = [], shifts: number[] = [];
  for (let k = at - l; k <= at + r; k++) { books.push(cols[k]!.data); shifts.push(origin - cols[k]!.origin); }
  for (let i = 0, end = (Math.floor(origin / q) + 1) * q - origin; i < len; i = end, end += q) {
    const v = own[i]!, to = Math.min(end, len);
    if (!(v > 0)) continue;
    const lo = v / STEADY_BAND, hi = v * STEADY_BAND; let sum = v, m = 1;
    // Outside a column's rows the look-up gives undefined, which fails the comparison like an empty row does.
    for (let k = l - 1; k >= 0; k--) { const x = books[k]![i + shifts[k]!]!; if (!(x >= lo && x <= hi)) break; sum += x; m++; }
    for (let k = l + 1; k <= l + r; k++) { const x = books[k]![i + shifts[k]!]!; if (!(x >= lo && x <= hi)) break; sum += x; m++; }
    const mean = sum / m; for (let j = i; j < to; j++) data[j] = mean;
  }
  return { ...c, data };
}
