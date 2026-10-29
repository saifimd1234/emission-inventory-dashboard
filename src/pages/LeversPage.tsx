import Slider from '../components/Slider';
import ClassTrafficLevers from '../components/ClassTrafficLevers';
import type { View } from '../model/buildView';

export default function LeversPage({ v }: { v: View }) {
  return (
    <div className="stack">
      <div className="levers-grid">

        <div className="blueprint panel">
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', marginBottom: 'var(--space-2)', flexWrap: 'wrap' }}>
            <h4 className="h4" style={{ whiteSpace: 'nowrap', marginRight: 'auto' }}>Control levers</h4>
            <button type="button" className="tab tab-xs" onClick={v.resetLevers}>Reset</button>
            <button type="button" className="tab tab-xs" onClick={v.openMap}>See it on the map</button>
          </div>
          <div className="meta pretty" style={{ marginBottom: 'var(--space-3)' }}>Each lever changes the fleet mix or the volume, then the model is re-run. Nothing is saved.</div>

          <div className="lever-list">
            {v.allLeverRows.map(l => (
              <div key={l.key} className="rule-row" style={{ padding: 'var(--space-3) 0' }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 'var(--space-3)' }}>
                  <div style={{ font: '500 14px/1.25 var(--font-body)', flex: 1 }}>{l.label}</div>
                  <div style={{ font: '600 14px/1 var(--font-body)', width: 48, textAlign: 'right' }}>{l.valueLabel}</div>
                </div>
                <Slider label={l.label} value={l.value} min={l.min} max={l.max} step={l.step} onChange={l.set} fill={l.fill} />
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 'var(--space-3)' }}>
                  <div className="small pretty" style={{ flex: 1 }}>{l.note}</div>
                  <div style={{ fontSize: 12, color: 'var(--color-neutral-600)', whiteSpace: 'nowrap' }}>{l.abateLabel}</div>
                </div>
                <div style={{ height: 4, borderRadius: 2, overflow: 'hidden', background: 'var(--color-neutral-100)', marginTop: 6 }}>
                  <div style={{ height: '100%', width: l.abateW, background: l.abateColor, transition: 'width .35s ease' }} />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="blueprint panel" style={{ display: 'flex', flexDirection: 'column' }}>
          <div className="panel-head">
            <div>
              <h4>Source apportionment under the scenario</h4>
              <div className="meta" style={{ marginTop: 2 }}>{v.scenarioMeta}</div>
            </div>
          </div>
          <div className="table-scroll-wrap">
            <div style={{ minWidth: 460 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 96px 1fr 84px', gap: 'var(--space-3)', alignItems: 'end', paddingBottom: 8, borderBottom: '1px solid var(--color-divider)' }}>
                <div className="th-lg">Category</div>
                <div className="th-lg r">Baseline</div>
                <div className="th-lg r">With levers</div>
                <div className="th-lg r">Change</div>
              </div>
              {v.scenarioRows.map(r => (
                <div key={r.key} className="rule-row" style={{ display: 'grid', gridTemplateColumns: '1fr 96px 1fr 84px', gap: 'var(--space-3)', alignItems: 'center', padding: '10px 0' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                    <span className="swatch" style={{ background: r.color }} />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ font: '500 14px/1.2 var(--font-body)' }}>{r.name}</div>
                      <div className="small" style={{ marginTop: 2 }}>{r.countLabel}</div>
                    </div>
                  </div>
                  <div className="r" style={{ fontSize: 14, color: 'var(--color-neutral-600)' }}>{r.baseLabel}</div>
                  <div className="r">
                    <div style={{ font: '600 15px/1 var(--font-body)' }}>{r.scenLabel}</div>
                    <div className="small" style={{ marginTop: 2 }}>{r.sharePct}</div>
                    <div style={{ height: 4, borderRadius: 2, overflow: 'hidden', background: 'var(--color-neutral-100)', marginTop: 6, position: 'relative' }}>
                      <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: r.baseW, background: 'var(--color-neutral-300)' }} />
                      <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: r.scenW, background: r.color, transition: 'width .3s ease' }} />
                    </div>
                  </div>
                  <div className="r" style={{ fontSize: 14, fontWeight: 500, color: r.deltaColor }}>{r.deltaLabel}</div>
                </div>
              ))}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 96px 1fr 84px', gap: 'var(--space-3)', borderTop: '1px solid var(--color-divider)', marginTop: 6, paddingTop: 10 }}>
                <div style={{ fontWeight: 600 }}>Corridor total</div>
                <div className="r" style={{ fontSize: 14, color: 'var(--color-neutral-600)' }}>{v.baselineLabel}</div>
                <div className="r hd" style={{ fontSize: 16 }}>{v.scenarioTotalLabel}</div>
                <div className="r" style={{ fontSize: 14, fontWeight: 500, color: v.totalDeltaColor }}>{v.totalDeltaLabel}</div>
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 'var(--space-5)', flexWrap: 'wrap', marginTop: 'var(--space-4)', paddingTop: 'var(--space-4)', borderTop: '1px solid var(--color-divider)' }}>
            <div style={{ width: 120, fontSize: 13, fontWeight: 600 }}>By engine stage, after levers</div>
            {v.stageScenario.map(s => (
              <div key={s.key} style={{ flex: 1, minWidth: 120 }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
                  <span className="swatch-stage" style={{ background: s.color }} />
                  <span style={{ font: '500 13px/1 var(--font-body)' }}>{s.label}</span>
                  <span style={{ font: '600 13px/1 var(--font-body)', marginLeft: 'auto' }}>{s.shareLabel}</span>
                </div>
                <div className="small pretty" style={{ marginTop: 4 }}>{s.valueLabel} · {s.deltaLabel}</div>
              </div>
            ))}
          </div>
          <p className="foot-note" style={{ marginTop: 'auto' }}>{v.overlapNote}</p>
        </div>
      </div>

      <div className="blueprint panel class-strip">
        <div className="panel-head" style={{ marginBottom: 'var(--space-2)' }}>
          <h4>Traffic by vehicle class</h4>
          <span className="meta pretty">Scales one class's count up or down on top of the levers above. The same sliders sit on the QGIS map, so the grid follows them.</span>
        </div>
        <ClassTrafficLevers v={v} />
      </div>

      <div className="blueprint panel">
        <div style={{ display: 'flex', alignItems: 'center', rowGap: 6, gap: 'var(--space-3)', flexWrap: 'wrap', marginBottom: 'var(--space-2)' }}>
          <h4 className="h4">Engine conversions, in vehicle numbers</h4>
          <span className="meta">{v.txMeta}</span>
          <button type="button" className="tab tab-xs" onClick={v.clearTransfers}>Clear</button>
        </div>
        <div className="meta pretty" style={{ marginBottom: 'var(--space-4)', maxWidth: 760 }}>The levers above work in percentages. This works in counts. A vehicle cannot be scrapped out of the corridor, only converted, so the class total is held fixed and a stated number of vehicles moves from one engine or fuel type to another. Petrol and diesel sit inside the BS stages until the register's fuel split is loaded; CNG and electric are already separate.</div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 'var(--space-5)' }}>
          {v.txClassTabs.map(t => (
            <button key={t.key} type="button" onClick={t.pick} aria-pressed={t.active} className={'tab' + (t.active ? ' on' : '')} style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 4, padding: '8px 12px', borderColor: t.active ? undefined : t.has ? 'var(--color-accent)' : undefined }}>
              <span>{t.label}</span>
              <span style={{ fontSize: 12, fontWeight: 400, color: t.active ? 'rgba(255,255,255,.8)' : 'var(--color-neutral-600)' }}>{t.countLabel}</span>
            </button>
          ))}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%, 430px),1fr))', gap: 'var(--space-6)', alignItems: 'stretch' }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 'var(--space-3)', marginBottom: 'var(--space-3)' }}>
              <div className="kicker">{v.txClassName} mix</div>
              <div className="meta">{v.txClassTotal} vehicles, fixed</div>
            </div>
            <div className="table-scroll-wrap">
              <div style={{ minWidth: 380 }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 62px 58px 62px 86px', gap: 'var(--space-3)', paddingBottom: 7, borderBottom: '1px solid var(--color-divider)' }}>
                  <div className="th" style={{ paddingBottom: 0 }}>Engine / fuel</div>
                  <div className="th r" style={{ paddingBottom: 0 }}>Now</div>
                  <div className="th r" style={{ paddingBottom: 0 }}>Change</div>
                  <div className="th r" style={{ paddingBottom: 0 }}>After</div>
                  <div className="th r" style={{ paddingBottom: 0 }}>{v.speciesLabel} after</div>
                </div>
                {v.txRows.map(r => (
                  <div key={r.key} className="rule-row" style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 62px 58px 62px 86px', gap: 'var(--space-3)', alignItems: 'center', padding: '9px 0' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                      <span className="swatch-stage" style={{ background: r.color }} />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ font: '500 14px/1.2 var(--font-body)' }}>{r.label}</div>
                        <div style={{ fontSize: 12, color: 'var(--color-neutral-600)', marginTop: 2 }}>{r.note}</div>
                      </div>
                    </div>
                    <div className="r" style={{ fontSize: 13, color: 'var(--color-neutral-600)' }}>{r.nowLabel}</div>
                    <div className="r" style={{ fontSize: 13, fontWeight: 500, color: r.changeColor }}>{r.changeLabel}</div>
                    <div className="r hd" style={{ fontSize: 14 }}>{r.afterLabel}</div>
                    <div className="r">
                      <div className="hd" style={{ fontSize: 14 }}>{r.emissionLabel}</div>
                      <div style={{ fontSize: 12, marginTop: 3, color: r.emissionDeltaColor }}>{r.emissionDelta}</div>
                    </div>
                  </div>
                ))}
                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 62px 58px 62px 86px', gap: 'var(--space-3)', borderTop: '1px solid var(--color-divider)', marginTop: 6, paddingTop: 10 }}>
                  <div style={{ fontWeight: 600 }}>{v.txClassName} total</div>
                  <div className="r" style={{ fontSize: 13, color: 'var(--color-neutral-600)' }}>{v.txClassTotal}</div>
                  <div className="r" style={{ fontSize: 13, color: 'var(--color-neutral-600)' }}>0</div>
                  <div className="r hd" style={{ fontSize: 14 }}>{v.txClassTotal}</div>
                  <div className="r hd" style={{ fontSize: 14 }}>{v.txClsEmScenLabel}</div>
                </div>
              </div>
            </div>
          </div>

          {/* The totals sit at the column's foot, level with the mix table's total row. */}
          <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
            <div className="kicker" style={{ marginBottom: 'var(--space-3)' }}>Conversions on {v.txClassName}s</div>
            {v.txItems.map(t => (
              <div key={t.id} style={{ background: 'var(--color-raised)', borderRadius: 'var(--radius-md)', padding: 'var(--space-3)', marginBottom: 8, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                  <select className="field-select sm" style={{ maxWidth: 186 }} value={t.from} onChange={e => t.setFrom(e.target.value)}>
                    {t.fromOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                  <span style={{ fontSize: 13, color: 'var(--color-neutral-600)' }}>→</span>
                  <select className="field-select sm" style={{ maxWidth: 186 }} value={t.to} onChange={e => t.setTo(e.target.value)}>
                    {t.toOptions.map(o => <option key={o.value} value={o.value} disabled={o.disabled}>{o.label}</option>)}
                  </select>
                  <input type="number" className="field-select sm" style={{ textAlign: 'right', width: 84, cursor: 'text' }} min={0} max={t.max} step={t.step} value={t.n} onChange={e => t.setN(Number(e.target.value))} />
                  <span style={{ fontSize: 12, color: 'var(--color-neutral-600)' }}>veh</span>
                  <button type="button" onClick={t.remove} title="Remove" aria-label="Remove conversion" className="tab tab-xs" style={{ width: 28, height: 28, padding: 0, marginLeft: 'auto' }}>×</button>
                </div>
                <Slider label="Vehicles converted" value={t.n} min={0} max={t.max} step={t.step} onChange={t.setN} fill={{ left: 0, width: t.fillW }} />
                <div className="small pretty">{t.note}</div>
              </div>
            ))}
            {v.txItems.length === 0 && (
              <div className="meta pretty" style={{ border: '1px dashed var(--color-control)', borderRadius: 'var(--radius-lg)', padding: 'var(--space-4)', marginBottom: 'var(--space-3)' }}>No conversion on this class yet. Add one to move a number of {v.txClassName}s from, say, BS-IV to electric or CNG, and read the new total on the left.</div>
            )}
            <button type="button" className="tab" style={{ marginBottom: 'var(--space-4)' }} onClick={v.addTransfer}>+ Add conversion</button>

            <div style={{ alignSelf: 'stretch', borderTop: '1px solid var(--color-divider)', marginTop: 'auto', paddingTop: 'var(--space-4)' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 'var(--space-4)' }}>
                <div>
                  <div className="eyebrow">{v.txClassName}s before conversion</div>
                  <div style={{ font: '500 16px/1 var(--font-body)', marginTop: 6 }}>{v.txClsEmBaseLabel}</div>
                </div>
                <div>
                  <div className="eyebrow">After conversion</div>
                  <div style={{ font: '500 16px/1 var(--font-body)', marginTop: 6, color: v.txClsDeltaColor }}>{v.txClsEmScenLabel} · {v.txClsDeltaLabel}</div>
                </div>
                <div>
                  <div className="eyebrow">Corridor, levers only</div>
                  <div style={{ font: '500 16px/1 var(--font-body)', marginTop: 6 }}>{v.txLeverOnlyLabel}</div>
                </div>
                <div>
                  <div className="eyebrow">Corridor with conversions</div>
                  <div style={{ font: '500 16px/1 var(--font-body)', marginTop: 6, color: v.txConvEffectColor }}>{v.txScenarioLabel} · {v.txConvEffectLabel}</div>
                </div>
              </div>
              <p className="small pretty" style={{ margin: 'var(--space-3) 0 0' }}>{v.txNote}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
