import type { ReactNode } from "react";

/** One tool name and its one-line description under a figure. */
type Cap = [name: string, text: string];

function Caps({ items, className }: { items: Cap[]; className?: string }) {
  return (
    <ul className={"lp13-cap " + (className ?? "rv")}>
      {items.map(([name, text]) => (
        <li key={name}>
          <b>{name}</b>
          <span>{text}</span>
        </li>
      ))}
    </ul>
  );
}

/** A canvas figure drawn by the runtime (mount.ts) from src/lib/landing13. */
function Fig({ chart, label }: { chart: string; label: string }) {
  return (
    <figure id={"f-" + chart} className={`lp13-fig lp13-fig-${chart} rv`}>
      <canvas className="lp13-chart" data-chart={chart} role="img" aria-label={label} />
    </figure>
  );
}

function Group({
  id,
  n,
  kicker,
  title,
  text,
  children,
}: {
  id: string;
  n: string;
  kicker: string;
  title: string;
  text: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className="lp13-group" aria-labelledby={id + "-h"}>
      <div className="lp13-wrap">
        <div className="lp13-g-head">
          <div className="rv">
            <p className="lp13-kicker">
              <span className="n">{n}</span>
              {kicker}
            </p>
            <h2 id={id + "-h"} className="lp13-h2">
              {title}
            </h2>
          </div>
          <p className="lp13-text rv">{text}</p>
        </div>
        {children}
      </div>
    </section>
  );
}

/** All 13 tools of the terminal's menu in its six groups, each drawn the way the terminal draws it. */
export function LandingTools() {
  return (
    <>
      <Group
        id="g-chart"
        n="01"
        kicker="Chart"
        title="Where the volume traded."
        text="Volume Profile adds up what traded at each price in the visible range, split into buys and sells. The longest row is the point of control; the band around it holds 70% of the volume."
      >
        <Fig
          chart="vp"
          label="Demo 1-minute BTCUSDT chart with a volume profile on the right: rows split green and red, POC line in yellow, VAH and VAL dashed."
        />
        <Caps items={[["Volume Profile", "Traded volume at each price"]]} />
      </Group>

      <Group
        id="g-book"
        n="02"
        kicker="Order book"
        title="Where orders sit, and what is waiting now."
        text="The Heatmap draws resting limit orders over time, from black through white, yellow and orange to red where the most is waiting. Trades show as bubbles sized by their value, buys green, sells red. Wall lines mark the large orders and say whether they held, were pulled or broke."
      >
        <Fig
          chart="heat"
          label="Demo order-book heatmap: resting orders as lines over time, an ask wall at 64,300 and a bid wall at 64,105 with wall labels, candles with trade bubbles, and a Time and Sales list on the right."
        />
        <Caps
          items={[
            ["Heatmap", "Resting orders over time with trade bubbles"],
            ["Wall lines", "Marks large resting orders on the Heatmap"],
            ["Time & Sales", "Every trade as a live list on the Heatmap"],
          ]}
        />
        <p className="lp13-note lp13-small rv">
          <i />
          Includes days of recorded BTCUSDT depth history from Binance, kept on a rolling basis, so
          you can scroll back and see how the book looked.
        </p>
        <div className="lp13-dom-grid">
          <div className="lp13-dom-copy rv">
            <h3 className="lp13-h3">DOM ladder</h3>
            <p className="lp13-text">
              The book as a ladder: asks above, bids below, the last price and spread in the middle
              row. Bars show the size at each price, large levels are marked WALL, and a size
              flashes when it changes a lot.
            </p>
            <Caps
              className="lp13-cap-col"
              items={[["DOM ladder", "Live bids and asks by price"]]}
            />
          </div>
          <Fig
            chart="dom"
            label="Demo DOM ladder: ask sizes above, bid sizes below, last price and spread in the middle row, wall rows outlined."
          />
        </div>
      </Group>

      <Group
        id="g-trades"
        n="03"
        kicker="Trades & delta"
        title="Who traded inside each candle."
        text="Footprint splits every candle into price rows with sell × buy volume, delta and volume underneath. CVD keeps a running total of buy minus sell volume in the pane below. Whale Trades marks the large trades beside the candle where they printed, sized by value."
      >
        <Fig
          chart="fp"
          label="Demo 5-minute footprint chart: each candle split into about twelve price rows of bid by ask volume, imbalances highlighted, whale trades as small circles beside the candles, and a CVD pane underneath."
        />
        <Caps
          items={[
            ["Footprint", "Buy and sell volume inside each candle"],
            ["CVD", "Running total of buy minus sell volume"],
            ["Whale Trades", "Large trades marked on the chart"],
            ["Time & Sales", "Runs beside the Heatmap in 02"],
          ]}
        />
      </Group>

      <Group
        id="g-pressure"
        n="04"
        kicker="Pressure & flow"
        title="Who is pushing price right now."
        text="Price Pressure scores each candle from its body, where it closed and which wick was rejected, and adds the scores up through the day. Beside it, a plain count of up and down candles. The strip on top reads who has control."
      >
        <Fig
          chart="pp"
          label="Demo price pressure view: 5-minute candles, a cumulative pressure pane and a cumulative candle-direction balance pane, with a control, attack and signal strip on top."
        />
        <Caps items={[["Price Pressure", "Who is pushing price right now"]]} />
      </Group>

      <Group
        id="g-deriv"
        n="05"
        kicker="Derivatives"
        title="Leverage, funding and open contracts."
        text="Liquidations shows forced closes per candle and on price. The Funding Rate card has the live rate, mark and index price and the countdown to the next settlement. Open Interest shows the contracts open now and how that changed."
      >
        <Fig
          chart="dv"
          label="Demo 1-minute chart with liquidation circles on price and a liquidations pane below, plus Funding Rate and Open Interest cards."
        />
        <Caps
          items={[
            ["Liquidations", "Forced closes of leveraged positions"],
            ["Funding Rate", "Live funding, mark/index and next settlement"],
            ["Open Interest", "Open contracts now and over time"],
          ]}
        />
      </Group>

      <Group
        id="g-setups"
        n="06"
        kicker="Setups"
        title="Context markers from order flow."
        text="Flow Radar marks candles where volume and taker flow stand out, draws a stop and a target, and keeps score on the data that is loaded. Setups are not predictions."
      >
        <Fig
          chart="fr"
          label="Demo 1-hour chart with Flow Radar markers, an open setup with stop and target lines, and the Flow Radar panel with demo figures."
        />
        <Caps items={[["Flow Radar", "Context markers from order flow"]]} />
      </Group>
    </>
  );
}
