/* The right-hand control sidebar of the SAFAR pages. Like the navigation on
   the left, it collapses to a 56px rail; each section is a dropdown with a
   title and a one-line summary of its current setting. On the rail, a
   section's icon reopens the sidebar at that section. Open and closed state
   is kept per page in this browser. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon, type IconName } from './icons';

export interface ControlSection { id: string; icon: IconName; title: string; summary?: ReactNode; body: ReactNode; open?: boolean }

function readState(key: string): { open: boolean; sections: Record<string, boolean> } | null {
  try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; }
}

export default function ControlSidebar({ storeKey, title, subtitle, sections }: {
  storeKey: string; title: string; subtitle: string; sections: ControlSection[]
}) {
  const saved = useRef(readState(storeKey)).current;
  const [open, setOpen] = useState(saved?.open ?? true);
  const [shown, setShown] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(sections.map(s => [s.id, saved?.sections?.[s.id] ?? s.open ?? false])));
  const refs = useRef<Record<string, HTMLDetailsElement | null>>({});
  useEffect(() => {
    try { localStorage.setItem(storeKey, JSON.stringify({ open, sections: shown })); } catch { /* storage blocked */ }
  }, [storeKey, open, shown]);

  const jump = (id: string) => {
    setOpen(true);
    setShown(x => ({ ...x, [id]: true }));
    requestAnimationFrame(() => refs.current[id]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  };
  const toggle = (
    <button type="button" className="aside-toggle" onClick={() => setOpen(!open)}
      title={open ? 'Hide controls' : 'Show controls'} aria-label={open ? 'Hide controls' : 'Show controls'} aria-expanded={open}>
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
        <rect x="2" y="2.5" width="12" height="11" rx="1.5" />
        <path d="M10 2.5v11" />
      </svg>
    </button>
  );

  if (!open) {
    return (
      <aside className="cs closed" aria-label={title}>
        {toggle}
        <nav className="cs-rail">
          {sections.map(s => (
            <button key={s.id} type="button" className="nav-btn cs-rail-btn" title={s.title} aria-label={s.title} onClick={() => jump(s.id)}>
              <Icon name={s.icon} size={16} />
            </button>
          ))}
        </nav>
      </aside>
    );
  }
  return (
    <aside className="cs open" aria-label={title}>
      <header className="cs-head">
        <div>
          <h2>{title}</h2>
          <p className="meta">{subtitle}</p>
        </div>
        {toggle}
      </header>
      <div className="cs-tools">
        <button type="button" className="crumb-link" onClick={() => setShown(Object.fromEntries(sections.map(s => [s.id, true])))}>Open all</button>
        <button type="button" className="crumb-link" onClick={() => setShown(Object.fromEntries(sections.map(s => [s.id, false])))}>Close all</button>
      </div>
      {sections.map(s => (
        <details key={s.id} ref={el => { refs.current[s.id] = el; }} className="blueprint panel gis-panel cs-sec" open={!!shown[s.id]}
          onToggle={e => { const o = (e.currentTarget as HTMLDetailsElement).open; if (o !== !!shown[s.id]) setShown(x => ({ ...x, [s.id]: o })); }}>
          <summary>
            <span className="cs-ic"><Icon name={s.icon} size={16} /></span>
            <span className="cs-t"><h3>{s.title}</h3>{s.summary && <span className="meta">{s.summary}</span>}</span>
          </summary>
          <div className="cs-body">{s.body}</div>
        </details>
      ))}
    </aside>
  );
}
