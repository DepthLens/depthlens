import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { Bar, useHandoff } from '@/components/ui/handoff';
import { joinsExchanges } from '@/lib/heatmap-exchange';
import { premiumIndexUrl, fundingHistoryUrl, openInterestUrl, oiHistoryUrl, parsePremium, parseFundingHistory, parseOiHistory, formatRate, payer, premium, countdown, oiChange, compactUsd, compactNum, fundingInterval, rate8h, rateYear, fundingRank, rankText, USUAL_RATE_8H, bybitTickerUrl, parseBybitTicker, oiMoves, moveRank, hourReading, OI_PERIODS, type BybitTicker, type OiMove, type FundingNow, type FundingPoint, type OiPoint, type OiPeriod } from '@/lib/derivatives-data';

const OI_PERIOD_KEY = 'depthlens.oi.period';
const getJson = async (url: string, signal: AbortSignal) => { const r = await fetch(url, { signal }); if (!r.ok) throw new Error(String(r.status)); return r.json(); };
const tone = (v: number) => v > 0 ? 'var(--t-up, #22c55e)' : v < 0 ? 'var(--t-down, #ef4444)' : 'inherit';
const fmtPrice = (v: number) => v.toLocaleString(undefined, { maximumFractionDigits: v >= 100 ? 2 : 6 });
const pct = (v: number | null) => v == null ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(2)}%`;

function Card({ title, onClose, children, testId }: { title: string; onClose: () => void; children: React.ReactNode; testId: string }) {
  return <div data-testid={testId} className="pointer-events-auto w-full border border-white/10 bg-[color-mix(in_srgb,var(--t-panel,#0b1220)_92%,transparent)] text-[11px] text-white/80 shadow-lg backdrop-blur-sm">
    <div className="flex items-center justify-between border-b border-white/10 px-2.5 py-1.5"><span className="text-[10px] font-semibold uppercase tracking-wider text-white/60">{title}</span><button aria-label={`Close ${title}`} onClick={onClose} className="grid h-6 w-6 place-items-center text-white/50 hover:text-white"><X size={13}/></button></div>
    <div className="px-2.5 py-2">{children}</div>
  </div>;
}
const Row = ({ k, v, color }: { k: string; v: string; color?: string | undefined }) => <div className="flex justify-between gap-3 py-0.5"><span className="text-white/45">{k}</span><span className="font-mono tabular-nums" style={color ? { color } : undefined}>{v}</span></div>;

const Note = ({ children }: { children: React.ReactNode }) => <p className="mt-1.5 text-[10px] leading-snug text-white/45">{children}</p>;
/** Loading state of a card: grey bars where the big figure and the rows will be, fading out over the real ones. */
function CardBars({ loading, rows, children }: { loading: boolean; rows: string[]; children: React.ReactNode }) {
  const { show, leaving } = useHandoff(loading);
  const bars = show && <div aria-hidden="true" data-testid="card-skeleton" className={leaving ? 'sk-out pointer-events-none absolute inset-x-0 top-0' : ''}><div className="sk-sheen">
    <div className="flex items-baseline justify-between"><Bar className="font-mono text-base font-semibold">+0.0000%</Bar><Bar>Longs pay</Bar></div>
    {rows.map(k => <div key={k} className="flex justify-between gap-3 py-0.5"><Bar>{k}</Bar><Bar className="font-mono">00,000.0</Bar></div>)}
  </div></div>;
  return <div className="relative">{loading ? <span role="status" className="sr-only">Loading…</span> : <div className={leaving ? 'sk-in' : ''}>{children}</div>}{bars}</div>;
}
/** Bybit's own numbers for the same coin; null while loading or when Bybit does not list it. */
function useBybit(symbol: string) {
  const [d, setD] = useState<BybitTicker | null>(null);
  useEffect(() => {
    setD(null);
    const ac = new AbortController();
    const load = () => getJson(bybitTickerUrl(symbol), ac.signal).then(x => setD(parseBybitTicker(x))).catch(() => {});
    load(); const a = setInterval(load, 15_000);
    return () => { ac.abort(); clearInterval(a); };
  }, [symbol]);
  return d;
}
const yearly = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v * 100).toFixed(1)}%`;

function FundingCard({ symbol, count, onClose }: { symbol: string; count: number; onClose: () => void }) {
  const [now, setNow] = useState<FundingNow | null>(null);
  const [hist, setHist] = useState<FundingPoint[]>([]);
  const [err, setErr] = useState(false);
  const [, tick] = useState(0);
  useEffect(() => {
    const ac = new AbortController();
    const live = () => getJson(premiumIndexUrl(symbol), ac.signal).then(d => { setNow(parsePremium(d)); setErr(false); }).catch(e => { if (!ac.signal.aborted) setErr(true); void e; });
    const history = () => getJson(fundingHistoryUrl(symbol), ac.signal).then(d => setHist(parseFundingHistory(d))).catch(() => {});
    live(); history();
    const a = setInterval(live, 3000), b = setInterval(history, 300_000), c = setInterval(() => tick(t => t + 1), 1000);
    return () => { ac.abort(); clearInterval(a); clearInterval(b); clearInterval(c); };
  }, [symbol]);
  // A new payment moves the next time on: fetch the list again so that it holds the one just made.
  const next = now?.nextTime ?? 0;
  useEffect(() => {
    if (!next) return;
    const ac = new AbortController();
    const again = setTimeout(() => { getJson(fundingHistoryUrl(symbol), ac.signal).then(d => setHist(parseFundingHistory(d))).catch(() => {}); }, 20_000);
    return () => { ac.abort(); clearTimeout(again); };
  }, [symbol, next]);
  const pr = now ? premium(now.mark, now.index) : null;
  const bybit = useBybit(symbol);
  const hours = now ? fundingInterval(now.nextTime, hist, Date.now()) : null, month = hist.filter(h => h.time > Date.now() - 30 * 86_400_000), rank = now ? fundingRank(now.rate, month) : null;
  return <Card title="Funding Rate" onClose={onClose} testId="funding-panel">
    {!now && err ? <div className="py-2 text-white/45">Funding data unavailable for this pair</div> : <CardBars loading={!now} rows={['Next payment', 'Cost per year', 'Mark price', 'Index price', 'Premium']}>{now && <>
      <div className="flex items-baseline justify-between"><span className="font-mono text-base font-semibold tabular-nums" style={{ color: tone(now.rate) }}>{formatRate(now.rate)}</span><span className="text-white/50">{payer(now.rate)}</span></div>
      <Row k="Next payment" v={`${countdown(now.nextTime - Date.now())}${hours ? ` · every ${hours}h` : ''}`}/>
      {hours && hours !== 8 && <Row k="Same as per 8h" v={formatRate(rate8h(now.rate, hours))} color={tone(now.rate)}/>}
      {hours && <Row k="Cost per year" v={yearly(rateYear(now.rate, hours))}/>}
      {rank !== null && <Row k="Compared" v={rankText(rank, month)}/>}
      {bybit && <Row k={`${joinsExchanges(symbol) ? 'Second exchange' : 'Bybit'} · every ${bybit.hours}h`} v={formatRate(bybit.rate)} color={tone(bybit.rate)}/>}
      <Row k="Mark price" v={fmtPrice(now.mark)}/>
      <Row k="Index price" v={fmtPrice(now.index)}/>
      {pr && <Row k="Premium" v={`${pr.diff >= 0 ? '+' : ''}${fmtPrice(pr.diff)} (${pct(pr.pct)})`} color={tone(pr.diff)}/>}
      <Note>Estimate until the payment. {formatRate(USUAL_RATE_8H)} per 8h is the usual level. Funding shows crowding and cost, not where price goes next.</Note>
      {hist.length > 0 && <div className="mt-1.5 border-t border-white/10 pt-1.5"><div className="mb-0.5 text-[10px] uppercase tracking-wider text-white/40">Last {Math.min(count, hist.length)} payments</div>
        {hist.slice(0, count).map(h => <Row key={h.time} k={new Date(h.time).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })} v={formatRate(h.rate)} color={tone(h.rate)}/>)}</div>}
    </>}</CardBars>}
  </Card>;
}

function Spark({ data }: { data: OiPoint[] }) {
  if (data.length < 2) return null;
  const w = 240, h = 56, vals = data.map(d => d.contracts), min = Math.min(...vals), max = Math.max(...vals), span = max - min || 1;
  const pts = data.map((d, i) => `${(i / (data.length - 1)) * w},${h - 2 - ((d.contracts - min) / span) * (h - 4)}`).join(' ');
  const up = vals[vals.length - 1]! >= vals[0]!;
  return <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="mt-1.5 h-14 w-full" aria-label="Open interest history"><polyline points={pts} fill="none" stroke={up ? 'var(--t-up, #22c55e)' : 'var(--t-down, #ef4444)'} strokeWidth="1.5" vectorEffect="non-scaling-stroke"/></svg>;
}

/** One bar per period: up = contracts opened, down = closed. The colour is where price went in that period. */
function OiBars({ moves }: { moves: OiMove[] }) {
  const m = moves.slice(-48); if (m.length < 2) return null;
  const w = 240, h = 44, peak = Math.max(...m.map(x => Math.abs(x.oiPct))) || 1, step = w / m.length;
  return <><svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="mt-1 h-11 w-full" role="img" aria-label="Open interest change per period, coloured by price direction">
    <line x1="0" x2={w} y1={h / 2} y2={h / 2} stroke="currentColor" strokeOpacity=".25" vectorEffect="non-scaling-stroke"/>
    {m.map((x, i) => { const len = Math.max(.5, Math.abs(x.oiPct) / peak * (h / 2 - 1)); return <rect key={x.time} x={i * step + step * .15} width={step * .7} y={x.oiPct >= 0 ? h / 2 - len : h / 2} height={len} fill={tone(x.pricePct)} fillOpacity={x.pricePct === 0 ? .4 : 1}/>; })}
  </svg><p className="text-[10px] text-white/45">Up = opened, down = closed. Green/red = price in that time.</p></>;
}

function OiCard({ symbol, onClose }: { symbol: string; onClose: () => void }) {
  const [period, setPeriod] = useState<OiPeriod>(() => { try { const v = localStorage.getItem(OI_PERIOD_KEY); return (OI_PERIODS as readonly string[]).includes(v ?? '') ? v as OiPeriod : '5m'; } catch { return '5m'; } });
  const [current, setCurrent] = useState<{ contracts: number; time: number } | null>(null);
  const [hist, setHist] = useState<OiPoint[]>([]);
  const [err, setErr] = useState(false);
  useEffect(() => {
    const ac = new AbortController();
    const poll = () => getJson(openInterestUrl(symbol), ac.signal).then(d => { const c = Number(d?.openInterest); if (Number.isFinite(c)) { setCurrent({ contracts: c, time: Number(d?.time) || Date.now() }); setErr(false); } }).catch(() => { if (!ac.signal.aborted) setErr(true); });
    poll(); const a = setInterval(poll, 15_000);
    return () => { ac.abort(); clearInterval(a); };
  }, [symbol]);
  useEffect(() => {
    const ac = new AbortController();
    const load = () => getJson(oiHistoryUrl(symbol, period), ac.signal).then(d => setHist(parseOiHistory(d))).catch(() => {});
    load(); const a = setInterval(load, 60_000);
    return () => { ac.abort(); clearInterval(a); };
  }, [symbol, period]);
  const pick = (p: OiPeriod) => { setPeriod(p); try { localStorage.setItem(OI_PERIOD_KEY, p); } catch { /* storage unavailable */ } };
  const last = hist[hist.length - 1];
  const priceRef = last && last.contracts ? last.usd / last.contracts : 0;
  const t = current?.time ?? Date.now();
  const ch1 = current ? oiChange(hist, current.contracts, t, 3_600_000) : null, ch24 = current ? oiChange(hist, current.contracts, t, 86_400_000) : null;
  const moves = oiMoves(hist), lastMove = moves.at(-1), rank = moveRank(moves), reading = hourReading(hist, period), bybit = useBybit(symbol);
  const base = symbol.replace(/USDT$/, '');
  return <Card title="Open Interest" onClose={onClose} testId="oi-panel">
    {!current && err ? <div className="py-2 text-white/45">Open interest unavailable for this pair</div> : <CardBars loading={!current} rows={['1h change', '24h change']}>{current && <>
      <div className="flex items-baseline justify-between"><span className="font-mono text-base font-semibold tabular-nums">{compactNum(current.contracts)} {base}</span><span className="font-mono tabular-nums text-white/55">{priceRef ? compactUsd(current.contracts * priceRef) : '—'}</span></div>
      <Row k="1h change" v={pct(ch1)} color={ch1 == null ? undefined : tone(ch1)}/>
      <Row k="24h change" v={pct(ch24)} color={ch24 == null ? undefined : tone(ch24)}/>
      {reading && <Row k="1h with price" v={reading}/>}
      {bybit && Number.isFinite(bybit.contracts) && <Row k={joinsExchanges(symbol) ? 'Second exchange' : 'Bybit'} v={`${compactNum(bybit.contracts)} ${base}`}/>}
    </>}</CardBars>}
    <div className="mt-1.5 flex gap-1">{OI_PERIODS.map(p => <button key={p} onClick={() => pick(p)} className={`h-7 flex-1 border text-[10px] ${p === period ? 'border-[var(--t-accent,#eab308)] text-white' : 'border-white/10 text-white/50 hover:text-white'}`}>{p}</button>)}</div>
    <Spark data={hist}/>
    <OiBars moves={moves}/>
    {lastMove && <Row k={`Last ${period}`} v={`${pct(lastMove.oiPct)}${rank === null ? '' : rank >= .9 ? ' · large for this coin' : ' · usual size'}`}/>}
    <Note>Counted in {base}, so a price move alone does not change it. Every contract has a long and a short: the reading is a likely guess.</Note>
  </Card>;
}

export function DerivativesPanels({ symbol, funding, openInterest, mobile, onClose }: { symbol: string; funding: boolean; openInterest: boolean; mobile: boolean; onClose: (id: 'Funding Rate' | 'Open Interest') => void }) {
  return <div className={`pointer-events-none absolute z-20 flex flex-col gap-2 ${mobile ? 'left-2 right-2 top-2 max-h-[60%] overflow-auto' : 'right-16 top-10 max-h-[calc(100%-3.5rem)] w-64 overflow-y-auto [scrollbar-width:none]'}`}>
    {funding && <FundingCard symbol={symbol} count={openInterest ? 3 : 8} onClose={() => onClose('Funding Rate')}/>}
    {openInterest && <OiCard symbol={symbol} onClose={() => onClose('Open Interest')}/>}
  </div>;
}
