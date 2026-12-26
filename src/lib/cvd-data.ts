import { NATIVE } from './chart-data';

export type CvdAnchor = 'Daily UTC' | 'Weekly' | 'Visible start' | 'Continuous';
export type CvdMode = 'Line' | 'Candles' | 'Delta histogram' | 'Delta %' | 'By order size';
export type CvdUnit = 'USDT' | 'coin';
export type CvdSettings = { anchor: CvdAnchor; mode: CvdMode; unit: CvdUnit; height: number | null; largeFrom: number; divergence: boolean };
export const CVD_KEY = 'depthlens.cvd.v1';
export const CVD_DEFAULT: CvdSettings = { anchor: 'Daily UTC', mode: 'Line', unit: 'USDT', height: null, largeFrom: 100000, divergence: false };
/** Border of a large order (USD); a small order is below a tenth of it. */
export const CVD_LARGE = [10000, 50000, 100000, 250000, 1000000] as const;
export const smallMax = (largeFrom: number) => largeFrom === 50000 ? 5000 : largeFrom === 250000 ? 25000 : largeFrom / 10;
// No fixed page cap: older pages load as the view scrolls back, until the exchange has nothing older.
export const CVD_PAGE_LIMIT = Infinity, CVD_PAGE_SIZE = 1500;
export const CVD_ANCHORS: CvdAnchor[] = ['Daily UTC', 'Weekly', 'Visible start', 'Continuous'];
export const CVD_MODES: CvdMode[] = ['Line', 'Candles', 'Delta histogram', 'Delta %', 'By order size'];
export type DeltaBar = { time: number; quote: number; coin: number; quoteHigh: number; quoteLow: number; coinHigh: number; coinLow: number; path: boolean; vol?: number; volCoin?: number };
export type CvdBar = { time: number; open: number; high: number; low: number; close: number; delta: number; reset: boolean; path: boolean; share: number | null };
export function restoreCvd(raw: string | null): CvdSettings {
  try {
    const v = JSON.parse(raw ?? '{}');
    return { anchor: CVD_ANCHORS.includes(v.anchor) ? v.anchor : CVD_DEFAULT.anchor, mode: CVD_MODES.includes(v.mode) ? v.mode : 'Line', unit: v.unit === 'coin' ? 'coin' : 'USDT', height: typeof v.height === 'number' && Number.isFinite(v.height) ? Math.max(.1, Math.min(.6, v.height)) : null, largeFrom: (CVD_LARGE as readonly number[]).includes(v.largeFrom) ? v.largeFrom : CVD_DEFAULT.largeFrom, divergence: v.divergence === true };
  } catch { return { ...CVD_DEFAULT }; }
}
export function deltaBar(time: number, quote: number, coin: number): DeltaBar {
  return { time, quote, coin, quoteHigh: Math.max(0, quote), quoteLow: Math.min(0, quote), coinHigh: Math.max(0, coin), coinLow: Math.min(0, coin), path: false };
}
export function binanceDelta(k: unknown[]): DeltaBar | null {
  const time = Number(k[0]), volume = Number(k[5]), quote = Number(k[7]), buy = Number(k[9]), buyQuote = Number(k[10]);
  if (![time, volume, quote, buy, buyQuote].every(Number.isFinite)) return null;
  return { ...deltaBar(time, 2 * buyQuote - quote, 2 * buy - volume), vol: quote, volCoin: volume };
}
export function klineDelta(k: { t?: unknown; v?: unknown; q?: unknown; V?: unknown; Q?: unknown }): DeltaBar | null {
  return binanceDelta([k.t, 0, 0, 0, 0, k.v, 0, k.q, 0, k.V, k.Q]);
}
export function aggregateDeltas(input: DeltaBar[], minutes: number): DeltaBar[] {
  const out: DeltaBar[] = [], span = minutes * 60000;
  for (const b of [...input].sort((a,b) => a.time-b.time)) {
    const time = Math.floor(b.time / span) * span, last = out.at(-1);
    if (last?.time === time) {
      last.quoteHigh = Math.max(last.quoteHigh, last.quote + b.quoteHigh); last.quoteLow = Math.min(last.quoteLow, last.quote + b.quoteLow);
      last.coinHigh = Math.max(last.coinHigh, last.coin + b.coinHigh); last.coinLow = Math.min(last.coinLow, last.coin + b.coinLow);
      last.quote += b.quote; last.coin += b.coin; last.path = true;
      if (last.vol !== undefined && b.vol !== undefined) { last.vol += b.vol; last.volCoin = (last.volCoin ?? 0) + (b.volCoin ?? 0); } else { delete last.vol; delete last.volCoin; }
    } else out.push({ ...b, time });
  }
  return out;
}
export function anchorBucket(time: number, anchor: CvdAnchor) {
  const day = 86400000;
  if (anchor === 'Daily UTC') return Math.floor(time / day);
  if (anchor === 'Weekly') return Math.floor((time - 4 * day) / (7 * day)); // Monday, 1970-01-05.
  return 0;
}
/** Delta as a share of the candle's volume (-1 to 1), or null when the volume is not known. */
export function deltaShare(b: DeltaBar, unit: CvdUnit): number | null {
  const vol = unit === 'USDT' ? b.vol : b.volCoin;
  return vol !== undefined && vol > 0 ? Math.max(-1, Math.min(1, (unit === 'USDT' ? b.quote : b.coin) / vol)) : null;
}
/** How a candle's delta compares with the `span` candles before it: the share of them that had a smaller absolute delta. */
export function deltaRank(bars: readonly { delta: number }[], index: number, span = 100): number | null {
  const at = bars[index], from = Math.max(0, index - span);
  if (!at || index - from < 20) return null;
  let below = 0;
  for (let i = from; i < index; i++) if (Math.abs(bars[i]?.delta ?? 0) < Math.abs(at.delta)) below++;
  return below / (index - from);
}
export type Divergence = { from: number; to: number; a: number; b: number; kind: 'high' | 'low' };
/** Closed swing points (`wing` candles on both sides) where price made a new high but CVD did not, or a new low but CVD did not.
 * Compared only inside one CVD run, because a reset makes the two values incomparable. Describes what happened, not what comes next. */
export function findDivergences(price: readonly { time: number; high: number; low: number }[], cvd: readonly CvdBar[], wing = 5, reach = 60, max = 20): Divergence[] {
  const at = new Map(cvd.map((b, i) => [b.time, i])), out: Divergence[] = [];
  let run = 0; const runs = cvd.map(b => b.reset ? ++run : run);
  for (const kind of ['high', 'low'] as const) {
    const sign = kind === 'high' ? 1 : -1, v = (i: number) => sign * (price[i]?.[kind] ?? NaN);
    let prev = -1;
    for (let i = wing; i < price.length - 1 - wing; i++) {
      let swing = true;
      for (let k = 1; k <= wing && swing; k++) swing = v(i) > v(i - k) && v(i) >= v(i + k);
      if (!swing) continue;
      const p = price[prev], q = price[i]!, a = p ? at.get(p.time) : undefined, b = at.get(q.time);
      if (p && a !== undefined && b !== undefined && i - prev <= reach && runs[a] === runs[b] && v(i) > v(prev)) {
        const ca = cvd[a]!.close, cb = cvd[b]!.close;
        if (sign * cb < sign * ca) out.push({ from: p.time, to: q.time, a: ca, b: cb, kind });
      }
      prev = i;
    }
  }
  return out.sort((x, y) => y.to - x.to).slice(0, max);
}
export function buildCvd(input: DeltaBar[], anchor: CvdAnchor, unit: CvdUnit, visibleFrom = -Infinity): CvdBar[] {
  const bars = anchor === 'Visible start' ? input.filter(b => b.time >= visibleFrom) : input;
  let total = 0, previous: number | undefined;
  return bars.map(b => {
    const key = anchorBucket(b.time, anchor), reset = previous === undefined || key !== previous;
    if (reset) total = 0;
    const open = total, delta = unit === 'USDT' ? b.quote : b.coin;
    total += delta; previous = key;
    return { time: b.time, open, high: open + (unit === 'USDT' ? b.quoteHigh : b.coinHigh), low: open + (unit === 'USDT' ? b.quoteLow : b.coinLow), close: total, delta, reset, path: b.path, share: deltaShare(b, unit) };
  });
}
export function formatCvd(value: number) {
  if (!Number.isFinite(value)) return '—';
  const abs = Math.abs(value), divisor = abs >= 1e6 ? 1e6 : abs >= 1e3 ? 1e3 : 1;
  return `${value >= 0 ? '+' : '−'}${(abs / divisor).toLocaleString('en-US', { maximumFractionDigits: 2 })}${divisor === 1e6 ? 'M' : divisor === 1e3 ? 'K' : ''}`;
}
export const cvdPaneHeight = (total: number, mobile: boolean, ratio: number | null) => Math.max(90, Math.round(total * (ratio ?? (mobile ? .25 : .22))));
export const cvdInterval = (minutes: number) => NATIVE[minutes] ?? '1m';