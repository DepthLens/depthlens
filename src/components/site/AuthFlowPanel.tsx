import type { ClipKind } from "@/lib/landing-clips";
import { MiniClip } from "./MiniClip";

/** Login/register side panel: the same terminal-style previews the landing page uses (seeded demo data, no sockets). */
const TOOLS: { kind: ClipKind; name: string; text: string }[] = [
  { kind: "heatmap", name: "Heatmap", text: "Resting liquidity, pulled walls and absorbed trades." },
  { kind: "footprint", name: "Footprint", text: "Bid × ask volume, imbalances and POC inside each candle." },
  { kind: "cvd", name: "Delta & CVD", text: "Cumulative delta: who is in control, buyers or sellers." },
  { kind: "profile", name: "Volume Profile", text: "Where volume traded: POC, value area high and low." },
];

export function AuthFlowPanel() {
  return (
    <section aria-labelledby="flow-heading" className="au-flow">
      <p className="lp3-eyebrow">Inside the terminal</p>
      <h2 id="flow-heading" className="au-flow-title">See what moves the price.</h2>
      <p className="s-muted mt-2 max-w-lg text-sm">Order flow shows who is buying, who is selling, and where large orders are waiting.</p>
      <ul className="lg-clips mt-6 grid grid-cols-2 gap-3">
        {TOOLS.map(t => (
          <li key={t.kind} className="min-w-0">
            <MiniClip kind={t.kind} label={t.name} />
            <p className="s-muted mt-1.5 text-[11px] leading-snug">{t.text}</p>
          </li>
        ))}
      </ul>
      <p className="s-muted mt-4 text-[11px]">Previews use demo data. Tools show setups and context, not guaranteed signals.</p>
    </section>
  );
}
