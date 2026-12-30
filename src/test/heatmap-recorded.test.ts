import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fillGaps, historyRange, loadRecorded, loadRecordedOf, loadRecorderStatus, recordedEvery, snapshotToColumn, snapshotsToColumns, thinColumns } from '@/lib/heatmap-recorded';
import type { Column } from '@/lib/heatmap-data';
import { ROWS } from '@/lib/heatmap-data';

const mocks = vi.hoisted(() => ({ session: vi.fn(), rpc: vi.fn(), page: vi.fn() }));
vi.mock('@/lib/recorder-api', () => ({
  recorderSession: async () => { const { data } = await mocks.session(); if (!data.session) throw new Error('Sign in'); return data.session; },
  recorderRead: async (_kind: string, _symbol: string, params: Record<string, unknown>) => {
    mocks.rpc(_kind, params);
    const { data, error } = await mocks.page();
    if (error) throw new Error(error.message);
    return data;
  },
}));

describe('authenticated history reads', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.session.mockResolvedValue({ data: { session: { user: { id: 'reader' } } }, error: null });
    mocks.rpc.mockImplementation(() => ({ range: mocks.page }));
  });
  it('does not call history without a restored signed-in session', async () => {
    mocks.session.mockResolvedValue({ data: { session: null }, error: null });
    await expect(loadRecorded(15, 100000, 'BTCUSDT')).rejects.toThrow('Sign in');
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it('does not cache transport failures as empty history', async () => {
    mocks.page.mockResolvedValueOnce({ data: null, error: { message: 'permission denied' } }).mockResolvedValueOnce({ data: [{ ts: '2026-11-25T00:00:00Z' }], error: null });
    await expect(loadRecorded(60, 200000, 'BTCUSDT')).rejects.toThrow('permission denied');
    expect(await loadRecorded(60, 200000, 'BTCUSDT')).toHaveLength(1);
    expect(mocks.page).toHaveBeenCalledTimes(2);
  });
  it('does not reuse history for a different cutoff', async () => {
    mocks.page.mockResolvedValue({ data: [], error: null });
    await loadRecorded(240, 300000, 'BTCUSDT'); await loadRecorded(240, 900000, 'BTCUSDT');
    expect(mocks.page).toHaveBeenCalledTimes(2);
    expect(mocks.rpc.mock.calls[1]?.[1]?.to).toBe(new Date(900000).toISOString());
  });
  it('a later refresh asks only for the newest rows and keeps the older ones', async () => {
    const step = 5000, now = Math.floor(Date.now() / step) * step;
    const row = (time: number, mid: number) => ({ ts: new Date(time).toISOString(), mid });
    mocks.page.mockResolvedValueOnce({ data: Array.from({ length: 200 }, (_, i) => row(now - (200 - i) * step, 1)), error: null });
    const first = await loadRecorded(30, now, 'XAUUSDT');
    mocks.page.mockResolvedValueOnce({ data: Array.from({ length: 48 }, (_, i) => row(now - 36 * step + (i - 1) * step, 2)), error: null });
    const next = await loadRecorded(30, now + 60000, 'XAUUSDT');
    expect(Date.parse(String(mocks.rpc.mock.calls[1]?.[1]?.from))).toBe(now - step - 180000);
    expect(first).toHaveLength(200);
    const times = next.map(r => Date.parse(r.ts));
    expect(times.every((t, i) => i === 0 || t - (times[i - 1] ?? 0) === step)).toBe(true);
    expect(times[0]).toBe(now - 200 * step);
    expect(next.at(-1)?.mid).toBe(2);
  });
  it('an older cutoff never reuses rows from after it', async () => {
    const now = Date.now();
    mocks.page.mockResolvedValue({ data: [{ ts: new Date(now - 10000).toISOString() }], error: null });
    await loadRecorded(5, now, 'ETHUSDT'); await loadRecorded(5, now - 120000, 'ETHUSDT');
    expect(Date.parse(String(mocks.rpc.mock.calls[1]?.[1]?.from))).toBeLessThan(now - 299000);
  });
  it('surfaces status read failures', async () => {
    mocks.page.mockResolvedValue({ data: null, error: { message: 'status unavailable' } });
    await expect(loadRecorderStatus('BTCUSDT')).rejects.toThrow('status unavailable');
  });
  it('reports the real snapshot range and count', () => {
    const row = { source: 'binance', mid: 100, step: 1, base: 90, bids: [], asks: [] };
    expect(historyRange([{ ...row, ts: '2026-11-25T01:00:00Z' }, { ...row, ts: '2026-11-25T00:00:00Z' }])).toEqual({ from: Date.parse('2026-11-25T00:00:00Z'), to: Date.parse('2026-11-25T01:00:00Z'), count: 2 });
  });
});

describe('recorded heatmap history', () => {
  const trades = { ts: '2026-11-26T00:00:00Z', source: 'binance', mid: 100, step: 1, base: 90, bids: [100], asks: [200], close: 103, high: 103, low: 100, trade_levels: [[100, 2, 1, 3, 0], [103, 0, 4, 2, 2]] as [number, number, number, number, number][], price_points: [[0, 100], [1, 101], [2, 103]] as [number, number][] };
  it('restores exact buy/sell coin quantities, notional and trade count', () => {
    const col = snapshotToColumn(trades, 10);
    expect(col.trades.get(10)?.buy).toBe(200);
    expect(col.trades.get(10)?.sell).toBe(512);
    expect(col.trades.get(10)?.count).toBe(5);
    expect(col.trades.get(10)?.buyCoin).toBe(2);
    expect(col.trades.get(10)?.sellCoin).toBe(5);
    expect(col.price).toBe(103);
  });
  it('places recorded trades at their real exchange seconds without repeating bubbles', () => {
    const cols = snapshotsToColumns([trades], 1);
    expect(cols).toHaveLength(5);
    expect(cols.map(c => c.price)).toEqual([100, 101, 103, 103, 103]);
    expect(cols.map(c => c.trades.size)).toEqual([1, 0, 1, 0, 0]);
    const filled = fillGaps([], cols, Date.parse(trades.ts), Date.parse(trades.ts) + 9000).cols;
    expect(filled.reduce((sum, c) => sum + [...c.trades.values()].reduce((n, t) => n + t.buy + t.sell, 0), 0)).toBe(712);
  });
  it('keeps trade prices inside longer-window columns and never invents missing depth', () => {
    const cols = snapshotsToColumns([{ ...trades, bids: [], asks: [] }], 1, 30);
    expect(cols).toHaveLength(1);
    expect(cols[0]?.pricePath).toEqual([100, 101, 103]);
    expect(cols[0]?.priceOnly).toBe(true);
    expect(cols[0]?.data.every(value => value === 0)).toBe(true);
  });
  it('uses recorded trade prices instead of minute-close browser backfill', () => {
    const rec = snapshotsToColumns([trades], 1);
    const time = Date.parse(trades.ts);
    const own: Column = { time: time + 1000, origin: 0, data: new Float32Array(0), trades: new Map(), price: 999, priceOnly: true, gap: false };
    expect(fillGaps([own], rec, time, time + 4000).cols.find(c => c.time === time + 1000)?.price).toBe(101);
  });
  it('does not expand the 4h window past its bounded column count', () => {
    expect(snapshotsToColumns(Array(2880).fill(trades), 1, 5, false)).toHaveLength(2880);
  });
  it('uses 5s columns for 4h and thins longer windows to ≤2880 columns', () => {
    expect(recordedEvery(240)).toBe(5);
    expect(recordedEvery(1440)).toBe(60);
    expect(recordedEvery(10080)).toBe(600);
  });
  it('re-bins snapshot rows into the heatmap bucket grid as USDT notional', () => {
    const bids = Array(150).fill(0), asks = Array(150).fill(0);
    bids[74] = 1000; asks[76] = 500;
    const col = snapshotToColumn({ ts: '2026-01-01T00:00:00Z', source: 'binance', mid: 90000, step: 10, base: 89250, bids, asks }, 10);
    expect(col.data.length).toBe(ROWS);
    expect(col.data.reduce((a, b) => a + b, 0)).toBe(1500);
    expect(col.time).toBe(Date.parse('2026-01-01T00:00:00Z'));
  });
  it('spreads a wide recorded row over the finer heatmap rows without changing its total', () => {
    const col = snapshotToColumn({ ts: '2026-12-29T10:00:00Z', source: 'binance', mid: 3600, step: .5, base: 3599, bids: [100, 200, 0, 0], asks: [0, 0, 300, 400] }, .05);
    const at = (price: number) => col.data[Math.floor(price / .05 + 1e-6) - col.origin] ?? 0;
    expect(col.data.reduce((a, b) => a + b, 0)).toBeCloseTo(1000, 2);
    for (let i = 0; i < 10; i++) { expect(at(3599 + i * .05)).toBeCloseTo(10, 3); expect(at(3600.5 + i * .05)).toBeCloseTo(40, 3); }
    expect(at(3598.95)).toBe(0); expect(at(3601)).toBe(0);
  });
  it('keeps one column per slot', () => {
    const cols = [0, 1000, 5000, 6000, 10000].map(time => ({ time, origin: 0, data: new Float32Array(0), trades: new Map(), price: 1, gap: false }));
    expect(thinColumns(cols, 5).map(c => c.time)).toEqual([0, 5000, 10000]);
  });
});

describe('fillGaps', () => {
  const col = (time: number, extra: Partial<Column> = {}): Column => ({ time, origin: 0, data: new Float32Array(1), trades: new Map(), price: 100, gap: false, ...extra });
  it.each([15, 60])('fills a %im window before the first live book arrives', minutes => {
    const saved = Array.from({ length: minutes * 12 }, (_, i) => col(i * 5000));
    const result = fillGaps([], saved, 0, minutes * 60000 - 1000);
    expect(result.filled).toBe(minutes * 60);
    expect(result.cols.at(-1)?.time).toBe(minutes * 60000 - 1000);
  });
  it('keeps live book columns and fills only holes, gaps and price-only seconds', () => {
    const live = [col(0), col(1000), col(5000, { gap: true }), col(6000, { priceOnly: true, price: 101 }), col(20000)];
    const rec = [col(4000, { price: 99 })];
    const { cols, filled } = fillGaps(live, rec, 0, 20000);
    expect(cols.find(c => c.time === 0)).toBe(live[0]);
    expect(cols.find(c => c.time === 5000)?.gap).toBe(false);
    expect(cols.find(c => c.time === 6000)?.price).toBe(101);
    expect(cols.find(c => c.time === 6000)?.priceOnly).toBe(false);
    expect(cols.some(c => c.time === 15000)).toBe(false); // recorded snapshot older than 10 s is not stretched
    expect(filled).toBeGreaterThan(0);
  });
  it('does not insert recorded columns next to live book columns (1 s timer jitter)', () => {
    const at = [0, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000];
    const { cols, filled } = fillGaps(at.map(col), [col(0)], 0, 9000);
    expect(filled).toBe(0);
    expect(cols.map(c => c.time)).toEqual(at);
  });
});

describe('history of another exchange', () => {
  const at = Date.UTC(2026, 11, 29, 9), row = (source: string) => ({ ts: new Date(at).toISOString(), source, mid: 3600, step: .5, base: 3600, bids: [1], asks: [0] });
  beforeEach(() => { vi.clearAllMocks(); mocks.session.mockResolvedValue({ data: { session: { user: { id: 'other' } } }, error: null }); });
  it('asks by name, never mixes with the Binance cache, and refuses rows of the wrong exchange', async () => {
    mocks.page.mockResolvedValueOnce({ data: [row('binance')], error: null }); expect((await loadRecorded(15, at + 1000, 'XAUUSDT'))[0]!.source).toBe('binance'); expect(mocks.rpc.mock.calls[0]![1]).not.toHaveProperty('exchange');
    mocks.page.mockResolvedValueOnce({ data: [row('binance')], error: null }); await expect(loadRecorded(15, at + 1000, 'XAUUSDT', 'bybit')).rejects.toThrow();
    mocks.page.mockResolvedValueOnce({ data: [row('bybit')], error: null }); expect((await loadRecorded(15, at + 1000, 'XAUUSDT', 'bybit'))[0]!.source).toBe('bybit'); expect(mocks.rpc.mock.calls.at(-1)![1]).toMatchObject({ exchange: 'bybit' });
  });
  it('one exchange failing leaves the other one on screen; only both failing is an error', async () => {
    const t = at + 9_000_000;
    mocks.page.mockResolvedValueOnce({ data: null, error: { message: 'down' } }).mockResolvedValueOnce({ data: [row('bybit')], error: null });
    expect((await loadRecordedOf(['binance', 'bybit'], 15, t, 'XAUUSDT')).map(r => r.source)).toEqual(['bybit']);
    mocks.page.mockResolvedValue({ data: null, error: { message: 'down' } });
    await expect(loadRecordedOf(['binance', 'bybit'], 15, t + 9_000_000, 'XAUUSDT')).rejects.toThrow();
  });
});
