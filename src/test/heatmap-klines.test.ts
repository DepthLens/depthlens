// Candles over the heatmap have the exchange's own open, high, low and close, also when they began before the picture did.
import { describe, expect, it } from 'vitest';
import type { HistoryBar } from '@/lib/heatmap-data';
import type { HeatCandle } from '@/lib/heatmap-candles';
import { HeatKlines, trueCandle } from '@/lib/heatmap-klines';

const H4 = 14400_000, START = Math.floor(1_800_000_000_000 / H4) * H4, PAGE = 300 * H4;
const bar = (start: number): HistoryBar => ({ start, open: 100, high: 130, low: 90, close: 120, buy: 1, sell: 1 } as unknown as HistoryBar);
const seen: HeatCandle = { start: START, first: 0, last: 9, open: 111, high: 115, low: 110, close: 114 };
const settle = () => new Promise(r => setTimeout(r, 0));

describe('the exchange’s candle', () => {
  it('replaces what little of a finished one was on screen', () => {
    expect(trueCandle(seen, { bar: bar(START), readAt: START + H4 + 1 }, 14400, 0)).toMatchObject({ open: 100, high: 130, low: 90, close: 120 });
  });
  it('while still open, newer live prices go on top', () => {
    const c = { ...seen, high: 140, close: 139 }, read = { bar: bar(START), readAt: START + 1000 };
    expect(trueCandle(c, read, 14400, START + 5000)).toMatchObject({ open: 100, high: 140, low: 90, close: 139 });
    expect(trueCandle(c, read, 14400, START + 500)).toMatchObject({ close: 120 });
  });
  it('a replay does not show what came later', () => {
    expect(trueCandle(seen, { bar: bar(START), readAt: START + H4 + 1 }, 14400, 0, START + 60000)).toMatchObject({ open: 100, high: 115, low: 100, close: 114 });
  });
  it('without an answer the candle on screen stays', () => { expect(trueCandle(seen, null, 14400, 0)).toBe(seen); });
});

describe('asking for them', () => {
  it('asks once for a page, and says when it is there', async () => {
    const asked: [string, number][] = []; let told = 0;
    const k = new HeatKlines('XAUUSDT', () => told++, async (source, _s, sec, from) => { asked.push([source, sec]); return [bar(from), bar(START)]; });
    const now = START + PAGE * 2;
    for (let i = 0; i < 5; i++) expect(k.get('binance', 14400, START, now)).toBeNull();
    await settle(); expect(asked).toEqual([['binance', 14400]]); expect(told).toBe(1);
    expect(k.get('binance', 14400, START, now)?.bar.high).toBe(130);
    k.get('binance', 14400, START, now + 9e6); expect(asked).toHaveLength(1); // a finished page never changes
  });
  it('a page with the open candle is read again; a failed one is tried again, not at once', async () => {
    let n = 0, ok = false; const k = new HeatKlines('XAUUSDT', () => {}, async () => { n++; return ok ? [bar(START)] : null; });
    const now = START + 1000, ask = async (ms: number) => { const r = k.get('bybit', 14400, START, now + ms); await settle(); return r; };
    await ask(0); await ask(5000); expect(n).toBe(1);
    ok = true; await ask(21000); expect(n).toBe(2);
    expect(await ask(22000)).not.toBeNull(); expect(n).toBe(2);
    await ask(52000); expect(n).toBe(3);
  });
});
