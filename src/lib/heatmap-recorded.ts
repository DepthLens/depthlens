// Recorded BTCUSDT order book history (Binance USD-M) saved by the backend recorder every 5 seconds.
// Read-only history fills short-window gaps and extends the 60-minute live buffer.
import { ROWS, type Column, type HeatTrade } from './heatmap-data';

// Volumes are coin quantities; fifth entry is the exchange second offset within the 5s interval.
export type RecordedSnapshot = { ts: string; source: string; mid: number; step: number; base: number; bids: number[]; asks: number[]; trade_levels?: [number, number, number, number, number][]; high?: number | null; low?: number | null; close?: number | null; price_points?: [number, number][]; /** Set when two exchanges are joined: the prices each one's book was saved for. */ cover?: Cover };
import { recorderRead, recorderSession } from './recorder-api';
import { joinRecorded } from './heatmap-exchange';
import type { TradeSource } from './live-price';
import { coverOf, type Cover } from './heatmap-saved';
import { joinColumns } from './heatmap-grid';
/** Binance keeps its old cache names and request; another exchange has its own. */
const named = (symbol: string, exchange: TradeSource) => exchange === 'binance' ? symbol : `${symbol}~${exchange}`;
async function readRows(symbol: string, exchange: TradeSource, params: Record<string, string | number>): Promise<RecordedSnapshot[]> {
  const data = await recorderRead<RecordedSnapshot[]>('heatmap', symbol, exchange === 'binance' ? params : { ...params, exchange });
  // A service that ignores the exchange answers with Binance rows; they are never shown as another exchange's.
  if (!data || (exchange !== 'binance' && data.some(r => r.source !== exchange))) throw new Error('History returned no response');
  return data;
}
export const LONG_WINDOWS = [240] as const; // 4h only; older days via scroll-back and Go to
const MAX_COLS = 2880, FAR_COLS = 1440;
/** The steps a long window is read in, in seconds. A few fixed ones, so zooming keeps finding the pages it already has. */
const EVERY_SECS = [5, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];

// Seconds between columns: 5s (the recording rate) up to 4 hours, then coarser steps, so the whole recording fits one screen
// for about the same traffic as 4 hours. Each step holds one saved book and every trade of its time.
export function recordedEvery(windowMin: number): number {
  const secs = windowMin * 60;
  if (secs / 5 <= MAX_COLS) return 5;
  return EVERY_SECS.find(s => secs / s <= FAR_COLS) ?? 3600;
}

// Re-bin a 150-row snapshot (USDT notional per row) into the heatmap's own bucket grid.
export function snapshotToColumn(s: RecordedSnapshot, bucket: number, second?: number): Column {
  const origin = Math.floor(s.mid / bucket) - ROWS / 2;
  const data = new Float32Array(ROWS);
  const n = Math.min(s.bids.length, s.asks.length), wide = s.step / bucket;
  for (let i = 0; i < n; i++) {
    const v = (s.bids[i] ?? 0) + (s.asks[i] ?? 0);
    if (!(v > 0)) continue;
    // A recorded row wider than the heatmap's own rows is spread evenly over them, so history has no empty stripes.
    if (wide > 1.001) {
      const lo = Math.round((s.base + i * s.step) / bucket * 1e6) / 1e6 - origin, hi = lo + wide;
      for (let t = Math.max(0, Math.floor(lo)); t < Math.min(ROWS, hi - 1e-6); t++) data[t] = (data[t] ?? 0) + v * (Math.min(hi, t + 1) - Math.max(lo, t)) / wide;
      continue;
    }
    const t = Math.floor((s.base + (i + 0.5) * s.step) / bucket) - origin;
    if (t >= 0 && t < ROWS) data[t] = (data[t] ?? 0) + v;
  }
  const trades = new Map<number, HeatTrade>();
  for (const [price, buy, sell, count, sec] of s.trade_levels ?? []) {
    if (second !== undefined && sec !== second) continue;
    const key = Math.floor(price / bucket), hit = trades.get(key) ?? { buy: 0, sell: 0, count: 0, buyCoin: 0, sellCoin: 0 };
    const old = hit.buy + hit.sell, added = price * (buy + sell);
    hit.price = old + added > 0 ? ((hit.price ?? price) * old + price * added) / (old + added) : price;
    hit.buy += buy * price; hit.sell += sell * price; hit.count = (hit.count ?? 0) + count;
    hit.buyCoin = (hit.buyCoin ?? 0) + buy; hit.sellCoin = (hit.sellCoin ?? 0) + sell;
    trades.set(key, hit);
  }
  // Responses may split the same second: last arrival owns that second's closing price.
  const points = new Map(s.price_points ?? []);
  let path = [...points].sort((a, b) => a[0] - b[0]).filter(([sec]) => second === undefined || sec <= second).map(([, price]) => price);
  const price = path.at(-1) ?? (s.close === null || s.close === undefined ? s.mid : second === undefined ? s.close : NaN);
  // With two exchanges' trades in one column, the highest and lowest price come from the price's own exchange.
  const mixed = s.source === 'both';
  if (mixed && second === undefined && s.high && s.low && Number.isFinite(price)) path = [path[0] ?? price, s.low, s.high, price];
  return { time: Date.parse(s.ts) + (second ?? 0) * 1000, origin, data, trades, price, gap: false, recorded: true, ...(wide > 1.001 ? { rowStep: s.step } : {}), ...(n > 0 ? { cover: s.cover ?? [coverOf(s)] } : {}), ...(mixed ? { mixed } : {}), ...(n === 0 ? { priceOnly: true } : {}), ...(second === undefined && path.length ? { pricePath: path } : {}) };
}

export function snapshotsToColumns(rows: readonly RecordedSnapshot[], bucket: number, every = 5, expandSeconds = true): Column[] {
  return rows.flatMap(row => expandSeconds && every <= 5 && (row.trade_levels?.length || row.price_points?.length)
    ? Array.from({ length: 5 }, (_, second) => snapshotToColumn(row, bucket, second))
    : [snapshotToColumn(row, bucket)]);
}

// Thin columns to one per `everySec` slot (keeps the first in each slot).
export function thinColumns(cols: readonly Column[], everySec: number): Column[] {
  const out: Column[] = []; let last = -1;
  for (const c of cols) { const slot = Math.floor(c.time / 1000 / everySec); if (slot !== last) { out.push(c); last = slot; } }
  return out;
}

// A refresh asks only for the newest rows and keeps the rest: the last minutes again, because the recorder can save them late.
// Everything is read afresh every half hour, or when nothing is known yet.
const OVERLAP_MS = 180000, FULL_EVERY_MS = 1800000;
function refreshFrom(known: { fullAt: number; rows: RecordedSnapshot[] } | undefined, every: number, from: number): number {
  const last = known && Date.now() - known.fullAt < FULL_EVERY_MS ? Date.parse(known.rows.at(-1)?.ts ?? '') : NaN;
  const step = every * 1000;
  return Number.isFinite(last) ? Math.max(from, Math.floor((last - Math.max(OVERLAP_MS, step)) / step) * step) : from;
}
const joinRows = (known: readonly RecordedSnapshot[], fresh: RecordedSnapshot[], from: number, since: number): RecordedSnapshot[] =>
  since <= from ? fresh : [...known.filter(r => { const t = Date.parse(r.ts); return t >= from && t < since; }), ...fresh];

const cache = new Map<string, { at: number; rows: RecordedSnapshot[] }>();
const newest = new Map<string, { fullAt: number; before: number; rows: RecordedSnapshot[] }>();
// Fetch recorded snapshots older than `before`, thinned on the server. Cached for 60 seconds.
export async function loadRecorded(windowMin: number, before: number, symbol: string, exchange: TradeSource = 'binance'): Promise<RecordedSnapshot[]> {
  const every = recordedEvery(windowMin);
  const session = await recorderSession();
  const k = `${session.user.id}:${named(symbol, exchange)}:${windowMin}:${Math.floor(before / 60000)}`;
  const hit = cache.get(k);
  if (hit && Date.now() - hit.at < 60000) return hit.rows;
  const nk = `${session.user.id}:${named(symbol, exchange)}:${windowMin}`, seen = newest.get(nk), known = seen && seen.before <= before ? seen : undefined;
  const start = Date.now() - windowMin * 60000, since = refreshFrom(known, every, start);
  const from = new Date(since).toISOString(), to = new Date(before).toISOString();
  const fresh: RecordedSnapshot[] = [];
  for (let off = 0; off < MAX_COLS + 1000; off += 1000) {
    const data = await readRows(symbol, exchange, { from, to, every, offset: off, limit: 1000 });
    fresh.push(...data);
    if (data.length < 1000) break;
  }
  for (const [key, value] of cache) if (Date.now() - value.at >= 60000) cache.delete(key);
  const rows = joinRows(known?.rows ?? [], fresh, start, since);
  if (rows.length) {
    cache.set(k, { at: Date.now(), rows });
    newest.delete(nk); newest.set(nk, { fullAt: since > start && known ? known.fullAt : Date.now(), before, rows });
    if (newest.size > 4) newest.delete(newest.keys().next().value!);
  }
  return rows;
}

export type RecorderStatus = { last: string | null; lastHour: number; gaps: number; maxGapSec: number; lastSource: string | null };
export async function loadRecorderStatus(symbol: string): Promise<RecorderStatus | null> {
  const data = await recorderRead<{ recorder: RecorderStatus }>('status', symbol);
  return data.recorder;
}

export function historyRange(rows: readonly RecordedSnapshot[]): { from: number; to: number; count: number } | null {
  const times = rows.map(row => Date.parse(row.ts)).filter(Number.isFinite);
  return times.length ? { from: Math.min(...times), to: Math.max(...times), count: times.length } : null;
}

/** Books of the live buffer that stand alone or in a short run: a hidden tab keeps about one a minute, a page that reopens
 *  a few at a time. Drawn between recorded ones they make stripes, and one such second holds a whole minute of trades, so
 *  the recording is used wherever it has that moment too. */
export function sparseBooks(live: readonly Column[]): Set<Column> {
  const out = new Set<Column>(); let run: Column[] = [];
  const close = () => { if (run.length < SPARSE_RUN) for (const c of run) out.add(c); run = []; };
  for (const c of live) {
    if (c.gap || c.priceOnly || c.empty) continue;
    if (run.length && c.time - run[run.length - 1]!.time > SPARSE_GAP_MS) close();
    run.push(c);
  }
  // The run still going on is the live book itself, however new it is.
  if (!(run.length && live[live.length - 1]!.time - run[run.length - 1]!.time <= SPARSE_GAP_MS && Date.now() - run[run.length - 1]!.time <= SPARSE_GAP_MS)) close();
  return out;
}
const SPARSE_RUN = 8, SPARSE_GAP_MS = 3500;

// Fill the holes of a short (≤60 min) live window with recorded snapshots, one column per second.
// Live order book columns always win (apart from lone ones, see sparseBooks); a recorded snapshot only covers seconds where the live buffer has
// a gap, price-only backfill, or nothing at all (no live book column within 2 s). Trades and price from
// the live column are kept so bubbles and the price line stay real.
export function fillGaps(live: readonly Column[], recorded: readonly Column[], fromMs: number, toMs: number): { cols: Column[]; filled: number } {
  const bySec = new Map<number, Column>();
  for (const c of live) if (c.time >= fromMs && c.time <= toMs) bySec.set(Math.floor(c.time / 1000), c);
  const lone = sparseBooks(live);
  const isBook = (c: Column | undefined) => !!c && !c.gap && !c.priceOnly && !lone.has(c);
  const rec = recorded.filter(c => Number.isFinite(c.time)).sort((a, b) => a.time - b.time);
  const out: Column[] = [];
  let j = -1, filled = 0;
  for (let s = Math.floor(fromMs / 1000); s <= Math.floor(toMs / 1000); s++) {
    const own = bySec.get(s);
    if (own && isBook(own)) { out.push(own); continue; }
    if (!own && (isBook(bySec.get(s - 1)) || isBook(bySec.get(s + 1)) || isBook(bySec.get(s - 2)) || isBook(bySec.get(s + 2)))) continue;
    while (j + 1 < rec.length) { const next = rec[j + 1]; if (!next || next.time > s * 1000) break; j++; }
    const hit = j >= 0 ? rec[j] : undefined;
    if (hit && s * 1000 - hit.time < 10000) {
      const exact = Math.floor(hit.time / 1000) === s;
      out.push({ ...hit, time: s * 1000, trades: own?.trades.size && !lone.has(own) ? own.trades : exact ? hit.trades : new Map(), price: own && !hit.recorded && Number.isFinite(own.price) ? own.price : hit.price, gap: false, priceOnly: hit.priceOnly ?? false });
      filled++;
      continue;
    }
    if (own) out.push(own);
  }
  return { cols: out, filled };
}

// ---- Time navigation (paged history) ----
// Fallback browse-back span until the real oldest recorded time is known. The backend keeps whole UTC days
// until the 400 MB budget is reached (oldest day removed first), so the real span comes from ob_retention_stats.
export const RECORDED_RETENTION_MS = 7 * 86400000;
const oldestRecorded = new Map<string, number>();
export const setRecordedOldest = (ms: number | null, symbol = '') => { if (ms !== null && Number.isFinite(ms)) oldestRecorded.set(symbol, ms); else oldestRecorded.delete(symbol); };
export const recordedOldestMs = (now = Date.now(), symbol = '') => oldestRecorded.get(symbol) ?? now - RECORDED_RETENTION_MS;
/** How far out the time can be zoomed, in minutes: everything recorded for the pair, once it is known when that began. */
export const FARTHEST_MIN = 14 * 1440;
export const farthestWindow = (now: number, symbol: string, least: number): number => { const first = oldestRecorded.get(symbol); return first === undefined ? least : Math.max(least, Math.min(FARTHEST_MIN, Math.ceil((now - first) / 60000 * 1.03))); };
/** Columns read at a coarser step, held until the next one, as a stand-in while the finer ones are still on their way. */
export function heldColumns(cols: readonly Column[], heldMs: number, stepMs: number, fromMs: number, toMs: number): Column[] {
  if (heldMs <= stepMs) return cols.filter(c => c.time >= fromMs && c.time < toMs);
  const out: Column[] = [];
  for (const c of cols) for (let t = c.time, first = true; t < c.time + heldMs && t < toMs; t += stepMs, first = false) if (t >= fromMs) out.push(first ? c : { ...c, time: t, trades: new Map() });
  return out;
}
export type RetentionStats = { first: string | null; last: string | null; bytes: number; budget: number; perDay: number | null; oldestRemovedDay: string | null; warning: string | null };
export async function loadRetentionStats(symbol: string): Promise<RetentionStats | null> {
  const data = await recorderRead<{ retention: RetentionStats }>('status', symbol);
  return data.retention;
}
const dayLabel = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
export function retentionLine(s: RetentionStats, now = Date.now()): string {
  if (s.budget <= 0) return s.first ? `History kept: ${dayLabel(s.first)} – today · rolling history` : 'History kept: none yet';
  const mb = (b: number) => Math.round(b / 1e6);
  if (!s.first) return `History kept: none yet · Data ${mb(s.bytes)} MB of ${mb(s.budget)} MB`;
  const firstDay = Math.floor(Date.parse(s.first) / 86400000), today = Math.floor(now / 86400000);
  const days = Math.max(1, today - firstDay + 1);
  const fit = s.perDay && s.perDay > 0 ? ` · Approx. ${Math.floor(s.budget / s.perDay)} days fit at current rate` : '';
  const removed = s.oldestRemovedDay ? ` · Oldest day removed: ${dayLabel(s.oldestRemovedDay)}` : '';
  const warn = s.warning ? ` · Warning: ${s.warning}` : '';
  return `History kept: ${dayLabel(s.first)} – today (${days} day${days === 1 ? '' : 's'}) · Data ${mb(s.bytes)} MB of ${mb(s.budget)} MB${fit}${removed}${warn}`;
}
export const RECORDED_PAGE_ROWS = 1000;
// Server thinning used while browsing back: 5s (the recording rate) up to 60 min windows, else the long-window rate.
export const pageEvery = (windowMin: number) => windowMin <= 60 ? 5 : recordedEvery(windowMin);
export const pageSpanMs = (every: number) => every * 1000 * RECORDED_PAGE_ROWS;

// Fixed time pages so going back and forth reuses the same cache keys. Closed pages are kept (LRU, 16 pages, bounding memory);
// pages touching the last minute expire after 30 seconds. Failures are never cached.
const pages = new Map<string, { at: number; fullAt: number; closed: boolean; rows: RecordedSnapshot[] }>();
const inflight = new Map<string, Promise<RecordedSnapshot[]>>();
let pageUser: string | null = null;
const pageKey = (every: number, page: number, symbol: string, exchange: TradeSource = 'binance') => `${named(symbol, exchange)}:${every}:${page}`;
export function peekRecordedPage(every: number, page: number, now = Date.now(), symbol = '', exchange: TradeSource = 'binance'): RecordedSnapshot[] | null {
  const k = pageKey(every, page, symbol, exchange), hit = pages.get(k);
  if (!hit) return null;
  if (!hit.closed && now - hit.at >= 30000) return null;
  pages.delete(k); pages.set(k, hit); // refresh LRU order
  return hit.rows;
}
export function loadRecordedPage(every: number, page: number, symbol: string, exchange: TradeSource = 'binance'): Promise<RecordedSnapshot[]> {
  const k = pageKey(every, page, symbol, exchange);
  const running = inflight.get(k);
  if (running) return running;
  const job = (async () => {
    const session = await recorderSession();
    if (pageUser !== session.user.id) { pages.clear(); pageUser = session.user.id; }
    const span = pageSpanMs(every), from = page * span, to = from + span, known = pages.get(k), since = refreshFrom(known, every, from);
    const data = await readRows(symbol, exchange, { from: since, to, every, offset: 0, limit: RECORDED_PAGE_ROWS });
    const rows = joinRows(known?.rows ?? [], data, from, since);
    pages.set(k, { at: Date.now(), fullAt: since > from && known ? known.fullAt : Date.now(), closed: to < Date.now() - 60000, rows });
    while (pages.size > 16) { const oldest = pages.keys().next().value; if (oldest === undefined) break; pages.delete(oldest); }
    return rows;
  })().finally(() => inflight.delete(k));
  inflight.set(k, job);
  return job;
}
// ---- One view of one or two recordings, joined by time. An exchange that fails drops out; only when none answers is it an error.
async function whatCame<T>(jobs: Promise<T>[]): Promise<(T | null)[]> {
  const done = await Promise.allSettled(jobs), failed = done.find(r => r.status === 'rejected');
  if (failed && done.every(r => r.status === 'rejected')) throw failed.reason;
  return done.map(r => r.status === 'fulfilled' ? r.value : null);
}
const joinedOf = (lists: readonly (RecordedSnapshot[] | null)[]) => { const [a, b] = lists.filter(x => x !== null); return a && b ? joinRecorded(a, b) : a ?? null; };
export async function loadRecordedOf(exchanges: readonly TradeSource[], windowMin: number, before: number, symbol: string): Promise<RecordedSnapshot[]> {
  return joinedOf(await whatCame(exchanges.map(x => loadRecorded(windowMin, before, symbol, x)))) ?? [];
}
/** Null until a page of every exchange still being read is there, so a picture never starts as half of one. */
export function peekPageOf(exchanges: readonly TradeSource[], every: number, page: number, now: number, symbol: string): RecordedSnapshot[] | null {
  const lists = exchanges.map(x => peekRecordedPage(every, page, now, symbol, x));
  return lists.includes(null) ? null : joinedOf(lists);
}
export async function loadPageOf(exchanges: readonly TradeSource[], every: number, page: number, symbol: string): Promise<void> {
  await whatCame(exchanges.filter(x => !peekRecordedPage(every, page, Date.now(), symbol, x)).map(x => loadRecordedPage(every, page, symbol, x)));
}
export function clearRecordedPages() { pages.clear(); inflight.clear(); pageUser = null; }

// A time-linear grid of columns for a past range: one slot per `stepSec`. Live book columns win, then
// recorded snapshots, then lone live books (see sparseBooks) and live price-only/gap columns. Slots of more than the five
// seconds of a recorded one are read from the recording first: its trades are the whole slot's. Slots with nothing stay `empty` (drawn blank,
// labelled "No data recorded") so missing time is never filled with made-up liquidity.
export function buildNavColumns(live: readonly Column[], recorded: readonly Column[], fromMs: number, toMs: number, stepSec: number, bucket?: number): Column[] {
  const step = Math.max(1, Math.round(stepSec)) * 1000;
  const start = Math.floor(fromMs / step) * step, slots = Math.max(0, Math.ceil((toMs - start) / step));
  const isBook = (c: Column | undefined) => !!c && !c.gap && !c.priceOnly && !c.empty;
  const inRange = live.filter(c => c.time >= start && c.time < start + slots * step);
  const base = step === 1000 ? fillGaps(inRange, recorded, start, start + slots * step - 1).cols : [];
  const bySlot = new Map<number, Column>();
  const put = (c: Column, rank: number, ranks: Map<number, number>) => {
    const s = Math.floor((c.time - start) / step);
    if (s < 0 || s >= slots) return;
    const r = ranks.get(s);
    if (r !== undefined && r <= rank) return;
    ranks.set(s, rank); bySlot.set(s, c);
  };
  const ranks = new Map<number, number>();
  if (step === 1000) for (const c of base) put(c, isBook(c) ? 0 : 2, ranks);
  else {
    const own = new Map<number, Column[]>(), lone = sparseBooks(inRange), known = new Set<number>();
    for (const c of recorded) if (isBook(c)) known.add(Math.floor(c.time / 10000));
    const rank = (c: Column) => !isBook(c) ? 3 : lone.has(c) || step > 5000 ? 2 : 0;
    for (const c of inRange) {
      if (lone.has(c) && known.has(Math.floor(c.time / 10000))) continue; // the recording holds this moment, trades included
      put(c, rank(c), ranks); const s = Math.floor((c.time - start) / step), part = own.get(s); if (part) part.push(c); else own.set(s, [c]); }
    for (const c of recorded) put(c, isBook(c) ? 1 : 2.5, ranks);
    // Every second of a live slot counts, not only its first: joined, no trade in it is lost.
    if (bucket) for (const [s, part] of own) if (part.length > 1 && part.includes(bySlot.get(s)!)) bySlot.set(s, joinColumns(isBook(bySlot.get(s)) ? part.filter(c => !c.gap) : part, start + s * step, bucket));
  }
  const out: Column[] = [];
  for (let s = 0; s < slots; s++) {
    const time = start + s * step, c = bySlot.get(s);
    out.push(c ? { ...c, time } : { time, origin: 0, data: new Float32Array(0), trades: new Map(), price: NaN, gap: false, empty: true });
  }
  // A recording slower than the slots (gold's book is saved every ten seconds) holds each book until its next one.
  if (step > 1000 && step < 10000) for (let s = 1; s < out.length; s++) {
    const cur = out[s]!, prev = out[s - 1]!;
    if (!isBook(cur) && !Number.isFinite(cur.price) && prev.recorded && isBook(prev) && isBook(out[s + 1])) out[s] = { ...prev, time: cur.time, trades: new Map() };
  }
  // One-second holes right next to live book columns are sampling jitter, not missing history.
  if (step === 1000) for (let s = 1; s < out.length; s++) {
    const cur = out[s], prev = out[s - 1];
    if (cur?.empty && prev && isBook(prev) && (isBook(out[s + 1]) || isBook(out[s + 2]))) out[s] = { ...prev, time: cur.time, trades: new Map() };
  }
  return out;
}
