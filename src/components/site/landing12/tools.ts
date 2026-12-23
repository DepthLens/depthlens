import type { MiniKind } from "@/lib/landing12/charts";

/** The five extra tools under the three big views: name, one line, and the small drawing (charts.ts drawMini). */
export const MORE_TOOLS: { kind: MiniKind; name: string; text: string }[] = [
  {
    kind: "cvd",
    name: "CVD",
    text: "Cumulative volume delta under the chart, synced with every candle.",
  },
  {
    kind: "profile",
    name: "Volume Profile",
    text: "Where volume traded in the visible range, with POC and value area.",
  },
  {
    kind: "whale",
    name: "Whale Trades",
    text: "Large trades marked on the chart, sized by their USDT value.",
  },
  {
    kind: "liq",
    name: "Liquidations",
    text: "Long and short liquidations per candle, with markers on price.",
  },
  { kind: "radar", name: "Flow Radar", text: "Scans taker flow and marks setups on the candles." },
];

/** Footer tool links: [label, terminal tool id passed to open(tool)] (same list the old SiteFooter offered). */
export const FOOTER_TOOLS: [string, string][] = [
  ["Heatmap", "Heatmap"],
  ["Footprint", "Footprint"],
  ["DOM Ladder", "DOM"],
  ["CVD", "CVD"],
  ["Volume Profile", "Volume Profile"],
  ["Flow Radar", "Flow Radar"],
];
