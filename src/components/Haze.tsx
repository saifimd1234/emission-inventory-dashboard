/* A drifting veil of dusty, brownish-grey smog over a map. `on` fades it in or
   out. The India page hands it to the QGIS map when a city opens straight into
   it, so the haze is already thick on arrival and then thins out there. */
import { useEffect, useState } from 'react';

export const hazeHandoff = { pending: false };

export default function Haze({ on, arriving = false }: { on: boolean; arriving?: boolean }) {
  return (
    <div className={'haze' + (on ? ' on' : '') + (arriving ? ' arriving' : '')} aria-hidden="true">
      <i /><i /><i /><i /><i /><i /><i />
    </div>
  );
}

/* For a page that may be opened through the handoff: starts thick, then clears. */
export function useArrivalHaze() {
  const [thick] = useState(() => { const p = hazeHandoff.pending; hazeHandoff.pending = false; return p; });
  const [on, setOn] = useState(thick);
  useEffect(() => {
    if (!thick) return;
    const t = setTimeout(() => setOn(false), 350);
    return () => clearTimeout(t);
  }, [thick]);
  return { on, arriving: thick };
}
