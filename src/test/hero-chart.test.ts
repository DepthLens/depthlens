import { describe, expect, it } from "vitest";
import { heroScene } from "@/lib/hero-scene";

describe("landing hero chart scene", () => {
  const { BARS, FP, R, WALL, liquidity, imbalance } = heroScene;
  it("price stalls under the ask wall: only the stalled candle touches it", () => {
    BARS.forEach((b, i) => {
      if (i === R) expect(b.h).toBeGreaterThanOrEqual(WALL);
      else expect(b.h).toBeLessThan(WALL);
    });
    expect(BARS[R]!.c).toBeLessThan(WALL);
    expect(BARS[BARS.length - 1]!.c).toBeLessThan(BARS[R]!.c);
  });
  it("candles are well formed and continuous", () => {
    BARS.forEach((b, i) => {
      expect(b.h).toBeGreaterThanOrEqual(Math.max(b.o, b.c));
      expect(b.l).toBeLessThanOrEqual(Math.min(b.o, b.c));
      if (i) expect(b.o).toBe(BARS[i - 1]!.c);
    });
  });
  it("the footprint rows sit inside the stalled candle and show sellers at the wall", () => {
    const b = BARS[R]!;
    FP.forEach(([p]) => {
      expect(p).toBeGreaterThanOrEqual(Math.floor(b.l / 10) * 10);
      expect(p).toBeLessThanOrEqual(b.h);
    });
    const top = FP.length - 2;
    expect(imbalance(top).sell).toBe(true);
  });
  it("the wall is the brightest level in the heatmap", () => {
    const wallRow = (WALL - 63820) / 5;
    for (let col = 0; col < 176; col += 11) expect(liquidity(col, wallRow)).toBeGreaterThan(0.8);
  });
});
