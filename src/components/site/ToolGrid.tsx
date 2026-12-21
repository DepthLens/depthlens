import type { CSSProperties } from 'react';
import { ArrowRight } from 'lucide-react';
import { MiniClip } from './MiniClip';
import { TOOL_ICONS } from './ToolIcons';
import type { ClipKind } from '@/lib/landing-clips';

export type ToolInfo = { kind: ClipKind; tool: string; name: string; title: string; text: string; bullets: string[] };

/** Landing tool grid: every tool as its own card with a live demo preview. The first tool (Heatmap) is the large
 *  feature card with its full list; the last card spans two columns so the desktop grid closes evenly. Only the most
 *  visible preview animates (MiniClip handles that), the rest show their built frame. */
export function ToolGrid({ tools, tags, onOpen }: { tools: ToolInfo[]; tags: Record<string, string>; onOpen: (tool: string) => void }) {
  return (
    <ul className="lp4-tools">
      {tools.map((t, i) => {
        const Icon = TOOL_ICONS[t.kind];
        const lead = i === 0, wide = i === tools.length - 1;
        return (
          <li key={t.kind} data-reveal style={{ '--i': Math.min(i, 4) } as CSSProperties} className={`lp4-tool ${lead ? 'lp4-tool-lead' : ''} ${wide ? 'lp4-tool-wide' : ''}`}>
            <div className="lp4-tool-top">
              {Icon && <Icon className="lp4-tool-ico" />}
              <span className="lp4-tool-name">{t.name}</span>
              <span className="lp4-tool-tag">{tags[t.kind]}</span>
            </div>
            <div className="lp4-tool-clip"><MiniClip kind={t.kind} label={t.name} /></div>
            <div className="lp4-tool-body">
              <h3 className="lp4-tool-title">{t.title}</h3>
              <p className="lp4-tool-text">{t.text}</p>
              {lead && <ul className="lp4-tool-list">{t.bullets.map(b => <li key={b}>{b}</li>)}</ul>}
              <button type="button" onClick={() => onOpen(t.tool)} className="lp4-tool-open lp3-btn-arrow">Open {t.name} <ArrowRight className="size-3.5" aria-hidden /></button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
