// Browser-safe footprint aggregation: 1m buckets of bid/ask volume on a fixed tick grid.
export type Cell = { bid: number; ask: number; bidNotional?: number; askNotional?: number };
export type Segment = [number, number];
/** Running delta of one minute in trade order: trade count, highest and lowest delta reached. `ok` is false when trades
 * arrived out of order (a late backfill), because the extremes would then be wrong. */
/** Delta path of one run of trades inside a minute, in trade order. Live trades are one run, every filled gap is another. */
export type MinuteStats = { run: number; first: number; n: number; last: number; ok: boolean; d: number; hi: number; lo: number; dn: number; hin: number; lon: number };
export type FootprintStore = { tick: number; minutes: Map<number, Map<number, Cell>>; stats: Map<number, MinuteStats[]>; segments: Segment[]; liveFrom: number | null; dirty: boolean; restored: boolean };
export type FootprintMode = 'bidask' | 'delta' | 'volume';
/** Diagonal compares buys at a price with sells one row below (who had to cross to whom); 'row' compares the same row. */
export type ImbalanceMode = 'diagonal' | 'row';
export type ImbalanceRule = { mode: ImbalanceMode; minShare: number };
export type FootprintSettings = { mode: FootprintMode; grouping: 'Auto' | number; imbalance: boolean; imbMode: ImbalanceMode; minShare: number; ratio: number; zones: boolean; nakedPoc: boolean; totals: boolean; table: boolean; poc: boolean; opacity: number; unit: 'USDT' | 'coin' };
export const MIN_SHARES = [0, 10, 20, 30] as const;
export const FOOTPRINT_KEY = 'depthlens.footprint.v1';
export const FOOTPRINT_DEFAULT: FootprintSettings = { mode: 'bidask', grouping: 'Auto', imbalance: true, imbMode: 'diagonal', minShare: 10, ratio: 300, zones: true, nakedPoc: false, totals: true, table: true, poc: true, opacity: .8, unit: 'USDT' };
export const GROUPS = [1, 2, 5, 10, 25, 50, 100, 250, 500, 1000] as const;
export const DAY = 86400000;

export function restoreFootprintSettings(raw: string | null): FootprintSettings {
  try {
    const d = JSON.parse(raw ?? 'null') ?? {};
    return {
      mode: ['bidask', 'delta', 'volume'].includes(d.mode) ? d.mode : FOOTPRINT_DEFAULT.mode,
      grouping: (GROUPS as readonly number[]).includes(d.grouping) ? d.grouping : 'Auto',
      imbalance: d.imbalance !== false,
      ratio: Number.isFinite(d.ratio) ? Math.max(150, Math.min(500, d.ratio)) : 300,
      imbMode: d.imbMode === 'row' ? 'row' : 'diagonal',
      minShare: (MIN_SHARES as readonly number[]).includes(d.minShare) ? d.minShare : FOOTPRINT_DEFAULT.minShare,
      zones: d.zones !== false, nakedPoc: d.nakedPoc === true, table: d.table !== false,
      totals: d.totals !== false, poc: d.poc !== false,
      unit: d.unit === 'coin' ? 'coin' : 'USDT',
      opacity: Number.isFinite(d.opacity) ? Math.max(.1, Math.min(1, d.opacity)) : FOOTPRINT_DEFAULT.opacity,
    };
  } catch { return { ...FOOTPRINT_DEFAULT }; }
}

export const createStore = (tick: number): FootprintStore => ({ tick, minutes: new Map(), stats: new Map(), segments: [], liveFrom: null, dirty: false, restored: false });
/** Row k covers [k*tick, (k+1)*tick); boundaries never depend on the screen. */
export const rowOf = (price: number, tick: number) => Math.floor(price / tick + 1e-6);

export function addTrade(store: FootprintStore, time: number, price: number, size: number, sellAggressor: boolean, fills = 1, run = 0) {
  if (!(size > 0) || !(price > 0) || !Number.isFinite(time)) return;
  const minute = Math.floor(time / 60000) * 60000, row = rowOf(price, store.tick);
  let rows = store.minutes.get(minute);
  if (!rows) { rows = new Map(); store.minutes.set(minute, rows); }
  let cell = rows.get(row);
  if (!cell) { cell = { bid: 0, ask: 0 }; rows.set(row, cell); }
  if (sellAggressor) { cell.bid += size; cell.bidNotional = (cell.bidNotional ?? 0) + size * price; }
  else { cell.ask += size; cell.askNotional = (cell.askNotional ?? 0) + size * price; }
  addMinuteStat(store, minute, time, sellAggressor ? -size : size, price, fills, run);
  store.dirty = true;
}
function addMinuteStat(store: FootprintStore, minute: number, time: number, signed: number, price: number, fills: number, run: number) {
  let runs = store.stats.get(minute);
  if (!runs) { runs = []; store.stats.set(minute, runs); }
  let m = runs.find(r => r.run === run);
  if (!m) { m = { run, first: time, n: 0, last: time, ok: true, d: 0, hi: 0, lo: 0, dn: 0, hin: 0, lon: 0 }; runs.push(m); }
  if (time < m.last) m.ok = false;
  m.last = Math.max(m.last, time); m.n += Math.max(1, fills); m.d += signed; m.dn += signed * price;
  m.hi = Math.max(m.hi, m.d); m.lo = Math.min(m.lo, m.d); m.hin = Math.max(m.hin, m.dn); m.lon = Math.min(m.lon, m.dn);
}
export function addLiveTrade(store: FootprintStore, time: number, price: number, size: number, sell: boolean, fills = 1) {
  addTrade(store, time, price, size, sell, fills);
  if (store.liveFrom === null) { store.liveFrom = time; store.segments = mergeSegments([...store.segments, [time, time]]); }
  const liveFrom = store.liveFrom;
  const last = store.segments.find(s => s[0] <= liveFrom && s[1] >= liveFrom);
  if (last && time > last[1]) last[1] = time;
}
export function mergeSegments(list: Segment[]): Segment[] {
  const sorted = list.filter(s => s[1] >= s[0]).map(s => [s[0], s[1]] as Segment).sort((a, b) => a[0] - b[0]);
  const out: Segment[] = [];
  for (const s of sorted) { const last = out.at(-1); if (last && s[0] <= last[1] + 1) last[1] = Math.max(last[1], s[1]); else out.push(s); }
  return out;
}
export function addSegment(store: FootprintStore, from: number, to: number) { store.segments = mergeSegments([...store.segments, [from, to]]); store.dirty = true; }
export const isCovered = (store: FootprintStore, time: number) => store.segments.some(s => time >= s[0] && time <= s[1]);
/** Latest uncovered gap inside [from, to), or null when fully covered. */
export function lastGap(store: FootprintStore, from: number, to: number): Segment | null {
  let cursor = to;
  for (const s of [...store.segments].sort((a, b) => b[1] - a[1])) {
    if (s[0] >= cursor) continue;
    if (s[1] < cursor - 1) { const a = Math.max(from, s[1] + 1); return a < cursor ? [a, cursor] : null; }
    cursor = s[0];
    if (cursor <= from) return null;
  }
  return cursor > from ? [from, cursor] : null;
}
export function prune(store: FootprintStore, now: number) {
  const cut = now - DAY;
  for (const m of store.minutes.keys()) if (m < cut - 60000) { store.minutes.delete(m); store.stats.delete(m); }
  store.segments = store.segments.filter(s => s[1] >= cut).map(s => [Math.max(s[0], cut), s[1]] as Segment);
}
export function coverage(store: FootprintStore, start: number, end: number): 'none' | 'partial' | 'full' {
  let covered = 0;
  for (const [a, b] of store.segments) covered += Math.max(0, Math.min(b, end - 1) - Math.max(a, start));
  if (covered <= 0) return 'none';
  return covered >= end - 1 - start - 1000 ? 'full' : 'partial';
}
export const since = (store: FootprintStore) => store.segments[0]?.[0] ?? null;

export type FootprintRow = { row: number; low: number; high: number; bid: number; ask: number; askImb: boolean; bidImb: boolean };
export type CandleStats = { trades: number; maxDelta: number; minDelta: number };
export type FootprintCandle = { stats?: CandleStats; start: number; rows: FootprintRow[]; bid: number; ask: number; poc: number | null; peak: number; coverage: 'none' | 'partial' | 'full'; note?: 'not-recorded' };
/** Sums 1m buckets into one candle; grouping merges g base rows on the same fixed grid. */
export function buildCandle(store: FootprintStore, start: number, minutes: number, group: number, ratio: number, unit: 'coin' | 'USDT' = 'coin', rule?: ImbalanceRule): FootprintCandle {
  const end = start + minutes * 60000, merged = new Map<number, Cell>();
  for (let m = start; m < end; m += 60000) {
    const rows = store.minutes.get(m); if (!rows) continue;
    for (const [k, c] of rows) {
      const g = Math.floor(k / group), price = (k + .5) * store.tick;
      const bid = unit === 'USDT' ? c.bidNotional ?? c.bid * price : c.bid;
      const ask = unit === 'USDT' ? c.askNotional ?? c.ask * price : c.ask;
      const t = merged.get(g); if (t) { t.bid += bid; t.ask += ask; } else merged.set(g, { bid, ask });
    }
  }
  const candle = finishCandle(merged, store.tick * group, start, ratio, coverage(store, start, end), rule);
  const stats = candle.coverage === 'full' || start + minutes * 60000 > Date.now() ? candleStats(store, start, minutes, unit) : null;
  return stats ? { ...candle, stats } : candle;
}
/** Trades and the highest/lowest running delta inside a candle; null when any of its minutes was not seen in trade order. */
export function candleStats(store: FootprintStore, start: number, minutes: number, unit: 'coin' | 'USDT' = 'coin'): CandleStats | null {
  let trades = 0, run = 0, maxDelta = 0, minDelta = 0;
  for (let t = start; t < start + minutes * 60000; t += 60000) {
    const runs = store.stats.get(t), usd = unit === 'USDT';
    if (!runs) { if (store.minutes.has(t)) return null; continue; }
    let last = -Infinity;
    for (const m of runs.length > 1 ? [...runs].sort((a, b) => a.first - b.first || a.last - b.last) : runs) {
      if (!m.ok || m.first < last) return null; // overlapping runs have no single path
      last = m.last;
      maxDelta = Math.max(maxDelta, run + (usd ? m.hin : m.hi)); minDelta = Math.min(minDelta, run + (usd ? m.lon : m.lo));
      run += usd ? m.dn : m.d; trades += m.n;
    }
  }
  return trades ? { trades, maxDelta, minDelta } : null;
}
/** Rows, totals, POC and diagonal imbalances from grouped cells (shared by live and recorded footprints). */
export function finishCandle(merged: Map<number, Cell>, size: number, start: number, ratio: number, cov: FootprintCandle['coverage'], rule: ImbalanceRule = { mode: 'diagonal', minShare: 0 }): FootprintCandle {
  const keys = [...merged.keys()].sort((a, b) => a - b);
  let bid = 0, ask = 0, poc: number | null = null, peak = 0, side = 0;
  for (const c of merged.values()) side = Math.max(side, c.bid, c.ask);
  // A tiny print against an even tinier one is not an imbalance: the side must reach a share of the candle's biggest side.
  const min = side * rule.minShare / 100;
  const rows: FootprintRow[] = keys.map(k => {
    const c = merged.get(k) ?? { bid: 0, ask: 0 }; bid += c.bid; ask += c.ask;
    const below = merged.get(k - 1), above = merged.get(k + 1), r = ratio / 100;
    if (c.bid + c.ask > peak) { peak = c.bid + c.ask; poc = k; }
    return { row: k, low: k * size, high: (k + 1) * size, bid: c.bid, ask: c.ask, 
      askImb: rule.mode === 'row' ? c.ask >= min && rowImbalance(c.bid, c.ask, ratio) === 'ask' : c.ask >= min && !!below && below.bid > 0 && c.ask >= r * below.bid,
      bidImb: rule.mode === 'row' ? c.bid >= min && rowImbalance(c.bid, c.ask, ratio) === 'bid' : c.bid >= min && !!above && above.ask > 0 && c.bid >= r * above.ask };
  });
  return { start, rows, bid, ask, poc, peak, coverage: cov };
}
/** Smallest grouping whose row is at least minPx tall at the current zoom. */
export function autoGroup(tick: number, pxPerPrice: number, minPx: number) {
  return GROUPS.find(g => g * tick * pxPerPrice >= minPx) ?? 1000;
}
/** 20px headroom preserves the 14px minimum throughout the 40% hysteresis band. */
export function clusterRowTicks(tick: number, pxPerPrice: number, previous = 0) {
  if (!(tick > 0) || !(pxPerPrice > 0)) return previous || 1;
  const ideal = Math.max(1, Math.ceil(20 / (tick * pxPerPrice)));
  return previous > 0 && Math.abs(ideal / previous - 1) <= .4 ? previous : ideal;
}
export function rowImbalance(bid: number, ask: number, ratio: number): 'bid' | 'ask' | null {
  if (bid > ask && bid >= ask * ratio / 100) return 'bid';
  if (ask > bid && ask >= bid * ratio / 100) return 'ask';
  return null;
}
/** The imbalance a row is drawn with. Both sides can qualify diagonally; the heavier side wins. */
export const rowSide = (row: FootprintRow): 'bid' | 'ask' | null => row.askImb && row.bidImb ? (row.ask >= row.bid ? 'ask' : 'bid') : row.askImb ? 'ask' : row.bidImb ? 'bid' : null;
export type ImbalanceRun = { side: 'bid' | 'ask'; low: number; high: number; count: number };
/** Touching rows with an imbalance on the same side, bottom to top. */
export function imbalanceRuns(rows: FootprintRow[]): ImbalanceRun[] {
  const runs: ImbalanceRun[] = [];
  let last = NaN;
  for (const row of rows) {
    const side = rowSide(row), run = runs.at(-1);
    if (side && run && run.side === side && row.row === last + 1) { run.high = row.high; run.count++; last = row.row; }
    else if (side) { runs.push({ side, low: row.low, high: row.high, count: 1 }); last = row.row; }
  }
  return runs;
}
export const STACK_MIN = 3;
type LevelBar = { time: number; high: number; low: number; fp: Pick<FootprintCandle, 'rows' | 'poc'> };
export type OpenZone = ImbalanceRun & { time: number };
/** Stacked imbalances (3+ rows) that no later candle has traded back into, newest first. The last bar is still forming
 * and is skipped, unless `after` gives the range of candles to the right of the bars (a scrolled-back chart). */
export function openZones(bars: LevelBar[], max = 8, after?: { high: number; low: number }): OpenZone[] {
  const out: OpenZone[] = [], closed = after ? bars.length : bars.length - 1;
  let hi = after?.high ?? -Infinity, lo = after?.low ?? Infinity;
  for (let i = bars.length - 1; i >= 0 && out.length < max; i--) {
    const bar = bars[i]!;
    if (i < closed) for (const run of imbalanceRuns(bar.fp.rows)) if (run.count >= STACK_MIN && (lo >= run.high || hi <= run.low)) out.push({ ...run, time: bar.time });
    hi = Math.max(hi, bar.high); lo = Math.min(lo, bar.low);
  }
  return out;
}
export type OpenPoc = { time: number; price: number };
/** Candle POCs that no later candle has traded back to, newest first. */
export function openPocs(bars: LevelBar[], max = 8, after?: { high: number; low: number }): OpenPoc[] {
  const out: OpenPoc[] = [], closed = after ? bars.length : bars.length - 1;
  let hi = after?.high ?? -Infinity, lo = after?.low ?? Infinity;
  for (let i = bars.length - 1; i >= 0 && out.length < max; i--) {
    const bar = bars[i]!, row = bar.fp.rows.find(r => r.row === bar.fp.poc);
    if (row && i < closed) { const price = Math.min(bar.high, Math.max(bar.low, (row.low + row.high) / 2)); if (price > hi || price < lo) out.push({ time: bar.time, price }); }
    hi = Math.max(hi, bar.high); lo = Math.min(lo, bar.low);
  }
  return out;
}
export type StatRow = { key: 'volume' | 'delta' | 'deltaPct' | 'max' | 'min' | 'trades'; label: string };
export const STAT_ROWS: readonly StatRow[] = [{ key: 'volume', label: 'Volume' }, { key: 'delta', label: 'Delta' }, { key: 'deltaPct', label: 'Delta %' }, { key: 'max', label: 'Max Δ' }, { key: 'min', label: 'Min Δ' }, { key: 'trades', label: 'Trades' }];
export function statText(fp: FootprintCandle, key: StatRow['key']): string {
  const total = fp.bid + fp.ask, delta = fp.ask - fp.bid, sign = (v: number) => `${v > 0 ? '+' : ''}${formatVolume(v)}`;
  if (!fp.rows.length) return '';
  if (key === 'volume') return formatVolume(total);
  if (key === 'delta') return sign(delta);
  if (key === 'deltaPct') return total > 0 ? `${delta > 0 ? '+' : ''}${(delta / total * 100).toFixed(0)}%` : '–';
  if (!fp.stats) return '–';
  return key === 'max' ? sign(fp.stats.maxDelta) : key === 'min' ? sign(fp.stats.minDelta) : fp.stats.trades >= 1000 ? formatVolume(fp.stats.trades) : String(fp.stats.trades);
}
export const FOOTPRINT_FIT_SPACING = 110;
/** Opening zoom: a phone gets narrower candles and no empty bars on the right, so three candles fit. */
export const footprintFit = (mobile: boolean) => mobile ? { barSpacing: 92, rightOffset: .1 } : { barSpacing: FOOTPRINT_FIT_SPACING, rightOffset: 2 };
export const FOOTPRINT_DETAIL_SPACING = 70;
export function formatVolume(v: number) {
  if (v === 0) return '0';
  const a = Math.abs(v);
  if (a >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `${(v / 1e3).toFixed(1)}K`;
  if (a >= 100) return v.toFixed(0);
  if (a >= 1) return v.toFixed(1);
  return v.toFixed(3);
}
/** Auto row size: average candle range / 12 on the tick grid, at least one tick, at most range / 6. Returns ticks per row. */
export function autoRowTicks(avgRange: number, tick: number) {
  if (!(avgRange > 0) || !(tick > 0)) return 1;
  const max = Math.max(1, Math.floor(avgRange / 6 / tick + 1e-9));
  return Math.max(1, Math.min(max, Math.round(avgRange / 12 / tick)));
}
/** Below this bar spacing the zoomed-out footprint draws delta-coloured bodies instead of per-level bars. */
export const FOOTPRINT_NARROW_SPACING = 16;
export type FootprintZoom = 'detail' | 'levels' | 'bodies';
/** Zoom level of the footprint: numbers (detail), per-level delta bars (levels) or delta-coloured bodies. */
export function footprintZoomMode(spacing: number): FootprintZoom {
  return spacing >= FOOTPRINT_DETAIL_SPACING ? 'detail' : spacing >= FOOTPRINT_NARROW_SPACING ? 'levels' : 'bodies';
}
/** Colour strength 0.25–1 for a delta relative to the largest visible absolute delta. */
export function deltaStrength(delta: number, maxAbs: number) {
  if (!(maxAbs > 0) || !Number.isFinite(delta)) return .25;
  return .25 + .75 * Math.min(1, Math.abs(delta) / maxAbs);
}
/** Recorded BTCUSDT candles are Binance, so the forming candle stays on Binance whenever its trades are fresh
 * (or its dedicated feed is still connecting); only then does it fall back to the active exchange. */
export function liveCandleExchange(active: 'binance' | 'bybit', binanceLastAt: number | null, feedStartedAt: number | null, now: number): 'binance' | 'bybit' {
  if (active === 'binance') return 'binance';
  if (binanceLastAt !== null && now - binanceLastAt < 10000) return 'binance';
  if (feedStartedAt !== null && now - feedStartedAt < 10000) return 'binance';
  return active;
}
