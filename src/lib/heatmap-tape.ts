// Browser-safe Time & Sales ring buffer fed by the existing LiveQuote trade bridge (no sockets).
export type TapeTrade = { t: number; price: number; coin: number; notional: number; side: 'Buy' | 'Sell'; exchange?: string };
export type TapeOrder = TapeTrade & { first: number; last: number; levels: number };
export const TAPE_MAX = 20000;
export class TapeRing {
  private items: TapeTrade[] = [];
  version = 0;
  private coin = '';
  /** Starts empty for another coin, so its trades never stand between the old coin's. */
  open(symbol: string) { if (symbol !== this.coin) { this.coin = symbol; this.clear(); } }
  push(tr: TapeTrade) { this.items.push(tr); if (this.items.length > TAPE_MAX) this.items.splice(0, this.items.length - TAPE_MAX); this.version++; }
  clear() { this.items = []; this.version++; }
  // Newest first, optionally only trades at or above minNotional.
  latest(n: number, minNotional = 0): TapeTrade[] {
    const out: TapeTrade[] = [];
    for (let i = this.items.length - 1; i >= 0 && out.length < n; i--) { const x = this.items[i]!; if (x.notional >= minNotional) out.push(x); }
    return out;
  }
  /** Newest first, with the fills of one market order (same side, same millisecond) joined into one row at its average price. */
  orders(n: number, minNotional = 0): TapeOrder[] { return joinOrders(this.items, n, minNotional); }
}
export function joinOrders(items: readonly TapeTrade[], n: number, minNotional = 0): TapeOrder[] {
  const out: TapeOrder[] = [];
  let i = items.length - 1;
  while (i >= 0 && out.length < n) {
    const end = items[i]!; let coin = 0, notional = 0, levels = 0, prev = NaN, first = end.price;
    for (; i >= 0; i--) { const x = items[i]!; if (x.t !== end.t || x.side !== end.side || x.exchange !== end.exchange) break; coin += x.coin; notional += x.notional; if (x.price !== prev) levels++; prev = first = x.price; }
    if (notional >= minNotional) out.push({ t: end.t, side: end.side, price: coin > 0 ? notional / coin : end.price, coin, notional, first, last: end.price, levels });
  }
  return out;
}
export const heatTape = new TapeRing();
