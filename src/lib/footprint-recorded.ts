// Recorded BTCUSDT footprint: per-minute buy/sell totals per price bin summed on the server from the recorded
// trades (read-only ob_footprint). Pages are fixed UTC time spans so scrolling reuses the same cache keys;
// closed pages stay in a small LRU, the open page refreshes every 20 s, and failures are never cached.
// Live trades are added only at/after the newest recorded second, so recorded and live never overlap.
import { finishCandle, type Cell, type FootprintCandle, type ImbalanceRule } from './footprint-data';

import { isRecordedSymbol, isRecordedTool, recorderRead, recorderSession } from './recorder-api';
import { joinsExchanges, RECORDED_LEVEL, recordedLevelTicks } from './heatmap-exchange';
export const isRecordedFootprint = (symbol: string) => isRecordedTool(symbol, 'footprint');
const HOUR = 3600000;
export const MAX_PAGES = 36;
const OPEN_REFRESH_MS = 20000;

/** Server bin size in ticks for a timeframe; every row grouping is rounded up to a multiple of it. */
export function baseTicks(minutes: number, level = 1) {
  const ticks = minutes <= 1 ? 5 : minutes <= 5 ? 10 : minutes <= 15 ? 20 : minutes <= 30 ? 25 : minutes <= 60 ? 50 : minutes <= 240 ? 100 : 250;
  return Math.ceil(ticks / level) * level; // never finer than the levels the recording has
}
export const recordedBin = (symbol: string, minutes: number, tick: number) => baseTicks(minutes, recordedLevelTicks(symbol, tick));
export const effectiveGroup = (group: number, base: number) => Math.max(base, Math.ceil(Math.max(1, group) / base) * base);
/** Page span grows with the bin so a screen of candles needs only a few pages at any timeframe. */
export function pageSpan(binTicks: number) {
  if (binTicks <= 10) return HOUR;
  if (binTicks <= 20) return 2 * HOUR;
  if (binTicks <= 25) return 3 * HOUR;
  if (binTicks <= 50) return 6 * HOUR;
  return 24 * HOUR;
}

export type MinuteRows = [number, number, number][]; // [bin index, buy coin, sell coin]
export type FootprintPage = { from: number; to: number; at: number; closed: boolean; first: number | null; cutoff: number | null; minutes: Map<number, MinuteRows> };
export type RawFootprint = { first: string | null; cutoff: string | null; minutes: [number, MinuteRows][] };

export function parsePage(raw: RawFootprint, from: number, to: number, now = Date.now(), settle = 0): FootprintPage {
  const minutes = new Map<number, MinuteRows>();
  for (const [m, rows] of raw?.minutes ?? []) minutes.set(Number(m), rows.map(r => [Number(r[0]), Number(r[1]), Number(r[2])]));
  const time = (v: string | null) => { const t = v ? Date.parse(v) : NaN; return Number.isFinite(t) ? t : null; };
  const cutoff = time(raw?.cutoff ?? null);
  // Of two exchanges one can be saved later: until then a finished page is not final (for at most `settle`).
  return { from, to, at: now, closed: to < now - 60000 && !(cutoff !== null && cutoff < to && now < to + settle), first: time(raw?.first ?? null), cutoff, minutes };
}

const pages = new Map<string, FootprintPage>();
const inflight = new Map<string, Promise<FootprintPage>>();
let pageUser: string | null = null, version = 0;
const errors = new Map<string, { at: number; message: string }>();
const key = (bin: number, index: number, symbol = '') => `${symbol}:${bin}:${index}`;
export const recordedVersion = () => version;
export const recordedError = (now = Date.now(), symbol = '') => { const error = errors.get(symbol); return error && now - error.at < 15000 ? error.message : null; };

export function peekPage(binTicks: number, index: number, symbol = ''): FootprintPage | null {
  const k = key(binTicks, index, symbol), hit = pages.get(k);
  if (!hit) return null;
  pages.delete(k); pages.set(k, hit); // LRU order
  return hit;
}
export function putPage(binTicks: number, index: number, page: FootprintPage, symbol = '') {
  pages.set(key(binTicks, index, symbol), page); version++;
  while (pages.size > MAX_PAGES) { const oldest = pages.keys().next().value; if (oldest === undefined) break; pages.delete(oldest); }
}
export const pageCount = () => pages.size;
export function clearFootprintPages() { pages.clear(); inflight.clear(); pageUser = null; version++; candleCache.clear(); errors.clear(); }

/** Fixed page indexes touching [from, to). */
export function pagesFor(from: number, to: number, binTicks: number): number[] {
  const span = pageSpan(binTicks), out: number[] = [];
  for (let i = Math.floor(from / span); i * span < to; i++) out.push(i);
  return out;
}
export const needsLoad = (page: FootprintPage | null, now = Date.now(), every = OPEN_REFRESH_MS) => !page || (!page.closed && now - page.at >= every);

export function loadPage(tick: number, binTicks: number, index: number, symbol: string): Promise<FootprintPage> {
  const k = key(binTicks, index, symbol), running = inflight.get(k);
  if (running) return running;
  const job = (async () => {
    const session = await recorderSession();
    if (pageUser !== session.user.id) { pages.clear(); candleCache.clear(); pageUser = session.user.id; }
    const span = pageSpan(binTicks), from = index * span, to = from + span;
    const data = await recorderRead<RawFootprint>('footprint', symbol, { from, to, bin: tick * binTicks });
    if (!data) throw new Error('Recorded footprint returned no response');
    const page = parsePage(data as RawFootprint, from, to, Date.now(), joinsExchanges(symbol) ? 600000 : 0);
    putPage(binTicks, index, page, symbol); errors.delete(symbol);
    return page;
  })().catch(e => { errors.set(symbol, { at: Date.now(), message: e instanceof Error ? e.message : String(e) }); throw e; }).finally(() => inflight.delete(k));
  inflight.set(k, job);
  return job;
}
/** Load missing or stale pages, at most 3 in parallel; resolves true when anything new arrived. */
export async function ensurePages(tick: number, binTicks: number, indexes: number[], symbol: string, every?: (page: FootprintPage) => number): Promise<boolean> {
  const due = (page: FootprintPage | null) => needsLoad(page, Date.now(), page && every ? every(page) : OPEN_REFRESH_MS);
  const todo = indexes.filter(i => due(peekPage(binTicks, i, symbol)) && !inflight.has(key(binTicks, i, symbol)));
  if (!todo.length || recordedError(Date.now(), symbol)) return false;
  let changed = false;
  for (let i = 0; i < todo.length; i += 3) {
    const results = await Promise.allSettled(todo.slice(i, i + 3).map(index => loadPage(tick, binTicks, index, symbol)));
    if (results.some(r => r.status === 'fulfilled')) changed = true;
    if (results.some(r => r.status === 'rejected')) break;
  }
  return changed;
}

const starts = new Map<string, { first: number | null; at: number }>();
export const recordingStartMs = (symbol = '') => starts.get(symbol)?.first ?? null;
export const setRecordingStart = (ms: number | null, symbol = '') => { starts.set(symbol, { first: ms, at: 0 }); };
/** `kind` = the reading that tells gold's start. Footprint asks its own, so a failing one turns Footprint live-only at once. */
export async function ensureRecordingStart(symbol: string, kind: 'cvd' | 'footprint' = 'cvd'): Promise<number | null> {
  const hit = starts.get(symbol);
  if (hit && Date.now() - hit.at < 300000) return hit.first;
  try {
    if (joinsExchanges(symbol) && !isRecordedSymbol(symbol)) {
      // Trades of both exchanges count from the later of their two starts, which the reading itself tells.
      const to = Math.floor(Date.now() / 60000) * 60000, raw = await recorderRead<{ first: string | null }>(kind, symbol, { from: to - 60000, to, ...(kind === 'footprint' ? { bin: RECORDED_LEVEL } : {}) });
      const t = raw?.first ? Date.parse(raw.first) : NaN, first = Number.isFinite(t) ? t : null;
      starts.set(symbol, { first, at: Date.now() });
      return first;
    }
    const { loadRetentionStats } = await import('./heatmap-recorded');
    const stats = await loadRetentionStats(symbol);
    const t = stats?.first ? Date.parse(stats.first) : NaN, first = Number.isFinite(t) ? t : null;
    starts.set(symbol, { first, at: Date.now() });
    return first;
  } catch { return null; }
}

export type TailTrade = { time: number; price: number; size: number; sell: boolean };
export type RecordedCandleResult = { kind: 'before' } | { kind: 'loading' } | { kind: 'ok'; candle: FootprintCandle };
type BuildArgs = { symbol?: string; start: number; minutes: number; tick: number; group: number; ratio: number; unit: 'coin' | 'USDT'; recStart: number | null; tail: { start: number | null; trades: readonly TailTrade[] }; now?: number; rule?: ImbalanceRule };

/** Newest recorded second among loaded open pages (else any page); live trades fill from here on. */
export function liveCutoff(binTicks: number, now = Date.now(), symbol = ''): number | null {
  let best: number | null = null;
  for (const [k, p] of pages) if (k.startsWith(`${symbol}:${binTicks}:`) && p.cutoff !== null && p.from <= now && (best === null || p.cutoff > best)) best = p.cutoff;
  return best;
}

// Closed, fully recorded candles are built once and cached (LRU); only the live candle rebuilds.
const candleCache = new Map<string, { version: number; candle: FootprintCandle }>();

export function recordedCandle(a: BuildArgs): RecordedCandleResult {
  const symbol = a.symbol ?? '';
  const now = a.now ?? Date.now(), end = a.start + a.minutes * 60000, bin = recordedBin(symbol, a.minutes, a.tick);
  if (a.recStart === null || end <= a.recStart) return { kind: 'before' };
  const group = effectiveGroup(a.group, bin), cutoff = liveCutoff(bin, now, symbol);
  const from = Math.max(a.start, a.recStart), upto = Math.min(end, now), indexes = pagesFor(from, Math.max(from + 1, upto), bin);
  // Finished only when every page under the candle holds it to its end: of two pages one can be read again later.
  const closed = cutoff !== null && end <= cutoff && indexes.every(i => { const p = peekPage(bin, i, symbol); return !p || p.closed || p.cutoff === null || p.cutoff >= Math.min(end, p.to); });
  const ck = `${symbol}|${a.tick}|${a.start}|${a.minutes}|${group}|${a.ratio}|${a.unit}|${a.rule?.mode ?? ''}|${a.rule?.minShare ?? ''}`;
  if (closed) { const hit = candleCache.get(ck); if (hit) { candleCache.delete(ck); candleCache.set(ck, hit); return { kind: 'ok', candle: hit.candle }; } }
  const merged = new Map<number, Cell>();
  for (const index of indexes) {
    const page = peekPage(bin, index, symbol);
    if (!page) return { kind: 'loading' };
    for (let m = Math.max(a.start, page.from); m < Math.min(end, page.to); m += 60000) {
      const rows = page.minutes.get(m); if (!rows) continue;
      for (const [k, buy, sell] of rows) {
        const tk = k * bin, g = Math.floor(tk / group + 1e-9), price = (tk + bin / 2) * a.tick;
        const bid = a.unit === 'USDT' ? sell * price : sell, ask = a.unit === 'USDT' ? buy * price : buy;
        const t = merged.get(g); if (t) { t.bid += bid; t.ask += ask; } else merged.set(g, { bid, ask });
      }
    }
  }
  let liveCovered = true;
  if (!closed) {
    // Live trades continue the page they fall in from that page's own end, never on top of what it already holds.
    const span = pageSpan(bin), ends = new Map(indexes.map(i => { const p = peekPage(bin, i, symbol); return [i, p && !p.closed && p.cutoff !== null ? p.cutoff : cutoff ?? a.start] as const; }));
    const liveFrom = Math.max(a.start, Math.min(...ends.values()));
    liveCovered = a.tail.start !== null && a.tail.start <= liveFrom + 1000;
    for (const t of a.tail.trades) {
      if (t.time < liveFrom || t.time >= end || t.time < (ends.get(Math.floor(t.time / span)) ?? liveFrom)) continue;
      const g = Math.floor(t.price / a.tick / group + 1e-6), v = a.unit === 'USDT' ? t.size * t.price : t.size;
      let c = merged.get(g); if (!c) { c = { bid: 0, ask: 0 }; merged.set(g, c); }
      if (t.sell) c.bid += v; else c.ask += v;
    }
  }
  const cov: FootprintCandle['coverage'] = merged.size === 0 ? 'none' : a.recStart <= a.start && liveCovered ? 'full' : 'partial';
  const candle = finishCandle(merged, a.tick * group, a.start, a.ratio, cov, a.rule);
  if (closed) {
    candleCache.set(ck, { version, candle });
    while (candleCache.size > 1500) { const k = candleCache.keys().next().value; if (k === undefined) break; candleCache.delete(k); }
  }
  return { kind: 'ok', candle };
}
