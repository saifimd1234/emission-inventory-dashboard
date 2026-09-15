import type { SetState } from '../App';
import JunctionMap from '../components/JunctionMap';
import type { AppState, View } from '../model/buildView';

export default function DashboardPage({ state, setState, v }: { state: AppState; setState: SetState; v: View }) {
  const sortColor = (k: string) => state.matrixSort === k ? 'var(--color-accent-700)' : 'var(--color-neutral-600)';
  return (
    <div className="stack">
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))', gap: 'var(--space-4)' }}>
        {v.kpis.map(k => (
          <div key={k.kicker} className="blueprint" style={{ padding: 'var(--space-4)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)', minHeight: 104 }}>
            <div style={{ font: '700 11.5px/1.2 var(--font-heading)', letterSpacing: '.12em', textTransform: 'uppercase', color: 'var(--color-accent-700)' }}>{k.kicker}</div>
            {k.filter.length > 0 && (
              <div style={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>
                {k.filter.map(fl => <button key={fl.label} type="button" className={'chip' + (fl.active ? ' on' : '')} onClick={fl.pick}>{fl.label}</button>)}
              </div>
            )}
            <div style={{ marginTop: 'auto' }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 5 }}>
                <span style={{ font: '700 36px/.9 var(--font-heading)', letterSpacing: '-.01em' }}>{k.value}</span>
                <span style={{ font: '600 12px/1 var(--font-heading)', color: 'var(--color-neutral-700)' }}>{k.unit}</span>
              </div>
              <div className="pretty" style={{ fontSize: 10.5, color: 'var(--color-neutral-700)', marginTop: 5 }}>{k.sub}</div>
            </div>
          </div>
        ))}
      </div>

      <div className="row-wrap">
        <div className="blueprint panel" style={{ flex: '1 1 440px', display: 'flex', flexDirection: 'column' }}>
          <div className="panel-head">
            <h4>Source apportionment</h4>
            <span className="meta">{v.apportionMeta}</span>
            <div style={{ marginLeft: 'auto', display: 'flex', gap: 2 }}>
              <button type="button" className={'tab' + (v.isMatrix ? ' on' : '')} onClick={() => setState({ view: 'matrix' })}>Class × stage</button>
              <button type="button" className={'tab' + (!v.isMatrix ? ' on' : '')} onClick={() => setState({ view: 'bars' })}>Stacked</button>
            </div>
          </div>

          {v.isMatrix ? (
            <div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 150px 180px', gap: 'var(--space-3)', alignItems: 'end', paddingBottom: 9 }}>
                <div className="th-lg">Category</div>
                <div className="th-lg r" style={{ cursor: 'pointer', color: sortColor('number') }} onClick={() => setState({ matrixSort: 'number' })}>Number ▾</div>
                <div className="th-lg r" style={{ cursor: 'pointer', color: sortColor('emission') }} onClick={() => setState({ matrixSort: 'emission' })}>Emission ▾</div>
              </div>
              {v.matrixRows.map(r => (
                <div key={r.key} style={{ display: 'grid', gridTemplateColumns: '1fr 150px 180px', gap: 'var(--space-3)', alignItems: 'center', padding: '7px 12px', marginTop: 2, background: r.color + '14', borderLeft: '3px solid ' + r.color }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                    <span className="swatch" style={{ background: r.color }} />
                    <span style={{ font: '600 14px/1.2 var(--font-heading)' }}>{r.name}</span>
                  </div>
                  <div className="r" style={{ font: '600 18px/1 var(--font-heading)', color: 'var(--color-neutral-800)' }}>{r.numberLabel}</div>
                  <div className="r">
                    <div style={{ font: '600 18px/1 var(--font-heading)', color: r.color }}>{r.emissionPctLabel}</div>
                    <div style={{ fontSize: 10, color: 'var(--color-neutral-600)', marginTop: 3 }}>{r.emissionUnitLabel}</div>
                  </div>
                </div>
              ))}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 150px 180px', gap: 'var(--space-3)', borderTop: '1px solid var(--color-divider)', marginTop: 6, paddingTop: 10 }}>
                <div className="th-lg">Total transport emission</div>
                <div className="r hd" style={{ fontSize: 14 }}>100%</div>
                <div className="r hd" style={{ fontSize: 14 }}>{v.gridTotalLabel}</div>
              </div>
            </div>
          ) : (
            <div>
              <div style={{ display: 'flex', gap: 'var(--space-4)', flexWrap: 'wrap', marginBottom: 'var(--space-4)' }}>
                {v.stageHead.map(s => (
                  <div key={s.key} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span className="swatch-stage" style={{ background: s.color }} />
                    <span style={{ fontSize: 10.5, color: 'var(--color-neutral-800)' }}>{s.label}</span>
                  </div>
                ))}
              </div>
              {v.barRows.map(r => (
                <div key={r.key} className="rule-row" style={{ display: 'grid', gridTemplateColumns: '132px 1fr 78px 52px', gap: 'var(--space-3)', alignItems: 'center', padding: '8px 0' }}>
                  <div>
                    <div style={{ font: '600 13px/1.1 var(--font-heading)' }}>{r.name}</div>
                    <div className="small" style={{ marginTop: 2 }}>{r.countLabel}</div>
                  </div>
                  <div style={{ height: 26, background: 'rgba(29,31,32,.04)', border: '1px solid rgba(29,31,32,.09)', position: 'relative' }}>
                    <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: r.width, display: 'flex', transition: 'width .35s ease' }}>
                      {r.segs.map(g => <div key={g.key} title={g.title} style={{ width: g.width, background: g.color, height: '100%' }} />)}
                    </div>
                  </div>
                  <div className="r hd" style={{ fontSize: 13 }}>{r.totalLabel}</div>
                  <div className="r" style={{ fontSize: 11, color: 'var(--color-neutral-700)' }}>{r.shareLabel}</div>
                </div>
              ))}
            </div>
          )}
          <p className="foot-note">{v.apportionRead}</p>
        </div>

        <div className="blueprint" style={{ padding: 0, flex: '1 1 330px', minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          <div style={{ padding: 'var(--space-4) var(--space-4) var(--space-3)' }}>
            <h4 className="h4">Cell geography — emission map of city</h4>
            <div className="meta" style={{ marginTop: 3 }}>Selected cell: {v.selectedName}</div>
          </div>
          <div style={{ flex: '1 1 auto', minHeight: 260, overflow: 'hidden', position: 'relative', borderTop: '1px solid var(--color-divider)', borderBottom: '1px solid var(--color-divider)' }}>
            <JunctionMap species={state.species} selected={state.selected} onSelect={id => setState({ selected: id })} />
          </div>
          <div className="meta pretty" style={{ padding: 'var(--space-3) var(--space-4)' }}>
            Shading follows the baseline run. For the city-wide road and junction grid, open <a href="#" onClick={e => { e.preventDefault(); setState({ nav: 'gis' }); }}>QGIS map</a>.
          </div>
        </div>
      </div>

      <div className="row-wrap">
        <div className="blueprint panel" style={{ flex: '1 1 440px', display: 'flex', flexDirection: 'column' }}>
          <div className="panel-head">
            <h4>Hotspot ranking</h4>
            <span className="meta">{v.speciesLabel} by cell · click to select</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '16px 1fr 82px 62px 72px', gap: 'var(--space-3)' }}>
            <div /><div className="th">Cell</div><div className="th r">{v.unitLabel}</div><div className="th r">Share</div><div className="th r">g/veh-km</div>
          </div>
          {v.hotspots.map(h => (
            <div key={h.id} onClick={h.pick} className="rule-row" style={{ display: 'grid', gridTemplateColumns: '16px 1fr 82px 62px 72px', gap: 'var(--space-3)', alignItems: 'center', padding: '7px 0', cursor: 'pointer', background: h.selected ? 'rgba(156,42,31,.09)' : 'transparent' }}>
              <span style={{ width: 13, height: 13, background: h.color, border: '1px solid rgba(29,31,32,.35)' }} />
              <div>
                <div style={{ font: '600 12.5px/1.1 var(--font-heading)' }}>{h.name}</div>
                <div className="small" style={{ marginTop: 2 }}>{h.meta}</div>
              </div>
              <div className="r hd" style={{ fontSize: 12.5 }}>{h.valueLabel}</div>
              <div className="r" style={{ fontSize: 11.5, color: 'var(--color-neutral-800)' }}>{h.shareLabel}</div>
              <div className="r" style={{ fontSize: 11.5, color: 'var(--color-neutral-800)' }}>{h.intensityLabel}</div>
            </div>
          ))}
          <p className="meta pretty" style={{ margin: 'var(--space-4) 0 0', paddingTop: 'var(--space-3)', borderTop: '1px solid var(--color-divider)', marginTop: 'auto' }}>
            Cell shares come from the PM2.5 distribution tilted by each cell's heavy-vehicle fraction, so freight-heavy cells carry more NOx and black carbon.
          </p>
        </div>

        <div className="blueprint panel" style={{ flex: '1 1 480px' }}>
          <div className="panel-head">
            <h4>Gridded inventory, cell × hour</h4>
            <span className="meta">{v.speciesLabel} · current hour outlined</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '132px 1fr', gap: 'var(--space-3)', alignItems: 'center' }}>
            <div />
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(24,1fr)', gap: 1 }}>
              {v.hourHead.map((h, i) => (
                <div key={i} style={{ fontSize: 8.5, textAlign: 'center', color: h.current ? 'var(--color-text)' : 'var(--color-neutral-600)', fontWeight: h.current ? 700 : 400, paddingBottom: 4 }}>{h.label}</div>
              ))}
            </div>
          </div>
          {v.heatRows.map(r => (
            <div key={r.id} style={{ display: 'grid', gridTemplateColumns: '132px 1fr', gap: 'var(--space-3)', alignItems: 'center', marginTop: 2 }}>
              <div onClick={r.pick} style={{ font: '600 11.5px/1.1 var(--font-heading)', cursor: 'pointer', color: r.selected ? 'var(--color-accent-800)' : 'var(--color-text)' }}>{r.name}</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(24,1fr)', gap: 1 }}>
                {r.cells.map((c, ci) => (
                  <div key={ci} title={c.title} style={{ aspectRatio: '1', width: '100%', background: c.color, outline: c.current ? '1px solid #1a301d' : 'none', outlineOffset: -1 }} />
                ))}
              </div>
            </div>
          ))}
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-4)', flexWrap: 'wrap', marginTop: 'var(--space-4)', paddingTop: 'var(--space-3)', borderTop: '1px solid var(--color-divider)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              <span className="th" style={{ paddingBottom: 0 }}>Low</span>
              <div style={{ display: 'flex', gap: 2 }}>
                {v.legend.map(c => <span key={c} style={{ width: 19, height: 10, background: c, border: '1px solid rgba(29,31,32,.22)' }} />)}
              </div>
              <span className="th" style={{ paddingBottom: 0 }}>High</span>
            </div>
            <div style={{ fontSize: 10.5, color: 'var(--color-neutral-700)' }}>Hour-of-day profile is the corridor diurnal index applied to each cell; range {v.heatRangeLabel}.</div>
          </div>
        </div>
      </div>
    </div>
  );
}
