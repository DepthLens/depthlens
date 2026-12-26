import { useLayoutEffect, useRef, type HTMLAttributes } from "react";
import { glide } from "@/lib/motion";

/** A row of buttons, one of them active: when `value` changes, the accent highlight slides from the old button to the
 *  new one. Mark every button with data-glide={its value}; the active look stays on the buttons themselves. */
export function GlideRow({
  value,
  className = "",
  ...rest
}: { value: string } & HTMLAttributes<HTMLDivElement>) {
  const ref = useRef<HTMLDivElement>(null);
  const last = useRef(value);
  useLayoutEffect(() => {
    const from = last.current;
    last.current = value;
    if (from === value || !ref.current) return;
    const end = glide(ref.current, from, value);
    return () => end?.();
  }, [value]);
  return <div ref={ref} data-glide-row="" className={`relative ${className}`} {...rest} />;
}
