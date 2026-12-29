// Browser-safe rules for the heatmap's exchange choice on gold: Binance, Bybit, or both books and trades in one picture.
// "Both" never shifts a price: every order and trade stays at the price it has on its own exchange, and only rows that
// share a price add up. The price line, the candles and the price tag follow Binance there. No sockets, no canvas.
import type { TradeSource } from './live-price';
import type { HistoryBar } from './heatmap-data';
import type { RecordedSnapshot } from './heatmap-recorded';

export type HeatExchange = TradeSource | 'both';
export const HEAT_EXCHANGES = ['binance', 'bybit', 'both'] as const satisfies readonly HeatExchange[];
export const HEAT_EXCHANGE_LABEL: Record<HeatExchange, string> = { binance: 'Binance', bybit: 'Bybit', both: 'Both' };
export const HEAT_EXCHANGE_KEY = 'depthlens.heatmap-exchange.v1';
/** Gold is the only pair with a choice; every other pair keeps the exchange the live price picked. */
export const hasExchangeChoice = (symbol: string) => symbol === 'XAUUSDT';
export const restoreHeatExchange = (raw: string | null): HeatExchange => HEAT_EXCHANGES.find(x => x === raw) ?? 'binance';
export const exchangesOf = (choice: HeatExchange): readonly TradeSource[] => choice === 'both' ? ['binance', 'bybit'] : [choice];
/** The exchange whose price the picture follows. */
export const priceExchange = (choice: HeatExchange): TradeSource => choice === 'bybit' ? 'bybit' : 'binance';

/** One of two books missing for a moment is a gap; only after this long is the other one shown alone. Longer than the
 *  ten seconds a "pulled" order is judged over, so half a picture never reads as orders being taken away. */
export const ALONE_AFTER_MS = 12000;

/** Prices where the nearest `levels` orders on each side end. */
export function bookEdges(bids: Iterable<number>, asks: Iterable<number>, levels = 1000): { lo: number; hi: number } | null {
  const b = [...bids].sort((x, y) => y - x), a = [...asks].sort((x, y) => x - y);
  const lo = b[Math.min(b.length, levels) - 1], hi = a[Math.min(a.length, levels) - 1];
  return lo === undefined || hi === undefined ? null : { lo, hi };
}

/** What the picture holds right now, in one short line beside the choice. `ready` = exchanges whose book is in sync. */
export function exchangeNote(choice: HeatExchange, ready: readonly TradeSource[], alone: boolean, gap: number | null): string {
  const missing = exchangesOf(choice).filter(x => !ready.includes(x));
  if (missing.length) return alone && ready.length ? `${HEAT_EXCHANGE_LABEL[missing[0]!]} not connected, only ${HEAT_EXCHANGE_LABEL[ready[0]!]} shown` : `Connecting to ${missing.map(x => HEAT_EXCHANGE_LABEL[x]).join(' and ')}…`;
  if (choice !== 'both' || gap === null || !Number.isFinite(gap)) return '';
  return Math.abs(gap) < .005 ? 'Same price on both' : `Bybit ${Math.abs(gap).toFixed(2)} ${gap > 0 ? 'higher' : 'lower'}`;
}

/** Which recordings a view can use: "Both" falls back to the Binance recording while there is none for Bybit. */
export function recordedFor(choice: HeatExchange, recorded: readonly TradeSource[]): readonly TradeSource[] {
  return exchangesOf(choice).filter(x => recorded.includes(x));
}

/** Two exchanges' candles of the same minutes: price from the first, volume from both. */
export function joinBars(price: readonly HistoryBar[], other: readonly HistoryBar[]): HistoryBar[] {
  const by = new Map(other.map(b => [b.start, b])), bought = (b: HistoryBar) => b.buy ?? (b.close >= b.open ? b.volume : 0);
  return price.map(b => { const o = by.get(b.start); return o ? { ...b, volume: b.volume + o.volume, buy: bought(b) + bought(o) } : b; });
}

const hasBook = (s: RecordedSnapshot) => s.bids.length > 0 || s.asks.length > 0;
/** One recorded moment of both exchanges on one price grid. Without both books it keeps the price and trades and no book. */
export function joinSnapshot(a: RecordedSnapshot, b: RecordedSnapshot | undefined): RecordedSnapshot {
  const trade_levels = b ? [...(a.trade_levels ?? []), ...(b.trade_levels ?? [])] : a.trade_levels;
  const out: RecordedSnapshot = { ...a, source: 'both', bids: [], asks: [], ...(trade_levels ? { trade_levels } : {}) };
  if (!b || !hasBook(a) || !hasBook(b) || Math.abs(a.step - b.step) > 1e-9) return out;
  const shift = Math.round((b.base - a.base) / a.step), lo = Math.min(0, shift);
  if (Math.abs(b.base - a.base - shift * a.step) > a.step / 100) return out;
  const size = Math.max(a.bids.length, a.asks.length, shift + b.bids.length, shift + b.asks.length) - lo;
  const add = (x: readonly number[], y: readonly number[]) => { const r = new Array<number>(size).fill(0); x.forEach((v, i) => { r[i - lo]! += v; }); y.forEach((v, i) => { r[i + shift - lo]! += v; }); return r; };
  return { ...out, base: a.base + lo * a.step, bids: add(a.bids, b.bids), asks: add(a.asks, b.asks) };
}

const joined = new WeakMap<readonly RecordedSnapshot[], { other: readonly RecordedSnapshot[]; rows: RecordedSnapshot[] }>();
/** Recorded rows of both exchanges, matched by time. The same two lists always give the same result object. */
export function joinRecorded(price: readonly RecordedSnapshot[], other: readonly RecordedSnapshot[]): RecordedSnapshot[] {
  const hit = joined.get(price);
  if (hit && hit.other === other) return hit.rows;
  const by = new Map(other.map(r => [Date.parse(r.ts), r])), rows = price.map(r => joinSnapshot(r, by.get(Date.parse(r.ts))));
  joined.set(price, { other, rows });
  return rows;
}
