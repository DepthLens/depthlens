// Landing v6 painters. One chart painter (`paintChart`) draws every state of the first page from a camera (`Cam`):
// the hero (trades building candle F), the scroll story (footprint, DOM, heatmap of the same candle) and the touchable
// terminal. The story camera ends exactly on the terminal camera, so the page reads as one continuous chart.
// Pure functions of their inputs; nothing here touches the DOM. All data is seeded demo data from world.ts.
import {
  CPC,
  F,
  FP_STEP,
  HROW,
  WALL_ASK,
  WALL_BID,
  candleTime,
  createWorld as createWorldLocal,
  hash,
  imbalances,
  rowsOf,
  type Candle,
  type FpRow,
  type Trade,
  type World,
} from "./world";

export { F, WALL_ASK, WALL_BID, candleTime, createWorld } from "./world";
export type { World, Candle } from "./world";

// ---------------------------------------------------------------- helpers
type Ctx = CanvasRenderingContext2D;
export type Rect = { x: number; y: number; w: number; h: number };
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (u: number) => {
  const x = clamp(u, 0, 1);
  return x * x * (3 - 2 * x);
};
const ease = (u: number) => {
  const x = clamp(u, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};
function grp(n: number) {
  let s = String(n),
    o = "";
  while (s.length > 3) {
    o = "," + s.slice(-3) + o;
    s = s.slice(0, -3);
  }
  return s + o;
}
export function fmtN(v: number, d: number) {
  const neg = v < 0;
  const m = Math.pow(10, d),
    t = Math.round(Math.abs(v) * m);
  const ip = Math.floor(t / m);
  let fp = String(t % m);
  while (fp.length < d) fp = "0" + fp;
  return (neg && t ? "-" : "") + grp(ip) + (d ? "." + fp : "");
}
export const fmtP = (p: number) => fmtN(p, 1);
const fmtI = (p: number) => fmtN(p, 0);
const fmtS = (v: number, d: number) => (v > 0 ? "+" : v < 0 ? "\u2212" : "") + fmtN(Math.abs(v), d);
export function fmtUsd(v: number) {
  return v >= 1e6 ? "$" + (v / 1e6).toFixed(2) + "M" : "$" + Math.round(v / 1e3) + "K";
}

// ---------------------------------------------------------------- palette
export const BG = "#0A0C10";
const PANEL = "#0C0F14";
const UP: [number, number, number] = [14, 203, 129];
const DN: [number, number, number] = [246, 70, 93];
const GOLD = "#F0B90B";
const rgba = (c: [number, number, number], a: number) =>
  "rgba(" + c[0] + "," + c[1] + "," + c[2] + "," + a.toFixed(3) + ")";
const INK = "#E6E9EE",
  SUB = "#8B94A3",
  DIM = "#5E6878";
const LINE = "rgba(160,175,195,0.13)";
const MONO = "'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
const font = (px: number, w = 400) => w + " " + px + "px " + MONO;
// order book heat scale: near-black, deep blue, teal, yellow, near-white
const STOPS: [number, number, number, number][] = [
  [0, 9, 12, 20],
  [0.14, 12, 30, 64],
  [0.32, 18, 76, 132],
  [0.52, 26, 146, 160],
  [0.72, 210, 196, 72],
  [0.88, 252, 232, 150],
  [1, 255, 250, 232],
];
const QN = 40;
const QCOL: string[] = [];
for (let q = 0; q <= QN; q++) {
  const v = q / QN;
  let c: number[] = [255, 250, 232];
  for (let i = 1; i < STOPS.length; i++) {
    const a = STOPS[i - 1]!,
      b = STOPS[i]!;
    if (v <= b[0]) {
      const f = (v - a[0]) / (b[0] - a[0]);
      c = [lerp(a[1], b[1], f), lerp(a[2], b[2], f), lerp(a[3], b[3], f)];
      break;
    }
  }
  QCOL.push("rgb(" + Math.round(c[0]!) + "," + Math.round(c[1]!) + "," + Math.round(c[2]!) + ")");
}
const heatQ = (size: number) =>
  Math.round(clamp(Math.pow(Math.log1p(size) / Math.log1p(220), 1.15), 0, 1) * QN);

// ---------------------------------------------------------------- hero timing
/** Seconds the hero takes to build candle F, then fold it, hold it, and start the replay again. */
export const HERO = { BUILD: 24, FOLD: 1.2, HOLD: 4.2, RESET: 0.9, FLY: 2.5 };
export const HERO_CYCLE = HERO.BUILD + HERO.FOLD + HERO.HOLD + HERO.RESET;
/** Seconds per demo 1-minute candle in the live terminal (replay 5x). */
export const LIVE_CANDLE_S = 12;

/** Hero phase at time t (seconds). b = share of candle F's trades that have landed. */
export function heroPhase(t: number) {
  const tc = ((t % HERO_CYCLE) + HERO_CYCLE) % HERO_CYCLE;
  const b = clamp(tc / HERO.BUILD, 0, 1);
  const fold = smooth((tc - HERO.BUILD) / HERO.FOLD);
  const reset = smooth((tc - HERO.BUILD - HERO.FOLD - HERO.HOLD) / HERO.RESET);
  return { tc, b, fold: reset > 0 ? 1 : fold, fade: 1 - reset };
}

/** Hero state at time t and story progress p: scrolling fast-forwards the build and unfolds the closed candle. */
export function heroAt(t: number, p: number, reduced: boolean) {
  if (reduced) return { b: 1, fold: 0, fade: 1 };
  const h = heroPhase(t);
  const ff = smooth((p - STORY.ff[0]!) / (STORY.ff[1]! - STORY.ff[0]!));
  const away = smooth(p / 0.03);
  return { b: Math.max(h.b, ff), fold: h.fold * (1 - away), fade: lerp(h.fade, 1, away) };
}

/** The candle the hero shows after `b` of F's trades have landed (exact OHLC and footprint from those trades). */
export function heroCandle(w: World, b = 1) {
  const cd = w.candles[F]!;
  const tr = cd.trades.filter((t) => t.f <= b + 1e-9);
  return partialOf(cd, tr);
}
function partialOf(cd: Candle, tr: Trade[]): Candle {
  if (!tr.length)
    return { ...cd, trades: [], buy: 0, sell: 0, rows: [], h: cd.o, l: cd.o, c: cd.o, radar: null };
  let h = -1e9,
    l = 1e9,
    buy = 0,
    sell = 0;
  for (const t of tr) {
    if (t.p > h) h = t.p;
    if (t.p < l) l = t.p;
    if (t.buy) buy += t.q;
    else sell += t.q;
  }
  const { rows, poc } = rowsOf(tr);
  const prevCvd = cd.cvd - (cd.buy - cd.sell);
  return {
    ...cd,
    h,
    l,
    c: tr[tr.length - 1]!.p,
    trades: tr,
    buy,
    sell,
    rows,
    poc,
    cvd: prevCvd + buy - sell,
    radar: tr.length === cd.trades.length ? cd.radar : null,
  };
}

// ---------------------------------------------------------------- camera
/** Everything a frame needs, as numbers, so any two cameras can be blended. */
export type Cam = {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  axisW: number;
  timeH: number;
  fx: number;
  fy: number;
  cw: number;
  pp: number;
  pC: number;
  gap: number;
  half: number;
  hist: number;
  fut: number;
  cand: number;
  tick: number;
  lane: number;
  prof: number;
  cells: number;
  nums: number;
  heat: number;
  heatBg: number;
  pline: number;
  domA: number;
  domB: number;
  domC: number;
  domX: number;
  domW: number;
  domH: number;
  cvdH: number;
  cvd: number;
  vp: number;
  wh: number;
  liq: number;
  rad: number;
  fpc: number;
  term: number;
  tx: number;
  ty: number;
  tw: number;
  th: number;
  heroLab: number;
  wallLab: number;
  fade: number;
};
const ZERO: Cam = {
  x0: 0,
  y0: 0,
  x1: 0,
  y1: 0,
  axisW: 64,
  timeH: 0,
  fx: 0.5,
  fy: 0.5,
  cw: 10,
  pp: 1,
  pC: 64050,
  gap: 0,
  half: 5,
  hist: 1,
  fut: 0,
  cand: 1,
  tick: 0,
  lane: 0,
  prof: 0,
  cells: 0,
  nums: 0,
  heat: 0,
  heatBg: 0,
  pline: 0,
  domA: 0,
  domB: 0,
  domC: 0,
  domX: 0,
  domW: 0,
  domH: 0,
  cvdH: 0,
  cvd: 0,
  vp: 0,
  wh: 0,
  liq: 0,
  rad: 0,
  fpc: 0,
  term: 0,
  tx: 0,
  ty: 0,
  tw: 0,
  th: 0,
  heroLab: 0,
  wallLab: 0,
  fade: 1,
};
const LOGK = new Set<keyof Cam>(["cw", "pp", "half"]);
export function mixCam(a: Cam, b: Cam, t: number): Cam {
  const o = { ...a };
  for (const k of Object.keys(a) as (keyof Cam)[]) {
    const va = a[k],
      vb = b[k];
    o[k] =
      LOGK.has(k) && va > 0 && vb > 0
        ? Math.exp(lerp(Math.log(va), Math.log(vb), t))
        : lerp(va, vb, t);
  }
  return o;
}

/** Pixel mapping of a camera. */
export function geom(c: Cam) {
  const xF = c.x0 + c.fx * (c.x1 - c.x0);
  const yC = c.y0 + c.fy * (c.y1 - c.y0);
  const X = (i: number) => xF + (i - F) * c.cw + (i > F ? c.gap : i < F ? -c.gap : 0);
  const Y = (p: number) => yC - (p - c.pC) * c.pp;
  const P = (y: number) => c.pC + (yC - y) / c.pp;
  const I = (x: number) => {
    const d = x - xF;
    if (Math.abs(d) <= c.cw / 2 + c.gap * 0) return F;
    return Math.round(F + (d > 0 ? d - c.gap : d + c.gap) / c.cw);
  };
  return { xF, yC, X, Y, P, I };
}

/** Price window of the hero (fixed, so the hero frame and the first scroll frame are identical). */
function heroWindow(w: World) {
  let lo = 1e9,
    hi = -1e9;
  for (let i = F - 26; i <= F; i++) {
    const k = w.candles[i]!;
    lo = Math.min(lo, k.l);
    hi = Math.max(hi, k.h);
  }
  return { lo: lo - 8, hi: hi + 8 };
}

export type Layout = { w: number; h: number; phone: boolean; term: Rect };

/** The four story keyframes: hero, footprint, DOM, heatmap. */
export function storyKeys(world: World, L: Layout): Cam[] {
  const { w, h, phone } = L;
  const fk = world.candles[F]!;
  const axisW = phone ? 52 : 66;
  const hw = heroWindow(world);
  // hero
  let k0: Cam;
  if (phone) {
    const y0 = Math.round(h * 0.5),
      y1 = h - 30,
      x1 = w - axisW;
    const half = 40,
      lane = 46,
      profW = 54;
    const xF = x1 - 8 - profW - lane - half;
    k0 = {
      ...ZERO,
      x0: 0,
      y0,
      x1,
      y1,
      axisW,
      fx: xF / x1,
      fy: 0.5,
      cw: 9,
      pp: (y1 - y0) / (hw.hi - hw.lo),
      pC: (hw.hi + hw.lo) / 2,
      half,
      gap: half - 4.5 + 7,
      tick: 1,
      lane: 1,
      prof: 1,
      heroLab: 1,
    };
  } else {
    const x0 = Math.round(w * 0.36),
      x1 = w - axisW,
      y0 = 74,
      y1 = h - 58;
    const half = clamp(w * 0.056, 56, 80),
      lane = clamp(w * 0.09, 90, 140),
      profW = clamp(w * 0.09, 90, 130);
    const xF = x1 - 10 - profW - lane - half;
    k0 = {
      ...ZERO,
      x0,
      y0,
      x1,
      y1,
      axisW,
      fx: (xF - x0) / (x1 - x0),
      fy: 0.5,
      cw: 15,
      pp: (y1 - y0) / (hw.hi - hw.lo),
      pC: (hw.hi + hw.lo) / 2,
      half,
      gap: half - 7.5 + 10,
      tick: 1,
      lane: 1,
      prof: 1,
      heroLab: 1,
    };
  }
  // footprint: the same candle, opened up
  const capW = phone ? 0 : Math.min(420, Math.round(w * 0.33));
  const capH = phone ? Math.round(h * 0.3) : 0;
  const fpRange = fk.h - fk.l + 16;
  const k1x0 = phone ? 6 : capW + 20,
    k1x1 = phone ? w - axisW : w - axisW - 28;
  const k1y0 = phone ? capH + 16 : 58,
    k1y1 = phone ? h - 22 : h - 44;
  const k1cw = phone ? Math.min(300, (k1x1 - k1x0) * 0.86) : Math.min(340, (k1x1 - k1x0) * 0.5);
  const k1: Cam = {
    ...ZERO,
    x0: k1x0,
    y0: k1y0,
    x1: k1x1,
    y1: k1y1,
    axisW,
    fx: 0.5,
    fy: 0.5,
    cw: k1cw,
    pp: (k1y1 - k1y0) / fpRange,
    pC: (fk.h + fk.l) / 2,
    half: k1cw * 0.47,
    gap: 0,
    hist: 1,
    cand: 1,
    cells: 1,
    nums: 1,
  };
  // DOM: zoom out in price so the wall at 64,100 and the book around the candle fit, ladder on the right
  const lo2 = fk.l - 30,
    hi2 = WALL_ASK + 32;
  const dX0 = phone ? 4 : capW + 20;
  const domW = phone ? Math.round(w * 0.44) : Math.min(340, Math.round(w * 0.26));
  const d1 = phone ? w - domW - axisW - 4 : w - domW - axisW - 56;
  const k2cw = phone ? Math.min(118, (d1 - dX0) * 0.8) : Math.min(230, (d1 - dX0) * 0.55);
  const k2: Cam = {
    ...k1,
    x0: dX0,
    x1: d1,
    fx: 0.5,
    cw: k2cw,
    half: k2cw * 0.47,
    pp: (k1y1 - k1y0) / (hi2 - lo2),
    pC: (hi2 + lo2) / 2,
    nums: phone ? 0 : 1,
    domA: 1,
    domX: d1 + axisW + (phone ? 2 : 14),
    domW,
  };
  // heatmap: the same book over time, candles fade to a price line
  const bookW = phone ? 46 : 120;
  const h1 = phone ? w - axisW - bookW - 4 : w - axisW - bookW - 40;
  const hx0 = phone ? 0 : capW + 20;
  const span = phone ? 34 : 56;
  const k3cw = (h1 - hx0) / span;
  const lo3 = 63905,
    hi3 = 64160;
  const k3: Cam = {
    ...ZERO,
    x0: hx0,
    y0: k1y0,
    x1: h1,
    y1: k1y1,
    axisW,
    fx: 1 - (2.5 * k3cw) / (h1 - hx0),
    fy: 0.5,
    cw: k3cw,
    half: k3cw * 0.35,
    pp: (k1y1 - k1y0) / (hi3 - lo3),
    pC: (hi3 + lo3) / 2,
    hist: 1,
    cand: 0.16,
    heat: 1,
    heatBg: 1,
    pline: 1,
    domB: 1,
    domX: h1 + axisW + 2,
    domW: bookW,
    wallLab: 1,
    timeH: 22,
  };
  const T = { tx: L.term.x, ty: L.term.y, tw: L.term.w, th: L.term.h };
  return [k0, k1, k2, k3].map((k) => ({ ...k, ...T }));
}

/** Scroll progress (0..1) of the story at which each keyframe is reached, and held until. */
export const STORY = {
  ff: [0.004, 0.06],
  k: [0, 0.27, 0.52, 0.76, 0.97],
  hold: [0.05, 0.38, 0.6, 0.84, 1],
};

export type Tools = {
  heatmap: boolean;
  footprint: boolean;
  dom: boolean;
  cvd: boolean;
  vp: boolean;
  whales: boolean;
  liq: boolean;
  radar: boolean;
};
export const TOOL_IDS: (keyof Tools)[] = [
  "heatmap",
  "footprint",
  "dom",
  "cvd",
  "vp",
  "whales",
  "liq",
  "radar",
];
export const DEFAULT_TOOLS: Tools = {
  heatmap: true,
  footprint: false,
  dom: true,
  cvd: false,
  vp: false,
  whales: false,
  liq: false,
  radar: false,
};

/** Live terminal clock: index of the forming candle and its share of trades. */
export function liveAt(liveT: number) {
  const n = Math.max(0, liveT) / LIVE_CANDLE_S;
  return { last: F + 1 + Math.floor(n), frac: n - Math.floor(n) };
}
/** Candle `i` as the terminal shows it at live time `liveT` (the forming one is partial). */
export function candleAt(w: World, i: number, liveT: number): Candle | null {
  const { last, frac } = liveAt(liveT);
  if (i < 0 || i > last) return null;
  w.ensure(last + 1);
  const cd = w.candles[i];
  if (!cd) return null;
  if (i < last) return cd;
  const tr = cd.trades.filter((t) => t.f <= frac);
  return tr.length ? partialOf(cd, tr) : null;
}

/** Camera of the touchable terminal inside rect R. */
export function termCam(
  w: World,
  R: Rect,
  tools: Tools,
  liveT: number,
  phone: boolean,
  axisW = phone ? 52 : 66,
): Cam {
  const { last } = liveAt(liveT);
  const domW = !phone && tools.dom ? Math.min(220, Math.round(R.w * 0.25)) : 0;
  const domH = phone && tools.dom ? Math.min(190, Math.round(R.h * 0.34)) : 0;
  const timeH = 22;
  const cvdH = tools.cvd ? Math.round((R.h - domH) * (phone ? 0.18 : 0.2)) : 0;
  const x0 = R.x,
    x1 = R.x + R.w - domW - axisW;
  const y0 = R.y + (phone ? 30 : 32),
    y1 = R.y + R.h - domH - timeH - cvdH - (tools.liq ? 30 : 6);
  const cw = tools.footprint ? (phone ? 30 : 46) : phone ? 8.5 : 13;
  const n = Math.floor((x1 - x0) / cw);
  const right = x1 - cw * (tools.footprint ? 1.2 : 3);
  const xF = right - (last - F) * cw;
  let lo = 1e9,
    hi = -1e9;
  for (let i = Math.max(0, last - n); i <= last; i++) {
    const k = candleAt(w, i, liveT) ?? w.candles[Math.min(i, w.candles.length - 1)]!;
    lo = Math.min(lo, k.l);
    hi = Math.max(hi, k.h);
  }
  const pad = (hi - lo) * 0.12 + 4;
  lo -= pad;
  hi += pad;
  return {
    ...ZERO,
    x0,
    y0,
    x1,
    y1,
    axisW,
    timeH,
    fx: (xF - x0) / (x1 - x0),
    fy: 0.5,
    cw,
    pp: (y1 - y0) / (hi - lo),
    pC: (hi + lo) / 2,
    half: cw * 0.4,
    gap: 0,
    hist: 1,
    fut: 1,
    cand: 1,
    heat: tools.heatmap ? 0.34 : 0,
    heatBg: 0,
    pline: 0,
    domC: tools.dom ? 1 : 0,
    domX: x1 + axisW,
    domW,
    domH,
    cvdH,
    cvd: tools.cvd ? 1 : 0,
    vp: tools.vp ? 1 : 0,
    wh: tools.whales ? 1 : 0,
    liq: tools.liq ? 1 : 0,
    rad: tools.radar ? 1 : 0,
    fpc: tools.footprint ? 1 : 0,
    term: 1,
    tx: R.x,
    ty: R.y,
    tw: R.w,
    th: R.h,
  };
}

/** Story camera at scroll progress p (0..1). `term` is the terminal camera the story ends on. */
export function storyCam(keys: Cam[], term: Cam, p: number): Cam {
  const K = [...keys, term];
  const { k, hold } = STORY;
  let cam: Cam = K[0]!;
  for (let s = 0; s < 4; s++) {
    const a = hold[s]!,
      b = k[s + 1]!;
    if (p <= a) {
      cam = K[s]!;
      break;
    }
    if (p < b) {
      const e = ease((p - a) / (b - a));
      cam = mixCam(K[s]!, K[s + 1]!, e);
      if (s === 0) {
        // the trade stack turns into footprint cells near the end of the zoom
        cam.tick = 1 - smooth((e - 0.5) / 0.4);
        cam.cells = smooth((e - 0.6) / 0.35);
        cam.nums = 0;
        cam.lane = 1 - smooth(e / 0.25);
        cam.prof = 1 - smooth(e / 0.3);
        cam.heroLab = 1 - smooth(e / 0.15);
      }
      if (s === 2) {
        cam.domA = 1 - smooth(e / 0.45);
        cam.domB = smooth((e - 0.35) / 0.5);
        cam.cells = 1 - smooth(e / 0.5);
        cam.nums = 1 - smooth(e / 0.25);
      }
      if (s === 3) {
        cam.domB = 1 - smooth(e / 0.6);
        cam.domC = smooth((e - 0.4) / 0.6);
        cam.wallLab = 1 - smooth(e / 0.3);
      }
      break;
    }
    cam = K[s + 1]!;
  }
  // footprint numbers count in once the candle is open
  if (p > STORY.k[1]! - 0.04 && p < STORY.hold[1]! + 0.02)
    cam.nums *= smooth((p - (STORY.k[1]! - 0.04)) / 0.07);
  return cam;
}

// ---------------------------------------------------------------- painting
export type Paint = {
  world: World;
  cam: Cam;
  t: number;
  phone: boolean;
  b: number; // hero: share of F's trades landed
  fold: number; // hero: ticks folded into a body
  liveT: number; // terminal clock (0 until the terminal is reached)
  cross?: { x: number; y: number } | null;
  inset?: { i: number; p: number } | null;
  fpMode?: "ba" | "delta" | "vol";
  still?: boolean;
};

/** Painting result: hero readout, and what the terminal needs for hit testing. */
export type PaintOut = {
  hero: { n: number; buy: number; sell: number; c: number; h: number; l: number; o: number };
  insetBox: Rect | null;
  hover: number | null;
};

function niceStep(span: number, px: number, minPx: number) {
  const steps = [0.5, 1, 2, 2.5, 5, 10, 20, 25, 50, 100, 200, 250, 500];
  for (const s of steps) if ((s / span) * px >= minPx) return s;
  return 1000;
}
function txt(
  ctx: Ctx,
  s: string,
  x: number,
  y: number,
  col: string,
  px: number,
  w = 400,
  al: CanvasTextAlign = "left",
) {
  ctx.font = font(px, w);
  ctx.fillStyle = col;
  ctx.textAlign = al;
  ctx.fillText(s, x, y);
}

export function paintChart(ctx: Ctx, W: number, H: number, P: Paint): PaintOut {
  const { world, cam: c, phone } = P;
  const g = geom(c);
  const { X, Y } = g;
  const out: PaintOut = {
    hero: { n: 0, buy: 0, sell: 0, c: 0, h: 0, l: 0, o: 0 },
    insetBox: null,
    hover: null,
  };
  const live = liveAt(P.liveT);
  const lastI = c.fut > 0.01 ? live.last : F;
  if (c.fut > 0.01) world.ensure(lastI + 1);
  const fs = phone ? 10 : 11;
  ctx.save();
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = "middle";

  // terminal panel (the HTML frame draws its border and toolbar)
  if (c.term > 0.01) {
    ctx.globalAlpha = c.term;
    ctx.fillStyle = PANEL;
    ctx.fillRect(c.tx, c.ty, c.tw, c.th);
    ctx.globalAlpha = 1;
  }
  const plotB = c.y1; // bottom of the price plot
  const fullB = c.y1 + c.cvdH + (c.liq > 0.01 ? 30 * c.liq : 0); // bottom incl. panes
  // heatmap ground
  if (c.heatBg > 0.01) {
    ctx.fillStyle = "rgba(5,8,14," + (0.95 * c.heatBg).toFixed(3) + ")";
    ctx.fillRect(c.x0, c.y0 - 8, c.x1 - c.x0, plotB - c.y0 + 16);
  }

  // grid
  const pstep = niceStep((plotB - c.y0) / c.pp, plotB - c.y0, phone ? 34 : 44);
  const pLo = g.P(plotB),
    pHi = g.P(c.y0);
  ctx.lineWidth = 1;
  ctx.strokeStyle = "rgba(160,175,195,0.055)";
  ctx.beginPath();
  for (let p = Math.ceil(pLo / pstep) * pstep; p <= pHi; p += pstep) {
    const y = Math.round(Y(p)) + 0.5;
    if (y < c.y0 - 4 || y > plotB + 4) continue;
    ctx.moveTo(c.x0, y);
    ctx.lineTo(c.x1, y);
  }
  ctx.stroke();

  // visible candle range
  const iA = Math.max(0, g.I(c.x0) - 2),
    iB = Math.min(lastI, g.I(c.x1) + 2);
  const cand = (i: number): Candle | null =>
    i <= F ? (world.candles[i] ?? null) : c.fut > 0.01 ? candleAt(world, i, P.liveT) : null;
  const alphaOf = (i: number, x: number) => {
    let a = i < F ? c.hist : i > F ? c.fut : 1;
    if (c.heroLab > 0.01 && i < F) a *= lerp(1, clamp((x - c.x0) / 120, 0, 1), c.heroLab);
    return a;
  };

  ctx.save();
  ctx.beginPath();
  ctx.rect(c.x0, c.y0 - 10 - 34 * c.heroLab, c.x1 - c.x0, plotB - c.y0 + 20 + 34 * c.heroLab);
  ctx.clip();

  // ---- heatmap
  if (c.heat > 0.01) paintHeat(ctx, world, c, g, P, iA, iB, lastI);

  // ---- volume profile of the visible range
  if (c.vp > 0.01) paintVP(ctx, c, g, cand, iA, iB);

  // ---- candles, footprint cells
  const half = c.half;
  for (let i = iA; i <= iB; i++) {
    if (i === F && (c.tick > 0.01 || c.heroLab > 0.01)) {
      if (c.cells < 0.01) continue;
    }
    const k = cand(i);
    if (!k) continue;
    const x = X(i);
    if (x < c.x0 - c.cw || x > c.x1 + c.cw) continue;
    const a = alphaOf(i, x);
    if (a <= 0.01) continue;
    const isF = i === F;
    const edge = isF
      ? 1
      : clamp((x - c.cw * 0.47 - c.x0) / 24 + 1, 0, 1) *
        clamp((c.x1 - x - c.cw * 0.47) / 24 + 1, 0, 1);
    const cellA = c.cells * a * edge;
    if (cellA > 0.01)
      paintCells(ctx, k, x, isF ? half : c.cw * 0.47, Y, c.pp, cellA, c.nums, fs, isF ? 1 : 0.55);
    if (c.fpc > 0.01) paintFpCompact(ctx, k, x, c.cw, Y, c.pp, c.fpc * a);
    const bodyW =
      cellA > 0.01
        ? clamp(c.cw * 0.045, 4, 9)
        : c.fpc > 0.01
          ? lerp(c.cw * 0.62, 3, c.fpc)
          : Math.max(1, c.cw * 0.64);
    // neighbours whose cells are cut off by the plot edge fade out whole, body included
    const ca = (c.cand + (1 - c.cand) * c.cells) * a * (isF ? 1 - c.tick : lerp(1, edge, c.cells));
    drawCandle(ctx, k, x, bodyW, Y, ca);
  }

  // ---- price line over the heatmap
  if (c.pline > 0.01) {
    ctx.strokeStyle = "rgba(244,246,250," + (0.92 * c.pline).toFixed(3) + ")";
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    let started = false;
    const cA = Math.max(0, iA * CPC),
      cB = Math.min(world.cols.length - 1, (Math.min(iB, F) + 1) * CPC - 1);
    for (let col = cA; col <= cB; col++) {
      const cl = world.cols[col]!;
      const x = X(col / CPC - 0.5 + 0.5 / CPC),
        y = Y(cl.mid);
      if (!started) {
        ctx.moveTo(x, y);
        started = true;
      } else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  // ---- whales, liquidation markers, radar
  if (c.wh > 0.01) paintWhales(ctx, world, c, g, iA, iB, P.liveT, fs);
  if (c.liq > 0.01) paintLiqMarks(ctx, c, g, cand, iA, iB);
  if (c.rad > 0.01) paintRadar(ctx, c, g, cand, iA, iB, fs);

  // ---- hero: trades in flight, the candle being built, its volume at price
  if (c.tick > 0.01 || c.lane > 0.01 || c.prof > 0.01)
    out.hero = paintHero(ctx, world, c, g, P, fs);

  // ---- the wall annotations of the heatmap chapter
  if (c.wallLab > 0.01) {
    const a = c.wallLab;
    ctx.font = font(fs, 500);
    const wy = Y(WALL_ASK),
      by = Y(WALL_BID);
    const lx = c.x1 - 10;
    ctx.textAlign = "right";
    ctx.fillStyle = "rgba(6,8,12," + (0.8 * a).toFixed(3) + ")";
    const t1 = "Ask wall " + fmtI(WALL_ASK) + " \u00b7 held",
      t2 = "Bid wall " + fmtI(WALL_BID) + " \u00b7 pulled";
    const w1 = ctx.measureText(t1).width + 12,
      w2 = ctx.measureText(t2).width + 12;
    ctx.fillRect(lx - w1 + 6, wy - 22, w1, 17);
    ctx.fillRect(Math.min(lx, X(47) + 8 + w2) - w2 + 6, by + 6, w2, 17);
    ctx.fillStyle = "rgba(236,239,244," + a.toFixed(3) + ")";
    ctx.fillText(t1, lx, wy - 13);
    ctx.fillText(t2, Math.min(lx, X(47) + 8 + w2), by + 15);
  }
  ctx.restore(); // plot clip

  // ---- CVD pane and liquidation bars
  if (c.cvdH > 2) paintCVD(ctx, c, g, cand, iA, iB, lastI, fs);
  if (c.liq > 0.01) paintLiqBars(ctx, c, g, cand, iA, iB);

  // ---- price axis
  const ax = c.x1;
  ctx.fillStyle = c.term > 0.5 ? PANEL : BG;
  ctx.fillRect(ax, c.y0 - 12, c.axisW, plotB - c.y0 + 24);
  ctx.strokeStyle = LINE;
  ctx.beginPath();
  ctx.moveTo(ax + 0.5, c.y0 - 12);
  ctx.lineTo(ax + 0.5, fullB + (c.timeH > 0 ? c.timeH : 0));
  ctx.stroke();
  const lastK = cand(Math.min(lastI, iB)) ?? world.candles[F]!;
  let lastP = lastK.c;
  if (c.tick > 0.01 || c.lane > 0.01) lastP = out.hero.c || lastP;
  const lastY = Y(lastP);
  for (let p = Math.ceil(pLo / pstep) * pstep; p <= pHi; p += pstep) {
    const y = Y(p);
    if (y < c.y0 + 2 || y > plotB - 4) continue;
    if (Math.abs(y - lastY) < 14) continue;
    txt(ctx, fmtN(p, pstep < 1 ? 1 : 0), ax + 8, y + 0.5, DIM, phone ? 9.5 : 10.5);
  }
  // live price tag
  if (lastY > c.y0 - 6 && lastY < plotB + 6) {
    const up = lastK.c >= lastK.o;
    ctx.fillStyle = c.tick > 0.5 || c.lane > 0.5 ? "#D9DDE3" : up ? "#0ECB81" : "#F6465D";
    ctx.fillRect(ax + 1, Math.round(lastY) - 9, c.axisW - 1, 18);
    txt(
      ctx,
      fmtP(lastP),
      ax + 6,
      Math.round(lastY) + 0.5,
      c.tick > 0.5 || c.lane > 0.5 ? "#0A0C10" : "#06120D",
      phone ? 9.5 : 10.5,
      500,
    );
    if (c.term > 0.5) {
      // dotted last price line across the plot
      ctx.fillStyle = "rgba(230,233,238,0.35)";
      for (let x = c.x0; x < c.x1; x += 5) ctx.fillRect(x, Math.round(lastY), 2, 1);
    }
  }

  // ---- time axis
  if (c.timeH > 2) {
    const ty = fullB + 2;
    ctx.strokeStyle = LINE;
    ctx.beginPath();
    ctx.moveTo(c.x0, ty + 0.5);
    ctx.lineTo(c.x1 + c.axisW, ty + 0.5);
    ctx.stroke();
    const every = c.cw >= 40 ? 2 : c.cw >= 18 ? 5 : c.cw >= 9 ? 10 : 15;
    for (let i = Math.ceil(iA / every) * every; i <= iB; i += every) {
      const x = X(i);
      if (x < c.x0 + 16 || x > c.x1 - 16) continue;
      txt(ctx, candleTime(i), x, ty + 12, DIM, phone ? 9.5 : 10, 400, "center");
    }
  }

  // ---- DOM: aligned ladder (story), book profile (heatmap), terminal ladder
  if (c.domA > 0.01 || c.domB > 0.01) paintDomAligned(ctx, world, c, g, P, fs);
  if (c.domC > 0.01) {
    if (phone) paintDomStrip(ctx, world, c, P, lastK);
    else paintDomLadder(ctx, world, c, P, lastK);
  }

  // ---- terminal legend, crosshair, footprint inset
  if (c.term > 0.01) {
    let hi: number | null = null;
    if (
      P.cross &&
      P.cross.x >= c.x0 &&
      P.cross.x <= c.x1 &&
      P.cross.y >= c.y0 - 10 &&
      P.cross.y <= fullB
    ) {
      hi = g.I(P.cross.x);
      if (!cand(hi)) hi = null;
    }
    out.hover = hi;
    const lk = cand(hi ?? Math.min(lastI, iB)) ?? lastK;
    legend(ctx, c, lk, phone, smooth((c.term - 0.6) / 0.4));
    if (P.cross && hi !== null) crosshair(ctx, c, g, P.cross, hi, fullB, phone);
    if (P.inset) {
      const k = cand(P.inset.i);
      if (k) out.insetBox = paintInset(ctx, c, g, k, P.inset.p, P.fpMode ?? "ba", phone);
    }
  }
  ctx.restore();
  return out;
}

function drawCandle(
  ctx: Ctx,
  k: Candle,
  x: number,
  bw: number,
  Y: (p: number) => number,
  a: number,
) {
  if (a <= 0.01) return;
  const up = k.c >= k.o,
    col = up ? UP : DN;
  ctx.fillStyle = rgba(col, a);
  const yh = Y(k.h),
    yl = Y(k.l);
  ctx.fillRect(Math.round(x) - 0.5, yh, 1, Math.max(1, yl - yh));
  const bt = Y(Math.max(k.o, k.c)),
    bb = Y(Math.min(k.o, k.c));
  ctx.fillRect(
    Math.round(x - bw / 2),
    Math.round(bt),
    Math.max(1, Math.round(bw)),
    Math.max(1, Math.round(bb - bt)),
  );
}

/** Footprint cells: sells (bid) left of the candle, buys (ask) right, numbers, imbalances bold, POC outlined. */
function paintCells(
  ctx: Ctx,
  k: Candle,
  x: number,
  half: number,
  Y: (p: number) => number,
  pp: number,
  a: number,
  nums: number,
  fs: number,
  strength: number,
) {
  const rows = k.rows;
  if (!rows.length) return;
  let mr = 0.01;
  for (const r of rows) mr = Math.max(mr, r.bid, r.ask);
  const bodyW = clamp(half * 0.09, 4, 9);
  const rowH = FP_STEP * pp;
  const imb = imbalances(rows);
  let poc = rows[0]!;
  for (const r of rows) if (r.bid + r.ask > poc.bid + poc.ask) poc = r;
  for (const r of rows) {
    const ya = Y(r.p + FP_STEP),
      yb = Y(r.p),
      rh = yb - ya;
    const gx = rh > 6 ? 1 : 0;
    ctx.fillStyle = rgba(DN, (0.06 + 0.34 * (r.bid / mr)) * a * strength);
    ctx.fillRect(x - half, ya + gx, half - bodyW / 2 - 2, rh - gx);
    ctx.fillStyle = rgba(UP, (0.06 + 0.34 * (r.ask / mr)) * a * strength);
    ctx.fillRect(x + bodyW / 2 + 2, ya + gx, half - bodyW / 2 - 2, rh - gx);
  }
  const pa = Y(poc.p + FP_STEP),
    pb = Y(poc.p);
  ctx.strokeStyle = "rgba(240,185,11," + (0.9 * a).toFixed(3) + ")";
  ctx.lineWidth = 1.2;
  ctx.strokeRect(
    Math.round(x - half) + 0.5,
    Math.round(pa) + 0.5,
    Math.round(half * 2) - 1,
    Math.max(2, Math.round(pb - pa) - 1),
  );
  if (nums > 0.01 && rowH >= 13 && half > 40) {
    const dec = half > 70 ? 2 : 1;
    const px = Math.min(fs + 1, Math.max(9, rowH * 0.46));
    for (let j = 0; j < rows.length; j++) {
      const r = rows[j]!,
        im = imb[j]!;
      const ym = Y(r.p + FP_STEP / 2) + 0.5;
      ctx.font = font(px, im.sell ? 600 : 400);
      ctx.textAlign = "right";
      ctx.fillStyle = im.sell
        ? "rgba(255,128,145," + (a * nums).toFixed(3) + ")"
        : "rgba(220,224,230," + (0.88 * a * nums).toFixed(3) + ")";
      ctx.fillText((r.bid * nums).toFixed(dec), x - bodyW / 2 - 8, ym);
      ctx.font = font(px, im.buy ? 600 : 400);
      ctx.textAlign = "left";
      ctx.fillStyle = im.buy
        ? "rgba(70,230,165," + (a * nums).toFixed(3) + ")"
        : "rgba(220,224,230," + (0.88 * a * nums).toFixed(3) + ")";
      ctx.fillText((r.ask * nums).toFixed(dec), x + bodyW / 2 + 8, ym);
    }
  }
}

/** Terminal footprint at 30-60 px per candle: thin per-level delta bars inside high-low, POC tick. */
function paintFpCompact(
  ctx: Ctx,
  k: Candle,
  x: number,
  cw: number,
  Y: (p: number) => number,
  pp: number,
  a: number,
) {
  const rows = k.rows;
  if (!rows.length) return;
  let md = 0.01;
  for (const r of rows) md = Math.max(md, Math.abs(r.ask - r.bid), r.ask + r.bid);
  const hw = cw * 0.42;
  let poc = rows[0]!;
  for (const r of rows) if (r.bid + r.ask > poc.bid + poc.ask) poc = r;
  for (const r of rows) {
    const ya = Y(Math.min(r.p + FP_STEP, k.h + 0.1)),
      yb = Y(Math.max(r.p, k.l - 0.1));
    if (yb - ya < 0.5) continue;
    const d = r.ask - r.bid,
      tot = r.ask + r.bid;
    const wv = Math.max(2, (tot / md) * hw);
    ctx.fillStyle = rgba(d >= 0 ? UP : DN, (0.18 + 0.5 * Math.min(1, (Math.abs(d) / md) * 2)) * a);
    ctx.fillRect(x - wv / 2, ya + 0.5, wv, Math.max(1, yb - ya - 1));
  }
  const py = Y(poc.p + FP_STEP / 2);
  ctx.fillStyle = "rgba(240,185,11," + (0.9 * a).toFixed(3) + ")";
  ctx.fillRect(x - hw, Math.round(py) - 0.5, hw * 2, 1.5);
}

function paintHeat(
  ctx: Ctx,
  world: World,
  c: Cam,
  g: ReturnType<typeof geom>,
  P: Paint,
  iA: number,
  iB: number,
  lastI: number,
) {
  const { X, Y } = g;
  const liveCol = c.fut > 0.01 ? Math.floor((lastI + liveAt(P.liveT).frac) * CPC) : (F + 1) * CPC;
  const cA = Math.max(0, iA * CPC),
    cB = Math.min(liveCol, (iB + 1) * CPC);
  const lh = HROW * c.pp;
  const sh = Math.max(1, Math.min(lh - 0.6, lh * 0.62 + 0.6));
  const pLo = g.P(c.y1 + 10),
    pHi = g.P(c.y0 - 10);
  const colX = (col: number) => X(col / CPC - 0.5);
  ctx.globalAlpha = c.heat;
  const SEG = 6;
  for (const o of world.orders) {
    if (o.c1 <= cA || o.c0 > cB || o.p < pLo || o.p > pHi) continue;
    const y = Y(o.p);
    const a0 = Math.max(o.c0, cA),
      a1 = Math.min(o.c1, cB);
    const base = heatQ(o.size);
    for (let s = Math.floor(a0 / SEG) * SEG; s < a1; s += SEG) {
      const s0 = Math.max(a0, s),
        s1 = Math.min(a1, s + SEG);
      if (s1 <= s0) continue;
      const mod = 0.8 + 0.4 * hash(Math.round(o.p * 10), s);
      const q = clamp(Math.round(base * mod), 2, QN);
      ctx.fillStyle = QCOL[q]!;
      const xa = colX(s0),
        xb = colX(s1);
      ctx.fillRect(xa, y - sh / 2, xb - xa + 0.4, sh);
    }
  }
  ctx.globalAlpha = 1;
}

function paintVP(
  ctx: Ctx,
  c: Cam,
  g: ReturnType<typeof geom>,
  cand: (i: number) => Candle | null,
  iA: number,
  iB: number,
) {
  const bin = FP_STEP * (c.pp * FP_STEP >= 6 ? 1 : c.pp * FP_STEP * 2 >= 6 ? 2 : 4);
  const m = new Map<number, number>();
  let tot = 0;
  for (let i = Math.max(iA, 0); i <= iB; i++) {
    const k = cand(i);
    if (!k) continue;
    const x = g.X(i);
    if (x < c.x0 || x > c.x1) continue;
    for (const r of k.rows) {
      const key = Math.floor(r.p / bin) * bin;
      m.set(key, (m.get(key) ?? 0) + r.bid + r.ask);
      tot += r.bid + r.ask;
    }
  }
  const keys = [...m.keys()].sort((a, b) => a - b);
  if (!keys.length) return;
  let poc = keys[0]!,
    pv = 0;
  for (const k of keys)
    if ((m.get(k) ?? 0) > pv) {
      pv = m.get(k) ?? 0;
      poc = k;
    }
  let lo = keys.indexOf(poc),
    hi = lo,
    acc = pv;
  while (acc < tot * 0.7 && (lo > 0 || hi < keys.length - 1)) {
    const dn = lo > 0 ? (m.get(keys[lo - 1]!) ?? 0) : -1,
      up = hi < keys.length - 1 ? (m.get(keys[hi + 1]!) ?? 0) : -1;
    if (up >= dn) {
      hi++;
      acc += up;
    } else {
      lo--;
      acc += dn;
    }
  }
  const maxW = (c.x1 - c.x0) * 0.24;
  const a = c.vp;
  const yA = g.Y(keys[hi]! + bin),
    yB = g.Y(keys[lo]!);
  ctx.fillStyle = "rgba(150,165,185," + (0.05 * a).toFixed(3) + ")";
  ctx.fillRect(c.x1 - maxW - 6, yA, maxW + 6, yB - yA);
  for (let j = 0; j < keys.length; j++) {
    const k = keys[j]!,
      v = m.get(k) ?? 0;
    const ya = g.Y(k + bin),
      yb = g.Y(k),
      bh = Math.max(1, yb - ya - 1);
    const bw = (v / pv) * maxW;
    const inVA = j >= lo && j <= hi;
    ctx.fillStyle =
      k === poc
        ? "rgba(240,185,11," + (0.8 * a).toFixed(3) + ")"
        : "rgba(150,165,185," + ((inVA ? 0.34 : 0.15) * a).toFixed(3) + ")";
    ctx.fillRect(c.x1 - bw, ya, bw, bh);
  }
  ctx.font = font(10, 500);
  ctx.textAlign = "right";
  ctx.fillStyle = "rgba(240,185,11," + a.toFixed(3) + ")";
  ctx.fillText("POC " + fmtI(poc + bin / 2), c.x1 - 4, g.Y(poc + bin) - 7);
}

function paintWhales(
  ctx: Ctx,
  world: World,
  c: Cam,
  g: ReturnType<typeof geom>,
  iA: number,
  iB: number,
  liveT: number,
  fs: number,
) {
  const { last, frac } = liveAt(liveT);
  const vis: World["whales"] = [];
  for (const wt of world.whales) {
    if (wt.i < iA || wt.i > iB) continue;
    if (wt.i > F && (wt.i > last || (wt.i === last && wt.f > frac))) continue;
    if (wt.i > F && c.fut < 0.01) continue;
    vis.push(wt);
  }
  // only the biggest prints in view, so the chart stays readable
  const top = vis.slice().sort((a, b) => b.usd - a.usd);
  const keep = new Set(top.slice(0, 9));
  const lab = new Set(top.slice(0, 3));
  for (const wt of vis) {
    if (!keep.has(wt)) continue;
    const x = g.X(wt.i),
      y = g.Y(wt.p);
    const r = (2.5 + 8 * Math.sqrt(wt.usd / 1.2e6)) * clamp(c.cw / 13, 0.7, 1.3);
    const col = wt.buy ? UP : DN;
    ctx.fillStyle = rgba(col, 0.12 * c.wh);
    ctx.strokeStyle = rgba(col, 0.85 * c.wh);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    if (lab.has(wt)) {
      ctx.font = font(fs - 1, 500);
      ctx.textAlign = "left";
      ctx.fillStyle = "rgba(230,233,238," + (0.85 * c.wh).toFixed(3) + ")";
      ctx.fillText(fmtUsd(wt.usd) + (wt.buy ? " buy" : " sell"), x + r + 4, y);
    }
  }
}

function liqMax(cand: (i: number) => Candle | null, iA: number, iB: number) {
  let m = 1;
  for (let i = iA; i <= iB; i++) {
    const k = cand(i);
    if (k) m = Math.max(m, k.liqL, k.liqS);
  }
  return m;
}

function paintLiqMarks(
  ctx: Ctx,
  c: Cam,
  g: ReturnType<typeof geom>,
  cand: (i: number) => Candle | null,
  iA: number,
  iB: number,
) {
  const mx = liqMax(cand, iA, iB);
  for (let i = iA; i <= iB; i++) {
    const k = cand(i);
    if (!k) continue;
    const x = g.X(i);
    if (k.liqL > mx * 0.75) {
      const s = 3 + 2.5 * (k.liqL / mx),
        y = g.Y(k.l) + 5;
      ctx.fillStyle = rgba(DN, 0.9 * c.liq);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - s, y + s * 1.5);
      ctx.lineTo(x + s, y + s * 1.5);
      ctx.fill();
    }
    if (k.liqS > mx * 0.75) {
      const s = 3 + 2.5 * (k.liqS / mx),
        y = g.Y(k.h) - 5;
      ctx.fillStyle = rgba(UP, 0.9 * c.liq);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - s, y - s * 1.5);
      ctx.lineTo(x + s, y - s * 1.5);
      ctx.fill();
    }
  }
}

function paintLiqBars(
  ctx: Ctx,
  c: Cam,
  g: ReturnType<typeof geom>,
  cand: (i: number) => Candle | null,
  iA: number,
  iB: number,
) {
  const y0 = c.y1 + 4,
    hh = 26 * c.liq;
  ctx.save();
  ctx.beginPath();
  ctx.rect(c.x0, y0 - 2, c.x1 - c.x0, hh + 4);
  ctx.clip();
  const mid = y0 + hh / 2;
  ctx.fillStyle = LINE;
  ctx.fillRect(c.x0, Math.round(mid), c.x1 - c.x0, 1);
  const bw = Math.max(1, c.cw * 0.5);
  const mx = liqMax(cand, iA, iB);
  for (let i = iA; i <= iB; i++) {
    const k = cand(i);
    if (!k) continue;
    const x = g.X(i);
    const hs = (k.liqS / mx) * (hh / 2 - 1),
      hl = (k.liqL / mx) * (hh / 2 - 1);
    ctx.fillStyle = rgba(UP, 0.7 * c.liq);
    ctx.fillRect(x - bw / 2, mid - hs, bw, hs);
    ctx.fillStyle = rgba(DN, 0.7 * c.liq);
    ctx.fillRect(x - bw / 2, mid + 1, bw, hl);
  }
  ctx.restore();
  ctx.save();
  ctx.globalAlpha = c.liq;
  txt(ctx, "LIQ", c.x0 + 6, y0 + 8, SUB, 9, 600);
  ctx.restore();
}

function paintRadar(
  ctx: Ctx,
  c: Cam,
  g: ReturnType<typeof geom>,
  cand: (i: number) => Candle | null,
  iA: number,
  iB: number,
  fs: number,
) {
  ctx.font = font(fs - 0.5, 500);
  for (let i = iA; i <= iB; i++) {
    const k = cand(i);
    if (!k || !k.radar) continue;
    const x = g.X(i);
    const sell = k.radarSide < 0;
    const col = sell ? DN : UP;
    const ya = sell ? g.Y(k.h) - 6 : g.Y(k.l) + 6;
    const yt = clamp(sell ? ya - 26 : ya + 26, c.y0 + 10, c.y1 - 10);
    ctx.strokeStyle = rgba(col, 0.8 * c.rad);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(Math.round(x) + 0.5, ya);
    ctx.lineTo(Math.round(x) + 0.5, yt);
    ctx.stroke();
    const tw = ctx.measureText(k.radar).width + 12;
    const tx = clamp(x - tw / 2, c.x0 + 2, c.x1 - tw - 2);
    ctx.fillStyle = "rgba(12,15,20," + (0.95 * c.rad).toFixed(3) + ")";
    ctx.fillRect(tx, yt - 9, tw, 18);
    ctx.strokeStyle = rgba(col, 0.9 * c.rad);
    ctx.strokeRect(Math.round(tx) + 0.5, Math.round(yt - 9) + 0.5, Math.round(tw), 18);
    ctx.fillStyle = "rgba(230,233,238," + c.rad.toFixed(3) + ")";
    ctx.textAlign = "left";
    ctx.fillText(k.radar, tx + 6, yt + 0.5);
  }
}

function paintCVD(
  ctx: Ctx,
  c: Cam,
  g: ReturnType<typeof geom>,
  cand: (i: number) => Candle | null,
  iA: number,
  iB: number,
  lastI: number,
  fs: number,
) {
  const y0 = c.y1 + (c.liq > 0.01 ? 30 * c.liq : 0) + 4,
    y1 = y0 + c.cvdH - 6;
  ctx.save();
  ctx.globalAlpha = c.cvd;
  ctx.strokeStyle = LINE;
  ctx.beginPath();
  ctx.moveTo(c.x0, Math.round(y0 - 2) + 0.5);
  ctx.lineTo(c.x1 + c.axisW, Math.round(y0 - 2) + 0.5);
  ctx.stroke();
  ctx.beginPath();
  ctx.rect(c.x0, y0, c.x1 - c.x0, y1 - y0);
  ctx.clip();
  let lo = 1e9,
    hi = -1e9;
  const pts: [number, number, number][] = [];
  for (let i = iA; i <= Math.min(iB, lastI); i++) {
    const k = cand(i);
    if (!k) continue;
    pts.push([g.X(i), k.cvd, k.buy - k.sell]);
    lo = Math.min(lo, k.cvd);
    hi = Math.max(hi, k.cvd);
  }
  if (pts.length > 1) {
    const pad = (hi - lo) * 0.15 + 1;
    const YC = (v: number) => y1 - 2 - ((v - lo + pad) / (hi - lo + 2 * pad)) * (y1 - y0 - 16);
    ctx.strokeStyle = "rgba(160,190,235,0.9)";
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    pts.forEach(([x, v], j) => (j ? ctx.lineTo(x, YC(v)) : ctx.moveTo(x, YC(v))));
    ctx.stroke();
    const last = pts[pts.length - 1]!;
    ctx.restore();
    ctx.save();
    ctx.globalAlpha = c.cvd;
    txt(ctx, "CVD", c.x0 + 6, y0 + 9, SUB, fs - 1, 600);
    txt(
      ctx,
      fmtS(last[1], 1) + " BTC",
      c.x0 + 36,
      y0 + 9,
      last[1] >= 0 ? "#3FE0A0" : "#FF7A8E",
      fs - 1,
      500,
    );
  }
  ctx.restore();
}

// ---- hero: the candle being built from its trades
function tickW(q: number, s: number) {
  return clamp(2 + Math.sqrt(q) * 8, 2.5, 15) * s;
}
function paintHero(
  ctx: Ctx,
  world: World,
  c: Cam,
  g: ReturnType<typeof geom>,
  P: Paint,
  fs: number,
) {
  const cd = world.candles[F]!;
  const { X, Y } = g;
  const xF = X(F);
  const BUILD = HERO.BUILD,
    FLY = HERO.FLY;
  const T = P.b * BUILD; // hero clock inside the build
  const landed = cd.trades.filter((t) => t.f * BUILD <= T + 1e-9);
  const k = partialOf(cd, landed);
  const s = c.half / 60; // tick scale grows with the camera
  const tH = clamp(c.pp - 1.4, 1.5, 6);
  const tickA = c.tick;
  // rows of 0.5 USD: sells stack left, buys right
  const rowsB = new Map<number, Trade[]>(),
    rowsS = new Map<number, Trade[]>();
  for (const t of landed) {
    const r = Math.round(t.p);
    const m = t.buy ? rowsB : rowsS;
    const l = m.get(r);
    if (l) l.push(t);
    else m.set(r, [t]);
  }
  const gapX = 7 * s;
  const cap = c.half - gapX - 2;
  const posOf = (list: Trade[], side: number) => {
    let tot = 0;
    const ws = list.map((t) => tickW(t.q, s));
    for (const w of ws) tot += w + 1;
    const f = tot > cap ? cap / tot : 1;
    let x = 0;
    return ws.map((w) => {
      const wv = Math.max(1, w * f);
      const gx = side > 0 ? xF + gapX + x : xF - gapX - x - wv;
      x += wv + f;
      return [gx, wv] as const;
    });
  };
  const fold = P.fold;
  if (tickA > 0.01 && landed.length) {
    const col = k.c >= k.o ? UP : DN;
    // column guide
    if (c.heroLab > 0.01) {
      ctx.fillStyle = "rgba(160,175,195," + (0.035 * c.heroLab).toFixed(3) + ")";
      ctx.fillRect(xF - c.half, c.y0 - 6, c.half * 2, c.y1 - c.y0 + 12);
    }
    for (const [mapS, side] of [
      [rowsS, -1],
      [rowsB, 1],
    ] as const) {
      ctx.fillStyle = rgba(side > 0 ? UP : DN, 0.9 * tickA * (1 - fold * 0.9));
      for (const [r, list] of mapS) {
        const y = Y(r);
        const ps = posOf(list, side);
        for (const [gx, wv] of ps) {
          const fx = xF + (gx - xF) * (1 - fold);
          ctx.fillRect(fx, y - tH / 2, wv * (1 - fold * 0.85), tH);
        }
      }
    }
    // wick and body of the forming candle
    const bw = lerp(14, Math.max(8, c.cw * 0.64), fold) * clamp(s, 0.8, 2);
    ctx.fillStyle = rgba(col, 0.95 * tickA);
    ctx.fillRect(Math.round(xF) - 0.5, Y(k.h), 1, Math.max(1, Y(k.l) - Y(k.h)));
    const bt = Y(Math.max(k.o, k.c)),
      bb = Y(Math.min(k.o, k.c));
    ctx.fillStyle = rgba(col, lerp(0.16, 1, fold) * tickA);
    ctx.fillRect(
      Math.round(xF - bw / 2),
      Math.round(bt),
      Math.round(bw),
      Math.max(1, Math.round(bb - bt)),
    );
    if (fold < 1) {
      ctx.strokeStyle = rgba(col, 0.95 * tickA);
      ctx.lineWidth = 1;
      ctx.strokeRect(
        Math.round(xF - bw / 2) + 0.5,
        Math.round(bt) + 0.5,
        Math.round(bw) - 1,
        Math.max(1, Math.round(bb - bt) - 1),
      );
    }
  }
  // volume at price (2.5 USD rows) of the trades that have passed the profile
  const profR = c.x1 - 10,
    profW = Math.max(40, (c.x1 - xF - c.half) * 0.42);
  const profL = profR - profW,
    profMid = profL + profW * 0.5;
  const laneR = c.x1;
  const fullB = new Map<number, Trade[]>(),
    fullS = new Map<number, Trade[]>();
  for (const t of cd.trades) {
    const r = Math.round(t.p);
    const m = t.buy ? fullB : fullS;
    const l = m.get(r);
    if (l) l.push(t);
    else m.set(r, [t]);
  }
  const fullRows = (buy: boolean) => (buy ? fullB : fullS);
  const flyX = (t: Trade, list: Map<number, Trade[]>) => {
    const r = Math.round(t.p);
    const arr = list.get(r);
    let tx = xF + (t.buy ? 1 : -1) * gapX;
    if (arr) {
      const ix = arr.indexOf(t);
      if (ix >= 0) {
        const ps = posOf(arr, t.buy ? 1 : -1);
        const pz = ps[ix];
        if (pz) tx = pz[0] + pz[1] / 2;
      }
    }
    return tx;
  };
  if (c.prof > 0.01) {
    const prof = new Map<number, { b: number; s: number }>();
    // trades that already landed, plus those in flight that passed the profile's middle
    let maxV = 0.01;
    let tot = 0;
    for (const t of cd.trades) {
      const lt = t.f * BUILD;
      if (lt > T + FLY) continue;
      if (lt > T) {
        const u = 1 - (lt - T) / FLY;
        const x = lerp(
          laneR,
          flyX(t, t.buy ? fullB : fullS),
          1 - Math.pow(1 - clamp(u, 0, 1), 1.8),
        );
        if (x > profMid) continue;
      }
      const key = Math.floor(t.p / HROW) * HROW;
      const v = prof.get(key) ?? { b: 0, s: 0 };
      if (t.buy) v.b += t.q;
      else v.s += t.q;
      prof.set(key, v);
      tot += t.q;
      maxV = Math.max(maxV, v.b + v.s);
    }
    let pocK = 0,
      pv = -1;
    for (const [kk, v] of prof)
      if (v.b + v.s > pv) {
        pv = v.b + v.s;
        pocK = kk;
      }
    const a = c.prof;
    const barH = Math.max(1.5, Math.min(HROW * c.pp - 1.5, 9));
    // value area (70%)
    if (pv > 0) {
      const keys = [...prof.keys()].sort((x, y) => x - y);
      let lo = keys.indexOf(pocK),
        hi = lo,
        acc = pv;
      while (acc < tot * 0.7 && (lo > 0 || hi < keys.length - 1)) {
        const dn =
          lo > 0 ? (prof.get(keys[lo - 1]!)?.b ?? 0) + (prof.get(keys[lo - 1]!)?.s ?? 0) : -1;
        const up =
          hi < keys.length - 1
            ? (prof.get(keys[hi + 1]!)?.b ?? 0) + (prof.get(keys[hi + 1]!)?.s ?? 0)
            : -1;
        if (up >= dn) {
          hi++;
          acc += up;
        } else {
          lo--;
          acc += dn;
        }
      }
      const ya = Y(keys[hi]! + HROW),
        yb = Y(keys[lo]!);
      ctx.fillStyle = "rgba(160,175,195," + (0.04 * a).toFixed(3) + ")";
      ctx.fillRect(profL - 4, ya, profW + 4, yb - ya);
      ctx.fillStyle = "rgba(160,175,195," + (0.3 * a).toFixed(3) + ")";
      ctx.fillRect(profL - 4, Math.round(ya), profW + 4, 1);
      ctx.fillRect(profL - 4, Math.round(yb), profW + 4, 1);
      if (!P.phone) {
        txt(ctx, "VAH", profL - 8, ya, "rgba(139,148,163," + a.toFixed(3) + ")", 9.5, 400, "right");
        txt(ctx, "VAL", profL - 8, yb, "rgba(139,148,163," + a.toFixed(3) + ")", 9.5, 400, "right");
      }
    }
    for (const [kk, v] of prof) {
      const y = Y(kk + HROW / 2);
      const len = ((v.b + v.s) / maxV) * profW,
        ls = len * (v.s / Math.max(0.0001, v.b + v.s));
      ctx.fillStyle = rgba(DN, 0.55 * a);
      ctx.fillRect(profR - ls, y - barH / 2, ls, barH);
      ctx.fillStyle = rgba(UP, 0.55 * a);
      ctx.fillRect(profR - len, y - barH / 2, len - ls, barH);
      if (kk === pocK) {
        ctx.strokeStyle = "rgba(240,185,11," + (0.9 * a).toFixed(3) + ")";
        ctx.lineWidth = 1;
        ctx.strokeRect(
          Math.round(profR - len) - 1.5,
          Math.round(y - barH / 2) - 1.5,
          Math.round(len) + 3,
          Math.round(barH) + 3,
        );
      }
    }
  }
  // trades in flight, from the right edge through the profile into the candle
  if (c.lane > 0.01 && !P.still) {
    for (const t of cd.trades) {
      const lt = t.f * BUILD;
      if (lt <= T || lt > T + FLY) continue;
      const u = clamp(1 - (lt - T) / FLY, 0, 1);
      const tx = flyX(t, fullRows(t.buy));
      const x = lerp(laneR, tx, 1 - Math.pow(1 - u, 1.8));
      const y = Y(Math.round(t.p));
      const sq = clamp(3.2 + Math.sqrt(t.q) * 4.6, 3.5, 11) * (P.phone ? 0.85 : 1);
      const settle = clamp((u - 0.84) / 0.16, 0, 1);
      const mw = lerp(sq, tickW(t.q, s), settle),
        mh = lerp(sq, tH, settle);
      const col = t.buy ? UP : DN;
      const speed = 1.8 * Math.pow(1 - u, 0.8) * ((laneR - tx) / FLY);
      const trail = clamp(speed * 0.08, 0, 40);
      if (trail > 1) {
        ctx.fillStyle = rgba(col, 0.3 * c.lane);
        ctx.fillRect(x + mw / 2, y - 0.5, trail, 1);
      }
      ctx.fillStyle = rgba(col, 0.95 * c.lane);
      ctx.fillRect(x - mw / 2, y - mh / 2, mw, mh);
      if (t.q >= 2 && settle < 1) {
        ctx.font = font(fs - 1, 500);
        ctx.textAlign = "left";
        ctx.fillStyle = "rgba(230,233,238," + (0.85 * (1 - settle) * c.lane).toFixed(3) + ")";
        ctx.fillText(fmtN(t.q, 2) + " BTC", x - mw / 2, y - mh / 2 - 8);
      }
    }
  }
  // small captions
  if (c.heroLab > 0.01) {
    const a = c.heroLab;
    const col = "rgba(139,148,163," + a.toFixed(3) + ")";
    const yCap = c.y0 - (P.phone ? 14 : 22);
    txt(
      ctx,
      (P.phone ? "Now " : "Current candle ") + candleTime(F),
      xF,
      yCap,
      col,
      P.phone ? 9.5 : 10.5,
      400,
      "center",
    );
    txt(
      ctx,
      P.phone ? "Profile" : "Volume at price",
      profR,
      yCap,
      col,
      P.phone ? 9.5 : 10.5,
      400,
      "right",
    );
    if (!P.phone)
      txt(ctx, "\u2190 trades", (xF + c.half + profL) / 2, yCap, col, 10.5, 400, "center");
  }
  return { n: landed.length, buy: k.buy, sell: k.sell, c: k.c, h: k.h, l: k.l, o: k.o };
}

// ---- DOM
function groupBook(world: World, col: number, t: number) {
  const b = world.bookAt(col);
  const g = (m: Map<number, number>) => {
    const o = new Map<number, number>();
    for (const [p, s] of m) {
      const k = Math.floor(p / FP_STEP + 1e-9) * FP_STEP;
      o.set(k, (o.get(k) ?? 0) + s);
    }
    return o;
  };
  const asks = g(b.asks),
    bids = g(b.bids);
  // a little resting size everywhere, refreshed a few times a second
  const tick = Math.floor(t * 3);
  // walls (over 100 BTC) show their exact resting size, so the page text can quote the ladder
  const size = (m: Map<number, number>, k: number) => {
    const base = m.get(k) ?? 0;
    return base > 100
      ? base
      : base + 0.15 + 2.4 * Math.pow(hash(Math.round(k), (tick >> 1) + col), 2.2);
  };
  return { asks, bids, size };
}

function paintDomAligned(
  ctx: Ctx,
  world: World,
  c: Cam,
  g: ReturnType<typeof geom>,
  P: Paint,
  fs: number,
) {
  const col = (F + 1) * CPC - 1;
  const last = world.candles[F]!.c;
  const B = groupBook(world, col, P.still ? 0 : P.t);
  const x = c.domX,
    w = c.domW;
  const pLo = g.P(c.y1),
    pHi = g.P(c.y0);
  const rowH = FP_STEP * c.pp;
  let maxS = 30;
  for (let p = Math.floor(pLo / FP_STEP) * FP_STEP; p <= pHi; p += FP_STEP) {
    const side = p >= last ? 1 : -1;
    maxS = Math.max(maxS, B.size(side > 0 ? B.asks : B.bids, p));
  }
  const aA = c.domA,
    aB = c.domB;
  const aAll = Math.max(aA, aB);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, c.y0 - 10, w, c.y1 - c.y0 + 20);
  ctx.clip();
  if (aA > 0.01) {
    txt(
      ctx,
      "DOM \u00b7 group 5",
      x + 4,
      c.y0 - 18,
      "rgba(139,148,163," + aA.toFixed(3) + ")",
      fs - 0.5,
      500,
    );
  }
  const lastRow = Math.floor(last / FP_STEP) * FP_STEP;
  for (let p = Math.floor(pLo / FP_STEP) * FP_STEP; p <= pHi; p += FP_STEP) {
    const ask = p > lastRow,
      bid = p < lastRow;
    const ya = g.Y(p + FP_STEP),
      yb = g.Y(p);
    if (yb < c.y0 - 10 || ya > c.y1 + 10) continue;
    const ym = (ya + yb) / 2;
    if (!ask && !bid) {
      // middle row: last trade and spread
      if (aA > 0.01) {
        ctx.fillStyle = "rgba(24,30,40," + aA.toFixed(3) + ")";
        ctx.fillRect(x, ya + 1, w, yb - ya - 2);
        txt(ctx, fmtP(last), x + 8, ym, "rgba(246,70,93," + aA.toFixed(3) + ")", fs, 600);
        txt(
          ctx,
          "spread 0.1",
          x + w - 8,
          ym,
          "rgba(139,148,163," + aA.toFixed(3) + ")",
          fs - 1,
          400,
          "right",
        );
      }
      continue;
    }
    const s = B.size(ask ? B.asks : B.bids, p);
    const wall = s > 60;
    const barMax = aA > 0.5 ? w * 0.52 : w - 6;
    const bw = Math.max(1, Math.min(1, s / maxS) * barMax);
    const colr = ask ? DN : UP;
    const bx = aA > 0.5 ? x + w - bw - 4 : x + 2;
    ctx.fillStyle = rgba(colr, (wall ? 0.62 : 0.3) * aAll);
    ctx.fillRect(bx, ya + 1, bw, Math.max(1, yb - ya - 2));
    if (aA > 0.01 && rowH >= 15) {
      const tc = ask ? "rgba(255,138,154," : "rgba(94,240,176,";
      txt(ctx, fmtI(p), x + 8, ym, tc + aA.toFixed(3) + ")", fs, 400);
      txt(
        ctx,
        fmtN(s, s >= 10 ? 2 : 3),
        x + 8 + (P.phone ? 46 : 64),
        ym,
        (wall ? "rgba(255,255,255," : "rgba(200,207,217,") + aA.toFixed(3) + ")",
        fs,
        wall ? 600 : 400,
      );
    }
    if (wall && aA > 0.01 && !P.phone)
      txt(ctx, "wall", bx - 6, ym, "rgba(236,239,244," + aA.toFixed(3) + ")", fs - 1, 500, "right");
  }
  ctx.restore();
}

function paintDomLadder(ctx: Ctx, world: World, c: Cam, P: Paint, lastK: Candle) {
  const a = c.domC;
  const { last, frac } = liveAt(P.liveT);
  const col = Math.min(world.cols.length - 1, Math.floor((last + frac) * CPC));
  const B = groupBook(world, col, P.still ? 0 : P.t);
  const x = c.domX,
    w = c.domW,
    y = c.ty + 1,
    h = c.th - 2;
  if (w < 20) return;
  ctx.save();
  ctx.globalAlpha = a;
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = "#0A0D12";
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = LINE;
  ctx.beginPath();
  ctx.moveTo(x + 0.5, y);
  ctx.lineTo(x + 0.5, y + h);
  ctx.stroke();
  const head = 30,
    foot = 34,
    rh = 18;
  txt(ctx, "DOM", x + 10, y + 16, "#C9D1DC", 10.5, 600);
  txt(ctx, "Group 5 \u00b7 BTC", x + w - 10, y + 16, DIM, 9.5, 400, "right");
  ctx.fillStyle = LINE;
  ctx.fillRect(x, y + head - 1, w, 1);
  const n = Math.max(3, Math.floor((h - head - foot - rh) / rh / 2));
  const P0 = lastK.c;
  const mid = y + head + n * rh;
  const lastRow = Math.floor(P0 / FP_STEP) * FP_STEP;
  let maxS = 30;
  const rowsA: [number, number][] = [],
    rowsB: [number, number][] = [];
  for (let k = 0; k < n; k++) {
    const pa = lastRow + (k + 1) * FP_STEP,
      pb = lastRow - k * FP_STEP;
    const sa = B.size(B.asks, pa),
      sb = B.size(B.bids, pb);
    rowsA.push([pa, sa]);
    rowsB.push([pb, sb]);
    maxS = Math.max(maxS, sa, sb);
  }
  const barX = x + w * 0.62,
    barMax = w * 0.38 - 6;
  const row = (p: number, s: number, yy: number, ask: boolean) => {
    const wall = s > 60;
    const bw = Math.max(1, (s / maxS) * barMax);
    ctx.fillStyle = rgba(ask ? DN : UP, wall ? 0.45 : 0.2);
    ctx.fillRect(barX, yy + 2, bw, rh - 4);
    txt(ctx, fmtI(p), x + 10, yy + rh / 2 + 0.5, ask ? "#FF8A9A" : "#5EF0B0", 10, 400);
    txt(
      ctx,
      fmtN(s, s >= 10 ? 2 : 3),
      barX - 8,
      yy + rh / 2 + 0.5,
      wall ? "#FFFFFF" : "#AEB7C4",
      10,
      wall ? 600 : 400,
      "right",
    );
  };
  for (let k = 0; k < n; k++) row(rowsA[k]![0], rowsA[k]![1], mid - (k + 1) * rh, true);
  for (let k = 0; k < n; k++) row(rowsB[k]![0], rowsB[k]![1], mid + rh + k * rh, false);
  ctx.fillStyle = "#121822";
  ctx.fillRect(x + 1, mid, w - 1, rh);
  const up = lastK.c >= lastK.o;
  txt(ctx, fmtP(P0), x + 10, mid + rh / 2 + 0.5, up ? "#0ECB81" : "#F6465D", 10.5, 600);
  txt(ctx, "spr 0.1", x + w - 10, mid + rh / 2 + 0.5, "#8A94A3", 9.5, 400, "right");
  const fy = y + h - foot;
  ctx.fillStyle = LINE;
  ctx.fillRect(x, fy, w, 1);
  let sa = 0,
    sb = 0;
  for (const r of rowsA) sa += r[1];
  for (const r of rowsB) sb += r[1];
  txt(ctx, "Bids " + fmtN(sb, 1), x + 10, fy + 12, "#5EF0B0", 9.5);
  txt(ctx, "Asks " + fmtN(sa, 1), x + w - 10, fy + 12, "#FF8A9A", 9.5, 400, "right");
  const tot = sa + sb || 1,
    bwid = w - 20;
  ctx.fillStyle = rgba(UP, 0.7);
  ctx.fillRect(x + 10, fy + 24, Math.round((bwid * sb) / tot), 3);
  ctx.fillStyle = rgba(DN, 0.7);
  ctx.fillRect(
    x + 11 + Math.round((bwid * sb) / tot),
    fy + 24,
    bwid - Math.round((bwid * sb) / tot) - 1,
    3,
  );
  ctx.restore();
}

function paintDomStrip(ctx: Ctx, world: World, c: Cam, P: Paint, lastK: Candle) {
  const a = c.domC;
  const h = c.domH;
  if (h < 20) return;
  const { last, frac } = liveAt(P.liveT);
  const col = Math.min(world.cols.length - 1, Math.floor((last + frac) * CPC));
  const B = groupBook(world, col, P.still ? 0 : P.t);
  const x = c.tx,
    w = c.tw,
    y = c.ty + c.th - h;
  ctx.save();
  ctx.globalAlpha = a;
  ctx.fillStyle = "#0A0D12";
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = LINE;
  ctx.fillRect(x, y, w, 1);
  const rh = 17,
    head = 22,
    foot = 22,
    n = Math.max(2, Math.floor((h - head - foot) / rh));
  const half = Math.floor(w / 2);
  txt(ctx, "DOM \u00b7 Bid", x + 10, y + 12, "#C9D1DC", 10, 600);
  txt(ctx, "Ask", x + half + 8, y + 12, "#C9D1DC", 10, 600);
  txt(ctx, "Group 5", x + w - 10, y + 12, DIM, 9.5, 400, "right");
  const P0 = lastK.c,
    lastRow = Math.floor(P0 / FP_STEP) * FP_STEP;
  let maxS = 30;
  const rs: [number, number, number, number][] = [];
  for (let k = 0; k < n; k++) {
    const pb = lastRow - k * FP_STEP,
      pa = lastRow + (k + 1) * FP_STEP;
    const sb = B.size(B.bids, pb),
      sa = B.size(B.asks, pa);
    rs.push([pb, sb, pa, sa]);
    maxS = Math.max(maxS, sa, sb);
  }
  for (let k = 0; k < n; k++) {
    const [pb, sb, pa, sa] = rs[k]!;
    const yy = y + head + k * rh;
    const bb = Math.max(1, (half - 4) * Math.min(1, sb / maxS)),
      ab = Math.max(1, (half - 4) * Math.min(1, sa / maxS));
    ctx.fillStyle = rgba(UP, sb > 60 ? 0.4 : 0.17);
    ctx.fillRect(x + half - bb, yy + 1, bb, rh - 2);
    ctx.fillStyle = rgba(DN, sa > 60 ? 0.4 : 0.17);
    ctx.fillRect(x + half + 1, yy + 1, ab, rh - 2);
    txt(ctx, fmtI(pb), x + 10, yy + rh / 2 + 0.5, "#5EF0B0", 10);
    txt(
      ctx,
      fmtN(sb, sb >= 10 ? 2 : 3),
      x + half - 8,
      yy + rh / 2 + 0.5,
      sb > 60 ? "#FFFFFF" : "#AEB7C4",
      10,
      sb > 60 ? 600 : 400,
      "right",
    );
    txt(ctx, fmtI(pa), x + half + 8, yy + rh / 2 + 0.5, "#FF8A9A", 10);
    txt(
      ctx,
      fmtN(sa, sa >= 10 ? 2 : 3),
      x + w - 10,
      yy + rh / 2 + 0.5,
      sa > 60 ? "#FFFFFF" : "#AEB7C4",
      10,
      sa > 60 ? 600 : 400,
      "right",
    );
  }
  const fy = y + h - foot;
  ctx.fillStyle = LINE;
  ctx.fillRect(x, fy, w, 1);
  const up = lastK.c >= lastK.o;
  txt(ctx, "Last " + fmtP(P0), x + 10, fy + 11, up ? "#0ECB81" : "#F6465D", 10, 500);
  txt(ctx, "Spread 0.1", x + w - 10, fy + 11, "#8A94A3", 10, 400, "right");
  ctx.restore();
}

function legend(ctx: Ctx, c: Cam, k: Candle, phone: boolean, a: number) {
  ctx.save();
  ctx.globalAlpha = a;
  const y = c.ty + 15;
  let x = c.tx + 10;
  const col = k.c >= k.o ? "#0ECB81" : "#F6465D";
  ctx.font = font(phone ? 10 : 10.5, 600);
  ctx.textAlign = "left";
  ctx.fillStyle = INK;
  const t0 = "BTCUSDT";
  ctx.fillText(t0, x, y);
  x += ctx.measureText(t0).width + 8;
  txt(ctx, candleTime(k.i), x, y, SUB, phone ? 10 : 10.5);
  x += phone ? 40 : 46;
  const parts: [string, number][] = phone
    ? [["C", k.c]]
    : [
        ["O", k.o],
        ["H", k.h],
        ["L", k.l],
        ["C", k.c],
      ];
  for (const [lab, v] of parts) {
    txt(ctx, lab, x, y, DIM, phone ? 10 : 10.5);
    x += 10;
    const s = fmtP(v);
    txt(ctx, s, x, y, col, phone ? 10 : 10.5);
    x += ctx.measureText(s).width + 12;
  }
  const d = k.buy - k.sell;
  txt(ctx, "\u0394 " + fmtS(d, 1), x, y, d >= 0 ? "#3FE0A0" : "#FF7A8E", phone ? 10 : 10.5);
  ctx.restore();
}

function crosshair(
  ctx: Ctx,
  c: Cam,
  g: ReturnType<typeof geom>,
  cr: { x: number; y: number },
  i: number,
  bottom: number,
  phone: boolean,
) {
  const x = Math.round(g.X(i)) + 0.5,
    y = Math.round(cr.y) + 0.5;
  ctx.save();
  ctx.strokeStyle = "rgba(200,210,225,0.4)";
  ctx.setLineDash([3, 3]);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x, c.y0 - 8);
  ctx.lineTo(x, bottom);
  if (y > c.y0 && y < c.y1) {
    ctx.moveTo(c.x0, y);
    ctx.lineTo(c.x1, y);
  }
  ctx.stroke();
  ctx.setLineDash([]);
  if (y > c.y0 && y < c.y1) {
    ctx.fillStyle = "#2A3240";
    ctx.fillRect(c.x1 + 1, y - 9, c.axisW - 1, 18);
    txt(ctx, fmtP(g.P(cr.y)), c.x1 + 6, y + 0.5, INK, phone ? 9.5 : 10.5, 500);
  }
  if (c.timeH > 2) {
    ctx.fillStyle = "#2A3240";
    ctx.fillRect(x - 24, bottom + 3, 48, 18);
    txt(ctx, candleTime(i), x, bottom + 12.5, INK, 10, 500, "center");
  }
  ctx.restore();
}

/** Footprint box for a clicked candle: price, Bid x Ask (or Delta / Volume), POC outlined, totals. */
function paintInset(
  ctx: Ctx,
  c: Cam,
  g: ReturnType<typeof geom>,
  k: Candle,
  p: number,
  mode: "ba" | "delta" | "vol",
  phone: boolean,
): Rect {
  const rows = [...k.rows].reverse();
  const imb = imbalances(k.rows).reverse();
  const W = phone ? 196 : 226,
    rowH = phone ? 16 : 17;
  const n = rows.length;
  const H = 30 + 16 + n * rowH + 28;
  const cx = g.X(k.i);
  let x = cx + c.cw / 2 + 14;
  if (x + W > c.x1 - 6) x = cx - c.cw / 2 - 14 - W;
  x = Math.round(clamp(x, c.x0 + 6, c.x1 - W - 6));
  const yMid = g.Y((k.h + k.l) / 2);
  const y = Math.round(clamp(yMid - H / 2, c.y0 + 4, c.y1 - H - 2));
  const e = ease(p);
  ctx.save();
  ctx.strokeStyle = "rgba(240,185,11,0.75)";
  ctx.lineWidth = 1;
  ctx.strokeRect(
    Math.round(cx - c.cw / 2) + 0.5,
    Math.round(g.Y(k.h)) - 3.5,
    Math.max(3, Math.round(c.cw) - 1),
    Math.round(g.Y(k.l) - g.Y(k.h)) + 7,
  );
  const ex = x > cx ? x : x + W;
  ctx.beginPath();
  ctx.moveTo(cx + (x > cx ? c.cw / 2 + 1 : -c.cw / 2 - 1), Math.round(yMid) + 0.5);
  ctx.lineTo(ex, Math.round(yMid) + 0.5);
  ctx.stroke();
  const oy = clamp(Math.round(yMid), y, y + H);
  const top = oy - (oy - y) * e,
    bot = oy + (y + H - oy) * e;
  ctx.beginPath();
  ctx.rect(x - 1, top - 1, W + 2, bot - top + 2);
  ctx.clip();
  ctx.fillStyle = "#0E1218";
  ctx.fillRect(x, y, W, H);
  ctx.strokeStyle = "rgba(160,175,195,0.3)";
  ctx.strokeRect(x + 0.5, y + 0.5, W - 1, H - 1);
  txt(ctx, "Footprint", x + 10, y + 15, INK, 10.5, 600);
  txt(ctx, candleTime(k.i), x + 76, y + 15, SUB, 10);
  ctx.strokeStyle = SUB;
  const kx = x + W - 15,
    ky = y + 15;
  ctx.beginPath();
  ctx.moveTo(kx - 4, ky - 4);
  ctx.lineTo(kx + 4, ky + 4);
  ctx.moveTo(kx + 4, ky - 4);
  ctx.lineTo(kx - 4, ky + 4);
  ctx.stroke();
  ctx.fillStyle = LINE;
  ctx.fillRect(x, y + 29, W, 1);
  const head =
    mode === "delta" ? "Delta (BTC)" : mode === "vol" ? "Volume (BTC)" : "Bid \u00d7 Ask (BTC)";
  const cP = x + (phone ? 62 : 70),
    cwid = W - (cP - x) - 8,
    mid = cP + cwid / 2;
  txt(ctx, "Price", x + 10, y + 38, DIM, 9);
  txt(ctx, head, mid, y + 38, DIM, 9, 400, "center");
  let md = 0.01,
    mv = 0.01;
  for (const r of rows) {
    md = Math.max(md, Math.abs(r.ask - r.bid));
    mv = Math.max(mv, r.ask + r.bid);
  }
  let poc: FpRow = rows[0]!;
  for (const r of rows) if (r.bid + r.ask > poc.bid + poc.ask) poc = r;
  const y0 = y + 46;
  rows.forEach((r, j) => {
    const yy = y0 + j * rowH,
      d = r.ask - r.bid,
      im = imb[j]!;
    if (mode === "vol") {
      ctx.fillStyle = "rgba(150,170,200,0.26)";
      ctx.fillRect(cP, yy + 1, Math.max(1, (cwid * (r.bid + r.ask)) / mv), rowH - 2);
    } else {
      ctx.fillStyle = rgba(d >= 0 ? UP : DN, 0.06 + 0.3 * Math.min(1, Math.abs(d) / md));
      ctx.fillRect(cP, yy + 1, cwid, rowH - 2);
    }
    if (r === poc) {
      ctx.strokeStyle = GOLD;
      ctx.strokeRect(cP + 0.5, yy + 1.5, cwid - 1, rowH - 3);
    }
    txt(ctx, fmtI(r.p), x + 10, yy + rowH / 2 + 0.5, "#AEB7C4", 10);
    if (mode === "delta")
      txt(
        ctx,
        fmtS(d, 2),
        mid,
        yy + rowH / 2 + 0.5,
        d >= 0 ? "#5EF0B0" : "#FF8A9A",
        10,
        im.buy || im.sell ? 600 : 400,
        "center",
      );
    else if (mode === "vol")
      txt(
        ctx,
        fmtN(r.bid + r.ask, 2),
        cP + cwid - 6,
        yy + rowH / 2 + 0.5,
        "#D5DCE6",
        10,
        r === poc ? 600 : 400,
        "right",
      );
    else {
      txt(
        ctx,
        fmtN(r.bid, 2),
        mid - 7,
        yy + rowH / 2 + 0.5,
        im.sell ? "#FF8A9A" : "#C3CBD6",
        10,
        im.sell ? 600 : 400,
        "right",
      );
      txt(ctx, "\u00d7", mid, yy + rowH / 2 + 0.5, "#5D6878", 10, 400, "center");
      txt(
        ctx,
        fmtN(r.ask, 2),
        mid + 7,
        yy + rowH / 2 + 0.5,
        im.buy ? "#5EF0B0" : "#C3CBD6",
        10,
        im.buy ? 600 : 400,
        "left",
      );
    }
  });
  const fy = y + H - 28;
  ctx.fillStyle = LINE;
  ctx.fillRect(x, fy, W, 1);
  const dT = k.buy - k.sell;
  txt(ctx, "Vol " + fmtN(k.buy + k.sell, 1), x + 10, fy + 14, "#AEB7C4", 10);
  txt(
    ctx,
    "\u0394 " + fmtS(dT, 1),
    x + W - 10,
    fy + 14,
    dT >= 0 ? "#0ECB81" : "#F6465D",
    10,
    600,
    "right",
  );
  ctx.restore();
  return { x, y, w: W, h: H };
}

// ---------------------------------------------------------------- facts for the page text
/** Numbers the captions quote, computed from the same demo data the chart draws. */
export function storyFacts(world: World) {
  const fk = world.candles[F]!;
  const top = [...fk.rows].reverse()[0]!;
  const wall = world.orders.find((o) => o.p === WALL_ASK && o.size > 100);
  const book = groupBook(world, (F + 1) * CPC - 1, 0);
  const bidWall = world.orders.find((o) => o.p === WALL_BID && o.size > 100);
  const heldMin = wall ? Math.round(((F + 1) * CPC - wall.c0) / CPC) : 0;
  return {
    trades: fk.trades.length,
    high: fk.h,
    close: fk.c,
    topRow: top.p,
    topBid: top.bid,
    topAsk: top.ask,
    poc: fk.poc,
    wallSize: book.size(book.asks, WALL_ASK),
    wallHeldMin: heldMin,
    bidPulledAt: bidWall ? candleTime(Math.floor(bidWall.c1 / CPC)) : "",
  };
}

/** Live readouts for the tool rows next to the terminal. */
export function readouts(world: World, liveT: number) {
  const { last } = liveAt(liveT);
  const k = candleAt(world, last, liveT) ?? world.candles[last - 1]!;
  const prev = world.candles[Math.max(0, last - 1)]!;
  // visible-range volume profile POC (last 40 candles)
  const m = new Map<number, number>();
  for (let i = Math.max(0, last - 40); i <= last; i++) {
    const kk = i === last ? k : world.candles[i]!;
    for (const r of kk.rows) m.set(r.p, (m.get(r.p) ?? 0) + r.bid + r.ask);
  }
  let poc = 0,
    pv = -1;
  for (const [p, v] of m)
    if (v > pv) {
      pv = v;
      poc = p;
    }
  const { frac } = liveAt(liveT);
  const wh = world.whales.filter((x) => x.i < last || (x.i === last && x.f <= frac)).pop();
  let liqI = last;
  while (
    liqI > 0 &&
    (world.candles[liqI]?.liqL ?? 0) < 120000 &&
    (world.candles[liqI]?.liqS ?? 0) < 120000
  )
    liqI--;
  const lq = world.candles[liqI]!;
  let rI = last;
  while (rI > 0 && !world.candles[rI]?.radar) rI--;
  const rk = world.candles[rI]!;
  return {
    cvd: k.cvd,
    cvdUp: k.cvd >= prev.cvd,
    poc: poc + FP_STEP / 2,
    whale: wh ? fmtUsd(wh.usd) + (wh.buy ? " buy" : " sell") : "",
    whaleBuy: wh ? wh.buy : true,
    liq: lq.liqL >= lq.liqS ? "Longs " + fmtUsd(lq.liqL) : "Shorts " + fmtUsd(lq.liqS),
    liqLong: lq.liqL >= lq.liqS,
    radar: (rk.radar ?? "") + " " + candleTime(rI),
    radarUp: rk.radarSide > 0,
    price: k.c,
    up: k.c >= k.o,
  };
}

let shared: World | null = null;
/** One demo world per page: the hero, the story, the terminal and the page text all read from it. */
export function sharedWorld(): World {
  if (!shared) shared = createWorldLocal();
  return shared;
}
