/** The six groups of the terminal's tool menu (src/lib/tools-panel.ts), in its order: anchor, name, tools. */
export const GROUPS: { id: string; name: string; tools: string[] }[] = [
  { id: "g-chart", name: "Chart", tools: ["Volume Profile"] },
  { id: "g-book", name: "Order book", tools: ["Heatmap", "DOM ladder", "Wall lines"] },
  {
    id: "g-trades",
    name: "Trades & delta",
    tools: ["Footprint", "CVD", "Whale Trades", "Time & Sales"],
  },
  { id: "g-pressure", name: "Pressure & flow", tools: ["Price Pressure"] },
  { id: "g-deriv", name: "Derivatives", tools: ["Liquidations", "Funding Rate", "Open Interest"] },
  { id: "g-setups", name: "Setups", tools: ["Flow Radar"] },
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
