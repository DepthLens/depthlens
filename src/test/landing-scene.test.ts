import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  DEFAULT_TOOLS,
  F,
  STORY,
  createWorld,
  heroCandle,
  sharedWorld,
  storyCam,
  storyFacts,
  storyKeys,
  termCam,
} from "@/lib/landing/scene";
import { FP_STEP } from "@/lib/landing/world";
import { snapProgress, stageLayout } from "@/components/site/landing/mount-story";
import { LandingPlans } from "@/components/site/landing/LandingPlans";
import { LandingStory } from "@/components/site/landing/LandingStory";
import { PLANS, planLink } from "@/lib/plans";

const sum = (rows: { bid: number; ask: number }[], k: "bid" | "ask") =>
  rows.reduce((s, r) => s + r[k], 0);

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
    expect(f.wallSize).toBeGreaterThan(100);
  });

  it("JOIN 2: the story ends exactly on the terminal camera", () => {
    const w = sharedWorld();
    for (const [vw, vh] of [
      [1280, 800],
      [390, 844],
    ] as const) {
      const L = stageLayout(vw, vh);
      const term = termCam(w, L.term, DEFAULT_TOOLS, 0, L.phone);
      expect(storyCam(storyKeys(w, L), term, STORY.k[4]!)).toEqual(term);
      expect(storyCam(storyKeys(w, L), term, 1)).toEqual(term);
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
