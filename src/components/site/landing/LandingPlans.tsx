import { useEffect, useRef, type CSSProperties } from "react";
import { PLANS, planLink } from "@/lib/plans";
import { mountPlans } from "./mount-page";
import { Arrow } from "./OpenButton";

const DAYS = Array.from({ length: 30 }, (_, d) => d);

/** Plans as lengths on one 30-day track: each plan's days fill in, one day at a time, when the section shows. */
export function LandingPlans({ email }: { email?: string }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    return el ? mountPlans(el) : undefined;
  }, []);
  return (
    <section ref={ref} id="pricing" className="lp6-plans" aria-labelledby="lp6-plans-h">
      <div className="lp6-wrap">
        <div className="lp6-plans-head">
          <p className="lp6-kicker">Plans</p>
          <h2 id="lp6-plans-h" className="lp6-h2">
            Every tool, for as long as you need it.
          </h2>
          <p className="lp6-text">
            Plans differ only in length. Every plan unlocks every tool. Payment is completed on
            WhatsApp.
          </p>
        </div>
        <ol className="lp6-plan-list">
          {PLANS.map((p, i) => (
            <li
              key={p.id}
              className={"lp6-plan" + (p.tag === "Most popular" ? " is-pop" : "")}
              style={{ "--i": i } as CSSProperties}
            >
              <div className="lp6-plan-top">
                <h3 className="lp6-plan-name">{p.name}</h3>
                {p.tag && <span className="lp6-tag">{p.tag}</span>}
              </div>
              <div className="lp6-plan-len">
                <span className="lp6-plan-days">{p.days}</span> days
              </div>
              <div className="lp6-track" aria-hidden="true">
                {DAYS.map((d) => (
                  <i
                    key={d}
                    className={d < p.days ? "on" : undefined}
                    style={{ "--d": d } as CSSProperties}
                  />
                ))}
              </div>
              <div className="lp6-plan-foot">
                <p className="lp6-price">${p.price}</p>
                <a
                  href={planLink(p, email)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={
                    "lp6-btn " + (p.tag === "Most popular" ? "lp6-btn-gold" : "lp6-btn-line")
                  }
                  aria-label={`Choose the ${p.days}-day plan, $${p.price}, on WhatsApp`}
                >
                  Choose plan <Arrow />
                </a>
              </div>
            </li>
          ))}
        </ol>
        <div className="lp6-scale" aria-hidden="true">
          <span>Day 1</span>
          <span>7</span>
          <span>15</span>
          <span>30</span>
        </div>
      </div>
    </section>
  );
}
