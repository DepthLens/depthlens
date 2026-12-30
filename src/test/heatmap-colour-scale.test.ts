import { describe, expect, it } from 'vitest';
import { USUAL_POS, heatPos, heldPos, priceScale, recordedLift, scaleColumns } from '@/lib/heatmap-pro';
import { HEAT_LOOK } from '@/lib/heatmap-paint';
import { colorFor, heatColor } from '@/lib/heatmap-data';

const lo = 10_000, hi = 5_000_000;
describe('where a resting size sits on the scale', () => {
  it('follows the size itself, so ordinary depth (200k USDT beside 5M) stays dark blue, far from yellow', () => {
    expect(heatPos(200_000, lo, hi)).toBeLessThan(.05);
    expect(heatPos((lo + hi) / 2, lo, hi)).toBeCloseTo(.5);
    const [r, g, b] = heatColor(heatPos(200_000, lo, hi)); expect(r).toBeLessThan(30); expect(b).toBeGreaterThan(g); expect(b).toBeLessThan(145);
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

describe('the colour range at every time zoom', () => {
  const N = 400, mid = 35_000;
  // One book: small orders in every 0.1 row and a large one here and there. A saved row spreads its total over five buckets.
  const live = (time: number, big = 60) => ({ time, origin: mid - N / 2, price: mid / 10, trades: new Map(), data: Float32Array.from({ length: N }, (_, i) => i % big === 7 ? 900_000 : 2_000 + (i * 37 % 90) * 300) }) as never;
  const saved = (time: number, big = 12, size = 180_000) => ({ time, origin: mid - N / 2, price: mid / 10, trades: new Map(), rowStep: .5, recorded: true, data: Float32Array.from({ length: N }, (_, i) => Math.floor(i / 5) % big === 1 ? size : 3_000 + (Math.floor(i / 5) * 37 % 90) * 200) }) as never;
  const second = Array.from({ length: 60 }, (_, i) => live(1e6 + i * 1000)), hour = Array.from({ length: 200 }, (_, i) => saved(i * 1000));
  const scale = priceScale(null, scaleColumns(hour, second), 1, 25, 97, 0)!;
  it('is measured on the live seconds themselves, not on the few joined columns a long window leaves', () => {
    const joined = live(1e6, 3);
    expect(scaleColumns([...hour, joined], second)).toHaveLength(260);
    expect(priceScale(null, scaleColumns([...hour, joined], second), 1, 25, 97, 0)).toMatchObject({ lo: scale.lo, hi: scale.hi });
    expect(scaleColumns(hour, [])).toHaveLength(200);
  });
  it('zoomed in on a few saved books full of large orders, their colours stay as they were', () => {
    const close = priceScale(scale, scaleColumns([saved(10_000, 2, 900_000), saved(11_000, 2, 900_000)], second), 1, 25, 97, 9_000)!;
    expect(close).toMatchObject({ lift: scale.lift, usual: scale.usual, joined: true });
  });
  it('the usual row is brought to the edge of black, a large order keeps its colour and a larger one never looks smaller', () => {
    for (const usual of [.07, .1, .2, .33, .9]) {
      const held = heldPos(usual), steps = Array.from({ length: 101 }, (_, i) => held(i / 100));
      if (usual < .5) expect(held(usual)).toBeCloseTo(USUAL_POS);
      expect(held(1)).toBe(1); expect(held(0)).toBe(0);
      steps.forEach((v, i) => { if (i) expect(v).toBeGreaterThanOrEqual(steps[i - 1]!); });
    }
    expect(heldPos(.07)(.5)).toBe(.5); expect(heldPos(.005)(.1)).toBe(.1); expect(heldPos()(.1)).toBe(.1);
  });
  it('live rows and saved rows both have their usual one there, so neither half is a flat blue', () => {
    expect(scale.usual).toBeGreaterThan(0); expect(scale.liveUsual).toBeGreaterThan(0);
    for (const [col, usual, lift] of [[live(0) as never as { data: Float32Array }, scale.liveUsual, 1], [saved(0) as never as { data: Float32Array }, scale.usual, scale.lift]] as const) {
      const at = [...col.data].map(v => heldPos(usual)(heatPos(v * lift, scale.lo, scale.hi)));
      expect(at.filter(v => v <= USUAL_POS * 1.05).length / at.length).toBeGreaterThan(.4); expect(Math.max(...at)).toBeGreaterThan(.55);
    }
  });
});
