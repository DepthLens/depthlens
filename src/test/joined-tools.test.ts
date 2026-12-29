// Gold's trade tools read both exchanges as one: every trade once, live and recorded, and never a level that wasn't there.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { joinLevels, openPageMs, pickBooks, recordedLevelTicks } from '@/lib/heatmap-exchange';
import { baseTicks, clearFootprintPages, pageSpan, parsePage, putPage, recordedBin, recordedCandle } from '@/lib/footprint-recorded';
import { mergeRecordedCvd, parseCvdPage, CVD_PAGE_MS } from '@/lib/cvd-recorded';
import { joinedProfilePages, joinedProfileStart, profileTick } from '@/lib/volume-profile-recorded';
import { addFill, createFlowStore, flowSpeed, joinFlows, sizeDeltas } from '@/lib/taker-orders';
import { SharedOrderBook } from '@/lib/order-book';
import { whaleStore, whaleView, ingestWhale } from '@/lib/whale-store';
import { holdTradeSources, livePriceStream, resetStats, type HeldTrade } from '@/lib/live-price';

const auth = vi.hoisted(() => ({ getSession: vi.fn(), onAuthStateChange: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { auth } }));
const streams = vi.hoisted(() => ({ entries: [] as { receive: (d: unknown) => void; options: { exchange: string }; stop: ReturnType<typeof vi.fn> }[] }));
vi.mock('@/lib/market-stream', () => ({ marketStream: vi.fn((_url, receive, _status, options) => { const e = { receive, options, stop: vi.fn() }; streams.entries.push(e); return e.stop; }), connectionManager: { snapshot: () => [], subscribe: () => () => {} } }));

const M = 60000, H = 60 * M, GOLD = 'XAUUSDT';

describe('trades handed to several tools', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(10_000); streams.entries = []; resetStats('binance'); resetStats('bybit'); vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {}))); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  it('gives every holder each trade once, and closes the second exchange only when the last holder has gone', () => {
    const stop = livePriceStream(GOLD, vi.fn(), vi.fn(), '1m', undefined, undefined, 'binance');
    streams.entries[0]!.receive({ data: { e: 'aggTrade', s: GOLD, p: '3600', q: '1', T: 1, E: 9_990, a: 1 } });
    const a: HeldTrade[] = [], b: HeldTrade[] = [];
    const first = holdTradeSources(GOLD, ['binance', 'bybit'], (_x, t) => { a.push(t); }), second = holdTradeSources(GOLD, ['binance', 'bybit'], (_x, t) => { b.push(t); });
    expect(streams.entries.map(e => e.options.exchange)).toEqual(['binance', 'bybit']);
    streams.entries[1]!.receive({ topic: `publicTrade.${GOLD}`, ts: 9_900, data: [{ s: GOLD, p: '3601', v: '2', S: 'Sell', T: 5, i: 'x' }] });
    expect(a).toHaveLength(1); expect(b).toHaveLength(1); expect(b[0]).toMatchObject({ price: 3601, size: 2, side: 'Sell' });
    first(); expect(streams.entries[1]!.stop).not.toHaveBeenCalled();
    second(); expect(streams.entries[1]!.stop).toHaveBeenCalledOnce(); stop();
  });
});

describe('two order books as one ladder', () => {
  it('adds sizes at the same price and moves no order to another price', () => {
    expect([...joinLevels(new Map([[3600, 2], [3599.99, 1]]), new Map([[3600, 3], [3599.9, 4]]))]).toEqual([[3600, 5], [3599.99, 1], [3599.9, 4]]);
  });
  it('leaves a book out until it is in sync, and waits before Bybit leads alone', () => {
    expect(pickBooks(true, true, 0, 0)).toEqual({ lead: 'binance', shown: ['binance', 'bybit'], synced: true });
    expect(pickBooks(true, false, 0, 0).shown).toEqual(['binance']);
    expect(pickBooks(false, true, 0, 5000).synced).toBe(false);
    expect(pickBooks(false, true, 0, 13000)).toEqual({ lead: 'bybit', shown: ['bybit'], synced: true });
    expect(pickBooks(false, false, 0, 99999).synced).toBe(false);
  });
  it('keeps a book for the ladder while the heatmap opens and closes, then lets go', () => {
    const book = new SharedOrderBook(true), seen = () => { const d = book.debug(); return d.enabled ? `${d.source} ${d.symbol}` : 'off'; };
    const release = book.keep(GOLD, 'bybit'); expect(seen()).toBe('bybit XAUUSDT');
    book.configure(GOLD, 'bybit', true); book.configure('', null, false); expect(seen()).toBe('bybit XAUUSDT');
    const again = book.keep(GOLD, 'bybit'); release(); expect(seen()).toBe('bybit XAUUSDT');
    again(); again(); expect(seen()).toBe('off'); book.dispose();
  });
});

describe('gold rows', () => {
  it('are never finer than the 0.10 USD the recording keeps; other pairs are unchanged', () => {
    expect(recordedLevelTicks(GOLD, .01)).toBe(10); expect(recordedLevelTicks('BTCUSDT', .1)).toBe(1);
    expect(recordedBin(GOLD, 1, .01)).toBe(10); expect(recordedBin(GOLD, 30, .01)).toBe(30); expect(recordedBin('BTCUSDT', 1, .1)).toBe(baseTicks(1));
    expect(profileTick(GOLD, .01)).toBe(.1); expect(profileTick('BTCUSDT', .01)).toBe(.01);
  });
  it('reads the open part again rarely once live trades reach back to its end', () => {
    expect(openPageMs(GOLD, 900, { to: 5000, cutoff: 1000 }, 2000)).toBe(120000);
    expect(openPageMs(GOLD, 1100, { to: 5000, cutoff: 1000 }, 2000)).toBe(20000);
    expect(openPageMs(GOLD, 900, { to: 1500, cutoff: 1000 }, 2000)).toBe(20000);
    expect(openPageMs('BTCUSDT', 900, { to: 5000, cutoff: 1000 }, 2000)).toBe(20000);
  });
});

describe('recorded part and live part', () => {
  const tick = .01, T = Math.ceil(Date.UTC(2026, 11, 29, 12) / pageSpan(10)) * pageSpan(10), span = pageSpan(10), i = T / span;
  const iso = (t: number) => new Date(t).toISOString();
  const build = (start: number, trades: { time: number; price: number; size: number; sell: boolean }[], now: number) => {
    const r = recordedCandle({ symbol: GOLD, start, minutes: 1, tick, group: 10, ratio: 300, unit: 'coin', recStart: T - span, tail: { start: T - 10 * M, trades }, now });
    if (r.kind !== 'ok') throw new Error(r.kind); return r.candle;
  };
  beforeEach(() => clearFootprintPages());
  it('counts each trade once when two pages end at different moments', () => {
    // The finished page was read before its last ten seconds were saved; the next page is newer.
    const last = T - M;
    putPage(10, i - 1, parsePage({ first: null, cutoff: iso(T - 10000), minutes: [[last, [[36000, 5, 0]]]] }, T - span, T, T - 5000, 600000), GOLD);
    putPage(10, i, parsePage({ first: null, cutoff: iso(T + 20000), minutes: [[T, [[36000, 1, 0]]]] }, T, T + span, T + 25000, 600000), GOLD);
    const trades = [T - 15000, T - 8000, T + 5000, T + 21000].map(time => ({ time, price: 3600.05, size: 1, sell: false }));
    expect(build(last, trades, T + 26000).ask).toBeCloseTo(6);
    expect(build(T, trades, T + 26000).ask).toBeCloseTo(2);
    // Once the page is complete the same candle is built from it alone.
    putPage(10, i - 1, parsePage({ first: null, cutoff: iso(T), minutes: [[last, [[36000, 6, 0]]]] }, T - span, T, T + 30000, 600000), GOLD);
    expect(build(last, trades, T + 31000).ask).toBeCloseTo(6);
  });
  it('a page that one exchange has not finished stays open, for ten minutes at most', () => {
    const raw = (cutoff: number) => ({ first: null, cutoff: iso(cutoff), minutes: [] });
    expect(parsePage(raw(T - 5000), T - span, T, T + 2 * M, 600000).closed).toBe(false);
    expect(parsePage(raw(T - 5000), T - span, T, T + 11 * M, 600000).closed).toBe(true);
    expect(parsePage(raw(T), T - span, T, T + 2 * M, 600000).closed).toBe(true);
    expect(parseCvdPage(raw(CVD_PAGE_MS - 5000), 0, CVD_PAGE_MS, CVD_PAGE_MS + 2 * M, 600000).closed).toBe(false);
  });
  it('CVD continues at the cutoff with both exchanges and does not add what is recorded', () => {
    const from = Math.floor(T / CVD_PAGE_MS) * CVD_PAGE_MS, page = parseCvdPage({ first: null, cutoff: iso(from + 30000), minutes: [[from, 3, 1, 300, 100]] }, from, from + CVD_PAGE_MS, from + 40000);
    const bars = mergeRecordedCvd({ from, now: from + 50000, pages: [page], cutoff: from + 30000, trades: [{ time: from + 29999, price: 100, size: 9, sell: false }, { time: from + 30000, price: 100, size: 1, sell: false }, { time: from + 40000, price: 100, size: 2, sell: true }] });
    expect(bars).toHaveLength(1); expect(bars![0]!.coin).toBeCloseTo(1); expect(bars![0]!.volCoin).toBeCloseTo(7);
  });
  it('the profile is read in parts that touch, with the unsettled end in one part', () => {
    const now = T + 6 * H + 3 * M, parts = joinedProfilePages(now - 24 * H, now, now);
    expect(parts[0]!.from).toBe(now - 24 * H); expect(parts.at(-1)!.to).toBe(now);
    for (let k = 1; k < parts.length; k++) expect(parts[k]!.from).toBe(parts[k - 1]!.to);
    expect(parts.length).toBeLessThanOrEqual(6); expect(now - parts.at(-1)!.from).toBeGreaterThanOrEqual(10 * M);
    expect(joinedProfilePages(now, now, now)).toEqual([]);
    expect(joinedProfileStart(T + 61000, T + H)).toBe(T + M); expect(joinedProfileStart(T + 6 * M, T + 9 * H)).toBe(T + 5 * M);
  });
});

describe('live flow of both exchanges', () => {
  const T = 1_800_000_000_000;
  it('adds totals, puts orders together per exchange, and starts where both are there', () => {
    const a = createFlowStore(), b = createFlowStore();
    addFill(a, { time: T, price: 100, size: 1, side: 'Buy' }); addFill(b, { time: T + 60000, price: 101, size: 2, side: 'Buy' }); addFill(a, { time: T + 60000, price: 100, size: 3, side: 'Buy' });
    addFill(a, { time: T + 61000, price: 100, size: 1, side: 'Sell' }); addFill(b, { time: T + 61000, price: 101, size: 1, side: 'Sell' });
    const both = joinFlows(a, b, T + 61000);
    expect(both.since).toBe(T + 60000); expect(both.recent.map(f => f.time)).toEqual([T, T + 60000, T + 60000, T + 61000, T + 61000]);
    const s = flowSpeed(both, T + 61000, 10); expect(s.buy).toBeCloseTo((300 + 202) / 10); expect(s.sell).toBeCloseTo(201 / 10);
    const sum = (x: ReturnType<typeof sizeDeltas>) => x.reduce((v, r) => v + r.small + r.mid + r.large, 0);
    expect(sum(sizeDeltas(both, 1, 1000, 100000)) ).toBeCloseTo(sum(sizeDeltas(b, 1, 1000, 100000)) + sizeDeltas(a, 1, 1000, 100000).filter(r => r.time >= Math.floor((T + 60000) / 60000) * 60000).reduce((v, r) => v + r.small + r.mid + r.large, 0));
    expect(joinFlows(a, createFlowStore(), T)).toBe(a);
  });
  it('shows large orders of both, each at its own price, and only one exchange on other pairs', () => {
    const now = Date.now(), trade = (id: string, price: number) => ({ id, time: now, price, quantity: 100, side: 'Buy' as const });
    ingestWhale(whaleStore('binance', GOLD, .01), trade('1', 3600) as never); ingestWhale(whaleStore('bybit', GOLD, .01), trade('1', 3601) as never);
    const view = whaleView('binance', GOLD, .01); view.configure({ ...whaleStore('binance', GOLD, .01).settings, mode: 'USDT' as never, value: 1000 });
    const list = view.events(now); expect(list.map(e => e.price).sort()).toEqual([3600, 3601]); expect(new Set(list.map(e => e.id)).size).toBe(2);
    ingestWhale(whaleStore('binance', 'ETHUSDT', .01), trade('1', 3000) as never); ingestWhale(whaleStore('bybit', 'ETHUSDT', .01), trade('2', 3001) as never);
    const other = whaleView('binance', 'ETHUSDT', .01); other.configure({ ...whaleStore('binance', 'ETHUSDT', .01).settings, mode: 'USDT' as never, value: 1000 });
    expect(other.events(now).map(e => e.price)).toEqual([3000]);
  });
});
