import { useEffect, useRef, useState } from "react";
import { heatImage, paintHero, T_DOM, T_END, T_FP, T_HEAT, type HeroStage } from "@/lib/hero-scene";

/** Landing hero chart: plays the scene in lib/hero-scene once when first on screen (~8.5 s), then stays still. One
 *  canvas, one rAF loop that stops at the end; React state changes only when a tool chip lights. Reduced motion gets the
 *  finished frame at once. */
export function HeroChart({ onStage }: { onStage?: (s: HeroStage) => void }) {
  const box = useRef<HTMLDivElement>(null),
    cv = useRef<HTMLCanvasElement>(null);
  const stageCb = useRef(onStage);
  stageCb.current = onStage;
  useEffect(() => {
    const el = box.current,
      canvas = cv.current,
      ctx = canvas?.getContext("2d");
    if (!el || !canvas || !ctx) return;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const heat = heatImage();
    let W = 0,
      H = 0,
      t = reduced ? T_END : 0,
      raf = 0,
      start = 0,
      stage = -1 as number,
      started = reduced;

    const setStage = (s: HeroStage) => {
      if (s !== stage) {
        stage = s;
        stageCb.current?.(s);
      }
    };
    const fit = () => {
      const r = el.getBoundingClientRect(),
        d = Math.min(2, devicePixelRatio || 1);
      W = Math.max(1, r.width);
      H = Math.max(1, r.height);
      canvas.width = Math.round(W * d);
      canvas.height = Math.round(H * d);
      ctx.setTransform(d, 0, 0, d, 0, 0);
      draw();
    };

    const draw = () => paintHero(ctx, W, H, t, heat);

    const frame = (now: number) => {
      if (!start) start = now;
      t = (now - start) / 1000;
      setStage(t >= T_DOM ? 4 : t >= T_FP ? 3 : t >= T_HEAT ? 2 : 1);
      draw();
      if (t < T_END) raf = requestAnimationFrame(frame);
      else {
        t = T_END;
        draw();
      }
    };
    fit();
    if (reduced) setStage(4);
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    // Play once, when the chart is first on screen.
    const io = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting && !started) {
          started = true;
          raf = requestAnimationFrame(frame);
          io.disconnect();
        }
      },
      { threshold: 0.35 },
    );
    if (!started) io.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
    };
  }, []);
  return (
    <div ref={box} className="lp5-chart-canvas">
      <canvas
        ref={cv}
        className="absolute inset-0 size-full"
        role="img"
        aria-label="Demo chart: BTCUSDT candles rise into a large ask wall on the heatmap and stall; the stalled candle's footprint shows heavy selling at the wall."
      />
    </div>
  );
}

const CHIPS = ["Candles", "Heatmap", "Footprint", "DOM"] as const;

/** Chart frame with a terminal-like toolbar whose tool chips light up as the scene switches each tool on. */
export function HeroChartFrame() {
  const [stage, setStage] = useState<HeroStage>(0);
  return (
    <figure className="lp5-chart" data-stage={stage}>
      <div className="lp5-chart-bar">
        <span className="lp5-sym">BTCUSDT</span>
        <span className="lp5-chart-meta">Binance futures · 5m</span>
        <span className="lp5-chips" aria-hidden>
          {CHIPS.map((c, i) => (
            <span key={c} className={`lp5-chip ${stage >= i + 1 ? "is-on" : ""}`}>
              {c}
            </span>
          ))}
        </span>
        <span className="lp5-demo">Demo data</span>
      </div>
      <HeroChart onStage={setStage} />
      <figcaption className={`lp5-chart-cap ${stage >= 4 ? "is-on" : ""}`}>
        In this demo, the candles only show that price stopped at 64,250. The heatmap shows the
        1,842 BTC resting there, and the footprint shows sellers taking over at that level.
      </figcaption>
    </figure>
  );
}
