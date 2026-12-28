/* Landing (v13): a demo book painted by the terminal's own heatmap code. Colour scale, contrast rule, soft rows,
   spheres, candles and ground all come from src/lib/heatmap-*, so a change there shows on the front page too. */
import type { Column } from "@/lib/heatmap-data";
import { HEAT_LOOK, drawCandle, drawSphere } from "@/lib/heatmap-paint";
import { DEFAULT_PRO, balancedContrast, scaleRange } from "@/lib/heatmap-pro";
import { paintSlots } from "@/lib/heatmap-view";
import type { CanvasFactory, Ctx } from "./types";

export { HEAT_LOOK, drawCandle, drawSphere };

export interface Field {
  /** one pixel per book column and per joined row; draw it scaled, without smoothing */
  cv: HTMLCanvasElement;
  rows: number;
  /** the sizes (USDT) at the two ends of the colour scale */
  lo: number;
  hi: number;
}

/** `q[c * R + r]` holds BTC with row 0 at the top. `g` rows are joined into one; `width` > `cols` repeats the book. */
export function paintField(
  make: CanvasFactory,
  q: Float32Array,
  cols: number,
  R: number,
  g: number,
  price: number,
  width = cols,
): Field {
  const rows = Math.ceil(R / g);
  const book: Column[] = [];
  const sizes: number[] = [];
  for (let c = 0; c < cols; c++) {
    const data = new Float32Array(R);
    for (let r = 0; r < R; r++) data[R - 1 - r] = q[c * R + r]! * price;
    book.push({ time: c, origin: 0, data, trades: new Map(), price: 0, gap: false });
    if (c % 7) continue;
    for (let r = 0; r < rows; r++) {
      const v = sizeAt(q, R, g, c, r) * price;
      if (v > 0) sizes.push(v);
    }
  }
  const { lo, hi } = scaleRange(sizes, DEFAULT_PRO.lowCut, DEFAULT_PRO.highCut);
  const contrast = balancedContrast(sizes, lo, hi, DEFAULT_PRO.contrast);
  const cv = make(width, rows);
  const ctx = cv.getContext("2d");
  const todo = Array.from({ length: width }, (_, slot) => ({ slot, col: book[slot % cols]! }));
  if (ctx) paintSlots(ctx, todo, rows, R - 1, g, lo, hi, contrast, 0, DEFAULT_PRO.soft);
  return { cv, rows, lo, hi };
}

/** BTC resting in joined row `r` of book column `c`. */
export function sizeAt(q: Float32Array, R: number, g: number, c: number, r: number): number {
  let v = 0;
  for (let k = r * g; k < Math.min(R, (r + 1) * g); k++) v += q[c * R + k]!;
  return v;
}

/** Right of now the current book runs on, fading out at the axis (like the terminal). */
export function drawAhead(
  ctx: Ctx,
  f: Field,
  col: number,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  ctx.drawImage(f.cv, col, 0, 1, f.rows, x, y, w, h);
  const fade = ctx.createLinearGradient(x + w - 22, 0, x + w, 0);
  fade.addColorStop(0, HEAT_LOOK.fade);
  fade.addColorStop(1, HEAT_LOOK.ground);
  ctx.fillStyle = fade;
  ctx.fillRect(x + w - 22, y, 22, h);
}
