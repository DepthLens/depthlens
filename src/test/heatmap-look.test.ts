import { describe, expect, it } from 'vitest';
import { HeatmapBuffer, type Column, type HistoryBar } from '@/lib/heatmap-data';
import { SlotGrid, fitPriceView, priceExtent, rowGrouping, slotSeconds, steadyPriceView } from '@/lib/heatmap-grid';
import { heatCandleSeconds, heatCandles } from '@/lib/heatmap-candles';
import { SPHERE_MAX_R, SPHERE_MIN_R, gatherSpheres, joinSpheres, sphereRadius, sphereReference } from '@/lib/heatmap-bubbles';
import { bookScale, heatPos, volumeBars } from '@/lib/heatmap-pro';
import { barPrice, binanceBar, bybitBar } from '@/lib/heatmap-store';
import { heatRowSize } from '@/lib/tool-layout';
import { candleSizes, clockStep } from '@/lib/heatmap-paint';

const T0 = 1_800_000_000_000;
const bar: HistoryBar = { start: T0, open: 100, high: 104, low: 98, close: 101, volume: 6000, buy: 4000 };
const past = (s: number, b?: HistoryBar): Column => ({ time: T0 + s * 1000, origin: 0, data: new Float32Array(0), trades: new Map(), price: 100, gap: false, priceOnly: true, ...(b ? { bar: b } : {}) });

describe('time window', () => {
  it('always covers the whole window with slots of at least a pixel', () => {
    expect(slotSeconds(60, 740) * 740).toBeGreaterThanOrEqual(3600);
    expect(slotSeconds(5, 740)).toBe(1);
  });
  it('fills unknown time with empty slots, so 60m is 60m from the first second', () => {
    const cols = new SlotGrid().build([past(100), past(101)], (T0 + 101000) / 1000, 60, 1000, 1);
    expect(cols).toHaveLength(60);
    expect(cols[0]!.empty).toBe(true);
    expect(cols.at(-1)!.price).toBe(100);
    expect(cols[59]!.time - cols[0]!.time).toBe(59000);
  });
  it('time labels sit on round clock steps', () => { expect(clockStep(61_000)).toBe(120_000); expect(clockStep(1)).toBe(1000); });
});

describe('price range', () => {
  it('fits the price movement, not the whole order book', () => {
    const view = fitPriceView({ lo: 3606, hi: 3614 }, 3610, .05, 300);
    expect(view.band).toBeGreaterThan(8); expect(view.band).toBeLessThan(20);
  });
  it('a quiet market is not blown up into a storm', () => {
    expect(fitPriceView({ lo: 3608, hi: 3608.2 }, 3608.1, .02, 300).band).toBeGreaterThan(3);
  });
  it('holds still while the price stays well inside', () => {
    const v = { center: 3610, band: 13 }, e = { lo: 3606, hi: 3614 };
    expect(steadyPriceView(v, fitPriceView(e, 3610.2, .05, 300), e, 3610.2)).toEqual(v);
  });
  it('uses the highs and lows of the exchange candles', () => { expect(priceExtent([past(0, bar)])).toEqual({ lo: 98, hi: 104 }); });
  it('joins rows until each is a few pixels tall', () => {
    expect(rowGrouping(20, .05, 900)).toBe(2);
    expect(rowGrouping(5, .05, 900)).toBe(1);
    expect(heatRowSize(20, .01)).toBeLessThanOrEqual(.05);
  });
});

describe('history from the exchange', () => {
  it('reads one-minute candles of both exchanges', () => {
    expect(binanceBar([T0, '100', '104', '98', '101', '60', T0 + 59999, '6000', 9, '40', '4000', '0'])).toEqual(bar);
    expect(bybitBar([String(T0), '100', '104', '98', '101', '60', '6000'])).toEqual({ ...bar, buy: null });
  });
  it('the price inside a candle starts at its open and ends at its close', () => {
    expect(barPrice(bar, 0)).toBeCloseTo(100, 0); expect(barPrice(bar, 59)).toBeCloseTo(101, 0);
  });
  it('never replaces recorded seconds, and keeps round prices in their own row', () => {
    const b = new HeatmapBuffer(3612, .05); b.sample(T0 + 5000, new Map([[3612.1, 1]]), new Map([[3612.15, 2]]), 3612.12);
    b.fill([past(4), past(5), past(6)]);
    expect(b.columns).toHaveLength(3); expect(b.columns[1]!.priceOnly).toBeFalsy();
    for (let i = 361200; i < 361300; i += 5) expect(b.index(i / 100)).toBe(i / 5);
  });
});

describe('candles', () => {
  it('draws the exchange candle with its real open, high, low and close, once', () => {
    const list = heatCandles([past(0, bar), past(1, bar), past(2, bar)], 0, 60);
    expect(list).toHaveLength(1); expect(list[0]).toMatchObject({ open: 100, high: 104, low: 98, close: 101 });
  });
  it('picks a readable width by itself and never splits a one-minute bar', () => {
    expect(heatCandleSeconds(0, 1, 5000, true)).toBe(60);
    expect(heatCandleSeconds(5, 1, 1000, true)).toBeGreaterThanOrEqual(60);
  });
  it('keeps a see-through middle inside the white outline', () => { const s = candleSizes(12); expect(s.body - 2 * s.line).toBeGreaterThan(2); });
  it('volume bars use the candle volume, coloured by who led', () => {
    expect(volumeBars([past(0, bar), past(1, bar)], 0, 60)[0]).toMatchObject({ buy: 4000, sell: 2000, total: 6000 });
  });
});

describe('trade spheres', () => {
  const t = (buy: number, sell: number) => ({ buy, sell, buyCoin: buy / 100, sellCoin: sell / 100, count: 1 });
  it('joins neighbours into one sphere, coloured by the larger side, and loses no volume', () => {
    const list = joinSpheres([{ slot: 1, price: 100, trade: t(300, 0) }, { slot: 2, price: 100.1, trade: t(0, 100) }, { slot: 50, price: 100, trade: t(0, 50) }], 10, 1);
    expect(list).toHaveLength(2); expect(list[0]).toMatchObject({ buy: true, notional: 400 });
    const all = gatherSpheres(list, 400, 1, 1);
    expect(all.reduce((s, b) => s + b.notional, 0)).toBe(450);
  });
  it('a small sphere inside a large one becomes part of it', () => {
    const list = joinSpheres([{ slot: 0, price: 100, trade: t(1000, 0) }, { slot: 12, price: 100, trade: t(0, 200) }], 10, 1);
    expect(list).toHaveLength(2);
    const [one, ...rest] = gatherSpheres(list, 1000, 1, 1);
    expect(rest).toHaveLength(0); expect(one).toMatchObject({ notional: 1200, buy: true });
  });
  it('area follows volume, with a largest size and no specks', () => {
    expect(sphereRadius(100, 400)).toBeCloseTo(SPHERE_MAX_R / 2);
    expect(sphereRadius(9e9, 400)).toBe(SPHERE_MAX_R);
    expect(sphereRadius(1, 400)).toBe(0);
    expect(SPHERE_MIN_R * 2).toBeGreaterThanOrEqual(14);
    expect(sphereReference([5, 1, 3])).toBe(5);
  });
});

describe('colour balance', () => {
  const T1 = T0 + 1000, col = (sizes: number[]): Column => ({ time: T1, origin: 0, data: Float32Array.from(sizes), trades: new Map(), price: 100, gap: false });
  const shares = (sizes: number[]) => { const s = bookScale(null, [col(sizes)], sizes.length, sizes.length - 1, 1, 5, 97, T1)!; return (from: number) => sizes.filter(v => heatPos(v, s.lo, s.hi) >= from).length / sizes.length; };
  it('keeps most of the chart black and blue and only the few largest orders red, whatever the pair', () => {
    for (const k of [1, 1000]) { const at = shares(Array.from({ length: 500 }, (_, i) => k * (i % 25 === 0 ? 60 : 2 + i * 7 % 10))); expect(at(.55)).toBeLessThan(.06); expect(at(.92)).toBeGreaterThan(.01); expect(at(.92)).toBeLessThan(.06); }
  });
  it('a book of nearly equal orders has no red at all', () => { expect(shares(Array.from({ length: 300 }, (_, i) => 100 + i % 7))(.6)).toBe(0); });
});
