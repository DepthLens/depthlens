/* DepthLens landing (v12) — chart drawing. Pure functions: every frame depends only on (w, h, t).
   Typed port of the approved preview's charts.js; the drawing output is the same call for call.
   Browser-safe and SSR-safe: nothing here touches window/document until a chart is built in the browser
   (offscreen canvases come from the canvas factory, which defaults to document.createElement). */

export type Ctx = CanvasRenderingContext2D;
export type CanvasFactory = (w: number, h: number) => HTMLCanvasElement;
type RGB = readonly [number, number, number];
type OHLC = readonly [number, number, number, number];
type Align = "left" | "right" | "center";

/* ---------- environment ---------- */
let makeCanvas: CanvasFactory = (w, h) => {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
};
/** Offscreen canvases for the heat fields (tests and the frame renderer pass their own). */
export function setCanvasFactory(f: CanvasFactory) {
  makeCanvas = f;
}
const ctx2d = (c: HTMLCanvasElement) => c.getContext("2d") as Ctx;

const FAMILY =
  '"DL Inter", Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const font = (wt: number, px: number) => wt + " " + px + "px " + FAMILY;

const COL = {
  bg: "#0b0d11",
  text: "#e9ebef",
  soft: "rgba(233,235,239,0.78)",
  muted: "rgba(233,235,239,0.52)",
  faint: "rgba(233,235,239,0.30)",
  up: [56, 186, 138] as RGB,
  down: [226, 98, 108] as RGB,
  gold: [245, 197, 24] as RGB,
};
const rgba = (c: RGB, a: number) => "rgba(" + c[0] + "," + c[1] + "," + c[2] + "," + a + ")";

/* ---------- math ---------- */
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const sstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const easeOut = (t: number) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
const easeInOut = (t: number) => {
  t = clamp(t, 0, 1);
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
};
/** deterministic 0..1 from an integer */
export function hash(n: number) {
  let x = (n | 0) ^ 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}
const h2 = (a: number, b: number) => hash(a * 7919 + b * 104729 + 13);
/** smooth 1-D value noise along price; knots every g dollars, each knot breathing slowly over time x */
function priceNoise(p: number, x: number, g: number, seed: number) {
  const q = p / g;
  const i0 = Math.floor(q);
  const f = q - i0;
  const u = f * f * (3 - 2 * f);
  const knot = (i: number) => {
    const a = hash(i * 131 + seed);
    const w = 0.04 + 0.05 * hash(i * 17 + seed + 3);
    return a * (0.62 + 0.38 * Math.sin(x * w + hash(i + seed * 7) * 6.283));
  };
  return lerp(knot(i0), knot(i0 + 1), u);
}
export const fmt = (v: number, d?: number) =>
  (d ? v.toFixed(d) : String(Math.round(v))).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
const fmtP = (v: number) => {
  const s = v.toFixed(1).split(".");
  return s[0]!.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + "." + s[1]!;
};

/* ---------- text with tabular digits (canvas has no tnum) ---------- */
const digitW: Record<string, number> = {};
function measureNum(ctx: Ctx, s: string) {
  const f = ctx.font;
  let dw = digitW[f];
  if (!dw) dw = digitW[f] = ctx.measureText("0").width;
  let w = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    w += ch >= "0" && ch <= "9" ? dw : ctx.measureText(ch).width;
  }
  return w;
}
function numText(ctx: Ctx, s: string, x: number, y: number, align: Align) {
  const f = ctx.font;
  const dw = digitW[f] || (digitW[f] = ctx.measureText("0").width);
  const w = measureNum(ctx, s);
  let cx = align === "right" ? x - w : align === "center" ? x - w / 2 : x;
  const prev = ctx.textAlign;
  ctx.textAlign = "left";
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    const isD = ch >= "0" && ch <= "9";
    const cw = isD ? dw : ctx.measureText(ch).width;
    if (isD) {
      const gw = ctx.measureText(ch).width;
      ctx.fillText(ch, cx + (cw - gw) / 2, y);
    } else ctx.fillText(ch, cx, y);
    cx += cw;
  }
  ctx.textAlign = prev;
  return w;
}
/** Chart text uses the page fonts: forget cached digit widths once they have loaded. */
export function resetMeasure() {
  for (const k in digitW) delete digitW[k];
}

function rrect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r);
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h);
  ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

export const DEMO_LABEL = "Demo data";
function demoTag(ctx: Ctx, x: number, y: number, alignRight: boolean) {
  ctx.font = font(500, 11);
  const label = DEMO_LABEL;
  const tw = ctx.measureText(label).width;
  const w = tw + 20;
  const bx = alignRight ? x - w : x;
  rrect(ctx, bx, y, w, 22, 11);
  ctx.fillStyle = "rgba(11,13,17,0.72)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.10)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = COL.muted;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText(label, bx + 10, y + 11.5);
}

/* ---------- heat colour scale: navy -> teal -> yellow -> orange, blended onto the plot colour ---------- */
const STOPS: readonly (readonly [number, RGB])[] = [
  [0.0, [11, 13, 18]],
  [0.1, [14, 30, 50]],
  [0.28, [18, 58, 92]],
  [0.46, [20, 100, 122]],
  [0.63, [44, 146, 134]],
  [0.78, [196, 184, 92]],
  [0.9, [238, 160, 64]],
  [1.0, [244, 118, 64]],
];
export const LUT = (function () {
  const t = new Uint8ClampedArray(256 * 3);
  for (let i = 0; i < 256; i++) {
    const v = i / 255;
    let k = 0;
    while (k < STOPS.length - 2 && v > STOPS[k + 1]![0]) k++;
    const a = STOPS[k]!,
      b = STOPS[k + 1]!;
    const f = sstep(a[0], b[0], v);
    for (let c = 0; c < 3; c++) t[i * 3 + c] = lerp(a[1][c]!, b[1][c]!, f);
  }
  return t;
})();
const lut = (i: number) => LUT[i]!;

/** Render an intensity field (cols x rows, sample(c, r) -> 0..1) into a small canvas; it is drawn scaled up with smoothing. */
function renderField(cols: number, rows: number, sample: (c: number, r: number) => number) {
  const cv = makeCanvas(cols, rows);
  const x = ctx2d(cv);
  const img = x.createImageData(cols, rows);
  const d = img.data;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const v = clamp(sample(c, r), 0, 1);
      const li = ((v * 255) | 0) * 3;
      const o = (r * cols + c) * 4;
      d[o] = lut(li);
      d[o + 1] = lut(li + 1);
      d[o + 2] = lut(li + 2);
      d[o + 3] = 255;
    }
  }
  x.putImageData(img, 0, 0);
  return cv;
}

/* ---------- trade bubble: crisp glossy sphere, buy share on top in green, sells below in red ---------- */
function bubble(ctx: Ctx, x: number, y: number, r: number, buy: number, alpha: number) {
  if (r < 0.5 || alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  // soft contact shadow
  ctx.beginPath();
  ctx.arc(x + r * 0.12, y + r * 0.18, r * 1.02, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.save();
  ctx.clip();
  const split = y - r + 2 * r * clamp(buy, 0, 1);
  ctx.fillStyle = "rgb(214,86,92)";
  ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
  ctx.fillStyle = "rgb(44,170,120)";
  ctx.fillRect(x - r, y - r, 2 * r, split - (y - r));
  // body shading (light from upper left)
  let g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.05, x, y, r * 1.05);
  g.addColorStop(0, "rgba(255,255,255,0.42)");
  g.addColorStop(0.35, "rgba(255,255,255,0.06)");
  g.addColorStop(0.75, "rgba(0,0,0,0.10)");
  g.addColorStop(1, "rgba(0,0,0,0.45)");
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
  // small specular highlight
  g = ctx.createRadialGradient(x - r * 0.38, y - r * 0.45, 0, x - r * 0.38, y - r * 0.45, r * 0.42);
  g.addColorStop(0, "rgba(255,255,255,0.55)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
  ctx.restore();
  ctx.beginPath();
  ctx.arc(x, y, r - 0.25, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(6,8,11,0.65)";
  ctx.lineWidth = 0.75;
  ctx.stroke();
  ctx.restore();
}

/** current order book as one soft silhouette: asks above price, bids below, the wall in gold */
function bookShape(
  ctx: Ctx,
  x0: number,
  maxW: number,
  yTop: number,
  yBot: number,
  pOfY: (y: number) => number,
  ampAt: (p: number) => number,
  curP: number,
  wallP: number | null,
) {
  const stepY = 2;
  for (let y = yTop; y < yBot; y += stepY) {
    const p = pOfY(y + stepY / 2);
    const a = ampAt(p);
    const len = Math.min(1, a / 1.15) * maxW;
    if (len < 1) continue;
    const wd = wallP == null ? 99 : Math.abs(p - wallP) / 6;
    const wallW = wd < 3 ? Math.exp(-wd * wd) : 0;
    const side = p > curP ? COL.down : COL.up;
    const c: RGB = [
      Math.round(lerp(side[0], COL.gold[0], wallW)),
      Math.round(lerp(side[1], COL.gold[1], wallW)),
      Math.round(lerp(side[2], COL.gold[2], wallW)),
    ];
    ctx.fillStyle = rgba(c, 0.26 + 0.3 * Math.min(1, a) + 0.35 * wallW);
    ctx.fillRect(x0, y, len, stepY);
  }
}

/* =====================================================================================
   HERO — price climbs into a sell wall, buyers hit it, it holds, price turns.
   ===================================================================================== */
export const WALL = 64500;
/** what the hero story says: the wall's size before and what buyers took from it (BTC) */
export const HERO_WALL_BTC = 412;
export const HERO_TAKEN_BTC = 96;
// o, h, l, c for the 15 bars of the story
const STORY: readonly OHLC[] = [
  [64262, 64284, 64252, 64279],
  [64279, 64301, 64270, 64296],
  [64296, 64318, 64288, 64312],
  [64312, 64320, 64291, 64301],
  [64301, 64342, 64297, 64338],
  [64338, 64372, 64331, 64366],
  [64366, 64398, 64352, 64391],
  [64391, 64412, 64380, 64404],
  [64404, 64446, 64399, 64441],
  [64441, 64478, 64434, 64470],
  [64470, 64499, 64462, 64488],
  [64488, 64500, 64471, 64476],
  [64476, 64483, 64441, 64447],
  [64447, 64456, 64418, 64425],
  [64425, 64438, 64402, 64431],
];
const story = (s: number) => STORY[s]!;
// story timing (seconds): start of each bar
const BAR_T = (function () {
  const t = [0.35];
  for (let i = 0; i < 15; i++) {
    const d = i < 10 ? 0.44 : i < 12 ? 0.75 : 0.56;
    t.push(t[i]! + d);
  }
  return t; // t[15] = end
})();
const barT = (i: number) => BAR_T[i]!;
export const HERO_END = barT(15); // ~7.9 s
export const HERO_REST = HERO_END + 0.6;
// notable trades per story bar: [u (0..1 in bar), size BTC, buy share, desktop only]
// hits at the wall are spread over three bars and over price, each at a wick tip, so the turning candles stay readable
type StoryTrade = readonly [u: number, size: number, buy: number, deskOnly?: number];
const STORY_TRADES: readonly (readonly StoryTrade[])[] = [
  [],
  [[0.66, 6, 0.8]],
  [],
  [],
  [[0.62, 11, 0.8]],
  [],
  [],
  [[0.6, 8, 0.75]],
  [],
  [[0.6, 10, 0.82]],
  [[0.56, 14, 0.86, 1]], // [.., 1] = desktop only: on a phone it would crowd the touch ring
  [[0.3, 30, 0.88]],
  [[0.7, 16, 0.22]],
  [[0.8, 8, 0.25]],
  [],
];
const TOUCH = { s: 11, j: 0 }; // the hit the story card points at

function barPath(o: number, h: number, l: number, c: number, u: number, seed: number) {
  // intrabar path: green bars dip first then rally, red bars poke up first then fall
  const up = c >= o;
  const a = up ? l : h,
    b = up ? h : l;
  const ua = 0.22 + hash(seed) * 0.12,
    ub = 0.62 + hash(seed + 1) * 0.14;
  let p;
  if (u <= ua) p = lerp(o, a, easeInOut(u / ua));
  else if (u <= ub) p = lerp(a, b, easeInOut((u - ua) / (ub - ua)));
  else p = lerp(b, c, easeInOut((u - ub) / (1 - ub)));
  const wig = Math.sin(u * 19 + seed) * 1.6 * Math.sin(Math.PI * u);
  return p + wig;
}

function preBar(i: number): OHLC {
  // i < 0: history before the story, deterministic by index so it never depends on width
  const target = (k: number) => {
    const x = -k;
    const drift = 64262 + 78 * sstep(4, 26, x) - 30 * sstep(30, 60, x);
    return (
      drift + 16 * Math.sin(x * 0.55 + 1.3) + 9 * Math.sin(x * 1.7) + (hash(k * 31 + 5) - 0.5) * 16
    );
  };
  let c = target(i);
  let o = i === -1 ? target(-2) : target(i - 1);
  if (i === -1) c = story(0)[0];
  if (i === -2) c = target(-2);
  // bounce off the 64,240 bid band
  if (i >= -6 && i <= -2) {
    c = Math.max(c, 64244 + hash(i * 5) * 10);
    o = Math.max(o, 64246 + hash(i * 9) * 12);
  }
  const hi = Math.max(o, c) + 3 + hash(i * 13 + 1) * 11;
  let lo = Math.min(o, c) - 3 - hash(i * 17 + 2) * 11;
  if (i >= -6 && i <= -2) lo = Math.max(lo, 64236 + hash(i) * 4);
  return [o, hi, lo, c];
}

type HeroLayout = {
  phone: boolean;
  axisW: number;
  plotR: number;
  step: number;
  bookW: number;
  nowX: number;
  k: number;
  y: (p: number) => number;
  w: number;
  h: number;
};
function heroLayout(w: number, h: number): HeroLayout {
  const phone = w < 640;
  const axisW = phone ? 58 : 88;
  const plotR = w - axisW;
  const step = phone ? 15 : 24;
  const bookW = phone ? 26 : 78;
  const nowX = plotR - bookW - (phone ? 6 : 14);
  let yWall, k;
  if (phone) {
    yWall = h * 0.22;
    k = (h * 0.29) / 270;
  } else {
    yWall = h * 0.25;
    k = (h * 0.29) / 270;
  }
  const y = (p: number) => yWall + (WALL - p) * k;
  return { phone, axisW, plotR, step, bookW, nowX, k, y, w, h };
}

// heat features for the hero: amplitude of the named levels at (fractional) bar index (story bar 0 = 0)
function heroAmp(bi: number) {
  const wallOn = sstep(-34, -30, bi);
  const eaten = sstep(10, 11.8, bi);
  return {
    wall: wallOn,
    wallBook: wallOn * (1 - 0.16 * eaten),
    bid: (0.5 - 0.16 * sstep(2, 8, bi)) * sstep(-40, -34, bi),
    ask2: 0.5 * sstep(-12, -8, bi),
    bid2: 0.42,
  };
}

function heroBackgroundLevel(p: number, bi: number) {
  // faint resting liquidity as soft, broad bands (no per-tick stripes); slowly breathing in time
  const a = priceNoise(p, bi, 22, 5);
  const b = priceNoise(p, bi * 1.3, 9, 41);
  return 0.05 + 0.2 * Math.pow(a, 1.6) + 0.07 * b;
}

type Feat = readonly [price: number, sigma: number, amp: number];
type PreTrade = { i: number; u: number; p: number; size: number; buy: number };
export type HeroModel = {
  L: HeroLayout;
  bars: { i: number; ohlc: OHLC }[];
  first: number;
  preTrades: PreTrade[];
  field: HTMLCanvasElement;
  spb: number;
  cols: number;
  rows: number;
  rowPx: number;
  sample: (bi: number, r: number) => number;
  live: HTMLCanvasElement | null;
};

export function buildHero(w: number, h: number): HeroModel {
  const L = heroLayout(w, h);
  const preCount = Math.ceil(L.nowX / L.step) + 3;
  const first = -preCount;
  const bars: { i: number; ohlc: OHLC }[] = [];
  for (let i = first; i < 0; i++) bars.push({ i, ohlc: preBar(i) });
  for (let s = 0; s < 15; s++) bars.push({ i: s, ohlc: story(s) });
  // history bubbles (sparse, spaced out)
  const preTrades: PreTrade[] = [];
  for (let i = first; i < 0; i++) {
    if (hash(i * 41 + 3) < 0.2) {
      const b = preBar(i);
      const u = 0.25 + hash(i * 43) * 0.5;
      const size = 3 + Math.pow(hash(i * 47), 2.2) * 12;
      const buy = b[3] >= b[0] ? 0.62 + hash(i * 53) * 0.3 : 0.12 + hash(i * 53) * 0.3;
      preTrades.push({ i, u, p: barPath(b[0], b[1], b[2], b[3], u, i * 3), size, buy });
    }
  }
  // heat field: spb samples per bar, 1 row per 2.5 px
  const spb = 6;
  const cols = (preCount + 16) * spb;
  const rowPx = 2.5;
  const rows = Math.ceil(h / rowPx);
  const pAt = (r: number) => WALL - ((r + 0.5) * rowPx - L.y(WALL)) / L.k;
  const feats = (bi: number): Feat[] => {
    const a = heroAmp(bi);
    return [
      [WALL, 5.2, 1.2 * a.wall],
      [WALL, 15, 0.34 * a.wall],
      [64240, 4.6, a.bid],
      [64240, 13, 0.2 * a.bid],
      [64620, 5, a.ask2],
      [64150, 5.5, a.bid2],
      [64705, 6, 0.3],
      [64060, 7, 0.34],
      [64370, 4.5, 0.22],
    ];
  };
  // price the market was at per sample (to thin the book where price traded)
  const priceAt = (bi: number) => {
    // where the bar traded (its body midpoint), smoothed between neighbours
    const mid = (ii: number) => {
      const b = ii < 0 ? preBar(ii) : story(clamp(ii, 0, 14));
      return [(b[1] + b[2]) / 2, (b[1] - b[2]) / 2] as const;
    };
    const ii = Math.floor(bi - 0.5);
    const f = sstep(0, 1, bi - 0.5 - ii);
    const a = mid(ii),
      b = mid(ii + 1);
    return [lerp(a[0], b[0], f), lerp(a[1], b[1], f)] as const;
  };
  // one heat value at (bar index, row). The book thins where price traded, except the wall: it held, so it stays solid.
  const sample = (bi: number, r: number) => {
    const p = pAt(r);
    let s = 0,
      sw = 0;
    const fs = feats(bi);
    for (let j = 0; j < fs.length; j++) {
      const ft = fs[j]!;
      const d = (p - ft[0]) / ft[1];
      if (d > -4 && d < 4) {
        const v = ft[2] * Math.exp(-d * d);
        if (j < 2) sw += v;
        else s += v;
      }
    }
    s += heroBackgroundLevel(p, bi);
    const pr = priceAt(bi);
    const away = Math.max(0, Math.abs(p - pr[0]) - pr[1]);
    s *= 0.5 + 0.5 * sstep(0, 18, away);
    s += sw;
    return Math.pow(1 - Math.exp(-s * 1.25), 0.95);
  };
  const field = renderField(cols, rows, (c, r) => sample(first + (c + 0.5) / spb, r));
  return { L, bars, first, preTrades, field, spb, cols, rows, rowPx, sample, live: null };
}

/** which story bar is forming at time t and its progress */
export function heroState(t: number) {
  if (t <= barT(0)) return { s: 0, p: 0 };
  if (t >= barT(15)) return { s: 14, p: 1 };
  let s = 0;
  while (s < 14 && t >= barT(s + 1)) s++;
  return { s, p: clamp((t - barT(s)) / (barT(s + 1) - barT(s)), 0, 1) };
}

function candle(
  ctx: Ctx,
  x: number,
  bw: number,
  ohlc: readonly number[],
  y: (p: number) => number,
  alpha: number,
) {
  const o = ohlc[0]!,
    hi = ohlc[1]!,
    lo = ohlc[2]!,
    c = ohlc[3]!;
  const up = c >= o;
  const col = up ? COL.up : COL.down;
  ctx.fillStyle = rgba(col, alpha);
  const yh = y(hi),
    yl = y(lo);
  ctx.fillRect(Math.round(x) - 0.5, yh, 1, yl - yh);
  const yo = y(o),
    yc = y(c);
  const top = Math.min(yo, yc),
    hh = Math.max(1.2, Math.abs(yc - yo));
  ctx.fillRect(Math.round(x - bw / 2), top, Math.round(bw), hh);
}

/* after the story the hero stays quietly alive: last price ticks, the book breathes, the live edge of the heat drifts */
const IDLE_TICK = 0.85;
const IDLE_OFF = [
  0, 0.5, 1, 0.5, 1.5, 1, 2, 1.5, 1, 0.5, 0, -0.5, 0, 0.5, -0.5, -1, -0.5, 0, 1, 0.5,
];
const heroIdle = (t: number) => Math.max(0, t - HERO_REST);
function idlePrice(t: number) {
  const it = heroIdle(t);
  if (it <= 0) return story(14)[3];
  const k = Math.floor(it / IDLE_TICK);
  return story(14)[3] + IDLE_OFF[k % IDLE_OFF.length]!;
}
const heroR = (L: HeroLayout, size: number) =>
  L.phone
    ? clamp(1.4 + Math.sqrt(size) * 0.95, 2.2, 7)
    : clamp(1.8 + Math.sqrt(size) * 1.2, 2.6, 9); // max 14 / 18 css px across

/** The wall's size the hero readout shows at time t (BTC). */
export function heroWallLeft(t: number) {
  const eatenF = sstep(barT(9), barT(12) - 0.15, t);
  return Math.round(HERO_WALL_BTC - HERO_TAKEN_BTC * eatenF);
}

/** Draw the hero at time t (seconds). model = buildHero(w, h). */
export function drawHero(ctx: Ctx, w: number, h: number, t: number, model: HeroModel) {
  const M = model;
  const L = M.L;
  const st = heroState(t);
  const step = L.step;
  const idle = heroIdle(t);
  const barLeft = (i: number) => L.nowX - st.p * step + (i - st.s) * step;

  ctx.fillStyle = COL.bg;
  ctx.fillRect(0, 0, w, h);

  // heat history up to now
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, L.nowX, h);
  ctx.clip();
  ctx.imageSmoothingEnabled = true;
  if ("imageSmoothingQuality" in ctx) ctx.imageSmoothingQuality = "high";
  const fx = barLeft(M.first);
  ctx.drawImage(M.field, 0, 0, M.cols, M.rows, fx, 0, (M.cols / M.spb) * step, M.rows * M.rowPx);
  ctx.restore();

  const bi = idle > 0 ? 15 + idle * 0.35 : st.s + st.p;
  if (idle > 0) {
    // live edge: the newest heat column keeps changing, blended into the history over a few px
    if (!M.live) M.live = makeCanvas(1, M.rows);
    const lx = ctx2d(M.live);
    const img = lx.createImageData(1, M.rows);
    for (let r = 0; r < M.rows; r++) {
      const v = clamp(M.sample(bi, r), 0, 1);
      const li = ((v * 255) | 0) * 3;
      img.data[r * 4] = lut(li);
      img.data[r * 4 + 1] = lut(li + 1);
      img.data[r * 4 + 2] = lut(li + 2);
      img.data[r * 4 + 3] = 255;
    }
    lx.putImageData(img, 0, 0);
    const sw = Math.round(step * 0.9);
    const n = 6;
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    for (let i = 0; i < n; i++) {
      const x0 = L.nowX - sw + (sw * i) / n;
      ctx.globalAlpha = ((i + 1) / n) * Math.min(1, idle / 1.5);
      ctx.drawImage(M.live, 0, 0, 1, M.rows, x0, 0, sw / n + 0.5, M.rows * M.rowPx);
    }
    ctx.restore();
  }

  // current book column right of now
  const amp = heroAmp(bi);
  const curP = idle > 0 ? idlePrice(t) : barPath(...story(st.s), st.p, st.s * 3);
  const bx0 = L.nowX + (L.phone ? 5 : 10);
  const bmax = L.plotR - bx0 - (L.phone ? 4 : 10);
  const feats: Feat[] = [
    [WALL, 5.2, 1.2 * amp.wallBook],
    [64240, 4.6, amp.bid],
    [64620, 5, amp.ask2],
    [64150, 5.5, amp.bid2],
    [64705, 6, 0.3],
    [64060, 7, 0.34],
    [64370, 4.5, 0.22],
  ];
  bookShape(
    ctx,
    bx0,
    bmax,
    64,
    h - 10,
    (y) => WALL - (y - L.y(WALL)) / L.k,
    (p) => {
      let a = heroBackgroundLevel(p, bi) * 1.3;
      for (const f of feats) {
        const d = (p - f[0]) / f[1];
        if (d > -4 && d < 4) a += f[2] * Math.exp(-d * d);
      }
      return a * (0.35 + 0.65 * sstep(3, 22, Math.abs(p - curP)));
    },
    curP,
    WALL,
  );

  // grid + axis
  const axR = w - (L.phone ? 15 : 22); // right edge of axis text, shared with the price tag
  ctx.font = font(400, L.phone ? 10.5 : 11.5);
  ctx.textBaseline = "middle";
  const tagY = L.y(curP);
  for (let p = 64100; p <= 64700; p += 100) {
    const yy = Math.round(L.y(p)) + 0.5;
    if (yy < 70 || yy > (L.phone ? h * 0.6 : h - 24)) continue;
    if (Math.abs(yy - tagY) < (L.phone ? 15 : 18)) continue;
    ctx.fillStyle = "rgba(255,255,255,0.035)";
    ctx.fillRect(0, yy, L.plotR, 1);
    ctx.fillStyle = p === WALL ? rgba(COL.gold, 0.9) : COL.faint;
    numText(ctx, fmt(p), axR, yy, "right");
  }
  // now line
  ctx.fillStyle = "rgba(255,255,255,0.07)";
  ctx.fillRect(Math.round(L.nowX) + 0.5, 0, 1, h);

  // candles
  const bw = Math.max(3, step * 0.56);
  for (let k = 0; k < M.bars.length; k++) {
    const b = M.bars[k]!;
    if (b.i > st.s) break;
    const x0 = barLeft(b.i);
    if (x0 + step < 0) continue;
    let ohlc: OHLC = b.ohlc;
    if (b.i === st.s && st.p < 1) {
      // forming bar: high/low so far
      const o = ohlc[0];
      let hi = o,
        lo = o,
        c = o;
      const n = 24;
      for (let j = 1; j <= n; j++) {
        const u = (st.p * j) / n;
        c = barPath(ohlc[0], ohlc[1], ohlc[2], ohlc[3], u, b.i * 3);
        if (c > hi) hi = c;
        if (c < lo) lo = c;
      }
      ohlc = [o, hi, lo, c];
    } else if (b.i === 14 && idle > 0) {
      ohlc = [ohlc[0], Math.max(ohlc[1], curP), Math.min(ohlc[2], curP), curP];
    }
    const cx = x0 + step / 2;
    // older history fades to the left, under the headline
    const fade =
      b.i < 0 ? 0.28 + 0.72 * sstep(w * (L.phone ? 0.0 : 0.18), w * (L.phone ? 0.5 : 0.62), cx) : 1;
    candle(ctx, cx, bw, ohlc, L.y, 0.92 * fade);
  }

  // bubbles
  for (let q = 0; q < M.preTrades.length; q++) {
    const tr = M.preTrades[q]!;
    const x = barLeft(tr.i) + tr.u * step;
    if (x < -20) continue;
    const fade = 0.3 + 0.7 * sstep(w * (L.phone ? 0.0 : 0.18), w * (L.phone ? 0.5 : 0.62), x);
    bubble(ctx, x, L.y(tr.p), heroR(L, tr.size), tr.buy, 0.95 * fade);
  }
  let lastHit = -1;
  let touch: { x: number; y: number; r: number } | null = null;
  for (let s = 0; s <= st.s; s++) {
    const list = STORY_TRADES[s]!;
    for (let j = 0; j < list.length; j++) {
      const [u, size, buy, deskOnly] = list[j]!;
      const tt = barT(s) + u * (barT(s + 1) - barT(s));
      if (t < tt || (deskOnly && L.phone)) continue;
      const age = t - tt;
      const x = barLeft(s) + u * step;
      const p = barPath(...story(s), u, s * 3);
      const r = heroR(L, size);
      const sc = 0.6 + 0.4 * easeOut(age / 0.3);
      bubble(ctx, x, L.y(p), r * sc, buy, easeOut(age / 0.22));
      if (s >= 9 && s <= 11 && buy > 0.6) lastHit = Math.max(lastHit, tt);
      if (s === TOUCH.s && j === TOUCH.j) touch = { x, y: L.y(p), r };
    }
  }

  // soft glow where buyers hit the wall (brief, fades out completely)
  if (lastHit > 0) {
    const age = t - lastHit;
    const gA = 0.35 * Math.exp(-age / 0.5);
    if (gA > 0.01) {
      const gx = touch ? touch.x : L.nowX - 8,
        gy = L.y(WALL);
      const g = ctx.createRadialGradient(gx, gy, 0, gx, gy, 60);
      g.addColorStop(0, rgba(COL.gold, gA));
      g.addColorStop(1, rgba(COL.gold, 0));
      ctx.fillStyle = g;
      ctx.fillRect(gx - 60, gy - 60, 120, 120);
    }
  }

  // live price line + tag
  const lastBar = story(st.s);
  const cp = curP;
  const upTick = cp >= lastBar[0];
  const pc = upTick ? COL.up : COL.down;
  const yy = Math.round(L.y(cp)) + 0.5;
  ctx.fillStyle = rgba(pc, 0.55);
  for (let x = L.nowX; x < L.plotR; x += 6) ctx.fillRect(x, yy, 3, 1);
  const tagH = L.phone ? 18 : 22;
  const tagR = w - (L.phone ? 10 : 14);
  ctx.font = font(600, L.phone ? 10.5 : 11.5);
  const label = L.phone ? fmt(cp) : fmtP(cp);
  const tw = measureNum(ctx, label);
  const tagL = Math.min(L.plotR + 4, axR - tw - (L.phone ? 5 : 8));
  rrect(ctx, tagL, yy - tagH / 2, tagR - tagL, tagH, 4);
  ctx.fillStyle = rgba(pc, 1);
  ctx.fill();
  ctx.fillStyle = "#0b0d11";
  ctx.textBaseline = "middle";
  numText(ctx, label, axR, yy + 0.5, "right");

  // scrims: keep the headline (bottom-left) and nav (top) calm
  if (!L.phone) {
    let g = ctx.createLinearGradient(0, 0, w * 0.6, 0);
    g.addColorStop(0, "rgba(11,13,17,0.86)");
    g.addColorStop(0.55, "rgba(11,13,17,0.5)");
    g.addColorStop(1, "rgba(11,13,17,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w * 0.6, h);
    g = ctx.createLinearGradient(0, h * 0.5, 0, h);
    g.addColorStop(0, "rgba(11,13,17,0)");
    g.addColorStop(1, "rgba(11,13,17,0.8)");
    ctx.fillStyle = g;
    ctx.fillRect(0, h * 0.5, w, h * 0.5);
  } else {
    const g = ctx.createLinearGradient(0, h * 0.5, 0, h * 0.66);
    g.addColorStop(0, "rgba(11,13,17,0)");
    g.addColorStop(1, "rgba(11,13,17,0.94)");
    ctx.fillStyle = g;
    ctx.fillRect(0, h * 0.5, w, h * 0.16);
    ctx.fillStyle = "rgba(11,13,17,0.94)";
    ctx.fillRect(0, h * 0.66, w, h * 0.34);
  }
  // nav band: near-solid behind the nav so its text never sits on the heat edge
  const navH = L.phone ? 64 : 72;
  const g2 = ctx.createLinearGradient(0, 0, 0, navH + 56);
  g2.addColorStop(0, "rgba(11,13,17,0.96)");
  g2.addColorStop(navH / (navH + 56), "rgba(11,13,17,0.88)");
  g2.addColorStop(1, "rgba(11,13,17,0)");
  ctx.fillStyle = g2;
  ctx.fillRect(0, 0, w, navH + 56);

  // wall size readout above the wall's book bar, on its own dark backing
  if (!L.phone) {
    const left = heroWallLeft(t);
    ctx.font = font(600, 11);
    const s = left + " BTC";
    const lw = measureNum(ctx, s) + 12;
    const ly = L.y(WALL) - 9 - 18;
    rrect(ctx, bx0 - 2, ly, lw, 18, 5);
    ctx.fillStyle = "rgba(11,13,17,0.9)";
    ctx.fill();
    ctx.strokeStyle = rgba(COL.gold, 0.35);
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = rgba(COL.gold, 1);
    ctx.textBaseline = "middle";
    numText(ctx, s, bx0 + 4, ly + 9.5, "left");
  }

  // the story, told where it happens
  const la = sstep(6.6, 7.3, t);
  if (la > 0 && touch) heroLabel(ctx, L, touch, la);

  demoTag(ctx, L.phone ? 16 : L.plotR - 6, L.phone ? h * 0.545 : h - 40, !L.phone);
}

/** The card the hero points at the touch: [text, weight, px] per line, phone and desktop. */
export const HERO_LABEL = {
  phone: [
    ["Sell wall at 64,500 held", 600, 12.5],
    ["96 of 412 BTC bought, then price turned", 400, 11],
  ],
  desktop: [
    ["Sell wall at 64,500 held", 600, 14],
    ["Buyers took 96 of its 412 BTC.", 400, 12.5],
    ["Then price turned down.", 400, 12.5],
  ],
} as const;

function heroLabel(ctx: Ctx, L: HeroLayout, touch: { x: number; y: number; r: number }, a: number) {
  const ax = touch.x;
  const ay = touch.y;
  const ringR = touch.r + (L.phone ? 2.5 : 3);
  ctx.save();
  ctx.globalAlpha = a;
  // ring on the touch point
  ctx.beginPath();
  ctx.arc(ax, ay, ringR, 0, Math.PI * 2);
  ctx.strokeStyle = rgba(COL.gold, 0.95);
  ctx.lineWidth = 1.25;
  ctx.stroke();
  const lines: (readonly [string, number, number, string])[] = L.phone
    ? HERO_LABEL.phone.map(([s, wt, px], i) => [s, wt, px, i ? COL.muted : COL.text] as const)
    : HERO_LABEL.desktop.map(([s, wt, px], i) => [s, wt, px, i ? COL.soft : COL.text] as const);
  let bw = 0;
  for (const [s, wt, px] of lines) {
    ctx.font = font(wt, px);
    bw = Math.max(bw, ctx.measureText(s).width);
  }
  const pad = L.phone ? 10 : 14;
  bw += pad * 2;
  const lh = L.phone ? 16 : 19;
  const bh = pad * 2 + lines.length * lh - 4;
  const lift = L.phone ? 30 : 44;
  let bx = Math.min(ax - bw + (L.phone ? 70 : 44), L.nowX - bw + (L.phone ? 20 : 30));
  bx = Math.max(bx, 12);
  const by = ay - lift - bh;
  // leader
  ctx.strokeStyle = rgba(COL.gold, 0.7);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(ax, ay - ringR);
  ctx.lineTo(ax, by + bh);
  ctx.stroke();
  rrect(ctx, bx, by + (1 - a) * 6, bw, bh, 10);
  ctx.fillStyle = "rgba(14,17,22,0.94)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.09)";
  ctx.stroke();
  ctx.textBaseline = "top";
  let yy = by + pad + (1 - a) * 6;
  for (const [s, wt, px, c] of lines) {
    ctx.font = font(wt, px);
    ctx.fillStyle = c;
    if (s.endsWith(" held")) {
      const head = s.slice(0, -5);
      ctx.fillText(head, bx + pad, yy);
      ctx.fillStyle = rgba(COL.gold, 1);
      ctx.fillText(" held", bx + pad + ctx.measureText(head).width, yy);
    } else ctx.fillText(s, bx + pad, yy + 1);
    yy += lh;
  }
  ctx.restore();
}

/* =====================================================================================
   HEATMAP — where orders sit. Slow scroll, periodic so it can loop forever.
   ===================================================================================== */
const HM = { loop: 420, colPx: 4, colsPerSec: 3.2, rest: 21 };
const HM_PATH = (function () {
  // periodic random walk (Brownian bridge) with a slow swing, so the loop has no seam
  const L = HM.loop;
  const inc: number[] = [];
  let sum = 0;
  for (let i = 0; i < L; i++) {
    const r = hash(i * 977 + 11) - 0.5;
    const burst = hash(Math.floor(i / 23) * 31) > 0.7 ? 2.2 : 1;
    const v = r * 5.2 * burst;
    inc.push(v);
    sum += v;
  }
  const out = new Float64Array(L);
  let p = 0;
  for (let i = 0; i < L; i++) {
    out[i] = p;
    p += inc[i]! - sum / L;
  }
  let mn = Infinity,
    mx = -Infinity;
  for (let i = 0; i < L; i++) {
    out[i] =
      out[i]! +
      38 * Math.sin((2 * Math.PI * i) / L + 0.6) +
      16 * Math.sin((2 * Math.PI * 3 * i) / L + 2.1);
    mn = Math.min(mn, out[i]!);
    mx = Math.max(mx, out[i]!);
  }
  // fit between the walls with room to spare
  for (let i = 0; i < L; i++) out[i] = 64132 + ((out[i]! - mn) / (mx - mn)) * 140;
  return out;
})();
/** heatmap demo price at (fractional, wrapping) column c */
export function hmPrice(c: number) {
  const L = HM.loop;
  const x = ((c % L) + L) % L;
  const i = Math.floor(x),
    f = x - i;
  return lerp(HM_PATH[i]!, HM_PATH[(i + 1) % L]!, f);
}
type Level = readonly [price: number, sigma: number, amp: number, start: number, len: number];
/** persistent / temporary resting orders: [price, sigma, amp, start col, length (cols, 0 = always)] */
function hmLevels(): Level[] {
  return [
    [64300, 4.6, 1.1, 0, 0],
    [64300, 14, 0.42, 0, 0],
    [64105, 4.6, 0.82, 0, 0],
    [64105, 14, 0.32, 0, 0],
    [64250, 4, 0.5, 40, 150], // pulled before price arrives
    [64165, 4, 0.42, 210, 170],
    [64345, 5, 0.42, 0, 0],
    [64060, 6, 0.38, 0, 0],
    [64225, 4, 0.36, 300, 90],
  ];
}
/** the two walls the heatmap names (and its aria label quotes) */
export const HEAT_WALLS = { ask: 64300, bid: 64105 } as const;
const wrapD = (c: number, s: number, L: number) => {
  let d = c - s;
  d = ((d % L) + L) % L;
  return d;
};
function hmAmpAt(lv: Level, c: number) {
  if (!lv[4]) return lv[2] * (0.86 + 0.14 * Math.sin((2 * Math.PI * 2 * c) / HM.loop + lv[0]));
  const d = wrapD(c, lv[3], HM.loop);
  if (d > lv[4]) return 0;
  return lv[2] * sstep(0, 10, d) * (1 - sstep(lv[4] - 6, lv[4], d));
}
function hmBg(p: number, c: number) {
  const x = (2 * Math.PI * c) / HM.loop; // periodic time
  const a = priceNoise(p, x * 9, 20, 77);
  const b = priceNoise(p, x * 14, 8, 123);
  return 0.05 + 0.2 * Math.pow(a, 1.6) + 0.07 * b;
}

type HmLayout = {
  phone: boolean;
  axisW: number;
  bookW: number;
  plotW: number;
  top: number;
  bot: number;
  pHi: number;
  pLo: number;
  k: number;
  y: (p: number) => number;
  colPx: number;
  vis: number;
};
function hmLayout(w: number, h: number): HmLayout {
  const phone = w < 640;
  const axisW = phone ? 50 : 70;
  const bookW = phone ? 44 : 92;
  const plotW = w - axisW - bookW;
  const top = phone ? 40 : 48,
    bot = phone ? 26 : 34;
  const pHi = 64372,
    pLo = 64030;
  const k = (h - top - bot) / (pHi - pLo);
  const y = (p: number) => top + (pHi - p) * k;
  const colPx = phone ? 3 : HM.colPx;
  return {
    phone,
    axisW,
    bookW,
    plotW,
    top,
    bot,
    pHi,
    pLo,
    k,
    y,
    colPx,
    vis: Math.ceil(plotW / colPx) + 2,
  };
}

export type HeatModel = {
  L: HmLayout;
  levels: Level[];
  field: HTMLCanvasElement;
  cols: number;
  rows: number;
  rowPx: number;
  trades: { c: number; size: number; buy: number }[];
};

export function buildHeat(w: number, h: number): HeatModel {
  const L = hmLayout(w, h);
  const levels = hmLevels();
  const cols = HM.loop + L.vis + 2;
  const rowPx = 2;
  const rows = Math.ceil(h / rowPx);
  const prices = new Float64Array(cols);
  for (let c = 0; c < cols; c++) prices[c] = hmPrice(c);
  const field = renderField(cols, rows, (c, r) => {
    const p = L.pHi - ((r + 0.5) * rowPx - L.top) / L.k;
    const pc = prices[c]!;
    let s = 0;
    for (let j = 0; j < levels.length; j++) {
      const lv = levels[j]!;
      const d = (p - lv[0]) / lv[1];
      if (d > -4 && d < 4) s += hmAmpAt(lv, c) * Math.exp(-d * d);
    }
    s += hmBg(p, c) + 0.1 * sstep(15, 140, Math.abs(p - pc));
    s *= 0.5 + 0.5 * sstep(2, 16, Math.abs(p - pc));
    return Math.pow(1 - Math.exp(-s * 1.3), 0.95);
  });
  // trades: sparse, spaced along the loop
  const trades: HeatModel["trades"] = [];
  let c = 3;
  while (c < HM.loop) {
    const dp = hmPrice(c + 1) - hmPrice(c - 3);
    const move = Math.abs(dp);
    if (hash(c * 5 + 2) < 0.25 + move * 0.05) {
      const size = 2 + Math.pow(hash(c * 7 + 1), 3) * 30 + move * 0.6;
      trades.push({ c, size, buy: dp > 0 ? 0.62 + 0.33 * hash(c) : 0.06 + 0.3 * hash(c) });
      c += 6 + Math.floor(hash(c * 3) * 10);
    } else c += 4 + Math.floor(hash(c * 11) * 9);
  }
  return { L, levels, field, cols, rows, rowPx, trades };
}

export function drawHeat(ctx: Ctx, w: number, h: number, t: number, M: HeatModel) {
  const L = M.L;
  ctx.fillStyle = COL.bg;
  ctx.fillRect(0, 0, w, h);
  const pos = t * HM.colsPerSec; // columns scrolled
  const off = ((pos % HM.loop) + HM.loop) % HM.loop;
  const visCols = L.plotW / L.colPx;
  // plot
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, L.plotW, h);
  ctx.clip();
  ctx.imageSmoothingEnabled = true;
  if ("imageSmoothingQuality" in ctx) ctx.imageSmoothingQuality = "high";
  ctx.drawImage(M.field, off, 0, visCols, M.rows, 0, 0, L.plotW, M.rows * M.rowPx);
  // grid
  ctx.fillStyle = "rgba(255,255,255,0.03)";
  for (let p = 64050; p <= 64350; p += 50) ctx.fillRect(0, Math.round(L.y(p)), L.plotW, 1);
  // price line
  const xAt = (c: number) => (c - off) * L.colPx;
  ctx.beginPath();
  const c0 = Math.floor(off),
    c1 = Math.ceil(off + visCols);
  for (let c = c0; c <= c1; c++) {
    const x = xAt(c);
    const y = L.y(hmPrice(c));
    if (c === c0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = "rgba(10,12,16,0.6)";
  ctx.lineWidth = L.phone ? 3.2 : 4;
  ctx.lineJoin = "round";
  ctx.stroke();
  ctx.strokeStyle = "rgba(240,242,246,0.92)";
  ctx.lineWidth = L.phone ? 1.4 : 1.7;
  ctx.stroke();
  // bubbles
  for (let k = 0; k < M.trades.length; k++) {
    const tr = M.trades[k]!;
    for (let rep = -1; rep <= 1; rep++) {
      const c = tr.c + rep * HM.loop;
      if (c < off - 4 || c > off + visCols + 4) continue;
      const r = L.phone
        ? clamp(1.5 + Math.sqrt(tr.size) * 1.05, 2.4, 7)
        : clamp(1.8 + Math.sqrt(tr.size) * 1.3, 2.8, 9); // max 14 / 18 px across
      bubble(ctx, xAt(c), L.y(hmPrice(c)), r, tr.buy, 1);
    }
  }
  ctx.restore();

  // current book (right of plot)
  const cNow = off + visCols;
  const pNow = hmPrice(cNow);
  const bx0 = L.plotW + (L.phone ? 4 : 10);
  const bmax = L.bookW - (L.phone ? 8 : 18);
  ctx.fillStyle = "rgba(255,255,255,0.06)";
  ctx.fillRect(L.plotW, L.top - 10, 1, h - L.top - L.bot + 20);
  bookShape(
    ctx,
    bx0,
    bmax,
    L.top - 8,
    h - L.bot + 8,
    (y) => L.pHi - (y - L.top) / L.k,
    (p) => {
      let a = hmBg(p, cNow) * 1.3;
      for (const lv of M.levels) {
        const d = (p - lv[0]) / lv[1];
        if (d > -4 && d < 4) a += hmAmpAt(lv, cNow) * Math.exp(-d * d);
      }
      return a * (0.5 + 0.5 * sstep(2, 16, Math.abs(p - pNow)));
    },
    pNow,
    null,
  );
  // axis
  const axR = w - (L.phone ? 12 : 17); // axis text and price tag share this right edge, clear of the card border
  ctx.font = font(400, L.phone ? 10.5 : 11.5);
  ctx.textBaseline = "middle";
  const tagY = L.y(pNow);
  for (let p = 64050; p <= 64350; p += 50) {
    const yy = L.y(p);
    if (yy < L.top - 4 || yy > h - L.bot + 4) continue;
    if (Math.abs(yy - tagY) < (L.phone ? 15 : 18)) continue;
    ctx.fillStyle = COL.faint;
    numText(ctx, fmt(p), axR, yy, "right");
  }
  // price tag
  const yy = Math.round(L.y(pNow)) + 0.5;
  const up = hmPrice(cNow) >= hmPrice(cNow - 6);
  const pc = up ? COL.up : COL.down;
  ctx.fillStyle = "rgba(240,242,246,0.95)";
  ctx.beginPath();
  ctx.arc(L.plotW, yy, L.phone ? 2.6 : 3.2, 0, Math.PI * 2);
  ctx.fill();
  const tagH = L.phone ? 18 : 22;
  ctx.font = font(600, L.phone ? 10.5 : 11.5);
  const tlab = L.phone ? fmt(pNow) : fmtP(pNow);
  const tagL = Math.min(w - L.axisW + 3, axR - measureNum(ctx, tlab) - (L.phone ? 5 : 8));
  const tagR = w - (L.phone ? 7 : 10);
  rrect(ctx, tagL, yy - tagH / 2, tagR - tagL, tagH, 4);
  ctx.fillStyle = rgba(pc, 1);
  ctx.fill();
  ctx.fillStyle = "#0b0d11";
  numText(ctx, tlab, axR, yy + 0.5, "right");

  // labels on the two big levels
  const tags: [number, string][] = [
    [HEAT_WALLS.ask, "Ask wall"],
    [HEAT_WALLS.bid, "Bid wall"],
  ];
  ctx.font = font(500, L.phone ? 11 : 12);
  for (const [p, name] of tags) {
    const y0 = L.y(p);
    const s = name + "  " + fmt(p);
    const tw = ctx.measureText(s).width + 18;
    const x0 = L.plotW - tw - (L.phone ? 6 : 14);
    rrect(ctx, x0, y0 - 25, tw, 20, 10);
    ctx.fillStyle = "rgba(11,13,17,0.82)";
    ctx.fill();
    ctx.fillStyle = COL.soft;
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillText(s, x0 + 9, y0 - 14.5);
  }
  demoTag(ctx, L.phone ? 10 : 16, 14, false);
}

/* =====================================================================================
   FOOTPRINT — who bought and sold inside each candle. The last candle fills in.
   ===================================================================================== */
const FP = { tick: 10, live: 7.2, rest: 8.4 };
type FpLevel = { p: number; bid: number; ask: number };
type FpCandle = { time: string; o: number; c: number; lo: number; hi: number; levels: FpLevel[] };
// per candle: time, open, close, [low..high] levels with [bid, ask]
export const FP_CANDLES: readonly FpCandle[] = (function () {
  const mk = (
    time: string,
    o: number,
    c: number,
    lo: number,
    hi: number,
    bias: number,
    seed: number,
    override?: (lv: FpLevel[]) => void,
  ): FpCandle => {
    const levels: FpLevel[] = [];
    const n = (hi - lo) / 10 + 1;
    for (let i = 0; i < n; i++) {
      const p = lo + i * 10;
      const pos = i / (n - 1);
      const bell = Math.exp(-Math.pow((pos - 0.45) / 0.36, 2));
      const tot = Math.round(40 + 300 * bell * (0.7 + 0.6 * hash(seed + i)));
      const share = clamp(bias + (hash(seed * 3 + i) - 0.5) * 0.34, 0.12, 0.88);
      const ask = Math.round(tot * share);
      levels.push({ p, bid: tot - ask, ask });
    }
    if (override) override(levels);
    return { time, o, c, lo, hi, levels };
  };
  return [
    mk("14:05", 64206, 64248, 64200, 64270, 0.58, 11),
    mk("14:10", 64248, 64287, 64220, 64290, 0.6, 37, (lv) => {
      const x = lv.find((q) => q.p === 64290)!;
      x.ask = 412;
      x.bid = 96;
    }),
    mk("14:15", 64287, 64243, 64230, 64300, 0.38, 71),
    mk("14:20", 64243, 64266, 64210, 64280, 0.55, 97),
  ];
})();
export const FP_IMB = { candle: 1, p: 64290 };
const fpCandle = (i: number) => FP_CANDLES[i]!;
// the live candle's path through its levels
const livePath = (u: number) => {
  const c = fpCandle(3);
  const pts: [number, number][] = [
    [0, c.o],
    [0.3, 64212],
    [0.48, 64236],
    [0.58, 64226],
    [0.86, 64279],
    [1, c.c],
  ];
  let k = 0;
  while (k < pts.length - 2 && u > pts[k + 1]![0]) k++;
  const a = pts[k]!,
    b = pts[k + 1]!;
  return lerp(a[1], b[1], easeInOut((u - a[0]) / (b[0] - a[0])));
};

export type FootprintModel = { visit: Record<number, number> };

export function buildFootprint(_w: number, _h: number): FootprintModel {
  // first time price visits each level of the live candle
  const c = fpCandle(3);
  const visit: Record<number, number> = {};
  for (let i = 0; i <= 400; i++) {
    const u = i / 400;
    const p = livePath(u);
    const lv = Math.round(p / 10) * 10;
    if (!(lv in visit)) visit[lv] = u;
  }
  for (const L of c.levels) if (!(L.p in visit)) visit[L.p] = 0.5;
  return { visit };
}

export function drawFootprint(ctx: Ctx, w: number, h: number, t: number, M: FootprintModel) {
  const phone = w < 640;
  const cs = phone ? FP_CANDLES.slice(1) : FP_CANDLES;
  const axisW = phone ? 60 : 82;
  const padL = phone ? 14 : 22; // inner padding: the first candle never touches the card border
  const axR = w - (phone ? 12 : 16); // right edge of axis text
  const gap = phone ? 10 : 26;
  const top = phone ? 36 : 44;
  const bottomRows = phone ? 66 : 78;
  const rowGap = phone ? 12 : 14; // space between the last row and the delta divider
  const lo = Math.min(...cs.map((c) => c.lo));
  const hi = Math.max(...cs.map((c) => c.hi));
  const nRows = (hi - lo) / 10 + 1;
  const rowH = (h - top - bottomRows - rowGap) / nRows;
  const yOf = (p: number) => top + (hi - p) * (rowH / 10); // top of the row for price p (row spans p..p+10 drawn as centred)
  const colW = (w - axisW - padL - gap * (cs.length - 1)) / cs.length;
  const liveU = clamp((t - 0.4) / FP.live, 0, 1);
  const live = cs.length - 1;

  ctx.fillStyle = COL.bg;
  ctx.fillRect(0, 0, w, h);

  let maxV = 0;
  for (const c of cs) for (const L of c.levels) maxV = Math.max(maxV, L.bid, L.ask);
  const numPx = phone ? 12 : 13.5;

  // price axis
  ctx.font = font(400, phone ? 10.5 : 11.5);
  ctx.textBaseline = "middle";
  for (let p = lo; p <= hi; p += 10) {
    const y = yOf(p) + rowH / 2;
    if (p % 20 !== 0 && phone) continue;
    ctx.fillStyle = COL.faint;
    numText(ctx, fmt(p), axR, y, "right");
  }

  const strip = phone ? 6 : 8;
  for (let ci = 0; ci < cs.length; ci++) {
    const c = cs[ci]!;
    const x0 = padL + ci * (colW + gap);
    const isLive = ci === live;
    // header
    ctx.font = font(500, phone ? 11 : 12);
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillStyle = COL.muted;
    ctx.fillText(c.time, x0 + strip + 8, top - 18);
    if (isLive && liveU < 1) {
      const tw = ctx.measureText(c.time).width;
      const pulse = 0.55 + 0.45 * Math.sin(t * 4);
      ctx.fillStyle = rgba(COL.gold, pulse);
      ctx.beginPath();
      ctx.arc(x0 + strip + 8 + tw + 9, top - 18, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    // running state for the live candle
    let curP = c.c,
      runHi = c.hi,
      runLo = c.lo;
    if (isLive) {
      curP = livePath(liveU);
      runHi = c.o;
      runLo = c.o;
      for (let i = 0; i <= 60; i++) {
        const p = livePath((liveU * i) / 60);
        runHi = Math.max(runHi, p);
        runLo = Math.min(runLo, p);
      }
    }
    // cells
    const cellX = x0 + strip + 6;
    const cellW = colW - strip - 6;
    let sumB = 0,
      sumA = 0;
    for (const L of c.levels) {
      let vis = 1,
        grow = 1;
      if (isLive) {
        const u0 = M.visit[L.p]!;
        if (liveU < u0) continue;
        vis = clamp((liveU - u0) / 0.05, 0, 1);
        grow = liveU >= 1 ? 1 : Math.pow(clamp((liveU - u0) / Math.max(0.12, 1 - u0), 0, 1), 0.8);
      }
      const bid = Math.round(L.bid * grow),
        ask = Math.round(L.ask * grow);
      sumB += bid;
      sumA += ask;
      const y = yOf(L.p) + 1.5;
      const ch = rowH - 3;
      ctx.save();
      ctx.globalAlpha = vis;
      const half = cellW / 2;
      rrect(ctx, cellX, y, cellW, ch, 4);
      ctx.fillStyle = "rgba(255,255,255,0.028)";
      ctx.fill();
      rrect(ctx, cellX, y, half - 1, ch, 4);
      ctx.fillStyle = rgba(COL.down, 0.03 + 0.42 * Math.pow(bid / maxV, 1.15));
      ctx.fill();
      rrect(ctx, cellX + half + 1, y, half - 1, ch, 4);
      ctx.fillStyle = rgba(COL.up, 0.03 + 0.42 * Math.pow(ask / maxV, 1.15));
      ctx.fill();
      // numbers: dominant side bright; equal sides: neither
      ctx.font = font(500, numPx);
      ctx.textBaseline = "middle";
      const ym = y + ch / 2 + 0.5;
      ctx.fillStyle = bid > ask ? COL.text : COL.muted;
      numText(ctx, String(bid), cellX + half - (phone ? 8 : 12), ym, "right");
      ctx.fillStyle = ask > bid ? COL.text : COL.muted;
      numText(ctx, String(ask), cellX + half + (phone ? 8 : 12), ym, "left");
      ctx.fillStyle = "rgba(233,235,239,0.22)";
      ctx.font = font(400, numPx - 2);
      ctx.textAlign = "center";
      ctx.fillText("×", cellX + half, ym);
      ctx.textAlign = "left";
      // imbalance
      const imb = !isLive && c === fpCandle(FP_IMB.candle) && L.p === FP_IMB.p;
      if (imb) {
        rrect(ctx, cellX - 0.5, y - 0.5, cellW + 1, ch + 1, 4);
        ctx.strokeStyle = rgba(COL.gold, 0.95);
        ctx.lineWidth = 1.5;
        ctx.stroke();
        const ly = y - rowH + 4;
        ctx.font = font(600, phone ? 10.5 : 12);
        ctx.fillStyle = rgba(COL.gold, 1);
        ctx.textBaseline = "middle";
        const label = phone ? "Imbalance 4.3×" : "Buy imbalance · 412 vs 96";
        ctx.fillText(label, phone ? cellX : cellX + 2, ly + (rowH - 3) / 2);
      }
      ctx.restore();
    }
    // candle strip
    const col = (isLive ? curP >= c.o : c.c >= c.o) ? COL.up : COL.down;
    const yp = (p: number) => top + (hi - p) * (rowH / 10) + rowH / 2;
    ctx.fillStyle = rgba(col, 0.9);
    const sx = x0 + strip / 2;
    ctx.fillRect(Math.round(sx) - 0.5, yp(runHi), 1, yp(runLo) - yp(runHi));
    const yo = yp(c.o),
      yc = yp(isLive ? curP : c.c);
    ctx.fillRect(x0, Math.min(yo, yc), strip, Math.max(1.5, Math.abs(yc - yo)));
    if (isLive && liveU < 1) {
      // current price marker across the live column
      const yy = Math.round(yc) + 0.5;
      ctx.fillStyle = "rgba(240,242,246,0.5)";
      for (let x = cellX; x < cellX + cellW; x += 6) ctx.fillRect(x, yy, 3, 1);
    }
    // delta / volume
    const d = sumA - sumB;
    const yD = h - bottomRows + (phone ? 22 : 26);
    ctx.textBaseline = "middle";
    ctx.font = font(600, phone ? 13 : 15);
    ctx.fillStyle = d >= 0 ? rgba(COL.up, 1) : rgba(COL.down, 1);
    numText(ctx, (d >= 0 ? "+" : "−") + fmt(Math.abs(d)), cellX + 2, yD, "left");
    ctx.font = font(400, phone ? 11 : 12);
    ctx.fillStyle = COL.muted;
    numText(ctx, fmt(sumA + sumB), cellX + 2, yD + (phone ? 20 : 24), "left");
  }
  // row labels in the axis column
  ctx.font = font(500, phone ? 10.5 : 11.5);
  ctx.fillStyle = COL.muted;
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  const yD = h - bottomRows + (phone ? 22 : 26);
  ctx.fillText("Delta", axR, yD);
  ctx.fillText("Volume", axR, yD + (phone ? 20 : 24));
  ctx.textAlign = "left";
  ctx.fillStyle = "rgba(255,255,255,0.06)";
  ctx.fillRect(0, h - bottomRows + 2, w, 1);
  demoTag(ctx, axR + 2, top - 31, true);
}

/* =====================================================================================
   DOM — what's waiting at each price, now. Ladder + last-price trace.
   ===================================================================================== */
const DOM = { rest: 14.7, step: 2.2 };
export const DOM_WALL = 64325;
// last traded price, one value per step ($ above 64,300): walks up under the wall, leans on it, backs off. 18 steps = 39.6 s loop.
const DOM_SEQ = [0, 5, 5, 10, 10, 15, 20, 20, 15, 15, 10, 5, 5, 0, 0, -5, 0, 5];
const domK = (t: number) => Math.floor(t / DOM.step);
const domLastK = (k: number) =>
  64300 + DOM_SEQ[((k % DOM_SEQ.length) + DOM_SEQ.length) % DOM_SEQ.length]!;
/** last traded price shown by the DOM at time t */
export function domLast(t: number) {
  return domLastK(domK(t));
}
function domMid(t: number) {
  // the print sits on the side it traded at: an uptick lifts the best ask, a downtick hits the best bid
  const k = domK(t);
  const last = domLastK(k);
  return last + (last >= domLastK(k - 1) ? -2.5 : 2.5);
}
/** resting size at price p (BTC) and how fresh its last change is */
export function domSize(p: number, t: number, side: "ask" | "bid", mid: number) {
  const li = Math.round(p / 5);
  const per = 1.6 + hash(li) * 1.8;
  const ph = hash(li + 50) * per;
  const k = Math.floor((t + ph) / per);
  const f = easeInOut(clamp(((t + ph) / per - k) / 0.45, 0, 1));
  const dist = Math.abs(p - mid) / 5;
  const base = (8 + 14 * dist) * (side === "ask" ? 1.05 : 1);
  const v = (kk: number) => base * (0.55 + 0.9 * h2(li, kk));
  let s = lerp(v(k - 1), v(k), f);
  if (p === DOM_WALL && side === "ask") {
    // buyers lean on the wall while price is right under it, it shrinks a little and holds
    const press = sstep(64310, 64318, mid);
    s = 318 - 64 * press + 8 * Math.sin(t * 0.6);
  }
  if (p === 64270 && side === "bid") s = Math.max(s, 120 + 10 * Math.sin(t * 0.5 + 1));
  return { s, fresh: 1 - f };
}

export type DomModel = Record<string, never>;
export const buildDom = (_w: number, _h: number): DomModel => ({});

export function drawDom(ctx: Ctx, w: number, h: number, t: number, _M: DomModel) {
  const phone = w < 640;
  ctx.fillStyle = COL.bg;
  ctx.fillRect(0, 0, w, h);
  const nRows = phone ? 12 : 14;
  const ladderW = phone ? w : Math.round(w * 0.64);
  const headH = phone ? 34 : 40;
  const footH = phone ? 12 : 24; // breathing room under the last row (desktop: room for the trace's time labels)
  const rowH = (h - headH - footH) / nRows;
  const topP = phone ? 64340 : 64345;
  const prices: number[] = [];
  for (let i = 0; i < nRows; i++) prices.push(topP - i * 5);
  const mid = domMid(t);
  const last = domLast(t);
  const lastPrev = domLastK(domK(t) - 1);
  const priceW = phone ? 100 : 128;
  const sideW = (ladderW - priceW) / 2;
  const xPrice = sideW;
  const xAsk = sideW + priceW;
  const numPx = phone ? 14 : 16;
  const numIn = 14; // text inset from the price column
  // header
  ctx.font = font(500, phone ? 10.5 : 11);
  ctx.fillStyle = COL.faint;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText("BIDS · BTC", 14, headH / 2);
  ctx.textAlign = "center";
  ctx.fillText("PRICE", xPrice + priceW / 2, headH / 2);
  ctx.textAlign = "right";
  ctx.fillText("ASKS · BTC", ladderW - 14, headH / 2);
  ctx.textAlign = "left";

  const sizes = prices.map((p) =>
    p > mid ? domSize(p, t, "ask", mid) : domSize(p, t, "bid", mid),
  );
  const maxS = 200;
  for (let i = 0; i < nRows; i++) {
    const p = prices[i]!;
    const y = headH + i * rowH;
    const isAsk = p > mid;
    const best = Math.abs(p - mid) < 3;
    const isLast = p === last;
    const isWall = p === DOM_WALL && isAsk;
    // row background
    ctx.fillStyle = best
      ? "rgba(255,255,255,0.035)"
      : i % 2
        ? "rgba(255,255,255,0.012)"
        : "rgba(0,0,0,0)";
    ctx.fillRect(0, y, ladderW, rowH);
    ctx.fillStyle = "rgba(255,255,255,0.045)";
    ctx.fillRect(0, Math.round(y), ladderW, 1);
    const { s, fresh } = sizes[i]!;
    const frac = clamp(s / maxS, 0.02, 1);
    const pad = 5;
    const label = fmt(s);
    ctx.font = font(500, numPx);
    // a bar is never shorter than its number, so the number always sits fully on the bar
    const bw = clamp(frac * (sideW - 10), measureNum(ctx, label) + numIn + 10, sideW - 10);
    if (isAsk) {
      if (isWall) {
        const g = ctx.createLinearGradient(xAsk, 0, xAsk + bw, 0);
        g.addColorStop(0, rgba(COL.gold, 0.4));
        g.addColorStop(1, rgba(COL.gold, 0.1));
        ctx.fillStyle = g;
      } else ctx.fillStyle = rgba(COL.down, 0.2);
      rrect(ctx, xAsk + 2, y + pad, bw, rowH - pad * 2, 3);
      ctx.fill();
    } else {
      ctx.fillStyle = rgba(COL.up, 0.2);
      rrect(ctx, xPrice - 2 - bw, y + pad, bw, rowH - pad * 2, 3);
      ctx.fill();
    }
    // numbers
    const ym = y + rowH / 2 + 0.5;
    ctx.font = font(500, numPx);
    const bright = 0.62 + 0.38 * fresh;
    if (isAsk) {
      ctx.fillStyle = isWall ? rgba(COL.gold, 1) : "rgba(240,160,166," + bright + ")";
      numText(ctx, label, xAsk + numIn, ym, "left");
      if (isWall) {
        ctx.font = font(600, phone ? 10.5 : 11.5);
        ctx.fillStyle = rgba(COL.gold, 0.9);
        ctx.textAlign = "right";
        ctx.fillText("WALL", ladderW - 14, ym);
        ctx.textAlign = "left";
      }
    } else {
      ctx.fillStyle = "rgba(140,220,186," + bright + ")";
      numText(ctx, label, xPrice - numIn, ym, "right");
    }
    // price
    if (isLast) {
      rrect(ctx, xPrice + 6, y + 4, priceW - 12, rowH - 8, 6);
      ctx.fillStyle = "rgba(240,242,246,0.10)";
      ctx.fill();
      ctx.strokeStyle = "rgba(240,242,246,0.35)";
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.font = font(isLast ? 600 : 500, numPx);
    ctx.fillStyle = isLast ? COL.text : best ? COL.soft : COL.muted;
    numText(ctx, fmt(p), xPrice + priceW / 2 + (isLast ? 6 : 0), ym, "center");
    if (isLast) {
      const upT = last >= lastPrev;
      ctx.fillStyle = rgba(upT ? COL.up : COL.down, 1);
      const tx = xPrice + 20,
        ty = ym;
      ctx.beginPath();
      if (upT) {
        ctx.moveTo(tx - 4.5, ty + 3);
        ctx.lineTo(tx + 4.5, ty + 3);
        ctx.lineTo(tx, ty - 4);
      } else {
        ctx.moveTo(tx - 4.5, ty - 3);
        ctx.lineTo(tx + 4.5, ty - 3);
        ctx.lineTo(tx, ty + 4);
      }
      ctx.fill();
    }
  }
  // spread divider
  const midRow = prices.findIndex((p) => p < mid);
  if (midRow > 0) {
    const y = Math.round(headH + midRow * rowH);
    ctx.fillStyle = "rgba(255,255,255,0.16)";
    ctx.fillRect(0, y, ladderW, 1);
  }
  // column dividers
  const yEnd = headH + nRows * rowH;
  ctx.fillStyle = "rgba(255,255,255,0.05)";
  ctx.fillRect(Math.round(xPrice), headH, 1, yEnd - headH);
  ctx.fillRect(Math.round(xAsk), headH, 1, yEnd - headH);
  ctx.fillStyle = "rgba(255,255,255,0.045)";
  ctx.fillRect(0, Math.round(yEnd), ladderW, 1);

  if (!phone) {
    // last traded price over the last 40 s, on the same rows as the ladder (row centres)
    const tx0 = ladderW + 28,
      tx1 = w - 18;
    const span = 40;
    const yP = (p: number) => headH + ((topP - p) / 5) * rowH + rowH / 2;
    const xT = (tt: number) => tx0 + ((tx1 - tx0) * (tt - (t - span))) / span;
    ctx.font = font(500, 11);
    ctx.fillStyle = COL.faint;
    ctx.textBaseline = "middle";
    ctx.fillText("PRICE · LAST 40S", tx0, headH / 2);
    for (let i = 0; i <= nRows; i++) {
      ctx.fillStyle = "rgba(255,255,255,0.03)";
      ctx.fillRect(tx0, Math.round(headH + i * rowH), tx1 - tx0, 1);
    }
    // the wall carried across
    const wy = yP(DOM_WALL);
    ctx.fillStyle = rgba(COL.gold, 0.08);
    ctx.fillRect(tx0, wy - rowH / 2 + 5, tx1 - tx0, rowH - 10);
    ctx.fillStyle = rgba(COL.gold, 0.45);
    ctx.fillRect(tx0, Math.round(wy) + 0.5, tx1 - tx0, 1);
    // trace: holds on each print, short eased move to the next
    const pts: [number, number][] = [];
    const n = 200;
    for (let j = 0; j <= n; j++) {
      const tt = t - span + (span * j) / n;
      const k = domK(tt);
      const f = easeInOut(clamp((tt / DOM.step - k) / 0.16, 0, 1));
      pts.push([xT(tt), yP(lerp(domLastK(k - 1), domLastK(k), f))]);
    }
    const p0 = pts[0]!,
      pn = pts[n]!;
    const yBase = yEnd;
    ctx.beginPath();
    pts.forEach(([x, y], j) => (j ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.lineTo(pn[0], yBase);
    ctx.lineTo(p0[0], yBase);
    ctx.closePath();
    const ga = ctx.createLinearGradient(0, yP(64320), 0, yBase);
    ga.addColorStop(0, "rgba(240,242,246,0.07)");
    ga.addColorStop(1, "rgba(240,242,246,0)");
    ctx.fillStyle = ga;
    ctx.fill();
    ctx.beginPath();
    pts.forEach(([x, y], j) => (j ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.strokeStyle = "rgba(240,242,246,0.72)";
    ctx.lineWidth = 1.5;
    ctx.lineJoin = "round";
    ctx.stroke();
    // prints: one small trade bubble where each step printed (buys green on top, sells red)
    for (let k = domK(t - span) + 1; k <= domK(t); k++) {
      const tt = k * DOM.step;
      const x = xT(tt + 0.35 * DOM.step);
      if (x < tx0 + 6 || x > tx1 - 14) continue;
      const pNow = domLastK(k),
        pPrev = domLastK(k - 1);
      const kk = ((k % DOM_SEQ.length) + DOM_SEQ.length) % DOM_SEQ.length;
      if (pNow === pPrev || hash(kk * 17 + 9) < 0.3) continue; // only some of the prints that moved price
      const buy = pNow > pPrev ? 0.82 : 0.2;
      const size = 2 + 22 * Math.pow(hash(kk * 29 + 3), 2);
      const r = clamp(2.2 + Math.sqrt(size) * 0.7, 2.5, 5.5);
      const fadeIn = clamp((t - tt) / 0.3, 0, 1);
      bubble(ctx, x, yP(pNow), r, buy, 0.9 * fadeIn);
    }
    // end dot sits on the highlighted last-price row
    const ex = pn[0],
      ey = pn[1]; // equals the highlighted row's centre except during the 0.35 s move between rows
    ctx.fillStyle = "rgba(240,242,246,0.18)";
    ctx.beginPath();
    ctx.arc(ex, ey, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#f0f2f6";
    ctx.beginPath();
    ctx.arc(ex, ey, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = font(400, 11);
    ctx.fillStyle = COL.faint;
    ctx.textBaseline = "alphabetic";
    ctx.fillText("−40s", tx0, h - 11);
    ctx.textAlign = "right";
    ctx.fillText("now", tx1 + 4, h - 11);
    ctx.textAlign = "left";
    demoTag(ctx, w - 10, (headH - 22) / 2, true);
  } else {
    demoTag(ctx, w - 10, h - footH - 30, true);
  }
}

/* =====================================================================================
   MINI — one quiet drawing per extra tool. Static, same palette as the big charts.
   ===================================================================================== */
export type MiniKind = "cvd" | "profile" | "whale" | "liq" | "radar";
export const MINI_KINDS: readonly MiniKind[] = ["cvd", "profile", "whale", "liq", "radar"];
type MiniBar = readonly [o: number, h: number, l: number, c: number, vol: number];
function miniBars(n: number, seed: number) {
  const out: MiniBar[] = [];
  let p = 50;
  for (let i = 0; i < n; i++) {
    const drift = Math.sin(i * 0.45 + seed) * 2.2 + (hash(seed * 31 + i) - 0.5) * 5;
    const o = p,
      c = p + drift;
    const hi = Math.max(o, c) + 0.6 + hash(seed * 7 + i) * 2.2;
    const lo = Math.min(o, c) - 0.6 - hash(seed * 11 + i) * 2.2;
    out.push([o, hi, lo, c, (0.4 + hash(seed * 13 + i)) * Math.abs(drift)]);
    p = c;
  }
  return out;
}
function miniScale(bars: readonly MiniBar[], y0: number, y1: number) {
  let lo = Infinity,
    hi = -Infinity;
  for (const b of bars) {
    lo = Math.min(lo, b[2]);
    hi = Math.max(hi, b[1]);
  }
  return (p: number) => y1 - ((p - lo) / (hi - lo)) * (y1 - y0);
}
function miniCandles(
  ctx: Ctx,
  bars: readonly MiniBar[],
  x0: number,
  x1: number,
  y: (p: number) => number,
  alpha: number,
) {
  const step = (x1 - x0) / bars.length;
  const bw = Math.max(2, step * 0.5);
  for (let i = 0; i < bars.length; i++) candle(ctx, x0 + step * (i + 0.5), bw, bars[i]!, y, alpha);
  return step;
}
export type MiniModel = { kind: MiniKind };
export function buildMini(_w: number, _h: number, kind?: string | null): MiniModel {
  return { kind: MINI_KINDS.includes(kind as MiniKind) ? (kind as MiniKind) : "cvd" };
}
export function drawMini(ctx: Ctx, w: number, h: number, _t: number, M: MiniModel) {
  const phone = w < 160;
  const pad = phone ? 9 : 14;
  const x0 = pad,
    x1 = w - pad;
  ctx.fillStyle = COL.bg;
  ctx.fillRect(0, 0, w, h);
  const k = M.kind;
  if (k === "cvd") {
    const bars = miniBars(phone ? 12 : 18, 3);
    const split = Math.round(h * 0.56);
    const y = miniScale(bars, pad, split - 6);
    miniCandles(ctx, bars, x0, x1, y, 0.62);
    ctx.fillStyle = "rgba(255,255,255,0.06)";
    ctx.fillRect(0, split, w, 1);
    // CVD: running sum of each candle's signed volume
    let cum = 0;
    const pts = [0];
    for (const b of bars) pts.push((cum += (b[3] >= b[0] ? 1 : -1) * b[4]));
    const mn = Math.min(...pts),
      mx = Math.max(...pts);
    const yc = (v: number) => h - pad - ((v - mn) / (mx - mn || 1)) * (h - pad - split - 8);
    const step = (x1 - x0) / bars.length;
    const xs = (i: number) => x0 + step * i;
    ctx.beginPath();
    pts.forEach((v, i) => (i ? ctx.lineTo(xs(i), yc(v)) : ctx.moveTo(xs(i), yc(v))));
    ctx.lineTo(xs(pts.length - 1), h - pad);
    ctx.lineTo(xs(0), h - pad);
    ctx.closePath();
    ctx.fillStyle = rgba(COL.up, 0.12);
    ctx.fill();
    ctx.beginPath();
    pts.forEach((v, i) => (i ? ctx.lineTo(xs(i), yc(v)) : ctx.moveTo(xs(i), yc(v))));
    ctx.strokeStyle = rgba(COL.up, 0.85);
    ctx.lineWidth = 1.4;
    ctx.lineJoin = "round";
    ctx.stroke();
  } else if (k === "profile") {
    const bars = miniBars(phone ? 11 : 16, 8);
    const profW = Math.round((x1 - x0) * 0.34);
    const y = miniScale(bars, pad, h - pad);
    miniCandles(ctx, bars, x0, x1 - profW - 6, y, 0.5);
    const rows = phone ? 11 : 14;
    const rh = (h - pad * 2) / rows;
    const vols: number[] = [];
    for (let r = 0; r < rows; r++)
      vols.push(
        Math.exp(-Math.pow((r - rows * 0.42) / (rows * 0.26), 2)) * (0.65 + 0.35 * hash(r * 5 + 2)),
      );
    const vmax = Math.max(...vols);
    const poc = vols.indexOf(vmax);
    for (let r = 0; r < rows; r++) {
      const len = (vols[r]! / vmax) * profW;
      const inVA = Math.abs(r - poc) <= Math.round(rows * 0.22);
      ctx.fillStyle =
        r === poc
          ? rgba(COL.gold, 0.72)
          : inVA
            ? "rgba(233,235,239,0.26)"
            : "rgba(233,235,239,0.11)";
      ctx.fillRect(x1 - len, pad + r * rh + 1, len, Math.max(1, rh - 2));
    }
    // POC level carried across the chart
    const py = Math.round(pad + poc * rh + rh / 2) + 0.5;
    ctx.fillStyle = rgba(COL.gold, 0.5);
    for (let x = x0; x < x1 - profW - 4; x += 5) ctx.fillRect(x, py, 2.5, 1);
  } else if (k === "whale") {
    const n = 60;
    const pts: number[] = [];
    let p = 0;
    for (let i = 0; i <= n; i++) {
      p += (hash(i * 19 + 4) - 0.5) * 2.4 + Math.sin(i * 0.12) * 0.5;
      pts.push(p);
    }
    const mn = Math.min(...pts),
      mx = Math.max(...pts);
    const xy = (i: number): [number, number] => [
      x0 + ((x1 - x0) * i) / n,
      h - pad - 6 - ((pts[i]! - mn) / (mx - mn)) * (h - pad * 2 - 12),
    ];
    ctx.beginPath();
    for (let i = 0; i <= n; i++) {
      const [x, yy] = xy(i);
      if (i) ctx.lineTo(x, yy);
      else ctx.moveTo(x, yy);
    }
    ctx.strokeStyle = "rgba(240,242,246,0.6)";
    ctx.lineWidth = 1.3;
    ctx.lineJoin = "round";
    ctx.stroke();
    // a few large trades, sized by value, spaced apart
    const whales: [number, number, number][] = [
      [9, 4, 0.8],
      [23, 7, 0.15],
      [36, 3.2, 0.75],
      [50, 5.5, 0.85],
    ];
    for (const [i, r, buy] of whales) {
      const [x, yy] = xy(i);
      bubble(ctx, x, yy, phone ? r * 0.8 : r, buy, 1);
    }
  } else if (k === "liq") {
    const bars = miniBars(phone ? 12 : 18, 21);
    const split = Math.round(h * 0.52);
    const y = miniScale(bars, pad, split - 6);
    const step = miniCandles(ctx, bars, x0, x1, y, 0.55);
    const base = Math.round((split + h - pad) / 2) + 0.5;
    ctx.fillStyle = "rgba(255,255,255,0.08)";
    ctx.fillRect(x0, base, x1 - x0, 1);
    const amp = (h - pad - split) / 2 - 2;
    for (let i = 0; i < bars.length; i++) {
      const b = bars[i]!;
      const xc = x0 + step * (i + 0.5);
      const bw = Math.max(2, step * 0.42);
      const shorts = (0.15 + 0.85 * Math.pow(hash(i * 5 + 1), 1.3)) * (b[3] > b[0] ? 1 : 0.22);
      const longs = (0.15 + 0.85 * Math.pow(hash(i * 7 + 3), 1.3)) * (b[3] < b[0] ? 1 : 0.22);
      ctx.fillStyle = rgba(COL.up, 0.7);
      ctx.fillRect(xc - bw / 2, base - 1 - shorts * amp, bw, shorts * amp);
      ctx.fillStyle = rgba(COL.down, 0.7);
      ctx.fillRect(xc - bw / 2, base + 1, bw, longs * amp);
      // markers on price for the big ones
      if (longs > 0.7 || shorts > 0.7) {
        const long = longs >= shorts;
        const my = long ? y(b[2]) + 5 : y(b[1]) - 5;
        ctx.fillStyle = rgba(long ? COL.down : COL.up, 0.95);
        ctx.beginPath();
        ctx.moveTo(xc, my - 3);
        ctx.lineTo(xc + 3, my);
        ctx.lineTo(xc, my + 3);
        ctx.lineTo(xc - 3, my);
        ctx.closePath();
        ctx.fill();
      }
    }
  } else if (k === "radar") {
    const bars = miniBars(phone ? 12 : 18, 34);
    const ring = phone ? [8, 5, 2.6] : [11, 7, 3.6];
    const r0 = ring[0]!;
    const y = miniScale(bars, pad + 2, h - pad - r0 * 2 - 2);
    const step = miniCandles(ctx, bars, x0, x1, y, 0.55);
    // the bar with the lowest low is the marked setup; the mark sits just under it
    let mi = 0;
    for (let i = 1; i < bars.length - 2; i++) if (bars[i]![2] < bars[mi]![2]) mi = i;
    const cx = x0 + step * (mi + 0.5),
      cy = y(bars[mi]![2]) + r0 + 2;
    const rings: [number, number][] = [
      [r0, 0.16],
      [ring[1]!, 0.34],
      [ring[2]!, 0.9],
    ];
    for (const [r, a] of rings) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = rgba(COL.gold, a);
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    ctx.fillStyle = rgba(COL.gold, 1);
    ctx.beginPath();
    ctx.arc(cx, cy, 1.8, 0, Math.PI * 2);
    ctx.fill();
  }
}

/* ---------- timing the page runtime uses ---------- */
export const HEAT_REST = HM.rest;
export const FP_REST = FP.rest;
export const FP_LIVE = FP.live;
export const DOM_REST = DOM.rest;
