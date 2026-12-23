// Landing v6: one shared, seeded demo market for the whole first page.
// The hero builds candle `F` from its trades, the scroll story opens that same candle (footprint, DOM, heatmap)
// and the touchable terminal continues the same series. Nothing here touches the DOM. All values are demo data.
//
// v7 realism pass: the tape is tick-level (0.1 USD). Inside each minute price stalls at round levels where size rests,
// breaks quickly with a burst of large prints when that size is eaten, and drifts in between. Trades come in bursts and
// quiet spells with heavy-tailed sizes. The order book is dense: low-level liquidity on every 1 USD row (with per-column
// variation), resting orders that build, get pulled or get eaten, and the two story walls. The heatmap, the DOM ladder
// and the bubbles all read this one book and tape.

/** One print of the tape: f = time inside its minute (0..1), p price, q size (BTC), buy = taker bought (lifted the ask).
 *  liq marks a forced order (a liquidation): forced sells close longs, forced buys close shorts. */
export type Trade = { f: number; p: number; q: number; buy: boolean; liq?: boolean };
export type FpRow = { p: number; bid: number; ask: number };
export type Candle = {
  i: number;
  o: number;
  h: number;
  l: number;
  c: number;
  trades: Trade[];
  buy: number;
  sell: number;
  rows: FpRow[];
  poc: number;
  cvd: number;
  liqL: number;
  liqS: number;
  radar: string | null;
  radarSide: number;
};
/** A resting order on one 1 USD book row, alive in heat columns [c0, c1). end: 0 resting, 1 pulled, 2 eaten. */
export type Order = {
  p: number;
  side: number;
  c0: number;
  c1: number;
  size: number;
  end: 0 | 1 | 2;
  /** columns it takes to build up to full size */
  ramp: number;
  /** first column price traded at its level (it shrinks from there while being eaten) */
  eat: number;
  /** soft size variation along its length (share of size) */
  vary: number;
  seed: number;
  /** pulled at this column if nothing ate it first */
  life: number;
  keep: boolean;
};
/** One heat column (CPC per candle): last, high and low trade price, trade count and volume. */
export type Col = { mid: number; hi: number; lo: number; n: number; v: number };
export type Whale = { i: number; f: number; p: number; usd: number; buy: boolean };

/** Index of the candle the hero builds and the scroll story opens. */
export const F = 64;
/** Footprint row (USD), hero profile row (USD), heat/book columns per candle (5 s each). */
export const FP_STEP = 5;
export const HROW = 2.5;
export const CPC = 12;
/** Book rows: 1 USD each, from ROW0 for NROWS rows (the heat texture band). */
export const BROW = 1;
export const ROW0 = 63800;
export const NROWS = 440;
/** The ask wall the story talks about, and the bid wall that gets pulled. */
export const WALL_ASK = 64100;
export const WALL_BID = 64000;
const WALL_ASK_SIZE = 182.4;
const WALL_BID_SIZE = 146.2;
const OPEN_MIN = 13 * 60 + 20; // candle 0 opens 13:20
/** Trades at or above this notional are whale prints. */
export const WHALE_USD = 500000;

export function mulberry(seed: number) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hash(a: number, b: number) {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const smooth = (u: number) => u * u * (3 - 2 * u);
const r1 = (v: number) => Math.round(v * 10) / 10;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
function gauss(r: () => number) {
  const u = r() || 1e-9;
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(6.283185307 * r());
}
/** 1D value noise in 0..1. */
function vn(seed: number, x: number) {
  const i = Math.floor(x),
    s = smooth(x - i);
  return hash(seed, i) * (1 - s) + hash(seed, i + 1) * s;
}
/** 2D value noise in 0..1. */
function vn2(seed: number, x: number, y: number) {
  const i = Math.floor(x),
    j = Math.floor(y);
  const u = smooth(x - i),
    v = smooth(y - j);
  const a = hash(seed * 7919 + i, j),
    b = hash(seed * 7919 + i + 1, j),
    c = hash(seed * 7919 + i, j + 1),
    d = hash(seed * 7919 + i + 1, j + 1);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

export function candleTime(i: number) {
  const m = (((OPEN_MIN + i) % 1440) + 1440) % 1440;
  const hh = Math.floor(m / 60),
    mm = m % 60;
  return (hh < 10 ? "0" : "") + hh + ":" + (mm < 10 ? "0" : "") + mm;
}

/** Footprint rows of a candle from a list of trades: bid = sell volume, ask = buy volume, per FP_STEP row. */
export function rowsOf(trades: Trade[]): { rows: FpRow[]; poc: number } {
  const m = new Map<number, FpRow>();
  for (const t of trades) {
    const k = Math.floor(t.p / FP_STEP + 1e-9) * FP_STEP;
    let r = m.get(k);
    if (!r) m.set(k, (r = { p: k, bid: 0, ask: 0 }));
    if (t.buy) r.ask += t.q;
    else r.bid += t.q;
  }
  const rows = [...m.values()].sort((a, b) => a.p - b.p);
  for (const r of rows) {
    r.bid = r3(r.bid);
    r.ask = r3(r.ask);
  }
  let poc = rows[0]?.p ?? 0,
    pv = -1;
  for (const r of rows)
    if (r.bid + r.ask > pv) {
      pv = r.bid + r.ask;
      poc = r.p;
    }
  return { rows, poc };
}

/** Diagonal imbalance flags (300%), as the terminal draws them: ask at a row vs bid one row below and the reverse. */
export function imbalances(rows: FpRow[]) {
  return rows.map((r, j) => {
    const below = rows[j - 1],
      above = rows[j + 1];
    return {
      buy: !!below && r.ask >= 3 * Math.max(below.bid, 0.05) && r.ask > 1,
      sell: !!above && r.bid >= 3 * Math.max(above.ask, 0.05) && r.bid > 1,
    };
  });
}

/** Liquidations of a list of trades (USDT notional): forced sells close longs, forced buys close shorts. */
export function liqOf(trades: Trade[]) {
  let liqL = 0,
    liqS = 0;
  for (const t of trades)
    if (t.liq) {
      if (t.buy) liqS += t.q * t.p;
      else liqL += t.q * t.p;
    }
  return { liqL: Math.round(liqL), liqS: Math.round(liqS) };
}

/** Footprint row of a price. */
export const rowOf = (p: number) => Math.floor(p / FP_STEP + 1e-9) * FP_STEP;

/** Make a candle's footprint whole without touching its open, high, low or close: when consecutive prints skip a
 *  5 USD row the tape passes through it (a small print there), and every row between low and high ends up with
 *  both a bid and an ask number (a small print of the missing side, right after a print in that row). */
export function fillRows(trades: Trade[], l: number, h: number, R: () => number) {
  const small = () => r3(0.004 + Math.exp(Math.log(0.05) + gauss(R) * 0.9));
  // the open is the first print in time and the close the last
  const fA = trades[0]!.f,
    fB = trades[trades.length - 1]!.f;
  for (let j = 1; j < trades.length - 1; j++)
    trades[j]!.f = clamp(trades[j]!.f, fA + 1e-5, fB - 1e-5);
  const out: Trade[] = [trades[0]!];
  for (let j = 1; j < trades.length; j++) {
    const a = trades[j - 1]!,
      b = trades[j]!;
    const ra = rowOf(a.p),
      rb = rowOf(b.p);
    const n = Math.round(Math.abs(rb - ra) / FP_STEP);
    for (let s = 1; s < n; s++) {
      const r = ra + Math.sign(rb - ra) * s * FP_STEP;
      const p = r1(clamp(r + 0.5 + R() * 4, l, h));
      const f = a.f + ((b.f - a.f) * s) / n;
      out.push({ f, p, q: small(), buy: rb > ra ? R() < 0.85 : R() < 0.15 });
    }
    out.push(b);
  }
  const rows = new Map<number, { bid: boolean; ask: boolean; j: number[] }>();
  out.forEach((t, j) => {
    const r = rowOf(t.p);
    const x = rows.get(r) ?? { bid: false, ask: false, j: [] };
    if (t.buy) x.ask = true;
    else x.bid = true;
    x.j.push(j);
    rows.set(r, x);
  });
  const extra: Trade[] = [];
  for (const [, x] of rows) {
    for (const side of [true, false]) {
      if (side ? x.ask : x.bid) continue;
      // next to a print inside the body of the tape (never before the open or after the close)
      const js = x.j.filter((j) => j > 0 && j < out.length - 1);
      const j = js.length ? js[Math.floor(R() * js.length)]! : x.j[0]!;
      const t = out[j]!;
      if (j === out.length - 1) continue;
      const nf = (t.f + out[j + 1]!.f) / 2;
      extra.push({ f: nf, p: t.p, q: small(), buy: side });
    }
  }
  return [...out, ...extra].sort((x, y) => x.f - y.f);
}

/** Mark forced orders (liquidations): large prints that go with a fast move (a sell after price fell more than
 *  3.5 USD over the last six prints, a buy after it rose as much), and the prints that cascade right after them. */
export function markForced(trades: Trade[], R: () => number) {
  let prev: Trade | null = null;
  for (let j = 1; j < trades.length - 1; j++) {
    const t = trades[j]!;
    const dp = t.p - trades[Math.max(0, j - 6)]!.p;
    const fast = t.buy ? dp > 3.5 : dp < -3.5;
    const cascade = !!prev && prev.liq && prev.buy === t.buy && t.q >= 0.05;
    // forced orders come in pieces (the exchange closes positions in chunks), not as one sweep
    if (t.q <= 3.5 && ((fast && t.q >= 0.15 && R() < 0.45) || (cascade && R() < 0.55)))
      t.liq = true;
    prev = t;
  }
  return trades;
}

type Design = {
  o: number;
  h: number;
  l: number;
  c: number;
  A: [number, number][];
  n: number;
  sellTop?: boolean;
};
/** A stretch of the tape: 0 stall at a level, 1 run (quick move, the break), 2 drift. */
type Seg = { f0: number; f1: number; k: 0 | 1 | 2; a: number; b: number; d: number; brk: boolean };
/** A stall that the book shows as resting size at its level (eaten when price breaks through). */
export type Stall = { f0: number; f1: number; L: number; d: number };

/** Path anchors inside a candle: open, the two extremes in a random order, close. */
function anchors(o: number, h: number, l: number, c: number, R: () => number): [number, number][] {
  const fa = 0.12 + R() * 0.3,
    fb = 0.5 + R() * 0.38;
  const lowFirst = c >= o ? R() < 0.75 : R() < 0.25;
  return [
    [0, o],
    [fa, lowFirst ? l : h],
    [fb, lowFirst ? h : l],
    [1, c],
  ];
}

/** Split the anchor path into stalls at round levels, quick runs between them and slower drifts. */
function segments(A: [number, number][], R: () => number): Seg[] {
  const out: Seg[] = [];
  for (let j = 1; j < A.length; j++) {
    const [fa, pa] = A[j - 1]!,
      [fb, pb] = A[j]!;
    const d = pb > pa ? 1 : pb < pa ? -1 : 1;
    const parts: { k: 0 | 1 | 2; a: number; b: number; w: number; brk: boolean }[] = [];
    const lo = Math.min(pa, pb) + 1.8,
      hi = Math.max(pa, pb) - 1.8;
    const lv: number[] = [];
    for (let L = Math.ceil(lo / 5) * 5; L <= hi; L += 5)
      if (R() < (L % 10 === 0 ? 0.62 : 0.34)) lv.push(L);
    if (d < 0) lv.reverse();
    let from = pa,
      afterStall = false;
    for (const L of lv.slice(0, 3)) {
      const dist = Math.abs(L - from);
      const run = R() < 0.62;
      parts.push({
        k: run ? 1 : 2,
        a: from,
        b: L,
        w: run ? 0.1 + dist * 0.006 : 0.4 + dist * 0.02,
        brk: afterStall,
      });
      parts.push({ k: 0, a: L, b: L, w: 0.35 * Math.exp(gauss(R) * 0.55), brk: false });
      from = L;
      afterStall = true;
    }
    const dist = Math.abs(pb - from);
    const run = R() < 0.55;
    parts.push({
      k: run ? 1 : 2,
      a: from,
      b: pb,
      w: run ? 0.1 + dist * 0.006 : 0.4 + dist * 0.02,
      brk: afterStall,
    });
    // a turn: price sits at the extreme for a while before it reverses (absorption)
    const next = A[j + 1];
    if (next && Math.sign(next[1] - pb) === -d)
      parts.push({ k: 0, a: pb, b: pb, w: 0.22 * Math.exp(gauss(R) * 0.5), brk: false });
    let tot = 0;
    for (const p of parts) tot += p.w;
    let f = fa;
    for (const p of parts) {
      const f1 = f + ((fb - fa) * p.w) / tot;
      out.push({ f0: f, f1, k: p.k, a: p.a, b: p.b, d, brk: p.brk });
      f = f1;
    }
  }
  return out;
}

/** Heavy-tailed trade size (BTC): many small prints, a few large ones; breaks start with a sweep. */
function tradeSize(k: 0 | 1 | 2, sweep: boolean, R: () => number) {
  let q = Math.exp(Math.log(0.045) + gauss(R) * 1.3);
  const tail = k === 1 ? 0.15 : k === 0 ? 0.09 : 0.035;
  if (R() < tail) q = 0.7 * Math.pow(1 - R() * 0.999, -1 / 1.3);
  if (k === 0) q *= 1.3;
  if (sweep) q = q * 2 + 3 + R() * R() * 34;
  return r3(clamp(q, 0.001, 85));
}

// closes the history is drawn through: a climb to the 64,100 ask wall, a first test that turns (candle 40),
// a pullback that never reaches the pulled 64,000 bid wall, and a second test (candle F)
const CTRL: [number, number][] = [
  [0, 63946],
  [7, 63922],
  [14, 63968],
  [21, 64022],
  [27, 64012],
  [33, 64058],
  [38, 64082],
  [40, 64071],
  [43, 64046],
  [47, 64030],
  [51, 64018],
  [55, 64036],
  [59, 64058],
  [62, 64070],
  [63, 64071.6],
];
function ctrlAt(i: number) {
  for (let k = 1; k < CTRL.length; k++) {
    const a = CTRL[k - 1]!,
      b = CTRL[k]!;
    if (i <= b[0]) return a[1] + (b[1] - a[1]) * smooth((i - a[0]) / (b[0] - a[0]));
  }
  return CTRL[CTRL.length - 1]![1];
}

export type World = {
  candles: Candle[];
  cols: Col[];
  orders: Order[];
  whales: Whale[];
  /** Make sure candles up to index n exist (the terminal keeps the series going). */
  ensure(n: number): void;
  /** Resting orders alive at heat column `col`. */
  ordersAt(col: number): Order[];
  /** Size (BTC) resting on book row k (price ROW0 + k .. +1) at heat column `col`, at the moment `tau`
   *  (in columns, col <= tau < col + 1; default: the column's last moment). Each level changes at its own moments,
   *  several times per column (small adds and cancels), so a live ladder never changes all at once. */
  cell(col: number, k: number, tau?: number, grain?: number): number;
  /** Fill `out` (length NROWS) with every row's size at `col` and moment `tau` (same numbers as `cell`). */
  column(col: number, out: Float32Array, tau?: number, grain?: number): void;
};

/** Size of an order at column `col` (build-up, soft variation along its length, shrinking while eaten). Orders that
 *  are not walls also take small adds and cancels at their own moments (`tau`, in columns). */
export function orderSize(o: Order, col: number, tau = col + 0.999) {
  if (col < o.c0 || col >= o.c1) return 0;
  const k = col - o.c0;
  let s = o.size * (k < o.ramp ? (k + 1) / (o.ramp + 1) : 1);
  if (o.vary) s *= 1 + o.vary * (2 * vn(o.seed, col / 7) - 1);
  if (!o.keep) s *= 0.74 + 0.5 * hash(o.seed, Math.floor(tau * (1 + hash(o.seed, 3) * 2)));
  if (o.keep && o.end === 1 && o.c1 - col <= 2) s *= (o.c1 - col) / 3; // a wall pulled: thins over its last seconds
  if (o.end === 2 && col >= o.eat) s *= 1 - (0.85 * (col - o.eat + 1)) / (o.c1 - o.eat + 1);
  return s;
}

export function createWorld(): World {
  const R = mulberry(20261223);
  const RB = mulberry(7717);
  const candles: Candle[] = [];
  const cols: Col[] = [];
  const orders: Order[] = [];
  const whales: Whale[] = [];
  const active = new Map<number, Order>(); // row key (price) -> order
  const CH = 64; // order index chunk (columns)
  const chunks: Order[][] = [];
  let cvd = 0;

  // persistent texture of the book along price: some rows always hold a little more
  const rowBase = new Float32Array(NROWS);
  for (let k = 0; k < NROWS; k++) {
    const p = ROW0 + k * BROW;
    rowBase[k] =
      0.45 +
      1.5 * Math.pow(vn(11, k * 0.43), 2) +
      0.8 * vn(12, k * 0.085) +
      (p % 5 === 0 ? 0.35 : 0) +
      (p % 10 === 0 ? 0.45 : 0) +
      (p % 25 === 0 ? 0.6 : 0);
  }

  function makeTrades(d: Design, rng: () => number): { trades: Trade[]; stalls: Stall[] } {
    const { h, l, c, o, A } = d;
    const segs = segments(A, rng);
    const n = d.n;
    // trades per segment: runs are bursts, stalls busy, drifts quiet
    const lam = [2.3, 7, 0.75];
    const e = segs.map((s) => lam[s.k]! * (s.f1 - s.f0));
    const et = e.reduce((x, y) => x + y, 0) || 1;
    const cnt = e.map((x) => Math.floor((x / et) * (n - 2)));
    let left = n - 2 - cnt.reduce((x, y) => x + y, 0);
    const rem = e
      .map((x, j) => [(x / et) * (n - 2) - cnt[j]!, j] as const)
      .sort((a, b) => b[0] - a[0]);
    for (let j = 0; left > 0; j = (j + 1) % rem.length, left--) cnt[rem[j]![1]]!++;
    const out: Trade[] = [{ f: 0.004, p: o, q: tradeSize(2, false, rng), buy: rng() < 0.5 }];
    let prev = o,
      walk = 0;
    segs.forEach((s, j) => {
      const m = cnt[j]!;
      if (!m) return;
      // clustered times: a few bursts per segment, each a quick run of prints
      const span = s.f1 - s.f0;
      const parents: number[] = [];
      const np = Math.max(1, Math.round(m * (s.k === 1 ? 0.2 : 0.3)));
      for (let q = 0; q < np; q++) parents.push(s.f0 + rng() * span);
      const fs: number[] = [];
      for (let q = 0; q < m; q++) {
        const base = q < np ? parents[q]! : parents[Math.floor(rng() * np)]!;
        const off = q < np ? 0 : -Math.log(1 - rng() * 0.999) * span * 0.035;
        fs.push(clamp(base + off, s.f0 + 1e-4, s.f1 - 1e-4));
      }
      fs.sort((x, y) => x - y);
      let first = true;
      for (const f of fs) {
        const u = span > 0 ? (f - s.f0) / span : 1;
        let p: number, buy: boolean;
        if (s.k === 1) {
          // run: monotonic towards its end level, a tick or two of noise, never past it
          const v = s.a + (s.b - s.a) * Math.pow(u, 0.85) + (rng() - 0.5) * 0.4;
          p = s.d > 0 ? Math.min(v, s.b) : Math.max(v, s.b);
          buy = s.d > 0 ? rng() < 0.86 : rng() < 0.14;
        } else if (s.k === 0) {
          // stall: bid/ask bounce at the level, the attacking side mostly, now and then a pullback
          const attack = rng() < 0.6;
          buy = s.d > 0 ? attack : !attack;
          if (rng() < 0.16) {
            p = s.a - s.d * (0.2 + rng() * 1.4);
            buy = s.d < 0;
          } else p = s.d > 0 ? (buy ? s.a : s.a - 0.1) : buy ? s.a + 0.1 : s.a;
        } else {
          // drift: a slow, mean-reverting walk around the line between its ends
          walk = walk * 0.9 + gauss(rng) * 0.5;
          const v = s.a + (s.b - s.a) * u + walk;
          p = clamp(v, Math.min(s.a, s.b) - 2.5, Math.max(s.a, s.b) + 2.5);
          buy = p > prev ? rng() < 0.82 : p < prev ? rng() < 0.18 : rng() < 0.5;
        }
        p = r1(clamp(r1(p), l, h));
        if (d.sellTop && p >= h - 10 && rng() < 0.4) buy = false;
        const sweep = s.k === 1 && s.brk && first;
        out.push({ f, p, q: tradeSize(s.k, sweep, rng), buy });
        // a break opens with two or three large prints
        if (sweep && rng() < 0.6) first = true;
        else first = false;
        prev = p;
      }
    });
    out.push({ f: 0.996, p: c, q: tradeSize(2, false, rng), buy: c >= prev });
    // exact extremes: the print nearest each extreme's anchor time sits exactly there
    const fH = A.find((x) => x[1] === h)?.[0] ?? 0.5,
      fL = A.find((x) => x[1] === l)?.[0] ?? 0.5;
    const near = (fx: number, not: number) => {
      let bi = 1,
        bd = 9;
      for (let k = 1; k < out.length - 1; k++)
        if (k !== not && Math.abs(out[k]!.f - fx) < bd) {
          bd = Math.abs(out[k]!.f - fx);
          bi = k;
        }
      return bi;
    };
    if (!out.some((t) => t.p === h)) out[near(fH, -1)]!.p = h;
    if (!out.some((t) => t.p === l)) {
      const iH = out.findIndex((t) => t.p === h);
      out[near(fL, iH)]!.p = l;
    }
    const stalls: Stall[] = [];
    for (const s of segs)
      if (s.k === 0 && s.f1 - s.f0 > 0.03) stalls.push({ f0: s.f0, f1: s.f1, L: s.a, d: s.d });
    return { trades: out, stalls };
  }

  function finish(i: number, trades: Trade[]): Candle {
    let h = -1e9,
      l = 1e9,
      buy = 0,
      sell = 0;
    for (const t of trades) {
      if (t.p > h) h = t.p;
      if (t.p < l) l = t.p;
      if (t.buy) buy += t.q;
      else sell += t.q;
      if (t.q * t.p >= WHALE_USD) whales.push({ i, f: t.f, p: t.p, usd: t.q * t.p, buy: t.buy });
    }
    const { rows, poc } = rowsOf(trades);
    cvd += buy - sell;
    const o = trades[0]!.p,
      c = trades[trades.length - 1]!.p;
    const { liqL, liqS } = liqOf(trades);
    return {
      i,
      o,
      h: r1(h),
      l: r1(l),
      c,
      trades,
      buy: r3(buy),
      sell: r3(sell),
      rows,
      poc,
      cvd: r3(cvd),
      liqL,
      liqS,
      radar: null,
      radarSide: 0,
    };
  }

  function index(o: Order) {
    const a = Math.floor(o.c0 / CH),
      b = Math.floor((o.c1 - 1) / CH);
    for (let k = Math.max(0, a); k <= b; k++) (chunks[k] ??= []).push(o);
  }
  function end(o: Order, col: number, how: 1 | 2) {
    o.c1 = Math.max(col, o.c0 + 1);
    o.end = how;
    if (how === 2 && o.eat === Infinity) o.eat = o.c1 - 1;
    active.delete(o.p);
    index(o);
  }
  function place(p: number, side: number, c0: number, size: number, opt: Partial<Order> = {}) {
    const old = active.get(p);
    if (old) end(old, c0, 1);
    const o: Order = {
      p,
      side,
      c0,
      c1: Infinity,
      size,
      end: 0,
      ramp: Math.floor(RB() * 2),
      eat: Infinity,
      vary: 0.12 + RB() * 0.2,
      seed: 1000 + orders.length,
      life: c0 + Math.round(18 * Math.exp(gauss(RB) * 1.0)),
      keep: false,
      ...opt,
    };
    orders.push(o);
    active.set(p, o);
    return o;
  }

  function addCols(cd: Candle, stalls: Stall[]) {
    const base = cd.i * CPC;
    // resting size where the tape stalls: shown a little before price gets there, eaten when it breaks
    for (const s of stalls) {
      if (Math.abs(s.L - WALL_ASK) < 3 || Math.abs(s.L - WALL_BID) < 3) continue;
      if (s.L !== Math.round(s.L)) continue;
      const lead = 3 + Math.floor(RB() * 9);
      const c0 = Math.max(base, base + Math.floor(s.f0 * CPC) - lead);
      if (active.has(s.L)) continue;
      place(s.L, s.d, c0, r3(14 + RB() * 34), {
        keep: true,
        life: base + Math.floor(s.f1 * CPC) + 2 + Math.floor(RB() * 10),
      });
    }
    for (let k = 0; k < CPC; k++) {
      let hi = -1e9,
        lo = 1e9,
        mid = NaN,
        n = 0,
        v = 0;
      for (const t of cd.trades) {
        if (t.f < k / CPC || t.f >= (k + 1) / CPC) continue;
        if (t.p > hi) hi = t.p;
        if (t.p < lo) lo = t.p;
        mid = t.p;
        n++;
        v += t.q;
      }
      const prev = cols[cols.length - 1];
      if (!n) {
        mid = prev ? prev.mid : cd.o;
        hi = lo = mid;
      }
      cols.push({ mid, hi, lo, n, v: r3(v) });
      book(cols.length - 1);
    }
  }

  let wallAsk: Order | null = null,
    wallBid: Order | null = null;
  function book(col: number) {
    const cl = cols[col]!;
    for (const o of [...active.values()]) {
      if (o.c0 > col) continue;
      const touch = o.side > 0 ? cl.hi >= o.p - 0.05 : cl.lo <= o.p + 0.05;
      const through = cl.n > 0 && (o.side > 0 ? cl.hi > o.p + 0.05 : cl.lo < o.p - 0.05);
      if (touch && cl.n > 0 && o.eat === Infinity) o.eat = col;
      const big = o === wallAsk || o === wallBid;
      if (through) end(o, col, 2);
      else if (!big && col >= o.life) end(o, col, 1);
      else if (!big && Math.abs(o.p - cl.mid) > 150) end(o, col, 1);
    }
    const ci = Math.floor(col / CPC);
    if (ci === 28 && col % CPC === 0)
      wallAsk = place(WALL_ASK, 1, col, WALL_ASK_SIZE, {
        ramp: 8,
        vary: 0.035,
        keep: true,
        life: Infinity,
      });
    if (ci === 34 && col % CPC === 0)
      wallBid = place(WALL_BID, -1, col, WALL_BID_SIZE, {
        ramp: 8,
        vary: 0.035,
        keep: true,
        life: Infinity,
      });
    if (ci === 47 && col % CPC === 6 && wallBid && wallBid.c1 === Infinity) end(wallBid, col, 1);
    // new resting orders: mostly small, bigger on round levels, more of them near price
    const mid = Math.round(cl.mid);
    for (let p = mid - 120; p <= mid + 120; p++) {
      if (p < ROW0 || p >= ROW0 + NROWS * BROW) continue;
      if (active.has(p)) continue;
      if (p <= cl.hi + 0.5 && p >= cl.lo - 0.5) continue;
      if (ci >= 34 && Math.abs(p - WALL_BID) < 6) continue; // keep the pulled wall's level readable
      if (Math.abs(p - WALL_ASK) < 2) continue;
      const dist = Math.abs(p - cl.mid);
      const r25 = p % 25 === 0,
        r10 = p % 10 === 0,
        r5 = p % 5 === 0;
      const zk = vn2(13, col / 34, (p - ROW0) * 0.05);
      const pOn =
        (r25 ? 0.03 : r10 ? 0.018 : r5 ? 0.009 : 0.0024) *
        (dist < 25 ? 1.5 : 1) *
        (0.25 + 2.4 * zk * zk);
      if (RB() >= pOn) continue;
      let size = Math.exp(Math.log(5) + gauss(RB) * 0.7) * (1 + dist / 90);
      if (r25 && RB() < 0.3) size = 22 + RB() * 50;
      else if (r10 && RB() < 0.25) size = 12 + RB() * 22;
      place(p, p > cl.mid ? 1 : -1, col, r3(size));
    }
  }

  function design(i: number): Design {
    const o = candles.length ? candles[candles.length - 1]!.c : 63951.4;
    if (i === F) {
      // the second test: dips, rallies to just under the wall, trades there for a while, then sells off
      const A: [number, number][] = [
        [0, o],
        [0.13, 64047.9],
        [0.42, 64089.5],
        [0.53, 64098.6],
        [0.64, 64090.2],
        [0.76, 64095.1],
        [1, 64059.3],
      ];
      return { o, l: 64047.9, h: 64098.6, c: 64059.3, A, n: 156, sellTop: true };
    }
    let c = r1(ctrlAt(i) + (R() - 0.5) * 9);
    if (i === F - 1) c = 64071.6;
    let h = Math.max(o, c) + R() * R() * 22 + 2.5,
      l = Math.min(o, c) - R() * R() * 22 - 2.5;
    if (i === 40) h = 64097.4;
    h = Math.min(h, WALL_ASK - 1.6 - R() * 3);
    if (i >= 34 && i <= 50) l = Math.max(l, WALL_BID + 4 + R() * 6);
    h = r1(Math.max(h, o, c));
    l = r1(Math.min(l, o, c));
    return {
      o,
      h,
      l,
      c,
      A: anchors(o, h, l, c, R),
      n: 70 + Math.floor(R() * 90),
      sellTop: i === 40,
    };
  }

  function addCandle(i: number) {
    let d: Design;
    if (i <= F) d = design(i);
    else {
      // the live continuation: a calm random walk that stays under the ask wall
      const prev = candles[candles.length - 1]!;
      const o = prev.c;
      let c = r1(o + gauss(R) * 9 + (64040 - o) * 0.04);
      c = Math.min(c, WALL_ASK - 6);
      let h = Math.max(o, c) + R() * R() * 14 + 0.6,
        l = Math.min(o, c) - R() * R() * 14 - 0.6;
      h = Math.min(h, WALL_ASK - 1.2);
      h = r1(Math.max(h, o, c));
      l = r1(Math.min(l, o, c));
      d = { o, h, l, c, A: anchors(o, h, l, c, R), n: 80 + Math.floor(R() * 80) };
    }
    const made = makeTrades(d, mulberry(9000 + i * 31));
    const stalls = made.stalls;
    // candle F keeps its exact prints (the page quotes its footprint); every other candle gets a whole footprint
    let trades = i === F ? made.trades : fillRows(made.trades, d.l, d.h, mulberry(6100 + i * 13));
    if (i === F) {
      // two marked prints in the focus candle: a buy on the way up and a whale sell at the top
      const up = trades.find((t) => t.f > 0.3 && t.buy);
      if (up) up.q = 5.214;
      const top = trades.find((t) => t.p === d.h);
      if (top) {
        top.q = 8.406;
        top.buy = false;
      }
      // under the wall the sellers keep hitting the bid: the top row is where most of the candle traded
      for (const t of trades) if (t.p >= d.h - 4 && !t.buy && t !== top) t.q = r3(t.q * 2.6 + 0.4);
    }
    trades = markForced(trades, mulberry(5100 + i * 7));
    const cd = finish(i, trades);
    candles.push(cd);
    addCols(cd, stalls);
    // Flow Radar marks: the two tests of the wall, plus a simple delta rule on the rest
    if (i === 40 || i === F) {
      cd.radar = "Absorption";
      cd.radarSide = -1;
    } else if (i > 3 && (i < 35 || i > 45) && (i < F - 4 || i > F + 3)) {
      const d0 = cd.buy - cd.sell;
      const prev = candles.slice(-4, -1);
      const avg = prev.reduce((s, k) => s + Math.abs(k.buy - k.sell), 0) / Math.max(1, prev.length);
      if (
        Math.abs(d0) > 2.6 * avg &&
        Math.abs(d0) > 14 &&
        Math.sign(d0) === Math.sign(cd.c - cd.o)
      ) {
        const recent = candles.slice(-8, -1).some((k) => k.radar);
        if (!recent) {
          cd.radar = "Flow Momentum";
          cd.radarSide = Math.sign(d0);
        }
      }
    }
  }

  for (let i = 0; i <= F; i++) addCandle(i);

  function ordersAt(col: number): Order[] {
    const out: Order[] = [];
    for (const o of chunks[Math.floor(col / CH)] ?? []) if (o.c0 <= col && o.c1 > col) out.push(o);
    for (const o of active.values()) if (o.c0 <= col) out.push(o);
    return out;
  }
  /** Low-level liquidity on every row: persistent along price, slowly changing in time, thinner right at the price
   *  (it trades there), thicker further away. Two kinds of fast change: market makers re-quote whole stretches of the
   *  book at once (a per-column factor that is smooth along price: the fine vertical grain of a real heatmap), and
   *  each level gets small adds and cancels at its own moments (`tau`). */
  function ground(col: number, k: number, mid: number, tau: number, grain = 1) {
    const p = ROW0 + (k + 0.5) * BROW;
    const dist = Math.abs(p - mid);
    // zones where liquidity clusters (tens of rows tall), drifting slowly
    const z = vn2(13, col / 34, k * 0.05);
    const zone = 0.4 + 2.6 * z * z * z;
    const slow = 0.65 + 0.7 * vn2(14, col / 14, k * 0.2);
    return (
      1.25 *
      rowBase[k]! *
      zone *
      slow *
      streakAt(col, k, grain) *
      churn(k, tau) *
      near(dist) *
      (1 + dist / 160)
    );
  }
  /** Market makers re-quote stretches of the book at once: smooth along price, new every column. */
  /** `grain` < 1 softens the re-quoting (the DOM reads the book through it: a ladder does not jump as a whole
   *  every column, while the heatmap shows the full grain). */
  function streakAt(col: number, k: number, grain = 1) {
    const sv = vn2(15, col / 1.7, k / 11);
    const v = (0.42 + 2.6 * sv * sv * sv) * (0.82 + 0.36 * hash(col * 13 + 5, 7));
    return grain === 1 ? v : Math.pow(v / 0.85, grain) * 0.85;
  }
  /** Small adds and cancels: a level's size steps at its own random moments, 1.5 to 5 times per column. */
  function churn(k: number, tau: number) {
    const rate = 1.5 + 3.5 * hash(k, 91);
    const e = Math.floor(tau * rate + hash(k, 92));
    return 0.8 + 0.4 * hash(k * 131 + e, 93);
  }
  /** The same re-quoting grain on resting orders (milder on walls), so bands read as textured, not as pills. */
  const orderGrain = (o: Order, col: number, k: number, grain = 1) =>
    o.keep ? 0.8 + 0.2 * streakAt(col, k, grain) : 0.3 + 0.7 * streakAt(col, k, grain);
  const near = (dist: number) => 0.3 + 0.7 * smooth(clamp(dist / 6, 0, 1));
  const tauOf = (col: number, tau?: number) =>
    tau === undefined || !(tau >= col) || tau >= col + 1 ? col + 0.999 : tau;
  const colMid = (col: number) => {
    const cl = cols[Math.min(col, cols.length - 1)];
    return cl ? cl.mid : 64040;
  };
  const world: World = {
    candles,
    cols,
    orders,
    whales,
    ensure(n: number) {
      const cap = Math.min(n, F + 600);
      while (candles.length <= cap) addCandle(candles.length);
    },
    ordersAt,
    cell(col, k, tau, grain = 1) {
      const t = tauOf(col, tau);
      let s = ground(col, k, colMid(col), t, grain);
      const p = ROW0 + k * BROW;
      for (const o of ordersAt(col))
        if (o.p === p) s += orderSize(o, col, t) * orderGrain(o, col, k, grain);
      return s;
    },
    column(col, out, tau, grain = 1) {
      const t = tauOf(col, tau);
      const mid = colMid(col);
      for (let k = 0; k < NROWS; k++) out[k] = ground(col, k, mid, t, grain);
      for (const o of ordersAt(col)) {
        const k = Math.round((o.p - ROW0) / BROW);
        if (k >= 0 && k < NROWS)
          out[k] = out[k]! + orderSize(o, col, t) * orderGrain(o, col, k, grain);
      }
    },
  };
  return world;
}
