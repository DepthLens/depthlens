// Module-level heatmap history store. Buffers live here, keyed by source:symbol, so
// window/grouping/intensity changes, tool toggles, tab switches and remounts never
// clear history. Only a source change clears everything. Persisted to IndexedDB.
import { HeatmapBuffer, COLUMN_MS, MAX_COLUMNS, type Column, type HeatTrade, type HistoryBar } from './heatmap-data';
import { loadHeatmapBuffer, saveHeatmapBuffer } from './heatmap-persist';
import { depthRowSize, heatRowSize } from './tool-layout';
import { joinBars } from './heatmap-exchange';

/** 'both' holds Binance and Bybit in one picture (gold). */
export type HeatSource = 'binance' | 'bybit' | 'poll' | 'both';

type Entry = { buffer: HeatmapBuffer; restored: boolean; calibrated: boolean; depthSpan: number; saved?: string };
const entries = new Map<string, Entry>();
let currentSource: HeatSource | null = null;

const key = (source: HeatSource, symbol: string) => `${source}:${symbol}`;
export const BTC_DEPTH_CAP = 500;
export const BTC_INITIAL_BUCKET = 2;
export const heatDepthSpan = (symbol: string, span: number) => symbol === 'BTCUSDT' ? Math.min(span, BTC_DEPTH_CAP) : span;

// Source change is the ONLY event that clears history.
export function setHeatSource(source: HeatSource) {
  if (currentSource !== null && currentSource !== source) entries.clear();
  currentSource = source;
}

const RESTORE_MAX_AGE = 60 * 60 * 1000; // restore only if saved less than 60 minutes ago
const BACKFILL_EVERY = 5 * 60 * 1000; // at most one backfill per pair+source every 5 minutes
const JOINED_BACKFILL_EVERY = 60 * 1000; // coming back to the pair both exchanges are shown for
const RATE_LIMIT_PAUSE = 60 * 1000; // 429/418 stops backfill for 60 seconds
const lastBackfill = new Map<string, number>();
let blockedUntil = 0;

export function getHeatmapEntry(source: HeatSource, symbol: string, price: number, joined = false): Entry {
  // The joined picture has its own history; only the live price's own switch clears the others.
  if (!joined) setHeatSource(source);
  const k = key(source, symbol);
  let entry = entries.get(k);
  if (!entry) {
    entry = { buffer: new HeatmapBuffer(price, symbol === 'BTCUSDT' ? BTC_INITIAL_BUCKET : undefined), restored: false, calibrated: false, depthSpan: 0 };
    entry.buffer.mixed = source === 'both';
    entries.set(k, entry);
    void restoreAndBackfill(k, source, symbol, entry);
  } else if (joined && entry.restored) void backfill(source, symbol, entry.buffer, JOINED_BACKFILL_EVERY); // the time spent on another pair
  return entry;
}

async function restoreAndBackfill(k: string, source: HeatSource, symbol: string, entry: Entry) {
  // Restore from IndexedDB; a dim gap stripe marks when the page was closed.
  const saved = await loadHeatmapBuffer(k);
  const savedSpan = saved?.depthSpan ?? (saved?.bucket ?? 0) * 150;
  const validCalibration = saved?.calibrated && saved.bucket > 0 && Number.isFinite(savedSpan) && savedSpan > 0 && (symbol !== 'BTCUSDT' || (savedSpan <= BTC_DEPTH_CAP && saved.bucket <= BTC_INITIAL_BUCKET));
  if (validCalibration && saved) {
    entry.buffer.configureBucket(saved.bucket); entry.calibrated = true; entry.depthSpan = saved.depthSpan ?? saved.bucket * 150;
  }
  if (validCalibration && saved && Date.now() - saved.savedAt < RESTORE_MAX_AGE) {
    const cutoff = Date.now() - RESTORE_MAX_AGE;
    const cols = saved.columns.filter(c => c.time >= cutoff);
    if (cols.length) {
      const gapPrice = cols.at(-1)?.price ?? NaN;
      const origin = entry.buffer.index(gapPrice) - 512;
      cols.push({ time: saved.savedAt, origin, data: new Float32Array(0) as unknown as Float32Array, trades: new Map(), price: gapPrice, gap: true });
      entry.buffer.merge(cols);
    }
  }
  entry.restored = true;
  // Replace only the broken browser cache; the recording and valid history are untouched.
  if (saved?.calibrated && !validCalibration && symbol === 'BTCUSDT') {
    await saveHeatmapBuffer(k, entry.buffer.bucket, entry.buffer.columns, false, 0);
  }
  await backfill(source, symbol, entry.buffer);
}

// Liquidity band the heatmap fits to: the nearest `levels` price levels on each side of the book. Far-away
// resting orders that diff streams add over time (or levels an exchange never deletes) must not widen it.
export const MAX_DEPTH_SPAN_RATIO = .02;
export function bookDepthSpan(bids: Iterable<number>, asks: Iterable<number>, price: number, levels = 1000): number {
  const b = [...bids].filter(p => p > 0 && p <= price).sort((x, y) => y - x);
  const a = [...asks].filter(p => p >= price).sort((x, y) => x - y);
  const lo = b[Math.min(b.length, levels) - 1], hi = a[Math.min(a.length, levels) - 1];
  if (lo === undefined || hi === undefined || !(price > 0)) return 0;
  return Math.min(hi - lo, price * MAX_DEPTH_SPAN_RATIO);
}
// A saved calibration wider than the cap came from a broken band; the entry recalibrates from the live book.
export function dropInsaneCalibration(entry: Entry, price: number, symbol = ''): boolean {
  const cap = heatDepthSpan(symbol, price * MAX_DEPTH_SPAN_RATIO * 1.01);
  if (!entry.calibrated || !(price > 0) || (entry.depthSpan <= cap && (symbol !== 'BTCUSDT' || entry.buffer.bucket <= BTC_INITIAL_BUCKET))) return false;
  entry.calibrated = false; entry.depthSpan = 0; entry.buffer.clear();
  if (symbol === 'BTCUSDT') entry.buffer.configureBucket(BTC_INITIAL_BUCKET);
  return true;
}

export function calibrateHeatmap(source: HeatSource, symbol: string, entry: Entry, depthSpan: number, tick: number) {
  if (!entry.restored || entry.calibrated || !(depthSpan > 0)) return;
  depthSpan = heatDepthSpan(symbol, depthSpan);
  entry.depthSpan = depthSpan; entry.buffer.configureBucket(symbol === 'BTCUSDT' ? depthRowSize(depthSpan, tick) : heatRowSize(depthSpan, tick)); entry.calibrated = true;
  void saveHeatmapBuffer(key(source, symbol), entry.buffer.bucket, entry.buffer.columns, true, depthSpan);
}

// Rows saved by an older version were too thick to read a narrow price range; the history is kept and split into finer rows.
export function refineHeatmapRows(source: HeatSource, symbol: string, entry: Entry, tick: number): boolean {
  if (!entry.calibrated || symbol === 'BTCUSDT' || !(entry.depthSpan > 0)) return false;
  const want = heatRowSize(entry.depthSpan, tick);
  if (entry.buffer.bucket <= want * 1.01) return false;
  entry.buffer.configureBucket(want);
  void saveHeatmapBuffer(key(source, symbol), want, entry.buffer.columns, true, entry.depthSpan);
  return true;
}

type RawTrade = { time: number; price: number; size: number; side: 'Buy' | 'Sell'; count?: number };

export async function fetchJson(url: string): Promise<any | null> {
  if (Date.now() < blockedUntil) return null;
  try {
    const res = await fetch(url);
    if (res.status === 429 || res.status === 418) { blockedUntil = Date.now() + RATE_LIMIT_PAUSE; return null; }
    if (!res.ok) return null;
    return await res.json();
  } catch { return null; }
}

const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
/** Binance kline row: [open time, open, high, low, close, volume, close time, quote volume, trades, taker buy volume, taker buy quote volume, …]. */
export const binanceBar = (k: unknown[]): HistoryBar => ({ start: num(k[0]), open: num(k[1]), high: num(k[2]), low: num(k[3]), close: num(k[4]), volume: num(k[7]), buy: k[10] === undefined ? null : num(k[10]) });
/** Bybit kline row: [start, open, high, low, close, volume, turnover]; it has no buy/sell split. */
export const bybitBar = (k: unknown[]): HistoryBar => ({ start: num(k[0]), open: num(k[1]), high: num(k[2]), low: num(k[3]), close: num(k[4]), volume: num(k[6]), buy: null });
/** Price at second `s` of a finished minute, along open → nearer extreme → other extreme → close (only the four real prices are known). */
export function barPrice(b: HistoryBar, s: number): number {
  const pts = b.close >= b.open ? [b.open, b.low, b.high, b.close] : [b.open, b.high, b.low, b.close];
  const x = Math.min(2.9999, Math.max(0, s / 59 * 3)), i = Math.floor(x);
  return pts[i]! + (pts[i + 1]! - pts[i]!) * (x - i);
}

// Backfill the last 60 minutes: 1m candles for price history, the newest trades for bubbles.
export async function backfill(source: HeatSource, symbol: string, buffer: HeatmapBuffer, every = BACKFILL_EVERY): Promise<void> {
  if (source === 'poll') return;
  const k = key(source, symbol);
  const last = lastBackfill.get(k) ?? 0;
  if (Date.now() - last < every || Date.now() < blockedUntil) return;
  lastBackfill.set(k, Date.now());

  const now = Date.now();
  const from = Math.floor((now - RESTORE_MAX_AGE) / 60000) * 60000;
  const columns: Column[] = [];

  let bars: HistoryBar[] = [];
  const useBinance = source !== 'bybit', useBybit = source !== 'binance';
  if (useBinance) {
    const data = await fetchJson(`https://fapi.binance.com/fapi/v1/klines?symbol=${symbol}&interval=1m&startTime=${from}&limit=61`);
    if (Array.isArray(data)) bars = data.map(binanceBar);
  }
  if (useBybit) {
    const data = await fetchJson(`https://api.bybit.com/v5/market/kline?category=linear&symbol=${symbol}&interval=1&start=${from}&limit=61`);
    const list = data?.result?.list;
    if (Array.isArray(list)) bars = source === 'both' ? joinBars(bars, list.map(bybitBar)) : list.map(bybitBar);
  }
  bars = bars.filter(b => b.open > 0 && b.high >= b.low && b.low > 0 && b.close > 0).sort((a, b) => a.start - b.start);
  addHistory(buffer, bars, new Map(), now, from, columns);
  buffer.fill(columns);

  // Trade bubbles, newest first: on a busy pair ten requests reach back only a few minutes, and those minutes matter most.
  const trades: RawTrade[] = [];
  if (useBinance) {
    let before: number | null = null;
    for (let i = 0; i < 10; i++) { // maximum 10 requests
      const data = await fetchJson(`https://fapi.binance.com/fapi/v1/aggTrades?symbol=${symbol}&limit=1000${before === null ? '' : `&fromId=${Math.max(0, before - 1000)}`}`);
      if (!Array.isArray(data) || !data.length) break;
      let oldest = Infinity;
      for (const t of data) {
        const id = Number(t.a);
        if (before !== null && id >= before) continue;
        oldest = Math.min(oldest, id);
        trades.push({ time: Number(t.T), price: Number(t.p), size: Number(t.q), side: t.m ? 'Sell' : 'Buy', count: Math.max(1, Number(t.l) - Number(t.f) + 1) || 1 });
      }
      if (!Number.isFinite(oldest) || oldest <= 0 || Number(data[0].T) <= from) break;
      before = oldest;
    }
  }
  const priced = trades.length; // in "both" Binance trades say where the price was, Bybit's only when there are none
  if (useBybit) {
    const data = await fetchJson(`https://api.bybit.com/v5/market/recent-trade?category=linear&symbol=${symbol}&limit=1000`);
    const list = data?.result?.list;
    if (Array.isArray(list)) for (const t of list) trades.push({ time: Number(t.time), price: Number(t.price), size: Number(t.size), side: t.side === 'Sell' ? 'Sell' : 'Buy' });
  }
  if (!trades.length) return;

  // Bucket trades per second.
  const tradesBySec = new Map<number, Map<number, HeatTrade>>();
  for (const t of trades) {
    if (t.time < from) continue;
    const sec = Math.floor(t.time / COLUMN_MS) * COLUMN_MS;
    let m = tradesBySec.get(sec);
    if (!m) { m = new Map(); tradesBySec.set(sec, m); }
    const bi = buffer.index(t.price);
    const agg = m.get(bi) ?? { buy: 0, sell: 0 };
    const notional = t.price * t.size;
    const total = agg.buy + agg.sell;
    agg.price = ((agg.price ?? t.price) * total + t.price * notional) / (total + notional);
    agg.count = (agg.count ?? 0) + (t.count ?? 1);
    if (t.side === 'Sell') { agg.sell += notional; agg.sellCoin = (agg.sellCoin ?? 0) + t.size; }
    else { agg.buy += notional; agg.buyCoin = (agg.buyCoin ?? 0) + t.size; }
    m.set(bi, agg);
  }

  const lastPrice = new Map<number, number>();
  for (const t of (source === 'both' && priced ? trades.slice(0, priced) : [...trades]).sort((a, b) => a.time - b.time)) lastPrice.set(Math.floor(t.time / COLUMN_MS) * COLUMN_MS, t.price);
  const withTrades: Column[] = [];
  addHistory(buffer, bars, tradesBySec, now, from, withTrades, lastPrice);
  buffer.fill(withTrades);
}

// One price-only column per second. Minutes with an exchange candle carry it; seconds with trades use their real last price.
function addHistory(buffer: HeatmapBuffer, bars: readonly HistoryBar[], tradesBySec: Map<number, Map<number, HeatTrade>>, now: number, from: number, out: Column[], lastPrice = new Map<number, number>()) {
  const covered = new Set<number>();
  const push = (time: number, price: number, bar?: HistoryBar) => {
    covered.add(time);
    out.push({ time, origin: buffer.index(price) - 512, data: new Float32Array(0) as unknown as Float32Array, trades: tradesBySec.get(time) ?? new Map(), price, gap: false, priceOnly: true, ...(bar ? { bar } : {}), ...(buffer.mixed ? { mixed: true } : {}) });
  };
  for (const b of bars) {
    if (b.start < from) continue;
    const secs = Math.max(1, Math.min(60, Math.ceil((now - b.start) / COLUMN_MS))); // the running minute ends now
    for (let s = 0; s < secs; s++) { const t = b.start + s * COLUMN_MS; push(t, lastPrice.get(t) ?? barPrice(b, s * 59 / Math.max(1, secs - 1)), b); }
  }
  // Trades outside candle coverage still get a column so bubbles show.
  for (const sec of tradesBySec.keys()) if (!covered.has(sec) && sec >= from) { const p = lastPrice.get(sec); if (p) push(sec, p); }
  out.sort((a, b) => a.time - b.time);
}

// Write every buffer to IndexedDB. Called on a 10 second interval by the Heatmap view.
export function persistHeatmaps() {
  for (const [k, entry] of entries) {
    if (!entry.calibrated) continue;
    // A picture that is not on screen does not change, so it is not written again and again.
    const cols = entry.buffer.columns, state = `${cols.length}:${cols.at(-1)?.time ?? 0}:${cols[0]?.time ?? 0}:${entry.buffer.bucket}`;
    if (entry.saved === state) continue;
    entry.saved = state;
    void saveHeatmapBuffer(k, entry.buffer.bucket, cols, true, entry.depthSpan);
  }
}

export function heatmapColumns(source: HeatSource, symbol: string): readonly Column[] {
  return entries.get(key(source, symbol))?.buffer.columns ?? [];
}
