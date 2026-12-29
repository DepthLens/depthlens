import { describe, expect, it } from 'vitest';
import { BUBBLE_SCALE, DEFAULT_PRO, HEATMAP_LOOK, restoreProSettings } from '@/lib/heatmap-pro';

describe('Heatmap bubble size', () => {
  it('starts at the standard size, also for a browser that saved its settings before this existed', () => {
    expect(DEFAULT_PRO.bubbleScale).toBe(1);
    expect(restoreProSettings(null).bubbleScale).toBe(1);
    const old = restoreProSettings(JSON.stringify({ look: HEATMAP_LOOK, contrast: 1.8, candles: false }));
    expect([old.bubbleScale, old.contrast, old.candles]).toEqual([1, 1.8, false]);
  });
  it('comes back as the trader left it', () => {
    for (const v of [.5, .7, 1.3, 2]) expect(restoreProSettings(JSON.stringify({ ...DEFAULT_PRO, bubbleScale: v })).bubbleScale).toBe(v);
  });
  it('never leaves the slider range, whatever was saved', () => {
    const read = (v: unknown) => restoreProSettings(JSON.stringify({ ...DEFAULT_PRO, bubbleScale: v })).bubbleScale;
    expect([read(0), read(-3), read(50), read('2'), read(null)]).toEqual([BUBBLE_SCALE.min, BUBBLE_SCALE.min, BUBBLE_SCALE.max, 1, 1]);
  });
});
