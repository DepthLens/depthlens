/* Landing (v13) shared drawing types. */
export type Ctx = CanvasRenderingContext2D;
/** A canvas, or anything with the same 2-D drawing surface (tests pass a Node canvas). */
export type CanvasFactory = (w: number, h: number) => HTMLCanvasElement;
/** An RGB colour as three 0-255 channels. */
export type RGB = readonly number[];
/** A price-to-pixel scale that can also map back from a pixel to a price. */
export interface Scale {
  (p: number): number;
  p: (yy: number) => number;
}
