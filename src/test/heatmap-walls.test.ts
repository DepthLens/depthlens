import { describe, expect, it } from 'vitest';
import { detectWalls, restoreWallSettings, DEFAULT_WALLS, type WallSettings } from '@/lib/heatmap-walls';
import { ROWS, type Column } from '@/lib/heatmap-data';

// One column per second, bucket 1, background liquidity 1 on rows 80..120; walls add a big size on one row.
const BUCKET = 1;
function col(t: number, price: number, walls: Record<number, number> = {}, low = price, high = price): Column {
  const origin = 100 - ROWS / 2, data = new Float32Array(ROWS);
  for (let i = 80; i <= 120; i++) data[i - origin] = 1;
  for (const [i, v] of Object.entries(walls)) data[Number(i) - origin] = v;
  return { time: t * 1000, origin, data, trades: new Map(), price, gap: false, pricePath: [low, high, price] };
}
const run = (cols: Column[], s: WallSettings = DEFAULT_WALLS) => detectWalls(cols, BUCKET, 80, 120, s, cols.at(-1)!.time).walls;
const seconds = (n: number, f: (t: number) => Column) => Array.from({ length: n }, (_, t) => f(t));

describe('heatmap wall lines', () => {
  it('turns a large order resting for two minutes into a bid wall with its size and age', () => {
    const walls = run(seconds(200, t => col(t, 100.5, { 90: 500 })));
    expect(walls).toHaveLength(1);
    expect(walls[0]).toMatchObject({ side: 'bid', index: 90, status: 'active', size: 500, start: 0 });
  });
  it('ignores flickering orders that never stay two minutes', () => {
    expect(run(seconds(300, t => col(t, 100.5, t % 60 < 50 ? { 110: 500 } : {})))).toHaveLength(0);
    expect(run(seconds(100, t => col(t, 100.5, { 110: 500 })))).toHaveLength(0);
  });
  it('honours the 30 second minimum time setting', () => {
    expect(run(seconds(40, t => col(t, 100.5, { 110: 500 })), { ...DEFAULT_WALLS, minMs: 30000 })[0]).toMatchObject({ side: 'ask', status: 'active' });
  });
  it('marks a wall Pulled when it disappears before price reaches it', () => {
    const walls = run(seconds(220, t => col(t, 100.5, t < 150 ? { 110: 500 } : {})));
    expect(walls[0]).toMatchObject({ side: 'ask', status: 'pulled' });
  });
  it('marks a wall Broken when price trades through it', () => {
    const walls = run(seconds(200, t => t < 150 ? col(t, 100.5, { 95: 500 }) : col(t, 94.5, { 95: 500 }, 94.2, 94.8)));
    expect(walls[0]).toMatchObject({ side: 'bid', status: 'broken' });
  });
  it('marks a wall Held when price touches it and moves away without trading through', () => {
    const walls = run(seconds(220, t => t < 150 ? col(t, 100.5, { 95: 500 }) : t < 160 ? col(t, 95.8, { 95: 500 }, 95.5, 96) : col(t, 100.5, { 95: 500 })));
    expect(walls[0]).toMatchObject({ side: 'bid', status: 'held' });
  });
  it('keeps on or off; what the menu no longer offers has its standard value', () => {
    expect(restoreWallSettings(JSON.stringify({ look: DEFAULT_WALLS.look, on: false, percentile: 2, minMs: 300000 }))).toEqual({ ...DEFAULT_WALLS, on: false });
    expect(restoreWallSettings('nonsense')).toEqual(DEFAULT_WALLS);
    expect(restoreWallSettings(JSON.stringify({ percentile: 7 })).percentile).toBe(1);
  });
  // A hidden tab keeps about one book a minute, and leaves whole stretches with none (user's live chart, Dec 30).
  it('goes on over a stretch without an order book, which is marked as not seen', () => {
    const walls = run([...seconds(200, t => col(t, 100.5, { 90: 500 })), ...seconds(60, t => col(t + 800, 100.5, { 90: 500 }))]);
    expect(walls).toHaveLength(1);
    expect(walls[0]).toMatchObject({ index: 90, status: 'active', start: 0, unseen: [[199000, 800000]] });
  });
  it('finds a wall in one book a minute, never seen in between', () => {
    const each = (n: number) => run([...seconds(61, t => col(t, 100.5, { 90: 500 })), ...seconds(n, t => col(120 + t * 60, 100.5, { 90: 500, 110: 500 }))]).filter(w => w.index === 110);
    expect(each(20)).toHaveLength(1); expect(each(20)[0]).toMatchObject({ status: 'active', start: 120000, unseen: [[120000, 1260000]] });
    expect(each(4)).toHaveLength(0); // seen four times says too little
  });
  it('gone after the stretch: nobody saw how it ended', () => {
    const walls = run([...seconds(200, t => col(t, 100.5, { 90: 500 })), ...seconds(60, t => col(t + 800, 100.5, { 110: 500 }))]);
    expect(walls).toHaveLength(1); expect(walls[0]).toMatchObject({ index: 90, status: 'lost', endedAt: 199000 });
  });
  it('is not joined over half an hour without a book, nor when the price went through it meanwhile', () => {
    const before = seconds(200, t => col(t, 100.5, { 90: 500 })), after = (from: number) => seconds(200, t => col(t + from, 100.5, { 90: 500 }));
    expect(run([...before, ...after(2100)]).map(w => w.status)).toEqual(['lost', 'active']);
    const through = { ...col(400, 100.5, {}, 88, 101), data: new Float32Array(0), priceOnly: true } as Column;
    expect(run([...before, through, ...after(800)]).map(w => w.status)).toEqual(['lost', 'active']);
  });
});
