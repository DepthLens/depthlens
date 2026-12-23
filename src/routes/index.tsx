import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { supabase } from "@/integrations/supabase/client";
import { loadProfile, type Profile } from "@/lib/session";
import { ProfileModal } from "@/components/ProfileModal";
import { UserAvatar } from "@/components/UserAvatar";
import { applyTheme, readSavedTheme } from "@/lib/themes";
import { STORAGE_KEY } from "@/lib/terminal-state";
import { MiniClip } from "@/components/site/MiniClip";
import type { ClipKind } from "@/lib/landing-clips";
import logo from "@/assets/depthlens-logo.png.asset.json";
import { HeroChartFrame } from "@/components/site/HeroChart";
import { SiteFooter } from "@/components/site/SiteFooter";
import { PricingSection } from "@/components/site/PricingSection";
import { useReveal, useScrolledHeader } from "@/components/site/useReveal";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "DepthLens — See why price stopped" },
      { name: "description", content: "DepthLens is a crypto order flow terminal for Binance USDT futures: live charts, multi-pair tabs, and custom timeframes." },
      { property: "og:title", content: "DepthLens — See why price stopped" },
      { property: "og:description", content: "Live Binance futures charts and order flow tools." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Landing,
});

type Feature = { kind: ClipKind; tool: string; name: string; title: string; text: string; bullets: string[] };

/** The three tools shown large. Heatmap keeps the recorded BTCUSDT history line. */
const FEATURES: Feature[] = [
  { kind: "heatmap", tool: "Heatmap", name: "Heatmap", title: "Where the orders are waiting", text: "Order book depth painted over time. Walls that hold, walls that get pulled, and where price is likely to slow down.", bullets: ["Live order book from Binance or Bybit", "Days of recorded BTCUSDT depth (Binance), kept on a rolling basis", "60-minute saved buffer for every other pair"] },
  { kind: "footprint", tool: "Footprint", name: "Footprint", title: "What traded inside the candle", text: "Buy and sell volume at every price inside each candle, built from real trades.", bullets: ["Bid × Ask, Delta or Volume modes", "Imbalances in bold, point of control outlined", "24 hours saved in your browser, with backfill"] },
  { kind: "dom", tool: "DOM", name: "DOM", title: "The book, price by price", text: "A live depth-of-market ladder with the size at every price and the big walls marked.", bullets: ["Bid and ask depth bars", "Auto price grouping", "Spread and last trade in the middle"] },
];

/** The rest of the toolkit, as a plain list. */
const MORE: [string, string, string][] = [
  ["CVD", "CVD", "Cumulative volume delta under the chart, synced with every candle."],
  ["Volume Profile", "Volume Profile", "Where volume traded in the visible range, with POC and value area."],
  ["Whale Trades", "Whale Trades", "Large trades circled on the chart, sized by their USDT value."],
  ["Liquidations", "Liquidations", "Long and short liquidations per candle, with bubbles on price."],
  ["Flow Radar", "Flow Radar", "Scans taker flow and marks setups on the candles."],
];

const STEPS: [string, string][] = [
  ["Create your account", "Register with your email."],
  ["Pick a plan", "7, 15 or 30 days. Payment is completed on WhatsApp."],
  ["Open the terminal", "It runs in your browser. Add pairs as tabs and switch tools on."],
];

/** Delay step for the hero entrance and scroll reveals (CSS reads --i). */
const stagger = (i: number) => ({ "--i": i }) as CSSProperties;

function Landing() {
  const navigate = useNavigate();
  const [account, setAccount] = useState<Profile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [theme, setThemeState] = useState("gold");
  useEffect(() => {
    setThemeState(readSavedTheme(STORAGE_KEY));
    let on = true;
    const sync = (uid: string | undefined) => { if (!uid) { setAccount(null); setAuthReady(true); return; } void loadProfile(uid).then(p => { if (on) { setAccount(p); setAuthReady(true); } }); };
    void supabase.auth.getSession().then(({ data }) => sync(data.session?.user.id));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => sync(s?.user.id));
    return () => { on = false; sub.subscription.unsubscribe(); };
  }, []);
  // Same saved theme the terminal uses, so the whole site switches together.
  const setTheme = (t: string) => {
    setThemeState(t); applyTheme(t);
    try { const o = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") ?? {}; localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...o, theme: t })); } catch { /* storage blocked */ }
  };
  // Only registered, signed-in users can open the terminal.
  const open = (t: string | null) => { if (!account) { void navigate({ to: "/register" }); return; } void navigate({ to: "/terminal", ...(t ? { search: { tool: t } as never } : {}) }); };
  const userName = account ? (account.display_name || account.email.split("@")[0] || "Trader") : "";
  const rootRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  useReveal(rootRef);
  useScrolledHeader(headerRef);
  return (
    <div ref={rootRef} className="dl-site lp-site lp3 lp5 flex min-h-dvh flex-col">
      <a href="#main" className="lp3-skip">Skip to content</a>
      <header ref={headerRef} className="lp3-header lp5-header sticky top-0 z-20">
        <div className="lp5-wrap flex h-14 items-center gap-6">
          <Link to="/" className="flex items-center gap-2.5" aria-label="DepthLens home">
            <span className="s-logo rounded-md"><img src={logo.url} alt="" className="size-7 rounded-md" /></span>
            <span className="text-[15px] font-semibold tracking-tight">Depth<span className="s-gold">Lens</span></span>
          </Link>
          <nav aria-label="Sections" className="lp5-nav hidden items-center gap-6 md:flex">
            <a href="#tools">Tools</a><a href="#start">How it works</a><a href="#pricing">Pricing</a><a href="mailto:depthlens.coy@gmail.com">Support</a>
          </nav>
          <div className="ml-auto flex items-center gap-2">
            {account ? <>
              <button type="button" onClick={() => setShowProfile(true)} aria-label="Open profile" className="lp3-user flex min-w-0 items-center gap-2">
                <UserAvatar path={account.avatar_url} name={userName} className="size-7 bg-[var(--s-surface)] text-xs text-[var(--s-gold)]" />
                <span className="lp-user-name max-w-40 truncate text-sm">{userName}</span>
              </button>
              <button type="button" onClick={() => open(null)} className="s-btn s-btn-primary lp5-btn hidden h-9 px-4 sm:inline-flex">Open terminal</button>
            </> : authReady && <>
              <Link to="/login" className="lp5-navlink px-2 text-sm">Log in</Link>
              <Link to="/register" className="s-btn s-btn-primary lp5-btn h-9 px-4">Register</Link>
            </>}
          </div>
        </div>
      </header>
      <main id="main" className="relative z-10 flex flex-1 flex-col">
        <section className="lp-hero lp5-hero" aria-labelledby="hero-title">
          <div className="lp5-wrap">
            <div className="lp5-hero-top">
              <h1 id="hero-title" className="lp5-h1">
                <span className="lp5-line"><span className="lp3-enter" style={stagger(0)}>See why</span></span>{" "}
                <span className="lp5-line"><span className="lp3-enter" style={stagger(1)}>price stopped.</span></span>
              </h1>
              <div className="lp5-hero-side">
                <p className="lp3-enter lp5-lede lp-hero-sub" style={stagger(2)}>Candles show where price went. DepthLens shows the orders behind it: heatmap, footprint, DOM and CVD on live Binance and Bybit futures, in your browser.</p>
                <div className="lp3-enter lp5-actions" style={stagger(3)}>
                  <button type="button" onClick={() => open(null)} className="s-btn s-btn-primary lp5-btn h-11 px-5">Open Terminal <ArrowRight className="size-4" aria-hidden /></button>
                  <a href="#pricing" className="s-btn lp5-btn-ghost h-11 px-5">See plans</a>
                </div>
              </div>
            </div>
            <div className="lp3-enter lp3-enter-shot" style={stagger(3)}>
              <HeroChartFrame />
            </div>
          </div>
        </section>

        <section id="tools" aria-labelledby="tools-title" className="lp5-section scroll-mt-16">
          <div className="lp5-wrap">
            <div className="lp5-head" data-reveal>
              <h2 id="tools-title" className="lp5-h2">Switch on what you need.</h2>
              <p className="lp5-text">Every tool runs on the same chart. Turn them on from the Order flow menu and combine them.</p>
            </div>
            <div className="lp5-features">
              {FEATURES.map((f, i) => (
                <article key={f.kind} className={`lp5-feature ${i % 2 ? "is-flip" : ""}`} aria-labelledby={`f-${f.kind}`}>
                  <div className="lp5-feature-copy" data-reveal>
                    <p className="lp5-kicker">{f.name}</p>
                    <h3 id={`f-${f.kind}`} className="lp5-h3">{f.title}</h3>
                    <p className="lp5-text">{f.text}</p>
                    <ul className="lp5-ticks">{f.bullets.map(b => <li key={b}>{b}</li>)}</ul>
                    <button type="button" onClick={() => open(f.tool)} className="lp5-textlink">Open {f.name} <ArrowRight className="size-3.5" aria-hidden /></button>
                  </div>
                  <div className="lp5-feature-view" data-reveal data-side={i % 2 ? "left" : "right"}>
                    <MiniClip kind={f.kind} label={f.name} />
                  </div>
                </article>
              ))}
            </div>
            <div className="lp5-more">
              <h3 className="lp5-more-title" data-reveal>Also in the terminal</h3>
              <ul>
                {MORE.map(([name, tool, text], i) => (
                  <li key={tool} data-reveal style={stagger(i)} className="lp5-more-row">
                    <span className="lp5-more-name">{name}</span>
                    <span className="lp5-more-text">{text}</span>
                    <button type="button" onClick={() => open(tool)} className="lp5-more-open" aria-label={`Open ${name}`}>Open <ArrowRight className="size-3.5" aria-hidden /></button>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        <section id="start" aria-labelledby="start-title" className="lp5-section scroll-mt-16">
          <div className="lp5-wrap">
            <div className="lp5-head" data-reveal>
              <h2 id="start-title" className="lp5-h2">Three steps to a live chart.</h2>
            </div>
            <ol className="lp5-steps" data-reveal>
              {STEPS.map(([title, text], i) => (
                <li key={title} className="lp5-step" style={stagger(i)}>
                  <span className="lp5-step-dot" aria-hidden>{i + 1}</span>
                  <h3 className="lp5-step-title">{title}</h3>
                  <p className="lp5-step-text">{text}</p>
                  {i === 0 && !account && <Link to="/register" className="lp5-textlink">Register <ArrowRight className="size-3.5" aria-hidden /></Link>}
                  {i === 1 && <a href="#pricing" className="lp5-textlink">See plans <ArrowRight className="size-3.5" aria-hidden /></a>}
                  {i === 2 && <button type="button" onClick={() => open(null)} className="lp5-textlink">Open Terminal <ArrowRight className="size-3.5" aria-hidden /></button>}
                </li>
              ))}
            </ol>
          </div>
        </section>

        <PricingSection />

        <section aria-labelledby="cta-title" className="lp5-section lp5-close">
          <div className="lp5-wrap" data-reveal>
            <svg className="lp5-close-line" viewBox="0 0 1200 120" preserveAspectRatio="none" aria-hidden>
              <polyline pathLength="1" points="0,96 60,90 120,94 180,80 240,84 300,70 360,74 420,58 480,64 540,50 600,56 660,44 720,48 780,36 840,40 900,30 960,34 1020,26 1080,30 1140,22 1200,24" />
            </svg>
            <h2 id="cta-title" className="lp5-h2">Read the book, not just the candles.</h2>
            <p className="lp5-text">{account ? "Your terminal is ready." : "Create an account and open the terminal in your browser."}</p>
            <div className="lp5-actions">
              <button type="button" onClick={() => open(null)} className="s-btn s-btn-primary lp5-btn h-11 px-5">Open Terminal <ArrowRight className="size-4" aria-hidden /></button>
            </div>
          </div>
        </section>
      </main>
      {showProfile && account && <ProfileModal account={account} theme={theme} setTheme={setTheme} openTerminal onClose={() => setShowProfile(false)} />}
      <SiteFooter logoUrl={logo.url} onOpenTool={open} />
    </div>
  );
}
