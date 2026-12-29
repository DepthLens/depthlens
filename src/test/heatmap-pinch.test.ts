// Two fingers on the plot, and an order's colour while the price is zoomed.
import { describe, expect, it } from 'vitest';
import type { Column } from '@/lib/heatmap-data';
import { ZOOM_MIN, clampWindow, pinchStart, pinchZoom } from '@/lib/heatmap-grid';
import { SCALE_EVERY_MS, SCALE_STEADY, priceScale } from '@/lib/heatmap-pro';
import { fillColumn } from '@/lib/heatmap-view';

describe('two-finger zoom', () => {
  it('sideways changes time only, up and down price only', () => {
    expect(pinchZoom(pinchStart(100, 5), 200, 8)).toMatchObject({ time: .5, price: 1 });
    expect(pinchZoom(pinchStart(200, 5), 100, 8)).toMatchObject({ time: 2, price: 1 });
    expect(pinchZoom(pinchStart(5, 100), 8, 200)).toMatchObject({ time: 1, price: .5 });
  });
  it('a slanted pair changes both, each by its own spread', () => { expect(pinchZoom(pinchStart(100, 80), 200, 160)).toMatchObject({ time: .5, price: .5 }); });
  it('a direction that joins in later starts from there, without a jump', () => {
    const joined = pinchZoom(pinchStart(100, 5), 120, 70);
    expect(joined).toEqual({ from: { dx: 120, dy: 70, time: true, price: true }, time: 1, price: 1 });
    expect(pinchZoom(joined.from, 120, 140)).toMatchObject({ time: 1, price: .5 });
  });
  it('fingers that nearly meet do not blow the picture up', () => { expect(pinchZoom(pinchStart(240, 0), 1, 0).time).toBe(10); });
  it('the window keeps its limits', () => { expect(clampWindow(.1, 60)).toBe(ZOOM_MIN); expect(clampWindow(900, 240)).toBe(240); expect(clampWindow(17, 60)).toBe(17); });
});

const T0 = 1_800_000_000_000, SPAN = 400;
const size = (k: number) => 9000 + (k * 7919 % 97) * 420 + (k % 40 === 0 ? 260000 : 0);
const column = (i: number, times = 1): Column => ({ time: T0 + i * 1000, origin: 1000, data: Float32Array.from({ length: SPAN }, (_, k) => size(1000 + k) * times), trades: new Map(), price: 120, gap: false });
/** The same book as saved: every order spread over the five buckets of its row. */
const saved = (i: number): Column => { const c = column(i), out = new Float32Array(SPAN); for (let r = 0; r < SPAN; r += 5) { let sum = 0; for (let k = 0; k < 5; k++) sum += c.data[r + k]!; out.fill(sum / 5, r, r + 5); } return { ...c, data: out, rowStep: .5 }; };
const live = Array.from({ length: 30 }, (_, i) => column(i));

describe('colours while zooming the price', () => {
  it('the range follows the book around the price; none before the first book', () => {
    expect(priceScale(null, [{ ...column(0), data: new Float32Array(0), priceOnly: true }], 1, 5, 97, T0)).toBeNull();
    const s = priceScale(null, live, 1, 5, 97, T0)!;
    expect(s.hi).toBeGreaterThan(s.lo); expect(s.hi).toBeLessThan(300000); expect(s.books).toBe(30);
  });
  it('small changes keep the range, a really different book replaces it', () => {
    const s = priceScale(null, live, 1, 5, 97, T0)!, later = T0 + SCALE_EVERY_MS;
    expect(priceScale(s, live.map((_, i) => column(i, 1.1)), 1, 5, 97, later)).toEqual({ ...s, at: later });
    expect(priceScale(s, live.map((_, i) => column(i, 3)), 1, 5, 97, later)!.hi).toBeGreaterThan(s.hi * SCALE_STEADY);
    expect(priceScale(s, [], 1, 5, 97, later)).toMatchObject({ lo: s.lo, hi: s.hi });
    const longer = priceScale(s, [...live.map((_, i) => saved(i)), ...live], 1, 5, 97, later)!; // saved history comes into view
    expect([longer.lo, longer.hi]).toEqual([s.lo, s.hi]); expect(longer.lift).toBeGreaterThan(1);
  });
  it('an order has the same colour however many rows are joined', () => {
    const s = priceScale(null, live, 1, 5, 97, T0)!, wall = 1200;
    const colour = (g: number) => { const px = new Uint8ClampedArray(20 * 4), top = Math.floor(wall / g) * g + g - 1 + 10 * g; fillColumn(px, 1, 0, live[0]!, 20, top, g, s.lo, s.hi, 3, 0, false, 1, 1); return [...px.slice(40, 43)]; };
    for (const g of [2, 5, 10, 20]) expect(colour(g)).toEqual(colour(1));
    expect(colour(1)[0]).toBeGreaterThan(150); expect(colour(1)[1]).toBeLessThan(80);
  });
  it('saved rows get one strength for every zoom, and none is added without a live book to compare with', () => {
    expect(priceScale(null, live.map((_, i) => saved(i)), 1, 5, 97, T0)!.lift).toBe(1);
    expect(priceScale(null, [...live.map((_, i) => saved(i)), ...live], 1, 5, 97, T0)!.lift).toBeGreaterThan(1);
  });
});
