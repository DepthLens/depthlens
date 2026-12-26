// Browser-safe order filter for the heatmap picture: only the part of an order that really stayed on the book is drawn.
// Flickering quotes drop out exactly (no guess about intent); walls, markers and the ladder keep the full book.
import type { Column } from './heatmap-data';

export const REST_TIMES = [0, 5, 15, 30] as const; // seconds; 0 = off

const usable = (c: Column) => !c.gap && !c.empty && !c.priceOnly && c.data.length > 0;
type Kept = { span: number; first: Column; col: Column };

export class RestFilter {
  private kept = new WeakMap<Column, Kept>();
  /** Columns whose cells hold the largest size that was there without a break for at least `restMs`. The newest cells
   *  appear once they have lasted that long, and are then drawn back to their start. Returns the input when it is off. */
  apply(cols: readonly Column[], restMs: number, stepMs: number): readonly Column[] {
    const span = Math.round(restMs / Math.max(1, stepMs)) + 1;
    if (restMs <= 0 || span < 2) return cols;
    const book: number[] = [];
    cols.forEach((c, i) => { if (usable(c)) book.push(i); });
    const n = book.length, out = cols.slice() as Column[], at = (k: number) => cols[book[k]!]!;
    // A column is settled once a full span is known on both sides; settled ones are reused as they are.
    let from = 0;
    const settled = (k: number) => k + span <= n;
    for (; from < n; from++) {
      const c = at(from), hit = this.kept.get(c), first = at(Math.max(0, from - span + 1));
      // At the left edge the window slides: a value made with older columns that have since left it is still right.
      const same = hit && (hit.first === first || (from < span - 1 && hit.first.time < first.time));
      if (!hit || hit.span !== span || !same || !settled(from)) break;
      out[book[from]!] = hit.col;
    }
    if (from >= n) return out;
    const start = Math.max(0, from - span + 1), m = n - start;
    let lo = Infinity, hi = -Infinity;
    for (let k = start; k < n; k++) { const c = at(k); lo = Math.min(lo, c.origin); hi = Math.max(hi, c.origin + c.data.length); }
    for (let k = from; k < n; k++) out[book[k]!] = { ...at(k), data: new Float32Array(at(k).data.length) };
    // Per price row: the running minimum over `span` columns, then the running maximum of those minimums.
    const row = new Float32Array(m), mins = new Float32Array(m), q = new Int32Array(m);
    for (let i = lo; i < hi; i++) {
      let any = false;
      for (let k = 0; k < m; k++) { const c = at(start + k), v = c.data[i - c.origin] ?? 0; row[k] = v; if (v > 0) any = true; }
      if (!any) continue;
      let head = 0, tail = 0;
      for (let k = 0; k < m; k++) {
        while (tail > head && row[q[tail - 1]!]! >= row[k]!) tail--;
        q[tail++] = k; if (q[head]! <= k - span) head++;
        mins[k] = k >= span - 1 ? row[q[head]!]! : 0;
      }
      head = 0; tail = 0;
      // mins[k] covers columns k-span+1..k, so column k is covered by mins[k..k+span-1].
      for (let k = m - 1; k >= 0; k--) {
        while (tail > head && mins[q[tail - 1]!]! <= mins[k]!) tail--;
        q[tail++] = k; if (q[head]! >= k + span) head++;
        if (start + k < from) continue;
        const target = out[book[start + k]!]!, j = i - target.origin;
        if (j >= 0 && j < target.data.length) target.data[j] = mins[q[head]!]!;
      }
    }
    for (let k = from; k < n; k++) if (settled(k)) this.kept.set(at(k), { span, first: at(Math.max(0, k - span + 1)), col: out[book[k]!]! });
    return out;
  }
}
