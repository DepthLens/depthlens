import { useEffect, useRef } from 'react';
import { PLANS, perDay, planLink } from '@/lib/plans';

const FEATURES = ['Full crypto futures terminal', 'Heatmap, Footprint, DOM, CVD', 'All order-flow tools', 'Desk support'];

/** The same three memberships as the Profile menu, revealed with the landing-page rise animation. Every plan has the
 *  same features, so they are listed once under three plan columns that differ only in length and price. */
export function PricingSection() {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => { const el = ref.current; if (!el) return; const io = new IntersectionObserver(([e]) => { if (e?.isIntersecting) { el.classList.add('lp-in'); io.disconnect(); } }, { threshold: .15 }); io.observe(el); return () => io.disconnect(); }, []);
  return (
    <section ref={ref} id="pricing" aria-labelledby="pricing-title" className="lp5-section scroll-mt-16">
      <div className="lp5-wrap">
        <div className="lp-reveal lp5-head">
          <h2 id="pricing-title" className="lp5-h2">One terminal. Pick how long.</h2>
          <p className="lp5-text">Every plan unlocks every tool. Plans differ only in length.</p>
        </div>
        <div className="lp5-plans" role="list">
          {PLANS.map((p, i) => {
            const hot = p.id === '15d';
            return (
              <article key={p.id} role="listitem" aria-label={`${p.name} plan`} className={`lp-reveal lp-plan lp5-plan ${hot ? 'is-hot' : ''}`} style={{ transitionDelay: `${0.1 * (i + 1)}s` }}>
                <div className="lp5-plan-top">
                  <h3>{p.name}</h3>
                  {p.tag && <span className="lp5-plan-tag">{p.tag}</span>}
                </div>
                <p className="lp5-plan-price"><span>${p.price}</span><small>{p.days} days</small></p>
                <p className="lp5-plan-day">${perDay(p).toFixed(2)} per day</p>
                <a href={planLink(p)} target="_blank" rel="noopener noreferrer" className={`s-btn lp5-btn h-10 w-full ${hot ? 's-btn-primary' : 'lp5-btn-ghost'}`}>Choose plan</a>
              </article>
            );
          })}
        </div>
        <div className="lp-reveal lp5-plan-foot" style={{ transitionDelay: '.45s' }}>
          <ul>{FEATURES.map(f => <li key={f}>{f}</li>)}</ul>
          <p>Choosing a plan opens WhatsApp with our desk to complete payment.</p>
        </div>
      </div>
    </section>
  );
}
