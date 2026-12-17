import { Link } from "@tanstack/react-router";
import logo from "@/assets/depthlens-logo.png.asset.json";
import { AuthFlowPanel } from "./AuthFlowPanel";

/** Shared frame for login, register and the other account pages: a slim top bar, the form on a plain panel and,
 *  with `previews`, the landing's terminal previews in a side column (phones: form first, previews below). */
export function AuthFrame({ children, previews = false }: { children: React.ReactNode; previews?: boolean }) {
  return (
    <div className="dl-site au-site flex min-h-dvh flex-col">
      <header className="au-top">
        <div className="lp3-wrap flex h-14 items-center justify-between">
          <Link to="/" className="flex items-center gap-2.5" aria-label="DepthLens home">
            <span className="s-logo rounded-md"><img src={logo.url} alt="" className="size-7 rounded-md" /></span>
            <span className="text-[15px] font-semibold tracking-tight">Depth<span className="s-gold">Lens</span></span>
          </Link>
          <Link to="/" className="lp3-navlink text-sm">← Back to home</Link>
        </div>
      </header>
      {previews ? (
        <main className="au-split flex-1">
          <div className="au-form-col"><div className="au-card au-enter">{children}</div></div>
          <aside className="au-side"><AuthFlowPanel /></aside>
        </main>
      ) : (
        <main className="flex flex-1 items-start justify-center px-4 py-12 sm:items-center">
          <div className="au-card au-card-boxed au-enter">{children}</div>
        </main>
      )}
    </div>
  );
}

export function AuthShell({ title, subtitle, children, previews = false }: { title: string; subtitle: string; children: React.ReactNode; previews?: boolean }) {
  return (
    <AuthFrame previews={previews}>
      <h1 className="au-title">{title}</h1>
      <p className="au-sub">{subtitle}</p>
      {children}
    </AuthFrame>
  );
}

/** Shows the browser's validation message inline (red) instead of a bubble. */
export function invalidHandler(set: (m: string) => void) {
  return (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const el = e.target as HTMLInputElement;
    const name = el.labels?.[0]?.textContent ?? "Field";
    set(el.validity.valueMissing ? `${name} is required.` : el.validity.typeMismatch ? "Enter a valid email address." : el.validity.tooShort ? `${name} must be at least ${el.minLength} characters.` : el.validationMessage);
  };
}
