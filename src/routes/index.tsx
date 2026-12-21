import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { supabase } from "@/integrations/supabase/client";
import { loadProfile, type Profile } from "@/lib/session";
import { ProfileModal } from "@/components/ProfileModal";
import { UserAvatar } from "@/components/UserAvatar";
import { applyTheme, readSavedTheme } from "@/lib/themes";
import { STORAGE_KEY } from "@/lib/terminal-state";
import { PriceTicker } from "@/components/site/PriceTicker";
import { ToolGrid, type ToolInfo } from "@/components/site/ToolGrid";
import logo from "@/assets/depthlens-logo.png.asset.json";
import { Hero3DVisual } from "@/components/site/Hero3DVisual";
import { SiteFooter } from "@/components/site/SiteFooter";
import { PricingSection } from "@/components/site/PricingSection";
import { useReveal, useScrolledHeader } from "@/components/site/useReveal";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "DepthLens — See the order flow behind every candle" },
      { name: "description", content: "DepthLens is a crypto order flow terminal for Binance USDT futures: live charts, multi-pair tabs, and custom timeframes." },
      { property: "og:title", content: "DepthLens — See the order flow behind every candle" },
      { property: "og:description", content: "Live Binance futures charts and order flow tools." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Landing,
});

const TOOL_SECTIONS: ToolInfo[] = [
  { kind: "heatmap", tool: "Heatmap", name: "Heatmap", title: "See where liquidity is resting", text: "Order book depth painted over time, so walls and pulled orders stand out.", bullets: ["Live order book from Binance or Bybit", "Days of recorded BTCUSDT depth (Binance), kept on a rolling basis", "60-minute saved buffer for every other pair", "Price line and trade bubbles over the depth"] },
  { kind: "dom", tool: "DOM", name: "DOM", title: "Read the ladder", text: "A live depth-of-market ladder with sizes at every price.", bullets: ["Bid and ask depth bars", "Large walls highlighted", "Auto price grouping", "Spread and last trade in the middle"] },
  { kind: "footprint", tool: "Footprint", name: "Footprint", title: "Look inside every candle", text: "Buy and sell volume at each price level, built from real trades.", bullets: ["Bid × Ask, Delta or Volume modes", "Imbalances shown in bold", "Point of control outlined", "24 hours saved in your browser, with backfill"] },
  { kind: "cvd", tool: "CVD", name: "CVD", title: "Who is really pushing price", text: "Cumulative volume delta under your chart, synced with every candle.", bullets: ["Exact taker buy/sell delta", "Line, candles or delta histogram", "Daily, weekly or visible-range reset", "Shared crosshair and time axis"] },
  { kind: "profile", tool: "Volume Profile", name: "Volume Profile", title: "Where volume actually traded", text: "A price histogram for the visible range with key levels marked.", bullets: ["Point of control line", "Value area high and low", "Tick-aligned rows", "Updates with live trades"] },
  { kind: "whales", tool: "Whale Trades", name: "Whale Trades", title: "Spot the big players", text: "Large trades circled on the chart, sized by their USDT value.", bullets: ["Auto or custom USDT threshold", "Bursts merged into one circle", "Live whale feed", "24 hours of saved history"] },
  { kind: "liquidations", tool: "Liquidations", name: "Liquidations", title: "Watch forced exits", text: "Long and short liquidations per candle, with bubbles on price.", bullets: ["Binance and Bybit liquidation feeds", "Long vs short histogram", "Merged bubbles at the price", "24 hours kept in your browser"] },
  { kind: "radar", tool: "Flow Radar", name: "Flow Radar", title: "Setups found for you", text: "Flow Radar scans taker flow and marks setups right on the candles.", bullets: ["Setup A / B markers", "Short-timeframe patterns", "Higher-timeframe marks", "Outcome scoreboard"] },
];

const TOOL_TAGS: Record<string, string> = { heatmap: "Resting liquidity", footprint: "Bid × ask per level", dom: "Depth ladder", cvd: "Cumulative delta", profile: "POC · VAH · VAL", whales: "Large prints", liquidations: "Forced exits", pressure: "Control & attack", radar: "Setup scanner" };

const SPECS: [string, string][] = [
  ["8", "Order flow tools on one chart"],
  ["2", "Exchanges: Binance USDT-M and Bybit"],
  ["All", "Trading USDT perpetuals, crypto and TradFi"],
  ["1m–1d", "Timeframes, plus custom"],
];

const STEPS: [string, string][] = [
  ["Create your account", "Register with your email. The terminal opens for signed-in members."],
  ["Pick a plan", "7, 15 or 30 days. Choosing a plan opens WhatsApp with our desk to complete payment."],
  ["Open the terminal", "It runs in your browser, nothing to install. Add pairs as tabs and switch tools on from the Order flow menu."],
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
    <div ref={rootRef} className="dl-site lp-site lp3 lp4 flex min-h-dvh flex-col">
      <a href="#main" className="lp3-skip">Skip to content</a>
      <header ref={headerRef} className="lp3-header lp4-header sticky top-0 z-20">
        <div className="lp4-wrap flex h-16 items-center gap-6">
          <Link to="/" className="flex items-center gap-2.5" aria-label="DepthLens home">
            <span className="s-logo rounded-md"><img src={logo.url} alt="" className="size-8 rounded-md" /></span>
            <span className="text-base font-semibold tracking-tight">Depth<span className="s-gold">Lens</span></span>
          </Link>
          <nav aria-label="Sections" className="lp3-nav lp4-nav ml-auto hidden items-center gap-7 md:flex">
            <a href="#tools">Tools</a><a href="#start">How it works</a><a href="#pricing">Pricing</a><a href="mailto:depthlens.coy@gmail.com">Support</a>
          </nav>
          <span className="lp4-nav-sep hidden md:block" aria-hidden />
          <div className="ml-auto flex items-center gap-2 md:ml-0">
            {account ? <>
              <button type="button" onClick={() => setShowProfile(true)} aria-label="Open profile" className="lp3-user flex min-w-0 items-center gap-2">
                <UserAvatar path={account.avatar_url} name={userName} className="size-7 bg-[var(--s-surface)] text-xs text-[var(--s-gold)]" />
                <span className="lp-user-name max-w-40 truncate text-sm">{userName}</span>
              </button>
              <button type="button" onClick={() => open(null)} className="s-btn s-btn-primary hidden h-9 px-4 sm:inline-flex">Open terminal</button>
            </> : authReady && <>
              <Link to="/login" className="lp3-navlink px-2 text-sm">Log in</Link>
              <Link to="/register" className="s-btn s-btn-primary h-9 px-4">Register</Link>
            </>}
          </div>
        </div>
      </header>
      <main id="main" className="relative z-10 flex flex-1 flex-col">
        <section className="lp-hero lp4-hero">
          <div className="lp4-hero-grid" aria-hidden />
          <div className="lp4-hero-in">
            <div className="lp4-hero-copy">
              <p className="lp3-enter lp4-pill" style={stagger(0)}><span className="lp3-live" aria-hidden />Live order flow for Binance and Bybit futures</p>
              <h1 className="lp3-enter lp4-h1" style={stagger(1)}>See the order flow <span>behind every candle.</span></h1>
              <p className="lp3-enter lp4-lede lp-hero-sub" style={stagger(2)}>Heatmap, footprint, DOM, CVD and volume profile on live futures data, with multi-pair tabs and any timeframe you need.</p>
              <div className="lp3-enter lp4-actions" style={stagger(3)}>
                <button type="button" onClick={() => open(null)} className="s-btn s-btn-primary lp3-btn-arrow h-12 px-6 text-[15px]">Open Terminal <ArrowRight className="size-4" aria-hidden /></button>
                <a href="#tools" className="s-btn s-btn-secondary h-12 px-6 text-[15px]">Explore the tools</a>
              </div>
              <div className="lp3-enter" style={stagger(4)}><PriceTicker variant="board" /></div>
            </div>
            <div className="lp3-enter lp3-enter-shot lp4-hero-view" style={stagger(3)}>
              <Hero3DVisual className="h-[360px] w-full sm:h-[460px] lg:h-full" />
            </div>
          </div>
          <div className="lp4-wrap">
            <dl className="lp4-specs">
              {SPECS.map(([v, k], i) => <div key={k} className="lp3-enter" style={stagger(5 + i * 0.5)}><dt>{k}</dt><dd>{v}</dd></div>)}
            </dl>
          </div>
        </section>
        <section id="tools" aria-labelledby="tools-title" className="lp4-section scroll-mt-20">
          <div className="lp4-wrap">
            <div className="lp4-head">
              <div data-reveal>
                <p className="lp4-kicker">The toolkit</p>
                <h2 id="tools-title" className="lp4-h2">{TOOL_SECTIONS.length} order flow tools. One chart.</h2>
              </div>
              <p data-reveal style={stagger(1)} className="lp4-text">Switch any tool on from the Order flow menu and combine them on the same chart. The previews below run on demo data.</p>
            </div>
            <ToolGrid tools={TOOL_SECTIONS} tags={TOOL_TAGS} onOpen={open} />
          </div>
        </section>
        <section id="start" aria-labelledby="start-title" className="lp4-section lp4-section-alt scroll-mt-20">
          <div className="lp4-wrap">
            <div className="lp4-head">
              <div data-reveal>
                <p className="lp4-kicker">How it works</p>
                <h2 id="start-title" className="lp4-h2">From sign-up to live chart in three steps.</h2>
              </div>
            </div>
            <ol className="lp4-steps">
              {STEPS.map(([title, text], i) => (
                <li key={title} data-reveal style={stagger(i)} className="lp4-step">
                  <span className="lp4-step-n">{String(i + 1).padStart(2, "0")}</span>
                  <h3 className="lp4-step-title">{title}</h3>
                  <p className="lp4-step-text">{text}</p>
                  {i === 0 && !account && <Link to="/register" className="lp3-textlink lp3-btn-arrow mt-5">Register <ArrowRight className="size-3.5" aria-hidden /></Link>}
                  {i === 1 && <a href="#pricing" className="lp3-textlink lp3-btn-arrow mt-5">See plans <ArrowRight className="size-3.5" aria-hidden /></a>}
                  {i === 2 && <button type="button" onClick={() => open(null)} className="lp3-textlink lp3-btn-arrow mt-5">Open Terminal <ArrowRight className="size-3.5" aria-hidden /></button>}
                </li>
              ))}
            </ol>
          </div>
        </section>
        <PricingSection />
        <section aria-labelledby="cta-title" className="lp4-cta-wrap">
          <div className="lp4-wrap">
            <div data-reveal className="lp4-cta">
              <div className="lp4-hero-grid" aria-hidden />
              <div className="relative">
                <h2 id="cta-title" className="lp4-h2">Read the book, not just the candles.</h2>
                <p className="lp4-text mt-3">{account ? "Live Binance USDT-M data in your browser." : "Live Binance USDT-M data in your browser. Create an account to get started."}</p>
              </div>
              <div className="relative flex flex-wrap gap-3">
                <button type="button" onClick={() => open(null)} className="s-btn s-btn-primary lp3-btn-arrow h-12 px-6">Open Terminal <ArrowRight className="size-4" aria-hidden /></button>
                <a href="#pricing" className="s-btn s-btn-secondary h-12 px-6">See plans</a>
              </div>
            </div>
          </div>
        </section>
      </main>
      {showProfile && account && <ProfileModal account={account} theme={theme} setTheme={setTheme} openTerminal onClose={() => setShowProfile(false)} />}
      <SiteFooter logoUrl={logo.url} onOpenTool={open} />
    </div>
  );
}
