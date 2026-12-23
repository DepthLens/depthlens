import type { ReactNode } from "react";
import { Arrow } from "./Arrow";

/** Closing call to action. `secondary` is the Register link for signed-out visitors (none when signed in). */
export function LandingClose({ onOpen, secondary }: { onOpen: () => void; secondary?: ReactNode }) {
  return (
    <section id="close" className="lp13-close" aria-labelledby="lp13-close-h">
      <div className="lp13-wrap">
        <h2 id="lp13-close-h" className="lp13-h2 rv">
          Open the chart and see the book for yourself.
        </h2>
        <div className="lp13-actions rv">
          <button type="button" className="lp13-btn lp13-btn-gold" onClick={onOpen}>
            Open terminal <Arrow />
          </button>
          {secondary}
        </div>
        <p className="lp13-small rv">
          Charts on this page use demo data. Live data in the terminal comes from Binance USDT-M
          futures.
        </p>
      </div>
    </section>
  );
}
