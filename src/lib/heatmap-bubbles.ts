import type { HeatTrade } from './heatmap-data';
import type { HeatmapUnit } from './terminal-state';

// A fixed notional scale makes live and recorded dots comparable across windows and units.
export function bubbleRadius(notional: number, minimum: number): number {
  if (!(notional > 0) || notional < minimum) return 0;
  return Math.min(21, Math.max(3, Math.sqrt(notional / 20000)));
}
export function dominantBubble(trade: HeatTrade): { buy: boolean; notional: number } {
  return { buy: trade.buy >= trade.sell, notional: trade.buy + trade.sell };
}
export function bubbleVolume(trade: HeatTrade, price: number, unit: HeatmapUnit): number {
  return unit === 'USDT' ? trade.buy + trade.sell : (trade.buyCoin ?? trade.buy / price) + (trade.sellCoin ?? trade.sell / price);
}
export function bubbleNumber(value: number): string {
  if (value >= 1e9) return `${(value / 1e9).toFixed(1)}B`;
  if (value >= 1e6) return `${(value / 1e6).toFixed(1)}M`;
  if (value >= 1e3) return `${(value / 1e3).toFixed(1)}K`;
  return value.toFixed(value < 10 ? 2 : 1);
}// Share of aggressive buying (0–1) used to split a sphere into buy/sell portions.
export function bubbleBuyShare(trade: HeatTrade): number {
  const total = trade.buy + trade.sell;
  return total > 0 ? trade.buy / total : 0;
}

// ---- Spheres on the heatmap: trades close together in time and price are one sphere, its area follows their volume ----
export const SPHERE_MAX_R = 25, SPHERE_MIN_R = 7, SPHERE_CELL_PX = 24;
export type SphereTrade = { slot: number; price: number; trade: HeatTrade };
export type Sphere = { slot: number; price: number; buy: boolean; notional: number; trade: HeatTrade; radius: number };

/** Joins the trades of a fixed time × price cell; the side that traded more gives the colour. Cells are tied to the clock and the price, so spheres never jump while the chart moves. */
export function joinSpheres(list: Iterable<SphereTrade>, slotsPerCell: number, pricePerCell: number): Omit<Sphere, 'radius'>[] {
  const cells = new Map<string, Omit<Sphere, 'radius'>>(), n = Math.max(1, Math.round(slotsPerCell));
  for (const { slot, price, trade } of list) {
    const both = trade.buy + trade.sell; if (!(both > 0)) continue;
    const k = `${Math.floor(slot / n)}:${Math.floor(price / pricePerCell)}`, c = cells.get(k);
    if (c) merge(c, slot, price, trade); else cells.set(k, { slot, price, buy: trade.buy >= trade.sell, notional: both, trade: sum({ buy: 0, sell: 0 }, trade, price) });
  }
  return [...cells.values()];
}
const sum = (a: HeatTrade, b: HeatTrade, price: number): HeatTrade => ({ buy: a.buy + b.buy, sell: a.sell + b.sell, count: (a.count ?? 0) + (b.count ?? 0), buyCoin: (a.buyCoin ?? 0) + (b.buyCoin ?? b.buy / price), sellCoin: (a.sellCoin ?? 0) + (b.sellCoin ?? b.sell / price) });
/** Adds a trade to a sphere, volume-weighted in time and price. */
function merge(c: Omit<Sphere, 'radius'>, slot: number, price: number, trade: HeatTrade) {
  const v = trade.buy + trade.sell, w = c.notional + v;
  c.slot = (c.slot * c.notional + slot * v) / w; c.price = (c.price * c.notional + price * v) / w; c.notional = w;
  c.trade = { ...sum(c.trade, trade, price), price: c.price }; c.buy = c.trade.buy >= c.trade.sell;
}
/** Smaller spheres whose middle lies inside a larger one become part of it, so a busy spot is one sphere with all its volume. */
export function gatherSpheres(list: readonly Omit<Sphere, 'radius'>[], reference: number, slotPx: number, pricePx: number, maxR = SPHERE_MAX_R): Omit<Sphere, 'radius'>[] {
  const kept: { c: Omit<Sphere, 'radius'>; slot: number; price: number; r: number }[] = [];
  for (const b of [...list].sort((x, y) => y.notional - x.notional)) {
    const home = kept.find(k => Math.hypot((b.slot - k.slot) * slotPx, (b.price - k.price) * pricePx) < k.r);
    if (home) merge(home.c, b.slot, b.price, b.trade);
    else kept.push({ c: { ...b }, slot: b.slot, price: b.price, r: sphereRadius(b.notional, reference, maxR) });
  }
  return kept.map(k => k.c);
}

/** The volume drawn at full size: a big trade for this pair and zoom, so every pair shows small, middle and large spheres. */
export function sphereReference(notionals: number[]): number {
  if (!notionals.length) return 1;
  const sorted = [...notionals].sort((a, b) => b - a);
  return Math.max(1, sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * .012))]!);
}
/** Area follows volume: a quarter of the volume is half the width. Anything under SPHERE_MIN_R is too small to matter and is left out. */
export function sphereRadius(notional: number, reference: number, maxR = SPHERE_MAX_R): number {
  if (!(notional > 0) || !(reference > 0)) return 0;
  const r = maxR * Math.sqrt(Math.min(1, notional / reference));
  return r >= SPHERE_MIN_R * maxR / SPHERE_MAX_R ? r : 0;
}
