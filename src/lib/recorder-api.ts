// Browser-only history transport. No automatic retries; a failed service/pair stays live-only
// until the session changes or the page reloads. Tokens are read fresh, never persisted here.
import { supabase } from '@/integrations/supabase/client';
export type HistoryKind = 'heatmap' | 'footprint' | 'cvd' | 'profile' | 'status';
const listeners = new Set<() => void>();
let pairs = new Set<string>(), toolPairs = new Set<string>(), heatmapPairs = new Set<string>(), bybitPairs = new Set<string>(), disabled = new Set<string>(), user: string | null = null;
let discovered = false, discovery: Promise<void> | null = null, unavailable = false;
let watching = false, generation = 0;
const requests = new Map<string, Set<AbortController>>();
const owners = new Map<string, number>();
const releases = new Map<string, number>();
export const recorderBaseUrl = () => (import.meta.env['VITE_RECORDER_URL'] ?? '').trim().replace(/\/+$/, '');
const publish = () => { for (const fn of listeners) fn(); };
export const subscribeRecorder = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const isRecordedSymbol = (symbol: string) => !unavailable && pairs.has(symbol) && !disabled.has(symbol);
// Where a small recorder serves the trade tools (`tools` in /pairs), each tool's reading fails on its own:
// the heatmap and the other tools go on.
export type ToolKind = 'footprint' | 'cvd' | 'profile';
const TOOL_KINDS: readonly string[] = ['footprint', 'cvd', 'profile'];
const toolKey = (symbol: string, kind: string) => `${symbol}:${kind}`;
export const isRecordedTool = (symbol: string, kind: ToolKind) => isRecordedSymbol(symbol) || (!unavailable && toolPairs.has(symbol) && !disabled.has(symbol) && !disabled.has(toolKey(symbol, kind)));
// The heatmap can have more pairs than the other tools: a small recorder keeps the book and 5 s trade totals only.
export const isRecordedHeatmap = (symbol: string) => isRecordedSymbol(symbol) || (!unavailable && heatmapPairs.has(symbol) && !disabled.has(symbol) && !(bybitPairs.has(symbol) && disabled.has(bookKey(symbol, 'binance')) && disabled.has(bookKey(symbol, 'bybit'))));
// Where two exchanges are recorded each one's book fails on its own: the heatmap goes on with the other.
const bookKey = (symbol: string, exchange: 'binance' | 'bybit') => `${symbol}:${exchange}`;
/** Exchanges whose recording the heatmap can read, as "binance" or "binance,bybit" (empty = none). A service that names no
 *  exchanges has Binance only, and is never asked for Bybit. */
export const recordedHeatmapExchanges = (symbol: string) => !isRecordedHeatmap(symbol) ? '' : !bybitPairs.has(symbol) ? 'binance' : (['binance', 'bybit'] as const).filter(x => !disabled.has(bookKey(symbol, x))).join(',');
export const recorderDiscoveryReady = () => discovered || !recorderBaseUrl();
export class HistoryUnavailable extends Error { constructor() { super('Recorded history unavailable; live data continues'); } }
function resetSession(id: string | null) {
  if (id === user) return;
  user = id; generation++; pairs.clear(); toolPairs.clear(); heatmapPairs.clear(); bybitPairs.clear(); disabled.clear(); discovered = false; discovery = null; unavailable = false;
  for (const set of requests.values()) for (const controller of set) controller.abort();
  publish();
}
export async function recorderSession() {
  if (!watching) {
    watching = true;
    supabase.auth.onAuthStateChange((_event, session) => {
      resetSession(session?.user.id ?? null);
      // Leave the auth callback before reading a session (Supabase callback lock).
      setTimeout(() => { void ensureRecordedPairs(); }, 0);
    });
  }
  const { data, error } = await supabase.auth.getSession();
  resetSession(data.session?.user.id ?? null);
  if (error || !data.session?.access_token) throw new HistoryUnavailable();
  return data.session;
}
async function request<T>(path: string, params: Record<string, string | number>, symbol: string, lease = releases.get(symbol) ?? 0): Promise<T> {
  const base = recorderBaseUrl(), fault = toolPairs.has(symbol) && !pairs.has(symbol) && TOOL_KINDS.includes(path) ? toolKey(symbol, path) : params['exchange'] === 'bybit' ? bookKey(symbol, 'bybit') : path === 'heatmap' && bybitPairs.has(symbol) ? bookKey(symbol, 'binance') : symbol;
  if (!base || unavailable || disabled.has(symbol) || disabled.has(fault)) throw new HistoryUnavailable();
  const session = await recorderSession(), epoch = generation;
  if (lease !== (releases.get(symbol) ?? 0) || unavailable || disabled.has(symbol) || disabled.has(fault)) throw new HistoryUnavailable();
  const controller = new AbortController(), set = requests.get(symbol) ?? new Set<AbortController>();
  requests.set(symbol, set); set.add(controller);
  const timeout = setTimeout(() => controller.abort('timeout'), 12000);
  try {
    const url = new URL(`${base}/api/history/${path}`);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
    const response = await fetch(url, { headers: { Authorization: `Bearer ${session.access_token}` }, signal: controller.signal, cache: 'no-store' });
    if (!response.ok) throw new HistoryUnavailable();
    const body = await response.json() as T;
    if (epoch !== generation) throw new HistoryUnavailable();
    return body;
  } catch {
    if (epoch === generation && controller.signal.reason !== 'released') {
      if (symbol) disabled.add(fault); else unavailable = true;
      publish();
    }
    throw new HistoryUnavailable();
  } finally { clearTimeout(timeout); set.delete(controller); if (!set.size) requests.delete(symbol); }
}
export async function ensureRecordedPairs(): Promise<void> {
  if (!recorderBaseUrl()) return;
  try { await recorderSession(); } catch { return; }
  if (discovered) return;
  if (discovery) return discovery;
  const epoch = generation;
  const job = (async () => {
    try {
      const body = await request<{ pairs: string[]; tools?: string[]; heatmap?: string[]; exchanges?: Record<string, string[]> }>('pairs', {}, '');
      const valid = (list: string[]) => new Set(list.filter(s => typeof s === 'string' && /^[A-Z0-9]+USDT$/.test(s)));
      if (epoch === generation) { pairs = valid(body.pairs); toolPairs = valid(Array.isArray(body.tools) ? body.tools : []); heatmapPairs = valid(Array.isArray(body.heatmap) ? body.heatmap : []); bybitPairs = valid(Object.entries(body.exchanges ?? {}).filter(([, list]) => Array.isArray(list) && list.includes('bybit')).map(([symbol]) => symbol)); }
    } catch { /* quiet live-only fallback, no retry loop */ }
    finally { if (epoch === generation) { discovered = true; publish(); } }
  })().finally(() => { if (discovery === job) discovery = null; });
  discovery = job;
  return job;
}
export async function recorderRead<T>(kind: HistoryKind, symbol: string, params: Record<string, string | number> = {}): Promise<T> {
  const lease = releases.get(symbol) ?? 0;
  await ensureRecordedPairs();
  const recorded = kind === 'heatmap' || kind === 'status' ? isRecordedHeatmap(symbol) : isRecordedTool(symbol, kind);
  if (!recorded || lease !== (releases.get(symbol) ?? 0)) throw new HistoryUnavailable();
  return request<T>(kind, { symbol, ...params }, symbol, lease);
}
export function retainRecordedSymbol(symbol: string) {
  owners.set(symbol, (owners.get(symbol) ?? 0) + 1);
  return () => {
    const count = (owners.get(symbol) ?? 1) - 1;
    if (count > 0) { owners.set(symbol, count); return; }
    owners.delete(symbol);
    releases.set(symbol, (releases.get(symbol) ?? 0) + 1);
    for (const c of requests.get(symbol) ?? []) c.abort('released');
  };
}
