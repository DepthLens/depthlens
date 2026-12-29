import { useEffect, useSyncExternalStore } from 'react';
import { ensureRecordedPairs, isRecordedHeatmap, isRecordedSymbol, recordedHeatmapExchanges, retainRecordedSymbol, subscribeRecorder } from '@/lib/recorder-api';
function useRecorded(symbol: string, check: (symbol: string) => boolean) {
  const recorded = useSyncExternalStore(subscribeRecorder, () => check(symbol), () => false);
  useEffect(() => { const release = retainRecordedSymbol(symbol); void ensureRecordedPairs(); return release; }, [symbol]);
  return recorded;
}
export const useRecordedSymbol = (symbol: string) => useRecorded(symbol, isRecordedSymbol);
/** "binance", "binance,bybit" or "": which recordings the heatmap can read for a pair. */
export const useRecordedExchanges = (symbol: string) => useSyncExternalStore(subscribeRecorder, () => recordedHeatmapExchanges(symbol), () => '');
export const useRecordedHeatmap = (symbol: string) => useRecorded(symbol, isRecordedHeatmap);
