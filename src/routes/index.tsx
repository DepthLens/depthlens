import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { loadProfile, type Profile } from "@/lib/session";
import { ProfileModal } from "@/components/ProfileModal";
import { UserAvatar } from "@/components/UserAvatar";
import { applyTheme, readSavedTheme } from "@/lib/themes";
import { STORAGE_KEY } from "@/lib/terminal-state";
import { PriceTicker } from "@/components/site/PriceTicker";
import { ToolExplorer, type ToolInfo, type Suite } from "@/components/site/ToolExplorer";
import logo from "@/assets/depthlens-logo.png.asset.json";
import { Hero3DVisual } from "@/components/site/Hero3DVisual";
import { SiteFooter } from "@/components/site/SiteFooter";
import { PricingSection } from "@/components/site/PricingSection";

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

const SUITES: Suite[] = [
  { id: "liquidity", code: "A", name: "Resting liquidity", text: "Where orders wait in the book, and how they move as price approaches.", kinds: ["heatmap", "dom"] },
  { id: "aggression", code: "B", name: "Intra-bar aggression", text: "Who traded at each price inside the candle, and where volume settled.", kinds: ["footprint", "cvd", "profile"] },
  { id: "flow", code: "C", name: "Large & forced flow", text: "Big prints and liquidations marked where they happened.", kinds: ["whales", "liquidations"] },
  { id: "tactics", code: "D", name: "Setups", text: "Recurring taker-flow setups marked on the candles.", kinds: ["radar"] },
];

const HERO_FACTS: [string, string][] = [
  ["Exchanges", "Binance USDT-M, Bybit"],
  ["Markets", "Every trading USDT perpetual, crypto and TradFi"],
  ["Timeframes", "1m to 1d, plus custom"],
  ["Setup", "Runs in your browser, nothing to install"],
];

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
  return (
    <div className="dl-site lp-site lp3 flex min-h-dvh flex-col">
      <a href="#main" className="lp3-skip">Skip to content</a>
      <header className="lp3-header sticky top-0 z-20">
        <div className="lp3-wrap flex h-14 items-center gap-6">
          <Link to="/" className="flex items-center gap-2.5" aria-label="DepthLens home">
            <span className="s-logo rounded-md"><img src={logo.url} alt="" className="size-7 rounded-md" /></span>
            <span className="text-[15px] font-semibold tracking-tight">Depth<span className="s-gold">Lens</span></span>
          </Link>
          <nav aria-label="Sections" className="lp3-nav hidden items-center gap-6 md:flex">
            <a href="#tools">Tools</a><a href="#pricing">Pricing</a><a href="mailto:depthlens.coy@gmail.com">Support</a>
          </nav>
          <div className="ml-auto flex items-center gap-2">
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
        <section className="lp-hero lp3-hero">
          <div className="lp3-wrap lp3-hero-top">
            <div className="lp-hero-copy">
              <p className="lp-rise lp3-eyebrow">Order flow terminal · Binance USDT-M futures</p>
              <h1 className="lp-rise lp3-h1" style={{ animationDelay: ".05s" }}>See the order flow behind every candle.</h1>
              <p className="lp-rise lp3-lede lp-hero-sub" style={{ animationDelay: ".1s" }}>Heatmap, footprint, DOM, CVD and volume profile on live Binance and Bybit futures data, with multi-pair tabs and any timeframe you need.</p>
              <div className="lp-rise mt-8 flex flex-wrap items-center gap-3" style={{ animationDelay: ".15s" }}>
                <button type="button" onClick={() => open(null)} className="s-btn s-btn-primary h-11 px-6 text-[15px]">Open Terminal</button>
                <a href="#pricing" className="s-btn lp-btn-quiet h-11 px-6 text-[15px]">View pricing</a>
              </div>
            </div>
            <dl className="lp-rise lp3-facts" style={{ animationDelay: ".2s" }}>
              {HERO_FACTS.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
            </dl>
          </div>
          <div className="lp3-wrap">
            <div className="lp-rise lp3-shot" style={{ animationDelay: ".1s" }}>
              <Hero3DVisual className="h-[320px] w-full sm:h-[440px] lg:h-[540px]" />
            </div>
          </div>
        </section>
        <PriceTicker />
        <section id="tools" aria-labelledby="tools-title" className="lp3-section scroll-mt-16">
          <div className="lp3-wrap">
            <div className="lp3-head">
              <div>
                <p className="lp3-eyebrow">Tools</p>
                <h2 id="tools-title" className="lp3-h2">{TOOL_SECTIONS.length} order flow tools, one terminal</h2>
              </div>
              <p className="lp3-head-text">Switch any tool on from the Order flow menu and combine them on the same chart. The previews below run on demo data.</p>
            </div>
            <ToolExplorer tools={TOOL_SECTIONS} suites={SUITES} tags={TOOL_TAGS} onOpen={open} />
          </div>
        </section>
        <PricingSection />
        <section aria-labelledby="cta-title" className="lp3-cta">
          <div className="lp3-wrap flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
            <div>
              <h2 id="cta-title" className="lp3-h2">Open the terminal</h2>
              <p className="lp3-head-text mt-2">{account ? "Live Binance USDT-M data in your browser." : "Live Binance USDT-M data in your browser. Create an account to get started."}</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <button type="button" onClick={() => open(null)} className="s-btn s-btn-primary h-11 px-6">Open Terminal</button>
              <a href="#pricing" className="s-btn s-btn-secondary h-11 px-6">See plans</a>
            </div>
          </div>
        </section>
      </main>
      {showProfile && account && <ProfileModal account={account} theme={theme} setTheme={setTheme} openTerminal onClose={() => setShowProfile(false)} />}
      <SiteFooter logoUrl={logo.url} onOpenTool={open} />
    </div>
  );
}
