import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  DEMO_LABEL,
  DOM_REST,
  FP_CANDLES,
  FP_IMB,
  FP_LIVE,
  FP_REST,
  HEAT_REST,
  HEAT_WALLS,
  HERO_END,
  HERO_LABEL,
  HERO_REST,
  HERO_TAKEN_BTC,
  HERO_WALL_BTC,
  MINI_KINDS,
  WALL,
  buildDom,
  buildFootprint,
  buildHeat,
  buildHero,
  buildMini,
  drawDom,
  drawFootprint,
  drawHeat,
  drawHero,
  drawMini,
  fmt,
  heroState,
  heroWallLeft,
  hmPrice,
  setCanvasFactory,
  type Ctx,
} from "@/lib/landing12/charts";
import { CHART_SPECS, mountLanding } from "@/components/site/landing12/mount";
import { LandingPlans } from "@/components/site/landing12/LandingPlans";
import { LandingHero } from "@/components/site/landing12/LandingHero";
import { LandingViews } from "@/components/site/landing12/LandingViews";
import { LandingMore } from "@/components/site/landing12/LandingMore";
import { PLANS, planLink } from "@/lib/plans";

/** A canvas 2D context stand-in that records every call (with rounded numbers) and every text drawn. */
function mockCtx() {
  const log: string[] = [];
  const texts: string[] = [];
  const state: Record<string, unknown> = { font: "10px x", textAlign: "left" };
  const gradient = { addColorStop: () => {} };
  const r = (v: unknown) => (typeof v === "number" ? Math.round(v * 100) / 100 : v);
  const methods: Record<string, (...a: unknown[]) => unknown> = {
    measureText: (s) => ({ width: String(s).length * 7 }),
    createImageData: (w, h) => ({
      width: w,
      height: h,
      data: new Uint8ClampedArray((w as number) * (h as number) * 4),
    }),
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
    fillText: (s) => {
      texts.push(String(s));
    },
  };
  const ctx = new Proxy(state, {
    get(target, key: string) {
      if (key in methods)
        return (...a: unknown[]) => {
          log.push(key + "(" + a.map(r).join(",") + ")");
          return methods[key]!(...a);
        };
      if (key in target) return target[key];
      return (...a: unknown[]) => {
        log.push(key + "(" + a.map((v) => (typeof v === "object" ? "obj" : r(v))).join(",") + ")");
      };
    },
    set(target, key: string, v) {
      target[key] = v;
      log.push(key + "=" + String(r(v)));
      return true;
    },
  }) as unknown as Ctx;
  return { ctx, log, texts };
}
function fakeCanvas(w: number, h: number) {
  const m = mockCtx();
  return { width: w, height: h, getContext: () => m.ctx } as unknown as HTMLCanvasElement;
}
setCanvasFactory(fakeCanvas);

const SIZES = {
  desktop: { hero: [1265, 930], heat: [1137, 540], footprint: [1137, 520], dom: [751, 600] },
  phone: { hero: [390, 844], heat: [350, 420], footprint: [350, 470], dom: [350, 470] },
} as const;

function runHero(w: number, h: number, t: number) {
  const m = mockCtx();
  drawHero(m.ctx, w, h, t, buildHero(w, h));
  return m;
}

describe("landing v12 charts", () => {
  it("every chart draws at desktop and phone sizes through its whole timeline without throwing", () => {
    for (const view of ["desktop", "phone"] as const) {
      const S = SIZES[view];
      const hero = buildHero(S.hero[0], S.hero[1]);
      const heat = buildHeat(S.heat[0], S.heat[1]);
      const fp = buildFootprint(S.footprint[0], S.footprint[1]);
      const dom = buildDom(S.dom[0], S.dom[1]);
      for (const t of [0, 0.5, 3, HERO_END, HERO_REST, HERO_REST + 7]) {
        const m = mockCtx();
        drawHero(m.ctx, S.hero[0], S.hero[1], t, hero);
        expect(m.log.length).toBeGreaterThan(100);
      }
      for (const t of [0, HEAT_REST, 200, 1000]) {
        const m = mockCtx();
        drawHeat(m.ctx, S.heat[0], S.heat[1], t, heat);
        expect(m.texts).toContain(DEMO_LABEL);
      }
      for (const t of [0, 2, FP_LIVE, FP_REST]) {
        const m = mockCtx();
        drawFootprint(m.ctx, S.footprint[0], S.footprint[1], t, fp);
        expect(m.texts).toContain(DEMO_LABEL);
      }
      for (const t of [0, DOM_REST, 60]) {
        const m = mockCtx();
        drawDom(m.ctx, S.dom[0], S.dom[1], t, dom);
        expect(m.texts).toContain(DEMO_LABEL);
      }
      for (const kind of MINI_KINDS) {
        const m = mockCtx();
        const [w, h] = view === "desktop" ? [211, 120] : [116, 84];
        drawMini(m.ctx, w, h, 0, buildMini(w, h, kind));
        expect(m.log.length).toBeGreaterThan(20);
      }
    }
  });

  it("is deterministic: the rest frames are identical call for call across fresh builds", () => {
    const a = runHero(1265, 930, HERO_REST).log.join("|");
    const b = runHero(1265, 930, HERO_REST).log.join("|");
    expect(a).toBe(b);
    const draw = (fn: (m: ReturnType<typeof mockCtx>) => void) => {
      const m = mockCtx();
      fn(m);
      return m.log.join("|");
    };
    const heat = () => draw((m) => drawHeat(m.ctx, 1137, 540, HEAT_REST, buildHeat(1137, 540)));
    const fp = () =>
      draw((m) => drawFootprint(m.ctx, 1137, 520, FP_REST, buildFootprint(1137, 520)));
    const dom = () => draw((m) => drawDom(m.ctx, 751, 600, DOM_REST, buildDom(751, 600)));
    expect(heat()).toBe(heat());
    expect(fp()).toBe(fp());
    expect(dom()).toBe(dom());
  });

  it("rest states: the hero story ends on the last bar; the footprint's live candle is complete at rest", () => {
    expect(HERO_REST).toBeGreaterThan(HERO_END);
    expect(heroState(HERO_REST)).toEqual({ s: 14, p: 1 });
    expect(heroState(0)).toEqual({ s: 0, p: 0 });
    expect(FP_REST).toBeGreaterThan(FP_LIVE + 0.4);
    // the rest frames the runtime draws for reduced motion
    expect(CHART_SPECS["hero"]!.rest).toBe(HERO_REST);
    expect(CHART_SPECS["heat"]!.rest).toBe(HEAT_REST);
    expect(CHART_SPECS["footprint"]!.rest).toBe(FP_REST);
    expect(CHART_SPECS["dom"]!.rest).toBe(DOM_REST);
  });

  it("the hero's words match its drawing: 412 BTC wall at 64,500, buyers take 96, it holds", () => {
    expect(fmt(WALL)).toBe("64,500");
    expect(heroWallLeft(0)).toBe(HERO_WALL_BTC);
    expect(heroWallLeft(HERO_REST)).toBe(HERO_WALL_BTC - HERO_TAKEN_BTC);
    const desk = runHero(1265, 930, HERO_REST);
    // the wall readout is drawn digit by digit (tabular digits)
    expect(desk.texts.join("")).toContain(HERO_WALL_BTC - HERO_TAKEN_BTC + " BTC");
    expect(desk.texts).toEqual(expect.arrayContaining(["Sell wall at 64,500", " held"]));
    expect(desk.texts).toContain(HERO_LABEL.desktop[1][0]);
    expect(HERO_LABEL.desktop[1][0]).toBe("Buyers took 96 of its 412 BTC.");
    expect(HERO_LABEL.phone[1][0]).toContain("96 of 412 BTC");
    // the story card only appears once the story has been told
    expect(runHero(1265, 930, 3).texts).not.toContain(" held");
    // the hero canvas's accessible description says the same thing
    const hero = renderToStaticMarkup(createElement(LandingHero, { onOpen: () => {} }));
    expect(hero).toContain("sell wall at 64,500. Buyers take 96 of its 412 BTC");
  });

  it("heatmap walls, footprint imbalance and their accessible labels agree", () => {
    const m = mockCtx();
    drawHeat(m.ctx, 1137, 540, HEAT_REST, buildHeat(1137, 540));
    expect(m.texts).toContain("Ask wall  " + fmt(HEAT_WALLS.ask));
    expect(m.texts).toContain("Bid wall  " + fmt(HEAT_WALLS.bid));
    // the demo price stays between the two walls all along the loop
    for (let c = 0; c < 420; c += 0.5) {
      expect(hmPrice(c)).toBeGreaterThan(HEAT_WALLS.bid);
      expect(hmPrice(c)).toBeLessThan(HEAT_WALLS.ask);
    }
    const imb = FP_CANDLES[FP_IMB.candle]!.levels.find((l) => l.p === FP_IMB.p)!;
    expect([imb.ask, imb.bid]).toEqual([412, 96]);
    const f = mockCtx();
    drawFootprint(f.ctx, 1137, 520, FP_REST, buildFootprint(1137, 520));
    expect(f.texts).toContain("Buy imbalance · 412 vs 96");
    const views = renderToStaticMarkup(createElement(LandingViews));
    expect(views).toContain("an ask wall at 64,300 and a bid wall at 64,105");
    expect(views).toContain("one buy imbalance of 412 against 96 marked");
    expect(views).toContain(
      "Includes days of recorded BTCUSDT depth history from Binance, kept on a rolling basis",
    );
  });
});

describe("landing v12 page", () => {
  it("plan links come from planLink, with the account email only when signed in", () => {
    const out = renderToStaticMarkup(createElement(LandingPlans));
    const signed = renderToStaticMarkup(createElement(LandingPlans, { email: "a@b.co" }));
    for (const p of PLANS) {
      expect(out).toContain(planLink(p).replace(/&/g, "&amp;"));
      expect(signed).toContain(planLink(p, "a@b.co").replace(/&/g, "&amp;"));
      expect(out).toContain(`Choose the ${p.days}-day plan, $${p.price}, on WhatsApp`);
    }
    expect(out).not.toContain("Account");
  });

  it("five tool drawings, one per extra tool", () => {
    const html = renderToStaticMarkup(createElement(LandingMore));
    for (const k of MINI_KINDS) expect(html).toContain(`data-kind="${k}"`);
    expect(html.match(/data-chart="mini"/g)!.length).toBe(5);
  });

  describe("runtime", () => {
    afterEach(() => vi.restoreAllMocks());

    it("starts the loop for visible charts and its cleanup stops every frame, listener and class", () => {
      const root = document.createElement("div");
      root.innerHTML =
        renderToStaticMarkup(createElement(LandingHero, { onOpen: () => {} })) +
        renderToStaticMarkup(createElement(LandingViews)) +
        renderToStaticMarkup(createElement(LandingMore));
      document.body.appendChild(root);
      const draws: string[] = [];
      vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (
        this: HTMLCanvasElement,
      ) {
        const kind = this.getAttribute("data-chart") ?? "";
        const m = mockCtx();
        return new Proxy(m.ctx as object, {
          get(t, k: string) {
            if (k === "setTransform") draws.push(kind);
            return Reflect.get(t, k);
          },
        }) as never;
      });
      vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
        width: 400,
        height: 300,
        top: 2000,
        left: 0,
        right: 400,
        bottom: 2300,
        x: 0,
        y: 2000,
        toJSON: () => ({}),
      });
      const raf = vi.fn(() => 7);
      const caf = vi.fn();
      const saved = [window.requestAnimationFrame, window.cancelAnimationFrame] as const;
      window.requestAnimationFrame = raf;
      window.cancelAnimationFrame = caf;
      const added = vi.spyOn(window, "addEventListener");
      const removed = vi.spyOn(window, "removeEventListener");

      const stop = mountLanding(root, { entrance: false });
      expect(root.classList.contains("js")).toBe(true);
      // every canvas sized and drawn once (hero, heat, footprint, dom and the five tool drawings)
      expect(draws.filter((k) => k === "mini").length).toBe(5);
      for (const k of ["hero", "heat", "footprint", "dom"]) expect(draws).toContain(k);
      // without IntersectionObserver (jsdom) everything counts as visible, so one frame is requested
      expect(raf).toHaveBeenCalledTimes(1);
      const onResize = added.mock.calls.find((c) => c[0] === "resize")![1];

      stop();
      expect(caf).toHaveBeenCalledWith(7);
      expect(removed).toHaveBeenCalledWith("resize", onResize);
      expect(root.classList.contains("js")).toBe(false);
      root.remove();
      [window.requestAnimationFrame, window.cancelAnimationFrame] = saved;
    });
  });
});
