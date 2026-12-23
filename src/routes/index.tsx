import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { loadProfile, type Profile } from "@/lib/session";
import { ProfileModal } from "@/components/ProfileModal";
import { UserAvatar } from "@/components/UserAvatar";
import { applyTheme, readSavedTheme } from "@/lib/themes";
import { STORAGE_KEY } from "@/lib/terminal-state";
import logo from "@/assets/depthlens-logo.png.asset.json";
import { SiteFooter } from "@/components/site/SiteFooter";
import { useReveal } from "@/components/site/useReveal";
import { LandingStory } from "@/components/site/landing/LandingStory";
import { LandingPlans } from "@/components/site/landing/LandingPlans";
import { LandingClose } from "@/components/site/landing/LandingClose";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "DepthLens — every trade inside the candle" },
      {
        name: "description",
        content:
          "DepthLens is an order-flow terminal for crypto futures in the browser: heatmap, footprint, DOM, CVD and more on live Binance and Bybit USDT futures.",
      },
      { property: "og:title", content: "DepthLens — every trade inside the candle" },
      {
        property: "og:description",
        content: "Order-flow terminal for Binance and Bybit USDT futures, in the browser.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Landing,
});

function Landing() {
  const navigate = useNavigate();
  const [account, setAccount] = useState<Profile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [theme, setThemeState] = useState("gold");
  useEffect(() => {
    setThemeState(readSavedTheme(STORAGE_KEY));
    let on = true;
    const sync = (uid: string | undefined) => {
      if (!uid) {
        setAccount(null);
        setAuthReady(true);
        return;
      }
      void loadProfile(uid).then((p) => {
        if (on) {
          setAccount(p);
          setAuthReady(true);
        }
      });
    };
    void supabase.auth.getSession().then(({ data }) => sync(data.session?.user.id));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => sync(s?.user.id));
    return () => {
      on = false;
      sub.subscription.unsubscribe();
    };
  }, []);
  // Same saved theme the terminal uses, so the whole site switches together.
  const setTheme = (t: string) => {
    setThemeState(t);
    applyTheme(t);
    try {
      const o = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") ?? {};
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...o, theme: t }));
    } catch {
      /* storage blocked */
    }
  };
  // Only registered, signed-in users can open the terminal.
  const open = (t: string | null) => {
    if (!account) {
      void navigate({ to: "/register" });
      return;
    }
    void navigate({ to: "/terminal", ...(t ? { search: { tool: t } as never } : {}) });
  };
  const userName = account ? account.display_name || account.email.split("@")[0] || "Trader" : "";
  const rootRef = useRef<HTMLDivElement>(null);
  useReveal(rootRef);
  return (
    <div ref={rootRef} className="dl-site lp-site lp3 lp6 flex min-h-dvh flex-col">
      <a href="#main" className="lp3-skip">
        Skip to content
      </a>
      <header className="lp6-header">
        <div className="lp6-header-in">
          <Link to="/" className="lp6-brand" aria-label="DepthLens home">
            <img src={logo.url} alt="" className="lp6-logo" />
            <span>DepthLens</span>
          </Link>
          <nav aria-label="Sections" className="lp6-nav">
            <a href="#tools">Tools</a>
            <a href="#pricing">Pricing</a>
          </nav>
          <div className="lp6-header-act">
            {account ? (
              <>
                <button
                  type="button"
                  onClick={() => setShowProfile(true)}
                  aria-label="Open profile"
                  className="lp6-user"
                >
                  <UserAvatar
                    path={account.avatar_url}
                    name={userName}
                    className="size-7 bg-[var(--s-surface)] text-xs text-[var(--s-gold)]"
                  />
                  <span className="lp6-user-name">{userName}</span>
                </button>
                <button
                  type="button"
                  onClick={() => open(null)}
                  className="lp6-btn lp6-btn-gold lp6-btn-sm"
                >
                  Open terminal
                </button>
              </>
            ) : (
              authReady && (
                <>
                  <Link to="/login" className="lp6-navlink">
                    Log in
                  </Link>
                  <Link to="/register" className="lp6-btn lp6-btn-gold lp6-btn-sm">
                    Register
                  </Link>
                </>
              )
            )}
          </div>
        </div>
      </header>
      <main id="main" className="relative z-10 flex flex-1 flex-col">
        <LandingStory onOpen={() => open(null)} />
        <LandingPlans {...(account?.email ? { email: account.email } : {})} />
        <LandingClose
          onOpen={() => open(null)}
          ready={!!account}
          secondary={
            account ? null : (
              <Link to="/login" className="lp6-btn lp6-btn-line">
                Log in
              </Link>
            )
          }
        />
      </main>
      {showProfile && account && (
        <ProfileModal
          account={account}
          theme={theme}
          setTheme={setTheme}
          openTerminal
          onClose={() => setShowProfile(false)}
        />
      )}
      <SiteFooter logoUrl={logo.url} onOpenTool={open} />
    </div>
  );
}
