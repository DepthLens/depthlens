import { useEffect, useRef } from "react";
import { fmtN, fmtP, sharedWorld, storyFacts } from "@/lib/landing/scene";
import { mountStory } from "./mount-story";
import { Arrow, OpenButton, type OpenProps } from "./OpenButton";
import { MORE_TOOLS } from "./tools";

/**
 * Hero, scroll story and terminal on one sticky canvas: trades build the 14:24 candle, scrolling moves the camera into
 * that candle (footprint), out to the book beside it (DOM) and the book over time (heatmap), and the last scene settles
 * into the terminal, which keeps running from the same series.
 */
export function LandingStory(props: OpenProps) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    return el ? mountStory(el) : undefined;
  }, []);
  const f = storyFacts(sharedWorld());
  return (
    <section ref={ref} className="lp6-story" aria-label="DepthLens demo chart">
      <span id="tools" className="lp6-anchor lp6-anchor-tools" aria-hidden="true" />
      <span id="terminal" className="lp6-anchor lp6-anchor-term" aria-hidden="true" />
      <div className="lp6-stage" data-lp-stage>
        <canvas
          id="lp6-chart"
          data-lp-canvas
          className="lp6-canvas"
          tabIndex={-1}
          aria-label="Demo BTCUSDT chart. In the terminal part: arrow keys move between candles, Enter opens a candle's footprint, Escape closes it."
        />

        <div className="lp6-hero" data-lp-hero>
          <p className="lp6-eyebrow">
            <span className="lp6-demo">Demo data</span>
            <span>BTCUSDT · 1m · trades replayed</span>
          </p>
          <h1 className="lp6-h1">
            This candle is{" "}
            <span className="lp6-count" data-lp-count>
              {f.trades}
            </span>{" "}
            trades.
            <span className="lp6-h1-b">DepthLens shows you every one.</span>
          </h1>
          <p className="lp6-lede">
            An order-flow terminal for crypto futures, in the browser. Live data from Binance and
            Bybit USDT futures; pairs open as tabs and tools switch on over the chart.
          </p>
          <div className="lp6-actions">
            <OpenButton {...props} className="lp6-btn lp6-btn-gold">
              Open terminal <Arrow />
            </OpenButton>
            <a href="#terminal" className="lp6-btn lp6-btn-line">
              Try the chart
            </a>
          </div>
          <p className="lp6-hint">Scroll, and the camera goes into this candle.</p>
        </div>

        <div className="lp6-caps">
          <article className="lp6-cap" data-lp-cap="1" aria-labelledby="lp6-c1">
            <p className="lp6-kicker">
              <span>01</span> Footprint
            </p>
            <h2 id="lp6-c1" className="lp6-h2">
              Open the candle.
            </h2>
            <p className="lp6-text">
              Buy and sell volume at every price, built from the same {f.trades} trades. At{" "}
              {fmtP(f.topRow)} sellers hit {fmtN(f.topBid, 2)} BTC into the bid while buyers lifted{" "}
              {fmtN(f.topAsk, 2)}.{" "}
              {f.poc === f.topRow
                ? "That row is also the point of control."
                : `The point of control, the most traded row, is ${fmtP(f.poc)}.`}
            </p>
            <p className="lp6-small">
              Bid × Ask, Delta or Volume modes · imbalances in bold · point of control outlined · 24
              hours saved in the browser, with backfill.
            </p>
          </article>
          <article className="lp6-cap" data-lp-cap="2" aria-labelledby="lp6-c2">
            <p className="lp6-kicker">
              <span>02</span> DOM
            </p>
            <h2 id="lp6-c2" className="lp6-h2">
              Look at what sat above it.
            </h2>
            <p className="lp6-text">
              The ladder beside the candle: {fmtN(f.wallSize, 2)} BTC resting at 64,100. The candle
              topped at {fmtP(f.high)} and closed at {fmtP(f.close)}.
            </p>
            <p className="lp6-small">
              Size at every price · big walls marked · spread and last trade in the middle · auto
              price grouping.
            </p>
          </article>
          <article className="lp6-cap" data-lp-cap="3" aria-labelledby="lp6-c3">
            <p className="lp6-kicker">
              <span>03</span> Heatmap
            </p>
            <h2 id="lp6-c3" className="lp6-h2">
              Now the book over time.
            </h2>
            <p className="lp6-text">
              The 64,100 wall held for {f.wallHeldMin} minutes. The bid wall at 64,000 was pulled at{" "}
              {f.bidPulledAt}.
            </p>
            <ul className="lp6-list">
              <li>Live order book from Binance or Bybit</li>
              <li>Days of recorded BTCUSDT depth history (Binance), kept on a rolling basis</li>
              <li>60-minute saved buffer for every other pair</li>
            </ul>
          </article>
        </div>

        <div className="lp6-term" data-lp-term>
          <div className="lp6-term-head">
            <h2 className="lp6-h2">Now it is your chart.</h2>
            <p className="lp6-text">
              Same candles, still running. Point for the crosshair, click or tap a candle to open
              its footprint.
            </p>
          </div>
          <div className="lp6-toolbar" role="toolbar" aria-label="Chart tools">
            <button type="button" className="lp6-tool" data-lp-tool="heatmap" aria-pressed="true">
              Heatmap
            </button>
            <button
              type="button"
              className="lp6-tool"
              data-lp-tool="footprint"
              aria-pressed="false"
            >
              Footprint
            </button>
            <button type="button" className="lp6-tool" data-lp-tool="dom" aria-pressed="true">
              DOM
            </button>
            <span className="lp6-demo">Demo data</span>
            <span className="lp6-clock" data-lp-clock />
          </div>
          <div className="lp6-more">
            <h3 className="lp6-more-h">Five more tools</h3>
            <ul>
              {MORE_TOOLS.map((t) => (
                <li key={t.id}>
                  <button
                    type="button"
                    className="lp6-row"
                    data-lp-tool={t.id}
                    aria-pressed="false"
                  >
                    <span className="lp6-row-name">{t.name}</span>
                    <span className="lp6-row-read" data-lp-read={t.id} />
                    <span className="lp6-row-text">{t.text}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <button
            type="button"
            className="lp6-inset-x"
            data-lp-inset-x
            hidden
            aria-label="Close footprint"
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>
      </div>
    </section>
  );
}
