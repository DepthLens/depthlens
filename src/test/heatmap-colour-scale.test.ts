import { describe, expect, it } from 'vitest';
import { scalePos } from '@/lib/heatmap-pro';
import { colorFor } from '@/lib/heatmap-data';

const lo = 10_000, hi = 5_000_000;
describe('heatmap colour scale', () => {
  it('keeps ordinary depth (200k USDT) dark blue', () => {
    const [r, g, b] = colorFor(scalePos(200_000, lo, hi, 1));
    expect(scalePos(200_000, lo, hi, 1)).toBeLessThan(0.3);
    expect(b).toBeGreaterThan(r); expect(b).toBeGreaterThan(g);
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

describe('heatmap colour schemes', () => {
  const near = (t: number, p: 'bookmap' | 'literal') => colorFor(t, p);
  it('Red = largest runs dark → blue → yellow → red', () => {
    expect(Math.max(...near(0, 'bookmap'))).toBeLessThan(40);
    const [r1, , b1] = near(0.45, 'bookmap'); expect(b1).toBeGreaterThan(r1);
    const [r2, g2, b2] = near(0.73, 'bookmap'); expect(Math.min(r2, g2)).toBeGreaterThan(200); expect(b2).toBeLessThan(90);
    const [r3, g3, b3] = near(1, 'bookmap'); expect(r3).toBe(255); expect(Math.max(g3, b3)).toBeLessThan(60);
  });
  it('the literal order runs white → black → yellow → red', () => {
    expect(Math.min(...near(0, 'literal'))).toBeGreaterThan(230);
    expect(Math.max(...near(0.43, 'literal'))).toBeLessThan(20);
    const [r, g, b] = near(0.74, 'literal'); expect(Math.min(r, g)).toBeGreaterThan(200); expect(b).toBeLessThan(60);
    expect(near(1, 'literal')).toEqual(near(1, 'bookmap'));
  });
  it('the previous look is still there and stays the default of colorFor (front page)', () => {
    expect(colorFor(1)).toEqual(colorFor(1, 'classic'));
    expect(colorFor(1, 'classic')).toEqual([255, 255, 245]);
  });
});
