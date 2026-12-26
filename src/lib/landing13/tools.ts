/* DepthLens landing — the terminal's tools, drawn after their real components (src/components, src/lib).
   Every chart is a pure function of (w, h, t): build(w, h) -> model, draw(ctx, w, h, t, model, dpr).
   Demo data only, seeded, so every frame is the same everywhere.
   Typed port of the approved v13 preview; frames are pixel-identical to it (checked at every figure size, dpr 1 and 2). */
import * as DL from "./kit";
import * as H from "./heat";
import { hero } from "./hero";
const { clamp, lerp, sstep, rgba, font, C } = DL;
const UP = C.up,
  DOWN = C.down;
const GRID = "rgba(255,255,255,0.06)";
const AXIS = "#a3a3a3";
const BORDER = "#2a2a2a";
const PANEL = "#0d0d0d";
const TXT = "#ffffff";
const BASE_SEC = 13 * 3600 + 20 * 60; // demo clock for time labels

import type { Bar, GenOpts, LegendPart, OHLC } from "./kit";
import type { Ctx, Scale } from "./types";

interface MarketOpts extends Omit<GenOpts, "seed"> {
  dur: number;
  n0: number;
  tf: number;
}
/** seeded bars plus their clock: bar duration on screen (s), first live bar, timeframe (s) */
interface Market {
  bars: Bar[];
  dur: number;
  n0: number;
  tf: number;
}
type Now = ReturnType<typeof now>;
/** one visible candle: bar index, centre x, bar (the forming one for the newest) */
interface Item {
  i: number;
  x: number;
  b: Bar;
}

/* ---------------- shared: a seeded market and a lightweight-charts-like candle pane ---------------- */
function market(seed: number, o: MarketOpts): Market {
  const bars = DL.genBars({
    seed,
    n: o.n,
    p0: o.p0,
    vol: o.vol,
    volBase: o.volBase,
    drift: o.drift,
    tick: o.tick || 0.1,
  });
  return { bars, dur: o.dur, n0: o.n0, tf: o.tf };
}
function now(Mk: Market, t: number) {
  const c = DL.clock(t, Mk.n0, Mk.dur, Mk.bars.length);
  return {
    k: c.k,
    u: c.u,
    since: c.since,
    forming: DL.formingBar(Mk.bars[c.k]!, Math.max(0.02, c.u), c.k * 7 + 3),
  };
}
const barOf = (Mk: Market, S: Now, i: number): Bar => (i === S.k ? S.forming : Mk.bars[i]!);
/** visible bar list right-to-left with x positions; rightOffset in bars like lightweight-charts */
function visible(
  Mk: Market,
  S: Now,
  plotR: number,
  sp: number,
  rightOffset: number,
  x0?: number,
): Item[] {
  const out: Item[] = [];
  for (let i = S.k; i >= 0; i--) {
    const x = plotR - (rightOffset + 0.5 + (S.k - i)) * sp;
    if (x < (x0 || 0) - sp) break;
    out.push({ i, x, b: barOf(Mk, S, i) });
  }
  return out.reverse();
}
function range(list: readonly Item[]): [number, number];
function range<T>(list: readonly T[], f: (it: T) => readonly number[]): [number, number];
function range<T>(list: readonly T[], f?: (it: T) => readonly number[]): [number, number] {
  let lo = Infinity,
    hi = -Infinity;
  for (const it of list) {
    const a = f ? f(it) : [(it as Item).b.l, (it as Item).b.h];
    if (a[0]! < lo) lo = a[0]!;
    if (a[1]! > hi) hi = a[1]!;
  }
  return [lo, hi];
}
function scaleY(lo: number, hi: number, top: number, bottom: number, mTop: number, mBot: number) {
  const span = Math.max(1e-9, hi - lo);
  const t0 = top + (bottom - top) * (mTop === undefined ? 0.1 : mTop);
  const b0 = bottom - (bottom - top) * (mBot === undefined ? 0.1 : mBot);
  const k = (b0 - t0) / span;
  const y = (p: number) => b0 - (p - lo) * k;
  y.p = (yy: number) => lo + (b0 - yy) / k;
  return y;
}
function grid(
  ctx: Ctx,
  y: Scale,
  x0: number,
  plotR: number,
  axR: number,
  top: number,
  bottom: number,
  px: number,
  fmt: (p: number) => string,
  avoid: readonly number[] | null,
  target?: number,
) {
  const pTop = y.p(top),
    pBot = y.p(bottom);
  const step = DL.niceStep(pTop - pBot, target || Math.max(3, Math.round((bottom - top) / 52)));
  ctx.font = font(400, px || 11);
  ctx.textBaseline = "middle";
  for (let p = Math.ceil(pBot / step) * step; p <= pTop; p += step) {
    const yy = Math.round(y(p)) + 0.5;
    if (yy < top + 6 || yy > bottom - 6) continue;
    ctx.fillStyle = GRID;
    ctx.fillRect(x0, yy - 0.5, plotR - x0, 1);
    if (avoid && avoid.some((a) => Math.abs(a - yy) < 13)) continue;
    ctx.fillStyle = AXIS;
    DL.numText(ctx, fmt(p), axR, yy, "right");
  }
}
function vgrid(
  ctx: Ctx,
  list: readonly Item[],
  Mk: Market,
  top: number,
  bottom: number,
  every: number,
) {
  ctx.fillStyle = GRID;
  for (const it of list)
    if (it.i % every === 0) ctx.fillRect(Math.round(it.x) + 0.5, top, 1, bottom - top);
}
function timeAxis(
  ctx: Ctx,
  list: readonly Item[],
  Mk: Market,
  y: number,
  x0: number,
  plotR: number,
  every: number,
  px: number,
) {
  ctx.font = font(400, px || 11);
  ctx.textBaseline = "middle";
  ctx.fillStyle = AXIS;
  let lastX = -1e9;
  for (const it of list) {
    const mark =
      Mk.tf >= 3600
        ? (BASE_SEC + it.i * Mk.tf) % 86400 < Mk.tf
        : (BASE_SEC + it.i * Mk.tf) % (every * Mk.tf) < Mk.tf;
    if (!mark || it.x < x0 + 22 || it.x > plotR - 22 || it.x - lastX < 56) continue;
    lastX = it.x;
    DL.numText(
      ctx,
      Mk.tf >= 3600 ? dayLabel(BASE_SEC + it.i * Mk.tf) : DL.hhmm(BASE_SEC + it.i * Mk.tf),
      it.x,
      y,
      "center",
    );
  }
}
// day labels for hourly charts: the newest loaded day reads as Dec 23
function dayLabel(sec: number) {
  const d = Math.floor(sec / 86400) - Math.floor((BASE_SEC + 1480 * 3600) / 86400) + 23;
  return d > 31 ? "Jan " + (d - 31) : d < 1 ? "Nov " + (30 + d) : "Dec " + d;
}
/** last price: dotted line across the pane, label on the scale */
function lastPrice(
  ctx: Ctx,
  y: (p: number) => number,
  p: number,
  up: boolean,
  x0: number,
  plotR: number,
  w: number,
  px: number,
  txt?: string,
) {
  const yy = Math.round(y(p)) + 0.5;
  const col = rgba(up ? UP : DOWN);
  ctx.fillStyle = rgba(up ? UP : DOWN, 0.6);
  for (let x = x0; x < plotR; x += 4) ctx.fillRect(x, yy - 0.5, 2, 1);
  DL.axisTag(ctx, plotR + 1, yy, w - plotR - 2, txt || DL.fmtPrice(p, 1), col, "#fff", px || 11);
  return yy;
}
function paneLine(ctx: Ctx, x0: number, x1: number, y: number) {
  ctx.fillStyle = BORDER;
  ctx.fillRect(x0, Math.round(y), x1 - x0, 1);
}
function legendText(ctx: Ctx, x: number, y: number, parts: LegendPart[], px: number) {
  ctx.save();
  const wt = DL.legend(ctx, x, y, parts, px);
  ctx.restore();
  return wt;
}
function frameBg(ctx: Ctx, w: number, h: number) {
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, h);
}
/** terminal card: header in uppercase small caps, rows; returns inner y */
function card(ctx: Ctx, x: number, y: number, w: number, hh: number, title: string) {
  ctx.fillStyle = "rgba(13,13,13,0.92)";
  DL.rrect(ctx, x, y, w, hh, 6);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.1)";
  ctx.lineWidth = 1;
  DL.rrect(ctx, x + 0.5, y + 0.5, w - 1, hh - 1, 6);
  ctx.stroke();
  ctx.font = font(500, 10);
  ctx.fillStyle = AXIS;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  spaced(ctx, title.toUpperCase(), x + 12, y + 15, 0.9);
  // close button (x)
  ctx.strokeStyle = "rgba(163,163,163,0.7)";
  ctx.beginPath();
  ctx.moveTo(x + w - 18, y + 11);
  ctx.lineTo(x + w - 11, y + 18);
  ctx.moveTo(x + w - 11, y + 11);
  ctx.lineTo(x + w - 18, y + 18);
  ctx.stroke();
  ctx.fillStyle = "rgba(255,255,255,0.08)";
  ctx.fillRect(x + 1, y + 29, w - 2, 1);
  return y + 30;
}
function spaced(ctx: Ctx, s: string, x: number, y: number, sp: number) {
  let cx = x;
  for (const ch of s) {
    ctx.fillText(ch, cx, y);
    cx += ctx.measureText(ch).width + sp;
  }
  return cx - x;
}
function rowKV(ctx: Ctx, x: number, y: number, w: number, k: string, v: string, vc?: string) {
  ctx.font = font(400, 11.5);
  ctx.fillStyle = AXIS;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(k, x, y);
  ctx.font = font(500, 11.5);
  ctx.fillStyle = vc || TXT;
  DL.numText(ctx, v, x + w, y, "right");
}
const isPhone = (w: number) => w < 640;

/* =================================================================================
   VOLUME PROFILE — components/VolumeProfile.tsx, lib/volume-profile.ts, ProfilePrimitive
   Visible range, ~60 rows, each row split buy (green) / sell (red), value area 70 %,
   POC row outlined, POC solid line, VAH / VAL dashed, labels on the price scale.
   ================================================================================= */
function buildVP(w: number, h: number) {
  const Mk = market(11, {
    n: 900,
    p0: 64180,
    vol: 22,
    volBase: 38,
    dur: 2.2,
    n0: 400,
    tf: 60,
    drift: (i: number, p: number) => (64200 - p) * 0.004 + 3 * Math.sin(i / 37),
  });
  return { Mk, phone: isPhone(w) };
}
function profileOf(list: readonly Item[], rowsN: number) {
  const [lo, hi] = range(list);
  const step = (hi! - lo!) / rowsN;
  const rows: {
    low: number;
    high: number;
    buy: number;
    sell: number;
    volume: number;
    inArea?: boolean;
  }[] = [];
  for (let r = 0; r < rowsN; r++)
    rows.push({ low: lo! + r * step, high: lo! + (r + 1) * step, buy: 0, sell: 0, volume: 0 });
  for (const it of list) {
    const b = it.b;
    const span = Math.max(1e-9, b.h - b.l);
    const usd = (b.o + b.c) / 2;
    const r0 = clamp(Math.floor((b.l - lo!) / step), 0, rowsN - 1),
      r1 = clamp(Math.floor((b.h - lo!) / step), 0, rowsN - 1);
    for (let r = r0; r <= r1; r++) {
      const a = Math.max(rows[r]!.low, b.l),
        z = Math.min(rows[r]!.high, b.h);
      const f = span < 1e-6 ? 1 : Math.max(0, z - a) / span;
      const bv = b.tb * usd * f,
        sv = (b.v - b.tb) * usd * f;
      rows[r]!.buy += bv;
      rows[r]!.sell += sv;
      rows[r]!.volume += bv + sv;
    }
  }
  let poc = 0;
  for (let r = 1; r < rowsN; r++) if (rows[r]!.volume > rows[poc]!.volume) poc = r;
  const total = rows.reduce((s, r) => s + r.volume, 0);
  let a = poc,
    z = poc,
    acc = rows[poc]!.volume;
  while (acc < total * 0.7 && (a > 0 || z < rowsN - 1)) {
    const dn = a > 0 ? rows[a - 1]!.volume : -1,
      up = z < rowsN - 1 ? rows[z + 1]!.volume : -1;
    if (up >= dn) acc += rows[++z]!.volume;
    else acc += rows[--a]!.volume;
  }
  for (let r = a; r <= z; r++) rows[r]!.inArea = true;
  return {
    rows,
    poc,
    val: rows[a]!.low,
    vah: rows[z]!.high,
    pocP: (rows[poc]!.low + rows[poc]!.high) / 2,
    lo,
    hi,
  };
}
/** what the chart shows at time t: pane edges, visible candles and the price scale */
function viewVP(w: number, h: number, t: number, M: ReturnType<typeof buildVP>) {
  const ph = M.phone;
  const axW = ph ? 62 : 74,
    plotR = w - axW,
    top = 0,
    bottom = h - 26;
  const sp = ph ? 5 : 8;
  const S = now(M.Mk, t);
  // right offset keeps the newest candles clear of the profile, as with a right margin in the terminal
  const list = visible(
    M.Mk,
    S,
    plotR,
    sp,
    Math.ceil((plotR * (ph ? 0.22 : 0.2)) / sp) + (ph ? 7 : 3),
  );
  const [lo, hi] = range(list);
  const y = scaleY(lo!, hi!, top + 34, bottom, 0.06, 0.06);
  return { ph, axW, plotR, top, bottom, sp, S, list, y };
}
/** the price under the cursor, or null outside the candle pane */
function priceVP(w: number, h: number, t: number, M: ReturnType<typeof buildVP>, yy: number) {
  const { y, top, bottom } = viewVP(w, h, t, M);
  return yy < top || yy > bottom ? null : DL.fmtPrice(y.p(yy), 1);
}
function drawVP(ctx: Ctx, w: number, h: number, t: number, M: ReturnType<typeof buildVP>) {
  frameBg(ctx, w, h);
  const { ph, axW, plotR, top, bottom, sp, S, list, y } = viewVP(w, h, t, M);
  const prof = profileOf(list, 60);
  const last = S.forming;
  const tags = [y(last.c), y(prof.pocP), y(prof.vah), y(prof.val)];
  grid(ctx, y, 0, plotR, w - 8, top, bottom, ph ? 10.5 : 11, (p) => DL.fmtPrice(p, 1), tags);
  vgrid(ctx, list, M.Mk, top, bottom, 15);
  // value-area band, then the histogram from the right edge
  const width = plotR * (ph ? 0.22 : 0.2);
  const peak = Math.max(...prof.rows.map((r) => r.volume));
  ctx.globalAlpha = 0.08;
  ctx.fillStyle = rgba(C.va);
  ctx.fillRect(plotR - width, y(prof.vah), width, y(prof.val) - y(prof.vah));
  ctx.globalAlpha = 1;
  // candles under the profile
  const bw = Math.max(1, Math.round(sp * 0.8) - (sp * 0.8 >= 4 ? 1 : 0));
  for (const it of list) DL.candle(ctx, it.x, bw, it.b, y);
  for (let r = 0; r < prof.rows.length; r++) {
    const row = prof.rows[r];
    const a = y(row!.high),
      hh = Math.max(1, y(row!.low) - a - 1);
    const bar = (width * row!.volume) / peak;
    const x = plotR - bar;
    const isPoc = r === prof.poc;
    ctx.globalAlpha = isPoc || row!.inArea ? 1 : 0.45;
    const buy = row!.volume ? (bar * row!.buy) / row!.volume : 0;
    ctx.fillStyle = rgba(UP);
    ctx.fillRect(x, a, buy, hh);
    ctx.fillStyle = rgba(DOWN);
    ctx.fillRect(x + buy, a, bar - buy, hh);
    if (isPoc) {
      ctx.globalAlpha = 1;
      ctx.strokeStyle = rgba(C.poc);
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, a + 0.5, Math.max(0, bar - 1), Math.max(0, hh - 1));
    }
  }
  ctx.globalAlpha = 1;
  // price lines: POC solid, VAH / VAL dashed, with axis labels and titles
  const pl = (p: number, col: string, dashed: boolean, title: string) => {
    const yy = Math.round(y(p)) + 0.5;
    ctx.strokeStyle = col;
    ctx.lineWidth = 1;
    ctx.setLineDash(dashed ? [4, 4] : []);
    ctx.beginPath();
    ctx.moveTo(0, yy);
    ctx.lineTo(plotR, yy);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = font(500, 10.5);
    ctx.fillStyle = col;
    ctx.textAlign = "right";
    ctx.textBaseline = "bottom";
    ctx.fillText(title, plotR - width - 6, yy - 2);
    ctx.textAlign = "left";
    return yy;
  };
  pl(prof.vah, AXIS, true, "VAH");
  pl(prof.val, AXIS, true, "VAL");
  pl(prof.pocP, rgba(C.poc), false, "POC");
  const up = last.c >= last.o;
  // labels on the scale; the last price label wins over the others
  const lab = (p: number, bg: string, fg: string) =>
    DL.axisTag(
      ctx,
      plotR + 1,
      Math.round(y(p)) + 0.5,
      axW - 2,
      DL.fmtPrice(p, 1),
      bg,
      fg,
      ph ? 10.5 : 11,
    );
  const ly = y(last.c);
  for (const [p, bg, fg] of [
    [prof.vah, "#3a3a3a", "#fff"],
    [prof.val, "#3a3a3a", "#fff"],
    [prof.pocP, rgba(C.poc), "#000"],
  ] as [number, string, string][])
    if (Math.abs(y(p!) - ly) > 16) lab(p!, bg, fg);
  lastPrice(ctx, y, last.c, up, 0, plotR, w, ph ? 10.5 : 11);
  paneLine(ctx, 0, w, bottom);
  timeAxis(ctx, list, M.Mk, bottom + 13, 0, plotR, ph ? 30 : 15, ph ? 10.5 : 11);
  // legend: symbol line + the tool's note
  legendText(
    ctx,
    10,
    14,
    [
      ["BTCUSDT · 1m  ", TXT, 500],
      ["O ", AXIS],
      [DL.fmtPrice(last.o, 1) + " ", rgba(up ? UP : DOWN)],
      ["C ", AXIS],
      [DL.fmtPrice(last.c, 1), rgba(up ? UP : DOWN)],
    ],
    ph ? 10.5 : 11.5,
  );
  legendText(ctx, 10, 32, [["VPVR · Visible · 60 rows", AXIS]], ph ? 10.5 : 11);
  DL.demoTag(ctx, plotR - 6, ph ? 24 : 8, true, "rgba(0,0,0,0.75)");
}

/* =================================================================================
   HEATMAP card — heat13 engine + Wall lines + Time & Sales panel (HeatmapPro.tsx)
   ================================================================================= */
function heatGeom(w: number, h: number) {
  const ph = isPhone(w);
  if (ph) {
    const hh = Math.round(h * 0.6);
    return { ph, hw: w, hh, tape: { x: 0, y: hh, w, h: h - hh } };
  }
  return { ph, hw: w - 224, hh: h, tape: { x: w - 224, y: 0, w: 224, h } };
}
function buildHeat(w: number, h: number) {
  const g = heatGeom(w, h);
  return { g, M: H.build(g.hw, g.hh) };
}
function drawHeat(
  ctx: Ctx,
  w: number,
  h: number,
  t: number,
  X: ReturnType<typeof buildHeat>,
  dpr?: number,
) {
  const g = X.g;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, g.hw, g.hh);
  ctx.clip();
  H.draw(ctx, g.hw, g.hh, t, X.M, dpr, { walls: true, story: false });
  ctx.restore();
  H.drawTape(ctx, g.tape.x, g.tape.y, g.tape.w, g.tape.h, t, X.M, { phone: g.ph });
  ctx.fillStyle = BORDER;
  if (g.ph) ctx.fillRect(0, g.hh, w, 1);
  else ctx.fillRect(g.tape.x, 0, 1, h);
}

/* =================================================================================
   DOM LADDER — components/DomLadder.tsx, lib/dom-ladder.ts
   Bid size | Price | Ask size, $10 rows, size bars from the outer edges, wall rows outlined
   with WALL, best rows outlined in their side colour, middle row with last price and spread,
   a white flash when a size changes by more than half. Redrawn every 100 ms.
   ================================================================================= */
const DOM_STEP = 10;
function buildDom(w: number, h: number) {
  const Mk = market(23, {
    n: 2600,
    p0: 64320,
    vol: 9,
    volBase: 20,
    dur: 1.4,
    n0: 200,
    tf: 60,
    drift: (i: number, p: number) => (64320 - p) * 0.01 + 4 * Math.sin(i / 23),
  });
  return { Mk, phone: isPhone(w) };
}
// resting USDT at a $10 level: a few walls that live for a while, the rest changes every few tenths of a second
function domSize(level: number, side: number, tick: number, mid: number) {
  const d = Math.abs(level - mid) / DOM_STEP;
  const L = Math.round(level / DOM_STEP);
  const base = 45000 + 120000 * Math.exp(-d / 9) + 25000 * DL.hash(L * 3 + 1);
  // slow drift: each level moves between random states on its own phase, so changes never line up
  const ph = DL.hash(L * 11 + side) * 18;
  const st = (tick + ph) / 18,
    s0 = Math.floor(st);
  const sv = lerp(
    DL.hash(L * 7 + s0 * 131 + side * 5),
    DL.hash(L * 7 + (s0 + 1) * 131 + side * 5),
    sstep(0.7, 1, st - s0),
  );
  const v = base * (0.35 + 1.3 * sv);
  // fast changes: a few levels jump (these flash), more move a little
  const f = DL.hash(L * 13 + tick * 977 + side);
  const fast =
    f < 0.02
      ? 0.3 + 2.2 * DL.hash(L * 17 + tick * 31)
      : f < 0.3
        ? 0.88 + 0.24 * DL.hash(L * 19 + tick * 37)
        : 1;
  // walls: a level holds a big order for a while, on its own phase
  const wp = DL.hash(L * 23 + side * 3) * 120;
  const ws = Math.floor((tick + wp) / 120);
  const isWall = DL.hash(L * 29 + ws * 53 + (side > 0 ? 3 : 7)) > 0.92 && d > 2 && d < 22;
  return v * fast * (isWall ? 3.2 + 1.5 * DL.hash(L + ws) : 1);
}
function drawDom(ctx: Ctx, w: number, h: number, t: number, M: ReturnType<typeof buildDom>) {
  const ph = M.phone;
  ctx.fillStyle = PANEL;
  ctx.fillRect(0, 0, w, h);
  const tick = Math.floor(t * 10); // 100 ms redraw
  const tq = tick / 10;
  const S = now(M.Mk, tq);
  const last = S.forming.c;
  const mid = Math.round(last * 10) / 10;
  const center = Math.floor(last / DOM_STEP) * DOM_STEP; // the row that holds last price
  // header: status dot, source, DEMO DATA, DOM
  const pad = 10;
  ctx.textBaseline = "middle";
  ctx.fillStyle = rgba(UP);
  ctx.beginPath();
  ctx.arc(pad + 3, 16, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.font = font(500, 11);
  ctx.fillStyle = TXT;
  ctx.textAlign = "left";
  ctx.fillText("Demo", pad + 12, 16.5);
  const dw = ctx.measureText("Demo").width;
  ctx.font = font(600, 9);
  const tg = "DEMO DATA";
  const tgw = ctx.measureText(tg).width + 10;
  ctx.fillStyle = "rgba(243,176,29,0.15)";
  DL.rrect(ctx, pad + 18 + dw, 9, tgw, 15, 3);
  ctx.fill();
  ctx.fillStyle = rgba(C.warning);
  ctx.fillText(tg, pad + 23 + dw, 16.5);
  ctx.font = font(600, 11);
  ctx.fillStyle = AXIS;
  ctx.textAlign = "right";
  ctx.fillText("DOM", w - pad, 16.5);
  // second line: Bid x | Mid x | Ask x
  const rowsHalf = Math.max(6, Math.floor((h - 88) / (ph ? 24 : 20) / 2));
  const rowH = (h - 88) / (rowsHalf * 2 + 1);
  const bidP = center,
    askP = center + DOM_STEP;
  ctx.font = font(400, 10.5);
  ctx.textAlign = "left";
  ctx.fillStyle = AXIS;
  let cx = pad;
  const seg = (k: string, v: string, col: string) => {
    ctx.fillStyle = AXIS;
    ctx.font = font(400, 10.5);
    ctx.fillText(k, cx, 37);
    cx += ctx.measureText(k).width;
    ctx.fillStyle = col;
    ctx.font = font(500, 10.5);
    cx += DL.numText(ctx, v, cx, 37, "left") + 10;
  };
  seg("Bid ", DL.fmtPrice(bidP, 1), rgba(UP));
  seg("Mid ", DL.fmtPrice(mid, 1), TXT);
  if (w >= 330) seg("Ask ", DL.fmtPrice(askP, 1), rgba(DOWN));
  // sizes
  // asks above, the middle row (last price, spread), bids below; best bid = the row holding last price
  const levels: { p: number; side: number }[] = [];
  for (let k = rowsHalf; k >= 1; k--) levels.push({ p: center + k * DOM_STEP, side: 1 });
  levels.push({ p: last, side: 0 });
  for (let k = 0; k < rowsHalf; k++) levels.push({ p: center - k * DOM_STEP, side: -1 });
  let bidSum = 0,
    askSum = 0;
  const sizes = levels.map((L) => {
    const a = L.side > 0 ? domSize(L.p, 1, tick, last) : 0;
    const b = L.side < 0 ? domSize(L.p, -1, tick, last) : 0;
    const pa = L.side > 0 ? domSize(L.p, 1, tick - 1, last) : 0;
    const pb = L.side < 0 ? domSize(L.p, -1, tick - 1, last) : 0;
    askSum += a;
    bidSum += b;
    return { a, b, pa, pb };
  });
  // the middle row trades: show the bid at last's row only
  const imb = bidSum / Math.max(1, bidSum + askSum);
  // imbalance bar
  const iy = 50;
  ctx.fillStyle = rgba(UP, 0.7);
  ctx.fillRect(pad, iy, (w - 2 * pad) * imb, 4);
  ctx.fillStyle = rgba(DOWN, 0.7);
  ctx.fillRect(pad + (w - 2 * pad) * imb, iy, (w - 2 * pad) * (1 - imb), 4);
  ctx.font = font(500, 10);
  ctx.textAlign = "left";
  ctx.fillStyle = rgba(UP);
  DL.numText(ctx, Math.round(imb * 100) + "%", pad, iy + 14, "left");
  ctx.fillStyle = rgba(DOWN);
  DL.numText(ctx, Math.round((1 - imb) * 100) + "%", w - pad, iy + 14, "right");
  ctx.font = font(400, 10);
  ctx.fillStyle = AXIS;
  ctx.textAlign = "center";
  ctx.fillText("Order book from Demo only", w / 2, iy + 14.5);
  // ladder
  const y0 = 80;
  ctx.fillStyle = BORDER;
  ctx.fillRect(0, y0 - 6, w, 1);
  const xs = [0, 0.33, 0.67, 1].map((f) => pad + (w - 2 * pad) * f);
  const all = sizes
    .map((s) => s.a + s.b)
    .filter((v) => v > 0)
    .sort((a, b) => a - b);
  const median = all[Math.floor(all.length / 2)] || 1;
  const maxV = Math.max(...all);
  for (let i = 0; i < levels.length; i++) {
    const L = levels[i],
      s = sizes[i];
    const yy = y0 + i * rowH;
    const cy = yy + rowH / 2 + 0.5;
    const midRow = L!.side === 0;
    if (midRow) {
      ctx.fillStyle = "rgba(255,255,255,0.18)";
      ctx.fillRect(xs[0]!, yy + 1, xs[3]! - xs[0]!, rowH - 2);
    }
    // bars
    if (s!.b > 0) {
      ctx.fillStyle = rgba(UP, 0.35);
      ctx.fillRect(xs[0]!, yy + 1, (xs[1]! - xs[0]!) * (s!.b / maxV), rowH - 2);
    }
    if (s!.a > 0) {
      const len = (xs[3]! - xs[2]!) * (s!.a / maxV);
      ctx.fillStyle = rgba(DOWN, 0.35);
      ctx.fillRect(xs[3]! - len, yy + 1, len, rowH - 2);
    }
    // flash on a big change
    const chB = s!.pb > 0 && Math.abs(s!.b - s!.pb) / s!.pb > 0.5,
      chA = s!.pa > 0 && Math.abs(s!.a - s!.pa) / s!.pa > 0.5;
    if (chB || chA) {
      ctx.fillStyle = "rgba(255,255,255,0.22)";
      if (chB) ctx.fillRect(xs[0]!, yy + 1, xs[1]! - xs[0]!, rowH - 2);
      if (chA) ctx.fillRect(xs[2]!, yy + 1, xs[3]! - xs[2]!, rowH - 2);
    }
    ctx.font = font(400, ph ? 11.5 : 11.5);
    ctx.fillStyle = TXT;
    if (s!.b > 0) DL.numText(ctx, DL.compactDom(s!.b), xs[0]! + 4, cy, "left");
    if (s!.a > 0) DL.numText(ctx, DL.compactDom(s!.a), xs[3]! - 4, cy, "right");
    // price
    const isWall = s!.a + s!.b >= 3 * median;
    if (midRow) {
      const up = S.forming.c >= S.forming.o;
      ctx.font = font(700, 11.5);
      ctx.fillStyle = rgba(up ? UP : DOWN);
      DL.numText(
        ctx,
        (up ? "▲ " : "▼ ") + DL.fmtPrice(last, 1),
        (xs[1]! + xs[2]!) / 2,
        cy,
        "center",
      );
      ctx.font = font(400, 10.5);
      ctx.fillStyle = AXIS;
      DL.numText(
        ctx,
        "spread 10.0 · " + ((10 / last) * 100).toFixed(3) + "%",
        xs[3]! - 4,
        cy,
        "right",
      );
    } else {
      ctx.font = font(isWall ? 700 : 400, 11.5);
      ctx.fillStyle = rgba(L!.side > 0 ? DOWN : UP);
      const pw = DL.numText(ctx, DL.fmtPrice(L!.p, 1), (xs[1]! + xs[2]!) / 2, cy, "center");
      if (isWall) {
        ctx.font = font(700, 9);
        ctx.fillStyle = TXT;
        ctx.textAlign = "left";
        ctx.fillText("WALL", (xs[1]! + xs[2]!) / 2 + pw / 2 + 5, cy);
      }
    }
    // outlines: wall in white 1.5 px, best bid / ask 2 px in their colour
    const best =
      (L!.side > 0 && L!.p === center + DOM_STEP) || (L!.side < 0 && L!.p === center - DOM_STEP);
    if (isWall) {
      ctx.strokeStyle = "rgba(255,255,255,0.9)";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(xs[0]! + 0.75, yy + 1.75, xs[3]! - xs[0]! - 1.5, rowH - 3.5);
    } else if (best) {
      ctx.strokeStyle = rgba(L!.side > 0 ? DOWN : UP);
      ctx.lineWidth = 2;
      ctx.strokeRect(xs[0]! + 1, yy + 2, xs[3]! - xs[0]! - 2, rowH - 4);
    }
  }
}

/* =================================================================================
   FOOTPRINT + CVD + WHALE TRADES — lib/footprint-overlay.ts, components/Cvd.tsx, lib/whale-overlay.ts
   Detail zoom: auto row size (footprint-data autoRowTicks: average candle range / 12 on the
   0.1 tick grid, about 8-16 rows per candle), "bid x ask" in USDT, bar width by volume, green when
   asks lead, imbalance (300 %) rows full strength, POC row outlined, stacked imbalance bar, Δ and V
   under each candle. CVD pane underneath (Daily UTC, USDT, line). Whales as small circles in the gap
   beside the candle's cells (sized by notional), so no number is covered.
   ================================================================================= */
const FP_PRICE_TICK = 0.1;
/** lib/footprint-data.ts autoRowTicks: average range / 12 on the tick grid, at least 1 tick, at most range / 6 */
export function autoRowTicks(avgRange: number, tick: number) {
  if (!(avgRange > 0) || !(tick > 0)) return 1;
  const max = Math.max(1, Math.floor(avgRange / 6 / tick + 1e-9));
  return Math.max(1, Math.min(max, Math.round(avgRange / 12 / tick)));
}
function buildFP(w: number, h: number) {
  const ph = isPhone(w);
  const Mk = market(37, {
    n: 700,
    p0: 64260,
    vol: 45,
    volBase: 90,
    dur: 4.2,
    n0: 120,
    tf: 300,
    drift: (i: number, p: number) => (64260 - p) * 0.7 + 2 * Math.sin(i / 9),
  });
  let sumR = 0;
  for (const b of Mk.bars) sumR += b.h - b.l;
  const rowTicks = autoRowTicks(sumR / Mk.bars.length, FP_PRICE_TICK);
  const step = rowTicks * FP_PRICE_TICK;
  const rowP = (k: number) => Math.round(k * rowTicks) / 10; // row k's low price, exact on the 0.1 grid
  // levels per bar: split volume over the rows with a bell around the body, buy share leaning to direction
  const lv = Mk.bars.map((b, i) => {
    const r = DL.rng(1000 + i);
    const k0 = Math.floor(b.l / step + 1e-9),
      k1 = Math.floor(b.h / step + 1e-9);
    const out: { p: number; w: number; lean: number; f: number }[] = [];
    let tot = 0;
    for (let k = k0; k <= k1; k++) {
      const p = rowP(k);
      const mid = (b.o + b.c) / 2;
      const wgt =
        (0.35 + Math.exp(-Math.pow((p + step / 2 - mid) / (Math.abs(b.c - b.o) / 2 + 16), 2))) *
        (0.6 + 0.8 * r());
      out.push({ p, w: wgt, lean: clamp(b.tb / b.v + (r() - 0.5) * 0.5, 0.06, 0.94), f: 0 });
      tot += wgt;
    }
    // one strong imbalance now and then
    if (r() < 0.35 && out.length > 2) {
      const j = 1 + Math.floor(r() * (out.length - 2));
      out[j]!.lean = b.c >= b.o ? 0.86 : 0.14;
      if (r() < 0.4 && out[j + 1]) out[j + 1]!.lean = out[j]!.lean;
      if (r() < 0.3 && out[j - 1]) out[j - 1]!.lean = out[j]!.lean;
    }
    for (const L of out) L.f = L.w / tot;
    return out;
  });
  // whales: large trades, a few per stretch of candles
  const whales: { i: number; u: number; p: number; n: number; buy: boolean }[] = [];
  const wr = DL.rng(77);
  for (let i = 0; i < Mk.bars.length; i++) {
    if (wr() > 0.55) continue;
    const b = Mk.bars[i];
    const n = Math.min(320000, 60000 * Math.exp(Math.abs(DL.gauss(wr)) * 0.8));
    const buy = wr() < clamp(b!.tb / b!.v, 0.15, 0.85);
    whales.push({
      i,
      u: 0.2 + wr() * 0.7,
      p: b!.l + (b!.h - b!.l) * (buy ? 0.55 + wr() * 0.4 : 0.05 + wr() * 0.4),
      n,
      buy,
    });
  }
  // CVD in USDT, anchored daily (UTC): reset where the bar's time crosses 00:00
  const cvd = new Float64Array(Mk.bars.length + 1);
  let s = 0;
  for (let i = 0; i < Mk.bars.length; i++) {
    const b = Mk.bars[i];
    if ((BASE_SEC + i * Mk.tf) % 86400 < Mk.tf) s = 0;
    cvd[i] = s; // value before bar i
    s += (2 * b!.tb - b!.v) * ((b!.o + b!.c) / 2);
  }
  cvd[Mk.bars.length] = s;
  return { Mk, lv, whales, cvd, phone: ph, step, rowTicks };
}
function fpLevels(M: FPModel, i: number, b: Bar, forming: boolean, u: number) {
  const out: { p: number; bid: number; ask: number; vol: number }[] = [];
  const base = M.lv[i]!;
  const usd = (b.o + b.c) / 2;
  for (const L of base) {
    if (forming && (L.p + M.step < b.l || L.p > b.h)) continue;
    const vol = b.v * usd * L.f * (forming ? 1 / Math.max(0.05, u) : 1) * (forming ? u : 1);
    const ask = vol * L.lean,
      bid = vol - ask;
    out.push({ p: L.p, bid, ask, vol });
  }
  return out;
}
type FPModel = ReturnType<typeof buildFP>;
function drawFP(ctx: Ctx, w: number, h: number, t: number, M: FPModel) {
  frameBg(ctx, w, h);
  const ph = M.phone;
  const STEP = M.step;
  const axW = ph ? 52 : 80,
    plotR = w - axW;
  const timeH = 26;
  const cvdH = Math.max(90, Math.round((h - timeH) * (ph ? 0.25 : 0.22)));
  const bottomMain = h - timeH - cvdH;
  // bar spacing = cell + a gap on its right where that candle's whale trades sit
  // spacing stretched so whole candles fill the pane from the left edge (a cut cell would show half its numbers)
  const ro = ph ? 0.2 : 0.35,
    cellW = ph ? 72 : 100,
    minSp = ph ? 88 : 122;
  const nBars = Math.max(1, Math.floor((plotR - 6) / minSp - ro));
  const sp = (plotR - 6) / (nBars + ro),
    gapW = sp - cellW;
  const S = now(M.Mk, t);
  const list = visible(M.Mk, S, plotR, sp, ro).filter((it) => it.x - sp / 2 >= 5);
  // price scale over the visible rows (with room for Δ / V under the lowest); rows stay 18-24 px
  const [lo, hi] = range(list, (it) => [
    Math.floor(it.b.l / STEP + 1e-9) * STEP,
    (Math.floor(it.b.h / STEP + 1e-9) + 1) * STEP,
  ]);
  const top = ph ? 54 : 34,
    bot = bottomMain - 34;
  const fit = (bot - top) / Math.max(STEP, hi! - lo!);
  const k = Math.min(fit, 24 / STEP);
  const mid = (lo! + hi!) / 2,
    midY = (top + bot) / 2;
  const y = (p: number) => midY - (p - mid) * k;
  y.p = (yy: number) => mid + (midY - yy) / k;
  const rowPx = STEP * k;
  grid(
    ctx,
    y,
    0,
    plotR,
    w - 8,
    ph ? 46 : 22,
    bottomMain,
    ph ? 10.5 : 11,
    (p) => DL.fmtPrice(p, 1),
    [y(S.forming.c)],
    Math.round(bottomMain / 60),
  );
  const opacity = 0.8;
  const texts: [string, number, number][] = [];
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 22, plotR, bottomMain - 22);
  ctx.clip();
  for (const it of list) {
    const b = it.b;
    const forming = it.i === S.k;
    const left = it.x - sp / 2;
    // a level only appears once something has traded there (the forming candle starts empty)
    const levels = fpLevels(M, it.i, b, forming, S.u).filter((L) => L.vol >= 2000);
    const peak = Math.max(1, ...levels.map((L) => L.vol));
    let poc = levels[0];
    for (const L of levels) if (L.vol > poc!.vol) poc = L;
    // candle: 4 px body + wick at left + 5
    const cx = left + 5;
    const up = b.c >= b.o;
    ctx.fillStyle = rgba(up ? UP : DOWN);
    ctx.fillRect(Math.round(cx) - 0.5, y(b.h), 1, y(b.l) - y(b.h));
    ctx.fillRect(
      Math.round(cx) - 2,
      Math.min(y(b.o), y(b.c)),
      4,
      Math.max(1, Math.abs(y(b.o) - y(b.c))),
    );
    // cells
    const cl = left + 9,
      cw = cellW - 9;
    let run = 0,
      runSide = 0;
    const stacks: [number, number, number][] = [];
    for (let j = 0; j < levels.length; j++) {
      const L = levels[j];
      const yT = y(L!.p + STEP),
        yB = y(L!.p);
      const rh = yB - yT;
      const askLead = L!.ask >= L!.bid;
      const ratio = askLead ? L!.ask / Math.max(1e-9, L!.bid) : L!.bid / Math.max(1e-9, L!.ask);
      const imb = ratio >= 3;
      const bw = cw * Math.max(0.12, L!.vol / peak);
      ctx.globalAlpha = imb ? 1 : opacity * 0.6;
      ctx.fillStyle = rgba(askLead ? UP : DOWN);
      ctx.fillRect(cl, yT + 0.5, imb ? cw : bw, rh - 1);
      ctx.globalAlpha = 1;
      if (L === poc) {
        ctx.strokeStyle = rgba(C.fpOutline);
        ctx.lineWidth = 1;
        ctx.strokeRect(cl + 0.5, yT + 1, cw - 1, rh - 2);
      }
      if (imb && (run === 0 || runSide === (askLead ? 1 : -1))) {
        run++;
        runSide = askLead ? 1 : -1;
      } else {
        if (run >= 3) stacks.push([j - run, j - 1, runSide]);
        run = imb ? 1 : 0;
        runSide = imb ? (askLead ? 1 : -1) : 0;
      }
      if (rh >= 11.5)
        texts.push([
          DL.formatVolume(L!.bid) + " x " + DL.formatVolume(L!.ask),
          cl + cw / 2,
          (yT + yB) / 2 + 0.5,
        ]);
    }
    if (run >= 3) stacks.push([levels.length - run, levels.length - 1, runSide]);
    for (const [a, z, side] of stacks) {
      ctx.fillStyle = rgba(side! > 0 ? UP : DOWN);
      ctx.fillRect(
        cl + cw - 3,
        y(levels[z!]!.p + STEP),
        3,
        y(levels[a!]!.p) - y(levels[z!]!.p + STEP),
      );
    }
    // totals under the candle
    if (!levels.length) continue;
    const delta = levels.reduce((s2, L) => s2 + L.ask - L.bid, 0),
      vol = levels.reduce((s2, L) => s2 + L.vol, 0);
    const ly = y(levels.length ? levels[0]!.p : b.l);
    ctx.font = font(600, ph ? 10.5 : 11);
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = rgba(delta >= 0 ? UP : DOWN);
    DL.numText(
      ctx,
      "Δ " + (delta >= 0 ? "+" : "−") + DL.formatVolume(Math.abs(delta)),
      cl,
      ly + 9,
      "left",
    );
    ctx.fillStyle = AXIS;
    ctx.font = font(400, ph ? 10.5 : 11);
    DL.numText(ctx, "V " + DL.formatVolume(vol), cl, ly + 21, "left");
  }
  // whale trades on the visible candles
  const shown: { wh: FPModel["whales"][number]; it: Item }[] = [];
  for (const wh of M.whales) {
    if (wh.i > S.k || (wh.i === S.k && wh.u > S.u)) continue;
    const it = list.find((v) => v.i === wh.i);
    if (!it) continue;
    shown.push({ wh, it });
  }
  // small circles in the gap right of the candle's cells, at the trade price, area by notional
  // (whaleRadius halved and capped by the gap, so the circles never cover a cell number)
  let feedN = 0;
  const rMax = gapW / 2 - 1.5;
  const placed: { i: number; y: number; r: number }[] = [];
  for (const { wh, it } of shown) {
    const r = clamp(DL.whaleRadius(wh.n) * 0.5, 3.5, rMax);
    const x = it.x - sp / 2 + cellW + gapW / 2;
    let yy = clamp(y(wh.p), top + r, bot - r);
    // two trades on one candle at nearby prices: stack them instead of overlapping
    for (const q of placed)
      if (q.i === it.i && Math.abs(q.y - yy) < q.r + r + 1)
        yy = q.y + (yy >= q.y ? 1 : -1) * (q.r + r + 1);
    placed.push({ i: it.i, y: yy, r });
    DL.flatCircle(ctx, x, yy, r, wh.buy ? UP : DOWN, 0.6, 1, null);
    feedN++;
  }
  // cell numbers last, so circles never hide them
  ctx.font = font(700, rowPx >= 15 ? (ph ? 10 : 11) : 10);
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  ctx.lineWidth = 3;
  ctx.lineJoin = "round";
  const maxTW = cellW - 13;
  for (const [s2, tx, ty] of texts) {
    ctx.strokeStyle = "rgba(0,0,0,0.75)";
    ctx.strokeText(s2!, tx, ty, maxTW);
    ctx.fillStyle = TXT;
    ctx.fillText(s2!, tx, ty, maxTW);
  }
  ctx.restore();
  // last price
  lastPrice(ctx, y, S.forming.c, S.forming.c >= S.forming.o, 0, plotR, w, ph ? 10.5 : 11);
  // legends
  const f = S.forming;
  legendText(
    ctx,
    10,
    14,
    [
      ["BTCUSDT · 5m  ", TXT, 500],
      ["Footprint · Bid x Ask · " + (ph ? "" : "USDT · ") + "Row $" + STEP.toFixed(1), AXIS],
    ],
    ph ? 10.5 : 11.5,
  );
  // CVD pane
  const cTop = bottomMain,
    cBot = h - timeH;
  paneLine(ctx, 0, w, cTop);
  const pts = list.map((it) => {
    const before = M.cvd[it.i]!;
    const b = it.b;
    const val = before + (2 * b.tb - b.v) * ((b.o + b.c) / 2);
    return { x: it.x, v: val, d: (2 * b.tb - b.v) * ((b.o + b.c) / 2) };
  });
  let vlo = Math.min(...pts.map((p) => p.v)),
    vhi = Math.max(...pts.map((p) => p.v));
  if (vhi - vlo < 2e5) {
    vlo -= 1e5;
    vhi += 1e5;
  }
  const cy = scaleY(vlo, vhi, cTop + 22, cBot - 4, 0.08, 0.08);
  grid(
    ctx,
    cy,
    0,
    plotR,
    w - 8,
    cTop + 18,
    cBot,
    10.5,
    (v) => DL.formatCvd(v),
    [cy(pts[pts.length - 1]!.v)],
    3,
  );
  const zy = Math.round(clamp(cy(0), cTop - 1, cBot + 1)) + 0.5;
  // baseline series: green above 0, red below, fill fading to the baseline
  const drawSide = (above: boolean) => {
    ctx.save();
    ctx.beginPath();
    if (above) ctx.rect(0, cTop, plotR, zy - cTop);
    else ctx.rect(0, zy, plotR, cBot - zy);
    ctx.clip();
    const col = above ? UP : DOWN;
    const g = ctx.createLinearGradient(0, above ? cTop + 20 : cBot, 0, zy);
    g.addColorStop(0, rgba(col, 0.28));
    g.addColorStop(1, rgba(col, 0.02));
    ctx.beginPath();
    ctx.moveTo(pts[0]!.x, zy);
    for (const p of pts) ctx.lineTo(p.x, cy(p.v));
    ctx.lineTo(pts[pts.length - 1]!.x, zy);
    ctx.closePath();
    ctx.fillStyle = g;
    ctx.fill();
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x, cy(p.v)) : ctx.moveTo(p.x, cy(p.v))));
    ctx.strokeStyle = rgba(col);
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  };
  drawSide(true);
  drawSide(false);
  DL.dashedH(ctx, 0, plotR, zy, "rgba(163,163,163,0.45)", 4, 4, 1);
  const lastV = pts[pts.length - 1];
  DL.axisTag(
    ctx,
    plotR + 1,
    cy(lastV!.v),
    axW - 2,
    DL.formatCvd(lastV!.v),
    rgba(lastV!.v >= 0 ? UP : DOWN),
    "#fff",
    10.5,
  );
  let lx = 10;
  lx += legendText(ctx, lx, cTop + 12, [["CVD (Daily UTC · USDT) ", AXIS]], 11);
  lx += legendText(
    ctx,
    lx,
    cTop + 12,
    [[DL.formatCvd(lastV!.v), rgba(lastV!.v >= 0 ? UP : DOWN), 600]],
    11,
  );
  legendText(
    ctx,
    lx,
    cTop + 12,
    [
      ["  Δ candle ", AXIS],
      [DL.formatCvd(lastV!.d), rgba(lastV!.d >= 0 ? UP : DOWN)],
    ],
    11,
  );
  // collapsed Whale Trades feed: top right of the price pane (desktop), under the legend (phone)
  ctx.font = font(500, 11);
  const ft = "Whale Trades · " + feedN + " · DEMO DATA";
  const fw = ctx.measureText(ft).width + 22;
  const fx = ph ? 10 : plotR - fw - 8,
    fy = ph ? 26 : 6;
  ctx.fillStyle = "rgba(13,13,13,0.92)";
  DL.rrect(ctx, fx, fy, fw, 22, 4);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.1)";
  ctx.stroke();
  ctx.fillStyle = TXT;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(ft, fx + 11, fy + 11.5);
  paneLine(ctx, 0, w, h - timeH);
  timeAxis(ctx, list, M.Mk, h - 13, 0, plotR, ph ? 2 : 1, ph ? 10.5 : 11);
}

/* =================================================================================
   PRICE PRESSURE — components/PricePressure.tsx, lib/price-pressure.ts
   Per candle: activity x (0.4 body + 0.35 close location + 0.25 wick rejection), ATR 14.
   Pane 1 = cumulative pressure as candles (with wicks), pane 2 = cumulative direction balance
   (candles, no wicks). Both reset each UTC day. Verdict strip: control, attack, signal.
   ================================================================================= */
function buildPP(w: number, h: number) {
  const Mk = market(51, {
    n: 1400,
    p0: 64150,
    vol: 30,
    volBase: 60,
    dur: 1.6,
    n0: 420,
    tf: 300,
    drift: (i: number, p: number) => (64150 - p) * 0.004 + 9 * Math.sin(i / 41),
  });
  const bars = Mk.bars;
  const n = bars.length;
  // ATR 14 (Wilder), warm-up 5
  const atr = new Float64Array(n);
  let a = 0;
  for (let i = 0; i < n; i++) {
    const b = bars[i],
      pc = i ? bars[i - 1]!.c : b!.o;
    const tr = Math.max(b!.h - b!.l, Math.abs(b!.h - pc), Math.abs(b!.l - pc));
    a = i < 14 ? (a * i + tr) / (i + 1) : (a * 13 + tr) / 14;
    atr[i] = a;
  }
  return { Mk, atr, phone: isPhone(w) };
}
function scoreBar(b: OHLC, atr: number) {
  const range = b.h - b.l;
  if (!(range > 0)) return { p: 0, act: 0.25, up: 0, lo: 0 };
  const act = clamp(range / Math.max(1e-9, atr), 0.25, 3);
  const body = (b.c - b.o) / range;
  const close = (2 * b.c - b.h - b.l) / range;
  const upper = b.h - Math.max(b.o, b.c),
    lower = Math.min(b.o, b.c) - b.l;
  const wick = (lower - upper) / range;
  return {
    p: act * (0.4 * body + 0.35 * close + 0.25 * wick),
    act,
    up: upper / range,
    lo: lower / range,
  };
}
function ppSeries(M: PPModel, S: Now, from: number) {
  const out: {
    i: number;
    b: Bar;
    s: ReturnType<typeof scoreBar>;
    pc: OHLC;
    bal: { o: number; c: number };
    dir: number;
  }[] = [];
  let P = 0,
    D = 0;
  // walk back to the day's anchor
  let start = from;
  while (start > 0 && (BASE_SEC + start * M.Mk.tf) % 86400 >= M.Mk.tf) start--;
  for (let i = start; i <= S.k; i++) {
    const b = barOf(M.Mk, S, i);
    if ((BASE_SEC + i * M.Mk.tf) % 86400 < M.Mk.tf) {
      P = 0;
      D = 0;
    }
    const s = scoreBar(b, M.atr[Math.max(0, i - 1)] || b.h - b.l);
    const o = P,
      c = P + s.p;
    const pc = {
      o,
      c,
      h: Math.max(o, c) + 0.5 * s.act * s.up,
      l: Math.min(o, c) - 0.5 * s.act * s.lo,
    };
    P = c;
    const dir = b.c > b.o ? 1 : b.c < b.o ? -1 : 0;
    const bal = { o: D, c: D + dir };
    D += dir;
    if (i >= from) out.push({ i, b, s, pc, bal, dir });
  }
  return out;
}
type PPModel = ReturnType<typeof buildPP>;
function drawPP(ctx: Ctx, w: number, h: number, t: number, M: PPModel) {
  frameBg(ctx, w, h);
  const ph = M.phone;
  const axW = ph ? 56 : 74,
    plotR = w - axW;
  const stripH = ph ? 56 : 34;
  const timeH = 24;
  const sp = ph ? 5 : 7;
  const S = now(M.Mk, t);
  const list = visible(M.Mk, S, plotR, sp, ph ? 3 : 6);
  const ser = ppSeries(M, S, list[0]!.i);
  const byI = new Map(ser.map((s) => [s.i, s]));
  // panes: price | pressure | balance. Pane ratio 16 % each (min 80), on a phone only Pressure.
  const avail = h - stripH - timeH;
  const paneH = Math.max(80, Math.round(avail * (ph ? 0.3 : 0.22)));
  const nP = ph ? 1 : 2;
  const priceBot = stripH + avail - nP * paneH;
  // strip: CONTROL / ATTACK / SIGNAL from the last 20 bars
  const lastN = ser.slice(-20);
  const sumP = lastN.reduce((s, x) => s + x.s.p, 0),
    sumD = lastN.reduce((s, x) => s + x.dir, 0);
  const control = sumP > 0 && sumD > 0 ? "BUYERS" : sumP < 0 && sumD < 0 ? "SELLERS" : "MIXED";
  const lp = ser[ser.length - 1]!.s.p;
  const attack = lp > 0.25 ? "BUYERS" : lp < -0.25 ? "SELLERS" : "NONE";
  const prev = ser.slice(-6, -1);
  const priceUp = ser[ser.length - 1]!.b.c - ser[Math.max(0, ser.length - 6)]!.b.c;
  const presUp = prev.reduce((s, x) => s + x.s.p, 0);
  const signal =
    priceUp < 0 && presUp > 0.6
      ? "BULLISH ABSORPTION"
      : priceUp > 0 && presUp < -0.6
        ? "BEARISH ABSORPTION"
        : "NONE";
  const word = (s: string) =>
    s === "BUYERS" || s.startsWith("BULL")
      ? rgba(UP)
      : s === "SELLERS" || s.startsWith("BEAR")
        ? rgba(DOWN)
        : AXIS;
  ctx.fillStyle = PANEL;
  ctx.fillRect(0, 0, w, stripH);
  ctx.fillStyle = BORDER;
  ctx.fillRect(0, stripH - 1, w, 1);
  ctx.textBaseline = "middle";
  let sx = 10;
  const sy = ph ? 17 : stripH / 2;
  for (const [k, v] of [
    ["CONTROL: ", control],
    ["ATTACK: ", attack],
    ["SIGNAL: ", signal],
  ] as [string, string][]) {
    ctx.font = font(500, 10.5);
    ctx.fillStyle = AXIS;
    ctx.textAlign = "left";
    ctx.fillText(k!, sx, sy);
    sx += ctx.measureText(k!).width;
    ctx.font = font(700, 10.5);
    ctx.fillStyle = word(v!);
    ctx.fillText(v!, sx, sy);
    sx += ctx.measureText(v!).width + (ph ? 10 : 18);
  }
  // tabs
  const tabs = ph
    ? ["Pressure", "Balance", "Up", "Down", "Ratio", "Candles"]
    : ["Both", "Pressure", "Balance", "Up", "Down", "Ratio", "Candles"];
  ctx.font = font(500, 10.5);
  let tx = ph ? 10 : w - 10;
  const ty = ph ? 41 : stripH / 2;
  const tw = tabs.map((s) => ctx.measureText(s).width + 14);
  if (!ph) tx -= tw.reduce((a, b) => a + b + 4, 0);
  tabs.forEach((s, i) => {
    const active = i === 0;
    DL.rrect(ctx, tx, ty - 9, tw[i]!, 18, 3);
    ctx.fillStyle = active ? "rgba(255,255,255,0.12)" : "rgba(255,255,255,0.03)";
    ctx.fill();
    ctx.strokeStyle = active ? "rgba(255,255,255,0.35)" : "rgba(255,255,255,0.08)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = active ? TXT : AXIS;
    ctx.textAlign = "left";
    ctx.fillText(s, tx + 7, ty + 0.5);
    tx += tw[i]! + 4;
  });
  // price pane
  const [lo, hi] = range(list);
  const y = scaleY(lo!, hi!, stripH + 18, priceBot, 0.06, 0.06);
  grid(
    ctx,
    y,
    0,
    plotR,
    w - 8,
    stripH,
    priceBot,
    10.5,
    (p) => DL.fmtPrice(p, 1),
    [y(S.forming.c)],
    4,
  );
  vgrid(ctx, list, M.Mk, stripH, h - timeH, 24);
  const bw = Math.max(1, sp - 2);
  for (const it of list) DL.candle(ctx, it.x, bw, it.b, y);
  lastPrice(ctx, y, S.forming.c, S.forming.c >= S.forming.o, 0, plotR, w, 10.5);
  const lw = legendText(ctx, 10, stripH + 11, [["BTCUSDT · 5m", TXT, 500]], 11);
  DL.demoTag(ctx, 10 + lw + 10, stripH + 1, false, "rgba(0,0,0,0.75)");
  // pressure / balance panes
  const panes: [string, string, boolean][] = ph
    ? [["pc", "Cumulative Candle / Price Pressure", true]]
    : [
        ["pc", "Cumulative Candle / Price Pressure", true],
        ["bal", "Cumulative Candle-Direction Balance", false],
      ];
  panes.forEach(([key, title, wicks], pi) => {
    const top = priceBot + pi * paneH,
      bot = top + paneH;
    paneLine(ctx, 0, w, top);
    const vals = list
      .map((it) => byI.get(it.i))
      .filter((s): s is (typeof ser)[number] => Boolean(s));
    const r2 = range(vals, (s) =>
      key === "pc" ? [s.pc.l, s.pc.h] : [Math.min(s.bal.o, s.bal.c), Math.max(s.bal.o, s.bal.c)],
    );
    const yy = scaleY(r2[0]!, r2[1]!, top + 20, bot - 4, 0.06, 0.06);
    const ls0 = ser[ser.length - 1];
    grid(
      ctx,
      yy,
      0,
      plotR,
      w - 8,
      top + 14,
      bot,
      10,
      (v) => DL.formatK(v, key === "pc" ? 2 : 0),
      [yy(key === "pc" ? ls0!.pc.c : ls0!.bal.c)],
      2,
    );
    for (const it of list) {
      const s = byI.get(it.i);
      if (!s) continue;
      const c =
        key === "pc"
          ? s.pc
          : {
              o: s.bal.o,
              c: s.bal.c,
              h: Math.max(s.bal.o, s.bal.c),
              l: Math.min(s.bal.o, s.bal.c),
            };
      if (wicks) DL.candle(ctx, it.x, bw, c, yy);
      else {
        ctx.fillStyle = rgba(c.c >= c.o ? UP : DOWN);
        const a = yy(Math.max(c.o, c.c)),
          z = yy(Math.min(c.o, c.c));
        ctx.fillRect(Math.round(it.x - bw / 2), a, bw, Math.max(1, z - a));
      }
    }
    const ls = ser[ser.length - 1];
    const lv = key === "pc" ? ls!.pc.c : ls!.bal.c;
    DL.axisTag(
      ctx,
      plotR + 1,
      yy(lv),
      axW - 2,
      DL.formatK(lv, key === "pc" ? 2 : 0),
      rgba(lv >= (key === "pc" ? ls!.pc.o : ls!.bal.o) ? UP : DOWN),
      "#fff",
      10,
    );
    legendText(
      ctx,
      10,
      top + 11,
      [
        [title, TXT, 500],
        [
          "  " +
            (key === "pc"
              ? "PRESSURE C " + DL.formatK(lv, 2) + " · BAR p " + DL.formatK(ls!.s.p, 2)
              : "BALANCE " + DL.formatK(lv, 0)),
          AXIS,
        ],
      ],
      ph ? 10 : 10.5,
    );
  });
  paneLine(ctx, 0, w, h - timeH);
  timeAxis(ctx, list, M.Mk, h - 12, 0, plotR, ph ? 48 : 24, 10.5);
}

/* =================================================================================
   DERIVATIVES — Liquidations pane + bubbles (components/Liquidations.tsx), Funding Rate and
   Open Interest cards (components/DerivativesPanels.tsx). Short liquidations = forced buys (green,
   above zero), long liquidations = forced sells (red, below zero).
   ================================================================================= */
function buildDV(w: number, h: number) {
  const Mk = market(63, {
    n: 1500,
    p0: 64210,
    vol: 26,
    volBase: 55,
    dur: 2.4,
    n0: 400,
    tf: 60,
    drift: (i: number, p: number) => (64210 - p) * 0.006 + 5 * Math.sin(i / 29),
  });
  const r = DL.rng(91);
  // liquidations per bar: bursts where the bar moved hard
  const liq = Mk.bars.map((b) => {
    const mv = (b.c - b.o) / 26;
    const big = (Math.abs(mv) > 1.1 && r() < 0.6) || r() < 0.02;
    const size = () =>
      22000 + Math.pow(r(), 2.4) * 150000 * Math.min(1.6, Math.max(0.6, Math.abs(mv)));
    const longs = big && mv < 0 ? size() : r() < 0.45 ? r() * 12000 : 0;
    const shorts = big && mv > 0 ? size() : r() < 0.45 ? r() * 12000 : 0;
    return { longs, shorts, uL: 0.3 + r() * 0.5, uS: 0.3 + r() * 0.5 };
  });
  // open interest (BTC) path: drifts, rises into trends, drops on liquidations
  const oi = new Float64Array(Mk.bars.length);
  let v = 122060;
  for (let i = 0; i < Mk.bars.length; i++) {
    v +=
      DL.gauss(r) * 18 +
      (Math.abs(Mk.bars[i]!.c - Mk.bars[i]!.o) > 15 ? 22 : 0) -
      (liq[i]!.longs + liq[i]!.shorts) / 64000;
    oi[i] = v;
  }
  const funding = [0.0001, 0.000085, 0.000112, 0.000097, 0.0001, 0.000073, 0.000064, 0.000081];
  return { Mk, liq, oi, funding, phone: isPhone(w) };
}
function drawDV(ctx: Ctx, w: number, h: number, t: number, M: ReturnType<typeof buildDV>) {
  frameBg(ctx, w, h);
  const ph = M.phone;
  const axW = ph ? 62 : 74;
  const cardsW = 256;
  const chartH = ph ? Math.round(h * 0.47) : h;
  const plotR = w - axW;
  const timeH = 24;
  const liqH = Math.max(90, Math.round((chartH - timeH) * (ph ? 0.24 : 0.2)));
  const mainBot = chartH - timeH - liqH;
  const sp = ph ? 6 : 8;
  const S = now(M.Mk, t);
  // keep candles left of the cards on desktop: a larger right offset
  const rightOff = ph ? 4 : Math.ceil((cardsW + 70) / sp);
  const list = visible(M.Mk, S, plotR, sp, rightOff);
  const [lo, hi] = range(list);
  const y = scaleY(lo!, hi!, 30, mainBot, 0.08, 0.08);
  grid(
    ctx,
    y,
    0,
    plotR,
    w - 8,
    0,
    mainBot,
    ph ? 10.5 : 11,
    (p) => DL.fmtPrice(p, 1),
    [y(S.forming.c)],
    5,
  );
  vgrid(ctx, list, M.Mk, 0, chartH - timeH, 15);
  const bw = Math.max(1, sp - 2);
  for (const it of list) DL.candle(ctx, it.x, bw, it.b, y);
  // liquidation bubbles on price at the candle's time (largest per second, terminal note)
  for (const it of list) {
    const L = M.liq[it.i]!;
    const part = it.i === S.k ? S.u : 1;
    for (const [n, u, side] of [
      [L.longs, L.uL, -1],
      [L.shorts, L.uS, 1],
    ] as [number, number, number][]) {
      if (n < 20000 || (it.i === S.k && u > S.u)) continue;
      const r = DL.liqRadius(n * (it.i === S.k ? 1 : 1));
      const p = side < 0 ? it.b.l + (it.b.h - it.b.l) * 0.15 : it.b.h - (it.b.h - it.b.l) * 0.15;
      DL.flatCircle(
        ctx,
        it.x,
        y(p),
        r,
        side < 0 ? DOWN : UP,
        0.45,
        0.9,
        r >= 14 ? DL.formatLiq(n) : null,
      );
    }
    void part;
  }
  lastPrice(ctx, y, S.forming.c, S.forming.c >= S.forming.o, 0, plotR, w, ph ? 10.5 : 11);
  legendText(ctx, 10, 14, [["BTCUSDT · 1m", TXT, 500]], ph ? 10.5 : 11.5);
  // liquidations pane: shorts up (green), longs down (red), dashed zero
  const lt = mainBot,
    lb = chartH - timeH;
  paneLine(ctx, 0, w, lt);
  const vals = list.map((it) => {
    const L = M.liq[it.i]!;
    const f = it.i === S.k ? (S.u > L.uS ? 1 : 0) : 1,
      g = it.i === S.k ? (S.u > L.uL ? 1 : 0) : 1;
    return { x: it.x, s: L.shorts * f, l: L.longs * g };
  });
  const vmax = Math.max(20000, ...vals.map((v) => Math.max(v.s, v.l)));
  const ly = scaleY(-vmax, vmax, lt + 20, lb - 2, 0.04, 0.04);
  const zy = Math.round(ly(0)) + 0.5;
  DL.dashedH(ctx, 0, plotR, zy, "rgba(163,163,163,0.45)", 4, 4, 1);
  for (const v of vals) {
    if (v.s > 0) {
      ctx.fillStyle = rgba(UP, 0.85);
      ctx.fillRect(Math.round(v.x - bw / 2), ly(v.s), bw, zy - ly(v.s));
    }
    if (v.l > 0) {
      ctx.fillStyle = rgba(DOWN, 0.85);
      ctx.fillRect(Math.round(v.x - bw / 2), zy, bw, ly(-v.l) - zy);
    }
  }
  ctx.font = font(400, 10);
  ctx.fillStyle = AXIS;
  ctx.textBaseline = "middle";
  DL.numText(ctx, DL.formatLiq(vmax * 0.8), w - 8, ly(vmax * 0.8), "right");
  DL.numText(ctx, DL.formatLiq(-vmax * 0.8), w - 8, ly(-vmax * 0.8), "right");
  const sumL = vals.reduce((s, v) => s + v.l, 0),
    sumS = vals.reduce((s, v) => s + v.s, 0);
  legendText(
    ctx,
    10,
    lt + 11,
    [
      ["Liquidations (USDT)   ", TXT, 500],
      ["Long ", AXIS],
      [DL.formatLiq(sumL) + "   ", rgba(DOWN)],
      ["Short ", AXIS],
      [DL.formatLiq(sumS) + "   ", rgba(UP)],
      ["Net ", AXIS],
      [DL.formatLiq(sumS - sumL), rgba(sumS - sumL >= 0 ? UP : DOWN)],
    ],
    ph ? 10 : 11,
  );
  paneLine(ctx, 0, w, lb);
  timeAxis(ctx, list, M.Mk, lb + 12, 0, plotR, ph ? 30 : 15, 10.5);
  // cards: right-16 top-10 w-64 on desktop; under the chart on a phone
  const cx = ph ? 8 : w - 16 - cardsW - axW + 8,
    cw = ph ? w - 16 : cardsW;
  let cy = ph ? chartH + 10 : 10;
  // Funding Rate card
  const secNow = BASE_SEC + S.k * M.Mk.tf + S.since * (M.Mk.tf / M.Mk.dur);
  const next = Math.ceil((secNow + 1) / 28800) * 28800;
  const rate = 0.0001 + 0.000012 * Math.sin(S.k / 40) + 0.000004 * Math.sin(t * 0.7);
  const mark = S.forming.c,
    index = mark - 3.2 - 1.4 * Math.sin(S.k / 13);
  const fH = ph ? 170 : 324;
  let iy = card(ctx, cx, cy, cw, fH, "Funding Rate");
  ctx.font = font(600, 22);
  ctx.fillStyle = rgba(rate >= 0 ? UP : DOWN);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  DL.numText(ctx, DL.formatRate(rate), cx + 12, iy + 22, "left");
  ctx.font = font(400, 11);
  ctx.fillStyle = AXIS;
  ctx.fillText(rate >= 0 ? "Longs pay shorts" : "Shorts pay longs", cx + 12, iy + 44);
  iy += 66;
  const kv: [string, string][] = [
    ["Next funding", DL.countdown((next - secNow) * 1000)],
    ["Mark price", DL.fmtPrice(mark, 1)],
    ["Index price", DL.fmtPrice(index, 1)],
    [
      "Premium",
      (mark - index >= 0 ? "+" : "−") +
        Math.abs(mark - index).toFixed(1) +
        " (" +
        (mark - index >= 0 ? "+" : "−") +
        Math.abs(((mark - index) / index) * 100).toFixed(4) +
        "%)",
    ],
  ];
  for (const [k, v] of kv) {
    rowKV(ctx, cx + 12, iy, cw - 24, k!, v);
    iy += 19;
  }
  if (!ph) {
    iy += 4;
    ctx.font = font(500, 9.5);
    ctx.fillStyle = AXIS;
    ctx.textAlign = "left";
    spaced(ctx, "LAST 8 PERIODS", cx + 12, iy, 0.8);
    iy += 16;
    for (let n = 0; n < 8; n++) {
      const rr = M.funding[n]!;
      const day = 23 - Math.floor((n + 1) / 3);
      const hrs = [16, 8, 0][(n + 1) % 3];
      ctx.font = font(400, 10.5);
      ctx.fillStyle = AXIS;
      ctx.textAlign = "left";
      DL.numText(
        ctx,
        "2026-12-" + day + " " + String(hrs).padStart(2, "0") + ":00 UTC",
        cx + 12,
        iy,
        "left",
      );
      ctx.fillStyle = rgba(rr >= 0 ? UP : DOWN);
      DL.numText(ctx, DL.formatRate(rr), cx + cw - 12, iy, "right");
      iy += 15;
    }
  }
  // Open Interest card
  cy += fH + 8;
  const oH = ph ? h - cy - 8 : 192;
  iy = card(ctx, cx, cy, cw, oH, "Open Interest");
  const oiNow = M.oi[S.k - 1]! + (M.oi[S.k]! - M.oi[S.k - 1]!) * S.u;
  const oiUsd = oiNow * mark;
  ctx.font = font(600, 22);
  ctx.fillStyle = TXT;
  ctx.textAlign = "left";
  DL.numText(ctx, DL.compactUsd(oiUsd), cx + 12, iy + 22, "left");
  ctx.font = font(400, 11);
  ctx.fillStyle = AXIS;
  DL.numText(ctx, DL.compactNum(oiNow) + " BTC", cx + 12, iy + 44, "left");
  iy += 60;
  const ch = (back: number) => {
    const a = M.oi[Math.max(0, S.k - back)]!;
    return ((oiNow - a) / a) * 100;
  };
  for (const [k, v] of [
    ["1h change", ch(60)],
    ["24h change", ch(1440 > S.k ? S.k : 1440)],
  ] as [string, number][]) {
    rowKV(
      ctx,
      cx + 12,
      iy,
      cw - 24,
      k!,
      (v! >= 0 ? "+" : "−") + Math.abs(v!).toFixed(2) + "%",
      rgba(v! >= 0 ? UP : DOWN),
    );
    iy += 19;
  }
  // period buttons
  const per = ["5m", "15m", "1h", "4h", "1d"];
  let bx = cx + 12;
  ctx.font = font(500, 10.5);
  for (let i = 0; i < per.length; i++) {
    const bwid = ctx.measureText(per[i]!).width + 14;
    DL.rrect(ctx, bx, iy - 2, bwid, 18, 3);
    ctx.strokeStyle = i === 0 ? "rgba(255,255,255,0.55)" : "rgba(255,255,255,0.1)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = i === 0 ? TXT : AXIS;
    ctx.fillText(per[i]!, bx + 7, iy + 7.5);
    bx += bwid + 4;
  }
  iy += 24;
  // sparkline: 5m OI over the last 48 points, newest point moving
  const spH = Math.min(56, cy + oH - iy - 14);
  if (spH > 20) {
    const pts: number[] = [];
    for (let j = 47; j >= 0; j--) {
      const i = S.k - j * 5;
      pts.push(j === 0 ? oiNow : M.oi[Math.max(0, i)]!);
    }
    const mn = Math.min(...pts),
      mx = Math.max(...pts);
    const upS = pts[pts.length - 1]! >= pts[0]!;
    ctx.beginPath();
    pts.forEach((v, j) => {
      const xx = cx + 12 + ((cw - 24) * j) / (pts.length - 1);
      const yy = iy + spH - ((v - mn) / Math.max(1e-9, mx - mn)) * spH;
      if (j) ctx.lineTo(xx, yy);
      else ctx.moveTo(xx, yy);
    });
    ctx.strokeStyle = rgba(upS ? UP : DOWN);
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  DL.demoTag(
    ctx,
    ph ? plotR - 6 : cx - 10,
    ph ? mainBot - 30 : mainBot - 30,
    true,
    "rgba(0,0,0,0.75)",
  );
}

/* =================================================================================
   FLOW RADAR — components/FlowRadar.tsx, lib/flow-radar.ts
   Flow Momentum on 1h candles: volume >= 1.5 x average(24) and taker delta ratio >= 0.2 (buy) or
   <= -0.2 (sell). Stop just past the signal candle, target 2R, risk 0.15-2 %, closes after 24 bars.
   ================================================================================= */
const RADAR = { r: 2, dr: 0.2, vz: 1.5, hold: 24, fee: 0.04 };
function buildFR(w: number, h: number) {
  const Mk = market(71, {
    n: 1700,
    p0: 64000,
    vol: 210,
    volBase: 900,
    dur: 2.6,
    n0: 1480,
    tf: 3600,
    drift: (i: number, p: number) => (64000 - p) * 0.004 + 60 * Math.sin(i / 70),
  });
  const bars = Mk.bars;
  const setups: {
    i: number;
    side: number;
    entry: number;
    stop: number;
    target: number;
    res: { at: number; out: "exp" | "loss" | "win"; R: number };
  }[] = [];
  for (let i = 24; i < bars.length - 1; i++) {
    let avg = 0;
    for (let k = i - 24; k < i; k++) avg += bars[k]!.v;
    avg /= 24;
    const b = bars[i];
    const dr = (2 * b!.tb - b!.v) / b!.v;
    if (b!.v / avg < RADAR.vz) continue;
    const side = dr >= RADAR.dr ? 1 : dr <= -RADAR.dr ? -1 : 0;
    if (!side) continue;
    const entry = b!.c;
    const stop = side > 0 ? b!.l * (1 - 0.0003) : b!.h * (1 + 0.0003);
    const risk = Math.abs(entry - stop) / entry;
    if (risk < 0.0015 || risk > 0.02) continue;
    const target = entry + side * RADAR.r * Math.abs(entry - stop);
    // resolve: stop first, then target, else expire after hold bars
    let res: { at: number; out: "exp" | "loss" | "win"; R: number } = {
      at: Math.min(bars.length - 1, i + RADAR.hold),
      out: "exp",
      R: 0,
    };
    for (let k = i + 1; k <= Math.min(bars.length - 1, i + RADAR.hold); k++) {
      const c = bars[k];
      if (side > 0 ? c!.l <= stop : c!.h >= stop) {
        res = { at: k, out: "loss", R: -1 };
        break;
      }
      if (side > 0 ? c!.h >= target : c!.l <= target) {
        res = { at: k, out: "win", R: RADAR.r };
        break;
      }
    }
    if (res.out === "exp") res.R = (side * (bars[res.at]!.c - entry)) / Math.abs(entry - stop);
    res.R -= (RADAR.fee * 2) / 100 / risk;
    setups.push({ i, side, entry, stop, target, res });
    i += 2; // one setup at a time
  }
  return { Mk, setups, phone: isPhone(w) };
}
function drawFR(ctx: Ctx, w: number, h: number, t: number, M: ReturnType<typeof buildFR>) {
  frameBg(ctx, w, h);
  const ph = M.phone;
  const axW = ph ? 62 : 74;
  const panelH = ph ? 124 : 0;
  const chartH = h - panelH;
  const plotR = w - axW;
  const timeH = 24;
  const sp = ph ? 6 : 9;
  const S = now(M.Mk, t);
  const list = visible(M.Mk, S, plotR, sp, 5);
  const [lo, hi] = range(list);
  const y = scaleY(lo!, hi!, ph ? 28 : 120, chartH - timeH, 0.08, 0.1);
  // stop / target lines for the last 3 open setups
  const open = M.setups.filter((s) => s.i <= S.k - 1 && s.res.at > S.k).slice(-3);
  const tags = [y(S.forming.c)];
  for (const s of open) tags.push(y(s.stop), y(s.target));
  grid(
    ctx,
    y,
    0,
    plotR,
    w - 8,
    0,
    chartH - timeH,
    ph ? 10.5 : 11,
    (p) => DL.fmtPrice(p, 1),
    tags,
    6,
  );
  vgrid(ctx, list, M.Mk, 0, chartH - timeH, 24);
  const bw = Math.max(1, sp - 2);
  for (const it of list) DL.candle(ctx, it.x, bw, it.b, y);
  for (const s of open) {
    DL.dashedH(ctx, 0, plotR, y(s.stop), rgba(DOWN, 0.9), 6, 4, 1);
    DL.dashedH(ctx, 0, plotR, y(s.target), rgba(UP, 0.9), 6, 4, 1);
    DL.axisTag(
      ctx,
      plotR + 1,
      y(s.stop),
      axW - 2,
      DL.fmtPrice(s.stop, 1),
      rgba(DOWN),
      "#fff",
      10.5,
    );
    DL.axisTag(
      ctx,
      plotR + 1,
      y(s.target),
      axW - 2,
      DL.fmtPrice(s.target, 1),
      rgba(UP),
      "#fff",
      10.5,
    );
    ctx.font = font(500, 10.5);
    ctx.textAlign = "right";
    ctx.textBaseline = "bottom";
    ctx.fillStyle = rgba(DOWN);
    ctx.fillText("Stop", plotR - 6, y(s.stop) - 2);
    ctx.fillStyle = rgba(UP);
    ctx.fillText("Target", plotR - 6, y(s.target) - 2);
  }
  // markers: open = arrow + "BUY setup" / "SELL setup"; closed = circle with ✓ ✗ –
  const byI = new Map(list.map((it) => [it.i, it]));
  for (const s of M.setups) {
    if (s.i > S.k - 1) continue;
    const it = byI.get(s.i);
    if (!it) continue;
    const closed = s.res.at <= S.k;
    const age = S.k - 1 - s.i + S.u;
    const a = clamp(age / 0.4, 0, 1);
    ctx.globalAlpha = a;
    if (!closed) {
      const col = rgba(s.side > 0 ? UP : DOWN);
      const yy = s.side > 0 ? y(it.b.l) + 8 : y(it.b.h) - 8;
      ctx.fillStyle = col;
      ctx.beginPath();
      if (s.side > 0) {
        ctx.moveTo(it.x, yy);
        ctx.lineTo(it.x - 6, yy + 9);
        ctx.lineTo(it.x + 6, yy + 9);
      } else {
        ctx.moveTo(it.x, yy);
        ctx.lineTo(it.x - 6, yy - 9);
        ctx.lineTo(it.x + 6, yy - 9);
      }
      ctx.closePath();
      ctx.fill();
      ctx.font = font(600, 11);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const lab = s.side > 0 ? "BUY setup" : "SELL setup";
      const lw = ctx.measureText(lab).width + 10;
      const lx = clamp(it.x, lw / 2 + 2, plotR - lw / 2 - 2);
      const ly = s.side > 0 ? yy + 21 : yy - 21;
      ctx.fillStyle = "rgba(0,0,0,0.82)";
      DL.rrect(ctx, lx - lw / 2, ly - 8, lw, 16, 3);
      ctx.fill();
      ctx.fillStyle = col;
      ctx.fillText(lab, lx, ly);
    } else {
      const col = s.res.out === "win" ? rgba(UP) : s.res.out === "loss" ? rgba(DOWN) : AXIS;
      const yy = s.side > 0 ? y(it.b.l) + 12 : y(it.b.h) - 12;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(it.x, yy, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = font(700, 9.5);
      ctx.fillStyle = "#000";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(s.res.out === "win" ? "✓" : s.res.out === "loss" ? "✗" : "–", it.x, yy + 0.5);
    }
    ctx.globalAlpha = 1;
  }
  lastPrice(ctx, y, S.forming.c, S.forming.c >= S.forming.o, 0, plotR, w, ph ? 10.5 : 11);
  paneLine(ctx, 0, w, chartH - timeH);
  timeAxis(ctx, list, M.Mk, chartH - 12, 0, plotR, ph ? 48 : 24, 10.5);
  // panel: Flow Radar · 1h · R 2, table measured on the loaded bars
  const done = M.setups.filter((s) => s.res.at <= S.k);
  const W = done.filter((s) => s.res.out === "win").length,
    Lz = done.filter((s) => s.res.out === "loss").length;
  const months = Math.max(1, S.k / (24 * 30));
  const avgR = done.length ? done.reduce((s, x) => s + x.res.R, 0) / done.length : 0;
  const acc = W + Lz ? (W / (W + Lz)) * 100 : 0;
  const be = 100 / (1 + RADAR.r);
  const px = ph ? 8 : 12,
    py = ph ? chartH + 6 : 12,
    pw = ph ? w - 16 : 400,
    phh = ph ? panelH - 12 : 112;
  ctx.fillStyle = "rgba(13,13,13,0.94)";
  DL.rrect(ctx, px, py, pw, phh, 6);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.1)";
  ctx.lineWidth = 1;
  DL.rrect(ctx, px + 0.5, py + 0.5, pw - 1, phh - 1, 6);
  ctx.stroke();
  ctx.font = font(600, 12);
  ctx.fillStyle = TXT;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText("Flow Radar · 1h · R 2", px + 12, py + 16);
  DL.demoTag(ctx, px + pw - 8, py + 5, true, "rgba(0,0,0,0.6)");
  const cols = ["Setup", "N", "/mo", "W", "L", "Acc", "BE", "Avg R"];
  const vals = [
    "Flow Momentum",
    String(done.length),
    (done.length / months).toFixed(1),
    String(W),
    String(Lz),
    acc.toFixed(0) + "%",
    be.toFixed(0) + "%",
    (avgR >= 0 ? "+" : "−") + Math.abs(avgR).toFixed(2),
  ];
  const cx0 = px + 12,
    cxs = ph ? [0, 0.4, 0.5, 0.6, 0.68, 0.78, 0.88, 1] : [0, 0.38, 0.48, 0.57, 0.65, 0.76, 0.87, 1];
  const tw = pw - 24;
  for (let i = 0; i < cols.length; i++) {
    const xx = cx0 + tw * cxs[i]!;
    const al = i === 0 ? "left" : "right";
    ctx.font = font(500, 10);
    ctx.fillStyle = AXIS;
    DL.numText(ctx, cols[i]!, xx, py + 38, al);
    ctx.font = font(i === 0 ? 500 : 400, ph ? 10.5 : 11.5);
    ctx.fillStyle = i === 7 ? rgba(avgR >= 0 ? UP : DOWN) : TXT;
    DL.numText(ctx, vals[i]!, xx, py + 58, al);
  }
  ctx.fillStyle = "rgba(255,255,255,0.08)";
  ctx.fillRect(px + 1, py + 47, pw - 2, 1);
  ctx.font = font(400, 10);
  ctx.fillStyle = AXIS;
  ctx.textAlign = "left";
  const disc =
    "Figures from demo data. Setups are not predictions; accuracy is measured on the loaded data, not guaranteed.";
  wrapText(ctx, disc, px + 12, py + 80, pw - 24, 14);
}
function wrapText(ctx: Ctx, s: string, x: number, y: number, maxW: number, lh: number) {
  const words = s.split(" ");
  let line = "";
  for (const wd of words) {
    const test = line ? line + " " + wd : wd;
    if (ctx.measureText(test).width > maxW && line) {
      ctx.fillText(line, x, y);
      y += lh;
      line = wd;
    } else line = test;
  }
  if (line) ctx.fillText(line, x, y);
  return y;
}

/* ---------------- registry ---------------- */
export const CHARTS = {
  hero: {
    build: hero.build,
    draw: hero.draw,
    mode: "story" as const,
    end: hero.END,
    rest: hero.REST,
    fps: 60,
    idleFps: 20,
  },
  vp: {
    build: buildVP,
    draw: drawVP,
    priceAt: priceVP,
    mode: "loop" as const,
    rest: 6,
    fps: 30,
  },
  heat: { build: buildHeat, draw: drawHeat, mode: "loop" as const, rest: 74, fps: 30 },
  dom: { build: buildDom, draw: drawDom, mode: "loop" as const, rest: 3, fps: 10 },
  fp: { build: buildFP, draw: drawFP, mode: "loop" as const, rest: 7, fps: 30 },
  pp: { build: buildPP, draw: drawPP, mode: "loop" as const, rest: 5, fps: 30 },
  dv: { build: buildDV, draw: drawDV, mode: "loop" as const, rest: 6, fps: 30 },
  fr: { build: buildFR, draw: drawFR, mode: "loop" as const, rest: 104, fps: 30 },
};
