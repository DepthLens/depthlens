// Browser-safe heatmap buffer: one order book snapshot column per second, typed arrays, 60 minutes max.
export type TradeSide = 'Buy' | 'Sell';
export type HeatTrade = { buy: number; sell: number; count?: number; price?: number; buyCoin?: number; sellCoin?: number };
/** One finished exchange candle (1 minute). Seconds before the page opened share it, so their candles have the real open, high, low and close. */
export type HistoryBar = { start: number; open: number; high: number; low: number; close: number; volume: number; buy: number | null };
export type Column = { time: number; origin: number; data: Float32Array; trades: Map<number, HeatTrade>; price: number; gap: boolean; priceOnly?: boolean; empty?: boolean; pricePath?: number[]; recorded?: boolean; /** Height (price) of the rows a recorded book was saved in, when they are taller than a bucket. */ rowStep?: number; /** Prices a recorded book was saved for, one range per exchange; a live book has none and is known everywhere. */ cover?: readonly (readonly [number, number])[]; bar?: HistoryBar; /** The picture only: how strong each bucket is drawn (1 = as it is). */ dim?: Float32Array; /** Trades of two exchanges: only `price` and `pricePath` say where the price was. */ mixed?: boolean };
export const COLUMN_MS = 1000;
export const MAX_COLUMNS = 3600; // 60 minutes of one-second columns
export const ROWS = 1024; // buckets per column, centered on the price at sample time

// Pick a 1/2/5 bucket size so roughly `rows` rows cover ±10% around the price.
export function autoBucketSize(price: number, rows = 200): number {
  if (!Number.isFinite(price) || price <= 0) return 1;
  const raw = (price * 0.2) / rows;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const m = raw / pow;
  return (m >= 5 ? 5 : m >= 2 ? 2 : 1) * pow;
}

export function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[i]!;
}

type Stops = readonly (readonly [number, readonly [number, number, number]])[];
// The heatmap's one colour scale, from the smallest resting size (0) to the largest (1): near black → blue → white →
// yellow → orange → red. Contrast never moves a size to another colour: it only takes the same scale from calm to vivid,
// so the ground stays dark and small orders stay blue however high it is set.
// Ordinary depth is spread over the blues, early on the scale, so quiet prices read as dark blue and not as empty.
const HEAT_CALM: Stops = [
  [0, [22, 30, 33]], [.003, [22, 41, 50]], [.006, [22, 53, 70]], [.01, [22, 68, 93]], [.028, [22, 84, 117]], [.065, [22, 100, 142]], [.21, [22, 115, 163]],
  [.52, [70, 139, 170]], [.58, [118, 158, 176]], [.63, [170, 179, 184]], [.67, [186, 188, 139]], [.72, [196, 198, 33]], [.79, [197, 169, 33]],
  [.86, [197, 126, 33]], [.92, [197, 72, 33]], [1, [186, 30, 33]],
];
const HEAT_VIVID: Stops = [
  [0, [22, 30, 33]], [.003, [18, 46, 58]], [.006, [14, 66, 90]], [.01, [10, 86, 121]], [.028, [6, 106, 152]], [.065, [2, 125, 181]], [.21, [0, 139, 202]],
  [.52, [84, 174, 215]], [.58, [170, 208, 226]], [.63, [226, 235, 230]], [.67, [242, 243, 170]], [.72, [252, 246, 24]], [.79, [255, 186, 0]],
  [.86, [255, 110, 0]], [.92, [255, 56, 0]], [1, [232, 12, 0]],
];
// Near-black navy → blue → cyan → yellow → orange → near-white: the login page's drawing, not the terminal or the front page.
const FRONT_STOPS: Stops = [
  [0, [8, 14, 24]],
  [0.15, [12, 32, 68]],
  [0.28, [18, 62, 130]],
  [0.42, [24, 115, 200]],
  [0.56, [50, 175, 240]],
  [0.7, [110, 220, 255]],
  [0.82, [255, 228, 25]],
  [0.93, [255, 165, 0]],
  [1, [255, 255, 245]],
];
function mix(stops: Stops, t: number): [number, number, number] {
  const x = Math.min(1, Math.max(0, t));
  for (let i = 1; i < stops.length; i++) {
    const [p1, c1] = stops[i]!;
    if (x <= p1) {
      const [p0, c0] = stops[i - 1]!;
      const f = (x - p0) / (p1 - p0);
      return [0, 1, 2].map(k => Math.round(c0[k]! + (c1[k]! - c0[k]!) * f)) as [number, number, number];
    }
  }
  return [...stops[stops.length - 1]![1]] as [number, number, number];
}
/** Colour of a resting size on the terminal's heatmap. Contrast 1 is the calm scale, 3 the vivid one; below 1 all colours sink towards the ground. */
export function heatColor(t: number, contrast = 1): [number, number, number] {
  const calm = mix(HEAT_CALM, t), up = Math.min(1, Math.max(0, (contrast - 1) / 2));
  if (up > 0) { const vivid = mix(HEAT_VIVID, t); return calm.map((v, k) => Math.round(v + (vivid[k]! - v) * up)) as [number, number, number]; }
  const ground = HEAT_CALM[0]![1], keep = Math.min(1, .3 + .7 * Math.max(0, contrast));
  return keep < 1 ? calm.map((v, k) => Math.round(ground[k]! + (v - ground[k]!) * keep)) as [number, number, number] : calm;
}
/** Colour scale of the login page's drawing. */
export const colorFor = (t: number) => mix(FRONT_STOPS, t);

export class HeatmapBuffer {
  bucket: number;
  private cols: Column[] = [];
  private pending = new Map<number, HeatTrade>();
  private pendingPrice = NaN;
  private pendingPath: [number, number, number] | null = null; // first, lowest, highest price of the running second (mixed only)
  /** Set while the columns hold two exchanges: trades of the second one never move the price. */
  mixed = false;
  constructor(price: number, bucket = autoBucketSize(price)) {
    this.bucket = bucket;
  }
  configureBucket(bucket: number) {
    if (!(bucket > 0) || bucket === this.bucket) return;
    const old = this.bucket;
    const rebin=(values:Map<number,HeatTrade>)=>{
      const result=new Map<number,HeatTrade>();
      for(const [index,t] of values){const key=Math.floor((index+.5)*old/bucket),target=result.get(key)??{buy:0,sell:0}; const total=target.buy+target.sell+t.buy+t.sell; target.price=total>0?((target.price??(key+.5)*bucket)*(target.buy+target.sell)+(t.price??(index+.5)*old)*(t.buy+t.sell))/total:(key+.5)*bucket;target.buy+=t.buy;target.sell+=t.sell;target.count=(target.count??0)+(t.count??0);target.buyCoin=(target.buyCoin??0)+(t.buyCoin??t.buy/(t.price??(index+.5)*old));target.sellCoin=(target.sellCoin??0)+(t.sellCoin??t.sell/(t.price??(index+.5)*old));result.set(key,target);}
      return result;
    };
    this.pending=rebin(this.pending);
    for (const col of this.cols) {
      const origin=Math.floor(col.price/bucket)-ROWS/2,data=new Float32Array(col.data.length?ROWS:0);
      // Finer rows than before: an old row's size is shared evenly by the rows it covered, so no empty stripes appear.
      const parts=Math.max(1,Math.round(old/bucket));
      if(parts>1)for(let i=0;i<col.data.length;i++){const value=(col.data[i]??0)/parts;if(!value)continue;for(let j=0;j<parts;j++){const target=Math.floor((col.origin+i+(j+.5)/parts)*old/bucket)-origin;if(target>=0&&target<data.length)data[target]=(data[target]??0)+value;}}
      else for(let i=0;i<col.data.length;i++){const value=col.data[i]??0,target=Math.floor((col.origin+i+.5)*old/bucket)-origin;if(target>=0&&target<data.length)data[target]=(data[target]??0)+value;}
      col.trades=rebin(col.trades);col.origin=origin;col.data=data;
    }
    this.bucket = bucket;
  }
  // Drop every column (used only when a broken saved row size is recalibrated).
  clear() { this.cols = []; this.pending = new Map(); this.pendingPrice = NaN; this.pendingPath = null; }
  /** The nudge keeps round prices in their own row: 3612.15 / .05 comes out a hair under 72243. */
  index(price: number) { return Math.floor(price / this.bucket + 1e-6); }
  trade(price: number, size: number, side: TradeSide | undefined, count = 1, priced = true) {
    if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(size) || size <= 0) return;
    const i = this.index(price);
    const t = this.pending.get(i) ?? { buy: 0, sell: 0 };
    const notional = price * size;
    const total = t.buy + t.sell;
    t.price = ((t.price ?? price) * total + price * notional) / (total + notional);
    t.count = (t.count ?? 0) + count;
    if (side === 'Sell') { t.sell += notional; t.sellCoin = (t.sellCoin ?? 0) + size; }
    else { t.buy += notional; t.buyCoin = (t.buyCoin ?? 0) + size; }
    this.pending.set(i, t);
    if (!priced) return;
    this.pendingPrice = price;
    if (this.mixed) { const p = this.pendingPath; this.pendingPath = p ? [p[0], Math.min(p[1], price), Math.max(p[2], price)] : [price, price, price]; }
  }
  // Snapshot the book into one column. Sizes are stored as USDT notional (price × size).
  sample(time: number, bids: Map<number, number>, asks: Map<number, number>, price: number, gap = false, second?: { bids: Map<number, number>; asks: Map<number, number> }) {
    const origin = this.index(price) - ROWS / 2;
    const data = new Float32Array(ROWS);
    if (!gap) {
      for (const side of second ? [bids, asks, second.bids, second.asks] : [bids, asks]) for (const [p, q] of side) { const i = this.index(p) - origin; if (i >= 0 && i < ROWS) data[i]! += p * q; }
    }
    const last = Number.isFinite(this.pendingPrice) ? this.pendingPrice : price;
    this.cols.push({ time, origin, data, trades: this.pending, price: last, gap, ...(this.mixed ? { mixed: true, pricePath: this.pendingPath ? [...this.pendingPath, last] : [last] } : {}) });
    this.pending = new Map();
    this.pendingPrice = NaN; this.pendingPath = null;
    if (this.cols.length > MAX_COLUMNS) this.cols.splice(0, this.cols.length - MAX_COLUMNS);
  }
  markGap(time: number, price: number) { this.sample(time, new Map(), new Map(), price, true); }
  // Add a price/trades-only history column (backfill); never any book colors.
  priceColumn(time: number, price: number, trades: Map<number, { buy: number; sell: number }>) {
    const origin = this.index(price) - ROWS / 2;
    this.cols.push({ time, origin, data: new Float32Array(ROWS), trades, price, gap: false, priceOnly: true });
    if (this.cols.length > MAX_COLUMNS) this.cols.splice(0, this.cols.length - MAX_COLUMNS);
  }
  // Merge older columns (restore/backfill) in front of live ones, sorted by time, deduped.
  merge(older: Column[]) {
    if (!older.length) return;
    const seen = new Set(this.cols.map(c => c.time));
    const fresh = older.filter(c => !seen.has(c.time));
    this.cols = [...fresh, ...this.cols].sort((a, b) => a.time - b.time);
    if (this.cols.length > MAX_COLUMNS) this.cols.splice(0, this.cols.length - MAX_COLUMNS);
  }
  // Price history for seconds this browser never saw: seconds with a real book column keep it, older price-only ones are replaced.
  fill(history: Column[]) {
    const sec = (t: number) => Math.floor(t / COLUMN_MS), real = new Set<number>(), had = new Map<number, Column>();
    for (const c of this.cols) if (c.priceOnly) had.set(sec(c.time), c); else if (!c.gap) real.add(sec(c.time));
    const fresh = history.filter(c => !real.has(sec(c.time))), covered = new Set(fresh.map(c => sec(c.time)));
    for (const c of fresh) { const old = had.get(sec(c.time)); if (!c.trades.size && old?.trades.size) c.trades = old.trades; }
    this.cols = this.cols.filter(c => !c.priceOnly || !covered.has(sec(c.time)));
    this.merge(fresh);
  }
  get columns(): readonly Column[] { return this.cols; }
  // Liquidity at an absolute bucket index for one column.
  cell(column: Column, bucketIndex: number): number {
    const i = bucketIndex - column.origin;
    return i >= 0 && i < ROWS ? (column.data[i] ?? 0) : 0;
  }
  // Grouped cell: sum of `grouping` adjacent buckets ending at the row's band.
  groupedCell(column: Column, rowTopIndex: number, grouping: number): number {
    let sum = 0;
    for (let g = 0; g < grouping; g++) sum += this.cell(column, rowTopIndex - g);
    return sum;
  }
}
