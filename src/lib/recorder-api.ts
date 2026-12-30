// Browser-only history transport. A read that fails, or takes too long, pauses that reading for a short while and is then
// tried again: 5 s first, up to 5 minutes. Nothing stays off until a reload. Tokens are read fresh, never persisted here.
import { supabase } from '@/integrations/supabase/client';
export type HistoryKind = 'heatmap' | 'footprint' | 'cvd' | 'profile' | 'status';
const listeners = new Set<() => void>();
let pairs = new Set<string>(), toolPairs = new Set<string>(), heatmapPairs = new Set<string>(), bybitPairs = new Set<string>(), user: string | null = null;
let discovered = false, discovery: Promise<void> | null = null, known = false;
let watching = false, sessionSeen = false, generation = 0;
/** What failed last and until when it is left alone. An entry stays until that reading answers again. */
const faults = new Map<string, { until: number; fails: number; signIn: boolean; timer: ReturnType<typeof setTimeout> }>();
const PAUSES_MS = [5000, 15000, 30000, 60000, 120000, 300000], PAIRS = '';
const paused = (key: string) => (faults.get(key)?.until ?? 0) > Date.now();
function recordFault(key: string, signIn: boolean) {
  const old = faults.get(key);
  if (old && old.until > Date.now()) return; // several reads failing together are one failure
  const fails = (old?.fails ?? 0) + 1, wait = PAUSES_MS[Math.min(fails, PAUSES_MS.length) - 1]!;
  if (old) clearTimeout(old.timer);
  const timer = setTimeout(() => { publish(); if (key === PAIRS && owners.size) void ensureRecordedPairs(); }, wait + 5);
  faults.set(key, { until: Date.now() + wait, fails, signIn, timer });
  publish();
}
function clearFault(key: string) {
  const old = faults.get(key); if (!old) return;
  clearTimeout(old.timer); faults.delete(key); publish();
}
const requests = new Map<string, Set<AbortController>>();
const owners = new Map<string, number>();
const releases = new Map<string, number>();
export const recorderBaseUrl = () => (import.meta.env['VITE_RECORDER_URL'] ?? '').trim().replace(/\/+$/, '');
const publish = () => { for (const fn of listeners) fn(); };
export const subscribeRecorder = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const isRecordedSymbol = (symbol: string) => pairs.has(symbol) && !paused(symbol);
// Where a small recorder serves the trade tools (`tools` in /pairs), each tool's reading fails on its own:
// the heatmap and the other tools go on.
export type ToolKind = 'footprint' | 'cvd' | 'profile';
const TOOL_KINDS: readonly string[] = ['footprint', 'cvd', 'profile'];
const toolKey = (symbol: string, kind: string) => `${symbol}:${kind}`;
export const isRecordedTool = (symbol: string, kind: ToolKind) => isRecordedSymbol(symbol) || (toolPairs.has(symbol) && !paused(toolKey(symbol, kind)));
// The heatmap can have more pairs than the other tools: a small recorder keeps the book and 5 s trade totals only.
// A pause does not take a pair off this list: the heatmap keeps what it has read and goes on when the reading answers again.
export const isRecordedHeatmap = (symbol: string) => pairs.has(symbol) || heatmapPairs.has(symbol);
// Where two exchanges are recorded each one's book fails on its own: the heatmap goes on with the other.
const bookKey = (symbol: string, exchange: 'binance' | 'bybit') => `${symbol}:${exchange}`;
const faultOf = (symbol: string, exchange: 'binance' | 'bybit') => bybitPairs.has(symbol) ? bookKey(symbol, exchange) : symbol;
/** True while an exchange's recording is left alone after a failed read. */
export const isBookPaused = (symbol: string, exchange: 'binance' | 'bybit') => paused(faultOf(symbol, exchange));
/** Exchanges whose recording the heatmap can read, as "binance" or "binance,bybit" (empty = none). A service that names no
 *  exchanges has Binance only, and is never asked for Bybit. */
export const recordedHeatmapExchanges = (symbol: string) => !isRecordedHeatmap(symbol) ? '' : !bybitPairs.has(symbol) ? 'binance' : 'binance,bybit';
export type RecorderState = 'none' | 'signin' | 'waiting' | 'ok' | 'failing';
/** Where a pair's recorded history stands, for the words on screen. Until the service has said which pairs are recorded,
 *  only gold, which always is, speaks of it. */
export function recorderState(symbol: string): RecorderState {
  if (!recorderBaseUrl()) return 'none';
  const gold = symbol === 'XAUUSDT';
  if (sessionSeen && user === null) return gold ? 'signin' : 'none';
  if (!known) { if (!gold) return 'none'; const f = faults.get(PAIRS); return !f ? 'waiting' : f.signIn ? 'signin' : 'failing'; }
  if (!isRecordedHeatmap(symbol)) return 'none';
  const f = recordedHeatmapExchanges(symbol).split(',').map(x => faults.get(faultOf(symbol, x as 'binance' | 'bybit')));
  return f.some(x => !x) ? 'ok' : f.some(x => x!.signIn) ? 'signin' : 'failing';
}
export class HistoryUnavailable extends Error { constructor() { super('Recorded history unavailable; live data continues'); } }
type PairsBody = { pairs: string[]; tools?: string[]; heatmap?: string[]; exchanges?: Record<string, string[]> };
// The last answer is kept in this browser, so a page that opens starts on the recording at once and checks the list behind it.
const pairsKey = (id: string) => `depthlens:recorder-pairs:${id}`;
function takePairs(body: PairsBody) {
  const valid = (list: unknown) => new Set((Array.isArray(list) ? list as unknown[] : []).filter((s): s is string => typeof s === 'string' && /^[A-Z0-9]+USDT$/.test(s)));
  pairs = valid(body.pairs); toolPairs = valid(body.tools); heatmapPairs = valid(body.heatmap);
  bybitPairs = valid(Object.entries(body.exchanges ?? {}).filter(([, list]) => Array.isArray(list) && list.includes('bybit')).map(([symbol]) => symbol));
  known = true;
}
function resetSession(id: string | null) {
  if (id === user) return;
  user = id; generation++; pairs.clear(); toolPairs.clear(); heatmapPairs.clear(); bybitPairs.clear(); discovered = known = false; discovery = null;
  for (const f of faults.values()) clearTimeout(f.timer);
  faults.clear();
  try { const saved = id && localStorage.getItem(pairsKey(id)); if (saved) takePairs(JSON.parse(saved) as PairsBody); } catch { /* read again below */ }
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
  if (!sessionSeen) { sessionSeen = true; publish(); }
  if (error || !data.session?.access_token) throw new HistoryUnavailable();
  return data.session;
}
async function request<T>(path: string, params: Record<string, string | number>, symbol: string, lease = releases.get(symbol) ?? 0): Promise<T> {
  const base = recorderBaseUrl(), gold = toolPairs.has(symbol) && !pairs.has(symbol);
  // The recorder's state is only a line of text on screen: when it fails, nothing else stops with it.
  const fault = !symbol ? PAIRS : path === 'status' ? `${symbol}:status` : gold && TOOL_KINDS.includes(path) ? toolKey(symbol, path)
    : path === 'heatmap' ? faultOf(symbol, params['exchange'] === 'bybit' ? 'bybit' : 'binance') : symbol;
  if (!base || paused(fault)) throw new HistoryUnavailable();
  const session = await recorderSession(), epoch = generation;
  if (lease !== (releases.get(symbol) ?? 0) || paused(fault)) throw new HistoryUnavailable();
  const controller = new AbortController(), set = requests.get(symbol) ?? new Set<AbortController>();
  requests.set(symbol, set); set.add(controller);
  let signIn = false;
  const timeout = setTimeout(() => controller.abort('timeout'), 12000);
  try {
    const url = new URL(`${base}/api/history/${path}`);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
    const response = await fetch(url, { headers: { Authorization: `Bearer ${session.access_token}` }, signal: controller.signal, cache: 'no-store' });
    signIn = response.status === 401 || response.status === 403;
    if (!response.ok) throw new HistoryUnavailable();
    const body = await response.json() as T;
    if (epoch !== generation) throw new HistoryUnavailable();
    clearFault(fault);
    return body;
  } catch {
    if (epoch === generation && controller.signal.reason !== 'released') recordFault(fault, signIn);
    throw new HistoryUnavailable();
  } finally { clearTimeout(timeout); set.delete(controller); if (!set.size) requests.delete(symbol); }
}
export async function ensureRecordedPairs(): Promise<void> {
  if (!recorderBaseUrl()) return;
  try { await recorderSession(); } catch { return; }
  if (!discovered && !discovery && !paused(PAIRS)) {
    const epoch = generation;
    const job = (async () => {
      try {
        const body = await request<PairsBody>('pairs', {}, PAIRS);
        if (epoch !== generation) return;
        takePairs(body); discovered = true;
        try { if (user) localStorage.setItem(pairsKey(user), JSON.stringify(body)); } catch { /* private mode: asked again next time */ }
        publish();
      } catch { /* asked again after its pause; live data goes on */ }
    })().finally(() => { if (discovery === job) discovery = null; });
    discovery = job;
  }
  if (!known) await discovery;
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
