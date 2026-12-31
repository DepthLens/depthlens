// Browser-safe rules for the professional heatmap: colour scaling, ladder/profile rows,
// lower-panel series (volume, CVD, imbalance) and saved settings. No sockets, no React.
import { percentile, type Column } from './heatmap-data';
import { HEAT_CANDLE_SECS } from './heatmap-candles';

export type ProSettings = {
  look: number; contrast: number; soft: boolean; candles: boolean; candleSec: number;
  lowCut: number; highCut: number; minRow: number; restSec: number; autoFit: boolean;
  ladder: boolean; svp: boolean; tape: boolean; tapeMin: number; tapeBig: number;
  volume: boolean; cvd: boolean; imbalance: boolean; panelH: number; cvdSession: boolean; imbPct: number;
  pulled: boolean; iceberg: boolean; absorption: boolean; bubbleText: number; bubbleScale: number;
};
/** Raised when the heatmap's standard look changes, so a browser that saved the older look gets the new one once. */
export const HEATMAP_LOOK = 5;
export const DEFAULT_PRO: ProSettings = {
  look: HEATMAP_LOOK, contrast: 1, soft: false, candles: true, candleSec: 60,
  lowCut: 5, highCut: 97, minRow: 0, restSec: 0, autoFit: true,
  ladder: true, svp: true, tape: false, tapeMin: 0, tapeBig: 100000,
  volume: true, cvd: false, imbalance: false, panelH: 150, cvdSession: true, imbPct: 0.1,
  pulled: false, iceberg: false, absorption: false, bubbleText: 250000, bubbleScale: 1,
};
/** How far the trader can shrink or grow the trade bubbles; 1 is the standard size. */
export const BUBBLE_SCALE = { min: .5, max: 2, step: .1 } as const;
const LOOK_KEYS = ['contrast', 'candles', 'candleSec', 'ladder', 'volume'] as const;
/** Settings the Edit menu no longer offers (Dec 31): they always have their standard value, so a filter somebody once set can't
 *  stay on with no way to switch it off. To bring one back, take it off this list and put its row back in the menu. */
export const FIXED_KEYS = [
  'soft', 'lowCut', 'highCut', 'minRow', 'restSec', 'autoFit', 'svp', 'tapeMin', 'tapeBig', 'cvd', 'imbalance', 'cvdSession', 'imbPct',
  'pulled', 'iceberg', 'absorption', 'bubbleText',
] as const satisfies readonly (keyof ProSettings)[];
export const HEATMAP_PRO_KEY = 'depthlens.heatmap.pro';
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export function restoreProSettings(raw: string | null): ProSettings {
  try {
    const v = raw ? JSON.parse(raw) as Partial<ProSettings> : {};
    const out = { ...DEFAULT_PRO };
    for (const k of Object.keys(DEFAULT_PRO) as (keyof ProSettings)[]) {
      const d = DEFAULT_PRO[k], x = v[k];
      if (typeof x === typeof d && (typeof x !== 'number' || Number.isFinite(x))) (out as Record<string, unknown>)[k] = x;
    }
    // Contrast has been the trader's own since look 3; the rest starts again once with the new standard.
    if (v.look !== HEATMAP_LOOK) for (const k of LOOK_KEYS) if (k !== 'contrast' || (v.look !== 3 && v.look !== 4)) (out as Record<string, unknown>)[k] = DEFAULT_PRO[k];
    for (const k of FIXED_KEYS) (out as Record<string, unknown>)[k] = DEFAULT_PRO[k];
    out.look = HEATMAP_LOOK;
    if (!(HEAT_CANDLE_SECS as readonly number[]).includes(out.candleSec)) out.candleSec = DEFAULT_PRO.candleSec;
    out.contrast = clamp(out.contrast, 0.2, 3); out.bubbleScale = clamp(out.bubbleScale, BUBBLE_SCALE.min, BUBBLE_SCALE.max);
    out.panelH = clamp(out.panelH, 60, 400);
    return out;
  } catch { return { ...DEFAULT_PRO }; }
}

// Percentile scale: lower/upper cut-offs of visible sizes, so a few huge orders never darken the rest.
export function scaleRange(values: number[], lowCut: number, highCut: number): { lo: number; hi: number } {
  if (!values.length) return { lo: 0, hi: 1 };
  const lo = percentile(values, Math.max(0.0001, lowCut)), hi = Math.max(lo * 1.0001 + 1e-9, percentile(values, highCut));
  return { lo, hi };
}
// 0..1 colour position on a logarithmic scale: the login page's drawing only.
const LOG_GAMMA = 2.4;
export function scalePos(value: number, lo: number, hi: number, contrast: number): number {
  if (!(value > 0)) return 0;
  const t = clamp((Math.log1p(value) - Math.log1p(lo)) / Math.max(1e-9, Math.log1p(hi) - Math.log1p(lo)), 0, 1);
  return Math.pow(t, LOG_GAMMA / clamp(contrast, 0.2, 3));
}
/** 0..1 colour position on the heatmap: in step with the size itself, so an order half as large as the largest sits half way
 * and ordinary depth stays dark. (A logarithmic scale lifts every ordinary row towards yellow and hides where the large ones are.) */
export const heatPos = (value: number, lo: number, hi: number): number => value > lo ? Math.min(1, (value - lo) / Math.max(1e-9, hi - lo)) : 0;
/** Where the usual resting row sits on the scale: at the edge between black and blue. */
export const USUAL_POS = .012;
/** In a book of many like-sized orders the usual row sits well up in the blue and the whole picture is one flat blue. Given
 *  the usual row's own position, this brings it down to the edge of black and the sizes near it along, for live rows and for
 *  saved ones, which hold several orders together and would otherwise come out brighter than live. Orders from four times the
 *  usual (at least .4 of the way up) stay where they are, and a larger order never looks smaller. */
export function heldPos(usual = 0): (at: number) => number {
  if (!(usual > USUAL_POS)) return at => at;
  const top = clamp(usual * 4, .4, 1), bend = Math.log(USUAL_POS / top) / Math.log(Math.min(usual, top * .8) / top);
  return at => at > 0 && at < top ? top * (at / top) ** bend : at;
}

// The colour range is read from the order book on screen, so there is none until a book has arrived: the hour of price
// history before it has no order sizes, and a range set from nothing (0 to 1 USDT) would paint every real order as the largest.
export type BookScale = { /** How long a stretch of recorded books lift and usual were measured on. */ span?: number; lo: number; hi: number; /** How much stronger recorded rows are drawn, see recordedLift. */ lift: number; /** Where the usual recorded row and the usual live one sit on the scale, see heldPos. */ usual?: number; liveUsual?: number; at: number; books: number; /** Read from a live book, and whether recorded rows were measured against it. */ live?: boolean; joined?: boolean };
/** The largest rows start at this many times the usual one, so a book of nearly equal rows stays blue. */
export const USUAL_TO_LARGEST = 3;
export const SCALE_EVERY_MS = 5000, SCALE_EARLY_MS = 1000, SCALE_EARLY_BOOKS = 12, SCALE_SAMPLES = 48;
const hasBook = (c: Column) => !c.gap && !c.priceOnly && !c.empty && c.data.length > 0;
/** Resting sizes in `rows` rows of `g` buckets down from `topIdx`, from at most SCALE_SAMPLES columns evenly spread back from
 *  the newest one. A row counts whole, or with `cell` as the largest `cell` buckets side by side in it (a recorded one: their
 *  share of the saved row). */
export function bookSizes(cols: readonly Column[], rows: number, topIdx: number | ((c: Column) => number), g: number, cell = 0): { values: number[]; books: number; recorded: number[]; /** With `cell`: every live row by itself. */ single: number[] } {
  const book = cols.filter(hasBook), values: number[] = [], recorded: number[] = [], single: number[] = [];
  // Few columns are read in full; with many, every second row of each (odd and even in turn) is plenty.
  const skip = book.length < 8 ? 1 : 2;
  // Live and recorded books are each read evenly: in a day's view the few live ones would otherwise hang on two or three.
  const picked = [book.filter(c => !c.rowStep), book.filter(c => c.rowStep)].flatMap(part => { const step = Math.max(1, Math.floor(part.length / SCALE_SAMPLES)); return part.filter((_, i) => (part.length - 1 - i) % step === 0).reverse(); });
  for (let n = 0; n < picked.length; n++) {
    const { data, origin, rowStep } = picked[n]!, top = typeof topIdx === 'number' ? topIdx : topIdx(picked[n]!);
    for (let r = skip > 1 ? n % 2 : 0; r < rows; r += skip) {
      let sum = 0, most = 0; const from = top - r * g - origin;
      for (let k = 0; k < g; k++) { const one = data[from - k] ?? 0; sum += one; if (cell > 0 && one > 0 && !rowStep) single.push(one); if (cell > 0 && ((k + 1) % cell === 0 || k === g - 1)) { if (sum > most) most = sum; sum = 0; } }
      if (cell > 0) sum = most;
      if (sum > 0) (rowStep ? recorded : values).push(sum);
    }
  }
  return { values, books: book.length, recorded, single };
}
/** What the colour range is measured on: the live book second by second as it came in, never as the few averaged columns a
 *  long window leaves of it, so zooming time changes no colour. Of the picture itself only the saved books count. */
export const scaleColumns = (shown: readonly Column[], live: readonly Column[]): Column[] => {
  const own = live.filter(c => hasBook(c) && !c.rowStep);
  return own.length ? [...shown.filter(c => c.rowStep), ...own] : [...shown];
};
/** Is it time to read the sizes again? At once while there is no range, every second while the book is new or recorded rows
 *  have come in that were not measured against it yet, then every five. */
export const scaleDue = (scale: BookScale | null, now: number, history = false) => !scale || now - scale.at >= (scale.books < SCALE_EARLY_BOOKS || (history && scale.live && !scale.joined) ? SCALE_EARLY_MS : SCALE_EVERY_MS);
/** The colour range for the rows given. With no sizes in them the last range stays; null until the first book. */
export function bookScale(last: BookScale | null, cols: readonly Column[], rows: number, topIdx: number | ((c: Column) => number), g: number, lowCut: number, highCut: number, now: number, cell = 0): BookScale | null {
  const saved = cols.filter(c => c.rowStep), span = saved.length ? saved[saved.length - 1]!.time - saved[0]!.time : 0;
  const { values: fine, books, recorded, single } = bookSizes(cols, rows, topIdx, g, cell), values = fine.length ? fine : recorded;
  if (!values.length) return last && { ...last, at: now, books };
  // Back in time there are only recorded rows: they keep the live book's range, and the strength they had beside it, so an
  // order looks the same scrolled back as it did live and the legend doesn't change.
  if (!fine.length && last?.live && last.joined) return { ...last, at: now, books };
  const { hi } = scaleRange(values, lowCut, highCut), { lo } = scaleRange(single.length ? single : values, lowCut, highCut);
  // Rows of nearly one size have no largest order: they sit in the calm part, not at red.
  const top = (v: number[], high: number) => Math.max(high, percentile(v, 50) * USUAL_TO_LARGEST);
  const against = fine.length ? top(fine, hi) : last?.live ? last.hi : 0;
  const lift = against && recorded.length ? against / top(recorded, scaleRange(recorded, lowCut, highCut).hi) : 1;
  if (!fine.length && last?.live) return { ...last, lift, at: now, books };
  const most = top(values, hi), at50 = (v: number[], by: number, before = 0) => v.length ? heatPos(percentile(v, 50) * by, lo, most) : before;
  const usual = at50(recorded, clamp(lift, 1, Math.max(1, g / Math.max(1, cell))), last?.usual), liveUsual = at50(single.length ? single : fine, 1, last?.liveUsual);
  return { lo, hi: most, lift, usual, liveUsual, at: now, books, live: fine.length > 0, joined: fine.length > 0 && recorded.length > 0, span };
}
/** The terminal's range is read this many buckets either side of each moment's own price, never from the rows on screen: an
 *  order keeps its colour, and the legend its numbers, however far the price is zoomed or moved. */
export const SCALE_REACH = 100;
/** Prices are measured in rows as tall as the recorder's own (this many buckets), a live one by the largest order in it. A
 *  row on screen shows its largest order too, so counting every single bucket instead would make several times as many
 *  rows red as were meant to be. */
export const SCALE_UNIT = 5;
/** A new reading replaces the range in use only when it differs by more than this factor. */
export const SCALE_STEADY = 1.25;
export function priceScale(last: BookScale | null, cols: readonly Column[], g: number, lowCut: number, highCut: number, now: number): BookScale | null {
  const units = Math.ceil(SCALE_REACH / SCALE_UNIT);
  const next = bookScale(last, cols, units * 2, c => Math.floor(c.origin + c.data.length / 2) + units * SCALE_UNIT - 1, SCALE_UNIT, lowCut, highCut, now, g);
  if (!last || !next || last.books < SCALE_EARLY_BOOKS) return next;
  // Zoomed in, the few saved rows left on screen say little about the whole: what a longer stretch showed stays in use.
  if (last.joined && (next.span ?? 0) < (last.span ?? 0) * .9) { next.lift = last.lift; next.usual = last.usual ?? 0; next.span = last.span ?? 0; next.joined = true; }
  // Small changes from one reading to the next (or from a longer window) are not worth a new colour for every order.
  const steady = (a: number, b: number) => a / b < SCALE_STEADY && b / a < SCALE_STEADY;
  return { ...next, ...steady(next.hi, last.hi) ? { lo: last.lo, hi: last.hi } : {}, ...steady(next.lift, last.lift) ? { lift: last.lift, usual: steady(next.usual ?? 0, last.usual ?? 0) ? last.usual : next.usual } : {}, ...steady(next.liveUsual ?? 0, last.liveUsual ?? 0) ? { liveUsual: last.liveUsual } : {} };
}
/** A recorded book was saved in rows taller than the ones on screen, so each order is spread thin over several of them and
 * looks smaller than it was. Its colours are read against its own largest rows, but never above the saved row's real total. */
export const recordedLift = (lift: number, rowStep: number | undefined, row: number) => rowStep && row > 0 ? clamp(lift, 1, Math.max(1, rowStep / row)) : 1;

export type VolumeBar = { start: number; first: number; last: number; buy: number; sell: number; total: number };
/** Traded volume per candle time on the heatmap's own columns; minutes from before the page opened use the exchange's own totals. */
export function volumeBars(cols: readonly Column[], from: number, seconds: number): VolumeBar[] {
  const span = seconds * 1000, out: VolumeBar[] = [], used = new Set<number>(); let cur: VolumeBar | null = null;
  for (let i = Math.max(0, from); i < cols.length; i++) {
    const c = cols[i]; if (!c || c.empty || c.gap) continue;
    const start = Math.floor(c.time / span) * span;
    if (!cur || cur.start !== start) { cur = { start, first: i, last: i, buy: 0, sell: 0, total: 0 }; out.push(cur); }
    cur.last = i;
    if (c.bar && c.bar.volume > 0) {
      if (used.has(c.bar.start)) continue;
      used.add(c.bar.start);
      const buy = c.bar.buy ?? (c.bar.close >= c.bar.open ? c.bar.volume : 0);
      cur.buy += buy; cur.sell += Math.max(0, c.bar.volume - buy); cur.total += c.bar.volume;
    } else for (const t of c.trades.values()) { cur.buy += t.buy; cur.sell += t.sell; cur.total += t.buy + t.sell; }
  }
  return out;
}

export type ColumnFlow = { time: number; buy: number; sell: number; cvd: number; imbalance: number | null; empty: boolean };
// Per-column traded volume, running CVD (optional reset at 00:00 UTC) and book imbalance within ±pct% of price.
export function columnFlows(cols: readonly Column[], bucket: number, imbPct: number, sessionReset: boolean): ColumnFlow[] {
  const out: ColumnFlow[] = []; let cvd = 0, day = -1;
  for (const c of cols) {
    let buy = 0, sell = 0;
    for (const t of c.trades.values()) { buy += t.buy; sell += t.sell; }
    const d = Math.floor(c.time / 86400000);
    if (sessionReset && d !== day) { cvd = 0; day = d; }
    if (!c.empty && !c.gap) cvd += buy - sell;
    out.push({ time: c.time, buy, sell, cvd, imbalance: c.empty || c.gap || c.priceOnly ? null : bookImbalance(c, bucket, imbPct), empty: Boolean(c.empty || c.gap) });
  }
  return out;
}
export function bookImbalance(c: Column, bucket: number, imbPct: number): number | null {
  if (!Number.isFinite(c.price) || !c.data.length) return null;
  const pi = Math.floor(c.price / bucket), span = Math.max(1, Math.round(c.price * imbPct / 100 / bucket));
  let bid = 0, ask = 0;
  for (let i = pi - span; i <= pi + span; i++) {
    const k = i - c.origin; if (k < 0 || k >= c.data.length) continue;
    const v = c.data[k] ?? 0;
    if (i < pi) bid += v; else if (i > pi) ask += v;
  }
  return bid + ask > 0 ? (bid - ask) / (bid + ask) : null;
}

// Session volume profile (from 00:00 UTC) over the given columns, keyed by absolute bucket index.
export function sessionProfile(cols: readonly Column[], bucket: number, now: number): { bins: Map<number, number>; buys: Map<number, number>; poc: number | null; from: number | null } {
  const start = Math.floor(now / 86400000) * 86400000, bins = new Map<number, number>(), buys = new Map<number, number>();
  let from: number | null = null;
  for (const c of cols) {
    if (c.time < start || c.gap) continue;
    for (const [i, t] of c.trades) { const v = t.buy + t.sell; if (v > 0) { const k = Math.floor((t.price ?? (i + .5) * bucket) / bucket); bins.set(k, (bins.get(k) ?? 0) + v); buys.set(k, (buys.get(k) ?? 0) + t.buy); from ??= c.time; } }
  }
  let poc: number | null = null, best = 0;
  for (const [k, v] of bins) if (v > best) { best = v; poc = k; }
  return { bins, buys, poc, from };
}

// Ladder sides for one book column: below the column's price = bids, above = asks.
export function ladderSide(bucketIndex: number, priceIndex: number): 'bid' | 'ask' | 'mid' {
  return bucketIndex < priceIndex ? 'bid' : bucketIndex > priceIndex ? 'ask' : 'mid';
}

// Thin rows have no room for a number each, so the biggest orders get one: largest first, never closer than
// `gap` px, and nothing below `share` of the biggest (small sizes would only add noise).
export function ladderLabelRows(values: readonly number[], rowH: number, gap = 12, share = .12): number[] {
  const max = values.reduce((m, v) => Math.max(m, v), 0);
  if (!(max > 0) || !(rowH > 0)) return [];
  const order = values.map((v, r) => ({ v, r })).filter(x => x.v >= max * share).sort((a, b) => b.v - a.v || a.r - b.r), picked: number[] = [];
  for (const { r } of order) if (picked.every(p => Math.abs(p - r) * rowH >= gap)) picked.push(r);
  return picked.sort((a, b) => a - b);
}

export const REPLAY_SPEEDS = [1, 5, 20, 60] as const;
export function replayAdvance(t: number, dtMs: number, speed: number, end: number): { t: number; done: boolean } {
  const next = t + dtMs * speed;
  return next >= end ? { t: end, done: true } : { t: next, done: false };
}
