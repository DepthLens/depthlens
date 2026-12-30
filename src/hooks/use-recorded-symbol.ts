import { useEffect, useSyncExternalStore } from 'react';
import { ensureRecordedPairs, isRecordedHeatmap, isRecordedTool, recordedHeatmapExchanges, recorderState, retainRecordedSymbol, subscribeRecorder, type RecorderState, type ToolKind } from '@/lib/recorder-api';
function useRecorded(symbol: string, check: (symbol: string) => boolean) {
  const recorded = useSyncExternalStore(subscribeRecorder, () => check(symbol), () => false);
  useEffect(() => { const release = retainRecordedSymbol(symbol); void ensureRecordedPairs(); return release; }, [symbol]);
  return recorded;
}
const checks: Record<ToolKind, (symbol: string) => boolean> = { footprint: s => isRecordedTool(s, 'footprint'), cvd: s => isRecordedTool(s, 'cvd'), profile: s => isRecordedTool(s, 'profile') };
export const useRecordedSymbol = (symbol: string, kind: ToolKind) => useRecorded(symbol, checks[kind]);
/** "binance", "binance,bybit" or "": which recordings the heatmap can read for a pair. */
export const useRecordedExchanges = (symbol: string) => useSyncExternalStore(subscribeRecorder, () => recordedHeatmapExchanges(symbol), () => '');
export const useRecordedHeatmap = (symbol: string) => useRecorded(symbol, isRecordedHeatmap);
/** Whether a pair's recorded history answers, for the words on screen. */
export const useRecorderState = (symbol: string): RecorderState => useSyncExternalStore(subscribeRecorder, () => recorderState(symbol), () => 'waiting');
