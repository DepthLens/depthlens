// Browser-safe: puts the fills of one market order back together and keeps live totals per order size.
// An exchange prints one row per price level, so a single large order that eats ten levels looks like ten small trades.
// Fills with the same exchange, side and millisecond are treated as one order. That is an estimate: two traders
// hitting the same side in the same millisecond count as one.
import { clockOffset, type LivePrice, type TradeSource } from './live-price';
import { JOINED_EXCHANGES, joinsExchanges } from './heatmap-exchange';

export type TakerSide = 'Buy' | 'Sell';
export type Fill = { time: number; price: number; size: number; side: TakerSide; fills?: number };
/** `price` is the average paid; `levels` counts the price levels the order went through. */
export type TakerOrder = { time: number; side: TakerSide; price: number; first: number; last: number; quantity: number; notional: number; levels: number; fills: number };
/** An order that went through at least this many price levels is shown as a sweep. */
export const SWEEP_LEVELS = 10;
export const isSweep = (levels: number) => levels >= SWEEP_LEVELS;

export const startOrder = (f: Fill): TakerOrder => ({ time: f.time, side: f.side, price: f.price, first: f.price, last: f.price, quantity: f.size, notional: f.price * f.size, levels: 1, fills: f.fills ?? 1 });
export const sameOrder = (o: TakerOrder, f: Fill) => o.side === f.side && o.time === f.time;
export function extendOrder(o: TakerOrder, f: Fill) {
  o.quantity += f.size; o.notional += f.price * f.size; o.price = o.notional / o.quantity;
  if (f.price !== o.last) o.levels++;
  o.last = f.price; o.fills += f.fills ?? 1;
}
/** Order sizes (USD) that can be used as a border between small, medium and large orders. */
export const SIZE_STEPS = [1000, 2500, 5000, 10000, 25000, 50000, 100000, 250000, 500000, 1000000] as const;
export const sizeBucket = (notional: number) => { let i = 0; while (i < SIZE_STEPS.length && notional >= (SIZE_STEPS[i] ?? Infinity)) i++; return i; };
export type SizeUnit = 'USDT' | 'coin';
type MinuteBuckets = { quote: number[]; coin: number[] };
type Second = { buy: number; sell: number; orders: number };
/** `runStart` is where the current unbroken stretch of trades began; `broken` says that an earlier stretch ended.
 * `lead` (two exchanges read as one) holds one exchange's own last trades, for anything that compares prices. */
export type FlowStore = { lead?: Fill[]; since: number | null; runStart: number | null; last: number; broken: boolean; open: TakerOrder | null; minutes: Map<number, MinuteBuckets>; seconds: Map<number, Second>; recent: Fill[]; listeners: Set<() => void> };
const KEEP_MINUTES = 1440, KEEP_SECONDS = 3600, KEEP_RECENT_MS = 60000, MAX_RECENT = 20000, SILENCE_MS = 180000;
export const createFlowStore = (): FlowStore => ({ since: null, runStart: null, last: -Infinity, broken: false, open: null, minutes: new Map(), seconds: new Map(), recent: [], listeners: new Set() });
const minuteOf = (time: number) => Math.floor(time / 60000) * 60000;
const zeros = () => Array.from({ length: SIZE_STEPS.length + 1 }, () => 0);

function shift(store: FlowStore, o: TakerOrder, bucket: number, quote: number, coin: number) {
  const key = minuteOf(o.time);
  let m = store.minutes.get(key);
  if (!m) { m = { quote: zeros(), coin: zeros() }; store.minutes.set(key, m); while (store.minutes.size > KEEP_MINUTES) store.minutes.delete(store.minutes.keys().next().value as number); }
  const s = o.side === 'Buy' ? 1 : -1;
  m.quote[bucket] = (m.quote[bucket] ?? 0) + s * quote; m.coin[bucket] = (m.coin[bucket] ?? 0) + s * coin;
}
/** Time without trades from this exchange is a hole, not a quiet market: speeds only look at what came after it. */
export function breakRun(store: FlowStore) { if (store.runStart !== null) { store.runStart = null; store.broken = true; } }
/** Adds one fill. The open order moves up a size class as it grows, so totals are right at every moment. */
export function addFill(store: FlowStore, f: Fill) {
  if (!(f.price > 0) || !(f.size > 0) || !Number.isFinite(f.time)) return;
  store.since = store.since === null ? f.time : Math.min(store.since, f.time);
  if (f.time - store.last > SILENCE_MS) breakRun(store);
  store.runStart ??= f.time; store.last = Math.max(store.last, f.time);
  const sec = Math.floor(f.time / 1000), notional = f.price * f.size, grow = store.open !== null && sameOrder(store.open, f);
  if (grow && store.open) {
    const o = store.open, was = sizeBucket(o.notional), q = o.notional, c = o.quantity;
    extendOrder(o, f);
    const now = sizeBucket(o.notional);
    if (was === now) shift(store, o, now, notional, f.size);
    else { shift(store, o, was, -q, -c); shift(store, o, now, o.notional, o.quantity); }
  } else { store.open = startOrder(f); shift(store, store.open, sizeBucket(notional), notional, f.size); }
  let s = store.seconds.get(sec);
  if (!s) { s = { buy: 0, sell: 0, orders: 0 }; store.seconds.set(sec, s); if (store.seconds.size > KEEP_SECONDS + 60) for (const k of store.seconds.keys()) { if (k < sec - KEEP_SECONDS) store.seconds.delete(k); else break; } }
  if (f.side === 'Buy') s.buy += notional; else s.sell += notional;
  if (!grow) s.orders++;
  store.recent.push(f);
  // Trim in blocks so a busy market does not shift the array on every trade.
  if (store.recent.length > MAX_RECENT || (store.recent.length % 500 === 0 && (store.recent[0]?.time ?? 0) < f.time - KEEP_RECENT_MS)) {
    let i = Math.max(0, store.recent.length - MAX_RECENT + 2000);
    if (store.recent.length <= MAX_RECENT) i = 0;
    while (i < store.recent.length && (store.recent[i]?.time ?? 0) < f.time - KEEP_RECENT_MS) i++;
    store.recent.splice(0, i);
  }
}
export type SizeDelta = { time: number; small: number; mid: number; large: number };
/** Delta per candle split by order size: small below `smallMax`, large from `largeMin`. */
export function sizeDeltas(store: FlowStore, minutes: number, smallMax: number, largeMin: number, unit: SizeUnit = 'USDT'): SizeDelta[] {
  const span = minutes * 60000, out = new Map<number, SizeDelta>();
  for (const [t, m] of [...store.minutes].sort((a, b) => a[0] - b[0])) {
    const time = Math.floor(t / span) * span;
    let r = out.get(time); if (!r) { r = { time, small: 0, mid: 0, large: 0 }; out.set(time, r); }
    const list = unit === 'USDT' ? m.quote : m.coin;
    for (let i = 0; i < list.length; i++) {
      const from = i === 0 ? 0 : SIZE_STEPS[i - 1] ?? 0, v = list[i] ?? 0;
      if (from >= largeMin) r.large += v; else if (from < smallMax) r.small += v; else r.mid += v;
    }
  }
  return [...out.values()];
}
export type FlowSpeed = { buy: number; sell: number; orders: number; buyShare: number | null; pace: number | null; rank: number | null; ready: boolean };
/** Traded per second over the last `windowSec`, and how that compares with this coin's own last hour.
 * `pace` is a multiple of the median window, `rank` the share of windows that were quieter. Both need 10 minutes of data. */
export function flowSpeed(store: FlowStore, now: number, windowSec = 10): FlowSpeed {
  const end = Math.floor(now / 1000), sum = (from: number, to: number) => { let buy = 0, sell = 0, orders = 0; for (let s = from; s < to; s++) { const v = store.seconds.get(s); if (v) { buy += v.buy; sell += v.sell; orders += v.orders; } } return { buy, sell, orders }; };
  const cur = sum(end - windowSec + 1, end + 1), total = cur.buy + cur.sell;
  const base = { buy: cur.buy / windowSec, sell: cur.sell / windowSec, orders: cur.orders / windowSec, buyShare: total > 0 ? cur.buy / total : null };
  const start = store.runStart === null ? end : Math.max(end - KEEP_SECONDS, Math.ceil(store.runStart / 1000));
  if (end - start < 600) return { ...base, pace: null, rank: null, ready: false };
  const past: number[] = [];
  for (let s = end - windowSec + 1 - windowSec; s >= start; s -= windowSec) { const w = sum(s, s + windowSec); past.push(w.buy + w.sell); }
  past.sort((a, b) => a - b);
  const median = past[Math.floor(past.length / 2)] ?? 0;
  return { ...base, pace: median > 0 ? total / median : null, rank: past.length ? past.filter(v => v < total).length / past.length : null, ready: true };
}

/** Heavy one-sided trading that did not move price its way over the last `windowSec`: someone is taking the other side. */
export function absorbed(store: FlowStore, now: number, windowSec = 30): TakerSide | null {
  const f = flowSpeed(store, now, windowSec);
  if (!f.ready || f.rank === null || f.rank < .9 || f.buyShare === null || Math.abs(f.buyShare - .5) < .15) return null;
  const from = (Math.floor(now / 1000) - windowSec + 1) * 1000, fills = (store.lead ?? store.recent).filter(x => x.time >= from);
  const a = fills[0], b = fills.at(-1);
  if (!a || !b) return null;
  const move = b.price - a.price;
  return f.buyShare > .5 ? (move <= 0 ? 'Buy' : null) : move >= 0 ? 'Sell' : null;
}

const add = (x: readonly number[], y: readonly number[]) => x.map((v, i) => v + (y[i] ?? 0));
const byTime = (a: readonly Fill[], b: readonly Fill[]) => {
  const out: Fill[] = []; let i = 0, j = 0;
  while (i < a.length || j < b.length) { const x = a[i], y = b[j]; if (x && (!y || x.time <= y.time)) { out.push(x); i++; } else if (y) { out.push(y); j++; } }
  return out;
};
/** Two exchanges' trades read as one, without copying them into a third store: orders are put together per exchange first,
 * then the totals add up. Sizes per minute start where both are there. An exchange that has been silent for three minutes
 * no longer holds the speed back; the other one goes on alone. */
export function joinFlows(a: FlowStore, b: FlowStore, now = Date.now()): FlowStore {
  if (a.since === null) return b;
  if (b.since === null) return a;
  const since = Math.max(a.since, b.since), quiet = (s: FlowStore) => now - s.last > SILENCE_MS;
  const minutes = new Map<number, MinuteBuckets>(), seconds = new Map<number, Second>(a.seconds);
  for (const s of [a, b]) for (const [t, m] of s.minutes) { if (t < minuteOf(since)) continue; const o = minutes.get(t); minutes.set(t, o ? { quote: add(o.quote, m.quote), coin: add(o.coin, m.coin) } : m); }
  for (const [t, s] of b.seconds) { const o = seconds.get(t); seconds.set(t, o ? { buy: o.buy + s.buy, sell: o.sell + s.sell, orders: o.orders + s.orders } : s); }
  const runs = quiet(a) !== quiet(b) ? [quiet(a) ? b.runStart : a.runStart] : [a.runStart, b.runStart];
  const runStart = runs.some(r => r === null) ? null : Math.max(...runs as number[]);
  let recent: Fill[] | null = null;
  return { since, runStart, last: Math.max(a.last, b.last), broken: a.broken || b.broken, open: null, minutes, seconds, get recent() { return recent ??= byTime(a.recent, b.recent); }, lead: quiet(a) && !quiet(b) ? b.recent : a.recent, listeners: new Set() };
}

const stores = new Map<string, FlowStore>();
const latest = new Map<string, TradeSource>();
/** Stores that are filling now: one exchange, or both on gold. */
const active = new Set<FlowStore>();
let activeSymbol = '';
const stopRuns = () => { for (const s of active) breakRun(s); active.clear(); };
/** The trades of a coin as the tools read them: both exchanges together on gold, else the exchange asked for. */
export const flowOf = (source: TradeSource, symbol: string, now = Date.now()) => joinsExchanges(symbol) ? joinFlows(flowStore('binance', symbol), flowStore('bybit', symbol), now) : flowStore(source, symbol);
/** The store the shown trades of a coin are going into right now, whichever exchange that is. */
export const latestFlow = (symbol: string) => { const source = latest.get(symbol); return source ? flowOf(source, symbol) : null; };
/** Exchange time now for the coin's shown trades, so a wrong computer clock does not empty the last seconds. */
export const flowNow = (symbol: string) => { const source = latest.get(symbol); return Date.now() + (source ? clockOffset(source) : 0); };
export function flowStore(source: TradeSource, symbol: string): FlowStore {
  const key = `${source}:${symbol}`;
  let s = stores.get(key); if (!s) { s = createFlowStore(); stores.set(key, s); }
  return s;
}
export function addFlowTrade(symbol: string, t: LivePrice) {
  if (t.source !== 'trade' || !t.exchange || !t.side || t.size === undefined) { if (t.source !== 'trade') stopRuns(); return; }
  const store = flowStore(t.exchange, symbol);
  // Another coin or another exchange leaves a hole in what was filling; on gold the two exchanges fill side by side.
  if (activeSymbol !== symbol || (!active.has(store) && !joinsExchanges(symbol))) stopRuns();
  activeSymbol = symbol; active.add(store);
  latest.set(symbol, t.exchange);
  addFill(store, { time: t.time, price: t.price, size: t.size, side: t.side, fills: t.tradeCount ?? 1 });
  for (const fn of store.listeners) fn();
}
export function subscribeFlow(source: TradeSource, symbol: string, fn: () => void) { const list = (joinsExchanges(symbol) ? JOINED_EXCHANGES : [source]).map(x => flowStore(x, symbol)); for (const s of list) s.listeners.add(fn); return () => { for (const s of list) s.listeners.delete(fn); }; }
