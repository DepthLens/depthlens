import { useEffect, useSyncExternalStore } from 'react';
import { ensureRecordedPairs, isRecordedHeatmap, isRecordedSymbol, retainRecordedSymbol, subscribeRecorder } from '@/lib/recorder-api';
function useRecorded(symbol: string, check: (symbol: string) => boolean) {
  const recorded = useSyncExternalStore(subscribeRecorder, () => check(symbol), () => false);
  useEffect(() => { const release = retainRecordedSymbol(symbol); void ensureRecordedPairs(); return release; }, [symbol]);
  return recorded;
}
export const useRecordedSymbol = (symbol: string) => useRecorded(symbol, isRecordedSymbol);
export const useRecordedHeatmap = (symbol: string) => useRecorded(symbol, isRecordedHeatmap);
