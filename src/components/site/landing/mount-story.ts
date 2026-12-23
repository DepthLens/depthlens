// Framework-free mount for the landing story: one sticky canvas that is the hero, the scroll story and the
// touchable terminal. Used by LandingStory.tsx (React) and by the standalone preview page. Returns a cleanup.
import {
  DEFAULT_TOOLS,
  LIVE_CANDLE_S,
  LIVE_ON,
  candleTime,
  createGfx,
  storyMid,
  STORY,
  geom,
  heroAt,
  liveAt,
  mixCam,
  paintChart,
  readouts,
  sharedWorld,
  storyCam,
  storyKeys,
  termCam,
  fmtN,
  fmtP,
  type Cam,
  type CanvasLike,
  type Gfx,
  type Layout,
  type PaintOut,
  type Tools,
} from "@/lib/landing/scene";

/** Progress from which the terminal takes pointer and keyboard input (just before the last keyframe). */
const TERM_ON = (STORY.k[4] ?? 1) - 0.01;
/** Text crossfade length (share of the story): short, so a stop almost never lands on half-faded text. */
const XF = 0.014;
/** Story height in viewports (desktop, phone). */
const STORY_VH = [4.6, 4.4];
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const smooth = (u: number) => {
  const x = clamp(u, 0, 1);
  return x * x * (3 - 2 * x);
};

/** Stage layout for a viewport: phone below 760 px wide. Exported for tests and frame rendering. */
export function stageLayout(w: number, h: number): Layout {
  const phone = w < 760;
  if (phone) {
    // five tool rows under the chart; short phones put them in two columns
    const rowsH = h < 760 ? 3 * 52 + 18 : 5 * 44 + 22;
    const y = 112;
    return { w, h, phone, term: { x: 0, y, w, h: Math.max(260, h - y - rowsH) } };
  }
  const m = Math.max(32, Math.round((w - 1440) / 2));
  const colW = clamp(Math.round(w * 0.23), 260, 340);
  const y = 76;
  return { w, h, phone, term: { x: m, y, w: w - 2 * m - colW - 28, h: Math.max(300, h - y - 28) } };
}

/** Scroll progress snapped to the nearest still scene (reduced motion: jump cuts, no scroll-driven movement). */
export function snapProgress(p: number) {
  const k = STORY.k,
    hold = STORY.hold;
  let s = 0;
  for (let i = 1; i < k.length; i++) if (p >= ((hold[i - 1] ?? 0) + (k[i] ?? 0)) / 2) s = i;
  return s === k.length - 1 ? 1 : (k[s] ?? 0);
}

/** Opacity of each overlay (hero text, three captions, terminal UI) at progress p. Each text stays at full strength
 *  through its scene's hold and the first half of the move out; texts hand over at the move's midpoint. */
export function overlayAlpha(p: number) {
  const inA = (q: number) => smooth((p - q) / XF);
  const outA = (q: number) => 1 - smooth((p - (q - XF)) / XF);
  return {
    hero: outA(storyMid(0)),
    caps: [
      inA(storyMid(0)) * outA(storyMid(1)),
      inA(storyMid(1)) * outA(storyMid(2)),
      inA(storyMid(2)) * outA(storyMid(3)),
    ],
    term: smooth((p - (TERM_ON - 0.03)) / 0.02),
  };
}

export function mountStory(root: HTMLElement): () => void {
  const stage = root.querySelector<HTMLElement>("[data-lp-stage]");
  const canvas = root.querySelector<HTMLCanvasElement>("[data-lp-canvas]");
  let ctx = canvas?.getContext("2d");
  if (!stage || !canvas || !ctx) return () => {};
  const world = sharedWorld();
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  let reduced = mq.matches;

  const heroEl = root.querySelector<HTMLElement>("[data-lp-hero]");
  const countEl = root.querySelector<HTMLElement>("[data-lp-count]");
  const caps = Array.from(root.querySelectorAll<HTMLElement>("[data-lp-cap]"));
  const termEl = root.querySelector<HTMLElement>("[data-lp-term]");
  const insetX = root.querySelector<HTMLButtonElement>("[data-lp-inset-x]");
  const toolEls = Array.from(root.querySelectorAll<HTMLElement>("[data-lp-tool]"));
  const readEls = Array.from(root.querySelectorAll<HTMLElement>("[data-lp-read]"));
  const clockEl = root.querySelector<HTMLElement>("[data-lp-clock]");

  let L: Layout = stageLayout(1280, 800);
  let dpr = 1;
  const makeCanvas = (w: number, h: number): CanvasLike => {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
  };
  let gfx: Gfx = createGfx(makeCanvas, 1);
  let docTop = 0;
  let lastW = 0,
    lastH = 0;
  let p = 0,
    pS = 0;
  let t = 0,
    liveT = 0;
  const tools: Tools = { ...DEFAULT_TOOLS };
  let termSm: Cam | null = null;
  let cam: Cam | null = null;
  let cross: { x: number; y: number } | null = null;
  let inset: { i: number; p: number } | null = null;
  let keyI: number | null = null;
  let out: PaintOut | null = null;
  let termOn = false;
  let lastCount = -1;
  let readAt = -1;
  const shown = new Map<HTMLElement, number>();

  function layout() {
    const w = stage!.clientWidth || window.innerWidth;
    const h = window.innerHeight;
    // phones resize the viewport when the URL bar shows or hides; only re-lay out on a real change
    if (w === lastW && Math.abs(h - lastH) < 120 && lastH) return;
    lastW = w;
    lastH = h;
    L = stageLayout(w, h);
    termSm = null;
    const d = Math.min(2, window.devicePixelRatio || 1);
    if (d !== dpr) {
      dpr = d;
      gfx = createGfx(makeCanvas, dpr); // sphere sprites are drawn at the screen's pixel ratio
    }
    canvas!.width = Math.round(w * dpr);
    canvas!.height = Math.round(h * dpr);
    canvas!.style.width = w + "px";
    canvas!.style.height = h + "px";
    ctx = canvas!.getContext("2d") ?? ctx; // same context in browsers; re-read after the resize
    stage!.style.height = h + "px";
    root.style.height = Math.round(h * (L.phone ? STORY_VH[1]! : STORY_VH[0]!)) + "px";
    const s = stage!.style;
    s.setProperty("--tx", L.term.x + "px");
    s.setProperty("--ty", L.term.y + "px");
    s.setProperty("--tw", L.term.w + "px");
    s.setProperty("--th", L.term.h + "px");
    root.classList.toggle("is-phone", L.phone);
    docTop = root.getBoundingClientRect().top + window.scrollY;
  }

  function readScroll() {
    const span = Math.max(1, root.offsetHeight - L.h);
    const raw = clamp((window.scrollY - docTop) / span, 0, 1);
    p = reduced ? snapProgress(raw) : raw;
  }

  function setAlpha(el: HTMLElement | null, a: number) {
    if (!el) return;
    const prev = shown.get(el) ?? -1;
    if (Math.abs(prev - a) < 0.01 && !(a === 0 && prev !== 0) && !(a === 1 && prev !== 1)) return;
    shown.set(el, a);
    el.style.opacity = a.toFixed(3);
    el.style.visibility = a < 0.01 ? "hidden" : "visible";
    el.style.transform = reduced ? "" : "translate3d(0," + ((1 - a) * 14).toFixed(1) + "px,0)";
  }

  function draw(dt: number) {
    if (!reduced) {
      t += dt;
      pS += (p - pS) * (1 - Math.exp(-dt * 14));
      if (Math.abs(p - pS) < 0.0004) pS = p;
    } else pS = p;
    const on = pS >= TERM_ON;
    // the book keeps recording from the move into the heatmap on: the heatmap chapter and the terminal run live
    if (pS >= LIVE_ON && !reduced) liveT += dt;
    const target = termCam(world, L.term, tools, liveT, L.phone);
    termSm = termSm && !reduced ? mixCam(termSm, target, 1 - Math.exp(-dt * 7)) : target;
    const c = storyCam(storyKeys(world, L, liveT), termSm, pS);
    const ha = heroAt(t, pS, reduced);
    c.tick *= ha.fade;
    c.prof *= ha.fade;
    c.lane *= ha.fade;
    cam = c;
    if (inset && inset.p < 1) inset.p = reduced ? 1 : Math.min(1, inset.p + dt / 0.28);
    ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
    out = paintChart(ctx!, L.w, L.h, {
      world,
      cam: c,
      t,
      phone: L.phone,
      b: ha.b,
      fold: ha.fold,
      liveT,
      cross: on ? cross : null,
      inset: on ? inset : null,
      still: reduced,
      gfx,
    });
    // overlays
    const a = overlayAlpha(pS);
    setAlpha(heroEl, a.hero);
    caps.forEach((el, i) => setAlpha(el, a.caps[i] ?? 0));
    setAlpha(termEl, a.term);
    if (on !== termOn) {
      termOn = on;
      root.classList.toggle("is-term", on);
      canvas!.tabIndex = on ? 0 : -1;
      if (!on) {
        cross = null;
        inset = null;
      }
    }
    if (countEl && out.hero.n !== lastCount && pS < 0.1) {
      lastCount = out.hero.n;
      countEl.textContent = String(out.hero.n);
    }
    if (insetX) {
      const b = on && inset ? out.insetBox : null;
      insetX.hidden = !b;
      if (b) {
        insetX.style.left = b.x + b.w - 44 + "px";
        insetX.style.top = b.y + "px";
      }
    }
    if (on && (readAt < 0 || Math.abs(liveT - readAt) > 0.25)) {
      readAt = liveT;
      const r = readouts(world, liveT);
      for (const el of readEls) {
        const id = el.dataset["lpRead"];
        const v =
          id === "cvd"
            ? (r.cvd >= 0 ? "+" : "\u2212") + fmtN(Math.abs(r.cvd), 1) + " BTC"
            : id === "vp"
              ? "POC " + fmtP(r.poc)
              : id === "whales"
                ? r.whale
                : id === "liq"
                  ? r.liq
                  : id === "radar"
                    ? r.radar
                    : "";
        if (el.textContent !== v) el.textContent = v;
      }
      if (clockEl) {
        const { last } = liveAt(liveT);
        clockEl.textContent =
          "Replay " +
          Math.round(60 / LIVE_CANDLE_S) +
          "\u00d7 \u00b7 " +
          candleTime(last) +
          " candle forming";
      }
    }
  }

  // ---- loop (only while the story is on screen and motion is allowed)
  let raf = 0,
    prevT = 0,
    visible = true,
    pending = 0;
  function tick(now: number) {
    const dt = prevT ? Math.min(0.05, (now - prevT) / 1000) : 0;
    prevT = now;
    readScroll();
    draw(dt);
    raf = requestAnimationFrame(tick);
  }
  function start() {
    if (raf || reduced || !visible || document.hidden) return;
    prevT = 0;
    raf = requestAnimationFrame(tick);
  }
  function stop() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }
  /** One still frame (reduced motion, or an interaction while paused). */
  function once() {
    if (raf || pending) return;
    pending = requestAnimationFrame(() => {
      pending = 0;
      readScroll();
      draw(0);
    });
  }

  // ---- terminal interaction
  function local(e: { clientX: number; clientY: number }) {
    const r = canvas!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  function inPlot(x: number, y: number) {
    const c = cam;
    return !!c && x >= c.x0 && x <= c.x1 && y >= c.y0 && y <= c.y1;
  }
  function onMove(e: PointerEvent) {
    if (!termOn) return;
    const q = local(e);
    cross = inPlot(q.x, q.y) ? q : null;
    keyI = null;
    once();
  }
  function onLeave() {
    if (!termOn) return;
    cross = null;
    once();
  }
  function openAt(i: number | null) {
    if (i === null) return;
    inset = { i, p: reduced ? 1 : 0 };
    once();
  }
  function onClick(e: MouseEvent) {
    if (!termOn) return;
    const q = local(e);
    const b = out?.insetBox;
    if (inset && b && q.x >= b.x && q.x <= b.x + b.w && q.y >= b.y && q.y <= b.y + b.h) {
      if (q.x >= b.x + b.w - 34 && q.y <= b.y + 30) inset = null;
      once();
      return;
    }
    if (!inPlot(q.x, q.y)) {
      inset = null;
      once();
      return;
    }
    cross = q;
    readScroll();
    draw(0);
    openAt(out?.hover ?? null);
  }
  function onKey(e: KeyboardEvent) {
    if (!termOn || !cam) return;
    const g = geom(cam);
    const last = liveAt(liveT).last;
    const first = Math.max(0, Math.ceil(g.I(cam.x0 + 4)));
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      keyI = clamp((keyI ?? last) + (e.key === "ArrowLeft" ? -1 : 1), first, last);
      const k = world.candles[keyI];
      cross = k ? { x: g.X(keyI), y: g.Y(k.c) } : null;
      once();
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openAt(keyI ?? out?.hover ?? last - 1);
    } else if (e.key === "Escape" && inset) {
      e.preventDefault();
      inset = null;
      once();
    }
  }
  function onInsetX() {
    inset = null;
    canvas!.focus();
    once();
  }
  function syncTools() {
    for (const el of toolEls) {
      const id = el.dataset["lpTool"] as keyof Tools | undefined;
      if (id) el.setAttribute("aria-pressed", String(tools[id]));
    }
  }
  const toolHandlers = toolEls.map((el) => {
    const h = () => {
      const id = el.dataset["lpTool"] as keyof Tools | undefined;
      if (!id || !(id in tools)) return;
      tools[id] = !tools[id];
      syncTools();
      once();
    };
    el.addEventListener("click", h);
    return h;
  });
  syncTools();

  // ---- wiring
  const onScroll = () => {
    if (reduced || !raf) once();
  };
  const onResize = () => {
    layout();
    once();
  };
  const onVis = () => (document.hidden ? stop() : start());
  const onMq = () => {
    reduced = mq.matches;
    shown.clear();
    stop();
    start();
    once();
  };
  const io =
    typeof IntersectionObserver !== "undefined"
      ? new IntersectionObserver((en) => {
          for (const x of en) visible = x.isIntersecting;
          if (visible) start();
          else stop();
        })
      : null;
  io?.observe(root);
  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(onResize) : null;
  ro?.observe(stage);
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onResize);
  document.addEventListener("visibilitychange", onVis);
  mq.addEventListener?.("change", onMq);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerleave", onLeave);
  canvas.addEventListener("click", onClick);
  canvas.addEventListener("keydown", onKey);
  insetX?.addEventListener("click", onInsetX);

  layout();
  readScroll();
  pS = p;
  draw(0);
  start();

  return () => {
    stop();
    if (pending) cancelAnimationFrame(pending);
    io?.disconnect();
    ro?.disconnect();
    window.removeEventListener("scroll", onScroll);
    window.removeEventListener("resize", onResize);
    document.removeEventListener("visibilitychange", onVis);
    mq.removeEventListener?.("change", onMq);
    canvas.removeEventListener("pointermove", onMove);
    canvas.removeEventListener("pointerleave", onLeave);
    canvas.removeEventListener("click", onClick);
    canvas.removeEventListener("keydown", onKey);
    insetX?.removeEventListener("click", onInsetX);
    toolEls.forEach((el, i) => {
      const h = toolHandlers[i];
      if (h) el.removeEventListener("click", h);
    });
  };
}
