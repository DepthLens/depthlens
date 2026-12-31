import { useRecordedExchanges, useRecordedHeatmap, useRecorderState } from '@/hooks/use-recorded-symbol';
import { useEffect, useRef, useState, type CSSProperties, type MutableRefObject } from 'react';
import { Crosshair, History } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { GlideRow } from '@/components/ui/glide-row';
import { heatColor, COLUMN_MS, type Column, type HeatTrade } from '@/lib/heatmap-data';
import { farthestWindow, heldColumns, loadRetentionStats, recordedOldestMs, retentionLine, setRecordedOldest, type RetentionStats, buildNavColumns, fillGaps, historyRange, HALF_WAIT_MS, loadRecordedPage, loadRecorderStatus, pageEvery, pageSpanMs, readPageOf, recordedEvery, snapshotsToColumns, thinColumns, type RecorderStatus } from '@/lib/heatmap-recorded';
import { SPHERE_CELL_PX, SPHERE_MAX_R, bubbleNumber, gatherSpheres, joinSpheres, sphereRadius, sphereReference, type SphereTrade } from '@/lib/heatmap-bubbles';
import { DEFAULT_PRO, HEATMAP_PRO_KEY, heldPos, priceScale, restoreProSettings, scaleColumns, scaleDue, columnFlows, volumeBars, sessionProfile, replayAdvance, type BookScale, type ProSettings, type ColumnFlow } from '@/lib/heatmap-pro';
import { HEAT_CANDLE_SECS, candleBodyWidth, candleCentre, candleLabel, heatCandleSeconds, heatCandles } from '@/lib/heatmap-candles';
import { HeatKlines, trueCandle } from '@/lib/heatmap-klines';
import { MarkerEngine, type Marker } from '@/lib/heatmap-markers';
import { AlertGate, DEFAULT_ALERTS, alertsKey, restoreAlerts, type AlertSettings } from '@/lib/heatmap-alerts';
import { heatTape } from '@/lib/heatmap-tape';
import { ReplayBar, TimeSales, type ReplayState } from '@/components/HeatmapPro';
import { heatmapUi } from '@/lib/heatmap-ui';
import { HEATMAP_VIEW_DEFAULT } from '@/lib/edit-panel';
import { RestFilter } from '@/lib/heatmap-rest';
import { SteadyRows, savedDepth } from '@/lib/heatmap-saved';
import { OnePicture, oneScale, rowsOfPicture } from '@/lib/heatmap-one';
import { DEFAULT_WALLS, HEATMAP_WALLS_KEY, WALL_STATUS_LABEL, eatenText, wallEaten, detectWalls, restoreWallSettings, wallAge, wallAlpha, wallThreshold, wallWidth, type Wall, type WallSettings } from '@/lib/heatmap-walls';
import { HEATMAP_UNIT_KEY, restoreHeatmapUnit, type HeatmapUnit } from '@/lib/terminal-state';
import { MAX_DEPTH_SPAN_RATIO, bookDepthSpan, calibrateHeatmap, dropInsaneCalibration, getHeatmapEntry, persistHeatmaps, refineHeatmapRows, type HeatSource } from '@/lib/heatmap-store';
import { orderBook, secondBook } from '@/lib/order-book';
import { holdTradeSources, type HeldTrade, type TradeSource } from '@/lib/live-price';
import { isBookPaused, subscribeRecorder } from '@/lib/recorder-api';
import { ALONE_AFTER_MS, JOINED_EXCHANGES, joinsExchanges } from '@/lib/heatmap-exchange';
import { formatPrice, type PriceSpec } from '@/lib/market-data';
import { niceStep, depthRowSize } from '@/lib/tool-layout';
import { SlotGrid, axisDragScale, earliestEnd, FIT_LEAST_ROWS, fitPriceView, followPriceView, holdsPrice, panView, priceExtent, rowGrouping, showsMarket, slotSeconds, steadyPriceView, pinchStart, pinchZoom, wheelAct, wheelShare, windowLabel, zoomView, ZOOM_MAX_RECORDED, ZOOM_MIN, type Pinch, type PriceView, type TimeView } from '@/lib/heatmap-grid';
import { HEAT_LOOK, clockStep, drawCandle, drawNoData, drawSphere } from '@/lib/heatmap-paint';
import { toolDemoEnabled, demoHeatmap } from '@/lib/tool-demo';
import { SOFT_BELOW_PX, OFF_SLOTS, RecordedDecodeCache, bookGaps, capBubbles, paintSlots, windowSlotCount } from '@/lib/heatmap-view';
import type { TradeBridge } from '@/components/LiveQuote';

const AXIS_W = 72, AXIS_H = 26, COB_W = 100, SVP_W = 92;
const BOOK_AHEAD = .24, BOOK_AHEAD_PHONE = .16; // share of the plot right of "now" that carries the current book on
const ZOOM_SETTLE_MS = 250; // recorded pages are read once the zoom has rested this long
const READS_AT_ONCE = 4, READ_AGAIN_MS = 5000, READ_AGAIN_MOST_MS = 300000;
const WINDOWS = [1, 5, 15, 30, 60, 240] as const; // minutes on screen offered above the heatmap; the candles have their own times
const GROUPINGS = [1, 2, 5, 10] as const;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad2 = (n: number) => String(n).padStart(2, '0');
const stamp = (t: number, seconds = false) => { const d = new Date(t); return `${d.getDate()} ${MONTHS[d.getMonth()]} ${pad2(d.getHours())}:${pad2(d.getMinutes())}${seconds ? `:${pad2(d.getSeconds())}` : ''}`; };

function compact(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(0)}K`;
  return n.toFixed(0);
}

export function Heatmap({ symbol, spec, bridge, mobile = false, floating = false, paused = false }: { symbol: string; spec: PriceSpec | undefined; bridge: MutableRefObject<TradeBridge>; mobile?: boolean; floating?: boolean; paused?: boolean }) {
  const recordedAny = useRecordedHeatmap(symbol), recordedList = useRecordedExchanges(symbol);
  // Gold is always both exchanges in one picture: order books, trades and recorded history. Nothing on screen names them.
  const both = joinsExchanges(symbol) && !toolDemoEnabled();
  const recordedKey = both ? recordedList : 'binance', recordedPair = recordedAny, recState = useRecorderState(symbol);
  const recordedFrom = useRef<TradeSource[]>([]); recordedFrom.current = recordedKey.split(',') as TradeSource[];
  const recordedChanged = useRef<(() => void) | null>(null);
  useEffect(() => { recordedChanged.current?.(); }, [recordedKey]);
  // Paused (minimized window) skips drawing only; column collection keeps running.
  const pausedRef = useRef(paused); pausedRef.current = paused;
  const mobileRef = useRef(mobile); mobileRef.current = mobile;
  const centerRef = useRef<(() => void) | null>(null);
  const redrawRef = useRef<(() => void) | null>(null);
  const resetViewRef = useRef<(() => void) | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const [collected, setCollected] = useState(0);
  const [priceOnlyFrom, setPriceOnlyFrom] = useState<number | null>(null);
  const labelRef = useRef<number | null>(null);
  const [recordedAvail, setRecordedAvail] = useState(false);
  const [recordedShown, setRecordedShown] = useState(false);
  const [status, setStatus] = useState<RecorderStatus | null>(null);
  const [range, setRange] = useState<ReturnType<typeof historyRange>>(null);
  const historyText = range ? `History: ${new Date(range.from).toLocaleString()} – ${new Date(range.to).toLocaleString()}, ${range.count.toLocaleString()} snapshots` : 'History: —, 0 snapshots';
  const admin = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('admin') === '1';
  useEffect(() => {
    if (!admin || !recordedPair) return;
    let stopped = false;
    const tick = () => { void loadRecorderStatus(symbol).then(value => { if (!stopped) setStatus(value); }).catch(() => { /* the history line says when it does not answer */ }); };
    tick(); const t = setInterval(tick, 30000); return () => { stopped = true; clearInterval(t); };
  }, [admin, symbol, recordedPair]);
  const [retention, setRetention] = useState<RetentionStats | null>(null);
  useEffect(() => {
    if (!recordedPair || toolDemoEnabled()) return;
    let stopped = false;
    let t: ReturnType<typeof setTimeout> | undefined;
    const tick = () => { void loadRetentionStats(symbol).then(v => { if (stopped) return; if (v) { setRetention(v); setRecordedOldest(v.first ? Date.parse(v.first) : null, symbol); } t = setTimeout(tick, 300000); }, () => { if (!stopped) t = setTimeout(tick, 20000); }); };
    tick(); return () => { stopped = true; clearTimeout(t); };
  }, [symbol, recordedPair]);
  const [windowMin, setWindowMin] = useState<number>(HEATMAP_VIEW_DEFAULT.windowMin);
  const [grouping, setGrouping] = useState<number>(1);
  const [drawnSec, setDrawnSec] = useState<number>(DEFAULT_PRO.candleSec); // the candle time that has room, when the picked one has not
  const [minBubble, setMinBubble] = useState(10000);
  const [bubblesOn, setBubblesOn] = useState(true);
  const [bubbleUnit, setBubbleUnit] = useState<HeatmapUnit>('USDT');
  useEffect(() => { try { setBubbleUnit(restoreHeatmapUnit(localStorage.getItem(HEATMAP_UNIT_KEY))); } catch { /* unavailable browser storage */ } }, []);
  const selectUnit = (unit: HeatmapUnit) => { setBubbleUnit(unit); if (!toolDemoEnabled()) { try { localStorage.setItem(HEATMAP_UNIT_KEY, unit); } catch { /* unavailable browser storage */ } } };
  const coinLabel = symbol.replace(/USDT$/, '');
  const [walls, setWalls] = useState<WallSettings>(DEFAULT_WALLS);
  useEffect(() => { try { setWalls(restoreWallSettings(localStorage.getItem(HEATMAP_WALLS_KEY))); } catch { /* unavailable browser storage */ } }, []);
  const updateWalls = (patch: Partial<WallSettings>) => setWalls(prev => { const next = { ...prev, ...patch }; if (!toolDemoEnabled()) { try { localStorage.setItem(HEATMAP_WALLS_KEY, JSON.stringify(next)); } catch { /* unavailable browser storage */ } } return next; });
  const [pro, setPro] = useState<ProSettings>(DEFAULT_PRO);
  useEffect(() => { try { setPro(restoreProSettings(localStorage.getItem(HEATMAP_PRO_KEY))); setBubbleUnit(restoreHeatmapUnit(localStorage.getItem(HEATMAP_UNIT_KEY))); } catch { /* unavailable browser storage */ } }, []);
  const updatePro = (patch: Partial<ProSettings>) => setPro(prev => { const next = { ...prev, ...patch }; if (!toolDemoEnabled()) { try { localStorage.setItem(HEATMAP_PRO_KEY, JSON.stringify(next)); } catch { /* unavailable browser storage */ } } return next; });
  // Contrast is saved with the colours, so the picture a trader sets up is still there after a reload.
  const intensity = pro.contrast, setIntensity = (contrast: number) => updatePro({ contrast });
  // The Tools panel edits Wall lines / Time & Sales / panel switches in storage and announces it; re-read so both stay in sync.
  useEffect(() => { const sync = () => { try { setWalls(restoreWallSettings(localStorage.getItem(HEATMAP_WALLS_KEY))); setPro(restoreProSettings(localStorage.getItem(HEATMAP_PRO_KEY))); } catch { /* unavailable browser storage */ } }; window.addEventListener('depthlens-heatmap-settings', sync); return () => window.removeEventListener('depthlens-heatmap-settings', sync); }, []);
  // Phones collapse ladder, lower panels and Time & Sales into toggles (off until tapped).
  const [mob, setMob] = useState({ ladder: false, panels: false, tape: false });
  const [userId, setUserId] = useState<string | null>(null);
  const [alerts, setAlerts] = useState<AlertSettings>(DEFAULT_ALERTS);
  useEffect(() => { let off = false; void import('@/integrations/supabase/client').then(({ supabase }) => supabase.auth.getSession()).then(({ data }) => { if (off) return; const id = data.session?.user.id ?? null; setUserId(id); try { setAlerts(restoreAlerts(localStorage.getItem(alertsKey(id)))); } catch { /* unavailable browser storage */ } }).catch(() => { /* signed-out or offline: guest alerts */ }); return () => { off = true; }; }, []);
  const updateAlerts = (patch: Partial<AlertSettings>) => setAlerts(prev => { const next = { ...prev, ...patch }; try { localStorage.setItem(alertsKey(userId), JSON.stringify(next)); } catch { /* unavailable browser storage */ } return next; });
  const replayRef = useRef<ReplayState>({ on: false, playing: false, speed: 20, start: 0, t: 0 });
  const [replayOn, setReplayOn] = useState(false);
  const replayApi = useRef<{ start: (t: number) => void; exit: () => void } | null>(null);
  const tapeReplay = useRef<{ t: number; price: number; notional: number; coin: number; side: 'Buy' | 'Sell' }[] | null>(null);
  const [layoutBox, setLayoutBox] = useState({ H: 0, panelsH: 0, right: 78 });
  // Time navigation: end === null follows live; otherwise the view is paused at that absolute end time.
  const [live, setLive] = useState(true);
  const [navLoading, setNavLoading] = useState(false);
  const nav = useRef<{ end: number | null; pendingCenter: boolean }>({ end: null, pendingCenter: false });
  const navApi = useRef<{ goTo: (end: number) => void; goLive: () => void } | null>(null);
  const rangeRef = useRef<HTMLSpanElement>(null);
  // Mutable view/drawing state; the rAF loop reads these refs so drawing never rerenders React.
  const view = useRef<PriceView>({ center: NaN, band: 0 });
  const showLadder = mobile ? mob.ladder : pro.ladder, showPanels = mobile ? mob.panels : (pro.cvd || pro.imbalance), showTape = mobile ? mob.tape : pro.tape;
  const controls = useRef({ intensity, windowMin, grouping, minBubble, bubblesOn, bubbleUnit, walls, pro, alerts, showLadder, showPanels });
  controls.current = { intensity, windowMin, grouping, minBubble, bubblesOn, bubbleUnit, walls, pro, alerts, showLadder, showPanels };
  const specRef = useRef(spec); specRef.current = spec;
  useEffect(() => { redrawRef.current?.(); }, [intensity, windowMin, grouping, minBubble, bubblesOn, bubbleUnit, walls, pro, showLadder, showPanels]);

  // BTCUSDT history is recorded from Binance, so the live book stays on Binance too (whatever Auto picks for the price).
  // Gold adds Bybit's book as a second one.
  const bookSource = both || recordedPair ? 'binance' : null;
  useEffect(() => {
    if (!bookSource || toolDemoEnabled()) return;
    orderBook.preferSource(symbol, bookSource);
    return () => orderBook.preferSource(symbol, null);
  }, [symbol, bookSource]);
  useEffect(() => {
    if (!both) return;
    secondBook.configure(symbol, 'bybit', true);
    return () => secondBook.configure('', null, false);
  }, [symbol, both]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const off = document.createElement('canvas');
    const offCtx = off.getContext('2d');
    if (!offCtx) return;
    const demo = toolDemoEnabled();
    const demoPrice = symbol === 'ETHUSDT' ? 3000 : symbol === 'DOGEUSDT' ? .15 : 68000;
    const fixture = demo ? demoHeatmap(demoPrice, depthRowSize(demoPrice * .003, specRef.current?.minMove ?? .1)) : null;
    // Gold: both exchanges' own books and trades, the price from Binance, or from Bybit while only its book is there.
    const wanted = both ? JOINED_EXCHANGES : []; let lead: TradeSource = 'binance';
    const own = { price: NaN, direction: 0, at: 0 };
    const bookOf = (x: TradeSource) => both && x === 'bybit' ? secondBook : orderBook;
    const inSync = (x: TradeSource) => { const d = bookOf(x).debug(); return d.enabled && d.state === 'Synced' && d.source === x && d.symbol === symbol; };
    const midOf = (x: TradeSource) => { if (!inSync(x)) return null; const d = bookOf(x).debug(); return d.bestBid !== null && d.bestAsk !== null ? (d.bestBid + d.bestAsk) / 2 : null; };
    const latest = () => { const tick = bridge.current.latest; return !both ? tick : Number.isFinite(own.price) ? own : tick?.exchange === lead ? tick : null; };
    // Trades can stop while the book goes on: after half a minute the middle of the book says where the price is.
    const priceNow = () => { const p = latest()?.price; if (!both || (p !== undefined && Date.now() - own.at < 30000)) return p; const mid = midOf(lead) ?? midOf('binance') ?? midOf('bybit'); return mid ?? p; };
    let aloneSince = 0, aloneBook: TradeSource | undefined;
    // History lives in the module-level store keyed by source:symbol; remounts,
    // tab switches and setting changes never clear it. Only a source change does.
    let entry = fixture ? {buffer:fixture.buffer,restored:true,calibrated:true,depthSpan:fixture.span} : both ? getHeatmapEntry('both', symbol, priceNow() ?? NaN, true) : getHeatmapEntry(orderBook.debug().source as HeatSource, symbol, bridge.current.latest?.price ?? NaN);
    let buffer = fixture?.buffer ?? entry.buffer;
    let depthSpan = fixture?.span ?? entry.depthSpan;
    const grid = new SlotGrid();
    let lastCutKey = '', scale: BookScale | null = null, cacheKey = "", sphereRef = 0, sphereKey = '';
    // What each offscreen slot currently shows, so only new or changed visible columns are painted.
    const paintedTimes = new Float64Array(OFF_SLOTS).fill(NaN), paintedKind = new Uint8Array(OFF_SLOTS), paintedData: (Float32Array | null)[] = new Array(OFF_SLOTS).fill(null);
    let lastDraw: { cols: readonly Column[]; /** The columns as drawn. */ pic: readonly Column[]; /** Buckets per drawn row of the recording. */ tall: number; colW: number; x0: number; top: number; rows: number; g: number } = { cols: [], pic: [], tall: 1, colW: 1, x0: 0, top: 0, rows: 0, g: 1 }, moreWork = false;
    let pinch: { from: Pinch; time: TimeView; view: PriceView; x: number; y: number } | null = null; // two fingers on the chart
    let dragging = false, shownNow = NaN; // the last price of the time on screen
    const layout = { W: 0, HW: 0, least: 0, H: 0, panelsH: 0, ladderW: 0 };
    const markerEngine = new MarkerEngine(); let markerKey = '', markerAt = 0;
    let markerHits: { x: number; y: number; m: Marker }[] = [];
    let flows: ColumnFlow[] = [], flowAt = new Map<number, ColumnFlow>(), flowsAt = 0, flowsKey = '', profile: ReturnType<typeof sessionProfile> = { bins: new Map(), buys: new Map(), poc: null, from: null }, profileAt = 0;
    const gate = new AlertGate(), mountedAt = Date.now(); let alertMarkerAt = Date.now(), tapeAt = 0;
    off.width = OFF_SLOTS;
    // A price range set by hand stays until Center, Reset or a double click on the axis; `follow` lets it move on with the price.
    let hand: { follow: boolean } | null = null;
    let source: string = both ? 'both' : orderBook.debug().source;
    let stopped = false, hidden = document.hidden, frame = 0, dirty = true;
    let bubbleHits: { x: number; y: number; radius: number; price: number; time: number; trade: HeatTrade }[] = [];
    // Wall lines are re-detected at most once per second (or on a settings change), never per frame.
    const steady = new SteadyRows(), one = new OnePicture();
    const rest = new RestFilter(); let restCols: readonly Column[] = [], restKey = '';
    let wallList: Wall[] = [], wallThr = 0, wallKey = '', wallAt = 0, wallThrKey = '';
    view.current = { center: NaN, band: 0 };
    // Recorded history fills short gaps and extends long Binance BTCUSDT windows.
    let shortCols: Column[] = [], shortKey = '', shown = false, lastRangeKey = '', rangeAt = 0;
    // logicalN slots of stepMsCur always span the whole window, so 30m on screen really is 30 minutes.
    let logicalN = 0, stepMsCur = 1000;
    let wheelWindow = 0, drawnSecRef = 0; // the window the wheel last zoomed to, and the candle time on screen
    const klines = demo ? null : new HeatKlines(symbol, () => { dirty = true; schedule(); });
    // Where the present stands once a zoom or a drag has moved it from its usual place, as a share of the plot; and how long the
    // price range keeps fitting itself after one (longer while history for it is being read, `fitMost` at the latest).
    let nowAt = 0, fitUntil = 0, fitMost = 0;
    const decodeCache = new RecordedDecodeCache(6000), DECODE_BUDGET = 400;
    // Recorded history is Binance BTCUSDT and loads whatever the live price source is.
    const recordedOn = () => !demo && recordedPair;
    setRecordedAvail(recordedOn()); setRecordedShown(false); setRange(null);
    // ---- Time navigation state (paged recorded history + live buffer) ----
    let standIn: { cols: Column[]; step: number; of: string } = { cols: [], step: 0, of: '' };
    let navCols: Column[] = [], navKey = '', navAt = 0, lastRange = '';
    let loadingShown = false, zoomedAt = 0, settle: ReturnType<typeof setTimeout> | undefined;
    const readAgain = new Map<string, { at: number; fails: number }>(), navPending = new Set<string>();
    const later = new Set<ReturnType<typeof setTimeout>>();
    const renew = () => { navKey = ''; shortKey = ''; dirty = true; schedule(); };
    const renewIn = (ms: number) => { const t = setTimeout(() => { later.delete(t); renew(); }, ms); later.add(t); };
    nav.current = { end: null, pendingCenter: false }; setLive(true); setNavLoading(false);
    const navOn = () => nav.current.end !== null;
    const oldestMs = () => recordedOn() ? recordedOldestMs(Date.now(), symbol) : (buffer.columns[0]?.time ?? Date.now());
    const clampEnd = (end: number) => Math.min(Date.now(), Math.max(oldestMs() + 60000, end));
    const navStep = (w: number) => w <= 60 ? 1 : recordedEvery(w);
    // One exchange's part of a page. A few reads at a time: the rest is asked for as those come in, newest first.
    const requestPage = (every: number, p: number, x: TradeSource) => {
      const k = `${every}:${p}:${x}`, wait = zoomedAt + ZOOM_SETTLE_MS - Date.now();
      // Still zooming: the steps passed on the way are not worth reading, what is on screen stands in for them.
      if (wait > 0) { settle ??= setTimeout(() => { settle = undefined; renew(); }, wait); return; }
      if (navPending.has(k) || navPending.size >= READS_AT_ONCE || isBookPaused(symbol, x) || Date.now() < (readAgain.get(k)?.at ?? 0)) return;
      navPending.add(k);
      void loadRecordedPage(every, p, symbol, x).then(() => { readAgain.delete(k); if (both) renewIn(HALF_WAIT_MS + 10); }, () => {
        const fails = (readAgain.get(k)?.fails ?? 0) + 1, ms = Math.min(READ_AGAIN_MOST_MS, READ_AGAIN_MS * 2 ** (fails - 1));
        readAgain.set(k, { at: Date.now() + ms, fails }); if (!stopped) renewIn(ms + 10);
      }).finally(() => { navPending.delete(k); if (!stopped) renew(); });
    };
    // Columns for [from, end) from the fixed recorded pages, decoding only rows inside the range (a few hundred per frame).
    const recordedRange = (w: number, from: number, end: number, budget: { left: number }): { cols: Column[]; complete: boolean; waiting: boolean } => {
      const every = pageEvery(w), span = pageSpanMs(every), out: Column[] = [], expand = w <= 60;
      const first = Math.floor(from / span), last = Math.floor((end - 1) / span), parts: Column[][] = [], now = Date.now();
      let complete = true, waiting = false;
      // The newest page is read and drawn first; older ones follow behind it.
      for (let p = last; p >= first; p--) {
        const { rows, ask } = readPageOf(recordedFrom.current, every, p, now, symbol, x => isBookPaused(symbol, x));
        for (const x of ask) requestPage(every, p, x);
        const part: Column[] = []; parts.push(part);
        if (!rows) { waiting = true; continue; }
        if (!decodeCache.collect(`${every}:${p}:${buffer.bucket}:${expand ? 1 : 0}`, rows, from, end, row => snapshotsToColumns([row], buffer.bucket, every, expand), budget, part)) complete = false;
      }
      for (const part of parts.reverse()) for (const c of part) out.push(c);
      // Prefetch the next older page so dragging back stays fast (a far zoom already has most of the recording).
      if (!waiting && !navPending.size && every <= 5 && first * span > recordedOldestMs(now, symbol)) for (const x of readPageOf(recordedFrom.current, every, first - 1, now, symbol).ask) requestPage(every, first - 1, x);
      if (waiting !== loadingShown) { loadingShown = waiting; setNavLoading(waiting); }
      return { cols: out, complete, waiting };
    };
    // Paused views and long live windows: a time-linear grid of the whole window.
    const navColumns = (): readonly Column[] => {
      const w = controls.current.windowMin, step = navStep(w), stepMs = step * 1000, follow = !navOn();
      const raw = nav.current.end ?? Date.now();
      const end = (follow ? Math.ceil(raw / stepMs) : Math.floor(raw / stepMs)) * stepMs;
      const build = windowSlotCount(w, step);
      const k = `${w}:${end}:${buffer.bucket}:${build}`;
      if (k === navKey && !(follow && Date.now() - navAt >= 1000)) return navCols;
      decodeCache.beginPass();
      const from = end - build * stepMs, rec = recordedOn() ? recordedRange(w, from, end, { left: DECODE_BUDGET }) : { cols: [], complete: true, waiting: false };
      // Zoomed to a step that is still loading: what was read at the last one stands in, so the picture never goes blank.
      if (rec.complete && !rec.waiting) { if (rec.cols.length) standIn = { cols: rec.cols, step: pageEvery(w), of: `${symbol}:${buffer.bucket}` }; }
      else if (standIn.step !== pageEvery(w) && standIn.of === `${symbol}:${buffer.bucket}`) {
        const have = new Set(rec.cols.map(c => Math.floor(c.time / stepMs)));
        rec.cols = [...rec.cols, ...heldColumns(standIn.cols, standIn.step * 1000, stepMs, from, end).filter(c => !have.has(Math.floor(c.time / stepMs)))];
      }
      navCols = buildNavColumns(buffer.columns, rec.cols, from, end, step, buffer.bucket); navKey = rec.complete ? k : ''; navAt = Date.now();
      if (!rec.complete) moreWork = true;
      if (nav.current.pendingCenter) { const lastCol = [...navCols].reverse().find(c => !c.empty && Number.isFinite(c.price)); if (lastCol) { view.current.center = lastCol.price; nav.current.pendingCenter = false; } }
      return navCols;
    };
    // The columns on screen: the whole window joined into slots of at least one pixel.
    const windowColumns = (HW: number): readonly Column[] => {
      const w = controls.current.windowMin, step = slotSeconds(w, HW, navOn() || (w > 60 && recordedOn()) ? navStep(w) : 1), raw = rawColumns();
      stepMsCur = step * 1000; logicalN = windowSlotCount(w, step);
      const last = raw.at(-1)?.time, now = Date.now();
      const end = navOn() ? (nav.current.end ?? now) - 1 : last !== undefined && (demo || now - last < 3000) ? last : now;
      return grid.build(raw, Math.floor(end / stepMsCur), logicalN, stepMsCur, buffer.bucket);
    };
    // The "History" line describes the recorded part of the time on screen, also back in time; a drag updates it now and then.
    const describe = (cols: readonly Column[]) => {
      if (Date.now() - rangeAt < 400) return;
      let a = Infinity, b = -Infinity, n = 0;
      for (const c of cols) if (c.recorded) { a = Math.min(a, c.time); b = Math.max(b, c.time); n++; }
      const rk = n ? `${a}:${b}:${n}` : '-';
      if (rk !== lastRangeKey) { lastRangeKey = rk; rangeAt = Date.now(); setRange(n ? { from: a, to: b, count: n } : null); }
    };
    const rawColumns = (): readonly Column[] => {
      const w = controls.current.windowMin;
      if (navOn() || (w > 60 && recordedOn())) {
        const cols = navColumns();
        const hasRecorded = cols.some(c => c.recorded); if (shown !== hasRecorded) { shown = hasRecorded; setRecordedShown(shown); }
        describe(cols);
        return cols;
      }
      const build = windowSlotCount(w), liveCols = buffer.columns.slice(-(Math.min(w, 60) * 60 + 120));
      const liveOnly = () => { if (shown) { shown = false; setRecordedShown(false); } return liveCols; };
      if (!recordedOn()) return liveOnly();
      // Binance BTCUSDT: fill holes (tab hidden, chart view, other pair) with the recording, visible part only.
      const now = Date.now(), k = `${Math.floor(now / 1000)}:${buffer.bucket}:${build}:${liveCols.at(-1)?.time ?? 0}`;
      if (k === shortKey) return shortCols;
      const fromMs = Math.max(now - w * 60000, now - (build + 2) * 1000);
      decodeCache.beginPass();
      const { cols: rec, complete } = recordedRange(w, fromMs - 10000, now + 1000, { left: DECODE_BUDGET });
      const { cols, filled } = fillGaps(liveCols, rec, fromMs, now);
      describe(rec);
      shortCols = cols; shortKey = complete ? k : '';
      if (!complete) moreWork = true;
      if (shown !== filled > 0) { shown = filled > 0; setRecordedShown(shown); }
      return shortCols;
    };
    const slotOf = (col: Column) => ((Math.floor(col.time / stepMsCur) % OFF_SLOTS) + OFF_SLOTS) % OFF_SLOTS;

    // Trades flow in through the bridge; every trade is aggregated immediately.
    heatTape.open(symbol);
    const onTrade = (tick: { price: number; time?: number; size?: number; side?: 'Buy' | 'Sell'; tradeCount?: number }) => {
      if (!demo && tick.size !== undefined) { buffer.trade(tick.price, tick.size, tick.side, tick.tradeCount); heatTape.push({ t: tick.time ?? Date.now(), price: tick.price, coin: tick.size, notional: tick.price * tick.size, side: tick.side ?? 'Buy' }); }
    };
    // A trade of the second exchange stays at its own price and size; it never moves the price line.
    const onHeld = (exchange: TradeSource, tick: HeldTrade) => {
      if (tick.size === undefined) return;
      const leads = exchange === lead;
      if (leads) { own.at = Date.now(); if (tick.price !== own.price) own.direction = Number.isFinite(own.price) ? Math.sign(tick.price - own.price) : 0; own.price = tick.price; }
      buffer.trade(tick.price, tick.size, tick.side, tick.tradeCount, leads);
      heatTape.push({ t: tick.time, price: tick.price, coin: tick.size, notional: tick.price * tick.size, side: tick.side ?? 'Buy', exchange });
    };
    const dropHold = both ? holdTradeSources(symbol, wanted, onHeld) : null;
    if (!both) bridge.current.heat = onTrade;

    // One snapshot column per second; keep collecting while hidden, marking the gap.
    const timer = setInterval(() => {
      if (demo) { setCollected(buffer.columns.length); dirty = true; return; }
      const dbg = orderBook.debug();
      if (!both && dbg.source !== source) { source = dbg.source; entry = getHeatmapEntry(source as HeatSource, symbol, bridge.current.latest?.price ?? NaN); buffer = entry.buffer;depthSpan=entry.depthSpan;scale=null;view.current.center = NaN; }
      setRecordedAvail(recordedOn());
      // One of two books missing: a gap first, and only when it stays away the other one alone.
      const ready = wanted.filter(inSync), half = ready.length > 0 && ready.length < wanted.length;
      if (half && aloneBook !== ready[0]) aloneSince = Date.now(); // also when the two books swap places
      aloneBook = half ? ready[0] : undefined;
      const alone = half && Date.now() - aloneSince >= ALONE_AFTER_MS, pair = ready.length === 2;
      const leader = alone ? ready[0]! : pair ? 'binance' : lead;
      if (leader !== lead) { lead = leader; own.price = NaN; own.at = 0; }
      const price = both ? priceNow() ?? NaN : bridge.current.latest?.price ?? dbg.bestBid ?? NaN;
      if (!Number.isFinite(price)) return;
      // Keep recording the book while the tab is hidden; only drawing pauses. Mark a gap only when the book is not synced.
      if (both ? alone || pair : dbg.enabled && dbg.state === 'Synced') {
        const shownBook = both ? bookOf(ready[0]!) : orderBook, bids = shownBook.bids.levels, asks = shownBook.asks.levels;
        const wasCalibrated = !dropInsaneCalibration(entry, price, symbol) && entry.calibrated;
        if (!entry.calibrated) calibrateHeatmap(source as HeatSource, symbol, entry, both ? price * MAX_DEPTH_SPAN_RATIO : bookDepthSpan(bids.keys(), asks.keys(), price), specRef.current?.minMove ?? .01);
        if (!entry.calibrated) return;
        refineHeatmapRows(source as HeatSource, symbol, entry, specRef.current?.minMove ?? .01);
        depthSpan = entry.depthSpan;
        if (!wasCalibrated) view.current.center = NaN;
        buffer.sample(Date.now(), bids, asks, price, false, pair ? { bids: secondBook.bids.levels, asks: secondBook.asks.levels } : undefined);
      }
      // Unsynced seconds (resync/reconnect) become marked gaps so the time grid stays continuous;
      // recorded history fills them for BTCUSDT and nothing is invented elsewhere.
      else if (hidden || (dbg.enabled && entry.calibrated)) buffer.markGap(Date.now(), price);
      else return;
      setCollected(buffer.columns.length);
      setRecordedAvail(recordedOn());
      // "Price and trades only" label: shown while backfilled columns are visible.
      const cols = buffer.columns;
      const hasPriceOnly = cols.some(c => c.priceOnly);
      const bookStart = cols.find(c => !c.priceOnly && !c.gap)?.time ?? null;
      const label = hasPriceOnly && bookStart !== null ? bookStart : hasPriceOnly ? -1 : null;
      if (label !== labelRef.current) { labelRef.current = label; setPriceOnlyFrom(label); }
      dirty = true;
    }, COLUMN_MS);
    // Persist all buffers to IndexedDB every 10 seconds.
    const persistTimer = setInterval(()=>{if(!demo)persistHeatmaps();}, 10000);

    const onVisibility = () => { hidden = document.hidden; if (!hidden) dirty = true; };
    document.addEventListener('visibilitychange', onVisibility);
    const resizeObs = new ResizeObserver(() => { dirty = true; schedule(); });
    if (canvas) resizeObs.observe(canvas);

    const priceToY = (price: number, top: number, band: number, H: number) => ((top - price) / band) * H;

    const draw = () => {
      frame = 0;
      if (stopped || hidden || pausedRef.current) return;
      // Phones only draw when something changed (battery); desktop keeps its loop.
      if (!dirty) { if (!mobileRef.current) schedule(); return; }
      dirty = false;
      const dpr = window.devicePixelRatio || 1;
      const cssW = canvas.clientWidth, cssH = canvas.clientHeight;
      if (!cssW || !cssH) { schedule(); return; }
      if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
        canvas.width = Math.round(cssW * dpr); canvas.height = Math.round(cssH * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const c0 = controls.current;
      const cobW = mobileRef.current ? 62 : COB_W, svpW = mobileRef.current ? 46 : SVP_W;
      const ladderW = c0.showLadder ? cobW + (c0.pro.svp ? svpW : 0) : 0;
      const nPanels = c0.showPanels ? (mobileRef.current ? 2 : [c0.pro.cvd, c0.pro.imbalance].filter(Boolean).length) : 0;
      const panelsH = nPanels ? Math.min(Math.round(cssH * .45), c0.pro.panelH) : 0;
      const W = cssW - AXIS_W - ladderW, H = cssH - AXIS_H - panelsH;
      if (layout.H !== H || layout.panelsH !== panelsH || layout.W !== W) setLayoutBox({ H, panelsH, right: cssW - W + 8 });
      // Live views leave room right of "now", where the book as it stands runs on; paused views use the whole width.
      const least = W - Math.round(W * (mobileRef.current ? BOOK_AHEAD_PHONE : BOOK_AHEAD));
      const HW = navOn() ? W : nowAt && c0.windowMin === wheelWindow ? Math.max(1, Math.min(W, Math.round(W * nowAt))) : least, aheadW = W - HW;
      Object.assign(layout, { W, HW, least, H, panelsH, ladderW });
      // Chart, price axis and side columns share the scale's own black, so they read as one ground.
      const cBg = HEAT_LOOK.ground, cText = HEAT_LOOK.text;
      const cMuted = HEAT_LOOK.text, cBorder = HEAT_LOOK.line;
      const cUp = HEAT_LOOK.up, cDown = HEAT_LOOK.down;
      ctx.clearRect(0, 0, cssW, cssH);
      ctx.fillStyle = cBg; ctx.fillRect(0, 0, cssW, cssH);

      const c = controls.current;
      const dbg0 = orderBook.debug();
      moreWork = false;
      const cols = windowColumns(HW);
      const price = fixture ? demoPrice : priceNow() ?? cols.at(-1)?.price ?? NaN;
      // A pair with a recording is one picture: live books are drawn in the recording's rows, with one colour range for both.
      const tall = !demo && (both || recordedPair) ? rowsOfPicture(cols, buffer.bucket, price) : 1, joined = tall > 1;
      // Auto-fit follows the price movement on screen, live or back in time; far walls are a zoom away. A range set by hand keeps
      // its height and moves on only when the price of the time shown leaves it, so going back never ends beside the market.
      if (loadingShown && Date.now() < fitMost) fitUntil = Math.max(fitUntil, Date.now() + 800);
      const extent = priceExtent(cols), fresh = !Number.isFinite(view.current.center) || !(view.current.band > 0), span = depthSpan || buffer.bucket * 150;
      const shownPrice = navOn() ? [...cols].reverse().find(x => !x.empty && !x.gap && Number.isFinite(x.price))?.price ?? NaN : price;
      shownNow = shownPrice;
      if (Number.isFinite(shownPrice)) {
        const area = extent ?? { lo: shownPrice, hi: shownPrice }, fit = () => fitPriceView(area, shownPrice, buffer.bucket, span, joined ? tall * buffer.bucket * FIT_LEAST_ROWS : 0);
        if (fresh) view.current = fit();
        // A stretch still being decoded has only part of its prices; the range waits for the rest.
        else if (moreWork) { /* keep the range */ }
        else if (!hand && c.pro.autoFit) view.current = Date.now() < fitUntil ? fit() : steadyPriceView(view.current, fit(), area, shownPrice);
        else if (!dragging && !pinch && (!hand || hand.follow || (navOn() && !showsMarket(view.current, area, span / 2)))) view.current = followPriceView(view.current, shownPrice);
      }
      const center = view.current.center;
      if (!cols.length || !Number.isFinite(center)) {
        ctx.fillStyle = cMuted; ctx.font = '12px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('Collecting data… 0.0 min', W / 2, H / 2);
        schedule(); return;
      }
      const g = rowGrouping(view.current.band, buffer.bucket, H, c.grouping), bs = buffer.bucket * g;
      const rows = Math.max(8, Math.round(view.current.band / bs));
      const band = rows * bs;
      const top = Math.ceil((center + band / 2)/bs)*bs;
      const N = cols.length;

      const pic = one.same(cols, buffer.bucket, tall);
      // The first row lies just below `top`, so it holds the bucket that ends there.
      const topIdx0 = Math.round(top / buffer.bucket) - 1, stepMs = stepMsCur;
      // Sample a bounded histogram every five seconds, never on animation frames; no range (and no colour) before the first book.
      // Neither the rows on screen nor how many are joined into one matter to it, so a price zoom changes no colour.
      const cutKey = `${c.pro.lowCut}:${c.pro.highCut}:${c.grouping}:${buffer.bucket}:${tall}`, cuts = cutKey !== lastCutKey;
      // Back in time the live picture's range stays, also while only a last piece of the live book is on screen.
      const keep = navOn() && Boolean(scale?.live && scale.joined);
      if ((!keep && scaleDue(scale, Date.now(), Boolean(scale && !scale.joined && cols.some(x => x.recorded)))) || cuts) scale = joined ? oneScale(cuts ? null : scale, pic, buffer.columns, tall, buffer.bucket, c.pro.lowCut, c.pro.highCut, Date.now()) : priceScale(cuts && scale ? { ...scale, books: 0, live: false } : scale, scaleColumns(cols, buffer.columns), c.grouping, c.pro.lowCut, c.pro.highCut, Date.now());
      lastCutKey = cutKey;
      const scaleLo = scale?.lo ?? 0, scaleHi = scale?.hi ?? 1;
      const contrast = c.intensity, lift = scale?.lift ?? 1, drawn = { lift, row: buffer.bucket * (joined ? 1 : c.grouping), usual: scale?.usual ?? 0, liveUsual: scale?.liveUsual ?? 0 };
      // Every row is a clean flat band; with soft rows switched on, thin ones get a glow beside a large order.
      const soft = c.pro.soft && H / rows < SOFT_BELOW_PX;
      const key = `${Boolean(scale)}:${top}:${rows}:${g}:${scaleLo}:${scaleHi}:${contrast}:${lift}:${drawn.usual}:${drawn.liveUsual}:${soft}:${c.pro.lowCut}:${c.pro.highCut}:${c.pro.minRow}:${c.pro.restSec}:${stepMs}:${buffer.bucket}`;
      const rebuild = key !== cacheKey || off.height !== rows;
      if (off.height !== rows) off.height = rows;
      const firstTime = cols[0]?.time ?? 0;
      if (rebuild) { offCtx.clearRect(0, 0, off.width, off.height); paintedTimes.fill(NaN); paintedData.fill(null); paintedKind.fill(0); }
      const colW = HW / Math.max(1, logicalN), x0 = HW - N * colW, firstVis = 0;
      // Order filter (off by default): the picture keeps only what stayed on the book; everything else reads the full columns.
      const rk = `${c.pro.restSec}:${stepMs}:${N}:${firstTime}:${cols.at(-1)?.time ?? 0}:${buffer.bucket}:${navOn()}`;
      if (rk !== restKey || moreWork) { restKey = rk; restCols = rest.apply(pic, c.pro.restSec * 1000, stepMs); }
      // An order that only wavers in size is one even line; hover, walls and the ladder read the sizes themselves.
      const even = steady.apply(c.pro.restSec ? restCols : pic, buffer.bucket), shownCols = joined ? one.join(even, buffer.bucket) : even;
      // Paint only visible columns that are new or changed since the slot was last painted, in batched blits.
      const todo: { slot: number; col: Column }[] = [];
      for (let ci = firstVis; ci < N; ci++) {
        const col = shownCols[ci]; if (!col) continue;
        const slot = slotOf(col), kind = (col.gap ? 1 : 0) | (col.priceOnly ? 2 : 0) | (col.empty ? 4 : 0), data = col.empty ? null : col.dim ?? col.data;
        if (paintedTimes[slot] === col.time && paintedKind[slot] === kind && paintedData[slot] === data) continue;
        paintedTimes[slot] = col.time; paintedKind[slot] = kind; paintedData[slot] = data;
        todo.push({ slot, col });
      }
      paintSlots(offCtx, todo, rows, topIdx0, g, scaleLo, scaleHi, contrast, scale ? c.pro.minRow : Infinity, soft, drawn, joined ? 1 : c.grouping);
      cacheKey = key;
      lastDraw = { cols, pic: shownCols, tall, colW, x0, top, rows, g };
      ctx.imageSmoothingEnabled = false; offCtx.imageSmoothingEnabled = false;
      // Slots are neighbours in the texture too, so the whole history is one or two blits with no seams.
      if (cols[0]) { const s0 = slotOf(cols[0]), a = Math.min(N, OFF_SLOTS - s0); ctx.drawImage(off, s0, 0, a, rows, x0, 0, a * colW, H); if (N > a) ctx.drawImage(off, 0, 0, N - a, rows, x0 + a * colW, 0, (N - a) * colW, H); }
      let bookNow: Column | undefined;
      for (let i = N - 1; i >= 0; i--) { const cc = cols[i]; if (cc && !cc.gap && !cc.empty && !cc.priceOnly && cc.data.length) { bookNow = cc; break; } }
      // Right of "now" the current book runs on until it changes, fading out at the axis.
      if (aheadW && bookNow && (demo || Date.now() - bookNow.time < 30000)) {
        ctx.drawImage(off, slotOf(bookNow), 0, 1, rows, HW, 0, aheadW, H);
        const fade = ctx.createLinearGradient(W - 22, 0, W, 0); fade.addColorStop(0, HEAT_LOOK.fade); fade.addColorStop(1, cBg);
        ctx.fillStyle = fade; ctx.fillRect(W - 22, 0, 22, H);
      }
      // Dashed time grid over the heat, on round clock times, running on past "now".
      const tStart = cols[0]?.time ?? 0, xOf = (t: number) => x0 + (t - tStart) / stepMs * colW;
      const tEnd = tStart + (W - x0) / colW * stepMs, dayTurns = new Date(tStart).toDateString() !== new Date(tEnd).toDateString(), withDate = c.windowMin >= 240 || dayTurns;
      const tickMs = clockStep((withDate ? 104 : 88) / colW * stepMs), zone = new Date(tStart).getTimezoneOffset() * 60000, ticks: number[] = [];
      for (let t = Math.ceil((tStart - zone) / tickMs) * tickMs + zone; t <= tEnd; t += tickMs) ticks.push(t);
      ctx.save(); ctx.setLineDash([3, 4]); ctx.lineWidth = 1; ctx.strokeStyle = HEAT_LOOK.grid;
      for (const t of ticks) { const x = Math.round(xOf(t)) + .5; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
      ctx.restore();
      // Wall lines: large resting orders that persisted, with Held / Pulled / Broken outcomes.
      const xAt = (t: number) => {
        if (!N || t <= (cols[0]?.time ?? 0)) return x0;
        let a = 0, b = N - 1;
        while (a < b) { const m = (a + b + 1) >> 1; if ((cols[m]?.time ?? 0) <= t) a = m; else b = m - 1; }
        return x0 + (a + .5) * colW;
      };
      const wallLabels: { y: number; text: string; color: string; alpha: number; peak: number; /** Back in time, a finished wall says how it ended where it ended. */ end?: { x: number; text: string } }[] = [];
      const ws = navOn() ? { ...c.walls, fadeMs: Infinity } : c.walls, nowT = navOn() ? (cols.at(-1)?.time ?? Date.now()) : Date.now();
      const alertWalls = !demo && !navOn() && (c.alerts.newWall || c.alerts.wallPulled || c.alerts.nearWall);
      if (ws.on || alertWalls) {
        const midIdx = Math.floor((top - band / 2) / buffer.bucket), half = Math.min(600, Math.ceil(band / buffer.bucket));
        const wk = `${JSON.stringify(ws)}:${buffer.bucket}:${navOn()}:${demo}`, tk = `${ws.percentile}:${buffer.bucket}:${c.grouping}`;
        if (wk !== wallKey || Date.now() - wallAt >= 1000) {
          const r = detectWalls(pic, buffer.bucket, midIdx - half, midIdx + half, ws, nowT, { ...drawn, back: navOn(), threshold: tk === wallThrKey ? wallThr : 0 });
          wallThrKey = tk; wallList = r.walls; wallThr = r.threshold; wallKey = wk; wallAt = Date.now();
        }
        ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip();
        for (const w of ws.on ? wallList : []) {
          if (w.start > nowT || (w.status === 'pulled' && !ws.showPulled) || (w.status === 'broken' && !ws.showBroken)) continue;
          const alpha = wallAlpha(w, nowT, ws.fadeMs), full = wallWidth(w.strength, wallThr);
          // Where red means size, the line runs thinner along the top of its row, so the row's own colour is never covered.
          const lw = Math.max(1, full / 2);
          const y = priceToY((Math.floor(w.high / g) + 1) * bs, top, band, H) - lw / 2 - 1;
          if (alpha <= .02 || y < 0 || y > H) continue;
          const xa = Math.max(0, xAt(w.start)), xb = w.endedAt === null ? W : Math.min(W, xAt(w.endedAt));
          const color = w.status === 'broken' ? cMuted : w.side === 'bid' ? cUp : cDown;
          const xe = Math.max(xa + 2, xb);
          // Where the recording didn't reach the order the line is only dotted: seen before and after, not in between.
          const parts: [number, number, boolean][] = []; let at = xa;
          for (const [from, to] of w.unseen ?? []) { const u0 = Math.min(xe, Math.max(at, xAt(from) + colW)), u1 = Math.min(xe, Math.max(u0, xAt(to) - colW)); if (u1 - u0 < 4) continue; parts.push([at, u0, false], [u0, u1, true]); at = u1; }
          parts.push([at, xe, false]);
          for (const [p0, p1, unseen] of parts) {
            if (p1 <= p0) continue;
            const strong = unseen ? alpha * .55 : alpha, wide = unseen ? 1 : lw;
            ctx.setLineDash(unseen ? [1.5, 5] : w.status === 'pulled' ? [5, 4] : []);
            // Dark halo keeps the line readable on top of bright liquidity cells.
            ctx.globalAlpha = strong * .7; ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.lineWidth = wide + 2;
            ctx.beginPath(); ctx.moveTo(p0, y); ctx.lineTo(p1, y); ctx.stroke();
            ctx.globalAlpha = strong; ctx.strokeStyle = color; ctx.lineWidth = wide;
            ctx.beginPath(); ctx.moveTo(p0, y); ctx.lineTo(p1, y); ctx.stroke();
          }
          const size = c.bubbleUnit === 'USDT' ? compact(w.size) : `${bubbleNumber(w.size / w.price)} ${symbol.replace(/USDT$/, '')}`;
          const status = WALL_STATUS_LABEL[w.status], eaten = w.status === 'pulled' || w.status === 'broken' ? wallEaten(w) : null;
          const away = w.status === 'active' && !mobileRef.current && Number.isFinite(price) && price > 0 ? ` · ${(Math.abs(w.price - price) / price * 100).toFixed(2)}% away` : '';
          wallLabels.push({ y, alpha, color, peak: w.strength, ...(navOn() && w.endedAt !== null ? { end: { x: xe, text: `${status || (w.touched ? 'Traded away' : 'Ended')} ${size}` } } : {}), text: `${w.side === 'bid' ? 'Bid' : 'Ask'} wall ${size} · ${wallAge((w.endedAt ?? nowT) - w.start)}${status ? ` · ${status}` : ''}${eatenText(eaten, w.status)}${away}` });
        }
        ctx.restore(); ctx.setLineDash([]);
      }
      // Markers (Pulled / Iceberg / Absorption): processed incrementally once per second, drawn per frame.
      const pr = c.pro, anyMarker = pr.pulled || pr.iceberg || pr.absorption;
      markerHits = [];
      const want = { ...pr, iceberg: pr.iceberg || (!demo && c.alerts.iceberg), absorption: pr.absorption || (!demo && c.alerts.absorption) };
      if (anyMarker || want.iceberg || want.absorption) {
        const mk = `${buffer.bucket}:${c.windowMin}:${navOn()}:${want.pulled}:${want.iceberg}:${want.absorption}:${stepMs}`;
        if (mk !== markerKey || (cols.at(-1)?.time ?? 0) < markerEngine.processedTo) { markerEngine.reset(); markerKey = mk; markerAt = 0; }
        if (Date.now() - markerAt >= 1000) {
          markerAt = Date.now();
          const midIdx = Math.floor((top - band / 2) / buffer.bucket), half = Math.min(600, Math.ceil(band / buffer.bucket));
          const thr = ws.on || alertWalls ? wallThr : wallThreshold(pic, midIdx - half, midIdx + half, 1, drawn);
          markerEngine.process(navOn() ? pic : pic.slice(0, -1), buffer.bucket, thr, want, stepMs, drawn); // the slot still filling waits
        }
        ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip(); ctx.font = 'bold 9px sans-serif'; ctx.textAlign = 'center';
        const t0 = cols[0]?.time ?? 0, t1 = cols.at(-1)?.time ?? 0;
        for (const m of markerEngine.markers) {
          if (m.time < t0 || m.time > t1 || !pr[m.kind]) continue;
          const x = xAt(m.time), y = priceToY(m.price, top, band, H);
          if (y < -6 || y > H + 6 || x < 0) continue;
          markerHits.push({ x, y, m });
          ctx.globalAlpha = .95; ctx.lineWidth = 1; ctx.strokeStyle = cBg;
          if (m.kind === 'pulled') { ctx.fillStyle = cMuted; ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.fillStyle = cBg; ctx.fillText('P', x, y + 3); }
          else if (m.kind === 'iceberg') { ctx.fillStyle = cText; ctx.beginPath(); ctx.moveTo(x, y - 6); ctx.lineTo(x + 6, y); ctx.lineTo(x, y + 6); ctx.lineTo(x - 6, y); ctx.closePath(); ctx.fill(); ctx.stroke(); }
          else { const up = m.side === 'sell'; ctx.fillStyle = up ? cUp : cDown; ctx.beginPath(); if (up) { ctx.moveTo(x, y - 6); ctx.lineTo(x + 6, y + 5); ctx.lineTo(x - 6, y + 5); } else { ctx.moveTo(x, y + 6); ctx.lineTo(x + 6, y - 5); ctx.lineTo(x - 6, y - 5); } ctx.closePath(); ctx.fill(); ctx.stroke(); }
        }
        ctx.restore();
      }
      canvas.dataset['markers'] = markerHits.map(h => h.m.kind[0]).join('');
      // Alerts (live only): once per wall/marker key every 5 minutes, toast plus optional browser notification.
      const al = c.alerts;
      if (!demo && !navOn() && (al.newWall || al.wallPulled || al.nearWall || al.iceberg || al.absorption) && Date.now() - mountedAt > 3000) {
        const fire = (key: string, text: string) => {
          if (!gate.allow(key, Date.now())) return;
          toast(text, { description: 'Heatmap alert · context, not a signal' });
          try { if (al.browser && typeof Notification !== 'undefined' && Notification.permission === 'granted') new Notification('DepthLens', { body: text }); } catch { /* notifications unavailable */ }
          canvas.dataset['alerts'] = String(Number(canvas.dataset['alerts'] ?? 0) + 1);
        };
        const fmt = (p: number) => specRef.current ? formatPrice(p, specRef.current) : p.toFixed(2);
        for (const w of wallList) {
          const side = w.side === 'bid' ? 'Bid' : 'Ask';
          if (al.newWall && w.status === 'active' && w.size >= al.wallSize && w.start >= mountedAt - 300000) fire(`wall:${w.index}`, `New ${side.toLowerCase()} wall ${compact(w.size)} at ${fmt(w.price)}`);
          if (al.wallPulled && w.status === 'pulled' && (w.endedAt ?? 0) >= mountedAt) fire(`pulled:${w.index}`, `${side} wall pulled at ${fmt(w.price)} (${compact(w.peak)})`);
          if (al.nearWall && w.status === 'active' && Number.isFinite(price) && Math.abs(price - w.price) / price * 100 <= al.nearPct) fire(`near:${w.index}`, `Price within ${al.nearPct}% of ${side.toLowerCase()} wall ${compact(w.size)} at ${fmt(w.price)}`);
        }
        for (const m of markerEngine.markers) {
          if (m.time <= alertMarkerAt) continue;
          if (m.kind === 'iceberg' && al.iceberg) fire(`iceberg:${m.index}`, `Possible iceberg at ${fmt(m.price)} · refilled ≈ ${compact(m.hidden ?? 0)} USDT`);
          if (m.kind === 'absorption' && al.absorption) fire(`absorption:${m.index}`, `Absorption at ${fmt(m.price)} · buy ${compact(m.buy ?? 0)} / sell ${compact(m.sell ?? 0)}`);
        }
        alertMarkerAt = markerEngine.markers.at(-1)?.time ?? alertMarkerAt;
      }
      Object.assign(canvas.dataset, { walls: String(wallLabels.length), wallStatuses: wallLabels.map(l => l.text.split(' · ')[2]?.replace(/^[\d.]+% away$/, 'Active') ?? 'Active').join(',') });
      const axis = timeView();
      Object.assign(canvas.dataset, { time: `${axis.span.toFixed(2)}:${(axis.now / W).toFixed(4)}`, rows: String(rows), bucket: String(buffer.bucket), depthSpan: String(depthSpan), columnWidth: String(colW), demo: String(demo), normalizationAt: String(scale?.at ?? 0), scale: scale ? `${Math.round(scaleLo)}:${Math.round(scaleHi)}` : '' });
      // The candles keep the time the trader picked, whatever part of the day is on screen; volume bars go with them.
      const barSec = heatCandleSeconds(c.pro.candleSec, colW, stepMs), candleSec = c.pro.candles ? barSec : 0;
      if (barSec !== drawnSecRef) { drawnSecRef = barSec; setDrawnSec(barSec); }
      ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip();
      // Traded volume along the bottom edge: green when buyers led, red when sellers led.
      if (c.pro.volume) {
        const vols = volumeBars(cols, 0, barSec), most = vols.reduce((m, v) => Math.max(m, v.total), 0), tall = Math.max(24, H * .08);
        ctx.globalAlpha = .86;
        for (const v of vols) { if (!v.total) continue; const h = Math.max(1, v.total / most * tall), x = x0 + v.first * colW, w = (v.last - v.first + 1) * colW; ctx.fillStyle = v.buy * 2 >= v.total ? cUp : cDown; ctx.fillRect(x, H - h, Math.max(1, w - .5), h); }
        ctx.globalAlpha = 1;
      }
      // Where no order book was saved the ground is striped and says so, so an empty stretch never reads as a broken picture.
      const known = cols.findIndex(x => !x.empty), missing = recordedOn() ? bookGaps(cols) : known > 2 ? [{ from: 0, to: known }] : [];
      for (const m of missing) {
        const a = Math.max(0, x0 + m.from * colW), b = x0 + m.to * colW; if (b - a < 8) continue;
        drawNoData(ctx, a, 0, b - a, H);
        const first = recordedOldestMs(Date.now(), symbol), before = (cols[m.to - 1]?.time ?? 0) <= first + 60000;
        const lines = !recordedOn() ? ['Nothing saved before this'] : before ? ['Recording had not started yet', `It begins ${stamp(first)}`] : navPending.size > 0 || moreWork ? ['Loading history…'] : ['Nothing recorded here'];
        ctx.font = '12px sans-serif'; ctx.textAlign = 'center';
        const wide = Math.max(...lines.map(l => ctx.measureText(l).width)) + 16; if (b - a < wide + 8) continue;
        const cx = (a + b) / 2, cy = H / 2; ctx.fillStyle = cBg; ctx.fillRect(cx - wide / 2, cy - 14, wide, lines.length * 17 + 8);
        ctx.fillStyle = cText; lines.forEach((l, i) => ctx.fillText(l, cx, cy + 4 + i * 17));
      }
      // Trade path: every price in order, green up and red down; without candles a light line runs over it.
      const pathTo = (paint: (x: number, y: number, p: number, prev: { x: number; y: number; p: number } | null) => void, realOnly: boolean) => {
        let prev: { x: number; y: number; p: number } | null = null;
        for (let ci = 0; ci < N; ci++) {
          const col = cols[ci]; if (!col) continue;
          if (col.gap) { prev = null; continue; }
          if (col.empty || !Number.isFinite(col.price) || (realOnly && col.priceOnly && !col.trades.size)) { if (prev && (ci * colW + x0 - prev.x) * stepMs / colW > 30000) prev = null; continue; } // quiet seconds are bridged, long silence is not
          const path = col.pricePath?.length ? col.pricePath : [col.price];
          for (let pi = 0; pi < path.length; pi++) { const p = path[pi]; if (p === undefined || !Number.isFinite(p)) continue; const x = x0 + (ci + (pi + .5) / path.length) * colW, y = priceToY(p, top, band, H); paint(x, y, p, prev); prev = { x, y, p }; }
        }
      };
      ctx.lineWidth = candleSec ? 3 : 2; ctx.lineJoin = 'round';
      for (const up of [true, false]) { ctx.beginPath(); ctx.strokeStyle = up ? cUp : cDown; let dir = true; pathTo((x, y, p, prev) => { if (!prev) return; if (p !== prev.p) dir = p > prev.p; if (dir === up) { ctx.moveTo(prev.x, prev.y); ctx.lineTo(x, y); } }, candleSec > 0); ctx.stroke(); }
      if (!candleSec) { ctx.beginPath(); pathTo((x, y, _p, prev) => { if (prev) ctx.lineTo(x, y); else ctx.moveTo(x, y); }, false); ctx.lineWidth = 1; ctx.strokeStyle = cText; ctx.stroke(); }
      // Trade spheres: neighbours in time and price are one sphere, its area follows their volume.
      bubbleHits = [];
      if (c.bubblesOn) {
        const maxR = mobileRef.current ? SPHERE_MAX_R * .72 : SPHERE_MAX_R, list: SphereTrade[] = [], slot0 = Math.floor(tStart / stepMs);
        cols.forEach((col, i) => { if (!col.gap) for (const [k, t] of col.trades) list.push({ slot: slot0 + i, price: t.price ?? (k + .5) * buffer.bucket, trade: t }); });
        const joined = joinSpheres(list, SPHERE_CELL_PX / colW, Math.max(bs, SPHERE_CELL_PX / H * band));
        const ref = Math.max(sphereReference(joined.map(b => b.notional)), c.minBubble * 12.5), sk = `${rows}:${g}:${buffer.bucket}`;
        if (sk !== sphereKey || !(sphereRef > 0) || ref > sphereRef * 1.15 || ref < sphereRef * .8) { sphereRef = ref; sphereKey = sk; }
        for (const b of gatherSpheres(joined, sphereRef, colW, H / band, maxR)) {
          if (b.notional < c.minBubble) continue;
          const radius = sphereRadius(b.notional, sphereRef, maxR) * c.pro.bubbleScale; if (!radius) continue; // the trader's size changes the drawing only: same spheres, same volumes
          const x = x0 + (b.slot - slot0 + .5) * colW, y = priceToY(b.price, top, band, H);
          if (x < -radius || y < -radius || y > H + radius) continue;
          bubbleHits.push({ x, y, radius, price: b.price, time: b.slot * stepMs, trade: b.trade });
        }
        bubbleHits = capBubbles(bubbleHits).sort((m, n) => n.radius - m.radius);
        for (const b of bubbleHits) drawSphere(ctx, b.x, b.y, b.radius, b.trade.buy >= b.trade.sell);
      }
      // Candles last, on top of heat and spheres.
      let candleCount = 0;
      const hideAfter = replayRef.current.on ? tStart + N * stepMs : Infinity;
      if (candleSec) for (const raw of heatCandles(cols, 0, candleSec)) {
        const k = trueCandle(raw, klines?.get(lead, candleSec, raw.start) ?? null, candleSec, cols[raw.last]?.time ?? 0, hideAfter);
        const wide = candleSec * 1000 / stepMs * colW, cx = candleCentre(x0 + (k.start - tStart) / stepMs * colW, wide, HW);
        if (Number.isNaN(k.open) || cx < -wide || cx > W) continue;
        drawCandle(ctx, cx, wide, priceToY(k.open, top, band, H), priceToY(k.high, top, band, H), priceToY(k.low, top, band, H), priceToY(k.close, top, band, H));
        candleCount++;
      }
      ctx.restore();
      Object.assign(canvas.dataset, { candles: String(candleCount), candleSec: String(candleSec), bubbles: String(bubbleHits.length), largeBubbles: String(bubbleHits.filter(dot => dot.radius >= SPHERE_MAX_R / 2).length) });

      if (navOn() && Date.now() - tapeAt >= 500) {
        tapeAt = Date.now(); const out: NonNullable<typeof tapeReplay.current> = [];
        for (let i = N - 1; i >= 0 && out.length < 150; i--) { const col = cols[i]; if (!col) continue;
          for (const [k, t] of col.trades) { const p2 = t.price ?? (k + .5) * buffer.bucket; if (t.buy > 0) out.push({ t: col.time, price: p2, notional: t.buy, coin: t.buyCoin ?? t.buy / p2, side: 'Buy' }); if (t.sell > 0) out.push({ t: col.time, price: p2, notional: t.sell, coin: t.sellCoin ?? t.sell / p2, side: 'Sell' }); } }
        tapeReplay.current = out;
      } else if (!navOn()) tapeReplay.current = null;
      // Wall labels at the right edge of the plot; the biggest walls win when labels would overlap.
      if (wallLabels.length) {
        ctx.save(); ctx.font = '10px sans-serif'; ctx.textAlign = 'right';
        const used: number[] = [];
        const tags: { x: number; y: number; w: number }[] = [], bySize = [...wallLabels].sort((a, b) => b.peak - a.peak);
        for (const l of bySize) {
          if (l.end) continue;
          // Stack nearby labels with 14px clearance instead of hiding them; skip only when no free slot fits.
          let ly = Math.min(H - 4, Math.max(10, l.y - 3));
          for (let k = 0; k < 8 && used.some(u => Math.abs(u - ly) < 14); k++) { const hit = used.find(u => Math.abs(u - ly) < 14)!; ly = l.y >= hit ? hit + 14 : hit - 14; }
          if (ly < 10 || ly > H - 4 || used.some(u => Math.abs(u - ly) < 14)) continue;
          used.push(ly);
          const tw = ctx.measureText(l.text).width;
          ctx.globalAlpha = .88; ctx.fillStyle = cBg; ctx.fillRect(W - tw - 9, ly - 10, tw + 8, 14);
          ctx.globalAlpha = Math.max(.7, l.alpha); ctx.fillStyle = l.color; ctx.fillText(l.text, W - 5, ly);
          tags.push({ x: W - tw - 9, y: ly, w: tw + 9 });
        }
        // Finished walls back in time: a small word where the line ends; the largest first, and none over another.
        ctx.font = '9px sans-serif'; ctx.textAlign = 'left';
        for (const l of bySize) {
          if (!l.end) continue;
          const tw = ctx.measureText(l.end.text).width + 6, x = l.end.x + 3, y = Math.min(H - 4, Math.max(10, l.y + 4));
          if (x + tw > W || x < 0 || (x < 145 && y < 60) || tags.some(q => x < q.x + q.w + 3 && q.x < x + tw + 3 && Math.abs(q.y - y) < 13)) continue;
          tags.push({ x, y, w: tw });
          ctx.globalAlpha = .8; ctx.fillStyle = cBg; ctx.fillRect(x, y - 9, tw, 12);
          ctx.globalAlpha = .95; ctx.fillStyle = l.color; ctx.fillText(l.end.text, x + 3, y);
        }
        ctx.restore();
      }

      // Best bid / ask thin lines.
      const dbg = bookOf(lead).debug();
      if (aheadW) {
        ctx.save(); ctx.lineWidth = 2; ctx.setLineDash([16, 12]);
        for (const [p, color] of [[dbg.bestAsk, cDown], [dbg.bestBid, cUp]] as const) { if (demo || p === null || (both && dbg.source !== lead)) continue; const y = Math.round(priceToY(p, top, band, H) + (color === cDown ? -1.5 : 1.5)); if (y < 0 || y > H) continue; ctx.strokeStyle = color; ctx.beginPath(); ctx.moveTo(HW + 6, y); ctx.lineTo(W - 10, y); ctx.stroke(); }
        ctx.restore();
        ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fillRect(Math.round(HW) - .5, 0, 1.5, H); // now
      }

      // Axes.
      ctx.strokeStyle = cBorder; ctx.beginPath(); ctx.moveTo(W + 0.5, 0); ctx.lineTo(W + 0.5, H + panelsH); ctx.moveTo(0, H + 0.5); ctx.lineTo(W, H + 0.5); ctx.moveTo(0, H + panelsH + 0.5); ctx.lineTo(W, H + panelsH + 0.5); ctx.stroke();
      const axisFont = `${mobileRef.current ? 11 : 13}px ui-monospace, "Roboto Mono", Menlo, monospace`;
      ctx.font = axisFont; ctx.fillStyle = cMuted;
      const step = niceStep(band / Math.max(4, H / 38)), whole = step >= 1; // whole-number steps need no decimals
      ctx.textAlign = 'left';
      for (let p = Math.ceil((top - band) / step) * step; p <= top; p += step) {
        const y = priceToY(p, top, band, H);
        if (y < 4 || y > H - 4 || Math.abs(y - priceToY(price, top, band, H)) < 17) continue;
        ctx.fillText(whole ? Math.round(p).toLocaleString('en-US') : specRef.current ? formatPrice(p, specRef.current) : p.toFixed(2), W + 7, y + 4.5);
        ctx.strokeStyle = cBorder; ctx.beginPath(); ctx.moveTo(W, y); ctx.lineTo(W + 4, y); ctx.stroke();
      }
      ctx.textAlign = 'center';
      ctx.font = mobileRef.current ? axisFont : '12px ui-monospace, "Roboto Mono", Menlo, monospace';
      const fromT = cols[0]?.time ?? firstTime, toT = cols.at(-1)?.time ?? firstTime;
      for (const t of ticks) {
        const x = xOf(t); if (x < 18 || x > W - 14) continue;
        const d = new Date(t); ctx.fillText(withDate ? stamp(t) : `${pad2(d.getHours())}:${pad2(d.getMinutes())}${tickMs < 60000 ? `:${pad2(d.getSeconds())}` : ''}`, x, H + panelsH + 17);
      }
      // Visible range with date and time (DOM text, updated only when it changes).
      const rangeText = `${stamp(fromT)} – ${navOn() ? stamp(toT) : `${stamp(toT)} · live`}`;
      if (rangeText !== lastRange && rangeRef.current) { rangeRef.current.textContent = rangeText; lastRange = rangeText; }
      // Price tag on the right axis, green/red by direction.
      if (Number.isFinite(price)) {
        const y = Math.min(H - 8, Math.max(8, priceToY(price, top, band, H)));
        const up = (latest()?.direction ?? 0) >= 0;
        ctx.font = axisFont; ctx.textAlign = 'left'; ctx.lineWidth = 1.5;
        ctx.fillStyle = cBg; ctx.fillRect(W + 1, y - 10, AXIS_W - 2, 20); ctx.strokeStyle = up ? cUp : cDown; ctx.strokeRect(W + 1.75, y - 9.25, AXIS_W - 3.5, 18.5);
        ctx.fillStyle = cText; ctx.fillText(specRef.current ? formatPrice(price, specRef.current) : String(price), W + 7, y + 4.5);
      }

      // Color legend (top-left of the plot, clear of the volume bars).
      ctx.font = '10px sans-serif';
      const lw = 120, lh = 6, lx = 12, ly = mobileRef.current && recordedOn() ? 44 : 38;
      // Dark plate: the size labels stay readable on any colour scheme.
      ctx.globalAlpha = .75; ctx.fillStyle = cBg; ctx.fillRect(lx - 5, ly - 15, lw + 10, lh + 19); ctx.globalAlpha = 1;
      const held = heldPos(drawn.liveUsual);
      for (let i = 0; i < lw; i++) { const [r, gg, bb] = heatColor(held(i / (lw - 1)), contrast); ctx.fillStyle = `rgb(${r},${gg},${bb})`; ctx.fillRect(lx + i, ly, 1, lh); }
      ctx.fillStyle = cMuted; ctx.textAlign = 'left';
      if (scale) { ctx.fillText(compact(scaleLo), lx, ly - 3); ctx.textAlign = 'right'; ctx.fillText(`${compact(scaleHi)} USDT`, lx + lw, ly - 3); }

      // ---- Right side: price-aligned order book ladder (COB) and session volume profile (SVP) ----
      if (ladderW) {
        // Thin heat rows are added up into rows tall enough for a number each.
        const mono = 'ui-monospace, "Roboto Mono", Menlo, monospace', per = Math.max(1, Math.ceil(15 / (H / rows))), n = Math.ceil(rows / per), rowH = H / rows * per;
        const lx0 = W + AXIS_W, topIdx = Math.round(top / buffer.bucket) - 1;
        ctx.fillStyle = cBg; ctx.fillRect(lx0, 0, ladderW, H + panelsH);
        ctx.strokeStyle = cBorder; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(lx0 + .5, 0); ctx.lineTo(lx0 + .5, H + panelsH); ctx.stroke();
        const book = bookNow, ref = book && Number.isFinite(book.price) ? book.price : price, pIdx = buffer.index(ref);
        // A saved book has one size per saved row: zoomed in closer than that it gets one bar and one number, not the same number again and again.
        const saved = book?.rowStep ? Math.round(book.rowStep / buffer.bucket) : 0, tall = saved > per * g, first = Math.floor(topIdx / saved), px = H / rows / g;
        const nb = tall ? Math.floor(topIdx / saved) - Math.floor((topIdx - rows * g + 1) / saved) + 1 : n;
        const barY = (r: number) => tall ? (topIdx - (first - r) * saved - saved + 1) * px : r * rowH, barH = tall ? saved * px : rowH;
        const from = tall ? topIdx - (first * saved + saved - 1) : 0, to = tall ? topIdx - (first - nb + 1) * saved + 1 : rows * g;
        const asks = new Array<number>(nb).fill(0), bids = new Array<number>(nb).fill(0); let vmax = 0;
        if (book) for (let r = from; r < to; r++) { const idx = topIdx - r, v = buffer.cell(book, idx), k = tall ? first - Math.floor(idx / saved) : Math.floor(r / g / per); if (v > 0) { if (idx > pIdx || (idx === pIdx && ref < (pIdx + .5) * buffer.bucket)) asks[k]! += v; else bids[k]! += v; } }
        for (let r = 0; r < nb; r++) vmax = Math.max(vmax, asks[r]! + bids[r]!);
        ctx.save(); ctx.beginPath(); ctx.rect(lx0, 0, ladderW, H); ctx.clip();
        ctx.font = `${Math.min(12, rowH - 3)}px ${mono}`; ctx.textAlign = 'left';
        for (let r = 0; r < nb && vmax > 0; r++) {
          const a = asks[r]!, b = bids[r]!, v = a + b, y = barY(r); if (!(v > 0)) continue;
          const len = Math.max(2, (cobW - 4) * v / vmax), la = len * a / v;
          ctx.fillStyle = cDown; ctx.fillRect(lx0 + 1, y, la, tall ? barH - 1 : barH + .5); ctx.fillStyle = cUp; ctx.fillRect(lx0 + 1 + la, y, len - la, tall ? barH - 1 : barH + .5);
          ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillText(compact(v), lx0 + 5, y + barH / 2 + 5); ctx.fillStyle = cText; ctx.fillText(compact(v), lx0 + 4, y + barH / 2 + 4);
        }
        canvas.dataset['ladderRows'] = String(n); canvas.dataset['ladderRowH'] = rowH.toFixed(3);
        if (c.pro.svp) {
          const sx0 = lx0 + cobW;
          if (Date.now() - profileAt >= 1000) {
            profileAt = Date.now();
            const pool = (cols.at(-1)?.time ?? 0) - (cols[0]?.time ?? 0) > (buffer.columns.at(-1)?.time ?? 0) - (buffer.columns[0]?.time ?? 0) ? cols : buffer.columns;
            profile = sessionProfile(pool, buffer.bucket, navOn() ? (cols.at(-1)?.time ?? Date.now()) : Date.now());
          }
          // Bars use the fine rows, so the profile keeps its shape; numbers add up the same rows as the book beside it.
          const fine = new Array<number>(rows).fill(0), buy = new Array<number>(rows).fill(0), sums = new Array<number>(n).fill(0);
          for (const [k, v] of profile.bins) { const r = Math.floor((topIdx - k) / g); if (r >= 0 && r < rows) { fine[r]! += v; buy[r]! += profile.buys.get(k) ?? 0; sums[Math.floor(r / per)]! += v; } }
          const pmax = Math.max(1, ...fine), fh = H / rows;
          ctx.strokeStyle = cBorder; ctx.beginPath(); ctx.moveTo(sx0 + .5, 0); ctx.lineTo(sx0 + .5, H); ctx.stroke();
          for (let r = 0; r < rows; r++) {
            const v = fine[r]!; if (!(v > 0)) continue;
            const len = Math.max(1, (svpW - 6) * v / pmax), ls = len * (1 - buy[r]! / v);
            ctx.fillStyle = cDown; ctx.fillRect(sx0 + 2, r * fh, ls, fh + .5); ctx.fillStyle = cUp; ctx.fillRect(sx0 + 2 + ls, r * fh, len - ls, fh + .5);
          }
          for (let r = 0; r < n; r++) if (sums[r]! > 0) { const text = compact(sums[r]!), y = r * rowH + rowH / 2; ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillText(text, sx0 + 6, y + 5); ctx.fillStyle = cText; ctx.fillText(text, sx0 + 5, y + 4); }
          canvas.dataset['poc'] = profile.poc === null ? '' : String((profile.poc + .5) * buffer.bucket);
        }
        ctx.restore();
        ctx.font = '11px sans-serif'; ctx.textAlign = 'left'; ctx.fillStyle = cMuted;
        ctx.fillText(navOn() ? 'COB @ view' : 'COB', lx0 + 4, H + panelsH + 17);
        if (c.pro.svp) ctx.fillText(profile.from !== null && !mobileRef.current ? `SVP from ${pad2(new Date(profile.from).getHours())}:${pad2(new Date(profile.from).getMinutes())}` : 'SVP', lx0 + cobW + 4, H + panelsH + 17);
      }

      // ---- Lower panels sharing the heatmap time axis: Volume, CVD, Order book imbalance ----
      if (panelsH) {
        const pr2 = c.pro, list = (mobileRef.current ? ['cvd', 'imbalance'] : (['cvd', 'imbalance'] as const).filter(k => pr2[k])) as ('cvd' | 'imbalance')[];
        const fk = `${N}:${cols[0]?.time}:${cols.at(-1)?.time}:${pr2.imbPct}:${pr2.cvdSession}`;
        // Flows cover only the built columns and refresh at most four times per second; drawing looks them up by time.
        if (fk !== flowsKey) {
          if (Date.now() - flowsAt >= 250 || !flows.length) { flows = columnFlows(cols, buffer.bucket, pr2.imbPct, pr2.cvdSession); flowAt = new Map(flows.map(f => [f.time, f])); flowsKey = fk; flowsAt = Date.now(); }
          else moreWork = true;
        }
        const flowOf = (i: number) => { const col = cols[i]; return col && !col.empty ? flowAt.get(col.time) : undefined; };
        const ph = panelsH / list.length, first = Math.max(0, Math.floor(-x0 / colW));
        ctx.fillStyle = cBg; ctx.fillRect(0, H + 1, W + AXIS_W, panelsH - 1);
        list.forEach((kind, pi) => {
          const py0 = H + pi * ph, pTop = py0 + 12, pH = ph - 16;
          ctx.strokeStyle = cBorder; ctx.beginPath(); ctx.moveTo(0, py0 + .5); ctx.lineTo(W + AXIS_W, py0 + .5); ctx.stroke();
          ctx.save(); ctx.beginPath(); ctx.rect(0, py0, W, ph); ctx.clip();
          let label = '', valueText = '';
          {
            const get = (f: ColumnFlow) => kind === 'cvd' ? f.cvd : f.imbalance;
            let lo = kind === 'imbalance' ? -1 : Infinity, hi = kind === 'imbalance' ? 1 : -Infinity;
            if (kind === 'cvd') for (let i = first; i < N; i++) { const f = flowOf(i); if (f && !f.empty) { lo = Math.min(lo, f.cvd); hi = Math.max(hi, f.cvd); } }
            if (!(hi > lo)) { lo = Math.min(lo, 0) - 1; hi = Math.max(hi, 0) + 1; }
            const yOf = (v: number) => pTop + pH - (v - lo) / (hi - lo) * pH;
            if (lo < 0 && hi > 0) { ctx.strokeStyle = cBorder; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(0, yOf(0)); ctx.lineTo(W, yOf(0)); ctx.stroke(); ctx.setLineDash([]); }
            ctx.beginPath(); let on = false, last: number | null = null;
            for (let i = first; i < N; i++) { const f = flowOf(i); const v = f && !f.empty ? get(f) : null;
              if (v === null || v === undefined) { on = false; continue; }
              const x = x0 + (i + .5) * colW, y = yOf(v); if (on) ctx.lineTo(x, y); else ctx.moveTo(x, y); on = true; last = v; }
            ctx.lineWidth = 1.25; ctx.strokeStyle = kind === 'cvd' ? cText : (last ?? 0) >= 0 ? cUp : cDown; ctx.stroke();
            label = kind === 'cvd' ? `CVD${pr2.cvdSession ? ' (resets 00:00 UTC)' : ''}` : `Imbalance ±${pr2.imbPct}%`;
            valueText = last === null ? '—' : kind === 'cvd' ? `${last < 0 ? '−' : ''}${compact(Math.abs(last))}` : last.toFixed(2);
          }
          ctx.restore();
          ctx.font = '9px sans-serif'; ctx.textAlign = 'left'; ctx.fillStyle = cMuted; ctx.fillText(label, 6, py0 + 10);
          ctx.fillText(valueText, W + 6, py0 + 10);
        });
        canvas.dataset['panels'] = list.join(',');
      }

      if (!bookNow && !navOn()) {
        ctx.fillStyle = cMuted; ctx.font = '12px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('Collecting the order book…', HW / 2, 18);
      }
      // Unfinished decoding continues on the next frame instead of blocking this one.
      if (moreWork) dirty = true;
      if (!mobileRef.current || moreWork) schedule();
    };
    const schedule = () => { if (!frame && !stopped) frame = requestAnimationFrame(draw); };
    // Redraw at least once per second (new column) and on every control change.
    let pulses = 0;
    // Phones redraw every 2 seconds to save battery; collection stays at one column per second.
    const pulse = setInterval(() => { if (mobileRef.current && ++pulses % 2) return; dirty = true; schedule(); }, COLUMN_MS);
    centerRef.current = () => { view.current = { center: NaN, band: 0 }; hand = null; dirty = true; schedule(); };
    recordedChanged.current = () => { decodeCache.clear(); readAgain.clear(); renew(); };
    const dropRecorder = subscribeRecorder(renew); // a reading that was left alone for a while may be asked again
    resetViewRef.current = () => {
      hand = null; view.current = { center: NaN, band: 0 };
      nav.current = { end: null, pendingCenter: false }; navKey = ''; shortKey = '';
      setLive(true); dirty = true; schedule();
    };
    redrawRef.current = () => { dirty = true; schedule(); };
    schedule();

    const goTo = (end: number) => { if (hand) hand = { follow: true }; nav.current.end = clampEnd(end); nav.current.pendingCenter = true; navKey = ''; setLive(false); dirty = true; schedule(); };
    const goLive = () => {
      nav.current.end = null; nav.current.pendingCenter = false; navKey = ''; nowAt = 0; setLive(true);
      const p = fixture ? demoPrice : priceNow();
      if (hand) hand = { follow: true }; else if (p !== undefined && Number.isFinite(p)) view.current.center = p;
      dirty = true; schedule();
    };
    navApi.current = { goTo, goLive };
    // Replay: moves the paused view end forward in time; every layer reads the same columns, so all stay in sync.
    const replayTimer = setInterval(() => {
      const r = replayRef.current;
      if (!r.on || !r.playing) return;
      const { t, done } = replayAdvance(r.t, 100, r.speed, Date.now() - 1000);
      r.t = t; nav.current.end = t; dirty = true; schedule();
      if (done) { r.playing = false; }
    }, 100);
    replayApi.current = {
      start: (t0: number) => { const r = replayRef.current; r.on = true; r.playing = true; r.start = clampEnd(t0); r.t = r.start; heatTape.clear(); goTo(r.start); nav.current.end = r.start; },
      exit: () => { const r = replayRef.current; r.on = false; r.playing = false; tapeReplay.current = null; goLive(); },
    };
    const longest = () => recordedOn() ? farthestWindow(Date.now(), symbol, ZOOM_MAX_RECORDED) : ZOOM_MAX_RECORDED;
    /** The time axis as it stands: minutes across the whole plot, and where the present is (past the right edge: back in time). */
    const timeView = (): TimeView => {
      const { W, least } = layout, m = controls.current.windowMin;
      if (nav.current.end !== null) return { span: m, now: W + (Date.now() - nav.current.end) / (m * 60000) * W };
      const now = nowAt && m === wheelWindow ? nowAt * W : least;
      return { span: m * W / now, now };
    };
    /** Shows that time axis: live while the present is in the picture, back in time once it has left it on the right. */
    const showTime = (v: TimeView) => {
      const { W } = layout, now = Date.now(), replaying = replayRef.current.on;
      if (v.now <= W && !replaying) {
        if (navOn()) { nav.current.end = null; nav.current.pendingCenter = false; navKey = ''; }
        nowAt = v.now / W; setLive(true);
      } else {
        // Back as far as a part of the picture still has data: before the recording began there is nothing to show.
        const first = Math.min(nav.current.end ?? now, earliestEnd(oldestMs(), v.span * 60000, now));
        nowAt = 0; nav.current.end = Math.max(first, Math.min(replaying ? now - 1000 : now, now - (v.now - W) / W * v.span * 60000)); setLive(false);
      }
      const m = v.span * (nav.current.end === null ? nowAt : 1);
      if (m !== controls.current.windowMin) zoomedAt = now;
      controls.current.windowMin = wheelWindow = m; setWindowMin(m);
      // The price range fits itself to what comes into the picture, also to history that is still being read.
      fitUntil = now + 1200; fitMost = now + 15000; dirty = true; schedule();
    };
    // Positive dx (drag right) moves into the past; dragging back brings the present in from the right, and the picture is live again.
    const panTime = (dxPx: number) => { if (dxPx && layout.W) showTime(panView(timeView(), dxPx, layout.W)); };
    /** Time zoom around the moment at `x`, live and back in time, by the candle chart's own rule. A replay keeps its end. */
    const zoomTime = (from: TimeView, share: number, x: number) => {
      const { W, least } = layout, span = Math.max(ZOOM_MIN, Math.min(longest() * W / least, from.span * share));
      if (span !== timeView().span) showTime(zoomView(from, span, replayRef.current.on ? W : Math.max(0, Math.min(W, x)), W));
    };

    /** From here on the range is the trader's own; it follows the price only if the price was left in sight. */
    const setByHand = () => { hand = { follow: !Number.isFinite(shownNow) || holdsPrice(view.current, shownNow) }; };
    // Price zoom limits: a few rows up close, ten percent of the price far out.
    const clampBand = (band: number) => Math.min((priceNow() ?? view.current.center) * .1, Math.max(buffer.bucket * 12, band));
    /** Price zoom from a range to a new height; the price at `at` (0 top, 1 bottom) stays where it is. */
    const zoomPrice = (from: PriceView, to: number, at: number) => {
      const band = clampBand(to), anchor = from.center + from.band * (.5 - at);
      view.current = { center: anchor - (anchor - from.center) * band / from.band, band }; setByHand();
      dirty = true; schedule();
    };
    // Wheel, as on the candle chart: over the plot it zooms time around the pointer and the price range fits itself; on the price
    // axis (or as a pinch) it zooms price; Shift or a sideways swipe moves time.
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1;
      const sx = e.deltaX * unit, sy = e.deltaY * unit;
      const act = wheelAct(sx, sy, e.shiftKey, e.ctrlKey, e.clientX - rect.left <= (layout.W || rect.width - AXIS_W));
      if (act === 'move') panTime(-(sx || sy));
      const H = layout.H || rect.height - AXIS_H;
      if (act === 'zoom' && layout.W) zoomTime(timeView(), wheelShare(e.deltaMode === 1 ? sy * 2 : sy), e.clientX - rect.left);
      if (act !== 'price') return;
      zoomPrice(view.current, view.current.band * Math.exp(sy * 0.0015), (e.clientY - rect.top) / H);
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });

    // Drag on the plot moves price or time; drag on the price axis stretches the price scale, as on the candle chart.
    let lastY = 0, lastX = 0, startX = 0, startY = 0, axis: '' | 'time' | 'price' | 'scale' = '', scaleBand = 0, scaleCenter = 0, scaleAt = 0;
    const touches = new Map<number, { x: number; y: number }>();
    const fingers = () => { const [a, b] = [...touches.values()]; return { dx: Math.abs(a!.x - b!.x), dy: Math.abs(a!.y - b!.y), x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 }; };
    /** What two fingers started from, and where between them the zoom is held. */
    const startPinch = (from?: Pinch) => { const f = fingers(), rect = canvas.getBoundingClientRect(); pinch = { from: from ?? pinchStart(f.dx, f.dy), time: timeView(), view: { ...view.current }, x: f.x - rect.left, y: (f.y - rect.top) / (layout.H || rect.height) }; };
    const onAxis = (e: { clientX: number; clientY: number }) => { const rect = canvas.getBoundingClientRect(), x = e.clientX - rect.left, W = layout.W || rect.width - AXIS_W; return x > W && x <= W + AXIS_W && e.clientY - rect.top <= (layout.H || rect.height - AXIS_H); };
    const onDown = (e: PointerEvent) => {
      if (e.button) return;
      if (e.pointerType === 'touch') {
        touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (touches.size > 1) { dragging = false; onLeave(); canvas.setPointerCapture(e.pointerId); if (touches.size === 2) startPinch(); return; }
      }
      dragging = true; lastY = startY = e.clientY; lastX = startX = e.clientX; axis = onAxis(e) ? 'scale' : ''; scaleBand = view.current.band; scaleCenter = view.current.center; scaleAt = Number.isFinite(shownNow) && holdsPrice(view.current, shownNow) ? shownNow : scaleCenter; canvas.setPointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch' && touches.has(e.pointerId)) {
        touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pinch) {
          // Fingers apart = less time and fewer prices on screen; each direction zooms its own axis.
          const f = fingers(), z = pinchZoom(pinch.from, f.dx, f.dy);
          if (z.from !== pinch.from) startPinch(z.from);
          else {
            if (z.from.time) zoomTime(pinch.time, z.time, pinch.x);
            if (z.from.price) zoomPrice(pinch.view, pinch.view.band * z.price, pinch.y);
          }
          return;
        }
        // The finger left over from a pinch neither drags nor points.
        if (!dragging) return;
      }
      if (dragging && axis === 'scale') {
        if (Math.abs(e.clientY - startY) < 3 && view.current.band === scaleBand) return;
        const top = canvas.getBoundingClientRect().top, H = layout.H || 1;
        // The price in sight stays where it is while the scale around it opens or closes; without one the middle does.
        const next = clampBand(scaleBand * axisDragScale(startY - top, e.clientY - top, H));
        view.current = { center: scaleAt - (scaleAt - scaleCenter) * next / (scaleBand || next), band: next }; setByHand();
        dirty = true; schedule(); return;
      }
      if (dragging) {
        // Lock to one axis after 6px: sideways moves time, up/down moves price.
        if (!axis) {
          if (Math.hypot(e.clientX - startX, e.clientY - startY) < 6) return;
          axis = Math.abs(e.clientX - startX) > Math.abs(e.clientY - startY) ? 'time' : 'price';
        }
        if (axis === 'time') { panTime(e.clientX - lastX); lastX = e.clientX; return; }
        const H = layout.H || canvas.getBoundingClientRect().height - AXIS_H;
        view.current.center += ((e.clientY - lastY) / H) * view.current.band; setByHand();
        lastY = e.clientY; dirty = true; schedule();
        return;
      }
      canvas.style.cursor = onAxis(e) ? 'ns-resize' : '';
      showTip(e.clientX, e.clientY);
    };
    // A double click on the price axis gives the range back to the automatic fit.
    // One on the time axis brings back the usual hour with the present in its usual place, as on the candle chart.
    const onDouble = (e: MouseEvent) => {
      if (onAxis(e)) { centerRef.current?.(); return; }
      const rect = canvas.getBoundingClientRect();
      if (replayRef.current.on || e.clientX - rect.left > layout.W || e.clientY - rect.top <= layout.H + layout.panelsH) return;
      controls.current.windowMin = HEATMAP_VIEW_DEFAULT.windowMin; setWindowMin(HEATMAP_VIEW_DEFAULT.windowMin); goLive(); fitUntil = Date.now() + 1200;
    };
    // Hover (or tap) tooltip: price, date/time and resting size at that cell.
    const showTip = (clientX: number, clientY: number) => {
      const rect = canvas.getBoundingClientRect();
      const W = layout.W || rect.width - AXIS_W, H = layout.H || rect.height - AXIS_H;
      const tip = tooltipRef.current;
      if (!tip) return;
      const px = clientX - rect.left, py = clientY - rect.top;
      const mh = markerHits.find(h => Math.hypot(px - h.x, py - h.y) <= 8);
      if (mh && px < W && py < H) {
        const m = mh.m, pt = specRef.current ? formatPrice(m.price, specRef.current) : m.price.toFixed(2);
        const extra = m.kind === 'iceberg' ? `\nTraded ${compact(m.size)} USDT · refilled ≈ ${compact(m.hidden ?? 0)} USDT` : m.kind === 'absorption' ? `\nAggressive buy ${compact(m.buy ?? 0)} / sell ${compact(m.sell ?? 0)} USDT` : `\nRemoved ≈ ${compact(m.size)} USDT`;
        tip.style.display = 'block'; tip.style.whiteSpace = 'pre-line';
        tip.style.left = `${Math.max(4, Math.min(px + 12, W - 240))}px`; tip.style.top = `${Math.max(4, Math.min(py - 12, H - 90))}px`;
        tip.textContent = `${m.kind === 'pulled' ? 'P · Pulled' : m.kind === 'iceberg' ? '◆ Possible iceberg' : '▲ Absorption'} · ${pt} · ${stamp(m.time, true)}\n${m.detail}${extra}\nContext, not a signal.`;
        return;
      }
      if (px < W && py > H && py < H + layout.panelsH && flowAt.size) {
        const { cols, colW, x0 } = lastDraw, ci = Math.floor((px - x0) / colW), col = cols[ci], f = col ? flowAt.get(col.time) : undefined;
        if (f) { tip.style.display = 'block'; tip.style.whiteSpace = 'pre-line'; tip.style.left = `${Math.max(4, Math.min(px + 12, W - 200))}px`; tip.style.top = `${Math.max(4, py - 70)}px`;
          tip.textContent = `${stamp(f.time, true)}\nBuy ${compact(f.buy)} · Sell ${compact(f.sell)} USDT\nCVD ${f.cvd < 0 ? '−' : ''}${compact(Math.abs(f.cvd))}\nImbalance ${f.imbalance === null ? '—' : f.imbalance.toFixed(2)}`; return; }
      }
      const hit = bubbleHits.filter(dot => Math.hypot(px - dot.x, py - dot.y) <= dot.radius + 4).sort((a, b) => Math.hypot(px - a.x, py - a.y) - Math.hypot(px - b.x, py - b.y))[0];
      if (hit && px < W && py < H) {
        const unit = controls.current.bubbleUnit, priceText = specRef.current ? formatPrice(hit.price, specRef.current) : hit.price.toFixed(2);
        const buy = unit === 'USDT' ? hit.trade.buy : hit.trade.buyCoin ?? hit.trade.buy / hit.price;
        const sell = unit === 'USDT' ? hit.trade.sell : hit.trade.sellCoin ?? hit.trade.sell / hit.price;
        tip.style.display = 'block'; tip.style.whiteSpace = 'pre-line';
        tip.style.left = `${Math.max(4, Math.min(px + 12, W - 210))}px`; tip.style.top = `${Math.max(4, Math.min(py - 12, H - 100))}px`;
        tip.textContent = `${new Date(hit.time).toISOString().replace('T', ' ').replace('Z', ' UTC')}\nPrice ${priceText}\nAggressive Buy ${bubbleNumber(buy)} ${unit === 'USDT' ? 'USDT' : symbol.replace(/USDT$/, '')}\nAggressive Sell ${bubbleNumber(sell)} ${unit === 'USDT' ? 'USDT' : symbol.replace(/USDT$/, '')}\nTrades: ${hit.trade.count ?? 'unavailable'}`;
        return;
      }
      const { cols, pic, tall, colW, x0, top, rows, g: drawnRows } = lastDraw;
      const ci = Math.floor((clientX - rect.left - x0) / colW);
      const r = Math.floor(((clientY - rect.top) / H) * rows);
      // On a picture in the recording's rows the whole row under the pointer is read, however small the pieces it is drawn in.
      const g = Math.ceil(drawnRows / tall) * tall;
      // Right of "now" the cell shows the book as it stands.
      const ahead = !navOn() && clientX - rect.left > (layout.HW || W);
      const col = ahead ? [...cols].reverse().find(x => !x.gap && !x.empty && !x.priceOnly) : cols[ci];
      if (!col || clientX - rect.left > W || clientY - rect.top > H || r < 0 || r >= rows) { tip.style.display = 'none'; return; }
      const rowAt = Math.round(top / buffer.bucket) - 1 - r * drawnRows, rowTop = tall > 1 ? Math.floor((rowAt - drawnRows + 1) / tall) * tall + g - 1 : rowAt;
      const v = col.gap ? 0 : buffer.groupedCell(col, rowTop, g);
      // Its share of everything resting on the same side at that moment, within the recorded depth.
      let sideSum = 0; const ownPrice = Math.floor(col.price / buffer.bucket), below = rowTop < ownPrice;
      if (v > 0 && Number.isFinite(col.price)) for (let k = 0; k < col.data.length; k++) { const i = col.origin + k; if (below ? i < ownPrice : i > ownPrice) sideSum += col.data[k] ?? 0; }
      const share = sideSum > 0 ? Math.min(100, v / sideSum * 100) : 0;
      // Past the last order the book holds nothing is known, which is not the same as nobody waiting there.
      const beyond = !v && !col.gap && !col.data.some((x, k) => x > 0 && (below ? col.origin + k <= rowTop : col.origin + k >= rowTop));
      const cellPrice = (rowTop - g + 1) * buffer.bucket;
      // What the picture adds to the saved book, and where only the live one reaches.
      const seen = tall > 1 && !ahead ? pic[ci] : undefined, bridged = Boolean(seen?.dim && seen.cover && buffer.groupedCell(seen, rowTop, g) > v * 1.0001), edge = Boolean(seen?.dim && !seen.cover && (seen.dim[rowTop - g + 1 - seen.origin] ?? 1) < 1);
      // The exact price inside a live row where most of it waits.
      let at = -1, most = 0; if (tall > 1 && v > 0 && !col.rowStep) for (let i = rowTop - g + 1; i <= rowTop; i++) { const x = buffer.groupedCell(col, i, 1); if (x > most) { most = x; at = i; } }
      const exact = at >= 0 && most < v * .999 ? ` · most at ${specRef.current ? formatPrice(at * buffer.bucket, specRef.current) : (at * buffer.bucket).toFixed(2)} (${compact(most)})` : '';
      tip.style.display = 'block';
      tip.style.left = `${Math.max(4, Math.min(clientX - rect.left + 12, W - 190))}px`;
      tip.style.top = `${Math.max(4, clientY - rect.top - 12)}px`;
      const when = stamp(col.time, true);
      tip.textContent = col.empty ? `${when} · No data recorded` : `${specRef.current ? formatPrice(cellPrice, specRef.current) : cellPrice.toFixed(2)} · ${when} · ${col.gap ? 'gap' : bridged ? 'not saved here · the same order was here before and after' : beyond ? 'the order book has no data this far from price' : `resting ${compact(v)} USDT${share >= .1 ? ` · ${share.toFixed(1)}% of ${below ? 'bids' : 'asks'}` : ''}${exact}${edge ? ' · live only, the history does not reach this far' : ''}${savedDepth(col.cover, (rowTop - (g - 1) / 2 + .5) * buffer.bucket) < Infinity ? ' · part of the book was not saved this far' : ''}`}`;
    };
    const onUp = (e: PointerEvent) => {
      const tap = dragging && !axis && e.pointerType === 'touch';
      touches.delete(e.pointerId); pinch = null; if (touches.size === 2) startPinch(); if (dragging) { dirty = true; schedule(); } dragging = false;
      if (tap) showTip(e.clientX, e.clientY);
    };
    const onLeave = () => { if (tooltipRef.current) tooltipRef.current.style.display = 'none'; };
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('pointerleave', onLeave);
    canvas.addEventListener('dblclick', onDouble);

    return () => {
      stopped = true;
      clearInterval(timer); clearInterval(pulse); clearInterval(persistTimer); clearTimeout(settle); for (const t of later) clearTimeout(t); dropRecorder(); cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', onVisibility); resizeObs.disconnect();
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      redrawRef.current = null; recordedChanged.current = null; centerRef.current = null; resetViewRef.current = null; navApi.current = null; replayApi.current = null; clearInterval(replayTimer); replayRef.current.on = false; replayRef.current.playing = false;
      canvas.removeEventListener('pointerleave', onLeave); canvas.removeEventListener('dblclick', onDouble);
      dropHold?.();
      if (bridge.current.heat === onTrade) bridge.current.heat = null;
    };
  }, [symbol, bridge, recordedPair, both]);

  const center = () => centerRef.current?.();
  const control = 'text-t-muted hover:bg-t-border/50 hover:text-t-text';
  // Another pair starts with no more time than it has: the live hour, or what was recorded of it.
  useEffect(() => { setWindowMin(w => Math.min(w, recordedPair ? farthestWindow(Date.now(), symbol, 240) : 60)); }, [symbol, recordedPair]);
  const retentionText = recordedAvail ? (retention ? retentionLine(retention) : 'History kept: loading…') : recState === 'waiting' ? 'History kept: connecting…' : 'History kept: 60 minutes (this browser)';
  // Recorded history that is not there says why, on phones too; the live picture goes on either way.
  const recNotice = toolDemoEnabled() ? null : recState === 'signin' ? 'Recorded history: please sign in again to see it. Live data goes on.' : recState === 'failing' ? 'Recorded history is not answering, trying again. Live data goes on.' : null;
  const recLoading = !toolDemoEnabled() && (navLoading || recState === 'waiting');
  const liveButton = (cls: string) => <Button size="sm" onClick={() => navApi.current?.goLive()} className={`${cls} bg-t-accent text-t-bg hover:bg-t-accent/90`} aria-label="Return to live">Live ▶</Button>;
  // The Edit menu changes these through the published bridge; the heatmap screen no longer shows option rows.
  const recordedNote = !recordedAvail && !toolDemoEnabled() && !recordedPair && recState !== 'waiting';
  useEffect(() => {
    heatmapUi.publish({
      intensity, setIntensity, windowMin, setWindowMin, windows: [...WINDOWS], grouping, setGrouping, groupings: GROUPINGS,
      minBubble, setMinBubble, bubblesOn, setBubblesOn, unit: bubbleUnit, selectUnit, coinLabel, walls, updateWalls, pro, updatePro, alerts, updateAlerts, mob, setMob,
      retentionText, historyText: recordedAvail ? historyText : null, recordedNote, signedIn: userId !== null,
      reset: () => { const d = HEATMAP_VIEW_DEFAULT; setWindowMin(d.windowMin); setGrouping(d.grouping); setMinBubble(d.minBubble); setBubblesOn(d.bubblesOn); selectUnit('USDT'); updateWalls({ ...DEFAULT_WALLS }); updatePro({ ...DEFAULT_PRO }); updateAlerts({ ...DEFAULT_ALERTS }); setMob({ ladder: false, panels: false, tape: false }); resetViewRef.current?.(); },
    });
  });
  useEffect(() => () => heatmapUi.publish(null), []);
  const replayButton = (cls: string, icon: string) => <Button variant="ghost" size="sm" aria-pressed={replayOn} disabled={!recordedAvail && collected < 120} onClick={() => setReplayOn(v => { if (v) replayApi.current?.exit(); return !v; })} className={`${cls} ${replayOn ? 'bg-t-accent text-t-bg hover:bg-t-accent/90' : control}`}><History className={icon} />Replay</Button>;
  // Two choices that never change each other: how much time the heatmap shows, and the time of one candle on it.
  const timeRow = (name: string, label: string, list: readonly number[], value: number, text: (v: number) => string, set: (v: number) => void, note: string | null) => <div className="flex min-w-0 items-center gap-1" data-testid={`${name.toLowerCase()}-times`}>
    <span className="w-14 shrink-0 text-t-muted">{name}</span>
    <GlideRow value={String(value)} role="group" aria-label={label} className={`flex gap-0.5 ${mobile ? 'min-w-0 flex-1' : ''}`}>{list.map(v => <Button key={v} data-glide={String(v)} type="button" variant="ghost" size="sm" aria-pressed={value === v} onClick={() => set(v)} className={`${mobile ? 'h-9 min-w-0 flex-1 px-0' : 'h-6 px-2'} text-xs ${value === v ? 'btn-accent' : control}`}>{text(v)}</Button>)}</GlideRow>
    {note && <span className="shrink-0 text-[10px] tabular-nums text-t-muted mobile:text-xs" data-testid={`${name.toLowerCase()}-note`}>{note}</span>}
  </div>;
  const timeRows = <>
    {timeRow('Heatmap', 'Time shown on the heatmap', WINDOWS, windowMin, windowLabel, setWindowMin, WINDOWS.some(v => v === windowMin) ? null : windowLabel(windowMin))}
    {timeRow('Candles', 'Time of one candle', HEAT_CANDLE_SECS, pro.candles ? pro.candleSec : 0, candleLabel, v => updatePro({ candleSec: v, candles: true }), !pro.candles ? 'Off' : drawnSec === pro.candleSec ? null : `Drawn as ${candleLabel(drawnSec)}`)}
  </>;
  return <div style={{ '--heat-bg': HEAT_LOOK.ground, '--heat-text': HEAT_LOOK.text, '--heat-grid': HEAT_LOOK.line } as CSSProperties} className={`heatmap-surface relative flex h-full w-full flex-col ${mobile || floating ? 'min-h-0' : 'min-h-80'}`} data-testid="heatmap">
    {mobile ? <><div className="flex h-11 shrink-0 items-center gap-2 border-b border-t-border px-2 text-xs">
      <span className="min-w-0 flex-1 truncate font-semibold text-t-text">{symbol} · Heatmap · {windowLabel(windowMin)}</span>
      {!live && liveButton('h-10 px-3 text-xs')}
      <Button variant="ghost" size="sm" onClick={center} className={`h-10 px-3 text-xs ${control}`} title="Center on the current price"><Crosshair className="size-4" />Center</Button>
      {replayButton('h-10 px-3 text-xs', 'size-4')}
    </div>
    <div className="grid shrink-0 gap-y-0.5 border-b border-t-border px-2 py-1 text-xs">{timeRows}</div>
    </> : <>
    <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-t-border px-3 py-1.5 text-xs">
      <span className="font-semibold text-t-text">{symbol} · Heatmap</span>
      <Button variant="ghost" size="sm" onClick={center} className={`h-6 px-2 text-xs ${control}`} title="Center on the current price"><Crosshair className="size-3" />Center</Button>
      {replayButton('h-6 px-2 text-xs', 'size-3')}
      {!live && liveButton('h-6 px-2 text-xs')}
      {timeRows}
      <span className="basis-full text-[10px] text-t-muted tabular-nums"><span data-testid="history-kept">{retentionText}</span>{recordedNote && <> · <span data-testid="recorded-only">Live history only</span></>}{recordedAvail && <> · <span data-testid="history-range">{historyText}</span></>}</span>
    </div>
    </>}
    {replayOn && <ReplayBar mobile={mobile} replayRef={replayRef} api={replayApi} minTime={recordedAvail ? recordedOldestMs(Date.now(), symbol) : Date.now() - collected * 1000} onExit={() => { replayApi.current?.exit(); setReplayOn(false); }} />}
    <div className="flex min-h-0 flex-1">
    <div className="relative min-h-0 flex-1">
      {toolDemoEnabled() && <span className="demo-watermark">DEMO DATA</span>}
      <canvas ref={canvasRef} className="block size-full touch-none" aria-label={`${symbol} order book heatmap`} />
      <span ref={rangeRef} data-testid="heatmap-range" className={`pointer-events-none absolute ${mobile && recordedShown ? admin ? 'top-10' : 'top-7' : 'top-2'} text-[10px] tabular-nums text-t-muted`} style={{ right: layoutBox.right }} />
      {recLoading && !recNotice && <span role="status" className="pointer-events-none absolute top-7 left-1/2 -translate-x-1/2 rounded bg-t-panel/95 px-2 py-0.5 text-[10px] mobile:text-xs text-t-muted">{recordedShown ? 'Loading older history…' : 'Loading recorded history…'}</span>}
      <div ref={tooltipRef} data-testid="heatmap-tooltip" className="pointer-events-none absolute z-10 hidden rounded border border-t-border bg-t-panel/95 px-2 py-1 text-[10px] tabular-nums text-t-text" />
      {!toolDemoEnabled() && !recordedShown && collected < 60 && <span role="status" className="pointer-events-none absolute bottom-2 left-3 text-[10px] mobile:text-xs text-t-muted">● Collecting data… {(collected / 60).toFixed(1)} min</span>}
      {recNotice && <span role="status" data-testid="history-notice" className="pointer-events-none absolute bottom-8 left-3 max-w-[calc(100%-5rem)] rounded bg-t-panel/95 px-2 py-1 text-xs text-t-warning">{recNotice}</span>}
      {recordedShown && <span data-testid="recorded-label" className="pointer-events-none absolute top-2 left-3 text-[10px] mobile:text-xs text-t-muted">Recorded history</span>}
      {admin && <span data-testid="recorder-status" className="pointer-events-none absolute top-6 left-3 text-[10px] text-t-muted tabular-nums">{status ? `Recorder: last ${status.last ? new Date(status.last).toLocaleTimeString('en-US', { hour12: false }) : '—'} · ${status.lastHour}/h · gaps>15s ${status.gaps} (max ${Math.round(status.maxGapSec)}s) · ${status.lastSource ?? '—'}` : 'Recorder: …'}</span>}
      {priceOnlyFrom !== null && !recordedShown && <span data-testid="price-only-label" className="pointer-events-none absolute text-[10px] mobile:text-xs text-t-muted" style={{ left: 12, top: 50 }}>Price and trades only.{priceOnlyFrom > 0 ? ` Order book colors start at ${new Date(priceOnlyFrom).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false })}` : ''}</span>}
      {layoutBox.panelsH > 0 && !mobile && <div role="separator" aria-label="Resize lower panels" aria-orientation="horizontal" className="absolute left-0 right-0 z-10 h-1.5 -translate-y-1/2 cursor-row-resize hover:bg-t-accent/40" style={{ top: layoutBox.H }}
        onPointerDown={e => { const startY = e.clientY, startH = pro.panelH; const el = e.currentTarget; el.setPointerCapture(e.pointerId);
          const move = (ev: PointerEvent) => setPro(p => ({ ...p, panelH: Math.min(400, Math.max(60, startH - (ev.clientY - startY))) }));
          const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); setPro(p => { try { if (!toolDemoEnabled()) localStorage.setItem(HEATMAP_PRO_KEY, JSON.stringify(p)); } catch { /* unavailable browser storage */ } return p; }); };
          el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); }} />}
      {showTape && mobile && <div className="absolute inset-x-0 bottom-0 z-20 h-[42%] border-t border-t-border bg-t-panel"><TimeSales symbol={symbol} spec={spec} minSize={pro.tapeMin} bigSize={pro.tapeBig} replay={tapeReplay} onMin={v => updatePro({ tapeMin: v })} /></div>}
    </div>
    {showTape && !mobile && <div className="w-56 shrink-0 border-l border-t-border"><TimeSales symbol={symbol} spec={spec} minSize={pro.tapeMin} bigSize={pro.tapeBig} replay={tapeReplay} onMin={v => updatePro({ tapeMin: v })} /></div>}
    </div>
  </div>;
}
