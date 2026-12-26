import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  attachHold,
  clipTo,
  glideMs,
  HOLD_MS,
  leanFor,
  MAX_LEAN,
  stepLean,
  stretched,
  type Box,
} from "@/lib/motion";

const box = (left: number, right: number): Box => ({ left, right, top: 8, bottom: 40 });

describe("gliding highlight", () => {
  it("cuts the layer down to the button", () => {
    expect(clipTo(box(10, 50), 400, 48, 6)).toBe("inset(8px 350px 8px 10px round 6px)");
  });
  it("stretches over both buttons on the way, front edge first", () => {
    const right = stretched(box(0, 40), box(200, 260));
    expect(right.right).toBe(260);
    expect(right.left).toBeGreaterThan(0);
    expect(right.left).toBeLessThan(60);
    const left = stretched(box(200, 260), box(0, 40));
    expect(left.left).toBe(0);
    expect(left.right).toBeGreaterThan(200);
  });
  it("stays between 300 and 440 ms", () => {
    expect(glideMs(box(0, 40), box(44, 84))).toBeGreaterThanOrEqual(300);
    expect(glideMs(box(0, 40), box(5000, 5040))).toBe(440);
  });
});

describe("leaning price label", () => {
  it("follows the direction and never leans past the limit", () => {
    expect(leanFor(0)).toBe(0);
    expect(leanFor(500)).toBeGreaterThan(0);
    expect(leanFor(1e6)).toBe(MAX_LEAN);
    expect(leanFor(-1e6)).toBe(-MAX_LEAN);
  });
  it("comes back upright after the cursor stops, also with slow frames", () => {
    for (const dt of [1 / 60, 0.05]) {
      let s = { angle: MAX_LEAN, speed: 0 };
      for (let t = 0; t < 1.5; t += dt) s = stepLean(s, 0, dt);
      expect(Math.abs(s.angle)).toBeLessThan(0.05);
    }
  });
});

describe("hold to confirm", () => {
  type Handler = (e: Record<string, unknown>) => void;
  // the smallest button that attachHold needs, so the rule can be checked without a browser
  const button = () => {
    const on = new Map<string, Handler>();
    const attrs = new Set<string>();
    let eaten = false;
    const el = {
      disabled: false,
      setAttribute: (k: string) => attrs.add(k),
      removeAttribute: (k: string) => attrs.delete(k),
      addEventListener: (k: string, f: Handler) => on.set(k, f),
      removeEventListener: (k: string) => on.delete(k),
    };
    const send = (type: string, extra: Record<string, unknown> = {}) => {
      eaten = false;
      on.get(type)?.({
        button: 0,
        preventDefault() {},
        stopPropagation: () => (eaten = true),
        ...extra,
      });
      return eaten;
    };
    return { el: el as unknown as HTMLElement, on, attrs, send };
  };
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("runs once when it is full and swallows the click that follows", () => {
    const b = button();
    const done = vi.fn();
    attachHold(b.el, done);
    b.send("pointerdown");
    expect(b.attrs.has("data-holding")).toBe(true);
    vi.advanceTimersByTime(HOLD_MS + 500);
    expect(done).toHaveBeenCalledTimes(1);
    expect(b.attrs.has("data-holding")).toBe(false);
    b.send("pointerup");
    expect(b.send("click", { detail: 1 })).toBe(true);
    expect(b.send("click", { detail: 1 })).toBe(false);
  });
  it("lets a short click and the keyboard through", () => {
    const b = button();
    const done = vi.fn();
    attachHold(b.el, done);
    b.send("pointerdown");
    b.send("pointerup");
    expect(b.send("click", { detail: 1 })).toBe(false);
    b.send("pointerdown");
    vi.advanceTimersByTime(HOLD_MS);
    expect(b.send("click", { detail: 0 })).toBe(false);
    expect(done).toHaveBeenCalledTimes(1);
  });
  it("does nothing when released early or when the pointer leaves", () => {
    for (const end of ["pointerleave", "pointercancel"]) {
      const b = button();
      const done = vi.fn();
      attachHold(b.el, done);
      b.send("pointerdown");
      vi.advanceTimersByTime(HOLD_MS - 50);
      b.send(end);
      vi.advanceTimersByTime(HOLD_MS);
      expect(done).not.toHaveBeenCalled();
    }
  });
  it("cleans up", () => {
    const b = button();
    const done = vi.fn();
    const stop = attachHold(b.el, done);
    b.send("pointerdown");
    stop();
    vi.advanceTimersByTime(HOLD_MS * 2);
    expect(done).not.toHaveBeenCalled();
    expect(b.on.size).toBe(0);
  });
});
