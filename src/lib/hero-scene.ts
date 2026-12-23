// Landing hero chart (v5): seeded demo scene and its painter. The component lives in components/site/HeroChart.tsx.

/** Landing hero (v5): one chart that a trader builds up the way they would in the terminal, played once (~8.5 s), then
 *  left as a still frame.
 *    0.2–3.9 s  candles print one by one (plain chart)
 *    4.0–5.3 s  Heatmap switched on: resting liquidity fades in behind the candles, one large ask wall above price
 *    5.5–7.0 s  Footprint switched on: the candle that stalled under the wall opens into a bid × ask inset
 *    7.3–8.3 s  DOM switched on: current book bars appear at the right edge, the wall's row tagged
 *  Seeded demo data only: no sockets, no fetches. One canvas, one rAF loop that stops when the scene ends; React state
 *  changes only four times (toolbar chips). Reduced motion gets the finished frame at once. */

const N = 44,
  R = 27; // candles, index of the candle that stalls under the wall
const LO = 63820,
  HI = 64320,
  TICK = 5; // price range and heatmap row size
const WALL = 64250,
  WALL2 = 64300,
  BIDW = 63955;
const COLS_PER = 4,
  COLS = N * COLS_PER,
  ROWS = (HI - LO) / TICK;
export const T_CANDLES = 0.2,
  T_HEAT = 4.0,
  T_FP = 5.5,
  T_DOM = 7.3,
  T_END = 8.5;
const MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
const UP = [14, 203, 129] as const,
  DN = [246, 70, 93] as const;
const rgba = (c: readonly number[], a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = (t: number) => {
  const x = clamp(t);
  return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
};
const fmt = (v: number) => v.toLocaleString("en-US");

type Bar = { o: number; h: number; l: number; c: number };

function rng(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}
const hash = (a: number, b: number) => {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** Price walks up into the ask wall, stalls under it, then drifts back. */
function makeBars(): Bar[] {
  const r = rng(424242),
    out: Bar[] = [];
  let p = 63905;
  const target = (i: number) =>
    i <= R
      ? 63905 + (64205 - 63905) * ease(i / R)
      : i <= 33
        ? 64195 - (i - R) * 3
        : 64176 - (i - 33) * 9;
  for (let i = 0; i < N; i++) {
    const o = p,
      n = () => (r() - 0.5) * 2;
    let c = target(i) + n() * 14;
    let h = Math.max(o, c) + Math.abs(n()) * 11 + 2,
      l = Math.min(o, c) - Math.abs(n()) * 11 - 2;
    if (i === R) {
      c = 64186;
      h = WALL + 2;
      l = Math.min(o, c, 64138);
    } else if (i > R - 3 && i < 36) h = Math.min(h, WALL - 6 - r() * 10);
    h = Math.min(h, WALL + 2);
    c = Math.min(c, h);
    out.push({ o, h, l, c });
    p = c;
  }
  return out;
}
const BARS = makeBars();
const priceAt = (col: number) => {
  const b = BARS[Math.min(N - 1, Math.floor(col / COLS_PER))]!;
  const f = (col % COLS_PER) / COLS_PER;
  return b.o + (b.c - b.o) * f;
};

/** Resting size at (time column, price row), 0..1. Horizontal streaks with lifetimes, walls that persist, thin book
 *  right at price (it was just traded through), small orders fading with distance. */
function liquidity(col: number, row: number) {
  const price = LO + row * TICK,
    mid = priceAt(col),
    d = Math.abs(price - mid);
  if (d < 6) return 0.02;
  let v = 0;
  const streak = hash(row, Math.floor((col + hash(row, 7) * 9) / 7));
  const near = Math.exp(-d / 70);
  v += near * 0.32 * streak ** 1.6;
  v += 0.08 * hash(row * 3, Math.floor(col / 3)) ** 3;
  if (streak > 0.93) v += 0.28 * Math.exp(-d / 160);
  if (price === WALL && price > mid) v = 0.86 + 0.1 * hash(col, 3);
  if (price === WALL - TICK && price > mid) v = Math.max(v, 0.38);
  if (price === WALL2 && col > 30) v = Math.max(v, 0.55 + 0.08 * hash(col, 5));
  if (price === BIDW && col > 40 && price < mid) v = Math.max(v, 0.62 + 0.08 * hash(col, 9));
  return clamp(v);
}
// Bookmap-like colour scale: near-black → deep blue → teal → yellow → near-white.
const STOPS: [number, number, number, number][] = [
  [0, 9, 11, 15],
  [0.12, 11, 28, 58],
  [0.3, 16, 72, 128],
  [0.5, 26, 142, 158],
  [0.7, 208, 196, 70],
  [0.88, 252, 232, 150],
  [1, 255, 250, 232],
];
function heatColor(v: number): [number, number, number] {
  for (let i = 1; i < STOPS.length; i++) {
    const a = STOPS[i - 1]!,
      b = STOPS[i]!;
    if (v <= b[0]) {
      const f = (v - a[0]) / (b[0] - a[0]);
      return [a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, a[3] + (b[3] - a[3]) * f];
    }
  }
  return [255, 250, 232];
}
export function heatImage(
  make: (w: number, h: number) => HTMLCanvasElement = (w, h) =>
    Object.assign(document.createElement("canvas"), { width: w, height: h }),
): HTMLCanvasElement {
  const c = make(COLS, ROWS);
  const g = c.getContext("2d")!,
    img = g.createImageData(COLS, ROWS);
  for (let row = 0; row < ROWS; row++)
    for (let col = 0; col < COLS; col++) {
      const [r, gg, b] = heatColor(liquidity(col, row)),
        k = ((ROWS - 1 - row) * COLS + col) * 4;
      img.data[k] = r;
      img.data[k + 1] = gg;
      img.data[k + 2] = b;
      img.data[k + 3] = 255;
    }
  g.putImageData(img, 0, 0);
  return c;
}

// Footprint of the stalled candle, bottom row first: [price, bid (sell) volume, ask (buy) volume] in BTC, demo.
const FP: [number, number, number][] = [
  [64140, 18, 22],
  [64150, 41, 37],
  [64160, 66, 72],
  [64170, 58, 95],
  [64180, 74, 118],
  [64190, 92, 131],
  [64200, 88, 146],
  [64210, 120, 171],
  [64220, 164, 152],
  [64230, 238, 141],
  [64240, 312, 97],
  [64250, 286, 24],
];
const imbalance = (i: number) => {
  const row = FP[i]!,
    up = FP[i + 1],
    dn = FP[i - 1];
  return { sell: !!up && row[1] >= 2.2 * up[2], buy: !!dn && row[2] >= 2.2 * dn[1] };
};

/** Paints the hero chart at scene time `t` (seconds). Pure: same inputs, same frame. */
export function paintHero(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  t: number,
  heat: CanvasImageSource,
) {
  const narrow = W < 560,
    AX = narrow ? 52 : 64,
    TA = 22,
    PW = W - AX,
    PH = H - TA;
  const y = (p: number) => PH - ((p - LO) / (HI - LO)) * PH;
  const slot = PW / (N + 3),
    cw = Math.max(3, slot * 0.62),
    x = (i: number) => slot * (i + 0.5);
  const shown = clamp((t - T_CANDLES) / (T_HEAT - 0.1 - T_CANDLES)) * N;
  const heatA = ease((t - T_HEAT) / 1.3),
    fpP = ease((t - T_FP) / 1.5),
    domA = ease((t - T_DOM) / 1.0);
  ctx.clearRect(0, 0, W, H);
  ctx.textAlign = "left";
  ctx.fillStyle = "#0B0D10";
  ctx.fillRect(0, 0, PW, PH);

  // heatmap: revealed up to the last printed candle, faded in when switched on
  if (heatA > 0) {
    ctx.save();
    ctx.globalAlpha = heatA;
    ctx.imageSmoothingEnabled = false;
    const right = Math.min(PW, slot * (N + 0.5));
    ctx.beginPath();
    ctx.rect(0, 0, right, PH);
    ctx.clip();
    ctx.drawImage(heat, 0, 0, COLS, ROWS, 0, 0, slot * N, PH);
    ctx.restore();
  }

  // grid + price axis
  ctx.strokeStyle = "rgba(234,236,239,0.05)";
  ctx.lineWidth = 1;
  ctx.font = `${narrow ? 10 : 11}px ${MONO}`;
  ctx.textBaseline = "middle";
  const gs = narrow ? 100 : 50;
  for (let p = Math.ceil((LO + 10) / gs) * gs; p < HI; p += gs) {
    const yy = Math.round(y(p)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(0, yy);
    ctx.lineTo(PW, yy);
    ctx.stroke();
    const fn = Math.floor(shown),
      fb = BARS[Math.min(N - 1, fn)]!;
    const lastP = fn >= N ? BARS[N - 1]!.c : fb.o + (fb.c - fb.o) * ease(shown - fn);
    const nearWall = heatA > 0 && Math.abs(y(p) - y(WALL)) <= 16;
    if (!nearWall && (shown <= 0.5 || Math.abs(y(p) - y(lastP)) > 16)) {
      ctx.fillStyle = "rgba(160,166,174,0.85)";
      ctx.fillText(fmt(p), PW + 8, yy);
    }
  }
  ctx.strokeStyle = "rgba(234,236,239,0.1)";
  ctx.beginPath();
  ctx.moveTo(PW + 0.5, 0);
  ctx.lineTo(PW + 0.5, H);
  ctx.moveTo(0, PH + 0.5);
  ctx.lineTo(W, PH + 0.5);
  ctx.stroke();
  ctx.fillStyle = "rgba(160,166,174,0.7)";
  for (let i = 4; i < N; i += narrow ? 12 : 8) {
    const m = 14 * 60 + i * 5;
    ctx.fillText(
      `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`,
      x(i) - 15,
      PH + TA / 2,
    );
  }

  // candles
  const n = Math.floor(shown),
    part = shown - n;
  for (let i = 0; i < Math.min(N, n + 1); i++) {
    const b = BARS[i]!,
      grow = i < n ? 1 : ease(part);
    if (grow <= 0) continue;
    const up = b.c >= b.o,
      col = up ? UP : DN,
      c = b.o + (b.c - b.o) * grow,
      h = b.o + (Math.max(b.h, b.o) - b.o) * grow,
      l = b.o - (b.o - Math.min(b.l, b.o)) * grow;
    const dim = i === R ? 1 : 1 - fpP * 0.25;
    ctx.fillStyle = rgba(col, 0.95 * dim);
    ctx.strokeStyle = rgba(col, 0.95 * dim);
    const cx = Math.round(x(i)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(cx, y(Math.max(h, c, b.o)));
    ctx.lineTo(cx, y(Math.min(l, c, b.o)));
    ctx.stroke();
    const top = y(Math.max(b.o, c)),
      bh = Math.max(1, y(Math.min(b.o, c)) - top);
    ctx.fillRect(Math.round(cx - cw / 2), top, Math.round(cw), bh);
  }

  // last price line + tag
  if (shown > 0.5) {
    const lb = BARS[Math.min(N - 1, n)]!,
      lp = n >= N ? BARS[N - 1]!.c : lb.o + (lb.c - lb.o) * ease(part),
      yy = Math.round(y(lp)) + 0.5,
      up = lp >= BARS[0]!.o;
    ctx.setLineDash([2, 3]);
    ctx.strokeStyle = rgba(up ? UP : DN, 0.55);
    ctx.beginPath();
    ctx.moveTo(0, yy);
    ctx.lineTo(PW, yy);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = rgba(up ? UP : DN, 1);
    ctx.fillRect(PW + 1, yy - 9, AX - 1, 18);
    ctx.fillStyle = "#0B0D10";
    ctx.fillText(fmt(Math.round(lp)), PW + 8, yy);
  }

  // wall tag on the axis once the heatmap is on
  if (heatA > 0) {
    const yy = Math.round(y(WALL)) + 0.5;
    ctx.globalAlpha = heatA;
    ctx.fillStyle = "rgb(252,232,150)";
    ctx.fillRect(PW + 1, yy - 9, AX - 1, 18);
    ctx.fillStyle = "#0B0D10";
    ctx.fillText(fmt(WALL), PW + 8, yy);
    ctx.globalAlpha = 1;
  }

  // DOM: current book as bars growing left from the axis
  if (domA > 0) {
    const lastCol = COLS - 1,
      mid = priceAt(lastCol),
      maxW = narrow ? 44 : 90;
    for (let row = 0; row < ROWS; row++) {
      const p = LO + row * TICK;
      if (Math.abs(p - mid) < 6) continue;
      const v = liquidity(lastCol, row);
      if (v < 0.06) continue;
      const ask = p > mid,
        w = maxW * v * domA,
        top = y(p + TICK / 2),
        hh = Math.max(1, y(p - TICK / 2) - top - 1);
      ctx.fillStyle = rgba(ask ? DN : UP, p === WALL ? 0.85 : 0.42);
      ctx.fillRect(PW - w, top, w, hh);
    }
    if (!narrow) {
      const label = "1,842 BTC",
        tw = ctx.measureText(label).width,
        lx = PW - maxW - 14 - tw,
        ly = y(WALL);
      ctx.globalAlpha = domA;
      ctx.fillStyle = "rgba(11,13,16,0.92)";
      ctx.fillRect(lx - 6, ly - 9, tw + 12, 18);
      ctx.fillStyle = "rgb(252,232,150)";
      ctx.fillText(label, lx, ly);
      ctx.globalAlpha = 1;
    }
  }

  // footprint inset: the stalled candle opens into its bid × ask rows
  if (fpP > 0) {
    const b = BARS[R]!,
      cx = x(R),
      rh = narrow ? 13 : 18,
      bw = narrow ? 104 : 156,
      head = narrow ? 16 : 22;
    // below and to the right of the candle, where the chart is empty once price has turned down
    const bh = head + FP.length * rh,
      bx = narrow ? clamp(cx - bw / 2, 8, PW - bw - 8) : Math.min(PW - bw - 8, cx + 44),
      by = clamp(y(b.l) + (narrow ? 18 : 26), 8, PH - bh - 8);
    const sx = cx - cw / 2,
      sy = y(b.h),
      sw = cw,
      sh = y(b.l) - y(b.h);
    const ix = sx + (bx - sx) * fpP,
      iy = sy + (by - sy) * fpP,
      iw = sw + (bw - sw) * fpP,
      ih = sh + (bh - sh) * fpP;
    ctx.strokeStyle = `rgba(234,236,239,${0.35 * fpP})`;
    ctx.beginPath();
    ctx.moveTo(sx, sy + sh);
    ctx.lineTo(ix, iy);
    ctx.moveTo(sx + sw, sy + sh);
    ctx.lineTo(ix + iw, iy);
    ctx.stroke();
    ctx.fillStyle = `rgba(15,17,21,${0.96 * Math.min(1, fpP * 1.4)})`;
    ctx.fillRect(ix, iy, iw, ih);
    ctx.strokeStyle = `rgba(234,236,239,${0.28 * fpP})`;
    ctx.strokeRect(Math.round(ix) + 0.5, Math.round(iy) + 0.5, Math.round(iw), Math.round(ih));
    const rows = clamp((fpP - 0.86) / 0.14);
    if (rows > 0) {
      ctx.globalAlpha = rows;
      ctx.font = `${narrow ? 9.5 : 11}px ${MONO}`;
      ctx.fillStyle = "rgba(160,166,174,0.9)";
      ctx.fillText(narrow ? "Bid × Ask" : "Footprint  bid × ask", bx + 8, by + head / 2);
      FP.forEach(([, bid, ask], i) => {
        const ry = by + head + (FP.length - 1 - i) * rh,
          im = imbalance(i),
          cxm = bx + bw / 2;
        const tot = bid + ask,
          shade = clamp(tot / 420);
        ctx.fillStyle = rgba(bid > ask ? DN : UP, 0.1 + 0.28 * shade);
        ctx.fillRect(bx + 4, ry + 1, bw - 8, rh - 2);
        ctx.textAlign = "right";
        ctx.fillStyle = im.sell ? "rgb(255,120,135)" : "rgba(234,236,239,0.9)";
        ctx.fillText(String(bid), cxm - 9, ry + rh / 2);
        ctx.fillStyle = "rgba(160,166,174,0.7)";
        ctx.textAlign = "center";
        ctx.fillText("×", cxm, ry + rh / 2);
        ctx.textAlign = "left";
        ctx.fillStyle = im.buy ? "rgb(90,230,170)" : "rgba(234,236,239,0.9)";
        ctx.fillText(String(ask), cxm + 9, ry + rh / 2);
      });
      ctx.globalAlpha = 1;
    }
  }
}

export const heroScene = { BARS, FP, R, WALL, T_END, liquidity, imbalance };

export type HeroStage = 0 | 1 | 2 | 3 | 4;
