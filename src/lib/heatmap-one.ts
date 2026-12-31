// Browser-safe: one picture from two sources. The recording saves an order book in rows of the recorder's own height; the
// live book of this browser holds every single price, and reaches further. Drawn as they come, the picture changes where the
// page was opened. Here the live book is put into the recorder's rows and every size is read in whole rows, so the same
// order has the same height and the same colour on both sides. The side book, the hover and what is kept stay exact.
import { percentile, type Column } from './heatmap-data';
import { SCALE_EARLY_BOOKS, SCALE_SAMPLES, SCALE_STEADY, USUAL_TO_LARGEST, heatPos, type BookScale } from './heatmap-pro';
import { rowBuckets, savedDepth, type Cover } from './heatmap-saved';

const isBook = (c: Column | undefined): c is Column => !!c && !c.gap && !c.empty && !c.priceOnly && c.data.length > 0;
/** A live book (also one already put into saved rows): it is known at every price. */
const isLive = (c: Column | undefined): c is Column => isBook(c) && !c.cover;

/** The recorder's row height at a price (recorder/src/grid.ts, gridStep). */
export function recorderStep(mid: number): number {
  if (!(mid > 0) || !Number.isFinite(mid)) return 0;
  const raw = mid * .00015, pow = 10 ** Math.floor(Math.log10(raw) + 1e-9), m = raw / pow;
  return (m >= 5 - 1e-9 ? 5 : m >= 2 - 1e-9 ? 2 : 1) * pow;
}
/** Buckets per row of the picture: the recording's own on screen, else the height it would save at this price. */
export function rowsOfPicture(cols: readonly Column[], bucket: number, price: number): number {
  for (let i = cols.length - 1; i >= 0; i--) if (cols[i]!.rowStep && isBook(cols[i])) return rowBuckets(cols[i]!, bucket);
  const rowStep = recorderStep(price);
  return rowStep ? rowBuckets({ rowStep }, bucket) : 1;
}

/** A live book in rows of `q` buckets: each row's total, spread evenly over its buckets as a saved row is. */
export function inRows(col: Column, bucket: number, q: number): Column {
  const { origin, data: own } = col, n = own.length, data = new Float32Array(n);
  for (let i = 0, end = (Math.floor(origin / q) + 1) * q - origin; i < n; i = end, end += q) {
    let sum = 0; const to = Math.min(end, n);
    for (let j = i; j < to; j++) sum += own[j]!;
    if (sum > 0) data.fill(sum / q, i, to);
  }
  return { ...col, data, rowStep: q * bucket };
}

/** A hole in the live book (a hidden tab) up to this long is read against the live books on both sides of it. */
export const HOLE_MAX_MS = 30 * 60000;
/** An order seen at the same price before and after, where the recording in between doesn't reach, is drawn this strong. */
export const HOLE_SHOWN = .85;
/** Shorter than the recording can tell (one book in ten seconds, up to half a minute late). */
export const BLINK_MS = 30000;
/** Orders only the live book reaches come up over this long, and from this strength, beside a stretch that has only the recording. */
export const EDGE_MS = 10 * 60000, EDGE_LEAST = .12;
const EDGE_STEPS = 16;

export class OnePicture {
  private rows = new WeakMap<Column, { q: number; data: unknown; col: Column }>();
  private kept = new WeakMap<Column, { a: unknown; b: unknown; s: number; col: Column }>();
  private seam: { t: number; cover: Cover } | null = null;

  /** Every column in the recording's rows. Saved columns come back as they are. */
  same(cols: readonly Column[], bucket: number, q: number): readonly Column[] {
    if (!(q > 1)) return cols;
    return cols.map(c => {
      if (!isBook(c) || c.rowStep) return c;
      const hit = this.rows.get(c); if (hit?.q === q && hit.data === c.data) return hit.col;
      const col = inRows(c, bucket, q); this.rows.set(c, { q, data: c.data, col }); return col;
    });
  }

  /** The picture only: holes and edges of the live book. No order is drawn that wasn't seen; one that was seen at the same
   *  price before and after a hole runs on, weaker, where the recording could not see it. */
  join(cols: readonly Column[], bucket: number): readonly Column[] {
    let out: Column[] | null = null;
    const put = (i: number, col: Column) => { (out ??= cols.slice())[i] = col; };
    // Stretches of live books; a hole between two of them is closed when it is short.
    const runs: { from: number; to: number }[] = [];
    for (let i = 0; i < cols.length; i++) {
      if (!isLive(cols[i])) continue;
      const last = runs[runs.length - 1];
      if (last && (last.to === i - 1 || cols[i]!.time - cols[last.to]!.time <= HOLE_MAX_MS)) {
        for (let k = last.to + 1; k < i; k++) { const c = cols[k]!; if (isBook(c) && c.cover) { const col = this.hole(c, cols[last.to]!, cols[i]!, bucket); if (col !== c) put(k, col); } else if (!isBook(c) && cols[i]!.time - cols[last.to]!.time <= BLINK_MS) put(k, this.blink(c, cols[last.to]!, cols[i]!)); }
        last.to = i;
      } else runs.push({ from: i, to: i });
    }
    for (const run of runs) {
      let left: { t: number; cover: Cover } | null = null, right: { t: number; cover: Cover } | null = null;
      const t0 = cols[run.from]!.time, t1 = cols[run.to]!.time, a = cols[run.from - 1], b = cols[run.to + 1];
      if (isBook(a) && a.cover) left = this.seam = { t: Math.floor(t0 / 30000) * 30000, cover: a.cover };
      else if (run.from === 0 && this.seam && this.seam.t <= t0 && t0 - this.seam.t < EDGE_MS) left = this.seam;
      if (isBook(b) && b.cover) right = { t: t1, cover: b.cover };
      if (!left && !right) continue;
      for (let i = run.from; i <= run.to; i++) {
        const c = cols[i]!; if (!isLive(c)) continue;
        const l = left ? (c.time - left.t) / EDGE_MS : 1, r = right ? (right.t - c.time) / EDGE_MS : 1, near = l <= r ? left : right, s = Math.min(l, r);
        if (s >= 1 || !near) { if (left && !right && l >= 1) break; continue; }
        put(i, this.edge(c, near.cover, Math.max(0, Math.floor(s * EDGE_STEPS)), bucket));
      }
    }
    return out ?? cols;
  }

  private hole(c: Column, a: Column, b: Column, bucket: number): Column {
    const hit = this.kept.get(c); if (hit && hit.a === a.data && hit.b === b.data) return hit.col;
    let data: Float32Array | null = null, dim: Float32Array | null = null;
    for (let i = 0; i < c.data.length; i++) {
      const at = c.origin + i, x = a.data[at - a.origin] ?? 0, y = b.data[at - b.origin] ?? 0, v = Math.min(x, y);
      if (!(v > c.data[i]!) || savedDepth(c.cover, (at + .5) * bucket) === Infinity) continue;
      data ??= c.data.slice(); dim ??= new Float32Array(c.data.length).fill(1);
      data[i] = v; dim[i] = HOLE_SHOWN;
    }
    const col = data ? { ...c, data, dim: dim! } : c;
    this.kept.set(c, { a: a.data, b: b.data, s: 0, col });
    return col;
  }

  /** A few seconds without a book (the page was opened again, a reconnect), shorter than the recording can fill: only what
   *  stood at the same price before and after them. */
  private blink(c: Column, a: Column, b: Column): Column {
    const data = new Float32Array(a.data.length);
    for (let i = 0; i < data.length; i++) data[i] = Math.min(a.data[i]!, b.data[a.origin + i - b.origin] ?? 0);
    const { empty: _e, priceOnly: _p, ...rest } = c;
    return { ...rest, ...(a.rowStep ? { rowStep: a.rowStep } : {}), gap: false, origin: a.origin, data, dim: new Float32Array(data.length).fill(HOLE_SHOWN) };
  }

  private edge(c: Column, cover: Cover, s: number, bucket: number): Column {
    const hit = this.kept.get(c); if (hit && hit.a === cover && hit.s === s) return hit.col;
    const dim = new Float32Array(c.data.length).fill(1), low = EDGE_LEAST + (1 - EDGE_LEAST) * s / EDGE_STEPS;
    for (let i = 0; i < dim.length; i++) if (savedDepth(cover, (c.origin + i + .5) * bucket) < Infinity) dim[i] = low;
    const col = { ...c, dim };
    this.kept.set(c, { a: cover, b: null, s, col });
    return col;
  }
}

/** How far back from now the colours are measured, and how far from the price of each moment (USD rows either side). */
export const ONE_SPAN_MS = 60 * 60000, ONE_REACH = 20;
/** The one colour range: whole rows of the last hour, live and recorded alike, within ONE_REACH rows of each moment's price.
 *  Neither the zoom nor the time on screen matters to it, and it moves only when the book really changed. */
export function oneScale(last: BookScale | null, cols: readonly Column[], live: readonly Column[], q: number, bucket: number, lowCut: number, highCut: number, now: number): BookScale | null {
  // One book every so often, from each source: the live one second by second would outvote the recording.
  const from = now - ONE_SPAN_MS, every = ONE_SPAN_MS / SCALE_SAMPLES, picked = new Map<number, Column>();
  for (const c of cols) if (isBook(c) && c.cover && c.time >= from) picked.set(Math.floor(c.time / every), c);
  for (const c of live) if (isBook(c) && c.time >= from) picked.set(Math.floor(c.time / every), c);
  // With less than a few minutes of it, every book there is counts.
  let list = [...picked.values()];
  if (list.length < 8) { list = [...cols.filter(c => isBook(c) && c.cover), ...live.filter(isBook)]; if (!list.length) list = cols.filter(isBook); const step = Math.max(1, Math.floor(list.length / SCALE_SAMPLES)); list = list.filter((_, i) => i % step === 0); }
  const values: number[] = [];
  for (const c of list) {
    const mid = Math.floor((Number.isFinite(c.price) ? c.price / bucket : c.origin + c.data.length / 2) / q);
    for (let r = mid - ONE_REACH; r < mid + ONE_REACH; r++) { let sum = 0; for (let k = 0; k < q; k++) sum += c.data[r * q + k - c.origin] ?? 0; if (sum > 0) values.push(sum); }
  }
  const books = list.length;
  if (!values.length) return last && { ...last, at: now };
  const times = list.map(c => c.time), span = Math.max(...times) - Math.min(...times);
  // What a longer stretch showed stays in use.
  if (last && last.books >= SCALE_EARLY_BOOKS && span < (last.span ?? 0) * .8) return { ...last, at: now };
  const lo = percentile(values, Math.max(.0001, lowCut)), mid = percentile(values, 50), hi = Math.max(lo * 1.0001 + 1e-9, percentile(values, highCut), mid * USUAL_TO_LARGEST);
  const usual = heatPos(mid, lo, hi), next = { lo, hi, lift: q, usual, liveUsual: usual, at: now, books, live: true, joined: true, span };
  if (!last || last.books < SCALE_EARLY_BOOKS) return next;
  const near = (a: number, b: number) => a / b < SCALE_STEADY && b / a < SCALE_STEADY;
  return near(hi, last.hi) && near(usual || 1, last.usual || 1) ? { ...last, at: now, books, span: Math.max(span, last.span ?? 0) } : next;
}
