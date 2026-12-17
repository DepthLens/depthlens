import { Link } from "@tanstack/react-router";
import { Mail, Headset } from "lucide-react";
import type { CSSProperties } from "react";

export const CONTACT_EMAIL = "depthlens.coy@gmail.com";
export const WHATSAPP_DISPLAY = "+92 319 5066209";
export const WHATSAPP_URL = "https://wa.me/923195066209";

const WhatsAppIcon = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
    <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2c-1.6 0-3.1-.4-4.4-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.4.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5c-.2 0-.4.1-.6.3-.2.2-.8.8-.8 2s.8 2.3.9 2.5c.1.2 1.6 2.5 4 3.5 1.5.6 2 .7 2.8.6.4-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.1-1.2l-.4-.2Z" />
  </svg>
);

const TOOL_LINKS: [string, string][] = [["Heatmap", "Heatmap"], ["Footprint", "Footprint"], ["DOM Ladder", "DOM"], ["CVD", "CVD"], ["Volume Profile", "Volume Profile"], ["Flow Radar", "Flow Radar"]];

const linkCls = "lp3-flink";

export function SiteFooter({ logoUrl, onOpenTool }: { logoUrl: string; onOpenTool: (tool: string | null) => void }) {
  return (
    <footer className="lp3-footer relative z-10">
      <div className="lp3-wrap site-foot-grid grid gap-10 py-12 md:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1.2fr] lg:gap-8">
        <div data-reveal>
          <div className="flex items-center gap-2.5">
            <span className="s-logo rounded-md"><img src={logoUrl} alt="" className="size-7 rounded-md" /></span>
            <span className="text-[15px] font-semibold tracking-tight">Depth<span className="s-gold">Lens</span></span>
          </div>
          <p className="s-muted mt-4 max-w-xs text-sm leading-relaxed">Order flow and depth tools for Binance USDT-M futures, in your browser.</p>
        </div>

        <nav aria-label="Tools" data-reveal style={{ "--i": 1 } as CSSProperties}>
          <h3 className="lp3-fhead">Tools</h3>
          <ul className="mt-4 space-y-2.5">
            {TOOL_LINKS.map(([label, tool]) => (
              <li key={tool}><button type="button" onClick={() => onOpenTool(tool)} className={linkCls}>{label}</button></li>
            ))}
          </ul>
        </nav>

        <nav aria-label="Account" data-reveal style={{ "--i": 2 } as CSSProperties}>
          <h3 className="lp3-fhead">Account</h3>
          <ul className="mt-4 space-y-2.5">
            <li><Link to="/terminal" className={linkCls}>Crypto Futures Terminal</Link></li>
            <li><Link to="/login" className={linkCls}>Client login</Link></li>
            <li><Link to="/register" className={linkCls}>Register account</Link></li>
            <li><Link to="/login" className={linkCls}>Forgot password</Link></li>
          </ul>
        </nav>

        <div data-reveal style={{ "--i": 3 } as CSSProperties}>
          <h3 className="lp3-fhead">Contact &amp; support</h3>
          <ul className="mt-4 space-y-2.5">
            <li><a href={`mailto:${CONTACT_EMAIL}`} className={`${linkCls} inline-flex items-center gap-2`}><Mail className="size-4 shrink-0" aria-hidden />{CONTACT_EMAIL}</a></li>
            <li><a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer" className={`${linkCls} inline-flex items-center gap-2`}><WhatsAppIcon className="size-4 shrink-0" />WhatsApp {WHATSAPP_DISPLAY}</a></li>
          </ul>
          <p className="site-foot-desk s-muted mt-4 inline-flex items-center gap-2 text-xs"><Headset className="size-3.5" aria-hidden />Desk support · Available 24/7</p>
        </div>
      </div>

      <div className="border-t border-[var(--s-border)]">
        <div className="lp3-wrap flex flex-col gap-4 py-6 lg:flex-row lg:items-start lg:justify-between lg:gap-10">
          <p className="s-muted max-w-3xl text-[11px] leading-relaxed"><span className="font-semibold text-[var(--s-text)]">Risk notice:</span> Trading cryptocurrency futures and leveraged derivatives involves substantial risk of loss and is not suitable for all investors. DepthLens provides analytical tools for informational purposes only and does not offer financial advice.</p>
          <p className="s-muted shrink-0 text-xs">© {new Date().getFullYear()} DepthLens Technologies. All rights reserved.</p>
        </div>
      </div>
    </footer>
  );
}
