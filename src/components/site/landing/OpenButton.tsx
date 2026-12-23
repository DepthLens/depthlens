import type { ReactNode } from "react";

/** "Open terminal" style action: a button inside the app, a new-tab link in the standalone preview. */
export type OpenProps = { onOpen?: () => void; href?: string };

export function OpenButton({
  onOpen,
  href,
  className,
  children,
}: OpenProps & { className: string; children: ReactNode }) {
  if (href)
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className={className}>
        {children}
      </a>
    );
  return (
    <button type="button" onClick={onOpen} className={className}>
      {children}
    </button>
  );
}

/** Arrow that slides on hover (the buttons' own small motion). */
export function Arrow() {
  return (
    <svg className="lp6-arrow" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <path d="M3 8h9M8.5 4.5 12 8l-3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}
