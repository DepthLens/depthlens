// Wall lines and colours back in time: an order is one even line for as long as it rested, and what was not saved is
// neither drawn nor called pulled. And the wheel, which zooms around the pointer like the candle chart.
import { describe, expect, it } from 'vitest';
import { ROWS, type Column } from '@/lib/heatmap-data';
import { PAST_LEAST, joinColumns, panView, wheelShare, zoomView, type TimeView } from '@/lib/heatmap-grid';
import { joinSnapshot } from '@/lib/heatmap-exchange';
import { MarkerEngine } from '@/lib/heatmap-markers';
import { SCALE_EARLY_MS, SCALE_EVERY_MS, bookScale, scaleDue } from '@/lib/heatmap-pro';
import { snapshotToColumn, type RecordedSnapshot } from '@/lib/heatmap-recorded';
import { SteadyRows, coverOf, rowBuckets, savedDepth, type Cover } from '@/lib/heatmap-saved';
import { DEFAULT_WALLS, detectWalls, wallThreshold } from '@/lib/heatmap-walls';

// Saved rows of 0.5 over buckets of 0.1; one column every ten seconds. Row 7100 is the price 3550.
const BUCKET = .1, Q = 5, ORIGIN = 35500 - ROWS / 2, T0 = 1_800_000_000_000;
type Opts = { price?: number; low?: number; high?: number; cover?: Cover; live?: boolean };
function col(i: number, rows: Record<number, number>, o: Opts = {}): Column {
  const data = new Float32Array(ROWS), price = o.price ?? 3550.2;
  const put = (row: number, usd: number) => { if (o.live) data[row * Q + 2 - ORIGIN] = usd; else for (let k = 0; k < Q; k++) data[row * Q + k - ORIGIN] = usd / Q; };
  for (let r = 7060; r < 7140; r++) put(r, r === 7062 ? 300000 : 1000); // one large bid is always there
  for (const [r, usd] of Object.entries(rows)) put(Number(r), usd);
  return { time: T0 + i * 10000, origin: ORIGIN, data, trades: new Map(), price, gap: false, pricePath: [o.low ?? price, o.high ?? price, price], ...(o.live ? {} : { recorded: true, rowStep: .5 }), ...(o.cover ? { cover: o.cover } : {}) };
}
const many = (n: number, f: (i: number) => Column) => Array.from({ length: n }, (_, i) => f(i));
const back = { ...DEFAULT_WALLS, fadeMs: Infinity };
const walls = (cols: Column[], s = back) => detectWalls(cols, BUCKET, 35300, 35700, s, cols.at(-1)!.time).walls.filter(w => w.price > 3532);
const near: Cover = [[3536, 3564], [3500, 3600]], binanceShort: Cover = [[3548, 3553], [3500, 3600]];

describe('walls on recorded history', () => {
  it('one saved row is one wall with the whole size of the order', () => {
    const w = walls(many(60, i => col(i, { 7120: 500000 })));
    expect(w).toHaveLength(1);
    expect(w[0]!.price).toBeCloseTo(3560.25); expect(w[0]!.size).toBeCloseTo(500000, -1); expect(w[0]!).toMatchObject({ side: 'ask', status: 'active', start: T0 });
  });
  it('a wall that ended hours ago keeps its place back in time, and only fades when a fade time is set', () => {
    const cols = many(1440, i => col(i, i < 60 ? { 7120: 500000 } : {}));
    expect(walls(cols)[0]).toMatchObject({ status: 'pulled', lastSeen: T0 + 59 * 10000 });
    expect(walls(cols, { ...back, fadeMs: 3600000 })).toHaveLength(0);
  });
  it('says broken and held where the price did it', () => {
    expect(walls(many(90, i => i < 60 ? col(i, { 7104: 500000 }) : col(i, {}, { price: 3553.2, high: 3553.4 })))[0]!.status).toBe('broken');
    expect(walls(many(90, i => col(i, { 7104: 500000 }, i === 60 ? { price: 3551.9, high: 3552 } : {})))[0]!.status).toBe('held');
  });
  it('an order outside the saved prices is not pulled: the time between is unknown, and it stays one wall', () => {
    const w = walls(many(120, i => i >= 60 && i < 80 ? col(i, { 7120: 100000 }, { cover: binanceShort }) : col(i, { 7120: 500000 }, { cover: near })));
    expect(w).toHaveLength(1); expect(w[0]!).toMatchObject({ status: 'active', start: T0 });
    expect(w[0]!.unseen).toEqual([[T0 + 59 * 10000, T0 + 80 * 10000]]);
  });
  it('never seen again it ends as not saved further; back in reach and gone, too, since nobody saw when', () => {
    const gone = walls(many(90, i => i >= 60 ? col(i, {}, { cover: binanceShort }) : col(i, { 7120: 500000 }, { cover: near })));
    expect(gone[0]).toMatchObject({ status: 'lost', endedAt: T0 + 59 * 10000 });
    const later = walls(many(120, i => i >= 80 ? col(i, {}, { cover: near }) : i >= 60 ? col(i, {}, { cover: binanceShort }) : col(i, { 7120: 500000 }, { cover: near })));
    expect(later[0]).toMatchObject({ status: 'lost', endedAt: T0 + 59 * 10000 });
  });
  it('an order that left while its price was saved is still pulled', () => {
    expect(walls(many(90, i => col(i, i < 60 ? { 7120: 500000 } : {}, { cover: near })))[0]!.status).toBe('pulled');
  });
  it('follows an order from the recording into the live book as one wall', () => {
    const cols = many(120, i => col(i, { 7120: 500000 }, { live: i >= 60 }));
    const w = detectWalls(cols, BUCKET, 35300, 35700, back, cols.at(-1)!.time, { lift: 5, row: BUCKET }).walls.filter(x => x.price > 3559);
    expect(w).toHaveLength(1); expect(w[0]!).toMatchObject({ start: T0, status: 'active', index: 35602 });
  });
  it('a slightly different window keeps the size limit, so lines do not come and go', () => {
    const cols = many(20, i => col(i, { 7120: 500000 })), t = wallThreshold(cols, 35300, 35700, 1);
    expect(wallThreshold(cols, 35300, 35700, 1, { lift: 1, row: 0, threshold: t * 1.2 })).toBe(t * 1.2);
    expect(wallThreshold(cols, 35300, 35700, 1, { lift: 1, row: 0, threshold: t * 3 })).toBe(t);
    // Scrolled back, the live limit never takes a line away: a higher one is dropped, a lower one may stay.
    expect(wallThreshold(cols, 35300, 35700, 1, { lift: 1, row: 0, back: true, threshold: t * 1.2 })).toBe(t);
    expect(wallThreshold(cols, 35300, 35700, 1, { lift: 1, row: 0, back: true, threshold: t / 1.2 })).toBe(t / 1.2);
  });
  it('the P marker needs the price to have been saved both times', () => {
    const kinds = (cover: Cover) => { const m = new MarkerEngine(); m.process(many(8, i => col(i, i < 5 ? { 7120: 500000 } : {}, { cover: i < 5 ? near : cover })), BUCKET, 50000, { pulled: true, iceberg: false, absorption: false } as never, 10000); return m.markers.filter(x => x.kind === 'pulled'); };
    expect(kinds(near)).toHaveLength(1); expect(kinds(near)[0]!.size).toBeCloseTo(499000, -1); expect(kinds(binanceShort)).toHaveLength(0);
  });
});

describe('what was saved', () => {
  const snap = (base: number, n: number, usd: number): RecordedSnapshot => ({ ts: new Date(T0).toISOString(), source: 'binance', mid: 3550, step: .5, base, bids: new Array(n).fill(usd), asks: new Array(n).fill(0) });
  it('two joined books say how far each one reached; a missing one reached nothing', () => {
    const j = joinSnapshot(snap(3540, 40, 10), snap(3500, 200, 1));
    expect(j.cover).toEqual([[3540.5, 3559.5], [3500.5, 3599.5]]);
    expect(savedDepth(j.cover, 3550)).toBe(Infinity); expect(savedDepth(j.cover, 3570)).toBe(1); expect(savedDepth(j.cover, 3650)).toBe(0);
    expect(savedDepth(joinSnapshot(snap(3540, 40, 10), undefined).cover, 3550)).toBe(1);
    expect(snapshotToColumn(j, BUCKET).cover).toBe(j.cover); expect(coverOf(snap(3540, 2, 1))).toEqual([0, 0]);
  });
  it('joining moments leaves out a book that did not reach a row, so the order does not fade there', () => {
    const a = col(0, { 7120: 500000 }, { cover: near }), b = col(1, { 7120: 100000, 7101: 300000 }, { cover: binanceShort }), j = joinColumns([a, b], T0, BUCKET);
    expect(j.data[7120 * Q - j.origin]).toBeCloseTo(100000); expect(j.data[7101 * Q - j.origin]).toBeCloseTo((200 + 60000) / 2, 0);
    expect(savedDepth(j.cover, 3560.2)).toBe(Infinity);
  });
  it('a size that wavers is one even line; a gap, a much larger order and empty rows stay as saved', () => {
    const cols = many(9, i => col(i, { 7120: i % 2 ? 420000 : 500000, ...(i === 4 ? {} : { 7110: 400000 }), 7090: i === 6 ? 900000 : 200000 })), out = new SteadyRows().apply(cols, BUCKET);
    const at = (c: Column, row: number) => c.data[row * Q + 2 - c.origin]! * Q;
    for (const c of out) expect(Math.abs(at(c, 7120) - 464444)).toBeLessThan(100);
    expect(at(out[4]!, 7110)).toBeCloseTo(1000, 0); expect(at(out[3]!, 7110)).toBeCloseTo(400000, -1); expect(at(out[6]!, 7090)).toBeCloseTo(900000, -1); expect(at(out[2]!, 7090)).toBeCloseTo(200000, -1);
    expect(out[0]!.data[0]).toBe(0); expect(at(cols[1]!, 7120)).toBeCloseTo(420000, -1);
  });
  it('unchanged columns keep their picture; live ones are left alone', () => {
    const s = new SteadyRows(), cols = many(30, i => col(i, { 7120: 500000 + i * 1000 })), a = s.apply(cols, BUCKET), b = s.apply([...cols.slice(1), col(30, { 7120: 500000 })], BUCKET);
    for (let i = 1; i < 20; i++) expect(b[i - 1]).toBe(a[i]);
    const live = many(3, i => col(i, {}, { live: true })); expect(new SteadyRows().apply(live, BUCKET)).toBe(live);
    expect(rowBuckets(cols[0]!, BUCKET)).toBe(5); expect(rowBuckets(live[0]!, BUCKET)).toBe(1); expect(rowBuckets({ rowStep: .25 }, BUCKET)).toBe(1);
  });
});

describe('colours back in time', () => {
  const saved = many(30, i => col(i, { 7120: 500000, 7090: 90000 })), live = many(30, i => col(30 + i, { 7120: 500000, 7090: 90000 }, { live: true }));
  const scale = (last: Parameters<typeof bookScale>[0], cols: Column[], now: number) => bookScale(last, cols, 400, 35700, 1, 5, 97, now);
  it('scrolled back the range and the strength stay those of the live picture', () => {
    const s = scale(null, [...saved, ...live], T0)!, small = many(30, i => col(i, { 7120: 40000 }));
    expect(s).toMatchObject({ live: true, joined: true });
    expect(scale(s, small, T0 + SCALE_EVERY_MS)).toMatchObject({ lo: s.lo, hi: s.hi, lift: s.lift });
  });
  it('opened live without history, then scrolled back: the range stays and the saved rows are measured against it', () => {
    const s = scale(null, live, T0)!, b = scale(s, saved, T0 + SCALE_EVERY_MS)!;
    expect(b.hi).toBe(s.hi); expect(b.lift).not.toBe(1);
  });
  it('recorded rows that come in later are measured soon, not after five seconds', () => {
    const s = { ...scale(null, live, T0)!, books: 60 };
    expect(scaleDue(s, T0 + SCALE_EARLY_MS)).toBe(false); expect(scaleDue(s, T0 + SCALE_EARLY_MS, true)).toBe(true); expect(scaleDue({ ...s, joined: true }, T0 + SCALE_EARLY_MS, true)).toBe(false);
  });
});

describe('the time axis moves by the candle chart\'s own rule', () => {
  const W = 1016, START: TimeView = { span: 80, now: 772 };
  /** Minutes before the present at `x`. */
  const ago = (v: TimeView, x: number) => (v.now - x) * v.span / W;
  const turn = (v: TimeView, dy: number, x: number, n = 1) => { for (let i = 0; i < n; i++) v = zoomView(v, v.span * wheelShare(dy), x, W); return v; };
  /** lightweight-charts, TimeScale.zoom: the bar spacing grows by its share, then the right offset puts the bar under the pointer back. */
  const chart = (v: TimeView, share: number, x: number): TimeView => {
    const spacing = W / v.span, offset = (W - v.now) / spacing, index = (at: number, sp: number, off: number) => off - (W - at) / sp;
    const next = spacing / share, right = offset + index(x, spacing, offset) - index(x, next, offset);
    return { span: W / next, now: W - right * next };
  };
  it('one notch is about a tenth, and the moment under the pointer stays there, in and out, live and back in time', () => {
    for (const from of [START, { span: 80, now: 1900 }]) for (const x of [0, 300, 700]) for (const dy of [-100, 100]) {
      let v = from, c = from;
      for (let i = 0; i < 8; i++) { c = chart(c, wheelShare(dy), x); v = turn(v, dy, x); expect(v.now).toBeCloseTo(Math.max(W * PAST_LEAST, c.now), 6); expect(v.span).toBeCloseTo(c.span, 6); if (v.now > W * PAST_LEAST + 1) expect(ago(v, x)).toBeCloseTo(ago(from, x), 6); else break; }
      expect(v.span / from.span).toBeCloseTo(Math.exp(dy / 100 * .1 * Math.round(Math.log(v.span / from.span) / (dy / 100 * .1))), 6);
    }
  });
  it('the same turns back lead to the same picture, and it goes further out than where it began', () => {
    for (const x of [300, 700, 900]) for (const dy of [-100, 100]) { const v = turn(turn(START, dy, x, 7), -dy, x, 7); expect(v.span).toBeCloseTo(80); expect(v.now).toBeCloseTo(772); }
    expect(turn(START, 100, 700, 15).span).toBeGreaterThan(80 * 4);
  });
  it('zooming in on the past takes the present out of the picture on the right, zooming out brings it back', () => {
    const near = turn(START, -100, 300, 10); expect(near.now).toBeGreaterThan(W); expect(turn(near, 100, 300, 10).now).toBeCloseTo(772);
  });
  it('in the room right of the present the picture is not pushed away', () => { expect(turn(START, -100, 950, 20).now).toBe(772); });
  it('a drag moves the present with the pointer, through the right edge and back without a jump', () => {
    const a = panView(START, 200, W), b = panView(a, 200, W); expect(a.now).toBe(972); expect(b.now).toBe(1172); expect(panView(b, -400, W)).toEqual(START);
    expect(panView(START, -5000, W).now).toBeCloseTo(W * PAST_LEAST);
  });
});
