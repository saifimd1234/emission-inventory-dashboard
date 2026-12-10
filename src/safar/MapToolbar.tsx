/* A row of dropdown menus along the top of a SAFAR map: each is a button
   showing its current setting that opens a panel of controls over the map.
   One menu is open at a time; a click outside or Escape closes it. */
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon, type IconName } from './icons';

const Ctx = createContext<{ open: string | null; set: (id: string | null) => void }>({ open: null, set: () => {} });

export function MapToolbar({ label, children }: { label: string; children: ReactNode }) {
  const [open, set] = useState<string | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => { if (bar.current && !bar.current.contains(e.target as Node)) set(null); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') set(null); };
    document.addEventListener('pointerdown', down);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', down); document.removeEventListener('keydown', key); };
  }, [open]);
  return (
    <Ctx.Provider value={{ open, set }}>
      <div ref={bar} className="mtb" role="toolbar" aria-label={label}>{children}</div>
    </Ctx.Provider>
  );
}

export function MapMenu({ id, icon, title, value, width = 320, align = 'left', children }: {
  id: string; icon: IconName; title: string; value?: ReactNode; width?: number; align?: 'left' | 'right'; children: ReactNode
}) {
  const { open, set } = useContext(Ctx);
  const on = open === id;
  return (
    <div className={'mtb-menu' + (on ? ' open' : '')}>
      <button type="button" className="mtb-btn" aria-expanded={on} aria-haspopup="dialog" aria-controls={'mtb-' + id}
        onClick={() => set(on ? null : id)}>
        <Icon name={icon} size={15} />
        <span className="mtb-t">{title}</span>
        {value != null && <span className="mtb-v">{value}</span>}
        <svg className="mtb-caret" width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true"><path d="M2 3.5 5 6.5 8 3.5" /></svg>
      </button>
      {on && (
        <div id={'mtb-' + id} className={'mtb-pop ' + align} role="dialog" aria-label={title} style={{ width }}>
          {children}
        </div>
      )}
    </div>
  );
}

/* A titled group inside a menu panel. */
export function MenuGroup({ title, children, note }: { title: string; children: ReactNode; note?: ReactNode }) {
  return (
    <div className="mtb-group">
      <div className="mtb-group-h"><span className="eyebrow">{title}</span>{note && <span className="meta">{note}</span>}</div>
      {children}
    </div>
  );
}
