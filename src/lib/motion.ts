/* Small interface motions (Dec 26), framework-free: the gliding highlight of a button row, hold-to-confirm and the
   leaning price label. Each one runs only when something is pressed or moved, never on a timer or in a chart's
   drawing loop, and does nothing when the system asks for reduced motion or the browser has no Web Animations. */

export type Box = { left: number; top: number; right: number; bottom: number };

export const prefersReducedMotion = () =>
  typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
    : false;

/* ---------------- gliding highlight ---------------- */

const px = (v: number) => `${Math.round(v * 100) / 100}px`;
/** The part of a w x h layer that stays visible, as a rounded clip-path. */
export const clipTo = (b: Box, w: number, h: number, radius: number) =>
  `inset(${px(b.top)} ${px(w - b.right)} ${px(h - b.bottom)} ${px(b.left)} round ${px(radius)})`;

/** The highlight halfway: its front edge has arrived at the new button, its back edge has barely left the old one. */
export function stretched(from: Box, to: Box): Box {
  const lag = 0.2;
  const right = to.left > from.left;
  return {
    left: right ? from.left + (to.left - from.left) * lag : to.left,
    right: right ? to.right : from.right + (to.right - from.right) * lag,
    top: to.top,
    bottom: to.bottom,
  };
}

/** Longer trips take a little longer, within 300 to 440 ms. */
export const glideMs = (from: Box, to: Box) =>
  Math.round(Math.min(440, 300 + Math.abs(to.left - from.left) * 0.35));

/**
 * Slides the accent highlight of a row from one button to another. While it runs, a copy of the row in the accent
 * colours lies over the real one and only the highlight's shape of it is visible, so the text changes colour exactly
 * where the highlight is. The copy is removed at the end; the real buttons are never changed.
 * Returns a function that ends it early, or null when there is nothing to animate.
 */
export function glide(row: HTMLElement, fromValue: string, toValue: string): (() => void) | null {
  if (typeof row.animate !== "function" || prefersReducedMotion()) return null;
  const items = Array.from(row.querySelectorAll<HTMLElement>("[data-glide]")).filter(
    (el) => el.closest("[data-glide-row]") === row,
  );
  const from = items.find((el) => el.dataset["glide"] === fromValue);
  const to = items.find((el) => el.dataset["glide"] === toValue);
  if (!from || !to || from === to) return null;
  const base = row.getBoundingClientRect();
  const dx = base.left + row.clientLeft - row.scrollLeft;
  const dy = base.top + row.clientTop - row.scrollTop;
  const boxOf = (el: HTMLElement): Box => {
    const r = el.getBoundingClientRect();
    return { left: r.left - dx, top: r.top - dy, right: r.right - dx, bottom: r.bottom - dy };
  };
  const a = boxOf(from);
  const b = boxOf(to);
  // hidden rows have no size; on a wrapped row a highlight across two lines would cover other buttons
  if (b.right - b.left < 1 || a.right - a.left < 1 || Math.abs(a.top - b.top) > 4) return null;

  const style = getComputedStyle(to);
  const w = Math.max(row.clientWidth, ...items.map((el) => boxOf(el).right));
  const h = Math.max(row.clientHeight, b.bottom);
  const layer = document.createElement("div");
  layer.className = "glide-layer";
  layer.setAttribute("aria-hidden", "true");
  layer.style.width = px(w);
  layer.style.height = px(h);
  for (const el of items) {
    const r = boxOf(el);
    const copy = document.createElement("span");
    copy.className = "glide-copy";
    copy.innerHTML = el.innerHTML;
    const s = getComputedStyle(el);
    Object.assign(copy.style, {
      left: px(r.left),
      top: px(r.top),
      width: px(r.right - r.left),
      height: px(r.bottom - r.top),
      font: s.font,
      fontWeight: style.fontWeight,
      letterSpacing: s.letterSpacing,
      gap: s.gap,
    });
    layer.appendChild(copy);
  }

  const idle = items.find((el) => el !== from && el !== to);
  row.style.setProperty("--glide-idle", idle ? getComputedStyle(idle).color : "var(--t-muted)");
  from.setAttribute("data-gliding", "");
  to.setAttribute("data-gliding", "");
  row.appendChild(layer);

  const radius = parseFloat(style.borderTopLeftRadius) || 0;
  const run = layer.animate(
    [
      { clipPath: clipTo(a, w, h, radius), easing: "cubic-bezier(.3,.6,.3,1)" },
      {
        clipPath: clipTo(stretched(a, b), w, h, radius),
        offset: 0.45,
        easing: "cubic-bezier(.3,.2,.2,1)",
      },
      { clipPath: clipTo(b, w, h, radius) },
    ],
    { duration: glideMs(a, b), fill: "both" },
  );
  let ended = false;
  const end = () => {
    if (ended) return;
    ended = true;
    layer.remove();
    from.removeAttribute("data-gliding");
    to.removeAttribute("data-gliding");
    row.style.removeProperty("--glide-idle");
    run.cancel();
  };
  run.onfinish = end;
  return end;
}

/* ---------------- hold to confirm ---------------- */

export const HOLD_MS = 900;
/** Pressed longer than this it is a hold: letting go early only drains it and counts as no click. */
const TAP_MS = 350;

/**
 * Holding the button fills it from left to right (`.hold-btn` in styles.css); when it is full `done` runs once.
 * Letting go early drains it again and nothing happens. A short click still reaches the button's own onClick, so the keyboard and a
 * short tap work as before.
 */
export function attachHold(btn: HTMLElement, done: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let eatClick = false;
  let since = 0;
  const stop = () => {
    clearTimeout(timer);
    timer = undefined;
    btn.removeAttribute("data-holding");
  };
  const down = (e: PointerEvent) => {
    if (e.button !== 0 || (btn as HTMLButtonElement).disabled) return;
    stop();
    eatClick = false;
    since = Date.now();
    btn.setAttribute("data-holding", "");
    timer = setTimeout(() => {
      stop();
      eatClick = true;
      done();
    }, HOLD_MS);
  };
  const up = () => {
    if (timer !== undefined && Date.now() - since > TAP_MS) eatClick = true;
    stop();
  };
  const click = (e: MouseEvent) => {
    // detail 0 is the keyboard: it never belongs to a hold
    const eat = eatClick && e.detail > 0;
    eatClick = false;
    if (!eat) return;
    e.preventDefault();
    e.stopPropagation();
  };
  // a long press on a phone would otherwise open the browser's own menu
  const menu = (e: Event) => {
    if (timer !== undefined || eatClick) e.preventDefault();
  };
  btn.addEventListener("pointerdown", down);
  btn.addEventListener("pointerup", up);
  btn.addEventListener("pointerleave", stop);
  btn.addEventListener("pointercancel", stop);
  btn.addEventListener("click", click, true);
  btn.addEventListener("contextmenu", menu);
  return () => {
    stop();
    btn.removeEventListener("pointerdown", down);
    btn.removeEventListener("pointerup", up);
    btn.removeEventListener("pointerleave", stop);
    btn.removeEventListener("pointercancel", stop);
    btn.removeEventListener("click", click, true);
    btn.removeEventListener("contextmenu", menu);
  };
}

/* ---------------- leaning price label ---------------- */

export type Lean = { angle: number; speed: number };
export const MAX_LEAN = 32;

/** The angle a sideways cursor speed (px per second) asks for: it trails behind the movement. */
export const leanFor = (vx: number) => Math.max(-MAX_LEAN, Math.min(MAX_LEAN, vx * 0.022));

/** One step of a spring towards `target`; slightly under-damped, so it swings past upright once and settles. */
export function stepLean(s: Lean, target: number, dt: number): Lean {
  let { angle, speed } = s;
  const n = Math.max(1, Math.ceil(dt / 0.008));
  const h = dt / n;
  for (let i = 0; i < n; i++) {
    speed += ((target - angle) * 260 - speed * 19) * h;
    angle += speed * h;
  }
  return { angle, speed };
}

/**
 * A crosshair with a price label for a demo chart. `priceAt` turns a height inside the figure into the label's text,
 * or null outside the chart. Mouse only. Frames are asked for only while the label is moving or still swinging;
 * `refresh` lets the chart renew the text while the cursor rests and prices move on.
 */
export function attachCrosshair(
  fig: HTMLElement,
  priceAt: (y: number) => string | null,
  reduced: () => boolean = prefersReducedMotion,
): { refresh: () => void; stop: () => void } {
  const box = document.createElement("div");
  box.className = "lp13-cross";
  box.setAttribute("aria-hidden", "true");
  const v = document.createElement("i");
  const hLine = document.createElement("i");
  const tag = document.createElement("b");
  box.append(v, hLine, tag);
  fig.appendChild(box);

  let lean: Lean = { angle: 0, speed: 0 };
  let raf = 0,
    last = 0,
    x = 0,
    y = 0,
    drawnX = 0,
    vx = 0,
    fresh = true;

  const hide = () => {
    box.removeAttribute("data-on");
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    fresh = true;
    lean = { angle: 0, speed: 0 };
  };
  const frame = (now: number) => {
    raf = 0;
    const dt = last ? Math.min((now - last) / 1000, 0.05) : 1 / 60;
    last = now;
    const text = priceAt(y);
    if (text === null) return hide();
    if (tag.textContent !== text) tag.textContent = text;
    const w = fig.clientWidth;
    const side = x > w - 120 ? -1 : 1; // near the right edge the label hangs on the other side
    // speed fades out over a few frames, so a pause lets the label swing back upright
    vx += ((x - drawnX) / dt - vx) * Math.min(1, dt * 18);
    drawnX = x;
    lean = reduced() ? { angle: 0, speed: 0 } : stepLean(lean, leanFor(vx), dt);
    v.style.transform = `translateX(${px(x)})`;
    hLine.style.transform = `translateY(${px(y)})`;
    tag.style.transform = `translate(${px(x + side * 14)}, ${px(y - 14)}) translate(${side > 0 ? "0" : "-100%"}, -100%) rotate(${lean.angle.toFixed(2)}deg)`;
    tag.style.transformOrigin = side > 0 ? "0% 100%" : "100% 100%";
    box.setAttribute("data-on", "");
    if (Math.abs(vx) > 2 || Math.abs(lean.angle) > 0.05 || Math.abs(lean.speed) > 0.5) ask();
    else last = 0;
  };
  const ask = () => {
    if (!raf) raf = requestAnimationFrame(frame);
  };
  const move = (e: PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    const r = fig.getBoundingClientRect();
    x = e.clientX - r.left;
    y = e.clientY - r.top;
    if (fresh) {
      fresh = false;
      drawnX = x;
      vx = 0;
      last = 0;
    }
    ask();
  };
  fig.addEventListener("pointermove", move);
  fig.addEventListener("pointerleave", hide);
  return {
    refresh: () => {
      if (fresh) return;
      const text = priceAt(y);
      if (text !== null && tag.textContent !== text) tag.textContent = text;
    },
    stop: () => {
      hide();
      fig.removeEventListener("pointermove", move);
      fig.removeEventListener("pointerleave", hide);
      box.remove();
    },
  };
}
