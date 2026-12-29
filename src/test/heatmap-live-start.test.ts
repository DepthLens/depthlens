// The first seconds of a live chart: an hour of price history first, the order book a moment later.
import { describe, expect, it } from 'vitest';
import { HeatmapBuffer, type Column } from '@/lib/heatmap-data';
import { SlotGrid } from '@/lib/heatmap-grid';
import { SCALE_EARLY_MS, SCALE_EVERY_MS, bookScale, bookSizes, scaleDue, type BookScale } from '@/lib/heatmap-pro';
import { fillColumn } from '@/lib/heatmap-view';

const T0 = 1_800_000_000_000, STEP = 5000, SLOTS = 720, ROWS_ON_SCREEN = 160, PRICE = 4480, BUCKET = .1;
const top = Math.round((PRICE + 8) / BUCKET) - 1;
const size = (k: number) => 9000 + (k * 7919 % 97) * 420 + (k % 40 === 0 ? 260000 : 0); // ordinary rows, a wall every 4 dollars
const book = (from: number, to: number, times = 1) => { const m = new Map<number, number>(); for (let k = Math.round(from / BUCKET); k < Math.round(to / BUCKET); k++) { const p = (k + .5) * BUCKET; m.set(p, size(k) * times / p); } return m; };
const sample = (b: HeatmapBuffer, t: number, times = 1) => b.sample(t, book(PRICE - 9, PRICE, times), book(PRICE, PRICE + 9, times), PRICE);
const history = (seconds: number): Column[] => Array.from({ length: seconds }, (_, i) => ({ time: T0 - (seconds - i) * 1000, origin: 0, data: new Float32Array(0), trades: new Map(), price: PRICE, gap: false, priceOnly: true }));
/** The chart as it is drawn: columns joined into slots, the scale asked for on every drawing. */
const chart = (b = new HeatmapBuffer(PRICE, BUCKET)) => {
  const grid = new SlotGrid(); let scale: BookScale | null = null;
  return { b, draw(now: number) {
    const cols = grid.build(b.columns, Math.floor(now / STEP), SLOTS, STEP, BUCKET);
    if (scaleDue(scale, now)) scale = bookScale(scale, cols, ROWS_ON_SCREEN, top, 1, 5, 99.5, now);
    return { cols, scale };
  } };
};
const redShare = (col: Column, s: BookScale) => {
  const px = new Uint8ClampedArray(ROWS_ON_SCREEN * 4); let red = 0;
  fillColumn(px, 1, 0, col, ROWS_ON_SCREEN, top, 1, s.lo, s.hi, s.tone, 0, true);
  for (let r = 0; r < ROWS_ON_SCREEN; r++) if (px[r * 4]! > 200 && px[r * 4 + 1]! < 80) red++;
  return red / ROWS_ON_SCREEN;
};
const calm = (d: { cols: Column[]; scale: BookScale | null }) => {
  expect(d.scale).not.toBeNull();
  expect(d.scale!.lo).toBeGreaterThan(8000); expect(d.scale!.hi).toBeGreaterThan(200000); expect(d.scale!.hi).toBeLessThan(320000);
  const last = d.cols.filter(c => !c.empty && !c.priceOnly && !c.gap).at(-1)!, share = redShare(last, d.scale!);
  expect(share).toBeGreaterThan(0); expect(share).toBeLessThan(.12);
};

describe('first seconds of the live heatmap', () => {
  it('has no colour range while there is only price history', () => {
    const c = chart(); c.b.fill(history(3600));
    for (let s = 0; s < 20; s++) expect(c.draw(T0 + s * 1000).scale).toBeNull();
  });
  it('colours the very first book column correctly, however long the wait was', () => {
    for (const wait of [300, 1200, 4900, 30000]) {
      const c = chart(); c.b.fill(history(3600));
      for (let t = 0; t < wait; t += 300) c.draw(T0 + t);
      sample(c.b, T0 + wait); calm(c.draw(T0 + wait));
      sample(c.b, T0 + wait + 1000); calm(c.draw(T0 + wait + 1000));
    }
  });
  it('does not lose a young book between hundreds of seconds nothing is known for', () => {
    const c = chart(); // the price history has not loaded, or could not be loaded
    c.draw(T0);
    for (let s = 1; s <= 90; s++) { sample(c.b, T0 + s * 1000); calm(c.draw(T0 + s * 1000)); }
  });
  it('keeps its range through a reconnect and reads the new book after it', () => {
    const c = chart(); c.b.fill(history(3600));
    for (let s = 0; s < 30; s++) { sample(c.b, T0 + s * 1000); c.draw(T0 + s * 1000); }
    const before = c.draw(T0 + 30000).scale!;
    for (let s = 30; s < 60; s++) { c.b.markGap(T0 + s * 1000, PRICE); expect(c.draw(T0 + s * 1000).scale!.hi).toBeCloseTo(before.hi, 0); }
    for (let s = 60; s < 65; s++) { sample(c.b, T0 + s * 1000); calm(c.draw(T0 + s * 1000)); }
  });
  it('a disconnected start stays without a range until the first real book', () => {
    const c = chart(); c.b.fill(history(3600));
    for (let s = 0; s < 10; s++) { c.b.markGap(T0 + s * 1000, PRICE); expect(c.draw(T0 + s * 1000).scale).toBeNull(); }
    c.b.sample(T0 + 10000, new Map(), new Map(), PRICE); expect(c.draw(T0 + 10000).scale).toBeNull();
    sample(c.b, T0 + 15000); calm(c.draw(T0 + 15000));
  });
  it('a pair switch starts from the new pair\'s own sizes', () => {
    const a = chart(); sample(a.b, T0); const first = a.draw(T0).scale!;
    const b = chart(); b.b.fill(history(3600)); expect(b.draw(T0).scale).toBeNull();
    sample(b.b, T0 + 1000, 50); const second = b.draw(T0 + 1000).scale!;
    expect(second.hi / first.hi).toBeCloseTo(50, 0);
  });
  it('looks again every second while the book is new, then every five', () => {
    const s = { lo: 1, hi: 2, tone: 1, at: T0, books: 1 };
    expect(scaleDue(null, T0)).toBe(true);
    expect(scaleDue(s, T0 + SCALE_EARLY_MS - 1)).toBe(false); expect(scaleDue(s, T0 + SCALE_EARLY_MS)).toBe(true);
    expect(scaleDue({ ...s, books: 100 }, T0 + SCALE_EARLY_MS)).toBe(false); expect(scaleDue({ ...s, books: 100 }, T0 + SCALE_EVERY_MS)).toBe(true);
  });
  it('rows of nearly one size sit in the calm middle, never all red', () => {
    const b = new HeatmapBuffer(PRICE, BUCKET), even = (from: number, to: number) => { const m = new Map<number, number>(); for (let k = Math.round(from / BUCKET); k < Math.round(to / BUCKET); k++) { const p = (k + .5) * BUCKET; m.set(p, 10000 / p); } return m; };
    b.sample(T0, even(PRICE - 9, PRICE), even(PRICE, PRICE + 9), PRICE);
    const s = bookScale(null, b.columns, ROWS_ON_SCREEN, top, 1, 5, 99.5, T0)!;
    expect(redShare(b.columns[0]!, s)).toBe(0);
  });
  it('always reads the newest column and stays bounded on a long book', () => {
    const b = new HeatmapBuffer(PRICE, BUCKET);
    for (let s = 0; s < 1000; s++) b.sample(T0 + s * 1000, new Map([[PRICE + .05, s === 999 ? 7 : 1]]), new Map(), PRICE);
    const { values, books } = bookSizes(b.columns, ROWS_ON_SCREEN, Math.round(PRICE / BUCKET) + 10, 1);
    expect(books).toBe(1000); expect(values.length).toBeLessThanOrEqual(60); expect(Math.max(...values)).toBeGreaterThan(20000);
  });
});
