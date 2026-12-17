import { useEffect, type RefObject } from 'react';

/** Scroll reveal for the public pages: every `[data-reveal]` element inside `root` fades up once when it enters the
 *  viewport (one shared IntersectionObserver). Elements already on screen when the page loads are shown at once, and
 *  nothing is hidden until JavaScript runs, so server-rendered content never stays invisible. */
export function useReveal(root: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const items = Array.from(el.querySelectorAll<HTMLElement>('[data-reveal]'));
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced || !('IntersectionObserver' in window)) { items.forEach(i => i.classList.add('is-in')); return; }
    const vh = innerHeight;
    for (const i of items) if (i.getBoundingClientRect().top < vh * 0.92) i.classList.add('is-in');
    el.classList.add('lp3-motion');
    const io = new IntersectionObserver(entries => {
      for (const e of entries) if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); }
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });
    items.forEach(i => { if (!i.classList.contains('is-in')) io.observe(i); });
    return () => { io.disconnect(); };
  }, [root]);
}

/** Adds `data-scrolled` to the header once the page has scrolled, so it can switch to its solid style. */
export function useScrolledHeader(header: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = header.current;
    if (!el) return;
    let raf = 0;
    const sync = () => { raf = 0; el.toggleAttribute('data-scrolled', scrollY > 8); };
    const on = () => { if (!raf) raf = requestAnimationFrame(sync); };
    sync();
    addEventListener('scroll', on, { passive: true });
    return () => { removeEventListener('scroll', on); if (raf) cancelAnimationFrame(raf); };
  }, [header]);
}
