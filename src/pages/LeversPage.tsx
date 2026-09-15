import Slider from '../components/Slider';
import ClassTrafficLevers from '../components/ClassTrafficLevers';
import type { View } from '../model/buildView';

export default function LeversPage({ v }: { v: View }) {
  return (
    <div className="stack">
      <div className="levers-grid">

        <div className="blueprint panel">
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 'var(--space-3)', marginBottom: 'var(--space-2)' }}>
            <h4 className="h4" style={{ whiteSpace: 'nowrap' }}>Control levers</h4>
            <button type="button" className="tab tab-xs" onClick={v.resetLevers}>Reset</button>
            <button type="button" className="tab tab-xs" style={{ marginLeft: 'auto' }} onClick={v.openMap}>See it on the QGIS map →</button>
          </div>
          <div className="meta pretty" style={{ marginBottom: 'var(--space-3)' }}>Each lever changes the fleet mix or the volume, then the model is re-run. Nothing is saved.</div>

          <div style={{ display: 'flex', flexDirection: 'column' }}>
            {v.allLeverRows.map(l => (
              <div key={l.key} className="rule-row" style={{ padding: 'var(--space-2) 0' }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 'var(--space-3)' }}>
                  <div style={{ font: '600 13px/1.15 var(--font-heading)', flex: 1 }}>{l.label}</div>
                  <div style={{ font: '600 14px/1 var(--font-heading)', color: 'var(--color-accent-700)', width: 48, textAlign: 'right' }}>{l.valueLabel}</div>
                </div>
                <Slider label={l.label} value={l.value} min={l.min} max={l.max} step={l.step} onChange={l.set} fill={l.fill} />
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 'var(--space-3)' }}>
                  <div className="small pretty" style={{ flex: 1 }}>{l.note}</div>
                  <div style={{ fontSize: 10.5, color: 'var(--color-neutral-800)', whiteSpace: 'nowrap' }}>{l.abateLabel}</div>
                </div>
                <div style={{ height: 4, background: 'rgba(29,31,32,.05)', marginTop: 4 }}>
                  <div style={{ height: '100%', width: l.abateW, background: l.abateColor, transition: 'width .35s ease' }} />
                </div>
              </div>
            ))}
          </div>

          <div style={{ borderTop: '1px solid var(--color-divider)', marginTop: 'var(--space-4)', paddingTop: 'var(--space-4)' }}>
            <div className="kicker">Traffic by vehicle class</div>
            <div className="meta pretty" style={{ margin: '6px 0 var(--space-2)' }}>Scales one class's count up or down on top of the levers above. The same sliders sit on the QGIS map, so the grid follows them.</div>
            <ClassTrafficLevers v={v} />
          </div>

          <div style={{ borderTop: '1px solid var(--color-divider)', marginTop: 'var(--space-4)', paddingTop: 'var(--space-4)' }}>
            <div className="kicker">Combined effect</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-4)', marginTop: 'var(--space-3)' }}>
              <div>
                <div className="eyebrow">Baseline</div>
                <div style={{ font: '600 15px/1 var(--font-heading)', marginTop: 4 }}>{v.baselineLabel}</div>
              </div>
              <div>
                <div className="eyebrow">With levers</div>
                <div style={{ font: '600 15px/1 var(--font-heading)', color: 'var(--color-accent-800)', marginTop: 4 }}>{v.scenarioTotalLabel}</div>
              </div>
            </div>
            <p className="pretty" style={{ margin: 'var(--space-3) 0 0', fontSize: 11, color: 'var(--color-neutral-800)' }}>{v.overlapNote}</p>
          </div>
        </div>

        <div className="blueprint panel">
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
                      <div style={{ font: '600 13.5px/1.15 var(--font-heading)' }}>{r.name}</div>
                      <div className="small" style={{ marginTop: 2 }}>{r.countLabel}</div>
                    </div>
                  </div>
                  <div className="r hd" style={{ fontSize: 13, color: 'var(--color-neutral-700)' }}>{r.baseLabel}</div>
                  <div className="r">
                    <div style={{ font: '600 15px/1 var(--font-heading)', color: r.color }}>{r.scenLabel}</div>
                    <div className="small" style={{ marginTop: 2 }}>{r.sharePct}</div>
                    <div style={{ height: 5, background: 'rgba(29,31,32,.05)', marginTop: 5, position: 'relative' }}>
                      <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: r.baseW, background: 'rgba(29,31,32,.22)' }} />
                      <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: r.scenW, background: r.color, transition: 'width .3s ease' }} />
                    </div>
                  </div>
                  <div className="r hd" style={{ fontSize: 13.5, color: r.deltaColor }}>{r.deltaLabel}</div>
                </div>
              ))}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 96px 1fr 84px', gap: 'var(--space-3)', borderTop: '1px solid var(--color-divider)', marginTop: 6, paddingTop: 10 }}>
                <div className="th-lg">Corridor total</div>
                <div className="r hd" style={{ fontSize: 13.5, color: 'var(--color-neutral-700)' }}>{v.baselineLabel}</div>
                <div className="r hd" style={{ fontSize: 13.5, color: 'var(--color-accent-800)' }}>{v.scenarioTotalLabel}</div>
                <div className="r hd" style={{ fontSize: 13.5, color: v.totalDeltaColor }}>{v.totalDeltaLabel}</div>
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 'var(--space-5)', flexWrap: 'wrap', marginTop: 'var(--space-4)', paddingTop: 'var(--space-4)', borderTop: '1px solid var(--color-divider)' }}>
            <div className="eyebrow" style={{ width: 120, letterSpacing: '.09em' }}>By engine stage<br />after levers</div>
            {v.stageScenario.map(s => (
              <div key={s.key} style={{ flex: 1, minWidth: 120 }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
                  <span className="swatch-stage" style={{ background: s.color }} />
                  <span style={{ font: '600 13px/1 var(--font-heading)' }}>{s.label}</span>
                  <span style={{ font: '600 13px/1 var(--font-heading)', color: 'var(--color-accent-700)', marginLeft: 'auto' }}>{s.shareLabel}</span>
                </div>
                <div className="small pretty" style={{ marginTop: 4 }}>{s.valueLabel} · {s.deltaLabel}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="blueprint panel">
        <div style={{ display: 'flex', alignItems: 'flex-start', rowGap: 6, gap: 'var(--space-3)', flexWrap: 'wrap', marginBottom: 'var(--space-2)' }}>
          <h4 className="h4">Engine conversions, in vehicle numbers</h4>
          <span className="meta">{v.txMeta}</span>
          <button type="button" className="tab tab-xs" onClick={v.clearTransfers}>Clear</button>
        </div>
        <div className="meta pretty" style={{ marginBottom: 'var(--space-4)', maxWidth: 760 }}>The levers above work in percentages. This works in counts. A vehicle cannot be scrapped out of the corridor, only converted, so the class total is held fixed and a stated number of vehicles moves from one engine or fuel type to another. Petrol and diesel sit inside the BS stages until the register's fuel split is loaded; CNG and electric are already separate.</div>

        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 'var(--space-4)' }}>
          {v.txClassTabs.map(t => (
            <button key={t.key} type="button" onClick={t.pick} style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 3, font: '600 12.5px/1.1 var(--font-heading)', padding: '7px 11px', cursor: 'pointer', border: '1px solid ' + (t.active ? '#9c2a1f' : t.has ? 'var(--color-accent-400)' : 'var(--color-divider)'), background: t.active ? '#9c2a1f' : 'transparent', color: t.active ? 'var(--color-bg)' : 'var(--color-text)' }}>
              <span>{t.label}</span>
              <span style={{ fontSize: 11, fontWeight: 400, letterSpacing: '.03em', color: t.active ? 'rgba(255,255,255,.85)' : 'var(--color-neutral-700)' }}>{t.countLabel}</span>
            </button>
          ))}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%, 430px),1fr))', gap: 'var(--space-6)', alignItems: 'start' }}>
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
                        <div style={{ font: '600 13px/1.15 var(--font-heading)' }}>{r.label}</div>
                        <div style={{ fontSize: 11, color: 'var(--color-neutral-700)', marginTop: 2 }}>{r.note}</div>
                      </div>
                    </div>
                    <div className="r" style={{ fontSize: 12.5, color: 'var(--color-neutral-700)' }}>{r.nowLabel}</div>
                    <div className="r hd" style={{ fontSize: 12.5, color: r.changeColor }}>{r.changeLabel}</div>
                    <div className="r hd" style={{ fontSize: 13.5 }}>{r.afterLabel}</div>
                    <div className="r">
                      <div className="hd" style={{ fontSize: 13, color: 'var(--color-accent-800)' }}>{r.emissionLabel}</div>
                      <div style={{ fontSize: 11, marginTop: 3, color: r.emissionDeltaColor }}>{r.emissionDelta}</div>
                    </div>
                  </div>
                ))}
                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 62px 58px 62px 86px', gap: 'var(--space-3)', borderTop: '1px solid var(--color-divider)', marginTop: 6, paddingTop: 10 }}>
                  <div className="th-lg">{v.txClassName} total</div>
                  <div className="r hd" style={{ fontSize: 13, color: 'var(--color-neutral-700)' }}>{v.txClassTotal}</div>
                  <div className="r" style={{ fontSize: 12, color: 'var(--color-neutral-600)' }}>0</div>
                  <div className="r hd" style={{ fontSize: 13.5 }}>{v.txClassTotal}</div>
                  <div className="r hd" style={{ fontSize: 13, color: 'var(--color-accent-800)' }}>{v.txClsEmScenLabel}</div>
                </div>
              </div>
            </div>
          </div>

          <div style={{ minWidth: 0 }}>
            <div className="kicker" style={{ marginBottom: 'var(--space-3)' }}>Conversions on {v.txClassName}s</div>
            {v.txItems.map(t => (
              <div key={t.id} style={{ border: '1px solid var(--color-divider)', padding: 'var(--space-3)', marginBottom: 8, display: 'flex', flexDirection: 'column', gap: 9 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                  <select className="field-select sm" style={{ maxWidth: 186 }} value={t.from} onChange={e => t.setFrom(e.target.value)}>
                    {t.fromOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                  <span style={{ fontSize: 13, color: 'var(--color-neutral-600)' }}>→</span>
                  <select className="field-select sm" style={{ maxWidth: 186 }} value={t.to} onChange={e => t.setTo(e.target.value)}>
                    {t.toOptions.map(o => <option key={o.value} value={o.value} disabled={o.disabled}>{o.label}</option>)}
                  </select>
                  <input type="number" className="field-select sm" style={{ textAlign: 'right', width: 84, cursor: 'text' }} min={0} max={t.max} step={t.step} value={t.n} onChange={e => t.setN(Number(e.target.value))} />
                  <span style={{ fontSize: 10, color: 'var(--color-neutral-600)' }}>veh</span>
                  <button type="button" onClick={t.remove} title="Remove" style={{ font: '600 13px/1 var(--font-heading)', width: 24, height: 24, flex: 'none', cursor: 'pointer', border: '1px solid var(--color-divider)', background: 'transparent', color: 'var(--color-neutral-700)' }}>×</button>
                </div>
                <Slider label="Vehicles converted" value={t.n} min={0} max={t.max} step={t.step} onChange={t.setN} fill={{ left: 0, width: t.fillW }} />
                <div className="small pretty">{t.note}</div>
              </div>
            ))}
            {v.txItems.length === 0 && (
              <div className="meta pretty" style={{ border: '1px dashed var(--color-divider)', padding: 'var(--space-4)', marginBottom: 8 }}>No conversion on this class yet. Add one to move a number of {v.txClassName}s from, say, BS-IV to electric or CNG, and read the new total on the left.</div>
            )}
            <button type="button" className="tab" style={{ fontSize: 11 }} onClick={v.addTransfer}>+ Add conversion</button>

            <div style={{ borderTop: '1px solid var(--color-divider)', marginTop: 'var(--space-4)', paddingTop: 'var(--space-4)' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 'var(--space-4)' }}>
                <div>
                  <div className="eyebrow">{v.txClassName}s before conversion</div>
                  <div style={{ font: '600 15px/1 var(--font-heading)', marginTop: 4 }}>{v.txClsEmBaseLabel}</div>
                </div>
                <div>
                  <div className="eyebrow">After conversion</div>
                  <div style={{ font: '600 15px/1 var(--font-heading)', marginTop: 4, color: v.txClsDeltaColor }}>{v.txClsEmScenLabel} · {v.txClsDeltaLabel}</div>
                </div>
                <div>
                  <div className="eyebrow">Corridor, levers only</div>
                  <div style={{ font: '600 15px/1 var(--font-heading)', marginTop: 4 }}>{v.txLeverOnlyLabel}</div>
                </div>
                <div>
                  <div className="eyebrow">Corridor with conversions</div>
                  <div style={{ font: '600 15px/1 var(--font-heading)', marginTop: 4, color: v.txConvEffectColor }}>{v.txScenarioLabel} · {v.txConvEffectLabel}</div>
                </div>
              </div>
              <p className="pretty" style={{ margin: 'var(--space-3) 0 0', fontSize: 11, color: 'var(--color-neutral-800)' }}>{v.txNote}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
