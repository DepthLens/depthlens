import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { supabase } from "@/integrations/supabase/client";
import { loadProfile, type Profile } from "@/lib/session";
import { ProfileModal } from "@/components/ProfileModal";
import { UserAvatar } from "@/components/UserAvatar";
import { applyTheme, readSavedTheme } from "@/lib/themes";
import { STORAGE_KEY } from "@/lib/terminal-state";
import logo from "@/assets/depthlens-logo.png.asset.json";
import { mountLanding } from "@/components/site/landing13/mount";
import { LandingHero } from "@/components/site/landing13/LandingHero";
import { LandingIntro } from "@/components/site/landing13/LandingIntro";
import { LandingTools } from "@/components/site/landing13/LandingTools";
import { LandingPlans } from "@/components/site/landing13/LandingPlans";
import { LandingClose } from "@/components/site/landing13/LandingClose";
import { LandingFooter } from "@/components/site/landing13/LandingFooter";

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

const noSubscribe = () => () => {};
/** false while React hydrates server-rendered HTML (already painted), true when the page is created on the client. */
const useClientCreated = () =>
  useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );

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
  // Entrance reveals like the preview only when the page was created on the client; a server-rendered page keeps
  // what is already on screen visible.
  const clientCreated = useClientCreated();
  const entrance = useRef(clientCreated);
  // Layout effect: on a client-created page the reveal state is set before the first paint (no flash).
  useLayoutEffect(() => {
    const el = rootRef.current;
    return el ? mountLanding(el, { entrance: entrance.current }) : undefined;
  }, []);
  return (
    <>
      <div ref={rootRef} className="lp13">
        <a href="#main" className="lp13-skip">
          Skip to content
        </a>
        <header className="lp13-nav">
          <div className="lp13-nav-in">
            <Link to="/" className="lp13-brand" aria-label="DepthLens home">
              <img src={logo.url} alt="" width={28} height={28} />
              <span>
                Depth<b>Lens</b>
              </span>
            </Link>
            <nav className="lp13-nav-links" aria-label="Sections">
              <a href="#tools">Tools</a>
              <a href="#plans">Plans</a>
            </nav>
            <div className="lp13-nav-act">
              {account ? (
                <>
                  <button
                    type="button"
                    onClick={() => setShowProfile(true)}
                    aria-label="Open profile"
                    className="lp13-user"
                  >
                    <UserAvatar
                      path={account.avatar_url}
                      name={userName}
                      className="lp13-avatar size-7 text-xs"
                    />
                    <span className="lp13-user-name">{userName}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => open(null)}
                    className="lp13-btn lp13-btn-line lp13-btn-sm"
                  >
                    Open terminal
                  </button>
                </>
              ) : (
                authReady && (
                  <>
                    <Link to="/login" className="lp13-nav-login">
                      Log in
                    </Link>
                    <Link to="/register" className="lp13-btn lp13-btn-line lp13-btn-sm">
                      Register
                    </Link>
                  </>
                )
              )}
            </div>
          </div>
        </header>
        <main id="main">
          <LandingHero onOpen={() => open(null)} />
          <LandingIntro />
          <LandingTools />
          <LandingPlans {...(account?.email ? { email: account.email } : {})} />
          <LandingClose
            onOpen={() => open(null)}
            secondary={
              account ? null : (
                <Link to="/register" className="lp13-btn lp13-btn-line">
                  Register
                </Link>
              )
            }
          />
        </main>
        <LandingFooter logoUrl={logo.url} onOpenTool={open} />
      </div>
      {showProfile && account && (
        <ProfileModal
          account={account}
          theme={theme}
          setTheme={setTheme}
          openTerminal
          onClose={() => setShowProfile(false)}
        />
      )}
    </>
  );
}
