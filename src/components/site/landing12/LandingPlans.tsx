import { PLANS, planLink } from "@/lib/plans";

/** Plans from plans.ts; Choose plan opens WhatsApp with the plan (and the account email when signed in). */
export function LandingPlans({ email }: { email?: string }) {
  return (
    <section id="plans" className="lp12-plans" aria-labelledby="lp12-plans-h">
      <div className="lp12-wrap">
        <div className="lp12-plans-head">
          <div className="rv">
            <p className="lp12-kicker">Plans</p>
            <h2 id="lp12-plans-h" className="lp12-h2">
              Every tool, for as long as you need it.
            </h2>
          </div>
          <p className="lp12-text rv">
            Plans differ only in length. Every plan unlocks every tool. Payment is completed on
            WhatsApp.
          </p>
        </div>
        <div className="lp12-plan-row rv">
          {PLANS.map((p) => {
            const pop = p.tag === "Most popular";
            return (
              <div key={p.id} className={"lp12-plan" + (pop ? " is-pop" : "")}>
                <div className="lp12-plan-top">
                  <span className="lp12-plan-name">{p.name}</span>
                  {p.tag && <span className="lp12-tag">{p.tag}</span>}
                </div>
                <div className="lp12-plan-days lp12-num">
                  {p.days}
                  <small>days</small>
                </div>
                <div className="lp12-plan-price lp12-num">${p.price}</div>
                <a
                  className={"lp12-btn " + (pop ? "lp12-btn-gold" : "lp12-btn-line")}
                  href={planLink(p, email)}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Choose the ${p.days}-day plan, $${p.price}, on WhatsApp`}
                >
                  Choose plan
                </a>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
