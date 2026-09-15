import Slider from './Slider';
import type { View } from '../model/buildView';

/* Traffic volume by vehicle class, ±100%. Shared by Control levers and the QGIS map. */
export default function ClassTrafficLevers({ v, compact }: { v: View; compact?: boolean }) {
  return (
    <div className={'ctl' + (compact ? ' compact' : '')}>
      {v.classTrafficRows.map(r => (
        <div key={r.key} className="ctl-row">
          <div className="ctl-head">
            <span className="swatch" style={{ background: r.color }} />
            <span className="ctl-name">{compact ? r.short : r.name}</span>
            <span className="ctl-count">{r.countLabel}</span>
            <b>{r.valueLabel}</b>
          </div>
          <Slider label={r.name + ' traffic volume'} value={r.value} min={-100} max={100} step={5} onChange={r.set} fill={r.fill} />
        </div>
      ))}
    </div>
  );
}
