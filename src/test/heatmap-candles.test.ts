import { describe, expect, it } from 'vitest';
import { ROWS, type Column } from '@/lib/heatmap-data';
import { CANDLE_MAX_BODY, HEAT_CANDLE_SECS, candleBodyWidth, candleCentre, candleLabel, heatCandleSeconds, heatCandles } from '@/lib/heatmap-candles';
import { DEFAULT_PRO, FIXED_KEYS, HEATMAP_LOOK, ladderLabelRows, restoreProSettings } from '@/lib/heatmap-pro';

const col = (sec: number, price: number, extra: Partial<Column> = {}): Column => ({ time: sec * 1000, origin: 0, data: new Float32Array(ROWS), trades: new Map(), price, gap: false, ...extra });

describe('candles over the heatmap', () => {
  it('builds open, high, low and close from the per-second prices', () => {
    const cs = heatCandles([100, 104, 98, 101, 103, 107].map((p, i) => col(i, p)), 0, 5);
    expect(cs).toHaveLength(2);
    expect(cs[0]).toMatchObject({ start: 0, first: 0, last: 4, open: 100, high: 104, low: 98, close: 103 });
    expect(cs[1]).toMatchObject({ start: 5000, first: 5, last: 5, open: 107, close: 107 });
  });
  it('lets executed trades stretch the wick but not move the open or close', () => {
    const trades = new Map([[1, { buy: 5, sell: 0, price: 110 }], [2, { buy: 0, sell: 5, price: 95 }], [3, { buy: 1, sell: 0 }]]);
    expect(heatCandles([col(0, 100, { trades }), col(1, 101)], 0, 5)[0]).toMatchObject({ open: 100, high: 110, low: 95, close: 101 });
  });
  it('uses the price path of recorded columns', () => {
    expect(heatCandles([col(0, 102, { pricePath: [100, 105, 99, 102] })], 0, 60)[0]).toMatchObject({ open: 100, high: 105, low: 99, close: 102 });
  });
  it('never invents a price for gaps, empty slots or missing prices', () => {
    expect(heatCandles([col(0, 100, { gap: true }), col(1, 100, { empty: true }), col(2, NaN)], 0, 5)).toEqual([]);
  });
  it('draws the picked time wherever a candle has room, whatever the heatmap shows', () => {
    // [heatmap minutes, picked seconds] on a 770 px wide plot.
    const drawn = (min: number, sec: number) => heatCandleSeconds(sec, 770 / (min * 60), 1000);
    for (const min of [1, 5, 15, 30, 60, 240]) for (const sec of HEAT_CANDLE_SECS) expect([min, sec, drawn(min, sec)]).toEqual([min, sec, sec]);
  });
  it('moves to the next one up only when the candles would be thinner than a line, or finer than the columns', () => {
    expect(heatCandleSeconds(60, 770 / 86400, 1000)).toBe(900);
    expect(heatCandleSeconds(60, 5, 120000)).toBe(300);
    expect(heatCandleSeconds(60, 770 / 86400 / 100, 1000)).toBe(14400);
  });
  it('stands in the middle of its time, and a wide one in the middle of what is seen of it', () => {
    expect(candleCentre(100, 20, 770)).toBe(110);
    expect(candleCentre(-9000, 30000, 770)).toBe(385); // four hours over a five-minute picture
    expect(candleCentre(700, 300, 770)).toBe(735); // the candle still open
  });
  it('caps the body width so the heatmap stays visible', () => {
    expect(candleBodyWidth(180)).toBe(CANDLE_MAX_BODY);
    expect(candleBodyWidth(3)).toBe(3);
  });
  it('labels intervals', () => { expect(HEAT_CANDLE_SECS.map(candleLabel)).toEqual(['1m', '5m', '15m', '30m', '1h', '4h']); });
});

describe('saved heatmap settings', () => {
  it('starts with contrast 1, candles on and flat rows, extra markers and panels off', () => {
    expect(DEFAULT_PRO).toMatchObject({ contrast: 1, candles: true, candleSec: 60, soft: false, ladder: true, volume: true, cvd: false, imbalance: false, pulled: false, iceberg: false, absorption: false });
    expect(restoreProSettings(JSON.stringify({ svp: false }))).toMatchObject({ look: HEATMAP_LOOK, candles: true, svp: true });
  });
  it('a save from before the new look starts with it once; later choices are kept', () => {
    const old = restoreProSettings(JSON.stringify({ candles: false, cvd: true, svp: false }));
    expect(old).toMatchObject({ look: HEATMAP_LOOK, candles: true, cvd: false, svp: true });
    expect(restoreProSettings(JSON.stringify({ ...old, candles: false, volume: false, candleSec: 900 }))).toMatchObject({ candles: false, volume: false, candleSec: 900 });
  });
  it('a browser that saved one of the earlier colour sets keeps its other choices and loses the colour set', () => {
    for (const palette of ['bookmap', 'classic', 'literal']) {
      const s = restoreProSettings(JSON.stringify({ look: HEATMAP_LOOK, palette, contrast: 1.4, candles: false }));
      expect(s).toMatchObject({ contrast: 1.4, candles: false }); expect('palette' in s).toBe(false);
    }
  });
  it('a browser that used the Dec 30 menu gets the new switches once, and keeps its contrast and bubble size', () => {
    const s = restoreProSettings(JSON.stringify({ look: 4, contrast: 1.6, bubbleScale: .7, candles: false, candleSec: 5, ladder: false, volume: false }));
    expect(s).toMatchObject({ look: HEATMAP_LOOK, contrast: 1.6, bubbleScale: .7, candles: true, candleSec: 60, ladder: true, volume: true });
  });
  it('an option that left the Edit menu always has its standard value, whatever was saved', () => {
    const odd = Object.fromEntries(FIXED_KEYS.map(k => [k, typeof DEFAULT_PRO[k] === 'boolean' ? !DEFAULT_PRO[k] : 77]));
    for (const look of [3, 4, HEATMAP_LOOK]) { const s = restoreProSettings(JSON.stringify({ look, ...odd })); for (const k of FIXED_KEYS) expect([k, s[k]]).toEqual([k, DEFAULT_PRO[k]]); }
  });
  it('Time & Sales stays the trader’s own choice (it is in the Order flow menu)', () => { expect(restoreProSettings(JSON.stringify({ look: 4, tape: true })).tape).toBe(true); });
  it('rejects unknown intervals and clamps the contrast', () => {
    expect(restoreProSettings(JSON.stringify({ look: HEATMAP_LOOK, candleSec: 7, contrast: 9 }))).toMatchObject({ candleSec: 60, contrast: 3 });
    expect(restoreProSettings(JSON.stringify({ look: HEATMAP_LOOK, candles: true, candleSec: 14400, contrast: 1.5 }))).toMatchObject({ candles: true, candleSec: 14400, contrast: 1.5 });
  });
});

describe('order sizes beside the heatmap', () => {
  it('labels the biggest orders first and keeps labels apart', () => {
    const v = new Array<number>(40).fill(1); v[10] = 100; v[11] = 90; v[20] = 60;
    expect(ladderLabelRows(v, 4)).toEqual([10, 20]);
  });
  it('labels nothing in an empty book', () => { expect(ladderLabelRows([0, 0, 0], 4)).toEqual([]); });
});
