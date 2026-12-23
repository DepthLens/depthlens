import type { ReactNode } from "react";
import { Arrow } from "./Arrow";

/** Closing call to action. `secondary` is the Register link for signed-out visitors (none when signed in). */
export function LandingClose({ onOpen, secondary }: { onOpen: () => void; secondary?: ReactNode }) {
  return (
    <section id="close" className="lp12-close" aria-labelledby="lp12-close-h">
      <div className="lp12-wrap">
        <h2 id="lp12-close-h" className="lp12-h2 rv">
          Open the chart and see the book for yourself.
        </h2>
        <div className="lp12-actions rv">
          <button type="button" className="lp12-btn lp12-btn-gold" onClick={onOpen}>
            Open terminal <Arrow />
          </button>
          {secondary}
        </div>
        <p className="lp12-small rv">
          Charts on this page use demo data. Live data in the terminal comes from Binance USDT-M
          futures.
        </p>
      </div>
    </section>
  );
}
