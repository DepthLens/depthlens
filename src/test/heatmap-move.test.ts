// Moving the heatmap by hand: dragging the price axis, going back in time, and marking time nothing was recorded for.
import { describe, expect, it } from 'vitest';
import { axisDragScale, earliestEnd, followPriceView, holdsPrice, joinColumns, loadSpan, showsMarket, wheelAct, wheelZoom, windowLabel, zoomedEnd, ZOOM_MAX, ZOOM_MAX_RECORDED, ZOOM_MIN } from '@/lib/heatmap-grid';
import { heldCandleSeconds } from '@/lib/heatmap-candles';
import { bookGaps } from '@/lib/heatmap-view';
import { buildNavColumns } from '@/lib/heatmap-recorded';
import { restoreProSettings } from '@/lib/heatmap-pro';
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
    const out = wheelZoom(30, 100, ZOOM_MAX); expect(out).toBeGreaterThan(32); expect(out).toBeLessThan(34); expect(wheelZoom(out, -100, ZOOM_MAX)).toBeCloseTo(30);
  });
  it('follows small touchpad steps, and one wild turn is no more than a notch', () => {
    let w = 30; for (let i = 0; i < 25; i++) w = wheelZoom(w, 4, ZOOM_MAX);
    expect(w).toBeCloseTo(wheelZoom(30, 100, ZOOM_MAX)); expect(wheelZoom(30, 5000, ZOOM_MAX)).toBe(wheelZoom(30, 100, ZOOM_MAX));
  });
  it('stops at the closest look and at what there is to show', () => {
    let near = 60, far = 5; for (let i = 0; i < 80; i++) { near = wheelZoom(near, -100, ZOOM_MAX); far = wheelZoom(far, 100, ZOOM_MAX_RECORDED); }
    expect(near).toBe(ZOOM_MIN); expect(far).toBe(240); expect(wheelZoom(60, 100, ZOOM_MAX)).toBe(60);
  });
  it('back in time keeps the moment under the pointer', () => {
    const end = 10_000_000, from = 1_800_000, to = 3_600_000, at = .25, moment = end - (1 - at) * from, next = zoomedEnd(end, from, to, at);
    expect(next - (1 - at) * to).toBeCloseTo(moment); expect(zoomedEnd(end, from, to, 1)).toBe(end);
  });
  it('asks for history in a few fixed spans and names any length', () => {
    expect([2, 5, 5.1, 29, 60, 60.5, 240].map(loadSpan)).toEqual([5, 5, 15, 30, 60, 240, 240]);
    expect([5, 23.4, 60, 90.2, 119.8, 240].map(windowLabel)).toEqual(['5m', '23m', '60m', '1h 30m', '2h', '4h']);
  });
  it('keeps the candle time while zooming, until candles are too thin or finer ones fit', () => {
    expect(heldCandleSeconds(60, 30, 1, 5000, false)).toBe(60); expect(heldCandleSeconds(60, 120, .3, 5000, false)).toBe(120); expect(heldCandleSeconds(60, 5, 1, 1000, false)).toBe(5);
    expect(heldCandleSeconds(5, 60, 5, 1000, true)).toBe(60); expect(heldCandleSeconds(0, 15, 1, 1000, false)).toBe(15);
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
  it('joined recorded columns remember how tall their rows were saved', () => {
    expect(joinColumns([col(0, { rowStep: .5 }), col(1000, { rowStep: .5 })], 0, .1).rowStep).toBe(.5);
    expect(joinColumns([col(0, { rowStep: .5 }), col(1000)], 0, .1).rowStep).toBeUndefined();
  });
});

describe('a browser that saved the older look', () => {
  it('gets the new colours once and keeps its own bubble size', () => {
    const p = restoreProSettings(JSON.stringify({ look: 2, contrast: 2.6, highCut: 99.5, bubbleScale: 1.4 }));
    expect(p).toMatchObject({ look: 4, contrast: 1, highCut: 97, bubbleScale: 1.4 });
    expect(restoreProSettings(JSON.stringify({ look: 3, contrast: 2.6, soft: true }))).toMatchObject({ look: 4, contrast: 2.6, soft: false });
    expect(restoreProSettings(JSON.stringify({ look: 4, soft: true })).soft).toBe(true);
  });
});
