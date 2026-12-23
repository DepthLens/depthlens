import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CHARTS, autoRowTicks } from "@/lib/landing13/tools";
import { WALL } from "@/lib/landing13/heat";
import { setCanvasFactory } from "@/lib/landing13/kit";
import type { Ctx } from "@/lib/landing13/types";
import { autoRowTicks as terminalAutoRowTicks } from "@/lib/footprint-data";
import { TOOL_GROUPS } from "@/lib/tools-panel";
import { CHART_SPECS, mountLanding } from "@/components/site/landing13/mount";
import { LandingHero } from "@/components/site/landing13/LandingHero";
import { LandingIntro } from "@/components/site/landing13/LandingIntro";
import { GROUPS } from "@/components/site/landing13/tools";
import { LandingTools } from "@/components/site/landing13/LandingTools";
import { LandingPlans } from "@/components/site/landing13/LandingPlans";
import { PLANS, planLink } from "@/lib/plans";

/** A canvas 2D context stand-in that records every call (with rounded numbers) and every text drawn. */
function mockCtx() {
  const log: string[] = [];
  const texts: string[] = [];
  const arcs: { x: number; y: number; r: number }[] = [];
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
    arc: (x, y, rr) => {
      arcs.push({ x: x as number, y: y as number, r: rr as number });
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
  return { ctx, log, texts, arcs };
}
function fakeCanvas(w: number, h: number) {
  const m = mockCtx();
  return { width: w, height: h, getContext: () => m.ctx } as unknown as HTMLCanvasElement;
}
setCanvasFactory(fakeCanvas);

type Kind = keyof typeof CHARTS;
const KINDS = Object.keys(CHARTS) as Kind[];
/** the figure sizes of the approved preview's frames (desktop 1265 px wide page, phone 390 px) */
const SIZES: Record<"desktop" | "phone", Record<Kind, [number, number]>> = {
  desktop: {
    hero: [1265, 930],
    vp: [1137, 480],
    heat: [1137, 560],
    dom: [520, 620],
    fp: [1137, 720],
    pp: [1137, 500],
    dv: [1137, 700],
    fr: [1137, 500],
  },
  phone: {
    hero: [390, 844],
    vp: [350, 400],
    heat: [350, 600],
    dom: [350, 560],
    fp: [350, 640],
    pp: [350, 560],
    dv: [350, 760],
    fr: [350, 620],
  },
};
function run(kind: Kind, w: number, h: number, t: number, model?: unknown) {
  const s = CHART_SPECS[kind]!;
  const m = mockCtx();
  s.draw(m.ctx, w, h, t, model ?? s.build(w, h), 1);
  return m;
}
const allText = (m: { texts: string[] }) => m.texts.join("");

describe("landing v13 charts", () => {
  it("every chart draws at desktop and phone sizes through its timeline, each tool marked as demo data", () => {
    for (const view of ["desktop", "phone"] as const) {
      for (const kind of KINDS) {
        const [w, h] = SIZES[view][kind];
        const model = CHART_SPECS[kind]!.build(w, h);
        for (const t of [0, 1.3, CHARTS[kind].rest, 45, 400]) {
          const m = run(kind, w, h, t, model);
          expect(m.log.length).toBeGreaterThan(100);
          expect(allText(m)).toMatch(/demo data/i);
        }
      }
    }
  });

  it("is deterministic: rest frames are identical call for call across fresh builds", () => {
    for (const kind of KINDS) {
      const [w, h] = SIZES.desktop[kind];
      const a = run(kind, w, h, CHARTS[kind].rest).log.join("|");
      const b = run(kind, w, h, CHARTS[kind].rest).log.join("|");
      expect(a).toBe(b);
    }
  });

  it("the runtime's specs are the charts' own (rest frames for reduced motion, story end, fps)", () => {
    expect(Object.keys(CHART_SPECS).sort()).toEqual([...KINDS].sort());
    for (const kind of KINDS) {
      expect(CHART_SPECS[kind]!.rest).toBe(CHARTS[kind].rest);
      expect(CHART_SPECS[kind]!.mode).toBe(kind === "hero" ? "story" : "loop");
    }
    expect(CHART_SPECS["hero"]!.rest).toBeGreaterThan(CHART_SPECS["hero"]!.end!);
  });

  it("the hero's words match its drawing: 412 BTC wall at 64,500, buyers take 96, it holds", () => {
    const desk = run("hero", 1265, 930, CHARTS.hero.rest);
    expect(desk.texts).toEqual(
      expect.arrayContaining(["Sell wall at 64,500", " held", "Buyers took 96 of its 412 BTC."]),
    );
    expect(run("hero", 390, 844, CHARTS.hero.rest).texts).toContain(
      "96 of 412 BTC bought, then price turned",
    );
    // the story card only appears once the story has been told
    expect(run("hero", 1265, 930, 3).texts).not.toContain(" held");
    const hero = renderToStaticMarkup(createElement(LandingHero, { onOpen: () => {} }));
    expect(hero).toContain("sell wall at 64,500. Buyers take 96 of its 412 BTC");
  });

  it("heatmap: walls where the figure's description says, Time & Sales beside it", () => {
    expect([WALL.ask, WALL.bid]).toEqual([64300, 64105]);
    const tools = renderToStaticMarkup(createElement(LandingTools));
    expect(tools).toContain("an ask wall at 64,300 and a bid wall at 64,105");
    for (const view of ["desktop", "phone"] as const) {
      const [w, h] = SIZES[view].heat;
      const m = run("heat", w, h, CHARTS.heat.rest);
      expect(m.texts).toContain("Time & Sales");
      expect(m.texts.some((s) => /^(Ask|Bid) wall /.test(s))).toBe(true);
    }
  });

  it("footprint: the terminal's auto row size, about 8-16 rows per candle", () => {
    for (const [range, tick] of [
      [52, 0.1],
      [7.3, 0.01],
      [0, 0.1],
      [1200, 0.5],
    ] as const)
      expect(autoRowTicks(range, tick)).toBe(terminalAutoRowTicks(range, tick));
    const [w, h] = SIZES.desktop.fp;
    const M = CHARTS.fp.build(w, h);
    expect(M.step).toBeCloseTo(M.rowTicks * 0.1, 9);
    const avgRows = M.lv.reduce((s, l) => s + l.length, 0) / M.lv.length;
    expect(avgRows).toBeGreaterThan(8);
    expect(avgRows).toBeLessThan(16);
    const m = run("fp", w, h, CHARTS.fp.rest, M);
    expect(allText(m)).toContain("Footprint · Bid x Ask · USDT · Row $" + M.step.toFixed(1));
    expect(m.texts.some((s) => / x /.test(s))).toBe(true); // "bid x ask" cell numbers
    expect(m.texts.some((s) => /^Whale Trades · \d+ · DEMO DATA$/.test(s))).toBe(true);
  });

  it("price pressure carries a Demo data tag; Flow Radar's rest frame shows an open setup with stop and target", () => {
    for (const view of ["desktop", "phone"] as const) {
      const [pw, ph] = SIZES[view].pp;
      expect(run("pp", pw, ph, CHARTS.pp.rest).texts).toContain("Demo data");
      const [w, h] = SIZES[view].fr;
      const fr = run("fr", w, h, CHARTS.fr.rest);
      expect(fr.texts).toEqual(expect.arrayContaining(["Stop", "Target"]));
      expect(fr.texts.some((s) => / setup$/.test(s))).toBe(true);
      expect(fr.texts).toContain("Demo data");
    }
  });
});

describe("landing v13 page", () => {
  it("lists all 13 tools of the terminal's menu, in its six groups and order, each with its section", () => {
    const menu = TOOL_GROUPS.flatMap((g) => g.rows.map((r) => r.name));
    expect(menu.length).toBe(13);
    expect(GROUPS.map((g) => g.name)).toEqual(TOOL_GROUPS.map((g) => g.title));
    expect(GROUPS.flatMap((g) => g.tools)).toEqual(menu);
    const index = renderToStaticMarkup(createElement(LandingIntro));
    const tools = renderToStaticMarkup(createElement(LandingTools));
    expect(GROUPS.length).toBe(6);
    for (const g of GROUPS) {
      expect(index).toContain(`href="#${g.id}"`);
      expect(tools).toContain(`id="${g.id}"`);
    }
    const norm = (s: string) => s.toLowerCase().replace(/&amp;/g, "&");
    for (const g of TOOL_GROUPS)
      for (const r of g.rows) {
        expect(norm(index)).toContain(r.name.toLowerCase());
        // each tool's caption: its name and the terminal menu's own one-line description
        expect(norm(tools)).toContain(norm(`<b>${r.name}</b><span>`));
        if (r.id !== "Time & Sales") expect(norm(tools)).toContain(norm(r.desc));
      }
    // one canvas per tool figure, each with a runtime spec
    const charts = [...tools.matchAll(/data-chart="(\w+)"/g)].map((m) => m[1]);
    expect(charts).toEqual(["vp", "heat", "dom", "fp", "pp", "dv", "fr"]);
    for (const c of charts) expect(CHART_SPECS[c!]).toBeDefined();
  });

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

  describe("runtime", () => {
    afterEach(() => vi.restoreAllMocks());

    it("starts the loop for visible charts and its cleanup stops every frame, listener and class", () => {
      const root = document.createElement("div");
      root.innerHTML =
        renderToStaticMarkup(createElement(LandingHero, { onOpen: () => {} })) +
        renderToStaticMarkup(createElement(LandingIntro)) +
        renderToStaticMarkup(createElement(LandingTools));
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
      // every canvas sized and drawn once: the hero and the seven tool figures
      expect([...draws].sort()).toEqual([...KINDS].sort());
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
