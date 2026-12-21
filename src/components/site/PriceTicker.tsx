import { useEffect, useRef, useState } from "react";

type Row = { s: string; p: number; c: number; d?: 1 | -1 };
const SYMS = [["BTCUSDT", "BTC"], ["ETHUSDT", "ETH"], ["XAUUSDT", "XAU"]] as const;

/** Public 24h ticker prices (REST, every 30s): a thin strip, or a small market board (one row per symbol). */
export function PriceTicker({ variant = "strip" }: { variant?: "strip" | "board" }) {
  const [rows, setRows] = useState<Row[]>([]);
  const prev = useRef(new Map<string, number>());
  useEffect(() => {
    let off = false;
    const load = async () => {
      const out: Row[] = [];
      await Promise.all(SYMS.map(async ([sym, label]) => {
        try { const r = await fetch(`https://fapi.binance.com/fapi/v1/ticker/24hr?symbol=${sym}`); if (!r.ok) return; const j = await r.json(); out.push({ s: label, p: +j.lastPrice, c: +j.priceChangePercent }); } catch { /* ignore */ }
      }));
      if (off) return;
      const next = SYMS.map(([, l]) => out.find(o => o.s === l)).filter((x): x is Row => !!x).map((r): Row => { const old = prev.current.get(r.s); prev.current.set(r.s, r.p); return old === undefined || old === r.p ? r : { ...r, d: r.p > old ? 1 : -1 }; });
      setRows(next);
    };
    void load(); const id = setInterval(load, 30000);
    return () => { off = true; clearInterval(id); };
  }, []);
  const price = (r: Row) => r.p.toLocaleString(undefined, { maximumFractionDigits: r.p > 100 ? 2 : 4 });
  if (variant === "board") return (
    <div className="lp4-board" data-testid="price-ticker">
      <div className="lp4-board-head"><span className="lp3-live" aria-hidden />Binance USDT-M<span className="ml-auto">24h</span></div>
      {!rows.length ? <p className="lp4-board-empty">Loading live prices…</p> : rows.map(r => (
        <div key={r.s} className="lp4-board-row">
          <span className="lp4-board-sym">{r.s}<span>USDT</span></span>
          <span key={`${r.p}`} className={`lp4-board-px ${r.d === 1 ? "lp-flash-up" : r.d === -1 ? "lp-flash-down" : ""}`}>{price(r)}</span>
          <span className={`lp4-board-chg ${r.c >= 0 ? "s-up" : "s-down"}`}>{r.c >= 0 ? "+" : "−"}{Math.abs(r.c).toFixed(2)}%</span>
        </div>
      ))}
    </div>
  );
  return (
    <div className="lp3-ticker" data-testid="price-ticker">
      <div className="lp3-wrap flex h-11 items-center gap-6 overflow-x-auto">
        <span className="lp3-ticker-label shrink-0">Binance USDT-M · 24h</span>
        {!rows.length ? <span className="s-muted text-xs">Loading live prices…</span> : rows.map(r => (
          <span key={r.s} className="flex shrink-0 items-center gap-2 text-[13px] tabular-nums">
            <span className="font-semibold">{r.s}</span>
            <span key={`${r.p}`} className={r.d === 1 ? "lp-flash-up" : r.d === -1 ? "lp-flash-down" : undefined}>{r.p.toLocaleString(undefined, { maximumFractionDigits: r.p > 100 ? 2 : 4 })}</span>
            <span className={r.c >= 0 ? "s-up" : "s-down"}>{r.c >= 0 ? "+" : "−"}{Math.abs(r.c).toFixed(2)}%</span>
          </span>
        ))}
      </div>
    </div>
  );
}
