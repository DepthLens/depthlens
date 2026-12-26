import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";

const LEAVE_MS = 260;

/** Skeleton handoff: while `loading`, grey bars stand where the real content will be; when it arrives they fade out
 *  over it as it fades in. Put it in a positioned parent; the bars fill that parent. */
export function useHandoff(loading: boolean) {
  const [seen, setSeen] = useState(loading);
  useEffect(() => {
    if (loading) {
      setSeen(true);
      return;
    }
    if (!seen) return;
    const t = setTimeout(() => setSeen(false), LEAVE_MS);
    return () => clearTimeout(t);
  }, [loading, seen]);
  return { show: loading || seen, leaving: !loading && seen };
}

/** Grey bars with the exact size of the text they stand for. */
export const Bar = ({ children, className = "" }: { children: ReactNode; className?: string }) => (
  <span aria-hidden="true" className={`sk-bar ${className}`}>
    {children}
  </span>
);

// prettier-ignore
/** Candle-shaped bars over an empty chart. Heights only suggest a chart; they are not prices. */
const CANDLES = [
  [58, 16], [54, 20], [57, 12], [49, 22], [44, 18], [47, 14], [40, 20], [36, 15], [39, 22], [45, 13], [50, 19],
  [46, 15], [41, 21], [35, 17], [30, 14], [33, 20], [27, 18], [24, 13], [28, 21], [34, 16], [31, 14], [25, 19],
  [21, 15], [24, 18], [29, 13], [26, 20],
] as const;
/** Chart skeletons on screen: one that takes over from another (app loading, then candles loading) starts at once,
 *  a first one waits a moment so that a fast load never flashes it. */
let onScreen = 0;
export function ChartSkeleton({ loading }: { loading: boolean }) {
  const { show, leaving } = useHandoff(loading);
  const [late] = useState(() => onScreen === 0);
  useLayoutEffect(() => {
    if (!show) return;
    onScreen++;
    return () => {
      onScreen--;
    };
  }, [show]);
  if (!show) return null;
  return (
    <div
      aria-hidden="true"
      data-testid="chart-skeleton"
      className={`sk-chart ${late ? "sk-late" : ""}`}
    >
      <div className={`sk-sheen ${leaving ? "sk-out" : ""}`}>
        {CANDLES.map(([top, height], i) => (
          <i key={i} style={{ top: `${top}%`, height: `${height}%` }} />
        ))}
      </div>
    </div>
  );
}
