import { useEffect, useRef } from 'react';
import { Check } from 'lucide-react';
import { PLANS, perDay, planLink } from '@/lib/plans';

const FEATURES = ['Full crypto futures terminal', 'Heatmap, Footprint, DOM, CVD', 'All order-flow tools', 'Desk support'];

/** The same three memberships as the Profile menu, revealed with the landing-page rise animation.
 *  Every plan has the same features, so they are listed once beside a price table with one row per plan. */
export function PricingSection() {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => { const el = ref.current; if (!el) return; const io = new IntersectionObserver(([e]) => { if (e?.isIntersecting) { el.classList.add('lp-in'); io.disconnect(); } }, { threshold: .15 }); io.observe(el); return () => io.disconnect(); }, []);
  return (
    <section ref={ref} id="pricing" aria-labelledby="pricing-title" className="lp4-section scroll-mt-20">
      <div className="lp4-wrap lp4-pricing">
        <div className="lp-reveal lp4-pricing-side">
          <p className="lp4-kicker">Memberships</p>
          <h2 id="pricing-title" className="lp4-h2">One terminal. Pick how long.</h2>
          <p className="lp4-text mt-4">Every plan unlocks every tool in the terminal. Plans differ only in length.</p>
          <ul className="lp4-incl">
            {FEATURES.map(f => <li key={f}><Check className="s-gold size-4 shrink-0" aria-hidden />{f}</li>)}
          </ul>
        </div>
        <div className="lp4-pricing-main">
        <div className="lp4-table" role="list">
          {PLANS.map((p, i) => {
            const hot = p.id === '15d';
            return (
              <article key={p.id} role="listitem" aria-label={`${p.name} plan`} className={`lp-reveal lp-plan lp4-row ${hot ? 'lp4-row-hot' : ''}`} style={{ transitionDelay: `${0.08 * (i + 1)}s` }}>
                <div className="lp4-row-name">
                  <h3>{p.name}</h3>
                  {p.tag ? <span className="lp4-row-tag">{p.tag}</span> : <span className="lp4-row-days">{p.days} days</span>}
                </div>
                <p className="lp4-row-price"><span>${p.price}</span><small>/ {p.days} days</small></p>
                <p className="lp4-row-day">${perDay(p).toFixed(2)}<small> per day</small></p>
                <a href={planLink(p)} target="_blank" rel="noopener noreferrer" className={`s-btn h-10 px-5 ${hot ? 's-btn-primary' : 's-btn-secondary'}`}>Choose plan</a>
              </article>
            );
          })}
        </div>
        <p className="lp-reveal lp4-note">Choosing a plan opens WhatsApp with our desk to complete payment.</p>
        </div>
      </div>
    </section>
  );
}
