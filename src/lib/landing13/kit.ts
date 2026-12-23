/* DepthLens landing v13 — shared drawing kit. Pure helpers; every chart frame depends only on (w, h, t).
   Colours, number formats and chart chrome follow the terminal's own (src/styles.css navy theme, lightweight-charts setup).
   Typed port of the approved v13 preview; frames are pixel-identical to it (checked at every figure size, dpr 1 and 2). */
import * as H from "./heat";
export { H };

import type { Ctx, RGB, CanvasFactory } from "./types";

/** One candle: open, high, low, close. */
export interface OHLC {
  o: number;
  h: number;
  l: number;
  c: number;
}
/** A seeded demo bar: OHLC, volume and taker-buy volume. */
export interface Bar extends OHLC {
  i?: number;
  v: number;
  tb: number;
  t?: number | undefined;
  forming?: boolean;
}
export interface GenOpts {
  seed?: number;
  n: number;
  p0: number;
  vol: number;
  volBase: number;
  drift?: ((i: number, p: number) => number) | undefined;
  tick?: number;
}
export interface PriceAxisOpts {
  x0: number;
  x1: number;
  axR: number;
  top: number;
  bottom: number;
  pTop: number;
  pBot: number;
  y: (p: number) => number;
  step: number;
  fmt: (p: number) => string;
  avoid?: number[];
  gap?: number;
  color?: string;
  px?: number;
}
export interface TimeAxisOpts {
  xs: { x: number; label: string }[];
  y: number;
  x0: number;
  x1: number;
  px?: number;
  minGap?: number;
}
/** [text, colour, font weight] */
export type LegendPart = readonly [string, string, number?];

let makeCanvas = function (w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
};
export function setCanvasFactory(f: CanvasFactory) {
  makeCanvas = f;
  H.setCanvasFactory(f);
}
export const canvas = (w: number, h: number) => makeCanvas(w, h);

const FAMILY =
  '"DL Inter", Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
export const font = (wt: number, px: number) => wt + " " + px + "px " + FAMILY;

// terminal navy theme tokens (oklch converted to sRGB)
export const C = {
  page: "#0b0d11",
  bg: "#000000", // --t-bg
  panel: "#0d0d0d", // --t-panel
  border: "#2a2a2a", // --t-border
  grid: "rgba(255,255,255,0.06)", // --t-grid
  text: "#ffffff",
  muted: "#a3a3a3", // --t-muted
  axis: "#a3a3a3",
  up: [0, 202, 145], // --t-up oklch(.74 .16 165)
  down: [240, 76, 90], // --t-down oklch(.65 .2 20)
  poc: [251, 213, 48], // --vp-poc
  va: [255, 61, 139], // --flow-value-area
  unsplit: [19, 200, 185],
  warning: [243, 176, 29],
  fpOutline: [230, 236, 242],
  gold: [245, 197, 24], // page accent (brand)
};
export const rgba = (c: RGB, a?: number) =>
  "rgba(" + c[0] + "," + c[1] + "," + c[2] + "," + (a === undefined ? 1 : a) + ")";

/* ---------- math ---------- */
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const sstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const easeOut = (t: number) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
export function rng(seed: number) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hash(n: number) {
  let x = (n | 0) ^ 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}
export const gauss = (r: () => number) =>
  Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());

/* ---------- number formats (copied rules from the terminal) ---------- */
const comma = (s: string) => s.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
export const fmtPrice = (v: number, d: number) => {
  d = d === undefined ? 1 : d;
  const neg = v < 0;
  const s = Math.abs(v).toFixed(d).split(".");
  return (neg ? "−" : "") + comma(s[0]!) + (d ? "." + s[1] : "");
};
export const fmtInt = (v: number) => comma(String(Math.round(v)));
// lib/footprint-data.ts formatVolume
export const formatVolume = (v: number) => {
  const a = Math.abs(v);
  if (a >= 1e6) return (v / 1e6).toFixed(1) + "M";
  if (a >= 1e3) return (v / 1e3).toFixed(1) + "K";
  if (a >= 100) return v.toFixed(0);
  if (a >= 1) return v.toFixed(1);
  return v.toFixed(3);
};
// lib/cvd-data.ts formatCvd
export const formatCvd = (value: number) => {
  const abs = Math.abs(value),
    div = abs >= 1e6 ? 1e6 : abs >= 1e3 ? 1e3 : 1;
  const n = abs / div;
  const s = n.toLocaleString
    ? n.toLocaleString("en-US", { maximumFractionDigits: 2 })
    : String(Math.round(n * 100) / 100);
  return (value >= 0 ? "+" : "−") + s + (div === 1e6 ? "M" : div === 1e3 ? "K" : "");
};
// lib/price-pressure.ts formatK
export const formatK = (v: number, digits: number) => {
  digits = digits === undefined ? 2 : digits;
  const abs = Math.abs(v),
    sign = v < 0 ? "−" : "";
  if (abs >= 1e6) return sign + (abs / 1e6).toFixed(2) + "M";
  if (abs >= 1000) return sign + (abs / 1000).toFixed(2) + "K";
  return sign + abs.toFixed(digits);
};
// lib/liquidation-data.ts formatLiq
export const formatLiq = (v: number) => {
  const a = Math.abs(v),
    s = v < 0 ? "-" : "";
  return a >= 1e6
    ? s + (a / 1e6).toFixed(2) + "M"
    : a >= 1e3
      ? s + (a / 1e3).toFixed(1) + "K"
      : s + a.toFixed(a >= 10 ? 0 : 2);
};
// components/DomLadder.tsx compact
export const compactDom = (n: number) =>
  n >= 1e9
    ? (n / 1e9).toFixed(2) + "B"
    : n >= 1e6
      ? (n / 1e6).toFixed(2) + "M"
      : n >= 1e4
        ? (n / 1e3).toFixed(1) + "K"
        : n >= 100
          ? n.toFixed(0)
          : n >= 1
            ? n.toFixed(2)
            : n > 0
              ? n.toPrecision(2)
              : "";
// components/Heatmap.tsx compact
export const compactHeat = (n: number) =>
  n >= 1e9
    ? (n / 1e9).toFixed(1) + "B"
    : n >= 1e6
      ? (n / 1e6).toFixed(1) + "M"
      : n >= 1e3
        ? (n / 1e3).toFixed(0) + "K"
        : n.toFixed(0);
// lib/whale-data.ts
export const whaleRadius = (n: number) => Math.max(6, Math.min(28, 6 * Math.sqrt(n / 25000)));
export const whaleLabel = (n: number) =>
  "$" + (n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : (n / 1000).toFixed(n >= 1e5 ? 0 : 1) + "K");
// lib/liquidation-data.ts
export const liqRadius = (n: number) => Math.max(5, Math.min(26, 5 * Math.sqrt(n / 10000)));
// lib/derivatives-data.ts
export const formatRate = (rate: number) => {
  const p = rate * 100;
  return (p > 0 ? "+" : p < 0 ? "−" : "") + Math.abs(p).toFixed(4) + "%";
};
export const compactUsd = (v: number) => {
  const a = Math.abs(v);
  return a >= 1e9
    ? "$" + (v / 1e9).toFixed(2) + "B"
    : a >= 1e6
      ? "$" + (v / 1e6).toFixed(2) + "M"
      : a >= 1e3
        ? "$" + (v / 1e3).toFixed(1) + "K"
        : "$" + v.toFixed(0);
};
export const compactNum = (v: number) => {
  const a = Math.abs(v);
  return a >= 1e9
    ? (v / 1e9).toFixed(2) + "B"
    : a >= 1e6
      ? (v / 1e6).toFixed(2) + "M"
      : a >= 1e3
        ? (v / 1e3).toFixed(2) + "K"
        : v.toFixed(a < 10 ? 3 : 1);
};
export const countdown = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const p = (n: number) => String(n).padStart(2, "0");
  return p(Math.floor(s / 3600)) + ":" + p(Math.floor((s % 3600) / 60)) + ":" + p(s % 60);
};
const pad2 = (n: number) => String(n).padStart(2, "0");
export const hhmm = (sec: number) => {
  const s = ((Math.floor(sec) % 86400) + 86400) % 86400;
  return pad2(Math.floor(s / 3600)) + ":" + pad2(Math.floor((s % 3600) / 60));
};
export const hhmmss = (sec: number) => {
  const s = ((Math.floor(sec) % 86400) + 86400) % 86400;
  return pad2(Math.floor(s / 3600)) + ":" + pad2(Math.floor((s % 3600) / 60)) + ":" + pad2(s % 60);
};

/* ---------- text with tabular digits (canvas has no tnum) ---------- */
const digitW: Record<string, number> = {};
export const resetMeasure = () => {
  for (const k in digitW) delete digitW[k];
};
export function measureNum(ctx: Ctx, s: string) {
  const f = ctx.font;
  let dw = digitW[f];
  if (!dw) dw = digitW[f] = ctx.measureText("0").width;
  let w = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    w += ch! >= "0" && ch! <= "9" ? dw : ctx.measureText(ch!).width;
  }
  return w;
}
/** draw text with fixed-width digits; returns width */
export function numText(ctx: Ctx, s: string, x: number, y: number, align: string, maxW?: number) {
  const f = ctx.font;
  const dw = digitW[f] || (digitW[f] = ctx.measureText("0").width);
  const w = measureNum(ctx, s);
  let sc = 1;
  if (maxW && w > maxW) sc = maxW / w;
  const W = w * sc;
  let cx = align === "right" ? x - W : align === "center" ? x - W / 2 : x;
  const prev = ctx.textAlign;
  ctx.textAlign = "left";
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    const isD = ch! >= "0" && ch! <= "9";
    const cw = (isD ? dw : ctx.measureText(ch!).width) * sc;
    if (isD) {
      const gw = ctx.measureText(ch!).width * sc;
      ctx.fillText(ch!, cx + (cw - gw) / 2, y, gw + 0.01);
    } else ctx.fillText(ch!, cx, y, cw + 0.01);
    cx += cw;
  }
  ctx.textAlign = prev;
  return W;
}

export function rrect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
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

export function demoTag(ctx: Ctx, x: number, y: number, alignRight: boolean, bg?: string) {
  ctx.font = font(500, 11);
  const label = "Demo data";
  const w = ctx.measureText(label).width + 20;
  const bx = alignRight ? x - w : x;
  rrect(ctx, bx, y, w, 22, 11);
  ctx.fillStyle = bg || "rgba(11,13,17,0.82)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.12)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = "rgba(233,235,239,0.62)";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText(label, bx + 10, y + 11.5);
  return w;
}

/* ---------- candles ---------- */
/** intrabar path: green bars dip first then rally, red bars poke up first then fall */
export function barPath(b: OHLC, u: number, seed: number) {
  const up = b.c >= b.o;
  const a = up ? b.l : b.h,
    z = up ? b.h : b.l;
  const ua = 0.2 + hash(seed) * 0.15,
    ub = 0.6 + hash(seed + 1) * 0.18;
  const e = (x: number) => {
    x = clamp(x, 0, 1);
    return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
  };
  let p;
  if (u <= ua) p = lerp(b.o, a, e(u / ua));
  else if (u <= ub) p = lerp(a, z, e((u - ua) / (ub - ua)));
  else p = lerp(z, b.c, e((u - ub) / (1 - ub)));
  // small steps like ticks
  const wig =
    (hash(seed * 31 + Math.floor(u * 40)) - 0.5) * (b.h - b.l) * 0.08 * Math.sin(Math.PI * u);
  return clamp(p + wig, b.l, b.h);
}
/** the forming bar at progress u: o, h/l so far, c = current */
export function formingBar(b: Bar, u: number, seed: number) {
  let hi = b.o,
    lo = b.o,
    c = b.o;
  const n = Math.max(2, Math.ceil(u * 30));
  for (let j = 1; j <= n; j++) {
    c = barPath(b, (u * j) / n, seed);
    if (c > hi) hi = c;
    if (c < lo) lo = c;
  }
  return { o: b.o, h: hi, l: lo, c, v: b.v * u, tb: b.tb * u, t: b.t, forming: true };
}

/**
 * Seeded market: n bars of OHLC + volume + taker buy volume.
 * opts: p0, vol ($ per bar typical range), drift fn(i)->$ bias, volBase, seed, tick
 */
export function genBars(opts: GenOpts): Bar[] {
  const r = rng(opts.seed || 1);
  const n = opts.n;
  const out = [];
  let p = opts.p0;
  const tick = opts.tick || 0.1;
  const q = (x: number) => Math.round(x / tick) * tick;
  for (let i = 0; i < n; i++) {
    const burst = r() < 0.08 ? 2.2 : 1;
    const bias = opts.drift ? opts.drift(i, p) : 0;
    const move = (gauss(r) * 0.55 * opts.vol + bias) * burst;
    const o = p;
    const c = q(o + move);
    const body = Math.abs(c - o);
    const h = q(Math.max(o, c) + Math.abs(gauss(r)) * opts.vol * 0.32 + body * 0.05 + tick);
    const l = q(Math.min(o, c) - Math.abs(gauss(r)) * opts.vol * 0.32 - body * 0.05 - tick);
    const v = opts.volBase * (0.55 + 0.45 * r() + 0.9 * (body / opts.vol) * (0.6 + r())) * burst;
    // taker buy share leans with the candle direction
    const lean = clamp(0.5 + (c - o) / (opts.vol * 4) + (r() - 0.5) * 0.18, 0.12, 0.88);
    out.push({ i, o, h, l, c, v, tb: v * lean });
    p = c;
  }
  return out;
}

/** live market clock: completed bars before t=0, bar duration in seconds; returns forming index k and progress u */
export function clock(t: number, n0: number, dur: number, N: number) {
  const span = N - n0 - 2;
  let k = n0 + Math.floor(t / dur);
  const u = t / dur - Math.floor(t / dur);
  if (k >= N - 2) k = n0 + ((k - n0) % span);
  return { k, u, since: u * dur };
}

/* ---------- chart chrome (lightweight-charts look) ---------- */
export function niceStep(span: number, target: number) {
  const raw = span / Math.max(1, target);
  const m = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / m;
  return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * m;
}
/** horizontal grid + right axis labels */
export function priceAxis(ctx: Ctx, o: PriceAxisOpts) {
  // o: {x0, x1 (plot right), axR (text right), top, bottom, pTop, pBot, y(p), step, fmt, avoid:[y], color}
  const step = o.step;
  ctx.font = font(400, o.px || 11);
  ctx.textBaseline = "middle";
  const lo = Math.ceil(o.pBot / step) * step;
  for (let p = lo; p <= o.pTop + 1e-9; p += step) {
    const y = Math.round(o.y(p)) + 0.5;
    if (y < o.top + 4 || y > o.bottom - 4) continue;
    ctx.fillStyle = C.grid;
    ctx.fillRect(o.x0, y - 0.5, o.x1 - o.x0, 1);
    if (o.avoid && o.avoid.some((a: number) => Math.abs(a - y) < (o.gap || 12))) continue;
    ctx.fillStyle = o.color || C.axis;
    numText(ctx, o.fmt(p), o.axR, y, "right");
  }
}
/** axis label box (price line / last price) */
export function axisTag(
  ctx: Ctx,
  x: number,
  y: number,
  w: number,
  text: string,
  bg: string,
  fg: string,
  px: number,
) {
  const hh = px ? px + 7 : 18;
  ctx.fillStyle = bg;
  rrect(ctx, x, Math.round(y - hh / 2), w, hh, 2);
  ctx.fill();
  ctx.font = font(500, px || 11);
  ctx.fillStyle = fg;
  ctx.textBaseline = "middle";
  numText(ctx, text, x + 5, y + 0.5, "left", w - 8);
}
export function candle(
  ctx: Ctx,
  x: number,
  bw: number,
  b: OHLC,
  y: (p: number) => number,
  alpha?: number,
  colUp?: RGB,
  colDown?: RGB,
) {
  const up = b.c >= b.o;
  ctx.fillStyle = rgba(up ? colUp || C.up : colDown || C.down, alpha === undefined ? 1 : alpha);
  const yh = y(b.h),
    yl = y(b.l);
  ctx.fillRect(Math.round(x) - 0.5, yh, 1, Math.max(1, yl - yh));
  const yo = y(b.o),
    yc = y(b.c);
  const top = Math.min(yo, yc),
    hh = Math.max(1, Math.abs(yc - yo));
  ctx.fillRect(Math.round(x - bw / 2), top, Math.max(1, Math.round(bw)), hh);
}
export function dashedH(
  ctx: Ctx,
  x0: number,
  x1: number,
  y: number,
  color: string,
  dash: number,
  gap: number,
  lw: number,
) {
  ctx.fillStyle = color;
  const yy = Math.round(y) - (lw || 1) / 2;
  for (let x = x0; x < x1; x += dash + gap) ctx.fillRect(x, yy, Math.min(dash, x1 - x), lw || 1);
}
/** flat translucent circle with outline, as the terminal's whale / liquidation overlays draw them */
export function flatCircle(
  ctx: Ctx,
  x: number,
  y: number,
  r: number,
  col: RGB,
  fillA: number,
  strokeA: number,
  label: string | null,
) {
  ctx.save();
  ctx.globalAlpha = fillA;
  ctx.fillStyle = rgba(col);
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = strokeA;
  ctx.strokeStyle = "rgb(230,236,242)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.globalAlpha = 1;
  if (label) ctx.font = font(700, 10);
  // a label only when it fits inside the circle (2 px clear on each side)
  if (label && ctx.measureText(label).width <= 2 * r - 4) {
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "rgb(230,236,242)";
    ctx.fillText(label, x, y + 0.5);
  }
  ctx.restore();
}
/** small text box used for terminal-style in-chart legends */
export function legend(ctx: Ctx, x: number, y: number, parts: LegendPart[], px?: number) {
  // parts: [[text, color, weight]]
  let cx = x;
  for (const [s, col, wt] of parts) {
    ctx.font = font(wt || 400, px || 12);
    ctx.fillStyle = col;
    ctx.textBaseline = "middle";
    cx += numText(ctx, s, cx, y, "left");
  }
  return cx - x;
}
/** time labels along the bottom */
export function timeAxis(ctx: Ctx, o: TimeAxisOpts) {
  // o: {xs:[{x, sec}], y, every, x0, x1}
  ctx.font = font(400, o.px || 11);
  ctx.textBaseline = "middle";
  ctx.fillStyle = C.axis;
  let lastX = -1e9;
  for (const it of o.xs) {
    if (it.x < o.x0 + 18 || it.x > o.x1 - 18) continue;
    if (it.x - lastX < (o.minGap || 70)) continue;
    numText(ctx, it.label, it.x, o.y, "center");
    lastX = it.x;
  }
}
