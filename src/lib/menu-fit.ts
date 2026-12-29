/** Part of the page the reader can see, in page (layout) pixels. */
export type SeenArea = { left: number; right: number; bottom: number };

/** Space kept free between a toolbar menu and the edge of the screen. */
export const MENU_EDGE = 8;

/** Keeps a toolbar menu on the screen. The menu starts at its button's left edge and is moved left only as far as its
 *  right edge needs; `maxHeight` is the room below the button, so the end of a long menu can always be scrolled to. */
export function menuFit(at: { left: number; top: number }, width: number, seen: SeenArea) {
  const over = at.left + width - (seen.right - MENU_EDGE);
  const shift = over > 0 ? Math.max(-over, Math.min(0, seen.left + MENU_EDGE - at.left)) : 0;
  return { shift: Math.round(shift), maxHeight: Math.max(160, Math.floor(seen.bottom - at.top - MENU_EDGE)) };
}

/** What the reader sees right now. A page pinched in a little is wider than the screen, so the visual viewport counts;
 *  pinched in so far that the menu can't fit, the page itself counts and the reader pans to it. */
export function seenArea(menuWidth: number): SeenArea {
  const page = { left: 0, right: document.documentElement.clientWidth || window.innerWidth, bottom: window.innerHeight };
  const v = window.visualViewport;
  if (!v || v.width < menuWidth + 2 * MENU_EDGE) return page;
  return { left: v.offsetLeft, right: Math.min(page.right, v.offsetLeft + v.width), bottom: v.offsetTop + v.height };
}
