import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const auth = vi.hoisted(() => ({ getSession: vi.fn(), onAuthStateChange: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { auth } }));
const URL_BASE = 'https://recorder.test';
const recordedPairs = ['BTCUSDT', 'ETHUSDT', 'XAUUSDT', 'XAGUSDT'];
const H = 3600000, T = Math.floor((Date.now() - 86400000) / (6 * H)) * 6 * H;
let calls: { url: URL; init: RequestInit | undefined }[];
let token = 'test-access-token';
beforeEach(() => {
  vi.resetModules(); vi.clearAllMocks(); localStorage.clear(); token = 'test-access-token'; calls = [];
  vi.stubEnv('VITE_RECORDER_URL', URL_BASE);
  auth.getSession.mockImplementation(async () => ({ data: { session: { access_token: token, user: { id: 'reader' } } }, error: null }));
  auth.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input)); calls.push({ url, init });
    const symbol = url.searchParams.get('symbol') ?? '', value = recordedPairs.indexOf(symbol) + 1;
    const kind = url.pathname.split('/').at(-1);
    const snapshot = { ts: new Date(T).toISOString(), source: 'binance', mid: value * 100, step: 1, base: 90, bids: [100], asks: [200] };
    const body = kind === 'pairs' ? { pairs: recordedPairs } : kind === 'heatmap' ? [snapshot] : kind === 'status' ? { retention: { first: new Date(T).toISOString() } } : kind === 'profile' ? { first: new Date(T).toISOString(), cutoff: new Date(T + H).toISOString(), levels: [[value * 100, value, 1]] } : { first: new Date(T).toISOString(), cutoff: new Date(T + H).toISOString(), minutes: kind === 'cvd' ? [[T, value, 1, value * 100, 100]] : [[T, [[200, value, 1]]]] };
    return new Response(JSON.stringify(body), { status: 200 });
  }));
});
const after = async (ms: number, run: () => Promise<unknown>) => { const real = Date.now, at = real() + ms; Date.now = () => at; try { await run(); } finally { Date.now = real; } };
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
describe('recorder transport and pair discovery', () => {
  it('discovers pairs once and sends a fresh bearer token on every request', async () => {
    const api = await import('@/lib/recorder-api');
    await Promise.all([api.ensureRecordedPairs(), api.ensureRecordedPairs()]);
    expect(calls.filter(c => c.url.pathname.endsWith('/pairs'))).toHaveLength(1);
    expect(recordedPairs.every(api.isRecordedSymbol)).toBe(true);
    token = 'refreshed-test-token'; await api.recorderRead('cvd', 'ETHUSDT', { from: T, to: T + H });
    expect(calls.at(-1)?.init?.headers).toEqual({ Authorization: 'Bearer refreshed-test-token' });
  });
  it('unrecorded pairs never request history, even on repeated attempts', async () => {
    const api = await import('@/lib/recorder-api');
    for (let i = 0; i < 5; i++) await expect(api.recorderRead('heatmap', 'NOTSTOREDUSDT')).rejects.toThrow('unavailable');
    expect(calls).toHaveLength(1); expect(api.isRecordedSymbol('NOTSTOREDUSDT')).toBe(false);
  });
  it('a pair recorded for the heatmap only never switches the other tools to history', async () => {
    const fetcher = vi.fn(async (input: string | URL) => new Response(JSON.stringify(String(input).endsWith('/pairs') ? { pairs: [], heatmap: ['XAUUSDT'] } : [])));
    vi.stubGlobal('fetch', fetcher);
    const api = await import('@/lib/recorder-api'); await api.ensureRecordedPairs();
    expect(api.isRecordedHeatmap('XAUUSDT')).toBe(true); expect(api.isRecordedSymbol('XAUUSDT')).toBe(false); expect(api.isRecordedHeatmap('BTCUSDT')).toBe(false);
    for (const kind of ['footprint', 'cvd', 'profile'] as const) await expect(api.recorderRead(kind, 'XAUUSDT')).rejects.toThrow('unavailable');
    expect(fetcher).toHaveBeenCalledTimes(1);
    await api.recorderRead('heatmap', 'XAUUSDT'); await api.recorderRead('status', 'XAUUSDT');
    expect(fetcher).toHaveBeenCalledTimes(3);
  });
  it('a recorder that stops answering is left alone for a while, not dropped until a reload', async () => {
    const api = await import('@/lib/recorder-api');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ pairs: [], heatmap: ['XAUUSDT'] })))); await api.ensureRecordedPairs();
    const down = vi.fn().mockRejectedValue(new Error('offline')); vi.stubGlobal('fetch', down);
    for (let i = 0; i < 3; i++) await expect(api.recorderRead('heatmap', 'XAUUSDT')).rejects.toThrow('unavailable');
    expect(down).toHaveBeenCalledTimes(1);
    expect(api.isRecordedHeatmap('XAUUSDT')).toBe(true); expect(api.isBookPaused('XAUUSDT', 'binance')).toBe(true); expect(api.recorderState('XAUUSDT')).toBe('failing');
    const up = vi.fn(async () => new Response('[]')); vi.stubGlobal('fetch', up);
    await after(4000, async () => { await expect(api.recorderRead('heatmap', 'XAUUSDT')).rejects.toThrow('unavailable'); expect(up).not.toHaveBeenCalled(); });
    await after(6000, async () => expect(await api.recorderRead('heatmap', 'XAUUSDT')).toEqual([]));
    expect(api.recorderState('XAUUSDT')).toBe('ok'); expect(api.isBookPaused('XAUUSDT', 'binance')).toBe(false);
  });
  it('a failing pair list, state line or tool never takes the heatmap off, and the list is asked for again', async () => {
    let broken = ['pairs', 'status', 'cvd'];
    const asked: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => { const path = new URL(String(input)).pathname.split('/').at(-1)!; asked.push(path);
      if (broken.includes(path)) return new Response('{}', { status: 502 });
      return new Response(JSON.stringify(path === 'pairs' ? { pairs: [], tools: ['XAUUSDT'], heatmap: ['XAUUSDT'], exchanges: { XAUUSDT: ['binance', 'bybit'] } } : [])); }));
    const api = await import('@/lib/recorder-api');
    expect(api.recorderState('XAUUSDT')).toBe('waiting');
    await api.ensureRecordedPairs(); await api.ensureRecordedPairs();
    expect(asked).toEqual(['pairs']); expect(api.recorderState('XAUUSDT')).toBe('failing'); expect(api.recorderState('BTCUSDT')).toBe('none');
    broken = ['status', 'cvd'];
    await after(6000, () => api.ensureRecordedPairs());
    expect(api.recorderState('XAUUSDT')).toBe('ok');
    await expect(api.recorderRead('status', 'XAUUSDT')).rejects.toThrow('unavailable'); await expect(api.recorderRead('cvd', 'XAUUSDT')).rejects.toThrow('unavailable');
    expect(api.recorderState('XAUUSDT')).toBe('ok'); expect(api.isRecordedTool('XAUUSDT', 'footprint')).toBe(true); expect(api.isRecordedTool('XAUUSDT', 'cvd')).toBe(false);
    for (const exchange of ['binance', 'bybit']) expect(await api.recorderRead('heatmap', 'XAUUSDT', { exchange })).toEqual([]);
  });
  it('a refused login says sign in, and so does a visitor without one', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 401 })));
    const api = await import('@/lib/recorder-api'); await api.ensureRecordedPairs();
    expect(api.recorderState('XAUUSDT')).toBe('signin');
    vi.resetModules(); auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    const out = await import('@/lib/recorder-api'); await out.ensureRecordedPairs();
    expect(out.recorderState('XAUUSDT')).toBe('signin'); expect(out.recorderState('BTCUSDT')).toBe('none');
  });
  it('the next page load starts on the recording without waiting for the pair list', async () => {
    localStorage.setItem('depthlens:recorder-pairs:reader', JSON.stringify({ pairs: [], heatmap: ['XAUUSDT'] }));
    const asked: string[] = []; let list: (r: Response) => void = () => {};
    vi.stubGlobal('fetch', vi.fn((input: string | URL) => { const path = new URL(String(input)).pathname.split('/').at(-1)!; asked.push(path); return path === 'pairs' ? new Promise<Response>(r => { list = r; }) : Promise.resolve(new Response('[]')); }));
    const api = await import('@/lib/recorder-api');
    expect(await api.recorderRead('heatmap', 'XAUUSDT')).toEqual([]); expect(asked.sort()).toEqual(['heatmap', 'pairs']);
    const fresh = JSON.stringify({ pairs: [], heatmap: ['XAUUSDT', 'PAXGUSDT'] }); list(new Response(fresh));
    await vi.waitFor(() => expect(api.isRecordedHeatmap('PAXGUSDT')).toBe(true));
    expect(localStorage.getItem('depthlens:recorder-pairs:reader')).toBe(fresh);
  });
  it('gold footprint asks its own reading for the start, so a missing reader turns it live-only at once', async () => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => { const url = new URL(String(input));
      if (url.pathname.endsWith('/pairs')) return new Response(JSON.stringify({ pairs: [], tools: ['XAUUSDT'], heatmap: ['XAUUSDT'] }));
      asked.push(url.pathname.split('/').pop() + ':' + url.searchParams.get('bin')); return new Response('{}', { status: 502 }); }));
    const api = await import('@/lib/recorder-api'), fp = await import('@/lib/footprint-recorded'); await api.ensureRecordedPairs();
    expect(api.isRecordedTool('XAUUSDT', 'footprint')).toBe(true);
    expect(await fp.ensureRecordingStart('XAUUSDT', 'footprint')).toBeNull();
    expect(asked).toEqual(['footprint:0.1']);
    expect(api.isRecordedTool('XAUUSDT', 'footprint')).toBe(false);
    expect(api.isRecordedTool('XAUUSDT', 'cvd')).toBe(true); expect(api.isRecordedHeatmap('XAUUSDT')).toBe(true);
  });
  it('gold trade tools are recorded only when the service names them; one failing read leaves the others on', async () => {
    const fetcher = vi.fn(async (input: string | URL) => { const url = String(input);
      if (url.endsWith('/pairs')) return new Response(JSON.stringify({ pairs: [], tools: ['XAUUSDT'], heatmap: ['XAUUSDT'], exchanges: { XAUUSDT: ['binance', 'bybit'] } }));
      return url.includes('/profile') ? new Response('{}', { status: 500 }) : new Response(JSON.stringify({ first: null, cutoff: null, minutes: [] })); });
    vi.stubGlobal('fetch', fetcher);
    const api = await import('@/lib/recorder-api'); await api.ensureRecordedPairs();
    expect(api.isRecordedSymbol('XAUUSDT')).toBe(false);
    for (const kind of ['footprint', 'cvd', 'profile'] as const) { expect(api.isRecordedTool('XAUUSDT', kind)).toBe(true); expect(api.isRecordedTool('BTCUSDT', kind)).toBe(false); }
    await expect(api.recorderRead('profile', 'XAUUSDT')).rejects.toThrow('unavailable');
    expect(api.isRecordedTool('XAUUSDT', 'profile')).toBe(false); expect(api.isRecordedTool('XAUUSDT', 'cvd')).toBe(true); expect(api.isRecordedHeatmap('XAUUSDT')).toBe(true);
    await api.recorderRead('cvd', 'XAUUSDT'); await api.recorderRead('footprint', 'XAUUSDT');
  });
  it('gold keeps the live trades of both exchanges once each, in time order', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
      const url = String(input), t = Date.now();
      if (url.endsWith('/pairs')) return new Response(JSON.stringify({ pairs: [], tools: ['XAUUSDT'], heatmap: ['XAUUSDT'] }));
      if (url.includes('recent-trade')) return new Response(JSON.stringify({ result: { list: [{ execId: 'b1', time: String(t - 1000), price: '3601', size: '2', side: 'Sell' }, { execId: 'b0', time: String(t - 200000), price: '3601', size: '9', side: 'Sell' }] } }));
      return new Response(JSON.stringify(url.includes('fromId') ? [] : [{ a: 1, p: '3600', q: '1', T: t - 80000, m: false }, { a: 2, p: '3600', q: '4', T: t - 500, m: true }]));
    }));
    const api = await import('@/lib/recorder-api'); await api.ensureRecordedPairs();
    const store = await import('@/lib/footprint-store'), now = Date.now();
    const live = (exchange: 'binance' | 'bybit', tradeId: string, time: number, size: number) => store.addFootprintTrade('XAUUSDT', { price: 3600, time, size, side: 'Buy', exchange, tradeId, source: 'trade', direction: 0 }, .01);
    live('binance', '2', now - 500, 4); live('bybit', 'b1', now - 1000, 2); live('bybit', 'b2', now, 7);
    expect(store.recordedTail('bybit', 'XAUUSDT').trades.map(t => t.size)).toEqual([2, 4, 7]);
    const stop = store.fillRecordedTails('XAUUSDT'); for (let i = 0; i < 50; i++) await new Promise(r => setTimeout(r, 1));
    const tail = store.recordedTail('binance', 'XAUUSDT');
    expect(tail.trades.map(t => t.size)).toEqual([1, 2, 4, 7]); expect(tail.start).toBeLessThanOrEqual(now - 79000);
    live('binance', '3', now + 5, 3); expect(store.recordedTail('binance', 'XAUUSDT').trades.at(-1)!.size).toBe(3); stop();
  });
  it('Bybit history is offered only when the service names it, and its failure pauses only itself', async () => {
    const api = await import('@/lib/recorder-api');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ pairs: [], heatmap: ['XAUUSDT', 'PAXGUSDT'], exchanges: { XAUUSDT: ['binance', 'bybit'] } })))); await api.ensureRecordedPairs();
    expect(['XAUUSDT', 'PAXGUSDT', 'BTCUSDT'].map(api.recordedHeatmapExchanges)).toEqual(['binance,bybit', 'binance', '']);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline'))); await expect(api.recorderRead('heatmap', 'XAUUSDT', { exchange: 'bybit' })).rejects.toThrow('unavailable');
    expect(api.isBookPaused('XAUUSDT', 'bybit')).toBe(true); expect(api.isBookPaused('XAUUSDT', 'binance')).toBe(false); expect(api.recorderState('XAUUSDT')).toBe('ok');
    const up = vi.fn().mockResolvedValue(new Response('[]')); vi.stubGlobal('fetch', up);
    await expect(api.recorderRead('heatmap', 'XAUUSDT', { exchange: 'bybit' })).rejects.toThrow('unavailable'); expect(up).not.toHaveBeenCalled();
    expect(await api.recorderRead('heatmap', 'XAUUSDT')).toEqual([]);
  });
  it('Binance history failing leaves Bybit history on; with both failing the screen says so', async () => {
    const api = await import('@/lib/recorder-api');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ pairs: [], heatmap: ['XAUUSDT'], exchanges: { XAUUSDT: ['binance', 'bybit'] } })))); await api.ensureRecordedPairs();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    await expect(api.recorderRead('heatmap', 'XAUUSDT')).rejects.toThrow('unavailable'); expect(api.isBookPaused('XAUUSDT', 'binance')).toBe(true); expect(api.isBookPaused('XAUUSDT', 'bybit')).toBe(false); expect(api.recorderState('XAUUSDT')).toBe('ok');
    await expect(api.recorderRead('heatmap', 'XAUUSDT', { exchange: 'bybit' })).rejects.toThrow('unavailable'); expect(api.recorderState('XAUUSDT')).toBe('failing'); expect(api.recordedHeatmapExchanges('XAUUSDT')).toBe('binance,bybit');
  });
  it('signed-out visitors make no API requests', async () => {
    auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    const api = await import('@/lib/recorder-api');
    await api.ensureRecordedPairs(); await expect(api.recorderRead('cvd', 'BTCUSDT')).rejects.toThrow('unavailable');
    expect(calls).toHaveLength(0);
  });
  it('an unset service address makes no network requests', async () => {
    vi.stubEnv('VITE_RECORDER_URL', ''); const api = await import('@/lib/recorder-api');
    await api.ensureRecordedPairs(); await expect(api.recorderRead('profile', 'BTCUSDT')).rejects.toThrow('unavailable');
    expect(calls).toHaveLength(0);
  });
  it('an unreachable discovery endpoint is attempted once per pause, never in a retry loop', async () => {
    const fetcher = vi.fn().mockRejectedValue(new Error('offline')); vi.stubGlobal('fetch', fetcher);
    const api = await import('@/lib/recorder-api');
    for (let i = 0; i < 10; i++) await api.ensureRecordedPairs();
    expect(fetcher).toHaveBeenCalledTimes(1); expect(api.isRecordedSymbol('BTCUSDT')).toBe(false);
  });
  it('a history error pauses that pair without breaking other pairs or retrying at once', async () => {
    const api = await import('@/lib/recorder-api'); await api.ensureRecordedPairs();
    const fetcher = vi.fn().mockResolvedValue(new Response('{}', { status: 502 })); vi.stubGlobal('fetch', fetcher);
    for (let i = 0; i < 10; i++) await expect(api.recorderRead('cvd', 'BTCUSDT')).rejects.toThrow('unavailable');
    expect(fetcher).toHaveBeenCalledTimes(1); expect(api.isRecordedSymbol('ETHUSDT')).toBe(true);
  });
  it('requests abort when the final owner leaves a pair, but not while another tool owns it', async () => {
    const api = await import('@/lib/recorder-api'); await api.ensureRecordedPairs();
    let signal: AbortSignal | null = null;
    vi.stubGlobal('fetch', vi.fn((_input: unknown, init: RequestInit) => new Promise((_resolve, reject) => {
      signal = init.signal ?? null; signal?.addEventListener('abort', () => reject(new Error('aborted')));
    })));
    const off1 = api.retainRecordedSymbol('BTCUSDT'), off2 = api.retainRecordedSymbol('BTCUSDT');
    const job = api.recorderRead('cvd', 'BTCUSDT').catch(() => null);
    await vi.waitFor(() => expect(signal).not.toBeNull());
    off1(); expect((signal as AbortSignal | null)?.aborted).toBe(false);
    off2(); await job; expect((signal as AbortSignal | null)?.aborted).toBe(true);
    expect(api.isRecordedSymbol('BTCUSDT')).toBe(true);
  });
  it('leaving a pair while session hydration is pending prevents a late history request', async () => {
    const api = await import('@/lib/recorder-api'); await api.ensureRecordedPairs();
    const before = calls.length, release = api.retainRecordedSymbol('BTCUSDT');
    let resume: (() => void) | undefined;
    auth.getSession.mockImplementationOnce(() => new Promise(resolve => {
      resume = () => resolve({ data: { session: { access_token: token, user: { id: 'reader' } } }, error: null });
    }));
    const job = api.recorderRead('cvd', 'BTCUSDT').catch(() => null);
    await vi.waitFor(() => expect(resume).toBeDefined());
    release(); resume?.(); await job;
    expect(calls).toHaveLength(before);
  });
});
describe('four readers across multiple recorded pairs', () => {
  it.each(recordedPairs)('%s loads all tools with unchanged page/bin parameters', async symbol => {
    const heat = await import('@/lib/heatmap-recorded'), fp = await import('@/lib/footprint-recorded'), cvd = await import('@/lib/cvd-recorded'), vp = await import('@/lib/volume-profile-recorded');
    const value = recordedPairs.indexOf(symbol) + 1;
    await heat.loadRecordedPage(5, Math.floor(T / 1800000), symbol);
    expect(heat.peekRecordedPage(5, Math.floor(T / 1800000), Date.now(), symbol)?.[0]?.mid).toBe(value * 100);
    const footprint = await fp.loadPage(.1, 5, T / H, symbol);
    expect(footprint.minutes.get(T)?.[0]?.[1]).toBe(value);
    const delta = await cvd.loadCvdPage(T / (6 * H), symbol);
    expect(delta.minutes.get(T)?.[0]).toBe(value);
    const profile = await vp.loadTradeProfile(T, T + 3 * H, .1, symbol);
    expect(profile.levels[0]?.[1]).toBe(value);
    expect(calls.every(c => (c.init?.headers as Record<string, string>)['Authorization'] === 'Bearer test-access-token')).toBe(true);
    const f = calls.find(c => c.url.pathname.endsWith('/footprint'))?.url;
    expect(f?.searchParams.get('bin')).toBe('0.5'); expect(Number(f?.searchParams.get('to')) - Number(f?.searchParams.get('from'))).toBe(H);
    const c = calls.find(c => c.url.pathname.endsWith('/cvd'))?.url;
    expect(Number(c?.searchParams.get('to')) - Number(c?.searchParams.get('from'))).toBe(6 * H);
    const h = calls.find(c => c.url.pathname.endsWith('/heatmap'))?.url;
    expect(h?.searchParams.get('limit')).toBe('360'); expect(h?.searchParams.get('offset')).toBe('0');
  });
  it('all page caches and profile trade tails stay isolated across pair switches', async () => {
    const heat = await import('@/lib/heatmap-recorded'), fp = await import('@/lib/footprint-recorded'), cvd = await import('@/lib/cvd-recorded'), vp = await import('@/lib/volume-profile-recorded');
    const hi = Math.floor(T / 1800000);
    for (const symbol of recordedPairs) { await heat.loadRecordedPage(5, hi, symbol); await fp.loadPage(.1, 5, T / H, symbol); await cvd.loadCvdPage(T / (6 * H), symbol); }
    for (const [i, symbol] of recordedPairs.entries()) {
      expect(heat.peekRecordedPage(5, hi, Date.now(), symbol)?.[0]?.mid).toBe((i + 1) * 100);
      expect(fp.peekPage(5, T / H, symbol)?.minutes.get(T)?.[0]?.[1]).toBe(i + 1);
      expect(cvd.peekCvdPage(T / (6 * H), symbol)?.minutes.get(T)?.[0]).toBe(i + 1);
    }
    vp.addTailTrade({ time: Date.now(), price: 100, size: 2, buy: 2 }, 'BTCUSDT');
    expect(vp.tailAfter(0, Infinity, 'ETHUSDT')).toHaveLength(0);
    expect(vp.tailAfter(0, Infinity, 'BTCUSDT')).toHaveLength(1);
    const before = calls.length;
    await fp.ensurePages(.1, 5, [T / H], 'BTCUSDT'); await cvd.ensureCvdPages([T / (6 * H)], 'BTCUSDT');
    expect(calls).toHaveLength(before);
  });
});
