/* One or two lines under the map legend naming the junctions over the alert level. */
import type { JunctionPaint } from '../gis/engine';
import { alertJunctions, ALERT_G_HR } from '../gis/alerts';
import { fmtG } from '../gis/format';

export default function AlertNote({ junctions, names }: {
  junctions: JunctionPaint[] | undefined; names: { id: string; name: string }[];
}) {
  const hot = alertJunctions(junctions || []);
  if (!hot.length) return null;
  const top = hot[0], name = names.find(j => j.id === top.id)?.name || top.id;
  const one = hot.length === 1;
  return (
    <div className="gis-alert-note" role="status">
      <span className="gis-alert-mark" aria-hidden="true">!</span>
      <span>
        {one ? `${name} is over ${ALERT_G_HR} g/hr in its grid cell (${fmtG(top.load)}/hr).` : `${hot.length} junctions are over ${ALERT_G_HR} g/hr in their grid cell; highest is ${name} (${fmtG(top.load)}/hr).`}
        {' '}Check {one ? 'it' : 'these'} first.
      </span>
    </div>
  );
}
