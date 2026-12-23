// Landing v6: one shared, seeded demo market for the whole first page.
// The hero builds candle `F` from its trades, the scroll story opens that same candle (footprint, DOM, heatmap)
// and the touchable terminal continues the same series. Nothing here touches the DOM. All values are demo data.

export type Trade = { f: number; p: number; q: number; buy: boolean };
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
export type Order = {
  p: number;
  side: number;
  c0: number;
  c1: number;
  size: number;
  end: 0 | 1 | 2;
};
export type Col = { mid: number; hi: number; lo: number };
export type Whale = { i: number; f: number; p: number; usd: number; buy: boolean };

/** Index of the candle the hero builds and the scroll story opens. */
export const F = 64;
/** Footprint row (USD), heatmap row (USD), heatmap columns per candle. */
export const FP_STEP = 5;
export const HROW = 2.5;
export const CPC = 4;
/** The ask wall the story talks about, and the bid wall that gets pulled. */
export const WALL_ASK = 64100;
export const WALL_BID = 64000;
const WALL_ASK_SIZE = 182.4;
const WALL_BID_SIZE = 146.2;
const OPEN_MIN = 13 * 60 + 20; // candle 0 opens 13:20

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

type Design = {
  o: number;
  h: number;
  l: number;
  c: number;
  A: [number, number][];
  n: number;
  sellTop?: boolean;
};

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
  /** Orders resting at heat column `col` (end exclusive). */
  bookAt(col: number): { asks: Map<number, number>; bids: Map<number, number> };
};

export function createWorld(): World {
  const R = mulberry(20261223);
  const RB = mulberry(7717);
  const RL = mulberry(4242);
  const candles: Candle[] = [];
  const cols: Col[] = [];
  const orders: Order[] = [];
  const whales: Whale[] = [];
  const active = new Map<number, Order>(); // row key (price*10) -> order
  let cvd = 0;

  function makeTrades(d: Design, rng: () => number): Trade[] {
    const { o, h, l, c, A } = d;
    const ph1 = rng() * 6.28,
      ph2 = rng() * 6.28;
    const amp = Math.max(1.2, (h - l) * 0.08);
    const path = (f: number) => {
      let k = 1;
      while (k < A.length - 1 && f > A[k]![0]) k++;
      const a = A[k - 1]!,
        b = A[k]!;
      const u = b[0] > a[0] ? (f - a[0]) / (b[0] - a[0]) : 1;
      const base = a[1] + (b[1] - a[1]) * smooth(clamp(u, 0, 1));
      const env = Math.sin(Math.PI * clamp(u, 0, 1));
      return clamp(
        base + amp * env * (0.6 * Math.sin(ph1 + f * 41) + 0.4 * Math.sin(ph2 + f * 97)),
        l,
        h,
      );
    };
    const n = d.n;
    const fs: number[] = [];
    for (let k = 0; k < n; k++) fs.push(rng());
    fs.sort((a, b) => a - b);
    fs[0] = 0.004;
    fs[n - 1] = 0.996;
    // the trades nearest the anchors that sit on the high and the low print exactly there
    const fH = A.find((x) => x[1] === h)?.[0] ?? 0.5,
      fL = A.find((x) => x[1] === l)?.[0] ?? 0.5;
    const iH = Math.max(1, Math.min(n - 2, Math.round(fH * n))),
      iL0 = Math.max(1, Math.min(n - 2, Math.round(fL * n))),
      iL = iL0 === iH ? (iH > 1 ? iH - 1 : iH + 1) : iL0;
    const fTop = fH;
    const out: Trade[] = [];
    let prev = o;
    for (let k = 0; k < n; k++) {
      const f = fs[k]!;
      let p = r1(path(f) + (rng() - 0.5) * 1.2);
      if (k === 0) p = o;
      else if (k === n - 1) p = c;
      else if (k === iH) p = h;
      else if (k === iL) p = l;
      p = r1(clamp(p, l, h));
      let buy: boolean;
      if (p > prev) buy = rng() < 0.84;
      else if (p < prev) buy = rng() < 0.16;
      else buy = rng() < 0.5;
      if (d.sellTop && f > fTop && rng() < 0.3) buy = false;
      if (d.sellTop && p >= h - 10 && rng() < 0.4) buy = false;
      let q = Math.exp(Math.log(0.36) + gauss(rng) * 1.0);
      if (rng() < 0.012) q = 3.2 + rng() * 5.5;
      q = r3(clamp(q, 0.002, 12));
      out.push({ f, p, q, buy });
      prev = p;
    }
    return out;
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
      if (t.q * t.p >= 300000) whales.push({ i, f: t.f, p: t.p, usd: t.q * t.p, buy: t.buy });
    }
    const { rows, poc } = rowsOf(trades);
    cvd += buy - sell;
    const o = trades[0]!.p,
      c = trades[trades.length - 1]!.p;
    const mv = c - o;
    const liqL = Math.round((mv < 0 ? -mv * 5200 : 0) + RL() * RL() * 60000);
    const liqS = Math.round((mv > 0 ? mv * 4600 : 0) + RL() * RL() * 60000);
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

  function addCols(cd: Candle) {
    for (let k = 0; k < CPC; k++) {
      let hi = -1e9,
        lo = 1e9,
        mid = cd.o;
      for (const t of cd.trades) {
        if (t.f < k / CPC || t.f >= (k + 1) / CPC) continue;
        if (t.p > hi) hi = t.p;
        if (t.p < lo) lo = t.p;
        mid = t.p;
      }
      const prev = cols[cols.length - 1];
      if (hi < lo) {
        hi = lo = prev ? prev.mid : cd.o;
        mid = hi;
      }
      cols.push({ mid, hi, lo });
      book(cols.length - 1);
    }
  }

  const key = (p: number) => Math.round(p * 10);
  function place(p: number, side: number, c0: number, size: number) {
    const old = active.get(key(p));
    if (old) {
      old.c1 = c0;
      old.end = 1;
    }
    const o: Order = { p, side, c0, c1: Infinity, size, end: 0 };
    orders.push(o);
    active.set(key(p), o);
    return o;
  }
  let wallAsk: Order | null = null,
    wallBid: Order | null = null;
  function book(col: number) {
    const cl = cols[col]!;
    // eaten when price trades through, pulled at random (walls rarely)
    for (const [k, o] of active) {
      const eaten = o.side > 0 ? cl.hi >= o.p : cl.lo <= o.p;
      const big = o === wallAsk || o === wallBid;
      if (eaten || (!big && RB() < 0.011)) {
        o.c1 = col;
        o.end = eaten ? 2 : 1;
        active.delete(k);
      }
    }
    const ci = Math.floor(col / CPC);
    if (ci === 28 && col % CPC === 0) wallAsk = place(WALL_ASK, 1, col, WALL_ASK_SIZE);
    if (ci === 34 && col % CPC === 0) wallBid = place(WALL_BID, -1, col, WALL_BID_SIZE);
    if (ci === 47 && col % CPC === 2 && wallBid && wallBid.c1 === Infinity) {
      wallBid.c1 = col;
      wallBid.end = 1;
      active.delete(key(WALL_BID));
    }
    const base = Math.round(cl.mid / HROW) * HROW;
    for (let p = base - 110; p <= base + 110; p += HROW) {
      const pp = r1(p);
      if (active.has(key(pp))) continue;
      if (pp <= cl.hi && pp >= cl.lo) continue;
      if (ci >= 34 && Math.abs(pp - WALL_BID) < 6) continue; // keep the pulled wall's level readable
      const dist = Math.abs(pp - cl.mid);
      const r25 = Math.abs(pp % 25) < 0.01,
        r10 = Math.abs(pp % 10) < 0.01;
      const pOn = (r25 ? 0.05 : r10 ? 0.034 : 0.019) * (dist < 30 ? 1.4 : 1);
      if (RB() >= pOn) continue;
      let size = Math.exp(Math.log(1.1) + gauss(RB) * 0.95) * (1 + dist / 90);
      if (r25 && RB() < 0.45) size = 18 + RB() * 46;
      else if (r10 && RB() < 0.3) size = 8 + RB() * 18;
      place(pp, pp > cl.mid ? 1 : -1, col, r3(size));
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
    const trades = makeTrades(d, mulberry(9000 + i * 31));
    if (i === F) {
      // two marked prints in the focus candle: a buy on the way up and a whale sell at the top
      const up = trades.find((t) => t.f > 0.3 && t.buy);
      if (up) up.q = 5.214;
      const top = trades.find((t) => t.p === d.h);
      if (top) {
        top.q = 8.406;
        top.buy = false;
      }
    }
    const cd = finish(i, trades);
    candles.push(cd);
    addCols(cd);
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

  const world: World = {
    candles,
    cols,
    orders,
    whales,
    ensure(n: number) {
      const cap = Math.min(n, F + 600);
      while (candles.length <= cap) addCandle(candles.length);
    },
    bookAt(col: number) {
      const asks = new Map<number, number>(),
        bids = new Map<number, number>();
      for (const o of orders) {
        if (o.c0 > col || o.c1 <= col) continue;
        const m = o.side > 0 ? asks : bids;
        m.set(o.p, (m.get(o.p) ?? 0) + o.size);
      }
      return { asks, bids };
    },
  };
  return world;
}
