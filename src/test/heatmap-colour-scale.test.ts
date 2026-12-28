import { describe, expect, it } from 'vitest';
import { scalePos } from '@/lib/heatmap-pro';
import { HEAT_LOOK } from '@/lib/heatmap-paint';
import { colorFor, heatColor } from '@/lib/heatmap-data';

const lo = 10_000, hi = 5_000_000;
describe('heatmap colour scale', () => {
  it('keeps ordinary depth (200k USDT) dark and without a tint', () => {
    const c = heatColor(scalePos(200_000, lo, hi, 1));
    expect(scalePos(200_000, lo, hi, 1)).toBeLessThan(0.3);
    expect(Math.max(...c)).toBeLessThan(60); expect(Math.max(...c) - Math.min(...c)).toBeLessThan(8);
  });
  it('lets the largest wall reach the brightest colour', () => {
    expect(scalePos(hi, lo, hi, 1)).toBe(1);
    expect(scalePos(hi, lo, hi, 1)).toBeGreaterThan(scalePos(1_500_000, lo, hi, 1));
  });
  it('contrast slider brightens and darkens smoothly', () => {
    const v = 800_000;
    expect(scalePos(v, lo, hi, 2)).toBeGreaterThan(scalePos(v, lo, hi, 1));
    expect(scalePos(v, lo, hi, 0.5)).toBeLessThan(scalePos(v, lo, hi, 1));
  });
  it('empty levels stay at zero', () => { expect(scalePos(0, lo, hi, 1)).toBe(0); });
});

describe('the one heatmap colour scale', () => {
  const steps = Array.from({ length: 201 }, (_, i) => heatColor(i / 200));
  it('runs black → soft white → yellow → orange → red', () => {
    expect(Math.max(...heatColor(0))).toBeLessThan(20);
    const white = heatColor(.6); expect(Math.min(...white)).toBeGreaterThan(150); expect(Math.max(...white)).toBeLessThan(200);
    const [r2, g2, b2] = heatColor(.7); expect(Math.min(r2, g2)).toBeGreaterThan(160); expect(b2).toBeLessThan(60);
    const [r3, g3, b3] = heatColor(.83); expect(r3).toBeGreaterThan(g3 * 1.8); expect(g3).toBeGreaterThan(80); expect(b3).toBeLessThan(40);
    const [r4, g4, b4] = heatColor(1); expect(r4).toBeGreaterThan(210); expect(Math.max(g4, b4)).toBeLessThan(40);
  });
  it('has no blue or teal anywhere', () => { for (const [r, , b] of steps) expect(b - r).toBeLessThanOrEqual(5); });
  it('starts from the ground colour, so an empty row and the chart look the same', () => {
    expect(HEAT_LOOK.ground).toBe(`rgb(${heatColor(0).join(',')})`);
  });
  it('leaves the scale of the login and front page drawings as it was', () => { expect(colorFor(1)).toEqual([255, 255, 245]); });
});
