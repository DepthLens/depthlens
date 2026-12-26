/* Landing (v13) runtime: sizing, visibility, one rAF loop, frame-rate caps, tab-hidden pause, reduced motion,
   hero replay, debounced resize and the text reveals. Framework-free port of the approved preview's page.js;
   mountLanding() starts it for one page root and returns a cleanup that stops every loop, observer and listener. */
import { CHARTS } from "@/lib/landing13/tools";
import { attachCrosshair } from "@/lib/motion";
import { resetMeasure } from "@/lib/landing13/kit";
import type { Ctx } from "@/lib/landing13/types";

/** story: plays once, then stays quietly alive at idleFps; replays after it was scrolled fully out and comes back.
 *  loop: runs while visible, from its composed rest frame. */
type Mode = "story" | "loop";
type Spec = {
  build: (w: number, h: number) => unknown;
  draw: (ctx: Ctx, w: number, h: number, t: number, model: unknown, dpr: number) => void;
  /** price label under the cursor at height y; charts without it have no crosshair */
  priceAt?: (w: number, h: number, t: number, model: unknown, y: number) => string | null;
  mode: Mode;
  end?: number;
  rest: number;
  fps: number;
  idleFps?: number;
};
function spec<M>(s: {
  build: (w: number, h: number) => M;
  draw: (ctx: Ctx, w: number, h: number, t: number, model: M, dpr: number) => void;
  priceAt?: (w: number, h: number, t: number, model: M, y: number) => string | null;
  mode: Mode;
  end?: number;
  rest: number;
  fps: number;
  idleFps?: number;
}): Spec {
  return s as unknown as Spec;
}

/** canvas[data-chart] name -> chart: the hero and the 7 tool figures (13 tools in 6 groups). */
export const CHART_SPECS: Record<string, Spec> = {
  hero: spec(CHARTS.hero),
  vp: spec(CHARTS.vp),
  heat: spec(CHARTS.heat),
  dom: spec(CHARTS.dom),
  fp: spec(CHARTS.fp),
  pp: spec(CHARTS.pp),
  dv: spec(CHARTS.dv),
  fr: spec(CHARTS.fr),
};

type Chart = {
  cv: HTMLCanvasElement;
  ctx: Ctx | null;
  spec: Spec;
  w: number;
  h: number;
  dpr: number;
  model: unknown;
  visible: boolean;
  started: boolean;
  leftView: boolean;
  t: number;
  lastDraw: number;
  cross: ReturnType<typeof attachCrosshair> | null;
};

export type MountOptions = {
  /** true: text reveals animate even when already on screen (the page was just created on the client, like the
   *  preview). false: the page was server-rendered and already painted, so what is on screen stays shown. */
  entrance?: boolean;
};

export function mountLanding(root: HTMLElement, opts: MountOptions = {}): () => void {
  const win = window;
  const doc = document;
  let disposed = false;
  root.classList.add("js");

  const mq: Pick<MediaQueryList, "matches"> & Partial<MediaQueryList> = win.matchMedia
    ? win.matchMedia("(prefers-reduced-motion: reduce)")
    : { matches: false };
  let reduce = mq.matches;

  const reveals = Array.from(root.querySelectorAll<HTMLElement>(".rv"));
  const charts: Chart[] = [];
  const nodes = root.querySelectorAll<HTMLCanvasElement>("canvas[data-chart]");
  for (const cv of Array.from(nodes)) {
    const s = CHART_SPECS[cv.getAttribute("data-chart") ?? ""];
    if (!s) continue;
    charts.push({
      cv,
      ctx: cv.getContext("2d"),
      spec: s,
      w: 0,
      h: 0,
      dpr: 1,
      model: null,
      visible: false,
      started: false,
      leftView: false,
      t: s.mode === "loop" ? s.rest : 0, // loops start from their composed rest frame
      lastDraw: 0,
      cross: null,
    });
  }

  function size(c: Chart) {
    const parent = c.cv.parentElement;
    if (!parent) return false;
    const r = parent.getBoundingClientRect();
    const w = Math.round(r.width),
      h = Math.round(r.height);
    const dpr = Math.min(win.devicePixelRatio || 1, 2);
    if (w < 10 || h < 10) return false;
    if (w === c.w && h === c.h && dpr === c.dpr && c.model) return false;
    c.w = w;
    c.h = h;
    c.dpr = dpr;
    c.cv.width = Math.round(w * dpr);
    c.cv.height = Math.round(h * dpr);
    c.model = c.spec.build(w, h);
    return true;
  }

  function paint(c: Chart, t: number) {
    if (!c.model || !c.ctx) return;
    const ctx = c.ctx;
    ctx.setTransform(c.dpr, 0, 0, c.dpr, 0, 0);
    c.spec.draw(ctx, c.w, c.h, t, c.model, c.dpr);
    c.cross?.refresh();
  }

  const currentT = (c: Chart) => (reduce ? c.spec.rest : c.t);

  // crosshair with a price label that leans with the cursor's speed, on the charts that can name a price
  for (const c of charts) {
    const priceAt = c.spec.priceAt;
    const fig = c.cv.parentElement;
    if (!priceAt || !fig) continue;
    c.cross = attachCrosshair(
      fig,
      (y) => (c.model ? priceAt(c.w, c.h, currentT(c), c.model, y) : null),
      () => reduce,
    );
  }

  function resizeAll() {
    for (const c of charts) if (size(c)) paint(c, currentT(c));
  }

  // one loop for everything; only charts in view are drawn
  let raf = 0,
    last = 0;
  function needsFrames() {
    if (disposed || reduce || doc.hidden) return false;
    for (const c of charts) if (c.visible && c.started) return true;
    return false;
  }
  function frame(now: number) {
    raf = 0;
    if (disposed) return;
    if (reduce || doc.hidden) {
      last = 0;
      return;
    }
    const dt = last ? Math.min((now - last) / 1000, 0.1) : 0;
    last = now;
    for (const c of charts) {
      if (!c.visible || !c.started) continue;
      c.t += dt;
      const end = c.spec.end ?? c.spec.rest;
      const fps = Math.min(
        30,
        c.spec.mode === "story" && c.t > end ? (c.spec.idleFps ?? c.spec.fps) : c.spec.fps,
      );
      if (now - c.lastDraw < 1000 / fps - 2) continue;
      c.lastDraw = now;
      paint(c, c.t);
    }
    kick();
  }
  function kick() {
    if (!raf && needsFrames()) raf = win.requestAnimationFrame(frame);
    if (!raf) last = 0;
  }

  function setVisible(c: Chart, v: boolean, gone: boolean) {
    if (c.spec.mode === "story") {
      if (gone && c.started) c.leftView = true; // fully out of view: the story plays again on return
      if (v && c.leftView && !reduce) {
        c.leftView = false;
        c.t = 0;
        c.lastDraw = 0;
      }
    }
    c.visible = v;
    if (v && !c.started) c.started = true;
    kick();
  }

  const observers: IntersectionObserver[] = [];
  if ("IntersectionObserver" in win) {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          for (const c of charts) {
            if (c.cv === e.target)
              setVisible(c, e.isIntersecting && e.intersectionRatio > 0.2, !e.isIntersecting);
          }
        }
      },
      { threshold: [0, 0.2, 0.5] },
    );
    observers.push(io);
    for (const c of charts) io.observe(c.cv);
  } else {
    for (const c of charts) setVisible(c, true, false);
  }

  const onVisibility = () => {
    last = 0;
    kick();
  };
  doc.addEventListener("visibilitychange", onVisibility);
  const onReduce = (e: { matches: boolean }) => {
    reduce = e.matches;
    for (const c of charts) paint(c, currentT(c));
    kick();
  };
  if (mq.addEventListener) mq.addEventListener("change", onReduce);
  else if (mq.addListener) mq.addListener(onReduce);

  let rt: ReturnType<typeof setTimeout> | undefined;
  const onResize = () => {
    clearTimeout(rt);
    rt = setTimeout(resizeAll, 120);
  };
  win.addEventListener("resize", onResize);

  // text reveals
  if (reduce || !("IntersectionObserver" in win)) {
    for (const el of reveals) el.classList.add("in");
  } else {
    if (!opts.entrance) {
      // already painted by the server: whatever is on screen now stays shown (no flash out and back in)
      const vh = win.innerHeight;
      for (const el of reveals)
        if (el.getBoundingClientRect().top < vh * 0.92) el.classList.add("in");
    }
    const io2 = new IntersectionObserver(
      (es) => {
        for (const e of es) {
          if (e.isIntersecting) {
            e.target.classList.add("in");
            io2.unobserve(e.target);
          }
        }
      },
      { rootMargin: "0px 0px -8% 0px" },
    );
    observers.push(io2);
    for (const el of reveals) {
      if (el.classList.contains("in")) continue;
      // stagger siblings in the hero
      if (el.closest(".lp13-hero-copy") && el.parentElement)
        el.style.transitionDelay =
          0.15 + 0.12 * Array.prototype.indexOf.call(el.parentElement.children, el) + "s";
      io2.observe(el);
    }
  }

  resizeAll();
  kick();
  const fonts = (doc as Document & { fonts?: FontFaceSet }).fonts;
  if (fonts && fonts.ready) {
    void fonts.ready.then(() => {
      if (disposed) return;
      // chart text uses the page fonts: rebuild once they are in
      resetMeasure();
      for (const c of charts) c.w = 0;
      resizeAll();
    });
  }

  return () => {
    disposed = true;
    if (raf) win.cancelAnimationFrame(raf);
    raf = 0;
    clearTimeout(rt);
    for (const o of observers) o.disconnect();
    for (const c of charts) c.cross?.stop();
    doc.removeEventListener("visibilitychange", onVisibility);
    if (mq.removeEventListener) mq.removeEventListener("change", onReduce);
    else if (mq.removeListener) mq.removeListener(onReduce);
    win.removeEventListener("resize", onResize);
    root.classList.remove("js");
    for (const el of reveals) el.style.transitionDelay = "";
  };
}
