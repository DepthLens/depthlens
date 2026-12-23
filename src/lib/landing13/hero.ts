/* DepthLens landing — HERO. Price climbs into a sell wall at 64,500, buyers hit it, it holds, price turns.
   The background is a crisp order book drawn the terminal's way (heat13 engine: $1 rows, colour scale,
   log scale), one image column per few px and one image row per screen pixel. No blur, no glow.
   Typed port of the approved v13 preview; frames are pixel-identical to it (checked at every figure size, dpr 1 and 2). */
import * as DL from "./kit";
import * as H from "./heat";
const { clamp, lerp, sstep, easeOut, hash, rgba, font } = DL;
const fmt = (v: number) => DL.fmtInt(v);
const fmtP = (v: number) => DL.fmtPrice(v, 1);
const COL: {
  bg: string;
  text: string;
  soft: string;
  muted: string;
  faint: string;
  up: RGB;
  down: RGB;
  gold: RGB;
} = {
  bg: "#0b0d11",
  text: "#e9ebef",
  soft: "rgba(233,235,239,0.80)",
  muted: "rgba(233,235,239,0.55)",
  faint: "rgba(233,235,239,0.34)",
  up: [56, 186, 138],
  down: [226, 98, 108],
  gold: [245, 197, 24],
};

import type { Ctx, RGB } from "./types";

/** o, h, l, c */
type Bar4 = [number, number, number, number];
/** [u in bar, size BTC, buy share, desktopOnly] */
type StoryTrade = [number, number, number, number?];
type HeroLayout = ReturnType<typeof heroLayout>;
export type HeroModel = ReturnType<typeof buildHero>;
interface Touch {
  x: number;
  y: number;
  r: number;
}

const WALL = 64500;
// o, h, l, c of the 15 story bars
const STORY: Bar4[] = [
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
const BAR_T = (function () {
  const t = [0.35];
  for (let i = 0; i < 15; i++) t.push(t[i]! + (i < 10 ? 0.44 : i < 12 ? 0.75 : 0.56));
  return t;
})();
const HERO_END = BAR_T[15]!;
const HERO_REST = HERO_END + 0.6;
// notable trades per story bar: [u in bar, size BTC, buy share, desktopOnly]
const STORY_TRADES: StoryTrade[][] = [
  [],
  [[0.66, 4, 0.8]],
  [],
  [[0.4, 2, 0.3]],
  [[0.62, 7, 0.8]],
  [],
  [[0.5, 2.5, 0.7]],
  [[0.6, 5, 0.75]],
  [],
  [[0.6, 6, 0.82]],
  [[0.56, 9, 0.86, 1]],
  [[0.3, 22, 0.88]],
  [[0.7, 11, 0.22]],
  [[0.8, 5, 0.25]],
  [[0.45, 2, 0.4]],
];
const TOUCH = { s: 11, j: 0 };

const tuple = (a: Bar4) => ({ o: a[0], h: a[1], l: a[2], c: a[3] });
function pathIn(a: Bar4, u: number, seed: number) {
  // intrabar path, same shape for history and story
  const up = a[3] >= a[0];
  const x = up ? a[2] : a[1],
    z = up ? a[1] : a[2];
  const ua = 0.22 + hash(seed) * 0.12,
    ub = 0.62 + hash(seed + 1) * 0.14;
  const e = (v: number) => {
    v = clamp(v, 0, 1);
    return v < 0.5 ? 4 * v * v * v : 1 - Math.pow(-2 * v + 2, 3) / 2;
  };
  let p;
  if (u <= ua) p = lerp(a[0], x, e(u / ua));
  else if (u <= ub) p = lerp(x, z, e((u - ua) / (ub - ua)));
  else p = lerp(z, a[3], e((u - ub) / (1 - ub)));
  return p + Math.sin(u * 19 + seed) * 1.6 * Math.sin(Math.PI * u);
}

function preBar(i: number): Bar4 {
  const target = (k: number) => {
    const x = -k;
    const drift = 64262 + 78 * sstep(4, 26, x) - 30 * sstep(30, 60, x);
    return (
      drift + 16 * Math.sin(x * 0.55 + 1.3) + 9 * Math.sin(x * 1.7) + (hash(k * 31 + 5) - 0.5) * 16
    );
  };
  let c = target(i);
  let o = i === -1 ? target(-2) : target(i - 1);
  if (i === -1) c = STORY[0]![0]!;
  if (i === -2) c = target(-2);
  if (i >= -6 && i <= -2) {
    c = Math.max(c, 64244 + hash(i * 5) * 10);
    o = Math.max(o, 64246 + hash(i * 9) * 12);
  }
  const hi = Math.max(o, c) + 3 + hash(i * 13 + 1) * 11;
  let lo = Math.min(o, c) - 3 - hash(i * 17 + 2) * 11;
  if (i >= -6 && i <= -2) lo = Math.max(lo, 64236 + hash(i) * 4);
  return [o, hi, lo, c];
}
const barAt = (i: number): Bar4 => (i < 0 ? preBar(i) : STORY[clamp(i, 0, 14)]!);

function heroLayout(w: number, h: number) {
  const phone = w < 640;
  const axisW = phone ? 58 : 88;
  const plotR = w - axisW;
  const step = phone ? 15 : 24;
  const cpb = phone ? 5 : 8; // book columns per bar: 3 px each
  const bookW = phone ? 30 : 84;
  const nowX = plotR - bookW - (phone ? 6 : 14);
  const yWall = phone ? h * 0.22 : h * 0.25;
  const k = (h * 0.29) / 270;
  const y = (p: number) => yWall + (WALL - p) * k;
  const pOfY = (yy: number) => WALL - (yy - yWall) / k;
  return { phone, axisW, plotR, step, cpb, bookW, nowX, k, y, pOfY, w, h };
}

// the named resting orders of the story, as BTC at a $1 level, by bar index bi
function named(bi: number): [number, number, number][] {
  const wallOn = sstep(-34, -30, bi);
  const eaten = sstep(10, 11.8, bi);
  return [
    // [price, BTC, thick rows]
    [WALL, 40 * wallOn * (1 - 0.23 * eaten), 1],
    [64240, (17 - 6 * sstep(2, 8, bi)) * sstep(-40, -34, bi), 1],
    [64620, 14 * sstep(-12, -8, bi), 1],
    [64150, 11, 1],
    [64705, 6, 0],
    [64060, 7, 0],
    [64370, 5 * (1 - sstep(4.6, 5.4, bi)), 0], // pulled as price comes up to it
  ];
}

function buildHero(w: number, h: number) {
  const L = heroLayout(w, h);
  const preCount = Math.ceil(L.nowX / L.step) + 3;
  const first = -preCount;
  const nb = preCount + 15;
  const cols = nb * L.cpb;
  // price path per book column
  const path = new Float64Array(cols);
  for (let c = 0; c < cols; c++) {
    const bi = first + Math.floor(c / L.cpb);
    const u = ((c % L.cpb) + 0.5) / L.cpb;
    path[c] = pathIn(barAt(bi), u, bi * 3);
  }
  const pTop = Math.ceil(L.pOfY(0)) + 2,
    pBot = Math.floor(L.pOfY(h)) - 2;
  // $2 rows, like the terminal's grouping at this zoom
  const BK = 2;
  const R = Math.ceil((pTop - pBot) / BK);
  const q = new Float32Array(cols * R);
  const rowOf = (p: number) => Math.floor((pTop - p) / BK);
  const add = (c: number, p: number, v: number) => {
    const r = rowOf(p);
    if (c < 0 || c >= cols || r < 0 || r >= R) return;
    q[c * R + r]! += v;
  };
  const rnd = DL.rng(6060);
  const lognorm = (med: number, sig: number) => med * Math.exp(sig * DL.gauss(rnd));
  const place = (s: number, p: number, side: number, len: number, qty: number, steps: boolean) => {
    let lvl = qty,
      next = steps ? s + Math.floor(len * (0.25 + 0.5 * rnd())) : 1e9;
    for (let c = s; c < Math.min(cols, s + len); c++) {
      const pc = path[c]!;
      if (side > 0 ? pc >= p - 0.5 : pc <= p + 0.5) break; // traded into: gone
      if (c === next) {
        lvl *= rnd() < 0.55 ? 1.3 + rnd() * 0.8 : 0.45 + rnd() * 0.3;
        next = 1e9;
      }
      add(c, p, lvl);
    }
  };
  // everyday depth: many small orders near price with short lives, some further out living longer
  for (let s = 0; s < cols; s++) {
    const p0 = path[s];
    for (let j = 0; j < 20; j++) {
      const side = rnd() < 0.5 ? 1 : -1;
      const near = rnd() < 0.7;
      const d = near ? 1 + -Math.log(1 - rnd()) * 22 : 2 + rnd() * 420;
      const p = Math.round(p0! + side * d);
      const len = Math.max(2, Math.min(120, Math.round(lognorm(near ? 6 : 11, 0.9))));
      place(s, p, side, len, lognorm(0.75, 0.85), rnd() < 0.3);
    }
  }
  // medium resting orders: short lines that start, change and stop
  for (let j = 0; j < Math.round(cols * 0.42); j++) {
    const s = Math.floor(rnd() * cols);
    const side = rnd() < 0.5 ? 1 : -1;
    const p = Math.round(path[s]! + side * (8 + rnd() * 380));
    if (named(0).some((n) => Math.abs(n[0]! - p) < 5)) continue;
    place(s, p, side, Math.round(20 + Math.pow(rnd(), 2.2) * 260), lognorm(6, 0.6), true);
  }
  // the named levels, with a little per-column grain
  for (let c = 0; c < cols; c++) {
    const bi = first + c / L.cpb;
    for (const [p, v, thick] of named(bi)) {
      if (v! <= 0.05) continue;
      const g = 0.9 + 0.2 * rnd();
      add(c, p!, v! * g);
      add(c, p! + 1, v! * 0.85 * g);
      if (thick) {
        add(c, p! - 1, v! * 0.6 * g);
        add(c, p! - 2, v! * 0.35 * g);
        add(c, p! + 2, v! * 0.6 * g);
        add(c, p! + 3, v! * 0.3 * g);
      }
    }
  }
  // nothing rests where price trades, and each snapshot a little different
  for (let c = 0; c < cols; c++) {
    const r0 = rowOf(path[c]!);
    for (let r = r0 - 1; r <= r0 + 1; r++) if (r >= 0 && r < R) q[c * R + r]! *= 0.08;
    const cf = 0.9 + 0.2 * rnd();
    for (let r = 0; r < R; r++) q[c * R + r]! *= cf * (0.86 + 0.28 * rnd());
  }
  // image: one column per book column, one row per screen pixel
  const rows = Math.ceil(h);
  const cv = DL.canvas(cols, rows);
  const x = cv.getContext("2d");
  const img = x!.createImageData(cols, rows);
  const d = img.data;
  const bg = [5, 11, 24];
  for (let yy = 0; yy < rows; yy++) {
    const r = rowOf(L.pOfY(yy + 0.5));
    for (let c = 0; c < cols; c++) {
      const v = r >= 0 && r < R ? q[c * R + r] : 0;
      const o = (yy * cols + c) * 4;
      if (v! < 0.04) {
        d[o] = bg[0]!;
        d[o + 1] = bg[1]!;
        d[o + 2] = bg[2]!;
      } else {
        const li = Math.round(H.scalePos(v!) * (H.LUT_N - 1)) * 3;
        d[o] = H.LUT[li]!;
        d[o + 1] = H.LUT[li + 1]!;
        d[o + 2] = H.LUT[li + 2]!;
      }
      d[o + 3] = 255;
    }
  }
  x!.putImageData(img, 0, 0);
  // history trades: mostly small, a few larger; aggregated per column like the terminal
  const preTrades: { i: number; u: number; p: number; size: number; buy: number }[] = [];
  for (let i = first; i < 0; i++) {
    const n = hash(i * 41 + 3) < 0.55 ? 1 : hash(i * 41 + 3) < 0.8 ? 2 : 0;
    for (let j = 0; j < n; j++) {
      const b = preBar(i);
      const u = 0.15 + hash(i * 43 + j * 7) * 0.7;
      const size = 1 + Math.pow(hash(i * 47 + j * 5), 3) * 9; // BTC: 1..10, mostly 1-3
      const buy = b[3]! >= b[0]! ? 0.6 + hash(i * 53 + j) * 0.32 : 0.1 + hash(i * 53 + j) * 0.32;
      preTrades.push({ i, u, p: pathIn(b, u, i * 3), size, buy });
    }
  }
  return { L, first, preCount, cols, field: cv, q, R, rowOf, path, preTrades, pTop, BK };
}

function heroState(t: number) {
  if (t <= BAR_T[0]!) return { s: 0, p: 0 };
  if (t >= BAR_T[15]!) return { s: 14, p: 1 };
  let s = 0;
  while (s < 14 && t >= BAR_T[s + 1]!) s++;
  return { s, p: clamp((t - BAR_T[s]!) / (BAR_T[s + 1]! - BAR_T[s]!), 0, 1) };
}
function candle(ctx: Ctx, x: number, bw: number, a: Bar4, y: (p: number) => number, alpha: number) {
  const [o, hi, lo, c] = a;
  const col = c >= o ? COL.up : COL.down;
  ctx.fillStyle = rgba(col, alpha);
  const yh = y(hi),
    yl = y(lo);
  ctx.fillRect(Math.round(x) - 0.5, yh, 1, yl - yh);
  const yo = y(o),
    yc = y(c);
  ctx.fillRect(
    Math.round(x - bw / 2),
    Math.min(yo, yc),
    Math.round(bw),
    Math.max(1.2, Math.abs(yc - yo)),
  );
}
const IDLE_TICK = 0.85;
const IDLE_OFF = [
  0, 0.5, 1, 0.5, 1.5, 1, 2, 1.5, 1, 0.5, 0, -0.5, 0, 0.5, -0.5, -1, -0.5, 0, 1, 0.5,
];
const heroIdle = (t: number) => Math.max(0, t - HERO_REST);
function idlePrice(t: number) {
  const it = heroIdle(t);
  if (it <= 0) return STORY[14]![3];
  return STORY[14]![3]! + IDLE_OFF[Math.floor(it / IDLE_TICK) % IDLE_OFF.length]!;
}
// the terminal's bubble rule: radius = clamp(sqrt(notional / 20000), 3, 21); a little smaller on a phone
const heroR = (L: HeroLayout, btc: number, p: number) =>
  Math.max(L.phone ? 2.2 : 3, Math.min(21, Math.sqrt((btc * p) / 20000)) * (L.phone ? 0.72 : 1));

function drawHero(ctx: Ctx, w: number, h: number, t: number, M: HeroModel, dpr?: number) {
  dpr = dpr || 1;
  const L = M.L;
  const st = heroState(t);
  const step = L.step;
  const idle = heroIdle(t);
  const snap = (v: number) => Math.round(v * dpr) / dpr;
  const barLeft = (i: number) => L.nowX - st.p * step + (i - st.s) * step;

  ctx.fillStyle = COL.bg;
  ctx.fillRect(0, 0, w, h);
  // the book's ground: the terminal's heat background across the plot
  ctx.fillStyle = "rgb(5,11,24)";
  ctx.fillRect(0, 0, L.plotR, h);
  // book history up to now, crisp
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, L.nowX, h);
  ctx.clip();
  ctx.imageSmoothingEnabled = false;
  const fx = snap(barLeft(M.first));
  const colW = step / L.cpb;
  ctx.drawImage(M.field, 0, 0, M.cols, Math.ceil(h), fx, 0, M.cols * colW, Math.ceil(h));
  ctx.restore();

  // current book at the right of now: one bar per $1 level, asks red above price, bids green below
  const bi = idle > 0 ? 15 : st.s + st.p;
  const curP = idle > 0 ? idlePrice(t) : pathIn(STORY[st.s]!, st.p, st.s * 3);
  const cNow = clamp(Math.floor((bi - M.first) * L.cpb) - 1, 0, M.cols - 1);
  const bx0 = L.nowX + (L.phone ? 5 : 10);
  const bmax = L.plotR - bx0 - (L.phone ? 4 : 10);
  ctx.fillStyle = "rgba(255,255,255,0.07)";
  ctx.fillRect(Math.round(L.nowX) + 0.5, 0, 1, h);
  const rowPx = L.k * M.BK;
  const hi = 72;
  for (let r = 0; r < M.R; r++) {
    let v = M.q[cNow * M.R + r]!;
    if (idle > 0) v *= 0.85 + 0.3 * hash(r * 7 + Math.floor(idle / 0.4) * 131); // the book keeps changing
    const p = M.pTop - (r + 0.5) * M.BK;
    if (v < 0.35) continue;
    const yy = L.y(M.pTop - r * M.BK);
    if (yy < 64 || yy > h - 8) continue;
    const len = clamp(Math.log1p(v) / Math.log1p(hi), 0, 1) * bmax;
    const big = H.scalePos(v) > 0.7;
    ctx.fillStyle = rgba(p > curP! ? COL.down : COL.up, big ? 0.95 : 0.5);
    ctx.fillRect(bx0, yy, len, Math.max(1, rowPx - 0.25));
  }

  // axis
  const axR = w - (L.phone ? 15 : 22);
  ctx.font = font(400, L.phone ? 10.5 : 11.5);
  ctx.textBaseline = "middle";
  const tagY = L.y(curP);
  for (let p = 64100; p <= 64700; p += 100) {
    const yy = Math.round(L.y(p)) + 0.5;
    if (yy < 70 || yy > (L.phone ? h * 0.6 : h - 24)) continue;
    if (Math.abs(yy - tagY) < (L.phone ? 15 : 18)) continue;
    ctx.fillStyle = "rgba(255,255,255,0.05)";
    ctx.fillRect(L.plotR, yy, 6, 1);
    ctx.fillStyle = p === WALL ? rgba(COL.gold, 0.95) : COL.faint;
    DL.numText(ctx, fmt(p), axR, yy, "right");
  }

  // candles
  const bw = Math.max(3, step * 0.56);
  for (let i = M.first; i <= st.s; i++) {
    const x0 = barLeft(i);
    if (x0 + step < 0) continue;
    let a = barAt(i);
    if (i === st.s && st.p < 1) {
      let hi2 = a![0]!,
        lo = a![0]!,
        c = a![0]!;
      for (let j = 1; j <= 24; j++) {
        c = pathIn(a, (st.p * j) / 24, i * 3);
        hi2 = Math.max(hi2!, c);
        lo = Math.min(lo!, c);
      }
      a = [a![0]!, hi2, lo, c];
    } else if (i === 14 && idle > 0)
      a = [a![0]!, Math.max(a![1]!, curP!), Math.min(a![2]!, curP!), curP];
    const cx = snap(x0 + step / 2);
    const fade =
      i < 0 ? 0.35 + 0.65 * sstep(w * (L.phone ? 0.0 : 0.18), w * (L.phone ? 0.5 : 0.62), cx) : 1;
    // dark edge under each candle body so it reads on bright cells
    ctx.fillStyle = "rgba(3,6,12,0.55)";
    const top = L.y(Math.max(a![0]!, a![3]!)),
      bot = L.y(Math.min(a![0]!, a![3]!));
    ctx.fillRect(
      Math.round(cx - bw / 2) - 1,
      top - 1,
      Math.round(bw) + 2,
      Math.max(1.2, bot - top) + 2,
    );
    candle(ctx, cx, bw, a!, L.y, 0.95 * fade);
  }

  // trade bubbles: buys on top in green, sells below in red; size from the trade's notional
  for (const tr of M.preTrades) {
    const x = barLeft(tr.i) + tr.u * step;
    if (x < -20) continue;
    const fade = 0.35 + 0.65 * sstep(w * (L.phone ? 0.0 : 0.18), w * (L.phone ? 0.5 : 0.62), x);
    H.bubble(ctx, x, L.y(tr.p), heroR(L, tr.size, tr.p), tr.buy, 0.95 * fade);
  }
  let touch: Touch | null = null;
  for (let s = 0; s <= st.s; s++) {
    const list = STORY_TRADES[s];
    for (let j = 0; j < list!.length; j++) {
      const [u, size, buy, deskOnly] = list![j]!;
      const tt = BAR_T[s]! + u * (BAR_T[s + 1]! - BAR_T[s]!);
      if (t < tt || (deskOnly && L.phone)) continue;
      const age = t - tt;
      const x = barLeft(s) + u * step;
      const p = pathIn(STORY[s]!, u, s * 3);
      const r = heroR(L, size, p);
      H.bubble(ctx, x, L.y(p), r * (0.6 + 0.4 * easeOut(age / 0.3)), buy, easeOut(age / 0.22));
      if (s === TOUCH.s && j === TOUCH.j) touch = { x, y: L.y(p), r };
    }
  }

  // live price line + tag
  const cp = curP;
  const pc = cp! >= STORY[st.s]![0]! ? COL.up : COL.down;
  const yy = Math.round(L.y(cp)) + 0.5;
  ctx.fillStyle = rgba(pc, 0.6);
  for (let x = L.nowX; x < L.plotR; x += 6) ctx.fillRect(x, yy, 3, 1);
  const tagH = L.phone ? 18 : 22;
  const tagR = w - (L.phone ? 10 : 14);
  ctx.font = font(600, L.phone ? 10.5 : 11.5);
  const label = L.phone ? fmt(cp!) : fmtP(cp!);
  const tw = DL.measureNum(ctx, label);
  const tagL = Math.min(L.plotR + 4, axR - tw - (L.phone ? 5 : 8));
  DL.rrect(ctx, tagL, yy - tagH / 2, tagR - tagL, tagH, 4);
  ctx.fillStyle = rgba(pc, 1);
  ctx.fill();
  ctx.fillStyle = "#0b0d11";
  ctx.textBaseline = "middle";
  DL.numText(ctx, label, axR, yy + 0.5, "right");

  // scrims: plain dark shade so the headline (bottom-left) and the nav (top) stay readable
  if (!L.phone) {
    let g = ctx.createLinearGradient(0, 0, w * 0.6, 0);
    g.addColorStop(0, "rgba(11,13,17,0.86)");
    g.addColorStop(0.55, "rgba(11,13,17,0.5)");
    g.addColorStop(1, "rgba(11,13,17,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w * 0.6, h);
    g = ctx.createLinearGradient(0, h * 0.5, 0, h);
    g.addColorStop(0, "rgba(11,13,17,0)");
    g.addColorStop(1, "rgba(11,13,17,0.82)");
    ctx.fillStyle = g;
    ctx.fillRect(0, h * 0.5, w, h * 0.5);
  } else {
    const g = ctx.createLinearGradient(0, h * 0.5, 0, h * 0.66);
    g.addColorStop(0, "rgba(11,13,17,0)");
    g.addColorStop(1, "rgba(11,13,17,0.95)");
    ctx.fillStyle = g;
    ctx.fillRect(0, h * 0.5, w, h * 0.16);
    ctx.fillStyle = "rgba(11,13,17,0.95)";
    ctx.fillRect(0, h * 0.66, w, h * 0.34);
  }
  const navH = L.phone ? 64 : 72;
  const g2 = ctx.createLinearGradient(0, 0, 0, navH + 56);
  g2.addColorStop(0, "rgba(11,13,17,0.97)");
  g2.addColorStop(navH / (navH + 56), "rgba(11,13,17,0.9)");
  g2.addColorStop(1, "rgba(11,13,17,0)");
  ctx.fillStyle = g2;
  ctx.fillRect(0, 0, w, navH + 56);

  // wall size readout above the wall's book bar
  if (!L.phone) {
    const left = Math.round(412 - 96 * sstep(BAR_T[9]!, BAR_T[12]! - 0.15, t));
    ctx.font = font(600, 11);
    const s = left + " BTC";
    const lw = DL.measureNum(ctx, s) + 12;
    const ly = L.y(WALL) - 12 - 18;
    DL.rrect(ctx, bx0 - 2, ly, lw, 18, 4);
    ctx.fillStyle = "rgba(11,13,17,0.92)";
    ctx.fill();
    ctx.strokeStyle = rgba(COL.gold, 0.4);
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = rgba(COL.gold, 1);
    ctx.textBaseline = "middle";
    DL.numText(ctx, s, bx0 + 4, ly + 9.5, "left");
  }
  const la = sstep(6.6, 7.3, t);
  if (la > 0 && touch) heroLabel(ctx, L, touch, la);
  DL.demoTag(ctx, L.phone ? 16 : L.plotR - 6, L.phone ? h * 0.545 : h - 40, !L.phone);
}

function heroLabel(ctx: Ctx, L: HeroLayout, touch: Touch, a: number) {
  const ax = touch.x,
    ay = touch.y;
  const ringR = touch.r + (L.phone ? 2.5 : 3);
  ctx.save();
  ctx.globalAlpha = a;
  ctx.beginPath();
  ctx.arc(ax, ay, ringR, 0, Math.PI * 2);
  ctx.strokeStyle = rgba(COL.gold, 0.95);
  ctx.lineWidth = 1.25;
  ctx.stroke();
  const lines: [string, number, number, string][] = L.phone
    ? [
        ["Sell wall at 64,500 held", 600, 12.5, COL.text],
        ["96 of 412 BTC bought, then price turned", 400, 11, COL.muted],
      ]
    : [
        ["Sell wall at 64,500 held", 600, 14, COL.text],
        ["Buyers took 96 of its 412 BTC.", 400, 12.5, COL.soft],
        ["Then price turned down.", 400, 12.5, COL.soft],
      ];
  let bw = 0;
  for (const [s, wt, px] of lines) {
    ctx.font = font(wt!, px);
    bw = Math.max(bw, ctx.measureText(s!).width);
  }
  const pad = L.phone ? 10 : 14;
  bw += pad * 2;
  const lh = L.phone ? 16 : 19;
  const bh = pad * 2 + lines.length * lh - 4;
  const lift = L.phone ? 30 : 44;
  let bx = Math.min(ax - bw + (L.phone ? 70 : 44), L.nowX - bw + (L.phone ? 20 : 30));
  bx = Math.max(bx, 12);
  const by = ay - lift - bh;
  ctx.strokeStyle = rgba(COL.gold, 0.7);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(ax, ay - ringR);
  ctx.lineTo(ax, by + bh);
  ctx.stroke();
  DL.rrect(ctx, bx, by + (1 - a) * 6, bw, bh, 8);
  ctx.fillStyle = "rgba(11,13,17,0.95)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.1)";
  ctx.stroke();
  ctx.textBaseline = "top";
  let yy = by + pad + (1 - a) * 6;
  for (const [s, wt, px, c] of lines) {
    ctx.font = font(wt!, px);
    ctx.fillStyle = c;
    if (s!.endsWith(" held")) {
      const head = s!.slice(0, -5);
      ctx.fillText(head, bx + pad, yy);
      ctx.fillStyle = rgba(COL.gold, 1);
      ctx.fillText(" held", bx + pad + ctx.measureText(head).width, yy);
    } else ctx.fillText(s!, bx + pad, yy + 1);
    yy += lh;
  }
  ctx.restore();
}

export const hero = { build: buildHero, draw: drawHero, END: HERO_END, REST: HERO_REST };
