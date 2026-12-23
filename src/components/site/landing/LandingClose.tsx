import { useEffect, useRef, type ReactNode } from "react";
import { mountClose } from "./mount-page";
import { Arrow, OpenButton, type OpenProps } from "./OpenButton";

/** Closing block: a 1-minute candle growing with the real clock, the countdown to the next one, and the way in. */
export function LandingClose({
  ready,
  secondary,
  ...open
}: OpenProps & { ready?: boolean; secondary?: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    return el ? mountClose(el) : undefined;
  }, []);
  return (
    <section ref={ref} className="lp6-close" aria-labelledby="lp6-close-h">
      <div className="lp6-wrap lp6-close-in">
        <div className="lp6-minute" aria-hidden="true">
          <span className="lp6-minute-wick" />
          <span className="lp6-minute-body" data-lp-grow />
        </div>
        <div className="lp6-close-copy">
          <p className="lp6-kicker">
            <span className="lp6-live">
              Next 1-minute candle in{" "}
              <span className="lp6-num" data-lp-countdown>
                0:00
              </span>
            </span>
            <span className="lp6-still">A new candle every minute</span>
          </p>
          <h2 id="lp6-close-h" className="lp6-h2">
            Be on the chart for the next one.
          </h2>
          <p className="lp6-text">
            {ready
              ? "Your terminal is ready."
              : "Create an account with your email, pick a plan, and open the terminal in your browser."}
          </p>
          <div className="lp6-actions">
            <OpenButton {...open} className="lp6-btn lp6-btn-gold">
              Open terminal <Arrow />
            </OpenButton>
            {secondary}
          </div>
          <p className="lp6-note">
            Charts on this page use demo data. Support:{" "}
            <a href="mailto:depthlens.coy@gmail.com">depthlens.coy@gmail.com</a>
          </p>
        </div>
      </div>
    </section>
  );
}
