// Browser-safe rules for gold's one picture made of two order books: Binance and Bybit run together behind the heatmap.
// Nothing on screen names them. No price is ever shifted: every order and trade stays at the price it has on its own
// exchange, and only rows that share a price add up. The price line, the candles and the price tag follow Binance, or
// Bybit while Binance is away. An exchange that is missing drops out of the picture; the other one goes on. No sockets, no canvas.
import type { TradeSource } from './live-price';
import type { HistoryBar } from './heatmap-data';
import type { RecordedSnapshot } from './heatmap-recorded';
import { NOTHING_SAVED, coverOf } from './heatmap-saved';

export const JOINED_EXCHANGES: readonly TradeSource[] = ['binance', 'bybit'];
/** Gold is the only pair shown from both exchanges; every other pair keeps the exchange the live price picked. */
export const joinsExchanges = (symbol: string) => symbol === 'XAUUSDT';

/** Gold's recording keeps trades per 0.10 USD, so nothing built from it can have finer rows. */
export const RECORDED_LEVEL = .1;
export const recordedLevelTicks = (symbol: string, tick: number) => joinsExchanges(symbol) ? Math.max(1, Math.round(RECORDED_LEVEL / tick)) : 1;

/** How long the newest recorded part is good for: live trades continue from its end, so it only needs reading again often
 *  until the live trades reach back to it. Keeps the reads small, because gold's recording shares a small database. */
export const openPageMs = (symbol: string, tailStart: number | null, page: { to: number; cutoff: number | null }, now = Date.now()) => joinsExchanges(symbol) && page.to > now && tailStart !== null && page.cutoff !== null && tailStart <= page.cutoff ? 120000 : 20000;

/** One of two books missing for a moment is a gap; only after this long is the other one shown alone. Longer than the
 *  ten seconds a "pulled" order is judged over, so half a picture never reads as orders being taken away. */
export const ALONE_AFTER_MS = 12000;

/** Two exchanges' candles of the same minutes: price from the first, volume from both. A minute only one of them has is kept. */
export function joinBars(price: readonly HistoryBar[], other: readonly HistoryBar[]): HistoryBar[] {
  const by = new Map(other.map(b => [b.start, b])), bought = (b: HistoryBar) => b.buy ?? (b.close >= b.open ? b.volume : 0);
  const out = price.map(b => { const o = by.get(b.start); by.delete(b.start); return o ? { ...b, volume: b.volume + o.volume, buy: bought(b) + bought(o) } : b; });
  return by.size ? [...out, ...by.values()].sort((a, b) => a.start - b.start) : out;
}

const hasBook = (s: RecordedSnapshot) => s.bids.length > 0 || s.asks.length > 0;
/** One recorded moment of both exchanges on one price grid. A moment only one of them has a book for shows that book. */
export function joinSnapshot(a: RecordedSnapshot, b: RecordedSnapshot | undefined): RecordedSnapshot {
  const trade_levels = b ? [...(a.trade_levels ?? []), ...(b.trade_levels ?? [])] : a.trade_levels;
  const out: RecordedSnapshot = { ...a, source: 'both', ...(trade_levels ? { trade_levels } : {}) };
  // Each book was saved only so far from the price, and one can be missing for a moment: `cover` says who was looked at where.
  if (!b || !hasBook(b)) return hasBook(a) ? { ...out, cover: [coverOf(a), NOTHING_SAVED] } : out;
  if (!hasBook(a)) return { ...out, step: b.step, base: b.base, bids: b.bids, asks: b.asks, cover: [NOTHING_SAVED, coverOf(b)] };
  // Rows of another size or between the first one's rows can't be added up: the first book stands alone.
  if (Math.abs(a.step - b.step) > 1e-9) return { ...out, cover: [coverOf(a)] };
  const shift = Math.round((b.base - a.base) / a.step), lo = Math.min(0, shift);
  if (Math.abs(b.base - a.base - shift * a.step) > a.step / 100) return { ...out, cover: [coverOf(a)] };
  const size = Math.max(a.bids.length, a.asks.length, shift + b.bids.length, shift + b.asks.length) - lo;
  const add = (x: readonly number[], y: readonly number[]) => { const r = new Array<number>(size).fill(0); x.forEach((v, i) => { r[i - lo]! += v; }); y.forEach((v, i) => { r[i + shift - lo]! += v; }); return r; };
  return { ...out, base: a.base + lo * a.step, bids: add(a.bids, b.bids), asks: add(a.asks, b.asks), cover: [coverOf(a), coverOf(b)] };
}

const joined = new WeakMap<readonly RecordedSnapshot[], { other: readonly RecordedSnapshot[]; rows: RecordedSnapshot[] }>();
/** Recorded rows of both exchanges, matched by time; a time only one of them has is kept. The same two lists always give the same result object. */
export function joinRecorded(price: readonly RecordedSnapshot[], other: readonly RecordedSnapshot[]): RecordedSnapshot[] {
  const hit = joined.get(price);
  if (hit && hit.other === other) return hit.rows;
  const by = new Map(other.map(r => [Date.parse(r.ts), r]));
  const rows = price.map(r => { const t = Date.parse(r.ts), pair = by.get(t); by.delete(t); return joinSnapshot(r, pair); });
  if (by.size) { for (const r of by.values()) rows.push({ ...r, source: 'both', ...(hasBook(r) ? { cover: [NOTHING_SAVED, coverOf(r)] } : {}) }); rows.sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts)); }
  joined.set(price, { other, rows });
  return rows;
}

type Levels = ReadonlyMap<number, number>;
/** Two order books as one: every order stays at its own price, and sizes at the same price add up. */
export function joinLevels(a: Levels, b: Levels): Map<number, number> {
  const out = new Map(a);
  for (const [price, size] of b) out.set(price, (out.get(price) ?? 0) + size);
  return out;
}
/** Which of gold's two books a ladder shows. Prices follow Binance, or Bybit once Binance has been away for `ALONE_AFTER_MS`;
 *  a book that isn't in sync is left out, so half a book never adds to the sizes. */
export function pickBooks(binance: boolean, bybit: boolean, binanceAt: number, now: number): { lead: TradeSource; shown: readonly TradeSource[]; synced: boolean } {
  if (binance) return { lead: 'binance', shown: bybit ? JOINED_EXCHANGES : ['binance'], synced: true };
  if (bybit && now - binanceAt > ALONE_AFTER_MS) return { lead: 'bybit', shown: ['bybit'], synced: true };
  return { lead: 'binance', shown: ['binance'], synced: false };
}
