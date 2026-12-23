import { Arrow } from "./Arrow";

/** Full-screen chart hero: BTCUSDT climbs into a sell wall at 64,500, buyers take part of it, it holds. */
export function LandingHero({ onOpen }: { onOpen: () => void }) {
  return (
    <section id="top" className="lp13-hero" aria-labelledby="lp13-hero-h">
      <canvas
        className="lp13-chart"
        data-chart="hero"
        role="img"
        aria-label="Demo chart: BTCUSDT climbs into a sell wall at 64,500. Buyers take 96 of its 412 BTC, the wall holds and price turns down."
      />
      <div className="lp13-hero-copy">
        <p className="lp13-eyebrow rv">
          <i />
          Order flow for Binance futures
        </p>
        <h1 id="lp13-hero-h" className="lp13-h1 rv">
          See what price
          <br />
          is running into.
        </h1>
        <p className="lp13-lede rv">
          Resting orders, the trades that hit them and what every candle traded, on one live chart
          in your browser.
        </p>
        <div className="lp13-actions rv">
          <button type="button" className="lp13-btn lp13-btn-gold" onClick={onOpen}>
            Open terminal <Arrow />
          </button>
          <a className="lp13-btn lp13-btn-line" href="#plans">
            See plans
          </a>
        </div>
      </div>
    </section>
  );
}
