import { describe, expect, it } from 'vitest';
import { heatPos, recordedLift } from '@/lib/heatmap-pro';
import { HEAT_LOOK } from '@/lib/heatmap-paint';
import { colorFor, heatColor } from '@/lib/heatmap-data';

const lo = 10_000, hi = 5_000_000;
describe('where a resting size sits on the scale', () => {
  it('follows the size itself, so ordinary depth (200k USDT beside 5M) stays near black', () => {
    expect(heatPos(200_000, lo, hi)).toBeLessThan(.05);
    expect(heatPos((lo + hi) / 2, lo, hi)).toBeCloseTo(.5);
    expect(Math.max(...heatColor(heatPos(200_000, lo, hi)))).toBeLessThan(60);
  });
  it('ends at the largest order and starts at the smallest', () => {
    expect([0, lo, hi, hi * 4].map(v => heatPos(v, lo, hi))).toEqual([0, 0, 1, 1]);
  });
  it('a recorded row is lifted to what its order was, never above the total it was saved with', () => {
    expect(recordedLift(3, undefined, .1)).toBe(1); // live rows are never lifted
    expect(recordedLift(3, .5, .1)).toBe(3); expect(recordedLift(9, .5, .1)).toBeCloseTo(5);
    expect(recordedLift(.4, .5, .1)).toBe(1); expect(recordedLift(3, .5, 1)).toBe(1);
  });
});

describe('the one heatmap colour scale', () => {
  // The colour a trader would call each step of the scale, at every contrast.
  const name = ([r, g, b]: number[]) => {
    const max = Math.max(r!, g!, b!), min = Math.min(r!, g!, b!);
    if (max < 60) return 'black'; if (max - min < 45) return 'white';
    if (b === max) return 'blue'; return g! > r! * .85 ? 'yellow' : g! > r! * .4 ? 'orange' : 'red';
  };
  it('runs black → blue → white → yellow → orange → red, calm and at full contrast', () => {
    for (const contrast of [1, 2, 3]) expect([0, .4, .6, .72, .86, 1].map(t => name(heatColor(t, contrast)))).toEqual(['black', 'blue', 'white', 'yellow', 'orange', 'red']);
  });
  it('contrast makes the colours stronger and never moves a size to another colour', () => {
    const spread = (t: number, c: number) => { const v = heatColor(t, c); return Math.max(...v) - Math.min(...v); };
    for (const t of [.3, .46, .72, .79, .86, 1]) expect(spread(t, 3)).toBeGreaterThan(spread(t, 1));
    for (const contrast of [1, 2, 3]) expect(heatColor(0, contrast)).toEqual(heatColor(0));
    expect(spread(1, .3)).toBeLessThan(spread(1, 1)); expect(name(heatColor(1, .3))).toBe('red');
  });
  it('starts from the ground colour, so an empty row and the chart look the same', () => {
    expect(HEAT_LOOK.ground).toBe(`rgb(${heatColor(0).join(',')})`);
  });
  it('leaves the scale of the login page drawing as it was', () => { expect(colorFor(1)).toEqual([255, 255, 245]); });
});
