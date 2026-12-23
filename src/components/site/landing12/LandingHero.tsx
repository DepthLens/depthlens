import { Arrow } from "./Arrow";

/** Full-screen chart hero: BTCUSDT climbs into a sell wall at 64,500, buyers take part of it, it holds. */
export function LandingHero({ onOpen }: { onOpen: () => void }) {
  return (
    <section id="top" className="lp12-hero" aria-labelledby="lp12-hero-h">
      <canvas
        className="lp12-chart"
        data-chart="hero"
        role="img"
        aria-label="Demo chart: BTCUSDT climbs into a sell wall at 64,500. Buyers take 96 of its 412 BTC, the wall holds and price turns down."
      />
      <div className="lp12-hero-copy">
        <p className="lp12-eyebrow rv">
          <i />
          Order flow for Binance futures
        </p>
        <h1 id="lp12-hero-h" className="lp12-h1 rv">
          See what price
          <br />
          is running into.
        </h1>
        <p className="lp12-lede rv">
          Resting orders, the trades that hit them and what every candle traded, on one live chart
          in your browser.
        </p>
        <div className="lp12-actions rv">
          <button type="button" className="lp12-btn lp12-btn-gold" onClick={onOpen}>
            Open terminal <Arrow />
          </button>
          <a className="lp12-btn lp12-btn-line" href="#plans">
            See plans
          </a>
        </div>
      </div>
    </section>
  );
}
