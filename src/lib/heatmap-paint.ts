// Canvas pieces of the heatmap that have a fixed look: ground colours, shaded trade spheres and candles.
// Browser-only at call time (a sphere picture is made once per colour), no React and no sockets.

/** One ground (the near black the colour scale starts from) for chart, axis and side columns, with its text and lines. */
export const HEAT_LOOK = {
  ground: 'rgb(22,30,33)', fade: 'rgba(22,30,33,0)', text: 'rgb(214,221,224)', line: 'rgba(170,176,186,.26)', grid: 'rgba(205,213,217,.5)',
  up: 'rgb(46,204,113)', down: 'rgb(231,76,60)',
} as const;

const CLOCK_MS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14400, 28800, 86400].map(s => s * 1000);
/** The smallest round clock step at least `ms` long, for the time grid. */
export const clockStep = (ms: number) => CLOCK_MS.find(s => s >= ms) ?? CLOCK_MS[CLOCK_MS.length - 1]!;

const BALL = 64; // picture radius; spheres are drawn from it at any size
type RGB = readonly [number, number, number];
const TONES: Record<'buy' | 'sell', { light: RGB; base: RGB; low: RGB; edge: RGB }> = {
  buy: { light: [150, 240, 185], base: [52, 190, 108], low: [22, 112, 62], edge: [8, 48, 28] },
  sell: { light: [255, 160, 145], base: [222, 72, 58], low: [138, 32, 28], edge: [58, 12, 12] },
};
const rgb = (c: RGB, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const balls: Partial<Record<'buy' | 'sell', HTMLCanvasElement>> = {};
function ball(side: 'buy' | 'sell'): HTMLCanvasElement {
  const known = balls[side]; if (known) return known;
  const el = document.createElement('canvas'), size = BALL * 2 + 4; el.width = size; el.height = size;
  const g = el.getContext('2d');
  if (g) {
    const c = size / 2, t = TONES[side], shade = g.createRadialGradient(c + BALL * .34, c - BALL * .34, BALL * .04, c + BALL * .1, c - BALL * .1, BALL * 1.12);
    shade.addColorStop(0, rgb(t.light)); shade.addColorStop(.28, rgb(t.base)); shade.addColorStop(.68, rgb(t.low)); shade.addColorStop(1, rgb(t.edge));
    g.fillStyle = shade; g.beginPath(); g.arc(c, c, BALL, 0, Math.PI * 2); g.fill();
  }
  return (balls[side] = el);
}
/** One shaded sphere, slightly see-through so the heat behind it still shows. */
export function drawSphere(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, buy: boolean) {
  const img = ball(buy ? 'buy' : 'sell'), half = r * (BALL + 2) / BALL;
  ctx.save(); ctx.globalAlpha *= .86; ctx.imageSmoothingEnabled = true; ctx.drawImage(img, x - half, y - half, half * 2, half * 2); ctx.restore();
}

/** Quiet diagonal stripes over a stretch that has no order book, clearly different from an empty (dark) price. */
export function drawNoData(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip(); ctx.strokeStyle = 'rgba(214,221,224,.1)'; ctx.lineWidth = 1; ctx.beginPath();
  const gap = 12; for (let k = Math.floor((x - h) / gap) * gap; k < x + w; k += gap) { ctx.moveTo(k, y + h); ctx.lineTo(k + h, y); }
  ctx.stroke(); ctx.restore();
}

/** Pixel sizes of a candle that covers `wide` px of time. */
export function candleSizes(wide: number): { body: number; wick: number; line: number } {
  const body = Math.max(3, Math.min(36, Math.round(wide * .66)));
  return { body, wick: body >= 7 ? 3 : body >= 5 ? 2 : 1, line: body >= 6 ? 1.5 : 1 };
}
/** White outline and wicks, see-through green or red body: readable over any colour. */
export function drawCandle(ctx: CanvasRenderingContext2D, cx: number, wide: number, open: number, high: number, low: number, close: number) {
  const { body, wick, line } = candleSizes(wide), x = Math.round(cx - body / 2), mid = x + body / 2;
  const y0 = Math.min(open, close), y1 = Math.max(y0 + 1.5, Math.max(open, close)), up = close <= open; // screen y grows downwards
  ctx.fillStyle = 'rgba(6,10,12,.45)';
  if (y0 - high > .5) ctx.fillRect(mid - wick / 2 - 1, high - 1, wick + 2, y0 - high + 1); if (low - y1 > .5) ctx.fillRect(mid - wick / 2 - 1, y1, wick + 2, low - y1 + 1);
  ctx.fillStyle = 'rgb(255,255,255)';
  if (y0 - high > .5) ctx.fillRect(mid - wick / 2, high, wick, y0 - high); if (low - y1 > .5) ctx.fillRect(mid - wick / 2, y1, wick, low - y1);
  ctx.fillStyle = up ? 'rgba(28,232,72,.6)' : 'rgba(240,30,28,.62)'; ctx.fillRect(x, y0, body, y1 - y0);
  ctx.strokeStyle = 'rgb(255,255,255)'; ctx.lineWidth = line; ctx.strokeRect(x + line / 2, y0 + line / 2, body - line, Math.max(.5, y1 - y0 - line));
}
