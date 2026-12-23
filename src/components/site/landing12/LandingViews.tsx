/** The three big views, each a way of reading the same chart: heatmap, footprint, DOM ladder. */
export function LandingViews() {
  return (
    <>
      <section id="tools" className="lp12-intro" aria-labelledby="lp12-intro-h">
        <div className="lp12-wrap">
          <p className="lp12-kicker rv">Three ways to read the chart</p>
          <h2 id="lp12-intro-h" className="lp12-h2 rv">
            One market, three views. <span>Each answers a different question.</span>
          </h2>
        </div>
      </section>

      <section id="heat" className="lp12-view" aria-labelledby="lp12-heat-h">
        <div className="lp12-wrap">
          <div className="lp12-heat-head">
            <div className="rv">
              <p className="lp12-kicker">
                <span className="n">01</span>Heatmap
              </p>
              <h2 id="lp12-heat-h" className="lp12-h2">
                Where orders sit.
              </h2>
            </div>
            <div className="rv">
              <p className="lp12-text">
                Resting limit orders in the book, drawn over time. Bright bands are large orders
                waiting. Watch them hold, get eaten, or get pulled before price arrives.
              </p>
            </div>
          </div>
          <figure className="lp12-fig lp12-fig-heat rv">
            <canvas
              className="lp12-chart"
              data-chart="heat"
              role="img"
              aria-label="Demo heatmap: soft bands of resting orders over time, an ask wall at 64,300 and a bid wall at 64,105, with the price line and trade bubbles between them."
            />
          </figure>
          <p className="lp12-heat-note lp12-small rv">
            <i />
            Includes days of recorded BTCUSDT depth history from Binance, kept on a rolling basis,
            so you can scroll back and see how the book looked.
          </p>
        </div>
      </section>

      <section id="fp" className="lp12-view" aria-labelledby="lp12-fp-h">
        <div className="lp12-wrap">
          <figure className="lp12-fig lp12-fig-fp lp12-fig-first rv">
            <canvas
              className="lp12-chart"
              data-chart="footprint"
              role="img"
              aria-label="Demo footprint: four 5-minute candles split into price levels, sells and buys at each level, one buy imbalance of 412 against 96 marked, delta and volume under each candle."
            />
          </figure>
          <div className="lp12-fp-head">
            <div className="rv">
              <p className="lp12-kicker">
                <span className="n">02</span>Footprint
              </p>
              <h2 id="lp12-fp-h" className="lp12-h2">
                Who traded inside the candle.
              </h2>
            </div>
            <ul className="lp12-fp-notes rv">
              <li>
                <b>Sells × buys</b>
                <span>Volume sold and bought at every price in the candle.</span>
              </li>
              <li>
                <b>Imbalance</b>
                <span>A level where one side traded far more than the other.</span>
              </li>
              <li>
                <b>Delta</b>
                <span>Buys minus sells for the whole candle, right under it.</span>
              </li>
            </ul>
          </div>
        </div>
      </section>

      <section id="dom" className="lp12-view" aria-labelledby="lp12-dom-h">
        <div className="lp12-wrap lp12-dom-grid">
          <div className="lp12-dom-copy rv">
            <p className="lp12-kicker">
              <span className="n">03</span>DOM ladder
            </p>
            <h2 id="lp12-dom-h" className="lp12-h2">
              What&apos;s waiting at each price, now.
            </h2>
            <p className="lp12-text">
              The order book as a ladder: bids on the left, asks on the right, the last price
              between them. Sizes change as orders arrive and leave.
            </p>
            <ul className="lp12-list">
              <li>Walls stand out at a glance</li>
              <li>Last price moves through the rows</li>
              <li>Group levels to read a busy book</li>
            </ul>
          </div>
          <figure className="lp12-fig lp12-fig-dom rv">
            <canvas
              className="lp12-chart"
              data-chart="dom"
              role="img"
              aria-label="Demo DOM ladder: bid and ask sizes at each price, a 318 BTC ask wall at 64,325 and the last price moving just below it."
            />
          </figure>
        </div>
      </section>
    </>
  );
}
