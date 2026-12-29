import { describe, expect, it } from 'vitest';
import { menuFit, MENU_EDGE } from '@/lib/menu-fit';

const seen = (width: number, height: number, left = 0) => ({ left, right: left + width, bottom: height });

describe('toolbar menus stay on the screen', () => {
  it('leaves a menu with room under its button where it is', () => {
    expect(menuFit({ left: 670, top: 160 }, 384, seen(1366, 768)).shift).toBe(0);
  });
  it('moves the Edit menu left on a phone that shows the desktop site (980 px wide)', () => {
    const { shift } = menuFit({ left: 670, top: 160 }, 384, seen(980, 1950));
    expect(670 + shift + 384).toBe(980 - MENU_EDGE);
  });
  it('counts the part of the page in view when it is pinched in a little', () => {
    const { shift } = menuFit({ left: 670, top: 160 }, 384, seen(962, 1910, 5));
    expect(670 + shift + 384).toBe(967 - MENU_EDGE);
  });
  it('never pushes the menu past the left edge', () => {
    expect(200 + menuFit({ left: 200, top: 160 }, 384, seen(390, 800)).shift).toBe(MENU_EDGE);
    expect(menuFit({ left: 4, top: 160 }, 384, seen(390, 800)).shift).toBe(0);
  });
  it('is inside at every width from 768 px, wherever the button is', () => {
    for (let w = 768; w <= 1440; w += 4) for (let left = 8; left < w - 60; left += 13) for (const menu of [288, 352, 384]) {
      const x = left + menuFit({ left, top: 160 }, menu, seen(w, 700)).shift;
      expect(x).toBeGreaterThanOrEqual(8);
      expect(x + menu).toBeLessThanOrEqual(w - 8);
    }
  });
  it('ends above the bottom of the screen and stays usable on a very short one', () => {
    expect(160 + menuFit({ left: 8, top: 160 }, 384, seen(844, 390)).maxHeight).toBe(390 - MENU_EDGE);
    expect(menuFit({ left: 8, top: 300 }, 384, seen(844, 390)).maxHeight).toBe(160);
  });
});
