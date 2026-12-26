// Browser-safe Funding Rate and Open Interest rules: REST URLs, parsing and the maths shown in the panels.
export const FAPI = 'https://fapi.binance.com';
export const OI_PERIODS = ['5m', '15m', '1h', '4h', '1d'] as const;
export type OiPeriod = typeof OI_PERIODS[number];
const PERIOD_MS: Record<OiPeriod, number> = { '5m': 300_000, '15m': 900_000, '1h': 3_600_000, '4h': 14_400_000, '1d': 86_400_000 };

export type FundingNow = { mark: number; index: number; rate: number; nextTime: number; time: number };
export type FundingPoint = { time: number; rate: number };
export type OiPoint = { time: number; contracts: number; usd: number };

export const premiumIndexUrl = (s: string) => `${FAPI}/fapi/v1/premiumIndex?symbol=${s}`;
export const fundingHistoryUrl = (s: string, limit = 200) => `${FAPI}/fapi/v1/fundingRate?symbol=${s}&limit=${limit}`;
export const openInterestUrl = (s: string) => `${FAPI}/fapi/v1/openInterest?symbol=${s}`;
/** Enough points for the 24h change at any period (1d needs 2). */
export function oiHistoryLimit(p: OiPeriod) { return Math.min(500, Math.max(30, Math.ceil(86_400_000 / PERIOD_MS[p]) + 1)); }
export const oiHistoryUrl = (s: string, p: OiPeriod) => `${FAPI}/futures/data/openInterestHist?symbol=${s}&period=${p}&limit=${oiHistoryLimit(p)}`;

const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : NaN; };
export function parsePremium(d: any): FundingNow | null {
  const r = { mark: num(d?.markPrice), index: num(d?.indexPrice), rate: num(d?.lastFundingRate), nextTime: num(d?.nextFundingTime), time: num(d?.time) };
  return Object.values(r).every(Number.isFinite) ? r : null;
}
export function parseFundingHistory(d: any): FundingPoint[] {
  return (Array.isArray(d) ? d : []).map(x => ({ time: num(x?.fundingTime), rate: num(x?.fundingRate) }))
    .filter(x => Number.isFinite(x.time) && Number.isFinite(x.rate)).sort((a, b) => b.time - a.time);
}
export function parseOiHistory(d: any): OiPoint[] {
  return (Array.isArray(d) ? d : []).map(x => ({ time: num(x?.timestamp), contracts: num(x?.sumOpenInterest), usd: num(x?.sumOpenInterestValue) }))
    .filter(x => Number.isFinite(x.time) && Number.isFinite(x.contracts) && Number.isFinite(x.usd)).sort((a, b) => a.time - b.time);
}
/** Funding rate as a signed percentage, e.g. 0.0001 → "+0.0100%". */
export function formatRate(rate: number) { const p = rate * 100; return `${p > 0 ? '+' : p < 0 ? '−' : ''}${Math.abs(p).toFixed(4)}%`; }
/** Who pays: positive funding means longs pay shorts. */
export function payer(rate: number) { return rate > 0 ? 'Longs pay shorts' : rate < 0 ? 'Shorts pay longs' : 'No payment'; }
export function premium(mark: number, index: number) { const diff = mark - index; return { diff, pct: index ? (diff / index) * 100 : 0 }; }
export function countdown(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
}
/** % change from the history point closest to (latest time − span) to `current`; null when history is too short. */
export function oiChange(history: OiPoint[], current: number, now: number, spanMs: number): number | null {
  const target = now - spanMs;
  if (!history.length || !current || history[0]!.time > target + spanMs * 0.25) return null;
  let best = history[0]!;
  for (const h of history) if (Math.abs(h.time - target) < Math.abs(best.time - target)) best = h;
  return best.contracts ? ((current - best.contracts) / best.contracts) * 100 : null;
}
export function compactUsd(v: number) {
  const a = Math.abs(v);
  return a >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : a >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : a >= 1e3 ? `$${(v / 1e3).toFixed(1)}K` : `$${v.toFixed(0)}`;
}
export function compactNum(v: number) {
  const a = Math.abs(v);
  return a >= 1e9 ? `${(v / 1e9).toFixed(2)}B` : a >= 1e6 ? `${(v / 1e6).toFixed(2)}M` : a >= 1e3 ? `${(v / 1e3).toFixed(2)}K` : v.toFixed(a < 10 ? 3 : 1);
}

// ---- Context for one funding number ----
const HOUR_MS = 3_600_000;
/** Most coins settle at this rate per 8h when longs and shorts are balanced, so +0.01% is normal and not a signal. */
export const USUAL_RATE_8H = 0.0001;
/** Hours between two payments, taken from the last payment and the next one, because exchanges change it per coin (1h, 4h, 8h). */
export function fundingInterval(nextTime: number, history: FundingPoint[], now = 0): number | null {
  const last = history.find(h => h.time < nextTime - HOUR_MS / 2);
  if (!last) return null;
  const before = history.find(h => h.time < last.time - HOUR_MS / 2), usual = before ? Math.round((last.time - before.time) / HOUR_MS) : 0;
  let hours = Math.round((nextTime - last.time) / HOUR_MS);
  // Right after a payment the list can still lack it, which would double the interval.
  const paid = now - (nextTime - usual * HOUR_MS);
  if (usual > 0 && hours === 2 * usual && paid >= 0 && paid < HOUR_MS / 6) hours = usual;
  return hours >= 1 && hours <= 24 ? hours : null;
}
export const rate8h = (rate: number, hours: number) => rate * 8 / hours;
/** Simple yearly cost of holding at this rate: rate × payments per day × 365. */
export const rateYear = (rate: number, hours: number) => rate * (24 / hours) * 365;
/** Share (0–1) of past payments that were lower than this rate; ties count half. Null with fewer than 20. */
export function fundingRank(rate: number, history: FundingPoint[]): number | null {
  if (history.length < 20) return null;
  let below = 0;
  for (const h of history) below += h.rate < rate ? 1 : h.rate === rate ? .5 : 0;
  return below / history.length;
}
/** "Higher than 92% of the last 30 days", or the lower side when the rate is low. */
export function rankText(rank: number, history: FundingPoint[]) {
  const span = (history[0]?.time ?? 0) - (history.at(-1)?.time ?? 0), days = Math.max(1, Math.round(span / 86_400_000));
  return rank >= .5 ? `higher than ${Math.round(rank * 100)}% of ${days}d` : `lower than ${Math.round((1 - rank) * 100)}% of ${days}d`;
}

// ---- Bybit, shown beside Binance and never added to it ----
export type BybitTicker = { rate: number; hours: number; contracts: number };
export const bybitTickerUrl = (s: string) => `https://api.bybit.com/v5/market/tickers?category=linear&symbol=${s}`;
/** Bybit's old open interest field counts both sides of every contract; the single field matches Binance. */
export function parseBybitTicker(d: any): BybitTicker | null {
  const x = d?.result?.list?.[0], rate = num(x?.fundingRate ?? NaN);
  if (!Number.isFinite(rate) || x?.fundingRate === '') return null;
  const hours = num(x?.fundingIntervalHour), single = num(x?.singleOpenInterest), both = num(x?.openInterest);
  return { rate, hours: hours >= 1 && hours <= 24 ? hours : 8, contracts: single > 0 ? single : both > 0 ? both / 2 : NaN };
}

// ---- Open interest together with price ----
export type OiMove = { time: number; oiPct: number; pricePct: number };
export function oiMoves(history: OiPoint[]): OiMove[] {
  const out: OiMove[] = [];
  for (let i = 1; i < history.length; i++) {
    const a = history[i - 1]!, b = history[i]!;
    if (!(a.contracts > 0) || !(b.contracts > 0) || !(a.usd > 0) || !(b.usd > 0)) continue;
    const pa = a.usd / a.contracts, pb = b.usd / b.contracts;
    out.push({ time: b.time, oiPct: (b.contracts / a.contracts - 1) * 100, pricePct: (pb / pa - 1) * 100 });
  }
  return out;
}
/** What the pair of moves usually means. Every contract has a buyer and a seller, so this names the likely side only. */
export function oiReading(oiPct: number, pricePct: number): string {
  if (Math.abs(oiPct) < .02 || Math.abs(pricePct) < .01) return 'No clear change';
  if (oiPct > 0) return pricePct > 0 ? 'Likely new longs' : 'Likely new shorts';
  return pricePct > 0 ? 'Likely shorts closing' : 'Likely longs closing';
}
/** Share (0–1) of earlier moves that were smaller than the last one, so "large" fits this coin. Null with fewer than 20. */
export function moveRank(moves: OiMove[]): number | null {
  const last = moves.at(-1);
  if (!last || moves.length < 21) return null;
  const past = moves.slice(0, -1);
  return past.filter(m => Math.abs(m.oiPct) < Math.abs(last.oiPct)).length / past.length;
}
/** Contracts and price over the same past hour; null when the periods are too coarse to hold one. */
export function hourReading(history: OiPoint[], period: OiPeriod): string | null {
  if (period !== '5m' && period !== '15m') return null;
  const last = history.at(-1), oi = last ? oiChange(history, last.contracts, last.time, HOUR_MS) : null, px = priceChange(history, HOUR_MS);
  return oi === null || px === null ? null : oiReading(oi, px);
}
/** Price change over the same span that `oiChange` uses. */
export function priceChange(history: OiPoint[], spanMs: number): number | null {
  const price = history.map(h => ({ time: h.time, contracts: h.contracts ? h.usd / h.contracts : 0, usd: 0 })), last = price.at(-1);
  return last ? oiChange(price, last.contracts, last.time, spanMs) : null;
}
