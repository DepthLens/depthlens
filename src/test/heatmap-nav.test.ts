import { describe, it, expect, vi, beforeEach } from 'vitest';
import { buildNavColumns, clearRecordedPages, loadRecordedPage, pageEvery, pageSpanMs, peekRecordedPage, RECORDED_RETENTION_MS } from '@/lib/heatmap-recorded';
import type { Column } from '@/lib/heatmap-data';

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

const col = (time: number, extra: Partial<Column> = {}): Column => ({ time, origin: 0, data: new Float32Array([5]), trades: new Map(), price: 100, gap: false, ...extra });

describe('heatmap time navigation grid', () => {
  it('keeps one slot per second and leaves unrecorded time empty instead of inventing data', () => {
    const live = [col(10000), col(11000)];
    const out = buildNavColumns(live, [], 0, 20000, 1);
    expect(out).toHaveLength(20);
    expect(out[10]?.empty).toBeUndefined();
    expect(out[0]?.empty).toBe(true);
    expect(out[0]?.data.length).toBe(0);
    expect(Number.isNaN(out[0]?.price)).toBe(true);
    expect(out[19]?.empty).toBe(true);
  });
  it('fills seconds from recorded 5s snapshots and prefers live book columns', () => {
    const rec = [col(0, { price: 90 })];
    const live = [col(3000, { price: 101 })];
    const out = buildNavColumns(live, rec, 0, 15000, 1);
    expect(out[3]?.price).toBe(101);
    expect(out[0]?.price).toBe(90);
    expect(out[14]?.empty).toBe(true); // more than 10s after the last snapshot
  });
  it('uses spaced slots for long windows and stays within the drawing limit', () => {
    const out = buildNavColumns([], [col(210000, { price: 7 })], 0, 7 * 86400000, 210);
    expect(out.length).toBe(2880);
    expect(out[1]?.price).toBe(7);
  });
  it('reads history in small pages, so a slow recorder answers each one, and keeps 7 days', () => {
    expect(pageEvery(15)).toBe(5);
    expect(pageEvery(10080)).toBe(600);
    expect(pageSpanMs(5)).toBe(1800000);
    expect([60, 600].map(pageSpanMs)).toEqual([240 * 60000, 120 * 600000]);
    expect(RECORDED_RETENTION_MS).toBe(7 * 86400000);
  });
});

describe('paged history cache', () => {
  beforeEach(() => {
    vi.clearAllMocks(); clearRecordedPages();
    mocks.session.mockResolvedValue({ data: { session: { user: { id: 'reader' } } }, error: null });
    mocks.rpc.mockImplementation(() => ({ range: mocks.page }));
  });
  it('caches closed pages so going back and forth does not refetch', async () => {
    mocks.page.mockResolvedValue({ data: [{ ts: '2026-11-20T00:00:00Z' }], error: null });
    await loadRecordedPage(5, 100, 'BTCUSDT');
    expect(peekRecordedPage(5, 100, Date.now(), 'BTCUSDT')).toHaveLength(1);
    await Promise.all([loadRecordedPage(5, 101, 'BTCUSDT'), loadRecordedPage(5, 101, 'BTCUSDT')]);
    expect(mocks.page).toHaveBeenCalledTimes(2);
  });
  it('refreshes the open page with its newest rows only', async () => {
    const page = Math.floor(Date.now() / 1800000), start = page * 1800000;
    const row = (time: number, mid: number) => ({ ts: new Date(time).toISOString(), mid });
    mocks.page.mockResolvedValueOnce({ data: [row(start, 1), row(start + 5000, 1), row(start + 400000, 1)], error: null });
    await loadRecordedPage(5, page, 'XAUUSDT');
    mocks.page.mockResolvedValueOnce({ data: [row(start + 400000, 2), row(start + 405000, 2)], error: null });
    const rows = await loadRecordedPage(5, page, 'XAUUSDT');
    expect(mocks.rpc.mock.calls[1]?.[1]?.from).toBe(start + 220000);
    expect(rows.map(r => r.mid)).toEqual([1, 1, 2, 2]);
  });
  it('never caches a failed page', async () => {
    mocks.page.mockResolvedValueOnce({ data: null, error: { message: 'denied' } });
    await expect(loadRecordedPage(5, 200, 'BTCUSDT')).rejects.toThrow('denied');
    expect(peekRecordedPage(5, 200, Date.now(), 'BTCUSDT')).toBeNull();
  });
});
