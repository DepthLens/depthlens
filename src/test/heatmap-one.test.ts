// The recording and the live book as one picture (user's live chart, Dec 31: right up to where the recording ended, then
// thinner rows, other colours and black strips). One row height, one colour range, and no order that nobody saw.
import { describe, expect, it } from 'vitest';
import type { Column } from '@/lib/heatmap-data';
import { BLINK_MS, EDGE_LEAST, EDGE_MS, HOLE_SHOWN, OnePicture, inRows, oneScale, recorderStep, rowsOfPicture } from '@/lib/heatmap-one';
import type { Cover } from '@/lib/heatmap-saved';

const B = .1, Q = 5, N = 1000, ORIGIN = 35000, T0 = 1_800_000_000_000, MID = 3550;
const cover: Cover = [[3536, 3564]];
const at = (price: number) => Math.round(price / B) - ORIGIN;
/** `orders`: price to USD. */
const live = (sec: number, orders: Record<string, number>): Column => { const data = new Float32Array(N); for (const [p, v] of Object.entries(orders)) data[at(Number(p))] = v; return { time: T0 + sec * 1000, origin: ORIGIN, data, trades: new Map(), price: MID, gap: false }; };
const saved = (sec: number, orders: Record<string, number>): Column => ({ ...inRows(live(sec, orders), B, Q), cover, recorded: true });
const sum = (c: Column) => c.data.reduce((a, v) => a + v, 0);
const value = (c: Column, price: number) => c.data[at(price)]!, strength = (c: Column, price: number) => c.dim?.[at(price)] ?? 1;

describe('one row height', () => {
  it('is the recording’s, also before any of it is on screen', () => {
    expect(recorderStep(3550)).toBe(.5); expect(recorderStep(95000)).toBeCloseTo(10);
    expect(rowsOfPicture([saved(0, { 3551: 5 }), live(1, { 3551: 5 })], B, MID)).toBe(Q);
    expect(rowsOfPicture([live(1, { 3551: 5 })], B, MID)).toBe(Q);
  });
  it('a live book in those rows holds the same orders, each row with its total', () => {
    const c = live(0, { 3551: 100, 3551.2: 50, 3551.4: 25, 3551.5: 400 }), r = inRows(c, B, Q);
    expect(sum(r)).toBeCloseTo(sum(c)); expect(value(r, 3551.3)).toBeCloseTo(35); expect(value(r, 3551.7)).toBeCloseTo(80);
    expect(r.data).toEqual(saved(0, { 3551: 100, 3551.2: 50, 3551.4: 25, 3551.5: 400 }).data);
  });
  it('leaves saved columns, and the live book itself, as they are', () => {
    const s = saved(0, { 3551: 5 }), l = live(1, { 3551: 5 }), before = l.data.slice(), out = new OnePicture().same([s, l], B, Q);
    expect(out[0]).toBe(s); expect(out[1]).not.toBe(l); expect(l.data).toEqual(before);
  });
});

describe('a hidden tab leaves no black strip', () => {
  const book = { 3551: 500, 3580: 900, 3590: 300 }, near = { 3551: 500 };
  it('an order seen at the same price before and after runs on, weaker, where the recording could not see', () => {
    const out = new OnePicture().join([saved(-10, near), live(0, book), saved(10, near), saved(20, near), live(30, { 3551: 500, 3580: 700 })].map(c => c.cover ? c : inRows(c, B, Q)), B);
    for (const i of [2, 3]) { expect(value(out[i]!, 3580)).toBeCloseTo(140); expect(strength(out[i]!, 3580)).toBeCloseTo(HOLE_SHOWN); expect(value(out[i]!, 3590)).toBe(0); }
  });
  it('what the recording saw is never written over: an order gone there stays gone', () => {
    const cols = [live(0, { 3551: 500, 3555: 800 }), saved(10, near), live(20, { 3551: 500, 3555: 800 })].map(c => c.cover ? c : inRows(c, B, Q));
    expect(value(new OnePicture().join(cols, B)[1]!, 3555)).toBe(0);
  });
  it('nothing runs on over a hole of hours', () => {
    const cols = [live(0, book), saved(3600, near), live(7200, book)].map(c => c.cover ? c : inRows(c, B, Q));
    expect(value(new OnePicture().join(cols, B)[1]!, 3580)).toBe(0);
  });
  it('a few seconds without any book are closed the same way, a longer one stays empty', () => {
    const none = (sec: number, gap: boolean): Column => ({ time: T0 + sec * 1000, origin: 0, data: new Float32Array(0), trades: new Map(), price: NaN, gap, ...(gap ? {} : { empty: true }) });
    const short = new OnePicture().join([live(0, book), none(1, true), none(2, false), live(3, { 3580: 900 })], B);
    for (const i of [1, 2]) { expect(value(short[i]!, 3580)).toBe(900); expect(value(short[i]!, 3551)).toBe(0); expect(strength(short[i]!, 3580)).toBeCloseTo(HOLE_SHOWN); expect(short[i]!.gap).toBe(false); }
    const far = none(5, false), long = new OnePicture().join([live(0, book), far, live(BLINK_MS / 1000 + 10, book)], B);
    expect(long[1]).toBe(far);
  });
  it('a closed moment counts as a row of the same height, or its orders would be drawn far too weak', () => {
    const only: Column = { time: T0 + 1000, origin: 0, data: new Float32Array(0), trades: new Map(), price: MID, gap: false, priceOnly: true };
    const out = new OnePicture().join([inRows(live(0, book), B, Q), only, inRows(live(2, book), B, Q)], B);
    expect(out[1]!.rowStep).toBe(B * Q); expect(out[1]!.priceOnly).toBeUndefined(); expect(value(out[1]!, 3580)).toBeCloseTo(value(out[0]!, 3580));
  });
});

describe('where the live book starts', () => {
  it('orders beyond the recording’s reach come up slowly; the ones near the price have full strength at once', () => {
    const book = { 3551: 500, 3580: 900 }, minutes = EDGE_MS / 60000;
    const cols = [saved(-10, { 3551: 500 }), ...Array.from({ length: minutes + 1 }, (_, i) => inRows(live(i * 60, book), B, Q))], out = new OnePicture().join(cols, B);
    expect(strength(out[1]!, 3580)).toBeLessThan(EDGE_LEAST + .1); expect(strength(out[1]!, 3551)).toBe(1);
    const far = out.slice(1).map(c => strength(c, 3580)); for (let i = 1; i < far.length; i++) expect(far[i]!).toBeGreaterThanOrEqual(far[i - 1]!);
    expect(far.at(-1)).toBe(1); expect(out.slice(1).every(c => value(c, 3580) > 0)).toBe(true); // weaker, never missing
  });
});

describe('one colour range', () => {
  const many = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [String((3530 + i * .2).toFixed(1)), 1000 + (i * 7919 % 97) * 40]));
  const rec = Array.from({ length: 200 }, (_, i) => saved(i * 10 - 2000, many)), liveCols = Array.from({ length: 200 }, (_, i) => live(i, many)), now = T0 + 200000;
  it('is the same measured on the recording, on the live book or on both', () => {
    const both = oneScale(null, [...rec, ...liveCols], liveCols, Q, B, 5, 97, now)!, a = oneScale(null, rec, [], Q, B, 5, 97, now)!, b = oneScale(null, liveCols, liveCols, Q, B, 5, 97, now)!;
    expect(a.hi / both.hi).toBeCloseTo(1, 1); expect(b.hi / both.hi).toBeCloseTo(1, 1); expect(a.lo / b.lo).toBeCloseTo(1, 1);
  });
  it('large orders far from the price do not move it', () => {
    const deep = liveCols.map((c, i) => live(i, { ...many, 3595: 9e6 }));
    expect(oneScale(null, deep, deep, Q, B, 5, 97, now)!.hi).toBe(oneScale(null, liveCols, liveCols, Q, B, 5, 97, now)!.hi);
  });
  it('stays as it is while the book does', () => {
    const s = oneScale(null, rec, liveCols, Q, B, 5, 97, now)!;
    expect(oneScale(s, rec.slice(20), liveCols, Q, B, 5, 97, now + 5000)).toMatchObject({ lo: s.lo, hi: s.hi });
  });
});
