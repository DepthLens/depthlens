/** The five tools the terminal introduces, one row each; a row switches its tool on over the chart. */
export const MORE_TOOLS: { id: string; name: string; text: string }[] = [
  {
    id: "cvd",
    name: "CVD",
    text: "Cumulative volume delta under the chart, synced with every candle.",
  },
  {
    id: "vp",
    name: "Volume Profile",
    text: "Where volume traded in the visible range, with POC and value area.",
  },
  {
    id: "whales",
    name: "Whale Trades",
    text: "Large trades marked on the chart, sized by their USDT value.",
  },
  {
    id: "liq",
    name: "Liquidations",
    text: "Long and short liquidations per candle, with markers on price.",
  },
  { id: "radar", name: "Flow Radar", text: "Scans taker flow and marks setups on the candles." },
];
