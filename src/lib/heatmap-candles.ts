// Browser-safe rules for the candles drawn over the heatmap: which interval fits the screen and how the
// heatmap's own columns (one per second, or recorded steps) become OHLC candles. No sockets, no canvas, no React.
import type { Column, HistoryBar } from './heatmap-data';

/** Intervals offered in Edit, in seconds. 0 = Auto (the smallest one that still has room for a body). */
export const HEAT_CANDLE_SECS = [0, 5, 15, 30, 60, 300] as const;
const STEPS = [5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14400];
export const CANDLE_MIN_PX = 13; // narrower than this and neighbouring bodies touch
export const CANDLE_MAX_BODY = 17; // wide intervals keep a slim body so the heatmap stays visible beside it
const MIN_COLS = 3; // a candle needs a few columns for a real open, high, low and close

/** `first`/`last` are the column indexes it covers, so it is drawn on the same grid as the heatmap cells. */
export type HeatCandle = { start: number; first: number; last: number; open: number; high: number; low: number; close: number };

export const candleLabel = (sec: number) => sec <= 0 ? 'Auto' : sec < 60 ? `${sec}s` : sec < 3600 ? `${sec / 60}m` : `${sec / 3600}h`;

/** The interval actually drawn: the picked one, or the next one up that the zoom and the data can carry. */
export function candleSeconds(picked: number, colW: number, stepMs: number): number {
  const pxPerSec = colW / (stepMs / 1000), minData = stepMs / 1000 * MIN_COLS;
  const fits = (s: number) => s >= minData && s * pxPerSec >= (picked > 0 ? 4 : CANDLE_MIN_PX);
  if (picked > 0 && fits(picked)) return picked;
  return STEPS.find(s => s >= picked && fits(s)) ?? STEPS[STEPS.length - 1]!;
}

/** Auto keeps a candle about as wide as a chart's own; while exchange minutes are on screen nothing shorter than a minute is real. */
export const CANDLE_PITCH_PX = 8;
export function heatCandleSeconds(picked: number, colW: number, stepMs: number, history: boolean): number {
  const pxPerSec = colW / (stepMs / 1000), least = Math.max(stepMs / 1000 * MIN_COLS, history ? 60 : 0);
  const room = picked > 0 ? 3 : CANDLE_PITCH_PX;
  return STEPS.find(s => s >= Math.max(picked, least) && s * pxPerSec >= room) ?? STEPS[STEPS.length - 1]!;
}

/** While the wheel zooms, a candle keeps its time and only gets wider or narrower, until it is too thin to read or finer ones fit well. */
export function heldCandleSeconds(held: number, wanted: number, colW: number, stepMs: number, history: boolean): number {
  const wide = held * colW / (stepMs / 1000), least = Math.max(stepMs / 1000 * MIN_COLS, history ? 60 : 0);
  return held >= Math.max(1, least) && wide >= 5 && wide <= 40 ? held : wanted;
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
