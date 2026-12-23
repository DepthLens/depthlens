/* DepthLens landing — heatmap v13. A simulated order book drawn the way the terminal draws it:
   near-black navy ground, one crisp cell per price level per time step, the terminal's own colour scale.
   Orders arrive, get topped up, thin out, get eaten where price touches them, or get pulled.
   Pure: every frame depends only on (w, h, t).
   Typed port of the approved v13 preview; frames are pixel-identical to it (checked at every figure size, dpr 1 and 2). */

import type { Ctx, RGB, CanvasFactory } from "./types";

/** A trade drawn as a bubble: column, price, notional (USDT) and buy share 0-1. */
export interface Trade {
  c: number;
  p: number;
  notional: number;
  buy: number;
}
/** One print in the Time & Sales list. */
export interface TapeTrade {
  c: number;
  price: number;
  coin: number;
  buy: boolean;
}
/** One loop of the simulated book: q[c * R + r] resting BTC, trades, story labels and the tape. */
export interface Book {
  q: Float32Array;
  trades: Trade[];
  labels: { c: number; p: number; text: string }[];
  eatEnd: number;
  tape: TapeTrade[];
}
type Side = "ask" | "bid";
interface Wall {
  p: number;
  side: Side;
  start: number;
  end: number | null;
  status: "active" | "held" | "pulled" | "broken";
  size: number;
}
export interface DrawOpts {
  walls?: boolean;
  story?: boolean;
}
export type Layout = ReturnType<typeof layout>;
export type HeatModel = ReturnType<typeof build>;

let makeCanvas: CanvasFactory = function (w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
};
function setCanvasFactory(f: CanvasFactory) {
  makeCanvas = f;
}

const FAMILY =
  '"DL Inter", Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const font = (wt: number, px: number) => wt + " " + px + "px " + FAMILY;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const sstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
function rng(seed: number) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const fmt = (p: number) => Math.round(p).toLocaleString("en-US");
const fmtP = (p: number) =>
  p.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

const COL = {
  page: "#0b0d11",
  heatBg: [5, 11, 24], // the terminal's --heat-bg
  text: "#e9ebef",
  soft: "rgba(233,235,239,0.80)",
  faint: "rgba(233,235,239,0.32)",
  up: [56, 186, 138],
  down: [226, 98, 108],
};
const rgba = (c: RGB, a: number) => "rgba(" + c[0] + "," + c[1] + "," + c[2] + "," + a + ")";

/* ---------- the terminal's colour scale (src/lib/heatmap-data.ts, colorFor) ---------- */
const STOPS: [number, RGB][] = [
  [0, [8, 14, 24]],
  [0.15, [12, 32, 68]],
  [0.28, [18, 62, 130]],
  [0.42, [24, 115, 200]],
  [0.56, [50, 175, 240]],
  [0.7, [110, 220, 255]],
  [0.82, [255, 228, 25]],
  [0.93, [255, 165, 0]],
  [1, [255, 255, 245]],
];
function colorFor(t: number): RGB {
  const x = clamp(t, 0, 1);
  for (let i = 1; i < STOPS.length; i++) {
    const p1 = STOPS[i]![0];
    if (x <= p1!) {
      const p0 = STOPS[i - 1]![0],
        c0 = STOPS[i - 1]![1],
        c1 = STOPS[i]![1];
      const f = (x - p0!) / (p1! - p0!);
      return [0, 1, 2].map((k) => Math.round(c0![k]! + (c1![k]! - c0![k]!) * f));
    }
  }
  return STOPS[STOPS.length - 1]![1];
}
const LUT_N = 1024;
const LUT = (function () {
  const t = new Uint8ClampedArray(LUT_N * 3);
  for (let i = 0; i < LUT_N; i++) {
    const c = colorFor(i / (LUT_N - 1));
    t[i * 3] = c![0]!;
    t[i * 3 + 1] = c![1]!;
    t[i * 3 + 2] = c![2]!;
  }
  return t;
})();
// log scale like the terminal's scalePos; gamma keeps ordinary depth dark blue, only walls reach yellow.
const SCALE = { lo: 0.15, hi: 92, gamma: 1.6 };
function scalePos(v: number) {
  if (!(v > 0)) return 0;
  const t = clamp(
    (Math.log1p(v) - Math.log1p(SCALE.lo)) / (Math.log1p(SCALE.hi) - Math.log1p(SCALE.lo)),
    0,
    1,
  );
  return Math.pow(t, SCALE.gamma);
}

/* ---------- the market ---------- */
// the terminal's bubble rule (src/lib/heatmap-bubbles.ts, bubbleRadius): radius from the trade's notional
const TRADE_MIN = 60000;
const bubbleRadius = (notional: number) =>
  notional < TRADE_MIN ? 0 : Math.min(21, Math.max(3, Math.sqrt(notional / 20000)));
const HB = { L: 1200, tick: 1, pHi: 64372, pLo: 64030, colsPerSec: 7, rest: 74 };
const R = Math.round((HB.pHi - HB.pLo) / HB.tick);
const rowOf = (p: number) => Math.floor((HB.pHi - p) / HB.tick);
const priceOfRow = (r: number) => HB.pHi - (r + 0.5) * HB.tick;
const WALL = { ask: 64300, bid: 64105, spoof: 64262, eat: 64176 };
const EVENTS = { spoofOn: 372, spoofPull: 503, eatOn: 598 };

// price path over one loop: a planned route through the walls plus a noisy walk, periodic so it loops without a seam
const KEYS: [number, number][] = [
  [0, 64160],
  [90, 64204],
  [160, 64184],
  [260, 64238],
  [330, 64221],
  [420, 64236],
  [500, 64243],
  [572, 64291],
  [625, 64258],
  [700, 64214],
  [756, 64181],
  [792, 64177],
  [835, 64142],
  [884, 64112],
  [950, 64151],
  [1040, 64129],
  [1120, 64170],
  [1200, 64160],
];
const PATH = (function () {
  const L = HB.L,
    out = new Float64Array(L),
    rnd = rng(9011);
  // periodic walk (bridge): increments with zero sum
  const inc = new Float64Array(L);
  let s = 0;
  for (let i = 0; i < L; i++) {
    const burst = rnd() < 0.12 ? 2.4 : 1;
    inc[i] = (rnd() - 0.5) * 2.1 * burst;
    s += inc[i]!;
  }
  let w = 0;
  const walk = new Float64Array(L);
  for (let i = 0; i < L; i++) {
    walk[i] = w;
    w += inc[i]! - s / L;
  }
  // keep the walk local: subtract a moving average so it wiggles but never drifts across a wall
  const sm = new Float64Array(L);
  for (let i = 0; i < L; i++) {
    let a = 0;
    for (let k = -30; k <= 30; k++) a += walk[(i + k + L) % L]!;
    sm[i] = walk[i]! - a / 61;
  }
  for (let i = 0; i < L; i++) {
    let k = 0;
    while (KEYS[k + 1]![0]! < i) k++;
    const [c0, p0] = KEYS[k]!,
      [c1, p1] = KEYS[k + 1]!;
    const f = (i - c0) / (c1 - c0);
    const base = lerp(p0, p1, f * f * (3 - 2 * f));
    const quiet = i > 740 && i < 800 ? 0.35 : 1; // grind slowly through the wall that gets eaten
    out[i] = clamp(base + sm[i]! * 1.6 * quiet, WALL.bid + 3.2, WALL.ask - 3.2);
  }
  return out;
})();
function priceAt(c: number) {
  const L = HB.L;
  const x = ((c % L) + L) % L;
  const i = Math.floor(x),
    f = x - i;
  return lerp(PATH[i]!, PATH[(i + 1) % L]!, f);
}

// one loop of book: q[c * R + r]; trades as bubbles; story events found from the book itself
let BOOK: Book | null = null;
function buildBook(): Book {
  if (BOOK) return BOOK;
  const L = HB.L,
    q = new Float32Array(L * R),
    rnd = rng(4242);
  const add = (c: number, r: number, v: number) => {
    if (r < 0 || r >= R) return;
    q[(((c % L) + L) % L) * R + r]! += v;
  };
  // first column at which price trades at or through p, from column s on (side: +1 ask above, -1 bid below)
  const hitAt = (p: number, side: number, s: number, maxLen: number) => {
    for (let k = 0; k < maxLen; k++) {
      const pc = PATH[(s + k) % L];
      if (side > 0 ? pc! >= p - 0.5 : pc! <= p + 0.5) return k;
    }
    return maxLen;
  };
  const lognorm = (med: number, sig: number) =>
    med * Math.exp(sig * Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(2 * Math.PI * rnd()));
  const placeOrder = (
    s: number,
    p: number,
    side: number,
    len: number,
    qty: number,
    steps: boolean,
    pullNear: number,
  ) => {
    const r = rowOf(p);
    const hit = hitAt(p, side, s, len);
    let end = Math.min(len, hit);
    // some resting orders get pulled as price comes close
    if (pullNear) {
      for (let k = 0; k < end; k++) {
        if (Math.abs(PATH[(s + k) % L]! - p) < pullNear) {
          end = k;
          break;
        }
      }
    }
    let lvl = qty,
      nSteps = 0,
      nextStep = steps ? Math.floor(end * (0.2 + 0.5 * rnd())) : end + 1;
    for (let k = 0; k < end; k++) {
      if (k === nextStep) {
        lvl *= rnd() < 0.55 ? 1.3 + rnd() * 0.9 : 0.4 + rnd() * 0.3; // topped up or partly cancelled
        lvl = Math.min(lvl, qty * 2.6);
        nextStep =
          ++nSteps < 3 ? k + Math.max(14, Math.floor((end - k) * (0.3 + 0.5 * rnd()))) : end + 1;
      }
      // eaten: drains as price trades into it in the last few steps before it is gone
      const eaten = hit < len && k > end - 4 ? (end - k) / 4 : 1;
      add(s + k, r, lvl * eaten);
    }
  };
  // 1) everyday depth: many small orders, mostly close to price, short lives
  for (let s = 0; s < L; s++) {
    const p0 = PATH[s];
    const n = 26;
    for (let j = 0; j < n; j++) {
      const side = rnd() < 0.5 ? 1 : -1;
      const near = rnd() < 0.72;
      const d = near ? 1 + -Math.log(1 - rnd()) * 16 : 2 + rnd() * 175;
      const p = Math.round(p0! + side * d);
      if (p <= HB.pLo || p >= HB.pHi) continue;
      const len = Math.max(2, Math.min(near ? 160 : 220, Math.round(lognorm(near ? 9 : 16, 0.95))));
      placeOrder(s, p, side, len, lognorm(0.75, 0.85), rnd() < 0.3, 0);
    }
    // quick refills close to price: short vertical runs that flash for a moment
    if (rnd() < 0.2) {
      const side = rnd() < 0.5 ? 1 : -1;
      const a = 2 + Math.floor(rnd() * 22),
        span = 3 + Math.floor(rnd() * 11),
        dur = 1 + Math.floor(rnd() * 3),
        v = 1.2 + rnd() * 2.6;
      for (let k = 0; k < span; k++)
        placeOrder(
          s,
          Math.round(p0! + side * (a + k)),
          side,
          dur,
          v * (0.6 + 0.6 * rnd()),
          false,
          0,
        );
    }
  }
  // 2) medium resting orders: the lines that start, thicken, thin out and stop
  for (let j = 0; j < 260; j++) {
    const s = Math.floor(rnd() * L);
    const p0 = PATH[s];
    const side = rnd() < 0.5 ? 1 : -1;
    const d = 6 + rnd() * 150;
    const p = Math.round(p0! + side * d);
    if (p <= HB.pLo + 2 || p >= HB.pHi - 2) continue;
    if (Math.abs(p - WALL.ask) < 6 || Math.abs(p - WALL.bid) < 6) continue;
    const len = Math.round(36 + Math.pow(rnd(), 2.3) * 400);
    const qty = lognorm(7, 0.6);
    placeOrder(s, p, side, len, qty, true, rnd() < 0.3 ? 4 + rnd() * 8 : 0);
    if (rnd() < 0.35)
      placeOrder(
        s + Math.floor(rnd() * 20),
        p + side,
        side,
        Math.round(len * (0.3 + 0.5 * rnd())),
        qty * 0.35,
        true,
        0,
      );
  }
  // 3) the story walls
  const trades: Trade[] = [];
  const wallRows = (p: number) => [
    [rowOf(p) - 1, 0.42],
    [rowOf(p), 1],
    [rowOf(p) + 1, 0.86],
    [rowOf(p) + 2, 0.3],
  ];
  // two big walls that hold: partly eaten when price leans on them, then refilled
  for (const [p, side, Q, seed] of [
    [WALL.ask, 1, 64, 3],
    [WALL.bid, -1, 50, 5],
  ] as [number, number, number, number][]) {
    const rr = rng(seed!);
    const step: number[] = [];
    let f = 1;
    for (let i = 0; i < L; i += 60) step.push((f = clamp(f * (0.78 + rr() * 0.44), 0.62, 1.25)));
    let qv: number = Q;
    for (let pass = 0; pass < 2; pass++) {
      for (let c = 0; c < L; c++) {
        const target =
          Q! *
          lerp(
            step[Math.floor(c / 60)]!,
            step[(Math.floor(c / 60) + 1) % step.length]!,
            (c % 60) / 60,
          );
        const dist = side! > 0 ? p! - PATH[c]! : PATH[c]! - p!;
        if (dist < 9) {
          const bite = qv! * 0.05 * (1 - dist / 9) + 0.3;
          qv = Math.max(Q! * 0.25, qv! - bite);
          if (pass === 1 && dist < 5 && rr() < 0.45)
            trades.push({
              c,
              p: p! - side! * 0.6,
              notional: (bite * 90000 + 150000) * (0.5 + rr()),
              buy: side! > 0 ? 0.88 : 0.12,
            });
        } else qv! += (target - qv!) * 0.04;
        if (pass === 1) for (const [r, k] of wallRows(p!)) q[c * R + r!]! += qv! * k!;
      }
    }
  }
  // a wall that is pulled before price arrives
  for (let c = EVENTS.spoofOn; c < EVENTS.spoofPull; c++) {
    const a =
      sstep(EVENTS.spoofOn, EVENTS.spoofOn + 12, c) *
      (1 + 0.25 * sstep(EVENTS.spoofOn + 40, EVENTS.spoofOn + 60, c));
    for (const [r, k] of wallRows(WALL.spoof)) q[c * R + r!]! += 34 * a * k!;
  }
  // a bid wall that price eats through
  let eatEnd = EVENTS.eatOn;
  {
    let qv = 0;
    for (let c = EVENTS.eatOn; c < L; c++) {
      const pc = PATH[c];
      if (pc! < WALL.eat - 0.6) {
        eatEnd = c;
        break;
      }
      qv = Math.min(44, qv + 3);
      const dist = pc! - WALL.eat;
      if (dist < 4) {
        const bite = 1.6 + qv * 0.05;
        qv = Math.max(0, qv - bite);
        if (rnd() < 0.26)
          trades.push({
            c,
            p: WALL.eat + 0.5,
            notional: (bite * 120000 + 150000) * (0.5 + rnd()),
            buy: 0.08 + rnd() * 0.12,
          });
      }
      for (const [r, k] of wallRows(WALL.eat)) q[c * R + r!]! += qv * k!;
    }
  }
  // 4) price itself: nothing rests where price is trading
  for (let c = 0; c < L; c++) {
    const r0 = rowOf(PATH[c]!);
    for (let r = r0 - 1; r <= r0 + 1; r++) if (r >= 0 && r < R) q[c * R + r]! *= 0.08;
  }
  // 5) snapshot grain: each column and each cell a little different, like real book snapshots
  for (let c = 0; c < L; c++) {
    const cf = 0.9 + 0.2 * rnd();
    for (let r = 0; r < R; r++) q[c * R + r]! *= cf * (0.84 + 0.32 * rnd());
  }
  // 6) ordinary trades along the path, aggregated per column like the terminal: mostly small, a few large
  for (let c = 1; c < L; c++) {
    const dp = PATH[c]! - PATH[c - 1]!;
    if (rnd() > 0.42) continue;
    const notional = Math.min(2.6e6, lognorm(80000, 1.1) * (1 + Math.abs(dp) * 0.5));
    if (notional < TRADE_MIN) continue;
    trades.push({
      c,
      p: PATH[c]! + (rnd() - 0.5) * 0.8,
      notional,
      buy: dp > 0 ? 0.55 + 0.4 * rnd() : dp < 0 ? 0.05 + 0.4 * rnd() : 0.3 + 0.4 * rnd(),
    });
  }
  trades.sort((a, b) => a.notional - b.notional); // big ones drawn last, on top
  // story labels: where each wall shows what it did
  const peakAsk = 572,
    lowBid = 884;
  const labels = [
    { c: EVENTS.spoofPull, p: WALL.spoof, text: "Pulled before price arrived" },
    { c: peakAsk, p: WALL.ask, text: "Wall holds" },
    { c: eatEnd, p: WALL.eat, text: "Eaten" },
    { c: lowBid, p: WALL.bid, text: "Wall holds" },
  ];
  BOOK = { q, trades, labels, eatEnd, tape: buildTape(trades, rnd) };
  return BOOK;
}

/* ---------- layout and cached field ---------- */
function layout(w: number, h: number) {
  const phone = w < 640;
  const axisW = phone ? 50 : 70;
  const bookW = phone ? 40 : 88;
  const plotW = w - axisW - bookW;
  const top = phone ? 38 : 46,
    bot = phone ? 22 : 30;
  const k = (h - top - bot) / (HB.pHi - HB.pLo);
  const y = (p: number) => top + (HB.pHi - p) * k;
  const colPx = phone ? 2 : 3;
  return { phone, axisW, bookW, plotW, top, bot, k, y, colPx, vis: Math.ceil(plotW / colPx) + 2 };
}

function build(w: number, h: number) {
  const B = buildBook();
  const Lyt = layout(w, h);
  const L = HB.L,
    cols = L + Lyt.vis + 2;
  const cv = makeCanvas(cols, R);
  const x = cv.getContext("2d");
  const img = x!.createImageData(cols, R);
  const d = img.data;
  const bg = COL.heatBg;
  for (let c = 0; c < cols; c++) {
    const src = (c % L) * R;
    for (let r = 0; r < R; r++) {
      const v = B.q[src + r]!;
      const o = (r * cols + c) * 4;
      if (v < SCALE.lo * 0.25) {
        d[o] = bg[0]!;
        d[o + 1] = bg[1]!;
        d[o + 2] = bg[2]!;
      } else {
        const li = Math.round(scalePos(v) * (LUT_N - 1)) * 3;
        d[o] = LUT[li]!;
        d[o + 1] = LUT[li + 1]!;
        d[o + 2] = LUT[li + 2]!;
      }
      d[o + 3] = 255;
    }
  }
  x!.putImageData(img, 0, 0);
  return { L: Lyt, field: cv, cols, B };
}

/* ---------- trade bubble: glossy sphere, buys green on top, sells red below ---------- */
function bubble(ctx: Ctx, x: number, y: number, r: number, buy: number, alpha: number) {
  if (r < 0.5 || alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.arc(x + r * 0.1, y + r * 0.16, r * 1.02, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(0,0,0,0.4)";
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.save();
  ctx.clip();
  const split = y - r + 2 * r * clamp(buy, 0, 1);
  ctx.fillStyle = "rgb(222,72,62)";
  ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
  ctx.fillStyle = "rgb(38,178,112)";
  ctx.beginPath();
  // slightly curved split, as on a sphere seen from a little above
  ctx.moveTo(x - r, y - r);
  ctx.lineTo(x + r, y - r);
  ctx.lineTo(x + r, split);
  ctx.quadraticCurveTo(x, split + r * 0.28, x - r, split);
  ctx.closePath();
  ctx.fill();
  let g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.42, r * 0.05, x, y, r * 1.05);
  g.addColorStop(0, "rgba(255,255,255,0.45)");
  g.addColorStop(0.35, "rgba(255,255,255,0.06)");
  g.addColorStop(0.75, "rgba(0,0,0,0.12)");
  g.addColorStop(1, "rgba(0,0,0,0.5)");
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
  g = ctx.createRadialGradient(x - r * 0.38, y - r * 0.46, 0, x - r * 0.38, y - r * 0.46, r * 0.4);
  g.addColorStop(0, "rgba(255,255,255,0.6)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
  ctx.restore();
  ctx.beginPath();
  ctx.arc(x, y, r - 0.25, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(3,6,12,0.7)";
  ctx.lineWidth = 0.75;
  ctx.stroke();
  ctx.restore();
}

function rrect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** draw one frame. dpr only snaps the scroll to whole device pixels so cells stay sharp. */
function draw(
  ctx: Ctx,
  w: number,
  h: number,
  t: number,
  M: HeatModel,
  dpr?: number,
  opts?: DrawOpts,
) {
  dpr = dpr || 1;
  opts = opts || {};
  const L = M.L,
    B = M.B,
    LP = HB.L;
  ctx.fillStyle = rgba(COL.heatBg, 1);
  ctx.fillRect(0, 0, w, h);
  const pos = t * HB.colsPerSec;
  const off = ((pos % LP) + LP) % LP;
  const visCols = L.plotW / L.colPx;
  const c0 = Math.floor(off);
  const shift = Math.round((off - c0) * L.colPx * dpr) / dpr;
  const y0 = L.y(HB.pHi),
    rowH = L.k * HB.tick;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, L.plotW, h);
  ctx.clip();
  ctx.imageSmoothingEnabled = false;
  const n = Math.ceil(visCols) + 2;
  ctx.drawImage(M.field, c0, 0, n, R, -shift, y0, n * L.colPx, R * rowH);
  const xAt = (c: number) => (c - off) * L.colPx;
  // price line
  ctx.beginPath();
  for (let c = c0; c <= c0 + n; c++) {
    const x = xAt(c),
      y = L.y(priceAt(c));
    if (c === c0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.lineJoin = "round";
  ctx.strokeStyle = "rgba(3,6,12,0.75)";
  ctx.lineWidth = L.phone ? 3 : 3.6;
  ctx.stroke();
  ctx.strokeStyle = "rgba(236,240,246,0.9)";
  ctx.lineWidth = L.phone ? 1.2 : 1.4;
  ctx.stroke();
  // bubbles
  for (let k = 0; k < B.trades.length; k++) {
    const tr = B.trades[k]!;
    for (let rep = -1; rep <= 1; rep++) {
      const c = tr.c + rep * LP;
      if (c < off - 4 || c > off + visCols + 2) continue;
      const r = bubbleRadius(tr.notional) * (L.phone ? 0.72 : 1);
      bubble(ctx, xAt(c), L.y(tr.p), r, tr.buy, 1);
    }
  }
  // Wall lines (terminal tool): drawn over the cells, under the story labels
  if (opts.walls) drawWalls(ctx, L, B, off, visCols, xAt, t);
  // story labels: each shows for a few seconds after its moment, then fades
  ctx.font = font(500, L.phone ? 10.5 : 12);
  for (const lb of opts.story === false ? [] : B.labels) {
    for (let rep = -1; rep <= 1; rep++) {
      const c = lb.c + rep * LP;
      const age = (off + visCols - c) / HB.colsPerSec; // seconds since it reached the right edge
      if (age < 0 || age > 9) continue;
      const a = sstep(0, 0.6, age) * (1 - sstep(7.5, 9, age));
      const x = clamp(xAt(c), 14, L.plotW - 14);
      const above = lb.p > priceAt(c);
      const y = L.y(lb.p) + (above ? -14 : 15);
      const tw = ctx.measureText(lb.text).width + 16;
      const bx = clamp(x - tw / 2, 8, L.plotW - tw - 8);
      ctx.globalAlpha = a;
      rrect(ctx, bx, y - 10, tw, 20, 10);
      ctx.fillStyle = "rgba(5,9,18,0.86)";
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.12)";
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = COL.soft;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(lb.text, bx + 8, y + 0.5);
      ctx.globalAlpha = 1;
    }
  }
  ctx.restore();

  // current book: one crisp bar per price level, asks red above price, bids green below
  const cNow = Math.floor(off + visCols - 1);
  const pNow = priceAt(off + visCols);
  const src = (((cNow % LP) + LP) % LP) * R;
  const bx0 = L.plotW + (L.phone ? 3 : 8);
  const bmax = L.bookW - (L.phone ? 6 : 14);
  ctx.fillStyle = "rgba(255,255,255,0.07)";
  ctx.fillRect(L.plotW, L.top - 8, 1, h - L.top - L.bot + 16);
  for (let r = 0; r < R; r++) {
    const v = B.q[src + r]!;
    if (v < 0.3) continue;
    const len = clamp(Math.log1p(v) / Math.log1p(SCALE.hi), 0, 1) * bmax;
    const p = priceOfRow(r);
    const big = scalePos(v) > 0.7;
    ctx.fillStyle = rgba(p > pNow ? COL.down : COL.up, big ? 0.95 : 0.55);
    const yy = y0 + r * rowH;
    ctx.fillRect(bx0, yy, len, Math.max(1, rowH - 0.3));
  }
  // axis
  const axR = w - (L.phone ? 10 : 16);
  ctx.font = font(400, L.phone ? 10.5 : 11.5);
  ctx.textBaseline = "middle";
  ctx.textAlign = "right";
  const tagY = L.y(pNow);
  for (let p = 64050; p <= 64350; p += 50) {
    const yy = L.y(p);
    if (Math.abs(yy - tagY) < (L.phone ? 15 : 18)) continue;
    ctx.fillStyle = COL.faint;
    ctx.fillText(fmt(p), axR, yy);
  }
  // last price tag
  const yy = Math.round(tagY) + 0.5;
  const up = priceAt(off + visCols) >= priceAt(off + visCols - 6);
  ctx.fillStyle = "rgba(240,242,246,0.95)";
  ctx.beginPath();
  ctx.arc(L.plotW, yy, L.phone ? 2.4 : 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.font = font(600, L.phone ? 10.5 : 11.5);
  const lab = L.phone ? fmt(pNow) : fmtP(pNow);
  const tagH = L.phone ? 18 : 22;
  const tagL = Math.min(w - L.axisW + 3, axR - ctx.measureText(lab).width - (L.phone ? 5 : 8));
  rrect(ctx, tagL, yy - tagH / 2, w - (L.phone ? 6 : 9) - tagL, tagH, 4);
  ctx.fillStyle = rgba(up ? COL.up : COL.down, 1);
  ctx.fill();
  ctx.fillStyle = "#06090f";
  ctx.fillText(lab, axR, yy + 0.5);
  // demo tag
  ctx.font = font(500, L.phone ? 10.5 : 11.5);
  const dt = "Demo data";
  const dw = ctx.measureText(dt).width + 18;
  rrect(ctx, L.phone ? 10 : 14, L.phone ? 10 : 12, dw, 22, 11);
  ctx.fillStyle = "rgba(5,9,18,0.8)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.1)";
  ctx.stroke();
  ctx.fillStyle = "rgba(233,235,239,0.62)";
  ctx.textAlign = "left";
  ctx.fillText(dt, (L.phone ? 10 : 14) + 9, (L.phone ? 10 : 12) + 11.5);
}

/* ---------- Wall lines (src/lib/heatmap-walls.ts + Heatmap.tsx drawing) ----------
   The four story walls, judged the terminal's way: a wall shows once it has rested 2 min (minMs),
   its line runs from its start to its end (or the right edge while active); Held = touched then left
   3+ levels behind, Pulled = gone before price touched it (dashed), Broken = traded through (muted). */
const SEC_PER_COL = 1; // one heatmap column = one book snapshot per second
const MIN_COLS = 120 / SEC_PER_COL;
const WALL_THR = 25; // top 1 % of resting sizes in this demo book (BTC)
function wallWidth(size: number) {
  return Math.round(1 + Math.min(3, Math.max(0, Math.log2(size / WALL_THR))));
}
function wallAge(cols: number) {
  const ms = cols * SEC_PER_COL * 1000,
    m = Math.floor(ms / 60000);
  if (m < 1) return Math.max(0, Math.floor(ms / 1000)) + "s";
  if (m < 60) return m + "m";
  return Math.floor(m / 60) + "h " + (m % 60) + "m";
}
const compactHeat = (n: number) =>
  n >= 1e9
    ? (n / 1e9).toFixed(1) + "B"
    : n >= 1e6
      ? (n / 1e6).toFixed(1) + "M"
      : n >= 1e3
        ? (n / 1e3).toFixed(0) + "K"
        : n.toFixed(0);
function wallList(B: Book, cNow: number): Wall[] {
  // absolute columns: the loop repeats, so every wall instance is placed in the loop that contains it
  const LP = HB.L,
    base = Math.floor(cNow / LP) * LP;
  const out: Wall[] = [];
  const val = (c: number, p: number) => B.q[(((c % LP) + LP) % LP) * R + rowOf(p)]!;
  const near = (c: number, p: number, side: Side) => {
    const pc = PATH[((c % LP) + LP) % LP];
    return side === "ask" ? p - pc! <= 8 : pc! - p <= 8;
  };
  // walls that hold rest through the whole loop
  for (const [p, side] of [
    [WALL.ask, "ask"],
    [WALL.bid, "bid"],
  ] as const) {
    let touched = -1;
    for (let c = cNow; c > cNow - 420; c--)
      if (near(c, p!, side)) {
        touched = c;
        break;
      }
    const away = touched >= 0 && !near(cNow, p!, side) && Math.abs(priceAt(cNow) - p!) >= 3;
    out.push({
      p,
      side,
      start: cNow - 1380 - (side === "ask" ? 0 : 240),
      end: null,
      status: touched >= 0 && away ? "held" : "active",
      size: val(Math.floor(cNow), p!),
    });
  }
  for (const k of [-1, 0]) {
    const b0 = base + k * LP;
    // pulled before price arrived
    const s1 = b0 + EVENTS.spoofOn,
      e1 = b0 + EVENTS.spoofPull;
    if (cNow >= s1 + MIN_COLS)
      out.push({
        p: WALL.spoof,
        side: "ask",
        start: s1,
        end: cNow >= e1 ? e1 : null,
        status: cNow >= e1 ? "pulled" : "active",
        size: val(Math.min(cNow, e1 - 1), WALL.spoof),
      });
    // eaten: price traded through it
    const s2 = b0 + EVENTS.eatOn,
      e2 = b0 + B.eatEnd;
    if (cNow >= s2 + MIN_COLS)
      out.push({
        p: WALL.eat,
        side: "bid",
        start: s2,
        end: cNow >= e2 ? e2 : null,
        status: cNow >= e2 ? "broken" : "active",
        size: val(Math.min(cNow, e2 - 6), WALL.eat),
      });
  }
  return out;
}
function drawWalls(
  ctx: Ctx,
  L: Layout,
  B: Book,
  off: number,
  visCols: number,
  xAt: (c: number) => number,
  t: number,
) {
  // terminal re-detects walls at most once per second
  const cNow = Math.floor(Math.floor(t) * HB.colsPerSec + visCols);
  const cLive = off + visCols;
  const list = wallList(B, cNow);
  const labels: { y: number; alpha: number; color: string; peak: number; text: string }[] = [];
  const C = { up: "rgb(0,202,145)", down: "rgb(240,76,90)", muted: "rgb(163,163,163)" };
  const offAbs = t * HB.colsPerSec; // absolute scroll (not wrapped) to place absolute columns
  const xAbs = (c: number) => (c - offAbs) * L.colPx;
  for (const w of list) {
    const fade =
      w.end === null
        ? 1
        : Math.max(0, 1 - (cLive - w.end) / 3600) * (w.status === "pulled" ? 0.55 : 0.85);
    if (fade <= 0.02) continue;
    const y = Math.round(L.y(w.p! + 0.5)) + 0.5;
    const xa = Math.max(0, xAbs(w.start)),
      xb = w.end === null ? L.plotW : Math.min(L.plotW, xAbs(w.end));
    if (xb <= 0) continue;
    const color = w.status === "broken" ? C.muted : w.side === "bid" ? C.up : C.down;
    const size = Math.max(w.size, 1);
    const lw = wallWidth(size) * (L.phone ? 0.75 : 1);
    ctx.setLineDash(w.status === "pulled" ? [5, 4] : []);
    ctx.globalAlpha = fade * 0.7;
    ctx.strokeStyle = "rgba(0,0,0,0.75)";
    ctx.lineWidth = lw + 2;
    ctx.beginPath();
    ctx.moveTo(xa, y);
    ctx.lineTo(Math.max(xa + 2, xb), y);
    ctx.stroke();
    ctx.globalAlpha = fade;
    ctx.strokeStyle = color;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(xa, y);
    ctx.lineTo(Math.max(xa + 2, xb), y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    const status = { active: "", held: "Held", pulled: "Pulled", broken: "Broken" }[w.status];
    const usd = size * w.p!;
    labels.push({
      y,
      alpha: fade,
      color,
      peak: size,
      text:
        (w.side === "bid" ? "Bid" : "Ask") +
        " wall " +
        compactHeat(usd) +
        " · " +
        wallAge((w.end === null ? cNow : w.end) - w.start) +
        (status ? " · " + status : ""),
    });
  }
  // labels at the right edge of the plot; the biggest walls win, nearby labels stack 14 px apart
  ctx.font = font(500, L.phone ? 9.5 : 10.5);
  ctx.textAlign = "right";
  ctx.textBaseline = "alphabetic";
  const used: number[] = [];
  for (const l of labels.sort((a, b) => b.peak - a.peak)) {
    let ly = Math.min(h0(L) - 4, Math.max(10, l.y - 4));
    for (let k = 0; k < 8 && used.some((u) => Math.abs(u - ly) < 15); k++) {
      const hit = used.find((u) => Math.abs(u - ly) < 15);
      ly = l.y >= hit! ? hit! + 15 : hit! - 15;
    }
    if (used.some((u) => Math.abs(u - ly) < 15)) continue;
    used.push(ly);
    const tw = ctx.measureText(l.text).width;
    const rx = L.plotW - 6;
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = rgba(COL.heatBg, 1);
    ctx.fillRect(rx - tw - 5, ly - 10.5, tw + 9, 14);
    ctx.globalAlpha = Math.max(0.7, l.alpha);
    ctx.fillStyle = l.color;
    ctx.fillText(l.text, rx, ly);
  }
  ctx.globalAlpha = 1;
  ctx.textAlign = "left";
}
const h0 = (L: Layout) => L.top + (HB.pHi - HB.pLo) * L.k + L.bot;

/* ---------- Time & Sales (components/HeatmapPro.tsx TimeSales): every trade, newest first ---------- */
function buildTape(trades: Trade[], rnd: () => number): TapeTrade[] {
  const r = rng(777);
  const list: TapeTrade[] = [];
  for (const tr of trades) {
    const buy = tr.buy >= 0.5;
    list.push({
      c: tr.c + r() * 0.98,
      price: Math.round(tr.p * 10) / 10,
      coin: tr.notional / tr.p,
      buy,
    });
  }
  for (let c = 0; c < HB.L; c++) {
    const n = r() < 0.35 ? 0 : r() < 0.7 ? 1 : 2;
    const dp = PATH[c]! - PATH[(c - 1 + HB.L) % HB.L]!;
    for (let j = 0; j < n; j++) {
      const buy = r() < 0.5 + clamp(dp * 0.25, -0.3, 0.3);
      const coin = Math.min(
        3.2,
        Math.exp(
          Math.log(0.04) + 1.4 * Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(6.283 * r()),
        ),
      );
      list.push({
        c: c + r() * 0.98,
        price: Math.round((PATH[c]! + (buy ? 0.15 : -0.15)) * 10) / 10,
        coin: Math.max(0.001, coin),
        buy,
      });
    }
  }
  list.sort((a, b) => a.c - b.c);
  return list;
}
const TAPE_BASE = 14 * 3600 + 5 * 60; // demo clock: 14:05:00 at column 0
const pad2 = (n: number) => String(n).padStart(2, "0");
function tapeTime(cAbs: number) {
  const s = TAPE_BASE + cAbs * SEC_PER_COL;
  const S = ((Math.floor(s) % 86400) + 86400) % 86400;
  const ms = Math.floor((s - Math.floor(s)) * 1000);
  return (
    pad2(Math.floor(S / 3600)) +
    ":" +
    pad2(Math.floor((S % 3600) / 60)) +
    ":" +
    pad2(S % 60) +
    "." +
    String(ms).padStart(3, "0")
  );
}
/** rows visible in the tape at time t (newest first), refreshed every 250 ms like the terminal */
function tapeRows(M: HeatModel, t: number, visCols: number, n: number) {
  const tq = Math.floor(t * 4) / 4;
  const nowAbs = tq * HB.colsPerSec + visCols;
  const tape = M.B.tape,
    LP = HB.L;
  const out: { abs: number; price: number; coin: number; buy: boolean; notional: number }[] = [];
  let loop = Math.floor(nowAbs / LP);
  const frac = nowAbs - loop * LP;
  // binary search last index with c <= frac
  let lo = 0,
    hi = tape.length - 1,
    idx = -1;
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    if (tape[m]!.c <= frac) {
      idx = m;
      lo = m + 1;
    } else hi = m - 1;
  }
  while (out.length < n) {
    if (idx < 0) {
      loop--;
      idx = tape.length - 1;
      if (loop < -2) break;
    }
    const tr = tape[idx--]!;
    out.push({
      abs: loop * LP + tr.c,
      price: tr.price,
      coin: tr.coin,
      buy: tr.buy,
      notional: tr.coin * tr.price,
    });
  }
  return out;
}
/** Time & Sales panel: header, column titles, rows (buys green, sells red, >= 100K USDT bold on a grey band) */
function drawTape(
  ctx: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  t: number,
  M: HeatModel,
  opts?: { phone?: boolean },
) {
  opts = opts || {};
  const phone = !!opts.phone;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = "#0d0d0d";
  ctx.fillRect(x, y, w, h);
  const hdr = phone ? 26 : 28,
    sub = 20,
    rowH = phone ? 16 : 16.5;
  ctx.fillStyle = "#2a2a2a";
  ctx.fillRect(x, y + hdr, w, 1);
  ctx.fillRect(x, y + hdr + sub, w, 1);
  ctx.textBaseline = "middle";
  ctx.font = font(600, 11);
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "left";
  ctx.fillText("Time & Sales", x + 8, y + hdr / 2 + 0.5);
  ctx.font = font(400, 10.5);
  ctx.fillStyle = "#a3a3a3";
  const cT = x + 8,
    cP = x + w * (phone ? 0.62 : 0.66),
    cS = x + w - 8;
  ctx.fillText("Time", cT, y + hdr + sub / 2 + 0.5);
  ctx.textAlign = "right";
  ctx.fillText("Price", cP, y + hdr + sub / 2 + 0.5);
  ctx.fillText("Size BTC", cS, y + hdr + sub / 2 + 0.5);
  const y0 = y + hdr + sub + 3;
  // whole rows only: a row cut by the panel's bottom edge is left out
  const n = Math.max(0, Math.floor((h - (y0 - y) - 2) / rowH));
  const visCols = M.L.plotW / M.L.colPx;
  const rows = tapeRows(M, t, visCols, n);
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const yy = y0 + i * rowH;
    const big = r!.notional >= 100000;
    if (big) {
      ctx.fillStyle = "rgba(42,42,42,0.55)";
      ctx.fillRect(x, yy, w, rowH);
    }
    ctx.fillStyle = r!.buy ? "rgb(0,202,145)" : "rgb(240,76,90)";
    ctx.font = font(big ? 700 : 400, 11);
    ctx.textAlign = "left";
    ctx.fillText(tapeTime(r!.abs), cT, yy + rowH / 2 + 0.5);
    ctx.textAlign = "right";
    ctx.fillText(fmtP(r!.price), cP, yy + rowH / 2 + 0.5);
    ctx.fillText(r!.coin >= 100 ? r!.coin.toFixed(0) : r!.coin.toFixed(3), cS, yy + rowH / 2 + 0.5);
  }
  ctx.restore();
}

export {
  HB,
  build,
  draw,
  setCanvasFactory,
  buildBook,
  priceAt,
  colorFor,
  scalePos,
  LUT,
  LUT_N,
  SCALE,
  bubble,
  bubbleRadius,
  rrect,
  drawTape,
  tapeRows,
  COL,
  WALL,
};
