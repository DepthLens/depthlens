import { useEffect, useRef } from 'react';
import { Check } from 'lucide-react';
import { PLANS, perDay, planLink } from '@/lib/plans';

const FEATURES = ['Full crypto futures terminal', 'Heatmap, Footprint, DOM, CVD', 'All order-flow tools', 'Desk support'];

/** The same three memberships as the Profile menu, revealed with the landing-page rise animation.
 *  Every plan has the same features, so they are listed once in a strip under the plans instead of on each card. */
export function PricingSection() {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => { const el = ref.current; if (!el) return; const io = new IntersectionObserver(([e]) => { if (e?.isIntersecting) { el.classList.add('lp-in'); io.disconnect(); } }, { threshold: .15 }); io.observe(el); return () => io.disconnect(); }, []);
  return (
    <section ref={ref} id="pricing" aria-labelledby="pricing-title" className="lp3-section scroll-mt-16">
      <div className="lp3-wrap">
        <div className="lp-reveal lp3-head lp3-head-c">
          <div>
            <p className="lp3-eyebrow">Memberships</p>
            <h2 id="pricing-title" className="lp3-h2">Pick your plan</h2>
          </div>
          <p className="lp3-head-text">Every plan unlocks every tool in the terminal. Plans differ only in length.</p>
        </div>
        <div className="lp3-plans">
          <div className="lp-reveal lp3-plan-incl">
            <p className="lp3-plan-incl-head">Every plan includes</p>
            <ul className="mt-4 space-y-3 text-sm">
              {FEATURES.map(f => <li key={f} className="flex items-start gap-2.5"><Check className="s-gold mt-0.5 size-4 shrink-0" aria-hidden />{f}</li>)}
            </ul>
          </div>
          {PLANS.map((p, i) => {
            const hot = p.id === '15d';
            return (
              <article key={p.id} aria-label={`${p.name} plan`} className={`lp-reveal lp-plan lp3-plan ${hot ? 'lp3-plan-hot' : ''}`} style={{ transitionDelay: `${0.06 * (i + 1)}s` }}>
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="text-base font-semibold">{p.name}</h3>
                  {p.tag && <span className="lp3-plan-tag">{p.tag}</span>}
                </div>
                <p className="mt-6 flex items-baseline gap-1.5"><span className="lp3-price">${p.price}</span><span className="s-muted text-sm">/ {p.days} days</span></p>
                <p className="s-muted mt-1 text-xs tabular-nums">${perDay(p).toFixed(2)} per day</p>
                <a href={planLink(p)} target="_blank" rel="noopener noreferrer" className={`s-btn mt-8 h-10 w-full ${hot ? 's-btn-primary' : 's-btn-secondary'}`}>Choose plan</a>
              </article>
            );
          })}
        </div>
        <p className="lp-reveal s-muted mt-5 text-xs">Choosing a plan opens WhatsApp with our desk to complete payment.</p>
      </div>
    </section>
  );
}
