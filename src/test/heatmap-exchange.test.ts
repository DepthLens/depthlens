import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bookEdges, exchangeNote, exchangesOf, hasExchangeChoice, joinBars, joinRecorded, joinSnapshot, priceExchange, recordedFor, restoreHeatExchange } from '@/lib/heatmap-exchange';
import { HeatmapBuffer } from '@/lib/heatmap-data';
import { heatCandles } from '@/lib/heatmap-candles';
import { joinColumns } from '@/lib/heatmap-grid';
import { snapshotToColumn, type RecordedSnapshot } from '@/lib/heatmap-recorded';
import { holdTradeSources, livePriceStream, resetStats } from '@/lib/live-price';

const streams = vi.hoisted(() => ({ entries: [] as { receive: (d: unknown) => void; options: { exchange: string }; stop: ReturnType<typeof vi.fn> }[] }));
vi.mock('@/lib/market-stream', () => ({ marketStream: vi.fn((_url, receive, _status, options) => { const e = { receive, options, stop: vi.fn() }; streams.entries.push(e); return e.stop; }), connectionManager: { snapshot: () => [] } }));

const T = Date.UTC(2026, 11, 29, 9), ts = new Date(T).toISOString();
const snap = (source: string, base: number, bids: number[], asks: number[], more: Partial<RecordedSnapshot> = {}): RecordedSnapshot => ({ ts, source, mid: 3600, step: .5, base, bids, asks, ...more }) as RecordedSnapshot;

describe('the choice', () => {
  it('exists for gold only, starts on Binance and ignores unknown stored values', () => {
    expect(hasExchangeChoice('XAUUSDT')).toBe(true); expect(hasExchangeChoice('BTCUSDT')).toBe(false);
    expect([null, 'okx', 'bybit', 'both'].map(restoreHeatExchange)).toEqual(['binance', 'binance', 'bybit', 'both']);
    expect(exchangesOf('both')).toEqual(['binance', 'bybit']); expect(['binance', 'bybit', 'both'].map(x => priceExchange(x as 'both'))).toEqual(['binance', 'bybit', 'binance']);
  });
  it('says what is on screen: price difference, a missing book, or still connecting', () => {
    expect(exchangeNote('both', ['binance', 'bybit'], false, .35)).toBe('Bybit 0.35 higher'); expect(exchangeNote('both', ['binance', 'bybit'], false, -1.2)).toBe('Bybit 1.20 lower');
    expect(exchangeNote('both', ['binance'], false, null)).toBe('Connecting to Bybit…'); expect(exchangeNote('both', ['binance'], true, null)).toBe('Bybit not connected, only Binance shown');
    expect(exchangeNote('bybit', ['bybit'], false, null)).toBe(''); expect(exchangeNote('both', [], false, null)).toBe('Connecting to Binance and Bybit…');
  });
  it('uses only recordings that exist', () => {
    expect(recordedFor('both', ['binance'])).toEqual(['binance']); expect(recordedFor('bybit', ['binance'])).toEqual([]); expect(recordedFor('both', ['binance', 'bybit'])).toEqual(['binance', 'bybit']);
  });
  it('finds where the nearest orders of a book end', () => {
    expect(bookEdges([99, 97, 98, 50], [101, 103, 102, 150], 3)).toEqual({ lo: 97, hi: 103 }); expect(bookEdges([], [1])).toBeNull();
  });
});

describe('two books in one picture', () => {
  it('adds orders only where the real price is the same, never shifts them', () => {
    const b = new HeatmapBuffer(3600, .5); b.mixed = true;
    b.sample(T, new Map([[3600, 1]]), new Map([[3601, 1]]), 3600.5, false, { bids: new Map([[3600, 2], [3590, 5]]), asks: new Map([[3601.5, 3]]) });
    const c = b.columns[0]!, at = (p: number) => b.cell(c, b.index(p));
    expect(at(3600)).toBeCloseTo(3 * 3600, 0); expect(at(3601)).toBeCloseTo(3601, 0); expect(at(3601.5)).toBeCloseTo(3 * 3601.5, 0); expect(at(3590)).toBeCloseTo(5 * 3590, 0);
  });
  it('a trade of the second exchange is drawn at its own price but moves neither price line nor candle', () => {
    const b = new HeatmapBuffer(3600, .5); b.mixed = true;
    b.trade(3600, 1, 'Buy'); b.trade(3601, 1, 'Buy'); b.trade(3600.5, 1, 'Sell'); b.trade(3650, 4, 'Buy', 1, false);
    b.sample(T, new Map(), new Map(), 3600.5);
    const c = b.columns[0]!; expect(c.price).toBe(3600.5); expect(c.mixed).toBe(true); expect(c.trades.get(b.index(3650))!.buy).toBe(4 * 3650);
    const candle = heatCandles([c], 0, 60)[0]!; expect([candle.open, candle.high, candle.low, candle.close]).toEqual([3600, 3601, 3600, 3600.5]);
    b.trade(3700, 1, 'Buy', 1, false); b.sample(T + 1000, new Map(), new Map(), 3600.6); expect(b.columns[1]!.price).toBe(3600.6);
    expect(joinColumns(b.columns, T, .5).mixed).toBe(true);
  });
  it('one exchange alone keeps its old columns and wicks', () => {
    const b = new HeatmapBuffer(3600, .5); b.trade(3600, 1, 'Buy'); b.trade(3604, 1, 'Buy'); b.trade(3601, 1, 'Buy'); b.sample(T, new Map(), new Map(), 3601);
    expect(b.columns[0]).not.toHaveProperty('mixed'); expect(b.columns[0]).not.toHaveProperty('pricePath'); expect(heatCandles(b.columns, 0, 60)[0]!.high).toBeCloseTo(3604, 0);
  });
  it('joins one-minute candles: price from the first exchange, volume from both', () => {
    const bar = { start: T, open: 1, high: 3, low: 1, close: 2, volume: 10, buy: 4 };
    expect(joinBars([bar], [{ start: T, open: 9, high: 9, low: 5, close: 5, volume: 6 }])).toEqual([{ ...bar, volume: 16, buy: 4 }]); expect(joinBars([bar], [])).toEqual([bar]);
  });
});

describe('two recordings in one picture', () => {
  const price = { trade_levels: [[3600, 1, 0, 0, 0]] as never, high: 3601, low: 3599, close: 3600.2, price_points: [[0, 3600], [4, 3600.2]] as never };
  it('lines rows up by price and keeps the first exchange for the price', () => {
    const r = joinSnapshot(snap('binance', 3599, [10, 20, 0], [0, 0, 30], price), snap('bybit', 3598, [1, 2, 3, 0, 0, 0], [0, 0, 0, 0, 4, 5], { trade_levels: [[3650, 9, 0, 0, 0]] as never, high: 3651, low: 3649, close: 3650 }));
    expect(r.base).toBe(3598); expect(r.bids).toEqual([1, 2, 13, 20, 0, 0]); expect(r.asks).toEqual([0, 0, 0, 0, 34, 5]);
    expect(r).toMatchObject({ source: 'both', high: 3601, low: 3599, close: 3600.2 }); expect(r.trade_levels).toHaveLength(2);
    const c = snapshotToColumn(r, .5); expect(c.mixed).toBe(true); expect(c.price).toBe(3600.2); expect(Math.max(...(c.pricePath ?? []))).toBe(3601);
  });
  it('shows no book for a moment that only one exchange recorded, but keeps the price', () => {
    const r = joinSnapshot(snap('binance', 3599, [10], [5], price), undefined); expect(r.bids).toEqual([]); expect(r.close).toBe(3600.2);
    expect(joinSnapshot(snap('binance', 3599, [10], [5], price), snap('bybit', 3599, [], [])).asks).toEqual([]);
  });
  it('matches by time and gives the same result object for the same two lists', () => {
    const a = [snap('binance', 3599, [10], [0], price)], b = [snap('bybit', 3599, [7], [0]), { ...snap('bybit', 3599, [9], [0]), ts: new Date(T + 5000).toISOString() }];
    const rows = joinRecorded(a, b); expect(rows).toHaveLength(1); expect(rows[0]!.bids).toEqual([17]); expect(joinRecorded(a, b)).toBe(rows); expect(joinRecorded(a, [])).not.toBe(rows);
  });
});

describe('trades of the chosen exchange', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(10_000); streams.entries = []; resetStats('binance'); resetStats('bybit'); vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {}))); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  const binance = (p: string) => ({ data: { e: 'aggTrade', s: 'XAUUSDT', p, q: '1', T: 1, E: 9_990 } }), bybit = (p: string) => ({ topic: 'publicTrade.XAUUSDT', ts: 9_900, data: [{ s: 'XAUUSDT', p, v: '1', S: 'Buy', T: 1 }] });
  it('keeps both connections after Auto picks one, without a new one, and leaves the live price alone', async () => {
    const price = vi.fn(), seen: string[] = [], stop = livePriceStream('XAUUSDT', price, vi.fn(), '1m', undefined, undefined, 'auto');
    const release = holdTradeSources('XAUUSDT', ['binance', 'bybit'], (x, t) => { seen.push(`${x} ${t.price}`); });
    expect(streams.entries).toHaveLength(2);
    streams.entries[0]!.receive(binance('3600')); streams.entries[1]!.receive(bybit('3600.4')); await vi.advanceTimersByTimeAsync(5000);
    expect(streams.entries.every(e => e.stop.mock.calls.length === 0)).toBe(true);
    price.mockClear(); streams.entries[1]!.receive(bybit('3601')); expect(price).not.toHaveBeenCalled(); streams.entries[0]!.receive(binance('3600.1')); expect(price).toHaveBeenCalledOnce();
    expect(seen).toEqual(['binance 3600', 'bybit 3600.4', 'bybit 3601', 'binance 3600.1']);
    release(); expect(streams.entries[1]!.stop).toHaveBeenCalledOnce(); expect(streams.entries[0]!.stop).not.toHaveBeenCalled(); expect(streams.entries).toHaveLength(2); stop();
  });
  it('opens the chosen exchange beside a fixed price source and closes it again; another pair is never touched', () => {
    const stop = livePriceStream('XAUUSDT', vi.fn(), vi.fn(), '1m', undefined, undefined, 'binance'); expect(streams.entries).toHaveLength(1);
    const other = holdTradeSources('BTCUSDT', ['bybit'], vi.fn()); expect(streams.entries).toHaveLength(1); other();
    streams.entries[0]!.receive(binance('3600'));
    const release = holdTradeSources('XAUUSDT', ['bybit'], vi.fn()); expect(streams.entries.map(e => e.options.exchange)).toEqual(['binance', 'bybit']);
    release(); expect(streams.entries[1]!.stop).toHaveBeenCalledOnce(); expect(streams.entries[0]!.stop).not.toHaveBeenCalled(); stop();
  });
});
