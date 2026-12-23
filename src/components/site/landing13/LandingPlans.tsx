import { PLANS, planLink } from "@/lib/plans";

/** Plans from plans.ts; Choose plan opens WhatsApp with the plan (and the account email when signed in). */
export function LandingPlans({ email }: { email?: string }) {
  return (
    <section id="plans" className="lp13-plans" aria-labelledby="lp13-plans-h">
      <div className="lp13-wrap">
        <div className="lp13-plans-head">
          <div className="rv">
            <p className="lp13-kicker">Plans</p>
            <h2 id="lp13-plans-h" className="lp13-h2">
              Every tool, for as long as you need it.
            </h2>
          </div>
          <p className="lp13-text rv">
            Plans differ only in length. Every plan unlocks every tool. Payment is completed on
            WhatsApp.
          </p>
        </div>
        <div className="lp13-plan-row rv">
          {PLANS.map((p) => {
            const pop = p.tag === "Most popular";
            return (
              <div key={p.id} className={"lp13-plan" + (pop ? " is-pop" : "")}>
                <div className="lp13-plan-top">
                  <span className="lp13-plan-name">{p.name}</span>
                  {p.tag && <span className="lp13-tag">{p.tag}</span>}
                </div>
                <div className="lp13-plan-days lp13-num">
                  {p.days}
                  <small>days</small>
                </div>
                <div className="lp13-plan-price lp13-num">${p.price}</div>
                <a
                  className={"lp13-btn " + (pop ? "lp13-btn-gold" : "lp13-btn-line")}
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
