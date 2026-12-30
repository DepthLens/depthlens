import { describe, it, expect } from 'vitest';
import { FARTHEST_MIN, buildNavColumns, farthestWindow, fillGaps, heldColumns, recordedEvery, setRecordedOldest, snapshotToColumn, sparseBooks } from '@/lib/heatmap-recorded';
import { ROWS, heatColor, type Column } from '@/lib/heatmap-data';
import { farPriceView, keepPrice, windowLabel } from '@/lib/heatmap-grid';
import { heatPos, priceScale, recordedLift } from '@/lib/heatmap-pro';

const B = .1, NOW = 1_790_000_000_000, MID = 3558;
const rnd = (n: number) => { let x = (Math.imul(n | 0, 374761393) + 668265263) | 0; x = Math.imul(x ^ (x >>> 13), 1274126177); x ^= x >>> 16; return (x >>> 0) / 4294967296; };
/** Sizes as uneven as gold's real book: most rows hold a few thousand USDT, a few hold hundreds of times more. */
const size = (level: number) => 12000 * Math.exp(1.95 * Math.sqrt(-2 * Math.log(Math.max(1e-6, rnd(level)))) * Math.cos(6.283 * rnd(level + 9e6)));
const live = (time: number): Column => {
  const origin = Math.floor(MID / B) - ROWS / 2, data = new Float32Array(ROWS);
  for (let i = ROWS / 2 - 136; i < ROWS / 2 + 136; i++) data[i] = size(origin + i);
  return { time, origin, data, trades: new Map(), price: MID, gap: false };
};
const saved = (time: number): Column => {
  const base = MID - 13.5, sums = Array.from({ length: 54 }, (_, r) => { let v = 0; for (let k = 0; k < 5; k++) v += size(Math.round((base + r * .5) / B) + k); return v; });
  return snapshotToColumn({ ts: new Date(time).toISOString(), source: 'binance', mid: MID, step: .5, base, bids: sums.map((v, i) => i < 27 ? v : 0), asks: sums.map((v, i) => i < 27 ? 0 : v), close: MID } as never, B);
};
const recording = (from: number, to: number) => { const out: Column[] = []; for (let t = from; t < to; t += 10000) out.push(saved(t)); return out; };

describe('a tab that was hidden: about one live book a minute between recorded ones (Dec 30, red stripes)', () => {
  const start = NOW - 1200000, lone = Array.from({ length: 20 }, (_, i) => live(start + i * 60000 + 2000)), rec = recording(start, NOW);
  it('knows the lone books, and leaves a steady run and the live one now alone', () => {
    expect(sparseBooks(lone).size).toBe(20);
    expect(sparseBooks(Array.from({ length: 10 }, (_, i) => live(NOW + i * 1000))).size).toBe(0);
    expect(sparseBooks([live(Date.now() - 1000), live(Date.now())]).size).toBe(0);
  });
  it('draws the recording there, without a live stripe each minute', () => {
    for (const cols of [fillGaps(lone, rec, start, NOW - 1000).cols, buildNavColumns(lone, rec, start, NOW, 5, B)]) expect(cols.every(c => c.empty || c.recorded)).toBe(true);
  });
  it('a lone book stays where nothing was recorded, so no order is lost', () => {
    expect(buildNavColumns(lone, [], start, NOW, 5, B).filter(c => !c.empty && !c.recorded && c.data.length)).toHaveLength(20);
  });
});

describe('the colours of an uneven book', () => {
  const cols = [...recording(NOW - 600000, NOW - 60000), ...Array.from({ length: 60 }, (_, i) => live(NOW - 60000 + i * 1000))];
  const s = priceScale(null, cols, 1, 5, 97, NOW)!;
  const share = (c: Column, test: (rgb: [number, number, number]) => boolean) => {
    const lift = recordedLift(s.lift, c.rowStep, B); let n = 0, hit = 0;
    for (const v of c.data) if (v > 0) { const x = v * lift, bent = c.rowStep && x < s.hi ? s.hi * (x / s.hi) ** (s.bend ?? 1) : x; n++; if (test(heatColor(heatPos(bent, s.lo, s.hi), 1))) hit++; }
    return hit / n;
  };
  const red = ([r, g]: number[]) => r! > 120 && g! < 60, dark = ([r, , b]: number[]) => r! < 60 && b! < 175;
  it('only a few rows are red, live and recorded', () => { for (const c of [cols[0]!, cols.at(-1)!]) { expect(share(c, red)).toBeGreaterThan(0); expect(share(c, red)).toBeLessThan(.08); } });
  it('at least three quarters stay blue or black, live and recorded', () => { for (const c of [cols[0]!, cols.at(-1)!]) expect(share(c, dark)).toBeGreaterThan(.75); });
  it('the largest saved order keeps the colour of the largest live one', () => { expect(s.bend).toBeGreaterThanOrEqual(1); expect(heatPos(s.hi, s.lo, s.hi)).toBe(1); });
});

describe('zooming out past four hours', () => {
  it('reads coarser steps, never more columns than a screen can use', () => {
    expect([60, 240, 241, 1440, 4320, 20160].map(recordedEvery)).toEqual([5, 5, 15, 60, 300, 900]);
    for (const w of [241, 700, 1440, 5000, 20160]) expect(w * 60 / recordedEvery(w)).toBeLessThanOrEqual(1440);
  });
  it('goes as far as the recording, at least four hours and at most two weeks', () => {
    expect(farthestWindow(NOW, 'NOPE', 60)).toBe(60);
    setRecordedOldest(NOW - 1500 * 60000, 'XAUUSDT'); expect(farthestWindow(NOW, 'XAUUSDT', 240)).toBe(1545);
    setRecordedOldest(NOW - 60000, 'XAUUSDT'); expect(farthestWindow(NOW, 'XAUUSDT', 240)).toBe(240);
    setRecordedOldest(NOW - 90 * 86400000, 'XAUUSDT'); expect(farthestWindow(NOW, 'XAUUSDT', 240)).toBe(FARTHEST_MIN);
  });
  it('the price range stops where nothing was ever seen, with the prices inside', () => {
    const extent = { lo: 3550, hi: 3575 }, v = farPriceView({ center: 3700, band: 400 }, 400, extent, 18, 20);
    expect(v.band).toBe(61); expect(v.center - v.band / 2).toBeLessThanOrEqual(3550); expect(v.center + v.band / 2).toBeGreaterThanOrEqual(3575);
    const near = { center: 3560, band: 12 }; expect(farPriceView(near, 12, extent, 18, 20)).toBe(near);
  });
  it('names long windows in days', () => { expect([240, 1440, 1560].map(windowLabel)).toEqual(['4h', '1d', '1d 2h']); });
  it('a coarse column stands in for the finer ones until they are read, its trades counted once', () => {
    const c = { ...saved(NOW), trades: new Map([[1, { buy: 1, sell: 0 }]]) } as Column, out = heldColumns([c], 60000, 15000, NOW, NOW + 600000);
    expect(out.map(x => x.time - NOW)).toEqual([0, 15000, 30000, 45000]); expect(out.map(x => x.trades.size)).toEqual([1, 0, 0, 0]);
  });
});

it('zooming in keeps the live price in sight', () => {
  expect(keepPrice({ center: 3570, band: 10 }, 3558)).toEqual({ center: 3561, band: 10 });
  expect(keepPrice({ center: 3559, band: 10 }, 3558).center).toBe(3559);
});
