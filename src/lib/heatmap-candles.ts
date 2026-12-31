// Browser-safe rules for the candles drawn over the heatmap: which interval fits the screen and how the
// heatmap's own columns (one per second, or recorded steps) become OHLC candles. No sockets, no canvas, no React.
import type { Column, HistoryBar } from './heatmap-data';

/** Candle times offered above the heatmap, in seconds: 1m to 4h. They have nothing to do with how much time is on screen. */
export const HEAT_CANDLE_SECS = [60, 300, 900, 1800, 3600, 14400] as const;
export const CANDLE_MIN_PX = 3; // thinner than this and a candle is not a candle any more
export const CANDLE_MAX_BODY = 17; // wide intervals keep a slim body so the heatmap stays visible beside it

/** `first`/`last` are the column indexes it covers, so it is drawn on the same grid as the heatmap cells. */
export type HeatCandle = { start: number; first: number; last: number; open: number; high: number; low: number; close: number };

export const candleLabel = (sec: number) => sec < 60 ? `${sec}s` : sec < 3600 ? `${sec / 60}m` : `${sec / 3600}h`;

/** The candle time that is drawn: the picked one wherever it has room, else the next one up that has. */
export function heatCandleSeconds(picked: number, colW: number, stepMs: number): number {
  const step = stepMs / 1000, pxPerSec = colW / step;
  return HEAT_CANDLE_SECS.find(s => s >= Math.max(picked, step) && s * pxPerSec >= CANDLE_MIN_PX) ?? HEAT_CANDLE_SECS[HEAT_CANDLE_SECS.length - 1]!;
}

/** OHLC from the per-second prices and the executed trade prices. Gaps and empty slots never invent a price. */
export function heatCandles(cols: readonly Column[], from: number, seconds: number): HeatCandle[] {
  const span = seconds * 1000, out: HeatCandle[] = [];
  let cur: HeatCandle | null = null, seen: HistoryBar | null = null;
  const add = (p: number) => {
    if (!cur) return;
    if (Number.isNaN(cur.open)) { cur.open = cur.high = cur.low = cur.close = p; return; }
    if (p > cur.high) cur.high = p;
    if (p < cur.low) cur.low = p;
    cur.close = p;
  };
  for (let i = Math.max(0, from); i < cols.length; i++) {
    const col = cols[i];
    if (!col || col.gap || col.empty || !Number.isFinite(col.price)) continue;
    const start = Math.floor(col.time / span) * span;
    if (!cur || cur.start !== start) { cur = { start, first: i, last: i, open: NaN, high: NaN, low: NaN, close: NaN }; out.push(cur); }
    cur.last = i;
    // A finished exchange minute brings its own open, high, low and close; the seconds inside it add nothing real.
    if (col.bar) { if (col.bar !== seen) { seen = col.bar; add(seen.open); add(seen.high); add(seen.low); add(seen.close); } if (col.priceOnly) continue; }
    if (col.pricePath?.length) { for (const p of col.pricePath) if (Number.isFinite(p)) add(p); }
    add(col.price);
    // Trades in a column have no order, so they only stretch the wick; open and close come from the prices.
    if (!col.mixed) for (const t of col.trades.values()) if (t.price !== undefined && Number.isFinite(t.price)) { cur.high = Math.max(cur.high, t.price); cur.low = Math.min(cur.low, t.price); }
  }
  return out;
}

/** Body width in px: most of the time it covers, never wider than CANDLE_MAX_BODY (the forming candle starts thin). */
export const candleBodyWidth = (px: number) => Math.max(3, Math.min(CANDLE_MAX_BODY, Math.round(px * .62)));

const WIDE_PX = 40;
/** Where a candle stands: in the middle of its time. A wide one (1h or 4h close up) stands in the middle of its part on screen,
 *  or the one still open, and one larger than the whole picture, would never be seen. */
export function candleCentre(start: number, wide: number, width: number): number {
  return wide <= WIDE_PX ? start + wide / 2 : (Math.max(0, start) + Math.min(width, start + wide)) / 2;
}
