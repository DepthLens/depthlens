import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  DEFAULT_TOOLS,
  DOM_EMPTY,
  DOM_GRAIN,
  F,
  LIQ_MIN,
  LIVE_CANDLE_S,
  STORY,
  WALL_ASK,
  WALL_BID,
  askRowOf,
  bubblesIn,
  candleAt,
  candleTime,
  createWorld,
  fullRows,
  geom,
  groupBook,
  heatLevel,
  heroCandle,
  ladderSide,
  liqBubbles,
  liveAt,
  liveBook,
  recentPrints,
  sharedWorld,
  storyCam,
  storyFacts,
  storyKeys,
  storyMid,
  termCam,
  tradeT,
} from "@/lib/landing/scene";
import { BROW, CPC, FP_STEP, NROWS, ROW0, WHALE_USD, rowOf } from "@/lib/landing/world";
import { overlayAlpha, snapProgress, stageLayout } from "@/components/site/landing/mount-story";
import { LandingPlans } from "@/components/site/landing/LandingPlans";
import { LandingStory } from "@/components/site/landing/LandingStory";
import { PLANS, planLink } from "@/lib/plans";

const sum = (rows: { bid: number; ask: number }[], k: "bid" | "ask") =>
  rows.reduce((s, r) => s + r[k], 0);

const quantile = (xs: number[], q: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))]!;
};

describe("landing v6 demo world", () => {
  it("is deterministic: two worlds are identical", () => {
    const a = createWorld(),
      b = createWorld();
    expect(a.candles.length).toBe(b.candles.length);
    for (let i = 0; i < a.candles.length; i++) {
      const x = a.candles[i]!,
        y = b.candles[i]!;
      expect([x.o, x.h, x.l, x.c, x.trades.length]).toEqual([y.o, y.h, y.l, y.c, y.trades.length]);
    }
    expect(a.orders.length).toBe(b.orders.length);
    expect(a.whales.map((w) => w.usd)).toEqual(b.whales.map((w) => w.usd));
  });

  it("candles are well formed and continuous", () => {
    const w = sharedWorld();
    w.candles.forEach((k, i) => {
      expect(k.h).toBeGreaterThanOrEqual(Math.max(k.o, k.c));
      expect(k.l).toBeLessThanOrEqual(Math.min(k.o, k.c));
      if (i) expect(k.o).toBe(w.candles[i - 1]!.c);
    });
  });

  it("JOIN 1: the candle the hero builds is the candle the story opens (same OHLC and footprint)", () => {
    const w = sharedWorld();
    const built = heroCandle(w, 1);
    const story = w.candles[F]!;
    expect([built.o, built.h, built.l, built.c]).toEqual([story.o, story.h, story.l, story.c]);
    expect(built.trades.length).toBe(story.trades.length);
    expect(built.rows.length).toBe(story.rows.length);
    expect(sum(built.rows, "bid")).toBeCloseTo(sum(story.rows, "bid"), 9);
    expect(sum(built.rows, "ask")).toBeCloseTo(sum(story.rows, "ask"), 9);
    // the footprint is the trades: sells hit the bid, buys lift the ask
    const sells = story.trades.filter((t) => !t.buy).reduce((s, t) => s + t.q, 0);
    const buys = story.trades.filter((t) => t.buy).reduce((s, t) => s + t.q, 0);
    expect(sum(story.rows, "bid")).toBeCloseTo(sells, 6);
    expect(sum(story.rows, "ask")).toBeCloseTo(buys, 6);
    // a partly built candle only grows towards the final one
    const half = heroCandle(w, 0.5);
    expect(half.h).toBeLessThanOrEqual(story.h);
    expect(half.l).toBeGreaterThanOrEqual(story.l);
  });

  it("footprint rows sit inside each candle's range", () => {
    const w = sharedWorld();
    for (const k of w.candles) {
      for (const r of k.rows) {
        expect(r.p + FP_STEP).toBeGreaterThan(k.l);
        expect(r.p).toBeLessThanOrEqual(k.h);
      }
    }
  });

  it("the page text quotes the same numbers the chart draws", () => {
    const w = sharedWorld();
    const f = storyFacts(w);
    const k = w.candles[F]!;
    expect(f.trades).toBe(k.trades.length);
    expect(f.high).toBe(k.h);
    expect(f.close).toBe(k.c);
    expect(f.high).toBeLessThan(64100); // the ask wall held
    // footprint caption: the top row and its bid x ask, and the point of control, are F's own rows
    const top = k.rows.reduce((a, r) => (r.p > a.p ? r : a));
    expect([f.topRow, f.topBid, f.topAsk]).toEqual([top.p, top.bid, top.ask]);
    const poc = k.rows.reduce((a, r) => (r.bid + r.ask > a.bid + a.ask ? r : a));
    expect(f.poc).toBe(poc.p);
    expect(k.poc).toBe(poc.p);
    // DOM caption: the 64,100 group on the ladder at F's close is the book's five 1-USD rows summed
    const col = (F + 1) * CPC - 1;
    const buf = new Float32Array(NROWS);
    w.column(col, buf, undefined, DOM_GRAIN); // the ladders read the book at the DOM grain
    let wall = 0;
    for (let p = WALL_ASK; p < WALL_ASK + FP_STEP; p += BROW)
      wall += buf[Math.round((p - ROW0) / BROW)]!;
    expect(f.wallSize).toBeCloseTo(wall, 9);
    expect(f.wallSize).toBeGreaterThan(100);
    // heatmap caption: how long the wall had held at F's close, and when the bid wall was pulled
    const ask = w.orders.find((o) => o.p === WALL_ASK && o.size > 100)!;
    expect(ask.c0).toBeLessThan(F * CPC);
    expect(ask.c1).toBeGreaterThan(col); // still there when F closed
    expect(f.wallHeldMin).toBe(Math.round(((F + 1) * CPC - ask.c0) / CPC));
    expect(f.wallHeldMin).toBeGreaterThan(10);
    const bid = w.orders.find((o) => o.p === WALL_BID && o.size > 100)!;
    expect(bid.end).toBe(1); // pulled, not traded through
    expect(bid.c1).toBeLessThan(F * CPC);
    expect(f.bidPulledAt).toBe(candleTime(Math.floor(bid.c1 / CPC)));
  });

  it("the footprint caption says whether the top row is the point of control", () => {
    const w = sharedWorld();
    const f = storyFacts(w);
    const html = renderToStaticMarkup(
      createElement(LandingStory, { href: "https://example.invalid/register" }),
    );
    if (f.poc === f.topRow) expect(html).toContain("That row is also the point of control.");
    else expect(html).toContain("The point of control, the most traded row, is");
  });

  it("the tape moves in 0.1 ticks, in bursts, with heavy-tailed sizes", () => {
    const w = sharedWorld();
    const all = w.candles.slice(0, F + 1).flatMap((k) => k.trades);
    for (const t of all) expect(Math.abs(t.p * 10 - Math.round(t.p * 10))).toBeLessThan(1e-6);
    const q = all.map((t) => t.q);
    expect(quantile(q, 0.5)).toBeLessThan(0.2);
    expect(quantile(q, 0.99) / quantile(q, 0.5)).toBeGreaterThan(50);
    expect(Math.max(...q)).toBeGreaterThan(20);
    // gaps between prints in candle F: clustered (coefficient of variation well above 1)
    const fs = w.candles[F]!.trades.map((t) => t.f).sort((a, b) => a - b);
    const gaps = fs.slice(1).map((f, i) => f - fs[i]!);
    const m = gaps.reduce((a, b) => a + b, 0) / gaps.length;
    const sd = Math.sqrt(gaps.reduce((a, g) => a + (g - m) * (g - m), 0) / gaps.length);
    expect(sd / m).toBeGreaterThan(1.4);
  });

  it("the heatmap book is dense: every row of every column holds some size", () => {
    const w = sharedWorld();
    const buf = new Float32Array(NROWS);
    for (const col of [10, 200, 400, F * CPC + 5, (F + 1) * CPC - 1]) {
      w.column(col, buf, 0);
      let lo = Infinity;
      for (const v of buf) lo = Math.min(lo, v);
      expect(lo).toBeGreaterThan(0);
      expect(heatLevel(lo)).toBeGreaterThan(0.03); // never drawn as black
    }
  });

  it("the heatmap chapter draws bubbles from tiny to large", () => {
    const w = sharedWorld();
    const L = stageLayout(1280, 800);
    const cam = storyKeys(w, L)[3]!;
    const hits = bubblesIn(w, cam, geom(cam), 0, 0, F, F, 1);
    expect(hits.length).toBeGreaterThan(30);
    const r = hits.map((h) => h.radius);
    expect(Math.min(...r)).toBeLessThan(5);
    expect(Math.max(...r)).toBeGreaterThan(14);
  });

  it("JOIN 2: the story ends exactly on the terminal camera", () => {
    const w = sharedWorld();
    for (const [vw, vh] of [
      [1280, 800],
      [390, 844],
    ] as const) {
      const L = stageLayout(vw, vh);
      for (const liveT of [0, 17.5, 90]) {
        const term = termCam(w, L.term, DEFAULT_TOOLS, liveT, L.phone);
        const keys = storyKeys(w, L, liveT);
        expect(storyCam(keys, term, STORY.k[4]!)).toEqual(term);
        expect(storyCam(keys, term, 1)).toEqual(term);
      }
    }
  });

  it("scroll stops: each text is at full strength through its hold, and texts hand over at the midpoint", () => {
    const at = (p: number) => overlayAlpha(p);
    for (let p = 0; p <= STORY.hold[0]!; p += 0.01) expect(at(p).hero).toBe(1);
    for (let i = 0; i < 3; i++)
      for (let p = STORY.k[i + 1]!; p <= STORY.hold[i + 1]!; p += 0.01)
        expect(at(p).caps[i]).toBe(1);
    for (let p = STORY.k[4]!; p <= 1; p += 0.01) expect(at(p).term).toBe(1);
    // the hero text is gone by the first midpoint, and the first caption is not yet there before it
    expect(at(storyMid(0)).hero).toBe(0);
    expect(at(storyMid(0) - 0.001).caps[0]).toBe(0);
    // short text crossfades, long holds: each caption fades in and out within 0.03 of scroll, holds for 0.12+
    for (let i = 0; i < 3; i++) {
      expect(STORY.hold[i + 1]! - STORY.k[i + 1]!).toBeGreaterThan(0.12);
      let fading = 0;
      for (let p = 0; p <= 1; p += 0.001) {
        const a = at(p).caps[i]!;
        if (a > 0.001 && a < 0.999) fading += 0.001;
      }
      expect(fading).toBeLessThan(0.03);
    }
  });

  it("reduced motion snaps to still scenes", () => {
    expect(snapProgress(0.02)).toBe(0);
    expect(snapProgress(0.3)).toBe(STORY.k[1]);
    expect(snapProgress(0.55)).toBe(STORY.k[2]);
    expect(snapProgress(0.8)).toBe(STORY.k[3]);
    expect(snapProgress(0.99)).toBe(1);
  });
});

describe("landing v8 one event stream", () => {
  const w = sharedWorld();
  w.ensure(F + 80);
  const rowAt = (k: { rows: { p: number; bid: number; ask: number }[] } | null, p: number) =>
    k?.rows.find((r) => r.p === p) ?? { p, bid: 0, ask: 0 };
  // a large buy in a live candle, away from a heat column boundary (so the book column is the same before and after)
  const pick = (minQ = 0.5) => {
    for (let i = F + 2; i < F + 60; i++) {
      const ts = w.candles[i]!.trades;
      for (let j = 2; j < ts.length - 2; j++) {
        const t = ts[j]!;
        const at = tradeT(i, t.f);
        const colPos = ((i + t.f) * CPC) % 1;
        if (!t.buy || t.q < minQ || colPos < 0.05 || colPos > 0.95) continue;
        if (Math.abs(ts[j + 1]!.f - t.f) * LIVE_CANDLE_S < 0.002) continue;
        if (Math.abs(t.f - ts[j - 1]!.f) * LIVE_CANDLE_S < 0.002) continue;
        const before = liveBook(w, at - 0.0005);
        if (before.ask(askRowOf(t.p)) < 0.05) continue;
        return { i, j, t, at };
      }
    }
    throw new Error("no print found");
  };

  it("one print shows everywhere in the same frame: footprint cell, DOM level, price, CVD, bubble", () => {
    // a print large enough to be a bubble on its own
    const { i, t, at } = pick(2.5);
    const pre = at - 0.0005,
      post = at + 0.0005;
    const kA = candleAt(w, i, pre)!,
      kB = candleAt(w, i, post)!;
    // price ticks to the print
    expect(kB.c).toBe(t.p);
    // the footprint cell of its row counts up by exactly its size, on the ask side (a buy)
    const r = rowOf(t.p);
    expect(rowAt(kB, r).ask - rowAt(kA, r).ask).toBeCloseTo(t.q, 6);
    expect(rowAt(kB, r).bid).toBeCloseTo(rowAt(kA, r).bid, 9);
    // CVD moves by the same size
    expect(kB.cvd - kA.cvd).toBeCloseTo(t.q, 6);
    // the DOM level it lifted loses size in the same frame
    const row = askRowOf(t.p);
    const sA = liveBook(w, pre).ask(row),
      sB = liveBook(w, post).ask(row);
    expect(sB).toBeLessThan(sA);
    expect(sA - sB).toBeCloseTo(Math.min(sA, t.q), 2);
    // it is the newest print of the stream, and its candle's bubbles grow by its notional
    const pr = recentPrints(w, post, 1);
    expect(pr[pr.length - 1]!.t).toBe(t);
    const L = stageLayout(1280, 800);
    const cam = termCam(w, L.term, DEFAULT_TOOLS, post, false);
    const g = geom(cam);
    const tot = (lt: number) =>
      bubblesIn(w, cam, g, lt, i, i, liveAt(lt).last, 1).reduce((s, h) => s + h.buy + h.sell, 0);
    const grow = tot(post) - tot(pre);
    // the bubble grows by the print's notional (or the print lifts a bucket over the minimum bubble size)
    expect(grow).toBeGreaterThanOrEqual(t.q * t.p - 1);
  });

  it("the DOM best level shrinks when prints hit it, and an emptied level gives way to the next", () => {
    let emptied = 0,
      hits = 0;
    for (let i = F + 2; i < F + 40; i++) {
      for (const t of w.candles[i]!.trades) {
        if (!t.buy) continue;
        const at = tradeT(i, t.f);
        const colPos = ((i + t.f) * CPC) % 1;
        if (colPos < 0.02 || colPos > 0.98) continue;
        const a = liveBook(w, at - 0.0002),
          b = liveBook(w, at + 0.0002);
        const row = askRowOf(t.p);
        if (a.ask(row) <= DOM_EMPTY) continue;
        hits++;
        expect(b.ask(row)).toBeLessThan(a.ask(row));
        if (b.ask(row) <= DOM_EMPTY) {
          emptied++;
          // the best ask on the ladder is the first group that still holds size
          const asks = ladderSide(b, 12, true, false);
          const best = asks.findIndex((r) => r.s > DOM_EMPTY);
          expect(best).toBeGreaterThanOrEqual(0);
          for (let k = 0; k < best; k++) expect(asks[k]!.s).toBeLessThanOrEqual(DOM_EMPTY);
        }
      }
    }
    expect(hits).toBeGreaterThan(50);
    expect(emptied).toBeGreaterThan(0);
  });

  it("the ladder re-centres on price by whole groups and flashes the level a print just hit", () => {
    const { t, at } = pick();
    const b = liveBook(w, at + 0.01);
    expect(b.last).toBe(t.p);
    const asks = ladderSide(b, 10, true, false);
    expect(asks[0]!.p % FP_STEP).toBe(0);
    expect(asks[0]!.p).toBeGreaterThanOrEqual(t.p);
    expect(asks[0]!.p - t.p).toBeLessThan(FP_STEP + 0.11);
    const hit = asks.find((r) => r.flash > 0.9);
    expect(hit).toBeTruthy();
    expect(hit!.hit).toBeGreaterThanOrEqual(t.q - 1e-9);
  });

  it("volume profile and CVD are the sums of the trades", () => {
    let cvd = 0;
    for (let i = 0; i < F + 60; i++) {
      const k = w.candles[i]!;
      let buy = 0,
        sell = 0;
      for (const t of k.trades) {
        if (t.buy) buy += t.q;
        else sell += t.q;
      }
      cvd += buy - sell;
      expect(k.cvd).toBeCloseTo(cvd, 2);
      const vol = k.rows.reduce((s, r) => s + r.bid + r.ask, 0);
      expect(vol).toBeCloseTo(buy + sell, 2);
    }
    // a forming candle's numbers are the sums of the prints so far
    for (const lt of [3.3, 11.7, 40.1]) {
      const { last } = liveAt(lt);
      const k = candleAt(w, last, lt);
      if (!k) continue;
      const pr = w.candles[last]!.trades.filter((t) => tradeT(last, t.f) <= lt);
      expect(k.trades.length).toBe(pr.length);
      const d = pr.reduce((s, t) => s + (t.buy ? t.q : -t.q), 0);
      expect(k.buy - k.sell).toBeCloseTo(d, 6);
      expect(k.rows.reduce((s, r) => s + r.bid + r.ask, 0)).toBeCloseTo(
        pr.reduce((s, t) => s + t.q, 0),
        6,
      );
    }
  });

  it("no empty footprint cells: closed candles have bid and ask at every row, forming ones a print at every row", () => {
    for (let i = 0; i < F + 60; i++) {
      const k = w.candles[i]!;
      const rows = fullRows(k);
      expect(rows[0]!.p).toBe(rowOf(k.l));
      expect(rows[rows.length - 1]!.p).toBe(rowOf(k.h));
      for (const r of rows) {
        expect(r.bid).toBeGreaterThan(0);
        expect(r.ask).toBeGreaterThan(0);
      }
    }
    for (let lt = 0.15; lt < 120; lt += 0.37) {
      const { last } = liveAt(lt);
      const k = candleAt(w, last, lt);
      if (!k) continue;
      for (const r of fullRows(k)) expect(r.bid + r.ask).toBeGreaterThan(0);
    }
  });

  it("candle F keeps its exact prints (the copy quotes them)", () => {
    const k = w.candles[F]!;
    expect(k.trades.length).toBe(156);
    const top = k.rows[k.rows.length - 1]!;
    expect([top.p, top.bid, top.ask]).toEqual([64095, 20.514, 0.115]);
    expect(k.poc).toBe(64075);
  });

  it("liquidation and whale marks come from the trades", () => {
    let forced = 0;
    for (let i = 0; i < F + 60; i++) {
      const k = w.candles[i]!;
      let l = 0,
        s = 0;
      for (const t of k.trades) {
        if (!t.liq) continue;
        forced++;
        if (t.buy) s += t.q * t.p;
        else l += t.q * t.p;
      }
      expect(k.liqL).toBe(Math.round(l));
      expect(k.liqS).toBe(Math.round(s));
      const bs = liqBubbles(k);
      const tot = bs.reduce((a, b) => a + b.notional, 0);
      expect(tot).toBeCloseTo(l + s, 0);
    }
    expect(forced).toBeGreaterThan(30);
    const big = w.candles
      .slice(0, F + 60)
      .flatMap((k) => liqBubbles(k).filter((b) => b.notional >= LIQ_MIN));
    expect(big.length).toBeGreaterThan(10);
    // every whale mark is one print of at least WHALE_USD
    for (const wh of w.whales.filter((x) => x.i < F + 60)) {
      const t = w.candles[wh.i]!.trades.find(
        (q) => q.f === wh.f && q.p === wh.p && q.q * q.p === wh.usd,
      );
      expect(t).toBeTruthy();
      expect(t!.q * t!.p).toBeGreaterThanOrEqual(WHALE_USD);
      expect(wh.buy).toBe(t!.buy);
    }
  });

  it("bubbles never sit past the live edge", () => {
    const L = stageLayout(1280, 800);
    for (const lt of [0.4, 2.9, 7.3, 13.1]) {
      const cam = storyKeys(w, L, lt)[3]!;
      const g = geom(cam);
      const { last, frac } = liveAt(lt);
      const xNow = g.X(last + frac - 0.5);
      for (const h of bubblesIn(w, cam, g, lt, 0, last, last, 1))
        expect(h.x).toBeLessThanOrEqual(xNow + 1e-6);
    }
  });

  it("the DOM chapter's small levels breathe but the quoted wall reads the same number", () => {
    const f = storyFacts(w);
    const col = (F + 1) * CPC - 1;
    let moved = 0;
    const first = groupBook(w, col, col + 0.01).size(64060);
    for (let u = 0.01; u < 1; u += 0.07) {
      const b = groupBook(w, col, col + u);
      expect(b.size(WALL_ASK)).toBe(f.wallSize);
      if (Math.abs(b.size(64060) - first) > 1e-6) moved++;
    }
    expect(moved).toBeGreaterThan(3);
  });

  it("the heatmap is hot like the reference: ordinary depth light blue to cyan, resting size yellow and up", () => {
    const buf = new Float32Array(NROWS);
    const lv: number[] = [];
    for (let col = 40 * CPC; col < F * CPC; col += 5) {
      w.column(col, buf);
      for (let k = 0; k < NROWS; k += 2) lv.push(heatLevel(buf[k]!));
    }
    expect(quantile(lv, 0.1)).toBeGreaterThan(0.35); // no black or near-black ground
    expect(quantile(lv, 0.5)).toBeGreaterThan(0.52);
    expect(quantile(lv, 0.9)).toBeGreaterThan(0.72);
    // the 64,100 wall reads orange, near the top of the scale
    w.column(F * CPC, buf);
    expect(heatLevel(buf[WALL_ASK - ROW0]!)).toBeGreaterThan(0.9);
  });
});

describe("landing v6 markup", () => {
  it("plans come from PLANS, with WhatsApp links and no per-day prices", () => {
    const html = renderToStaticMarkup(createElement(LandingPlans));
    for (const p of PLANS) {
      expect(html).toContain(p.name);
      expect(html).toContain(`$${p.price}`);
      expect(html).toContain(planLink(p).replace(/&/g, "&amp;"));
      if (p.tag) expect(html).toContain(p.tag);
    }
    expect(html).not.toMatch(/per day|\/day/i);
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it("names all eight tools and keeps the recorded-history line", () => {
    const html = renderToStaticMarkup(
      createElement(LandingStory, { href: "https://example.invalid/register" }),
    );
    const tools = [
      "Heatmap",
      "Footprint",
      "DOM",
      "CVD",
      "Volume Profile",
      "Whale Trades",
      "Liquidations",
      "Flow Radar",
    ];
    for (const t of tools) expect(html).toContain(t);
    expect(html).toContain(
      "Days of recorded BTCUSDT depth history (Binance), kept on a rolling basis",
    );
    expect(html).toContain("Live order book from Binance or Bybit");
    expect(html).toContain("60-minute saved buffer for every other pair");
    expect(html).toContain("Demo data");
  });
});
