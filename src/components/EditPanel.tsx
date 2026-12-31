import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Info, RotateCcw, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { MenuDropdown } from '@/components/MenuDropdown';
import { heatmapUi } from '@/lib/heatmap-ui';
import { DomSettingsFields, DOM_ROW_EVENT, DOM_SYNC_EVENT, domRow } from '@/components/DomLadder';
import { FlowRadarSettingsForm, RADAR_SYNC_EVENT, loadRadarState, readRadarState, saveRadarState, type RadarState } from '@/components/FlowRadarSettings';
import { DOM_DEFAULT, DOM_KEY, restoreDomSettings, type DomSettings } from '@/lib/dom-ladder';
import { resetToDefault } from '@/lib/edit-panel';
import { heatColor } from '@/lib/heatmap-data';
import { BUBBLE_SCALE } from '@/lib/heatmap-pro';
import { ALERT_LABEL } from '@/lib/heatmap-alerts';
import { WALL_INFO } from '@/lib/heatmap-walls';

// Swatches use the heatmap's own colours: smallest size on the left, largest on the right.
const scaleCss = (contrast: number) => `linear-gradient(90deg, ${Array.from({ length: 41 }, (_, i) => `rgb(${heatColor(i / 40, contrast).join(',')})`).join(', ')})`;

export type EditSection = { id: string; name: string; body: ReactNode; reset: () => void };

/** Edit menu: one settings section per tool that is currently on, each with "Reset to default". */
export function EditPanel({ open, onClose, mobile, theme, button, sections, disabledReason }: { open: boolean; onClose: () => void; mobile: boolean; theme: string; button: ReactNode; sections: EditSection[]; disabledReason?: string | null }) {
  return <MenuDropdown open={open} onClose={onClose} button={button} label="Edit tool settings" mobile={mobile} theme={theme} width="w-[24rem]">
    <div className="flex items-center justify-between border-b border-t-border px-3 py-2"><h2 className="text-base font-semibold">Edit</h2><Button variant="ghost" size="icon" aria-label="Close edit" onClick={onClose} className="size-9 text-t-muted hover:bg-t-border"><X /></Button></div>
    <div className="min-h-0 flex-1 overflow-y-auto">
      {disabledReason ? <p role="note" className="m-3 rounded border border-t-border px-2 py-1.5 text-xs text-t-muted">{disabledReason}</p>
        : !sections.length ? <p className="px-3 py-6 text-center text-sm text-t-muted">No tools are on. Turn tools on in Order flow to edit their settings here.</p>
        : sections.map(s => <section key={s.id} aria-label={`${s.name} settings`} className="border-b border-t-border last:border-b-0">
          <div className="sticky top-0 z-10 flex items-center justify-between gap-2 bg-t-panel px-3 py-2"><h3 className="text-sm font-semibold">{s.name}</h3>
            <Button type="button" variant="ghost" size="sm" onClick={s.reset} aria-label={`Reset ${s.name} to default`} className="h-7 gap-1 px-2 text-xs text-t-muted hover:bg-t-border hover:text-t-text mobile:h-10"><RotateCcw className="size-3.5" />Reset to default</Button></div>
          <div className="pb-2">{s.body}</div>
        </section>)}
    </div>
  </MenuDropdown>;
}

// Iceberg and absorption alerts went with their marks on the picture.
const EDIT_ALERTS = ['newWall', 'wallPulled', 'nearWall'] as const;
const askBrowser = async (v: boolean, set: (p: { browser: boolean }) => void) => {
  if (v && typeof Notification !== 'undefined' && Notification.permission !== 'granted') { try { if (await Notification.requestPermission() !== 'granted') { set({ browser: false }); return; } } catch { set({ browser: false }); return; } }
  set({ browser: v });
};

/** What a trader changes on the heatmap. The time shown and the candle time stand above the heatmap itself. */
export function HeatmapEditSection({ mobile }: { mobile: boolean }) {
  const h = useSyncExternalStore(heatmapUi.subscribe, heatmapUi.get, () => null);
  if (!h) return <p className="px-3 text-xs text-t-muted">Heatmap settings appear here while the Heatmap is showing.</p>;
  const sw = 'data-[state=checked]:bg-t-accent data-[state=unchecked]:bg-t-border';
  const head = 'pt-3 text-[11px] font-semibold uppercase tracking-wide text-t-muted';
  const row = `flex items-center justify-between gap-3 text-t-muted ${mobile ? 'min-h-10' : 'min-h-8'}`;
  const input = `${mobile ? 'h-10 w-28 text-sm' : 'h-7 w-24 text-xs'} rounded border border-t-border bg-t-bg px-1.5 text-t-text`;
  const toggle = (label: string, checked: boolean, set: (v: boolean) => void, name = label) => <label className={row}>{label}<Switch aria-label={name} checked={checked} onCheckedChange={set} className={sw} /></label>;
  const slider = (label: string, value: number, text: string, range: { min: number; max: number; step: number }, set: (v: number) => void) => <label className={row}><span>{label} <span className="tabular-nums text-t-text">{text}</span></span><input type="range" {...range} value={value} onChange={e => set(Number(e.target.value))} aria-label={label} className="w-36 accent-current" /></label>;
  const amount = (label: string, value: number, step: number, set: (v: number) => void) => <label className={row}>{label}<input type="number" min={0} step={step} value={value} onChange={e => set(Math.max(0, Number(e.target.value) || 0))} aria-label={label} className={input} /></label>;
  const ladder = mobile ? h.phoneLadder : h.pro.ladder, setLadder = mobile ? h.setPhoneLadder : (v: boolean) => h.updatePro({ ladder: v });
  const alerting = EDIT_ALERTS.some(k => h.alerts[k]);
  return <div className={`space-y-1 px-3 ${mobile ? 'text-sm' : 'text-xs'}`} data-testid="heatmap-edit">
    <p data-testid="history-kept" className="text-t-muted">{h.retentionText}{h.recordedNote && ' · Live history only'}</p>
    <div className={head}>Colours</div>
    <div role="img" aria-label="Colour scale: black for the smallest orders, then blue, white, yellow and orange, red for the largest" className="h-3 rounded-sm ring-1 ring-t-border" style={{ background: scaleCss(h.intensity) }} />
    <p className="flex justify-between text-t-muted"><span>Smallest order</span><span>Largest order</span></p>
    {slider('Contrast', h.intensity, h.intensity.toFixed(1), { min: .2, max: 3, step: .1 }, h.setIntensity)}
    <div className={head}>On the heatmap</div>
    {toggle('Candles', h.pro.candles, v => h.updatePro({ candles: v }))}
    {toggle('Trade bubbles', h.bubblesOn, h.setBubblesOn)}
    {h.bubblesOn && <div className="ml-1 border-l border-t-border pl-3">
      {slider('Bubble size', h.pro.bubbleScale, `${Math.round(h.pro.bubbleScale * 100)}%`, BUBBLE_SCALE, v => h.updatePro({ bubbleScale: v }))}
      {amount('Smallest trade shown (USDT)', h.minBubble, 1000, h.setMinBubble)}
    </div>}
    <label className={row}><span className="flex items-center gap-1">Wall lines<span title={WALL_INFO} aria-label={WALL_INFO} role="img" data-testid="wall-info" className="cursor-help"><Info className="size-3" /></span></span><Switch aria-label="Wall lines" checked={h.walls.on} onCheckedChange={v => h.updateWalls({ on: v })} className={sw} /></label>
    {toggle('Order sizes on the side', ladder, setLadder)}
    {toggle('Volume bars', h.pro.volume, v => h.updatePro({ volume: v }))}
    <div className={head}>Alerts</div>
    {EDIT_ALERTS.map(k => <div key={k}>{toggle(ALERT_LABEL[k], h.alerts[k], v => h.updateAlerts({ [k]: v }))}</div>)}
    {alerting && <div className="ml-1 border-l border-t-border pl-3">
      {amount('Wall size (USDT)', h.alerts.wallSize, 500000, v => h.updateAlerts({ wallSize: v }))}
      {h.alerts.nearWall && amount('Near means within (%)', h.alerts.nearPct, .05, v => h.updateAlerts({ nearPct: v }))}
      {toggle('Browser notifications', h.alerts.browser, v => void askBrowser(v, h.updateAlerts))}
      {!h.walls.on && <p className="text-t-warning">Alerts need Wall lines on.</p>}
      <p className="text-t-muted">The same wall alerts once in 5 minutes at most.{!h.signedIn && ' Sign in to keep them with your account.'}</p>
    </div>}
  </div>;
}

const readDom = () => { try { return restoreDomSettings(localStorage.getItem(DOM_KEY)); } catch { return { ...DOM_DEFAULT }; } };
const writeDom = (next: DomSettings) => { try { localStorage.setItem(DOM_KEY, JSON.stringify(next)); } catch { /* unavailable browser storage */ } window.dispatchEvent(new Event(DOM_SYNC_EVENT)); };
export const resetDom = () => writeDom(resetToDefault('DOM', DOM_DEFAULT, readDom()));
/** DOM ladder settings; saves announce themselves so the mounted ladder re-reads them. */
export function DomEditSection() {
  const [s, setS] = useState<DomSettings>(readDom), [row, setRow] = useState(domRow.label);
  useEffect(() => { const read = () => setS(readDom()), rowRead = () => setRow(domRow.label); window.addEventListener(DOM_SYNC_EVENT, read); window.addEventListener(DOM_ROW_EVENT, rowRead); return () => { window.removeEventListener(DOM_SYNC_EVENT, read); window.removeEventListener(DOM_ROW_EVENT, rowRead); }; }, []);
  return <div className="px-3"><DomSettingsFields settings={s} change={next => { setS(next); writeDom(next); }} rowLabel={row} /></div>;
}

export const resetRadar = () => saveRadarState(readRadarState(null));
/** Flow Radar settings; saves announce themselves so the mounted radar re-reads them. */
export function RadarEditSection({ minutes }: { minutes: number }) {
  const [s, setS] = useState<RadarState>(loadRadarState);
  useEffect(() => { const read = () => setS(loadRadarState()); window.addEventListener(RADAR_SYNC_EVENT, read); return () => window.removeEventListener(RADAR_SYNC_EVENT, read); }, []);
  return <div className="px-3"><FlowRadarSettingsForm s={s} minutes={minutes} save={p => { const next = { ...loadRadarState(), ...p }; setS(next); saveRadarState(next); }} /></div>;
}
