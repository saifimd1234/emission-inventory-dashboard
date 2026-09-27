import type { ReactNode } from 'react';

/* Small pieces shared by the map pages' side panels and statistics. */

export function Row({ label, value, note, children }: { label: string; value: string; note?: string; children: ReactNode }) {
  return (
    <div className="gis-row">
      <div className="gis-row-head"><span>{label}</span><b>{value}</b></div>
      {children}
      {note && <div className="small pretty">{note}</div>}
    </div>
  );
}

export function Check({ on, set, disabled, children }: { on: boolean; set: (v: boolean) => void; disabled?: boolean; children: ReactNode }) {
  return (
    <label className={'gis-check' + (disabled ? ' off' : '')}>
      <input type="checkbox" checked={on} disabled={disabled} onChange={e => set(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}

export function Tile({ k, v, u, sub }: { k: string; v: string; u: string; sub: string }) {
  return (
    <div className="gis-tile">
      <div className="gis-tile-k">{k}</div>
      <div className="gis-tile-v"><span>{v}</span><small>{u}</small></div>
      <div className="small pretty">{sub}</div>
    </div>
  );
}
