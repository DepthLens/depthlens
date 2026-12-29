import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { menuFit, seenArea } from '@/lib/menu-fit';

/** Toolbar menu that opens out of its own button and closes back into it (om-in / om-out, origin at the button). */
export function MenuDropdown({ open, onClose, button, children, label, mobile, theme, width = 'w-[22rem]' }: { open: boolean; onClose: () => void; button: ReactNode; children: ReactNode; label: string; mobile: boolean; theme: string; width?: string }) {
  const [shown, setShown] = useState(open), [leaving, setLeaving] = useState(false);
  const root = useRef<HTMLDivElement>(null), menu = useRef<HTMLElement>(null);
  const closeRef = useRef(onClose); closeRef.current = onClose;
  // Phones: the menu spans the screen width just under the button row, wherever the button sits.
  const [top, setTop] = useState(0), [originX, setOriginX] = useState(0);
  useLayoutEffect(() => { if (!open || !root.current) return; const r = root.current.getBoundingClientRect(); setOriginX(r.width / 2 + (mobile ? r.left - 8 : 0)); if (mobile) setTop(r.bottom + 4); }, [open, mobile]);
  // Wider screens: the menu hangs from its button, moved left when it would run off the right edge (a phone showing the
  // desktop site, a narrow window). On every screen it ends above the bottom edge.
  const [fit, setFit] = useState<{ shift: number; maxHeight: number } | null>(null);
  useLayoutEffect(() => {
    if (!open || !shown) return;
    const place = () => {
      const r = root.current?.getBoundingClientRect(), w = menu.current?.offsetWidth; if (!r || !w) return;
      setFit(menuFit({ left: r.left, top: r.bottom + 4 }, w, seenArea(w)));
      if (mobile) setTop(r.bottom + 4);
    };
    place(); window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [open, shown, mobile]);
  const shift = mobile ? 0 : fit?.shift ?? 0;
  useEffect(() => { if (open) { setShown(true); setLeaving(false); return; } if (!shown) return; setLeaving(true); const t = setTimeout(() => { setShown(false); setLeaving(false); }, 200); return () => clearTimeout(t); }, [open]);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') closeRef.current(); };
    const down = (e: PointerEvent) => { if (root.current && !root.current.contains(e.target as Node)) closeRef.current(); };
    window.addEventListener('keydown', key); document.addEventListener('pointerdown', down);
    return () => { window.removeEventListener('keydown', key); document.removeEventListener('pointerdown', down); };
  }, [open]);
  return <div ref={root} className="relative shrink-0">
    {button}
    {shown && <section ref={menu} role="dialog" aria-label={label} data-theme={theme} data-mobile={mobile || undefined} style={{ transformOrigin: `${originX - shift}px 0`, ...(mobile ? { top } : { left: shift }), ...(fit ? { maxHeight: `min(${mobile ? '70dvh' : '75vh'}, ${fit.maxHeight}px)` } : {}) }} className={`${leaving ? 'om-out' : 'om-in'} ${mobile ? 'fixed inset-x-2 max-h-[70dvh]' : `absolute top-full mt-1 ${width} max-w-[calc(100vw-1rem)] max-h-[75vh]`} z-50 flex flex-col overflow-hidden rounded-md border border-t-border bg-t-panel text-t-text shadow-2xl`}>
      {children}
    </section>}
  </div>;
}
