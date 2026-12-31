// The exchange's own candles for the candles over the heatmap. The heatmap keeps only what is on screen or was recorded, so a
// candle that began earlier would miss its open, high and low; the exchange has all of it. REST only, a page at a time.
import { binanceBar, bybitBar, fetchJson } from './heatmap-store';
import type { HistoryBar } from './heatmap-data';
import type { HeatCandle } from './heatmap-candles';

export type KlineSource = 'binance' | 'bybit';
const PAGE_BARS = 300, OPEN_AGAIN_MS = 30000, FAILED_AGAIN_MS = 20000, MOST_PAGES = 24;
const BINANCE: Record<number, string> = { 60: '1m', 300: '5m', 900: '15m', 1800: '30m', 3600: '1h', 14400: '4h' };

type Page = { readAt: number; closed: boolean; triedAt: number; busy: boolean; bars: Map<number, HistoryBar> };
export type KlineRead = { bar: HistoryBar; /** When it was read: a candle that was still open then goes on with the live price. */ readAt: number };

async function read(source: KlineSource, symbol: string, sec: number, from: number): Promise<HistoryBar[] | null> {
  const end = from + PAGE_BARS * sec * 1000 - 1;
  const data = await fetchJson(source === 'binance'
    ? `https://fapi.binance.com/fapi/v1/klines?symbol=${symbol}&interval=${BINANCE[sec]}&startTime=${from}&endTime=${end}&limit=${PAGE_BARS}`
    : `https://api.bybit.com/v5/market/kline?category=linear&symbol=${symbol}&interval=${sec / 60}&start=${from}&end=${end}&limit=${PAGE_BARS}`);
  const list = source === 'binance' ? data : data?.result?.list;
  return Array.isArray(list) ? (list as unknown[][]).map(source === 'binance' ? binanceBar : bybitBar).filter(b => b.open > 0 && b.high >= b.low && b.low > 0 && b.close > 0) : null;
}

/** One pair's candles, asked for as they come on screen. Until a page is there (or when it never comes) `get` says nothing. */
export class HeatKlines {
  private pages = new Map<string, Page>();
  constructor(private symbol: string, private changed: () => void, private load = read) {}

  get(source: KlineSource, sec: number, start: number, now = Date.now()): KlineRead | null {
    const span = PAGE_BARS * sec * 1000, from = Math.floor(start / span) * span, key = `${source}:${sec}:${from}`;
    let page = this.pages.get(key);
    if (!page) {
      this.pages.set(key, page = { readAt: 0, closed: false, triedAt: 0, busy: false, bars: new Map() });
      if (this.pages.size > MOST_PAGES) this.pages.delete(this.pages.keys().next().value!);
    }
    if (!page.closed && !page.busy && now - page.triedAt >= (page.readAt >= page.triedAt && page.readAt ? OPEN_AGAIN_MS : FAILED_AGAIN_MS)) {
      const p = page; p.busy = true; p.triedAt = now;
      void this.load(source, this.symbol, sec, from).catch(() => null).then(bars => {
        p.busy = false; if (!bars) return;
        p.bars = new Map(bars.map(b => [b.start, b])); p.readAt = now; p.closed = from + span <= now;
        this.changed();
      });
    }
    const bar = page.bars.get(start);
    return bar ? { bar, readAt: page.readAt } : null;
  }
}

/** A candle with the exchange's own prices. While it is still open the newer live prices go on top; in a replay nothing after the moment shown is given away. */
export function trueCandle(c: HeatCandle, read: KlineRead | null, seconds: number, lastSeen: number, hideAfter = Infinity): HeatCandle {
  if (!read) return c;
  const { bar, readAt } = read, end = c.start + seconds * 1000;
  if (end > hideAfter) return Number.isNaN(c.open) ? c : { ...c, open: bar.open, high: Math.max(bar.open, c.high), low: Math.min(bar.open, c.low) };
  if (end <= readAt || Number.isNaN(c.open)) return { ...c, open: bar.open, high: bar.high, low: bar.low, close: bar.close };
  return { ...c, open: bar.open, high: Math.max(bar.high, c.high), low: Math.min(bar.low, c.low), close: lastSeen > readAt ? c.close : bar.close };
}
