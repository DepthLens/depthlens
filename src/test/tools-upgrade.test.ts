import { describe, expect, it } from 'vitest';
import { addTrade, candleStats, createStore, finishCandle, footprintFit, openPocs, openZones, statText, type Cell } from '@/lib/footprint-data';
import { absorbed, addFill, addFlowTrade, breakRun, createFlowStore, flowSpeed, flowStore, sizeDeltas, type Fill } from '@/lib/taker-orders';
import { paneTimes } from '@/lib/cvd-pane';
import { joinOrders } from '@/lib/heatmap-tape';
import { appendWhale, newWhale, whaleDetail } from '@/lib/whale-data';
import { deltaRank, findDivergences, type CvdBar } from '@/lib/cvd-data';
import { RestFilter } from '@/lib/heatmap-rest';
import { fillColumn } from '@/lib/heatmap-view';
import type { Column } from '@/lib/heatmap-data';
import { DEFAULT_WALLS, detectWalls, eatenText, wallEaten } from '@/lib/heatmap-walls';
import { orderChange, rowKey, tradedRows } from '@/lib/dom-ladder';
import { dayLevels, finishedDays, profileNodes, restoreProfile, untouchedPocs, type ProfileRow, type VolumeCandle } from '@/lib/volume-profile';
import { fundingInterval, fundingRank, hourReading, moveRank, oiMoves, oiReading, parseBybitTicker, priceChange, rate8h, rateYear, rankText } from '@/lib/derivatives-data';

const cells = (list: [number, number, number][]) => new Map<number, Cell>(list.map(([k, bid, ask]) => [k, { bid, ask }]));
const DAY = 86400000, MIN = 60000;

describe('footprint', () => {
  it('compares diagonally and ignores prints below the minimum share', () => {
    const rows = cells([[10, 1, 100], [11, 5, 4], [12, 40, 30]]);
    const loose = finishCandle(rows, 1, 0, 300, 'full', { mode: 'diagonal', minShare: 0 });
    // Buyers at 11 (4) against sellers one row lower (1) is 4x, but tiny.
    expect(loose.rows.find(r => r.row === 11)?.askImb).toBe(true);
    const strict = finishCandle(rows, 1, 0, 300, 'full', { mode: 'diagonal', minShare: 10 });
    expect(strict.rows.find(r => r.row === 11)?.askImb).toBe(false);
    expect(strict.rows.find(r => r.row === 12)?.askImb).toBe(true); // 30 against 5
  });
  it('keeps a stacked zone and an untouched POC only until price comes back', () => {
    const fp = finishCandle(cells([[10, 1, 1], [11, 1, 20], [12, 1, 30], [13, 1, 40]]), 1, 0, 300, 'full', { mode: 'diagonal', minShare: 10 });
    const bar = (time: number, low: number, high: number) => ({ time, low, high, fp: time === 0 ? fp : finishCandle(new Map(), 1, time, 300, 'full') });
    const away = [bar(0, 10, 14), bar(1, 15, 18), bar(2, 16, 19)], back = [bar(0, 10, 14), bar(1, 12, 18), bar(2, 16, 19)];
    expect(openZones(away)).toMatchObject([{ side: 'ask', low: 11, high: 14, count: 3, time: 0 }]);
    expect(openZones(back)).toEqual([]);
    expect(openPocs(away)).toEqual([{ time: 0, price: 13.5 }]);
    expect(openPocs([bar(0, 10, 14), bar(1, 13, 18), bar(2, 16, 19)])).toEqual([]);
  });
  it('knows the highest and lowest running delta of a candle', () => {
    const s = createStore(1);
    addTrade(s, 1000, 100, 5, false); addTrade(s, 2000, 100, 9, true); addTrade(s, 3000, 100, 1, false);
    const stats = candleStats(s, 0, 1)!;
    expect(stats).toEqual({ trades: 3, maxDelta: 5, minDelta: -4 });
    // A gap filled later (its own run) is put in front of the live trades: 7 sells first, then the path above.
    addTrade(s, 500, 100, 7, true, 2, 1);
    expect(candleStats(s, 0, 1)).toEqual({ trades: 5, maxDelta: 0, minDelta: -11 });
    addTrade(s, 1500, 100, 1, false, 1, 2);
    expect(candleStats(s, 0, 1)).toBeNull(); // runs that overlap in time have no single path
    const fp = { ...finishCandle(cells([[100, 9, 6]]), 1, 0, 300, 'full'), stats };
    expect(statText(fp, 'delta')).toContain('3'); expect(statText(fp, 'deltaPct')).toBe('-20%'); expect(statText(fp, 'trades')).toBe('3');
  });
});

describe('CVD pane times', () => {
  it('never adds bars in front of the first candle', () => {
    expect(paneTimes([300, 360, 420], [60, 300, 390, 480])).toEqual([300, 360, 390, 420, 480]);
  });
});

describe('fills of one order', () => {
  const fill = (time: number, price: number, size: number, side: Fill['side'] = 'Buy'): Fill => ({ time, price, size, side });
  it('puts a split order into the size class of the whole order', () => {
    const s = createFlowStore();
    for (let i = 0; i < 10; i++) addFill(s, fill(5000, 100 + i, 200)); // ten fills of about 20K are one order of 209K
    addFill(s, fill(5001, 100, 5, 'Sell'));
    const [d] = sizeDeltas(s, 1, 10000, 100000);
    expect(d?.large).toBeCloseTo(209000); expect(d?.mid).toBeCloseTo(0); expect(d?.small).toBeCloseTo(-500);
  });
  it('joins the tape rows the same way', () => {
    const t = (time: number, price: number, side: 'Buy' | 'Sell') => ({ t: time, price, coin: 1, notional: price, side });
    const out = joinOrders([t(1, 100, 'Buy'), t(1, 101, 'Buy'), t(1, 102, 'Sell'), t(2, 103, 'Buy')], 10);
    expect(out.map(o => [o.first, o.last, o.levels])).toEqual([[103, 103, 1], [102, 102, 1], [100, 101, 2]]);
  });
  it('counts orders and marks a sweep on a whale', () => {
    const at = (time: number, price: number, id: string) => ({ id, time, price, quantity: 1, side: 'Buy' as const });
    const e = newWhale(at(1, 100, 'a'));
    for (let i = 1; i < 12; i++) appendWhale(e, at(1, 100 + i, `b${i}`));
    appendWhale(e, at(50, 111, 'c'));
    expect(whaleDetail(e)).toBe('2 orders · 13 fills · » 12 levels');
    expect(e.firstPrice).toBe(100);
  });
  it('does not read time away from the pair as a quiet market', () => {
    const s = createFlowStore();
    for (let t = 0; t < 1_200_000; t += 1000) addFill(s, fill(t, 100, 1));
    expect(flowSpeed(s, 1_200_000).ready).toBe(true);
    breakRun(s); addFill(s, fill(1_260_000, 100, 1));
    expect(flowSpeed(s, 1_260_000).ready).toBe(false); expect([s.since, s.runStart, s.broken]).toEqual([0, 1_260_000, true]);
    const trade = (exchange: 'binance' | 'bybit', time: number) => ({ source: 'trade', exchange, side: 'Buy', size: 1, price: 100, time, direction: 0 }) as unknown as Parameters<typeof addFlowTrade>[1];
    addFlowTrade('TESTUSDT', trade('binance', 1000)); addFlowTrade('TESTUSDT', trade('bybit', 2000)); addFlowTrade('TESTUSDT', trade('binance', 9000));
    expect(flowStore('binance', 'TESTUSDT').runStart).toBe(9000); expect(flowStore('bybit', 'TESTUSDT').broken).toBe(true);
  });
  it('measures speed against this coin and names buying that does not lift price', () => {
    const s = createFlowStore(), now = 3_000_000;
    for (let t = 0; t < now - 30000; t += 1000) addFill(s, fill(t, 100, 1, t % 2000 ? 'Buy' : 'Sell'));
    expect(flowSpeed(s, 300_000).ready).toBe(false);
    for (let t = now - 29000; t <= now; t += 1000) addFill(s, fill(t, 100, 20));
    const f = flowSpeed(s, now);
    expect(f.ready).toBe(true); expect(f.pace).toBeCloseTo(20); expect(f.rank).toBeGreaterThan(.95); expect(f.buyShare).toBe(1);
    expect(absorbed(s, now)).toBe('Buy');
    addFill(s, fill(now + 1, 101, 1)); expect(absorbed(s, now + 1)).toBeNull();
  });
});

describe('CVD', () => {
  const bar = (i: number, close: number, reset = false): CvdBar => ({ time: i, open: close, high: close, low: close, close, delta: 1, reset, path: false, share: null });
  it('ranks a candle only with enough history', () => {
    const list = Array.from({ length: 30 }, (_, i) => ({ delta: i }));
    expect(deltaRank(list, 10)).toBeNull(); expect(deltaRank(list, 29)).toBe(1);
  });
  it('finds a higher high with a lower CVD, but never across a reset', () => {
    const highs = Array.from({ length: 40 }, (_, i) => i === 10 ? 20 : i === 25 ? 25 : 10);
    const price = highs.map((h, i) => ({ time: i, high: h, low: h - 1 })), cvd = highs.map((_, i) => bar(i, i === 10 ? 100 : i === 25 ? 50 : 0));
    expect(findDivergences(price, cvd).filter(d => d.kind === 'high')).toMatchObject([{ from: 10, to: 25, a: 100, b: 50 }]);
    cvd[18] = bar(18, 0, true);
    expect(findDivergences(price, cvd).filter(d => d.kind === 'high')).toEqual([]);
  });
});

describe('heatmap', () => {
  const col = (time: number, data: number[], price = 4.5, trades: Column['trades'] = new Map()): Column => ({ time: time * 1000, origin: 0, data: Float32Array.from(data), trades, price, gap: false });
  it('keeps only the size that rested long enough', () => {
    const sizes = [5, 5, 9, 5, 5, 5, 0, 7, 0, 0];
    const out = new RestFilter().apply(sizes.map((v, i) => col(i, [v])), 3000, 1000);
    expect(out.map(c => c.data[0])).toEqual([5, 5, 5, 5, 5, 5, 0, 0, 0, 0]);
  });
  it('gives the same picture column by column as in one go', () => {
    const cols = Array.from({ length: 60 }, (_, i) => col(i, [((i * 7) % 11), i % 5 ? 4 : 0, 3 + (i % 3)]));
    const f = new RestFilter(); let step: readonly Column[] = [];
    for (let n = 1; n <= cols.length; n++) step = f.apply(cols.slice(0, n), 5000, 1000);
    const once = new RestFilter().apply(cols, 5000, 1000);
    expect(step.map(c => [...c.data])).toEqual(once.map(c => [...c.data]));
  });
  it('keeps settled columns when the window slides', () => {
    const cols = Array.from({ length: 80 }, (_, i) => col(i, [((i * 7) % 11), i % 5 ? 4 : 0])), f = new RestFilter();
    const before = f.apply(cols.slice(0, 60), 5000, 1000), after = f.apply(cols.slice(1, 61), 5000, 1000);
    expect(after.slice(0, 50).every((c, i) => c === before[i + 1])).toBe(true);
    expect(after.slice(6).map(c => [...c.data])).toEqual(new RestFilter().apply(cols.slice(0, 61), 5000, 1000).slice(7).map(c => [...c.data]));
  });
  it('leaves rows under the chosen size empty', () => {
    const px = new Uint8ClampedArray(3 * 4);
    fillColumn(px, 1, 0, col(0, [100, 500, 900]), 3, 2, 1, 0, 1000, 1, 'classic', 400);
    expect([px[3], px[7], px[11]]).toEqual([255, 255, 0]);
  });
  it('tells traded size from cancelled size', () => {
    const s = { ...DEFAULT_WALLS, minMs: 5000, percentile: 1 as const }, cols: Column[] = [];
    const book = (v: number) => [1, v, 1, 1, 1, 1, 1, 1, 1];
    for (let i = 0; i < 10; i++) cols.push(col(i, book(1000)));
    cols.push(col(10, book(700), 2.5, new Map([[1, { buy: 0, sell: 200 } as never]])));
    const w = detectWalls(cols, 1, 0, 8, s, 10000).walls.find(x => x.index === 1)!;
    expect([w.eaten, w.removed]).toEqual([200, 100]); expect(wallEaten(w)).toBeCloseTo(2 / 3);
    expect(wallEaten({ eaten: 10, removed: 10, peak: 1000 })).toBeNull();
  });
  it('does not call a flickering wall pulled when it was traded away', () => {
    const s = { ...DEFAULT_WALLS, minMs: 5000, percentile: 1 as const }, cols: Column[] = [];
    const book = (v: number) => [1, v, 1, 1, 1, 1, 1, 1, 1];
    for (let i = 0; i < 100; i++) cols.push(col(i, book(i % 2 ? 950 : 1000)));
    cols.push(col(100, book(600), 2.5, new Map([[1, { buy: 0, sell: 400 } as never]])));
    const w = detectWalls(cols, 1, 0, 8, s, 100000).walls.find(x => x.index === 1)!;
    expect(wallEaten(w)).toBeGreaterThan(.8);
  });
});

describe('DOM', () => {
  it('puts buys on the ask row, sells on the bid row, and separates pulled from traded', () => {
    const out = tradedRows([{ time: 1, price: 100.4, size: 9, side: 'Buy' }, { time: 10, price: 100.4, size: 2, side: 'Buy' }, { time: 11, price: 100.4, size: 3, side: 'Sell' }], 1, 5);
    expect(out.get(rowKey(false, 101))).toBe(2); expect(out.get(rowKey(true, 100))).toBe(3);
    expect(orderChange(10, 4, 5)).toBe(-1); expect(orderChange(undefined, 4, 0)).toBeNull();
  });
});

describe('volume profile days', () => {
  const now = DAY * 100 + 3600000, candle = (time: number, low: number, high: number, volume = 10): VolumeCandle => ({ time, low, high, volume, buy: volume / 2 });
  const candles = [candle(DAY * 97 + 5 * 300000, 1, 2), candle(DAY * 98, 100, 110, 10), candle(DAY * 98 + 300000, 104, 105, 500), candle(DAY * 99, 120, 130, 10), candle(DAY * 99 + 300000, 124, 125, 500), candle(DAY * 100, 122, 128)];
  it('uses only complete days', () => { expect(finishedDays(candles, now, 300000)).toEqual([DAY * 98, DAY * 99]); });
  it('finds the POC inside the value area and drops touched ones', () => {
    const days = [98, 99].map(d => dayLevels(candles, DAY * d, .1)!);
    expect(days[0]!.poc).toBeGreaterThan(104); expect(days[0]!.poc).toBeLessThan(105.2); expect(days[0]!.val).toBeLessThan(days[0]!.poc); expect(days[0]!.vah).toBeGreaterThan(days[0]!.poc);
    expect(untouchedPocs(days, candles).map(d => d.day)).toEqual([DAY * 98]);
    expect(dayLevels(candles, DAY * 50, .1)).toBeNull();
  });
  it('marks clear peaks and the gap between them, and nothing on a flat profile', () => {
    const rows = (v: number[]): ProfileRow[] => v.map((volume, i) => ({ low: i, high: i + 1, volume, buy: 0, sell: 0, inArea: false }));
    const two = [1, 4, 9, 12, 9, 4, 1, 1, 1, 4, 8, 10, 8, 4, 1];
    expect(profileNodes(rows(two)).map(n => [n.kind, Math.floor(n.price)])).toEqual([['high', 3], ['high', 11], ['low', 7]]);
    expect(profileNodes(rows(Array(20).fill(5))).filter(n => n.kind === 'low')).toEqual([]);
  });
  it('turns previous-day levels on for old saved settings', () => { const s = restoreProfile('{"range":"Today"}'); expect([s.prevDay, s.nodes]).toEqual([true, false]); });
});

describe('funding and open interest', () => {
  const H = 3600000;
  it('reads the payment interval from the last and the next payment', () => {
    const hist = [{ time: 8 * H + 5, rate: .0001 }, { time: 0, rate: .0001 }];
    expect(fundingInterval(12 * H, hist)).toBe(4); expect(fundingInterval(12 * H, [])).toBeNull(); expect(fundingInterval(80 * H, hist)).toBeNull();
    expect(rate8h(.0005, 4)).toBeCloseTo(.001); expect(rateYear(.0001, 8)).toBeCloseTo(.1095); expect(rateYear(.0001, 1)).toBeCloseTo(.876);
  });
  it('does not double the interval just after a payment', () => {
    const hist = [{ time: 8 * H, rate: .0001 }, { time: 0, rate: .0001 }];
    expect(fundingInterval(24 * H, hist, 16 * H + 5000)).toBe(8); expect(fundingInterval(24 * H, hist, 20 * H)).toBe(16);
  });
  it('reads the last hour only from periods that are fine enough', () => {
    const h = Array.from({ length: 13 }, (_, i) => ({ time: i * H / 12, contracts: 100 + i, usd: (100 + i) * (10 + i) }));
    expect(hourReading(h, '5m')).toBe('Likely new longs'); expect(hourReading(h, '1h')).toBeNull();
  });
  it('ranks the rate against the month', () => {
    const hist = Array.from({ length: 90 }, (_, i) => ({ time: (90 - i) * 8 * H, rate: i / 1e5 }));
    expect(fundingRank(1, hist)).toBe(1); expect(rankText(1, hist)).toBe('higher than 100% of 30d'); expect(rankText(.1, hist)).toBe('lower than 90% of 30d'); expect(fundingRank(1, hist.slice(0, 5))).toBeNull();
  });
  it('takes the single-counted Bybit open interest', () => {
    const t = (x: object) => parseBybitTicker({ result: { list: [{ fundingRate: '0.0001', fundingIntervalHour: '4', openInterest: '200', ...x }] } });
    expect(t({ singleOpenInterest: '100' })).toEqual({ rate: .0001, hours: 4, contracts: 100 }); expect(t({})?.contracts).toBe(100); expect(parseBybitTicker({ result: { list: [] } })).toBeNull();
  });
  it('reads open interest together with price', () => {
    const h = [{ time: 0, contracts: 100, usd: 1000 }, { time: H, contracts: 110, usd: 1210 }];
    expect(oiMoves(h)[0]!.oiPct).toBeCloseTo(10); expect(oiMoves(h)[0]!.pricePct).toBeCloseTo(10); expect(priceChange(h, H)).toBeCloseTo(10);
    expect(oiReading(1, 1)).toBe('Likely new longs'); expect(oiReading(1, -1)).toBe('Likely new shorts'); expect(oiReading(-1, 1)).toBe('Likely shorts closing'); expect(oiReading(-1, -1)).toBe('Likely longs closing'); expect(oiReading(0, 5)).toBe('No clear change');
    expect(moveRank(oiMoves(h))).toBeNull();
  });
});

describe('labels and fit', () => {
  it('says how a wall ended without empty words', () => {
    expect(eatenText(null, 'active')).toBe(''); expect(eatenText(.01, 'pulled')).toBe(''); expect(eatenText(.8, 'broken')).toBe(' · 80% traded'); expect(eatenText(.1, 'broken')).toBe(' · 90% pulled');
  });
  it('leaves no empty space on a phone', () => { expect(footprintFit(true).rightOffset).toBeLessThan(1); expect(footprintFit(false).barSpacing).toBe(110); });
});
