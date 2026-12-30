// Browser-safe Wall lines: large resting orders that persisted, with their live outcome.
// Pure rules over heatmap columns, so live and recorded history are judged identically.
import { percentile, type Column } from './heatmap-data';
import { recordedLift } from './heatmap-pro';
import { rowBuckets, savedDepth } from './heatmap-saved';

export type WallStatus = 'active' | 'held' | 'pulled' | 'broken' | /** The recording stopped reaching it: how it ended isn't known. */ 'lost';
export type WallSide = 'bid' | 'ask';
export type Wall = { index: number; /** Highest bucket it stands in: more than `index` for a row saved taller than a bucket. */ high: number; price: number; side: WallSide; start: number; lastSeen: number; size: number; peak: number; /** Largest size as it is drawn, in step with the threshold. */ strength: number; status: WallStatus; touched: boolean; endedAt: number | null; last: number; eaten: number; removed: number; /** Times [from, to] nobody saw it, between two times it was seen: outside the saved prices, or no order book was kept. */ unseen?: [number, number][] };
export type WallSettings = { on: boolean; percentile: number; minMs: number; fadeMs: number; showPulled: boolean; showBroken: boolean; look?: number };

export const WALL_PERCENTILES = [0.5, 1, 2] as const; // top % of visible resting sizes
export const WALL_MIN_TIMES = [30000, 120000, 300000] as const;
export const WALL_FADES = [900000, 3600000, 14400000] as const;
// `look` marks settings saved since the lines became an extra to switch on; older saves start with them off once.
export const DEFAULT_WALLS: WallSettings = { on: false, percentile: 1, minMs: 120000, fadeMs: 3600000, showPulled: true, showBroken: true, look: 2 };
export const HEATMAP_WALLS_KEY = 'depthlens.heatmap.walls';
export const WALL_INFO = 'Walls show where large orders are resting. They can be pulled or broken; they are context, not signals.';
const HELD_AWAY_BUCKETS = 3;

export function restoreWallSettings(raw: string | null): WallSettings {
  try {
    const v = raw ? JSON.parse(raw) as Partial<WallSettings> : {};
    const pick = <T extends number>(list: readonly T[], x: unknown, d: T) => (list as readonly number[]).includes(x as number) ? x as T : d;
    return {
      on: v.look === DEFAULT_WALLS.look && typeof v.on === 'boolean' ? v.on : DEFAULT_WALLS.on,
      percentile: pick(WALL_PERCENTILES, v.percentile, 1),
      minMs: pick(WALL_MIN_TIMES, v.minMs, 120000),
      fadeMs: pick(WALL_FADES, v.fadeMs, 3600000),
      showPulled: typeof v.showPulled === 'boolean' ? v.showPulled : true,
      showBroken: typeof v.showBroken === 'boolean' ? v.showBroken : true,
      look: DEFAULT_WALLS.look!,
    };
  } catch { return { ...DEFAULT_WALLS }; }
}

const usable = (c: Column) => !c.gap && !c.empty && !c.priceOnly && c.data.length > 0;
/** How recorded rows are drawn beside live ones, so both are judged by the size they are seen with (see recordedLift). */
export type WallView = { /** Looking back in time. */ back?: boolean; lift: number; row: number; /** The size limit in use: a new one replaces it only when it is clearly different, so lines don't come and go while the time moves. */ threshold?: number };
const PLAIN: WallView = { lift: 1, row: 0 };
export const WALL_STEADY = 1.35;
/** An order that leaves the prices the recording reaches is waited for this long; seen again, it is one wall with an unknown stretch. */
export const UNSEEN_MAX_MS = 30 * 60000;
/** With holes in the order book (a hidden tab keeps about one book a minute) an order must have been seen this often to be a wall. */
export const LEAST_LOOKS = 5;
const cellOf = (c: Column, i: number) => { const k = i - c.origin; return k >= 0 && k < c.data.length ? (c.data[k] ?? 0) : 0; };
const strengthOf = (c: Column, view: WallView) => recordedLift(view.lift, c.rowStep, view.row);

// Lowest/highest traded price inside one column (price path, last price and trade prices).
function extremes(c: Column): [number, number] {
  let lo = Infinity, hi = -Infinity;
  const take = (p: number | undefined) => { if (p !== undefined && Number.isFinite(p)) { lo = Math.min(lo, p); hi = Math.max(hi, p); } };
  take(c.price); for (const p of c.pricePath ?? []) take(p); if (!c.mixed) for (const t of c.trades.values()) if (t.buy + t.sell > 0) take(t.price);
  return [lo, hi];
}

// Size threshold: the top `pct`% of non-empty resting sizes in rows lo..hi, sampled over up to 120 columns.
export function wallThreshold(cols: readonly Column[], lo: number, hi: number, pct: number, view: WallView = PLAIN): number {
  const book = cols.filter(usable), values: number[] = [];
  const every = Math.max(1, Math.floor(book.length / 120));
  for (let ci = 0; ci < book.length; ci += every) { const c = book[ci]!, k = strengthOf(c, view); for (let i = lo; i <= hi; i++) { const v = cellOf(c, i); if (v > 0) values.push(v * k); } }
  const next = values.length ? percentile(values, 100 - pct) : 0, last = view.threshold ?? 0;
  // Back in time the limit in use may only stay when it shows as many lines or more: scrolling back never takes one away.
  return next > 0 && last > 0 && next / last < WALL_STEADY && last / next < (view.back ? 1 : WALL_STEADY) ? last : next;
}

/** The wall as one column has it: a recorded book by its saved row (one order, whatever number of buckets it was spread over),
 *  a live one by its bucket, and a wall that comes from a saved row by the largest bucket of that row. */
type Seen = { from: number; to: number; index: number; seen: number; size: number };
function look(c: Column, w: { from: number; to: number }, q: number, k: number): Seen {
  if (q > 1) {
    const mid = Math.floor((w.from + w.to) / 2), row = Math.floor(mid / q), from = row * q, to = from + q - 1, v = Math.max(cellOf(c, from), cellOf(c, to));
    return { from, to, index: from + (q >> 1), seen: v * k, size: v * q };
  }
  let index = w.from, v = cellOf(c, w.from);
  for (let i = w.from + 1; i <= w.to; i++) { const x = cellOf(c, i); if (x > v) { v = x; index = i; } }
  return { from: index, to: index, index, seen: v * k, size: v };
}

type Live = Wall & { from: number; to: number; rows: number; depth: number; unseenFrom: number | null };

// Walk columns oldest → newest: confirm walls after minMs of continuous presence, then track Held / Pulled / Broken.
export function detectWalls(cols: readonly Column[], bucket: number, lo: number, hi: number, s: WallSettings, now: number, view: WallView = PLAIN): { walls: Wall[]; threshold: number } {
  const book: Column[] = [], between = new Map<Column, [number, number]>();
  let from0 = Infinity, to0 = -Infinity;
  // Where no book was kept the price itself often was: how far it went tells which orders can't have stayed.
  for (const c of cols) {
    if (!usable(c)) { if (!c.empty) { const [a, b] = extremes(c); from0 = Math.min(from0, a); to0 = Math.max(to0, b); } continue; }
    if (to0 > -Infinity) { between.set(c, [from0, to0]); from0 = Infinity; to0 = -Infinity; }
    book.push(c);
  }
  if (book.length < 2 || !(bucket > 0) || hi < lo) return { walls: [], threshold: 0 };
  const threshold = wallThreshold(book, lo, hi, s.percentile, view);
  if (!(threshold > 0)) return { walls: [], threshold: 0 };
  const diffs: number[] = [];
  for (let i = 1; i < Math.min(book.length, 60); i++) diffs.push(book[i]!.time - book[i - 1]!.time);
  const tol = Math.max(5000, percentile(diffs, 50) * 2.5), release = threshold * 0.5;
  const candidates = new Map<number, { start: number; lastSeen: number; side: WallSide; looks: number; unseen?: [number, number][] }>();
  const live = new Set<Live>(), done: Wall[] = [];
  let prevTime = -Infinity, lastPrice = NaN, prevRows = 0;
  const finish = (w: Live, status: WallStatus, at: number) => { w.status = status; w.endedAt = at; live.delete(w); done.push(w); };
  // The recording ends or stops reaching it while the order was still there: how it ended isn't known.
  const lose = (w: Live) => finish(w, 'lost', w.lastSeen);
  // A stretch nobody saw, joined to the one before when it was only glimpsed in between.
  const missed = (w: { unseen?: [number, number][] }, from: number, to: number) => { const all = w.unseen ??= [], last = all.at(-1); if (last && from - last[1] <= tol) last[1] = to; else all.push([from, to]); };
  for (const c of book) {
    const t = c.time, q = rowBuckets(c, bucket), k = strengthOf(c, view), depthAt = (i: number) => savedDepth(c.cover, (i + .5) * bucket);
    // After a hole in the book an order still there is the same one, unless the price went through it meanwhile.
    const hole = t - prevTime > tol;
    if (hole) {
      const [fell, rose] = between.get(c) ?? [Infinity, -Infinity], long = t - prevTime > UNSEEN_MAX_MS;
      const crossed = (side: WallSide, from: number, to: number) => side === 'bid' ? fell < from * bucket : rose > (to + 1) * bucket;
      for (const w of [...live]) if (long || crossed(w.side, w.from, w.to)) lose(w); else w.unseenFrom ??= prevTime;
      const half = prevRows >> 1;
      for (const [i, cand] of [...candidates]) if (long || cand.lastSeen < prevTime || crossed(cand.side, i - half, i - half + Math.max(1, prevRows) - 1)) candidates.delete(i);
    }
    prevTime = t;
    // Rows of another height (saved ones beside live ones): an order that was already waiting goes on in the row it is now in.
    if (prevRows && prevRows !== q) {
      const waiting = [...candidates]; candidates.clear();
      for (const [i, cand] of waiting) {
        const from = i - (prevRows >> 1), at = look(c, { from, to: from + prevRows - 1 }, q, k).index, there = candidates.get(at);
        if (!there || cand.start < there.start) candidates.set(at, cand);
      }
    }
    prevRows = q;
    if (Number.isFinite(c.price)) lastPrice = c.price;
    if (!Number.isFinite(lastPrice)) continue;
    const [low, high] = extremes(c), traded = Number.isFinite(low), taken = new Set<number>();
    for (const w of [...live]) {
      const cell = look(c, w, q, k), v = cell.size, there = cell.seen >= release;
      const lowEdge = w.from * bucket, highEdge = (w.to + 1) * bucket;
      const unseen = !there && depthAt(w.index) < w.depth;
      if (!unseen && w.rows === q) {
        // What left the level since the last column was either traded against it or cancelled.
        let took = 0; for (let i = w.from; i <= w.to; i++) { const hit = c.trades.get(i); if (hit) took += w.side === 'bid' ? hit.sell : hit.buy; }
        const drop = w.last - v;
        if (drop > 0) { const e = Math.min(drop, took); w.eaten += e; w.removed += drop - e; }
        else w.removed = Math.max(0, w.removed + drop); // orders that came back were not taken away for good
        w.last = v;
      }
      if (traded && (w.side === 'bid' ? low < lowEdge : high > highEdge)) { if (w.unseenFrom !== null) lose(w); else finish(w, 'broken', t); continue; }
      const touching = traded && (w.side === 'bid' ? low <= highEdge : high >= lowEdge);
      if (touching) w.touched = true;
      if (there) {
        if (w.unseenFrom !== null) { missed(w, w.lastSeen, t); w.unseenFrom = null; }
        if (w.rows !== q) { // from saved rows to live ones or back: the same order, its size read the other way
          w.rows = q; w.from = cell.from; w.to = cell.to; w.index = cell.index; w.high = cell.to; w.price = (cell.from + cell.to + 1) / 2 * bucket;
          w.last = w.peak = v; w.eaten = w.removed = 0;
        }
        w.lastSeen = t; w.size = v; w.peak = Math.max(w.peak, v); w.strength = Math.max(w.strength, cell.seen); w.depth = depthAt(w.index);
      } else if (unseen) {
        w.unseenFrom ??= t;
        if (t - w.lastSeen > UNSEEN_MAX_MS) { lose(w); continue; }
      } else if (w.unseenFrom !== null) { lose(w); continue; } // back in reach and gone: nobody saw when
      else if (t - w.lastSeen > tol) {
        const near = w.side === 'bid' ? lastPrice - highEdge <= bucket : lowEdge - lastPrice <= bucket;
        if (near) finish(w, 'broken', t); // absorbed at the touch
        else if (!w.touched) finish(w, 'pulled', t);
        else finish(w, w.status, w.lastSeen);
        continue;
      }
      taken.add(q > 1 ? Math.floor(w.index / q) * q + (q >> 1) : w.index);
      if (w.touched && w.status === 'active' && traded) {
        const away = w.side === 'bid' ? low - highEdge : lowEdge - high;
        if (away >= HELD_AWAY_BUCKETS * bucket) w.status = 'held';
      }
    }
    const priceIndex = Math.floor(lastPrice / bucket), mid = q >> 1;
    for (let i = q > 1 ? Math.floor(lo / q) * q + mid : lo; i <= hi; i += q) {
      const from = i - mid, to = from + q - 1;
      if ((priceIndex >= from && priceIndex <= to) || i < lo || taken.has(i)) continue;
      const own = look(c, { from, to }, q, k);
      if (own.seen < threshold) continue;
      const side: WallSide = to < priceIndex ? 'bid' : 'ask';
      let cand = candidates.get(i);
      if (cand && (hole || t - cand.lastSeen <= tol) && cand.side === side) { if (t - cand.lastSeen > tol) missed(cand, cand.lastSeen, t); cand.lastSeen = t; cand.looks++; }
      else { cand = { start: t, lastSeen: t, side, looks: 1 }; candidates.set(i, cand); }
      if (t - cand.start >= s.minMs && cand.looks >= LEAST_LOOKS) {
        candidates.delete(i);
        live.add({ index: i, high: to, price: (from + to + 1) / 2 * bucket, side, start: cand.start, lastSeen: t, size: own.size, peak: own.size, strength: own.seen, status: 'active', touched: false, endedAt: null, last: own.size, eaten: 0, removed: 0, from, to, rows: q, depth: depthAt(i), unseenFrom: null, ...cand.unseen ? { unseen: cand.unseen } : {} });
      }
    }
    for (const [i, cand] of candidates) if (t - cand.lastSeen > tol) candidates.delete(i);
  }
  for (const w of [...live]) if (w.unseenFrom !== null) lose(w);
  return { walls: [...done.filter(w => now - (w.endedAt ?? now) <= s.fadeMs), ...live], threshold };
}

// 0..1 opacity: active walls stay solid; ended walls fade out across the fade time.
export function wallAlpha(w: Wall, now: number, fadeMs: number): number {
  if (w.endedAt === null) return 1;
  const left = 1 - (now - w.endedAt) / fadeMs;
  return Math.max(0, Math.min(1, left)) * (w.status === 'pulled' ? 0.55 : 0.85);
}

/** Share (0..1) of everything that left the wall which was really traded; null while almost nothing has left. */
export function wallEaten(w: Pick<Wall, 'eaten' | 'removed' | 'peak'>): number | null {
  const left = w.eaten + w.removed;
  return left > 0 && left >= w.peak * .2 ? w.eaten / left : null;
}

/** How a finished wall ended: the larger part, traded away or taken back. */
export function eatenText(eaten: number | null, status: WallStatus): string {
  if (eaten === null || (status === 'pulled' && eaten < .05)) return '';
  return eaten >= .5 || status === 'pulled' ? ` · ${Math.round(eaten * 100)}% traded` : ` · ${Math.round((1 - eaten) * 100)}% pulled`;
}

export function wallAge(ms: number): string {
  const m = Math.floor(ms / 60000);
  if (m < 1) return `${Math.max(0, Math.floor(ms / 1000))}s`;
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

export function wallWidth(size: number, threshold: number): number {
  return Math.round(1 + Math.min(3, Math.max(0, Math.log2(size / Math.max(1e-9, threshold)))));
}

export const WALL_STATUS_LABEL: Record<WallStatus, string> = { active: '', held: 'Held', pulled: 'Pulled', broken: 'Broken', lost: 'Not saved further' };
