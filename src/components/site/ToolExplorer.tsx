import { useState, type CSSProperties } from 'react';
import { ArrowRight } from 'lucide-react';
import { MiniClip } from './MiniClip';
import { TOOL_ICONS } from './ToolIcons';
import type { ClipKind } from '@/lib/landing-clips';

export type ToolInfo = { kind: ClipKind; tool: string; name: string; title: string; text: string; bullets: string[] };
export type Suite = { id: string; code: string; name: string; text: string; kinds: string[] };

/** Landing tool explorer: one grouped tool list and one large preview panel (only the selected tool's preview runs).
 *  The tool list is a tab strip above the panel; on desktop the preview sits left and its details in a right column. */
export function ToolExplorer({ tools, suites, tags, onOpen }: { tools: ToolInfo[]; suites: Suite[]; tags: Record<string, string>; onOpen: (tool: string) => void }) {
  const [active, setActive] = useState<ClipKind>(tools[0]!.kind);
  const t = tools.find(x => x.kind === active) ?? tools[0]!;
  const index = tools.indexOf(t);
  const Icon = TOOL_ICONS[t.kind];
  return (
    <div className="lp3-explorer">
      <nav aria-label="Order flow tools" className="lp3-xnav">
        {suites.map(g => (
          <div key={g.id} className="lp3-xgroup">
            <p className="lp3-xgroup-head">{g.name}</p>
            <ul>
              {g.kinds.map(k => {
                const tool = tools.find(x => x.kind === k);
                if (!tool) return null;
                const I = TOOL_ICONS[tool.kind];
                const on = tool.kind === active;
                return (
                  <li key={k}>
                    <button type="button" aria-pressed={on} aria-controls="lp3-xpanel" onClick={() => setActive(tool.kind)} className="lp3-xbtn">
                      {I && <I className="lp3-xbtn-ico" />}
                      <span className="min-w-0 flex-1">
                        <span className="lp3-xbtn-name">{tool.name}</span>
                        <span className="lp3-xbtn-tag">{tags[tool.kind]}</span>
                      </span>
                    </button>
                  </li>);
              })}
            </ul>
          </div>))}
      </nav>
      <section id="lp3-xpanel" aria-label={`${t.name} details`} className="lp3-xpanel">
        <div key={t.kind} className="lp3-xfade">
          <MiniClip kind={t.kind} label={t.name} />
          <div className="lp3-xbody">
            <div>
              <p className="lp3-xmeta">{Icon && <Icon className="size-4" />}<span>{String(index + 1).padStart(2, '0')}</span>{t.name}</p>
              <h3 className="lp3-xtitle">{t.title}</h3>
              <p className="lp3-xtext">{t.text}</p>
            </div>
            <ul className="lp3-xlist">{t.bullets.map((b, i) => <li key={b} style={{ '--i': i } as CSSProperties}>{b}</li>)}</ul>
            <button type="button" onClick={() => onOpen(t.tool)} className="s-btn s-btn-secondary lp3-btn-arrow lp3-xopen h-10 px-4">Open {t.name} in the terminal <ArrowRight className="size-4" aria-hidden /></button>
          </div>
        </div>
      </section>
    </div>
  );
}
