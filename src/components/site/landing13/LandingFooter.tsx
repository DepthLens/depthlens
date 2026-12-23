import { Link } from "@tanstack/react-router";
import { CONTACT_EMAIL, WHATSAPP_DISPLAY, WHATSAPP_URL } from "@/components/site/SiteFooter";
import { FOOTER_TOOLS } from "./tools";

/** Footer in the v13 look; keeps the old footer's tool links (open the terminal on a tool) and contacts. */
export function LandingFooter({
  logoUrl,
  onOpenTool,
}: {
  logoUrl: string;
  onOpenTool: (tool: string | null) => void;
}) {
  return (
    <footer className="lp13-footer">
      <div className="lp13-wrap">
        <div className="lp13-foot-grid">
          <div>
            <Link to="/" className="lp13-brand" aria-label="DepthLens home">
              <img src={logoUrl} alt="" width={28} height={28} />
              <span>
                Depth<b>Lens</b>
              </span>
            </Link>
            <p className="lp13-small lp13-foot-blurb">
              Order flow and depth tools for Binance USDT-M futures, in your browser.
            </p>
          </div>
          <nav aria-label="Product">
            <p className="lp13-foot-h">Product</p>
            <ul className="lp13-foot-links">
              <li>
                <Link to="/terminal">Crypto Futures Terminal</Link>
              </li>
              <li>
                <a href="#tools">Tools</a>
              </li>
              <li>
                <a href="#plans">Plans</a>
              </li>
            </ul>
          </nav>
          <nav aria-label="Tools">
            <p className="lp13-foot-h">Tools</p>
            <ul className="lp13-foot-links">
              {FOOTER_TOOLS.map(([label, tool]) => (
                <li key={tool}>
                  <button type="button" onClick={() => onOpenTool(tool)}>
                    {label}
                  </button>
                </li>
              ))}
            </ul>
          </nav>
          <nav aria-label="Account">
            <p className="lp13-foot-h">Account</p>
            <ul className="lp13-foot-links">
              <li>
                <Link to="/login">Log in</Link>
              </li>
              <li>
                <Link to="/register">Register</Link>
              </li>
              <li>
                <Link to="/login">Forgot password</Link>
              </li>
            </ul>
          </nav>
          <div>
            <p className="lp13-foot-h">Support</p>
            <ul className="lp13-foot-links">
              <li>
                <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
              </li>
              <li>
                <a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">
                  WhatsApp {WHATSAPP_DISPLAY}
                </a>
              </li>
            </ul>
          </div>
        </div>
        <div className="lp13-foot-base">
          <p className="lp13-risk">
            <b>Risk notice:</b> Trading cryptocurrency futures and leveraged derivatives involves
            substantial risk of loss and is not suitable for all investors. DepthLens provides
            analytical tools for informational purposes only and does not offer financial advice.
          </p>
          <p className="lp13-copy">© {new Date().getFullYear()} DepthLens Technologies</p>
        </div>
      </div>
    </footer>
  );
}
