// Moving the heatmap by hand: dragging the price axis, going back in time, and marking time nothing was recorded for.
import { describe, expect, it } from 'vitest';
import { axisDragScale, earliestEnd, followPriceView, holdsPrice, joinColumns, showsMarket, wheelAct, wheelShare, windowLabel } from '@/lib/heatmap-grid';
import { bookGaps } from '@/lib/heatmap-view';
import { buildNavColumns } from '@/lib/heatmap-recorded';
import { HEATMAP_LOOK, restoreProSettings } from '@/lib/heatmap-pro';
import type { Column } from '@/lib/heatmap-data';

const col = (time: number, extra: Partial<Column> = {}): Column => ({ time, origin: 0, data: new Float32Array([5]), trades: new Map(), price: 100, gap: false, ...extra });

describe('dragging the price axis', () => {
  it('down shows more prices, up shows fewer, and back is where it began', () => {
    expect(axisDragScale(200, 300, 600)).toBeGreaterThan(1); expect(axisDragScale(300, 200, 600)).toBeLessThan(1); expect(axisDragScale(250, 250, 600)).toBe(1);
    expect(axisDragScale(200, 300, 600) * axisDragScale(300, 200, 600)).toBeCloseTo(1);
  });
  it('stays usable when the pointer leaves the chart', () => {
    for (const to of [-5000, 5000]) { const k = axisDragScale(300, to, 600); expect(Number.isFinite(k)).toBe(true); expect(k).toBeGreaterThanOrEqual(.1); expect(k).toBeLessThan(10); }
  });
  it('a range set by hand keeps its height and moves only when the price leaves it', () => {
    const v = { center: 3600, band: 10 };
    expect(holdsPrice(v, 3604)).toBe(true); expect(followPriceView(v, 3604)).toBe(v);
    expect(followPriceView(v, 3606)).toEqual({ center: 3606, band: 10 });
  });
  it('knows when nothing of the market is left on screen', () => {
    const e = { lo: 3600, hi: 3610 };
    expect(showsMarket({ center: 3605, band: 10 }, e, 0)).toBe(true); expect(showsMarket({ center: 3650, band: 10 }, e, 14)).toBe(false); expect(showsMarket({ center: 3620, band: 10 }, e, 14)).toBe(true);
  });
});

describe('the mouse wheel', () => {
  it('zooms time over the plot, a little per notch, and a notch back undoes it', () => {
    expect(wheelAct(0, 100, false, false, true)).toBe('zoom');
    const out = 30 * wheelShare(100); expect(out).toBeGreaterThan(32); expect(out).toBeLessThan(34); expect(out * wheelShare(-100)).toBeCloseTo(30);
  });
  it('follows small touchpad steps, and one wild turn is no more than a notch', () => {
    let w = 30; for (let i = 0; i < 25; i++) w *= wheelShare(4);
    expect(w).toBeCloseTo(30 * wheelShare(100)); expect(wheelShare(5000)).toBe(wheelShare(100));
  });
  it('names any length of time', () => {
    expect([5, 23.4, 60, 90.2, 119.8, 240].map(windowLabel)).toEqual(['5m', '23m', '1h', '1h 30m', '2h', '4h']);
  });
  it('still zooms price on the price axis and with a pinch, and moves time with Shift or sideways', () => {
    expect(wheelAct(0, 100, false, false, false)).toBe('price'); expect(wheelAct(0, 5, false, true, true)).toBe('price');
    expect(wheelAct(0, 100, true, false, true)).toBe('move'); expect(wheelAct(40, 5, false, false, true)).toBe('move');
  });
});

describe('going back in time', () => {
  it('stops while a quarter of the picture still has recorded data, and never lies in the future', () => {
    expect(earliestEnd(1_000_000, 400_000, 9_000_000)).toBe(1_100_000); expect(earliestEnd(1_000_000, 400_000, 1_050_000)).toBe(1_050_000);
  });
  it('marks stretches without a book, not single missed beats', () => {
    const e = (t: number) => col(t, { empty: true, data: new Float32Array(0) }), cols = [e(0), e(1), e(2), col(3), e(4), col(5), col(6, { gap: true }), col(7, { priceOnly: true }), e(8)];
    expect(bookGaps(cols)).toEqual([{ from: 0, to: 3 }, { from: 6, to: 9 }]); expect(bookGaps([])).toEqual([]);
  });
  it('a book saved every ten seconds is held until the next one, without repeating its trades, and never across a hole', () => {
    const rec = [0, 10000, 40000].map(t => col(t, { recorded: true, rowStep: .5, trades: new Map([[1, { buy: 1, sell: 0 }]]) }));
    const out = buildNavColumns([], rec, 0, 50000, 5);
    expect(out[1]!.data).toEqual(rec[0]!.data); expect(out[1]!.trades.size).toBe(0); expect(out[1]!.time).toBe(5000);
    for (const s of [3, 4, 5, 6, 7]) expect(out[s]!.empty).toBe(true);
  });
  it('a held book fills a moment that has only a candle or a price, and leaves both in place', () => {
    const rec = [0, 10000, 20000].map(t => col(t, { recorded: true, rowStep: .5 })), bar = { start: 0, open: 1, high: 2, low: 1, close: 2, volume: 5 };
    const only = col(5000, { priceOnly: true, data: new Float32Array(0), price: 77, bar } as Partial<Column>);
    const out = buildNavColumns([only], rec, 0, 25000, 5);
    expect(out[1]!.data).toEqual(rec[0]!.data); expect(out[1]!.priceOnly).toBeFalsy(); expect(out[1]!.price).toBe(77); expect(out[1]!.bar).toBe(bar as never);
    expect(out[3]!.data).toEqual(rec[1]!.data); expect(out[3]!.bar).toBeUndefined();
  });
  it('joined recorded columns remember how tall their rows were saved', () => {
    expect(joinColumns([col(0, { rowStep: .5 }), col(1000, { rowStep: .5 })], 0, .1).rowStep).toBe(.5);
    expect(joinColumns([col(0, { rowStep: .5 }), col(1000)], 0, .1).rowStep).toBeUndefined();
  });
});

describe('a browser that saved the older look', () => {
  it('gets the new colours once and keeps its own bubble size', () => {
    const p = restoreProSettings(JSON.stringify({ look: 2, contrast: 2.6, highCut: 99.5, bubbleScale: 1.4 }));
    expect(p).toMatchObject({ look: HEATMAP_LOOK, contrast: 1, highCut: 97, bubbleScale: 1.4 });
    expect(restoreProSettings(JSON.stringify({ look: 3, contrast: 2.6, soft: true }))).toMatchObject({ look: HEATMAP_LOOK, contrast: 2.6, soft: false });
  });
});
