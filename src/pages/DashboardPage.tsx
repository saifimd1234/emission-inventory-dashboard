import type { SetState } from '../App';
import JunctionMap from '../components/JunctionMap';
import type { AppState, View } from '../model/buildView';

export default function DashboardPage({ state, setState, v }: { state: AppState; setState: SetState; v: View }) {
  const sortColor = (k: string) => state.matrixSort === k ? 'var(--color-text)' : 'var(--color-neutral-600)';

  return (
    <div className="stack">
      {/* KPI Cards: Structured 4-column desktop / 2-column tablet & mobile grid */}
      <div className="dashboard-kpi-grid">
        {v.kpis.map(k => (
          <div key={k.kicker} className="blueprint kpi-card">
            <div className="meta" style={{ fontSize: 13, fontWeight: 500 }}>
              {k.kicker}
            </div>

            {k.filter.length > 0 && (
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', margin: '2px 0' }}>
                {k.filter.map(fl => (
                  <button
                    key={fl.label}
                    type="button"
                    className={'chip' + (fl.active ? ' on' : '')}
                    onClick={fl.pick}
                  >
                    {fl.label}
                  </button>
                ))}
              </div>
            )}

            <div style={{ marginTop: 'auto', paddingTop: 6 }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, flexWrap: 'wrap' }}>
                <span style={{ font: '500 30px/1 var(--font-heading)', letterSpacing: '-.02em', color: 'var(--color-text)' }}>
                  {k.value}
                </span>
                <span style={{ font: '400 14px/1 var(--font-body)', color: 'var(--color-neutral-600)' }}>
                  {k.unit}
                </span>
              </div>
              <div className="pretty" style={{ fontSize: 12, color: 'var(--color-neutral-600)', marginTop: 6, lineHeight: 1.4 }}>
                {k.sub}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Row 1: Source Apportionment (Left) & Cell Geography Map (Right) */}
      <div className="dashboard-split-grid">
        {/* Source Apportionment */}
        <div className="blueprint panel" style={{ display: 'flex', flexDirection: 'column' }}>
          <div className="panel-head">
            <div>
              <h4>Source apportionment</h4>
              <div className="meta" style={{ marginTop: 2 }}>{v.apportionMeta}</div>
            </div>
            <div style={{ display: 'flex', gap: 3, marginLeft: 'auto' }}>
              <button
                type="button"
                className={'tab' + (v.isMatrix ? ' on' : '')}
                onClick={() => setState({ view: 'matrix' })}
              >
                Class × stage
              </button>
              <button
                type="button"
                className={'tab' + (!v.isMatrix ? ' on' : '')}
                onClick={() => setState({ view: 'bars' })}
              >
                Stacked
              </button>
            </div>
          </div>

          {v.isMatrix ? (
            <div className="table-scroll-wrap" style={{ flex: 1 }}>
              <div className="table-scroll-inner-matrix">
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 120px 140px', gap: 'var(--space-3)', alignItems: 'end', paddingBottom: 8, borderBottom: '1px solid var(--color-divider)' }}>
                  <div className="th-lg">Category</div>
                  <div
                    className="th-lg r"
                    style={{ cursor: 'pointer', color: sortColor('number') }}
                    onClick={() => setState({ matrixSort: 'number' })}
                    title="Sort by counted vehicle percentage"
                  >
                    Number ▾
                  </div>
                  <div
                    className="th-lg r"
                    style={{ cursor: 'pointer', color: sortColor('emission') }}
                    onClick={() => setState({ matrixSort: 'emission' })}
                    title="Sort by emission contribution percentage"
                  >
                    Emission ▾
                  </div>
                </div>

                {v.matrixRows.map(r => (
                  <div
                    key={r.key}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '1fr 120px 140px',
                      gap: 'var(--space-3)',
                      alignItems: 'center',
                      padding: '10px 0',
                      borderTop: '1px solid var(--color-rule)'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                      <span className="swatch" style={{ background: r.color }} />
                      <span style={{ font: '500 14px/1.2 var(--font-body)' }}>{r.name}</span>
                    </div>
                    <div className="r" style={{ font: '400 15px/1 var(--font-body)', color: 'var(--color-neutral-700)' }}>
                      {r.numberLabel}
                    </div>
                    <div className="r">
                      <div style={{ font: '600 15px/1 var(--font-body)', color: 'var(--color-text)' }}>
                        {r.emissionPctLabel}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--color-neutral-600)', marginTop: 3 }}>
                        {r.emissionUnitLabel}
                      </div>
                    </div>
                  </div>
                ))}

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 120px 140px', gap: 'var(--space-3)', borderTop: '1px solid var(--color-divider)', paddingTop: 12 }}>
                  <div style={{ fontWeight: 600 }}>Total transport emission</div>
                  <div className="r hd" style={{ fontSize: 15 }}>100%</div>
                  <div className="r hd" style={{ fontSize: 15 }}>{v.gridTotalLabel}</div>
                </div>
              </div>
            </div>
          ) : (
            <div className="table-scroll-wrap" style={{ flex: 1 }}>
              <div className="table-scroll-inner-bars">
                <div style={{ display: 'flex', gap: 'var(--space-4)', flexWrap: 'wrap', marginBottom: 'var(--space-3)', paddingBottom: 'var(--space-2)', borderBottom: '1px solid var(--color-divider)' }}>
                  {v.stageHead.map(s => (
                    <div key={s.key} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span className="swatch-stage" style={{ background: s.color }} />
                      <span style={{ fontSize: 12, color: 'var(--color-neutral-700)', fontWeight: 500 }}>{s.label}</span>
                    </div>
                  ))}
                </div>

                {v.barRows.map(r => (
                  <div key={r.key} className="rule-row" style={{ display: 'grid', gridTemplateColumns: '124px 1fr 78px 52px', gap: 'var(--space-3)', alignItems: 'center', padding: '9px 0' }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ font: '500 14px/1.2 var(--font-body)' }}>{r.name}</div>
                      <div className="small" style={{ marginTop: 2 }}>{r.countLabel}</div>
                    </div>
                    <div style={{ height: 20, background: 'var(--color-neutral-100)', borderRadius: 3, overflow: 'hidden', position: 'relative' }}>
                      <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: r.width, display: 'flex', transition: 'width .35s ease' }}>
                        {r.segs.map(g => <div key={g.key} title={g.title} style={{ width: g.width, background: g.color, height: '100%', boxShadow: 'inset -1px 0 0 #fff' }} />)}
                      </div>
                    </div>
                    <div className="r hd" style={{ fontSize: 14 }}>{r.totalLabel}</div>
                    <div className="r" style={{ fontSize: 12, color: 'var(--color-neutral-600)' }}>{r.shareLabel}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <p className="foot-note" style={{ marginTop: 'auto' }}>{v.apportionRead}</p>
        </div>

        {/* Cell Geography (Map) */}
        <div className="blueprint panel" style={{ padding: 0, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          <div style={{ padding: 'var(--space-6) var(--space-6) var(--space-4)' }}>
            <h4 className="h4">Cell geography — emission map of city</h4>
            <div className="meta" style={{ marginTop: 4 }}>
              Selected cell: <strong>{v.selectedName}</strong>
            </div>
          </div>
          <div style={{ flex: '1 1 auto', minHeight: 320, overflow: 'hidden', position: 'relative', borderTop: '1px solid var(--color-rule)', borderBottom: '1px solid var(--color-rule)' }}>
            <JunctionMap species={state.species} selected={state.selected} onSelect={id => setState({ selected: id })} />
          </div>
          <div className="meta pretty" style={{ padding: 'var(--space-3) var(--space-6) var(--space-4)' }}>
            Shading follows the baseline run. For the city-wide road and junction grid, open{' '}
            <a href="#" onClick={e => { e.preventDefault(); setState({ nav: 'gis' }); }}>
              QGIS map
            </a>.
          </div>
        </div>
      </div>

      {/* Row 2: Hotspot ranking (Left) & Gridded Inventory (Right) */}
      <div className="dashboard-sub-grid">
        {/* Hotspot Ranking */}
        <div className="blueprint panel" style={{ display: 'flex', flexDirection: 'column' }}>
          <div className="panel-head">
            <div>
              <h4>Hotspot ranking</h4>
              <div className="meta" style={{ marginTop: 2 }}>{v.speciesLabel} by cell · click to select</div>
            </div>
          </div>

          <div className="table-scroll-wrap" style={{ flex: 1 }}>
            <div className="table-scroll-inner-hotspot">
              <div style={{ display: 'grid', gridTemplateColumns: '16px 1fr 84px 62px 74px', gap: 'var(--space-3)', paddingBottom: 6, borderBottom: '1px solid var(--color-divider)' }}>
                <div />
                <div className="th">Cell</div>
                <div className="th r">{v.unitLabel}</div>
                <div className="th r">Share</div>
                <div className="th r">g/veh-km</div>
              </div>

              {v.hotspots.map(h => (
                <div
                  key={h.id}
                  onClick={h.pick}
                  className="rule-row"
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '16px 1fr 84px 62px 74px',
                    gap: 'var(--space-3)',
                    alignItems: 'center',
                    padding: '8px 4px',
                    cursor: 'pointer',
                    background: h.selected ? 'var(--color-active)' : 'transparent',
                    borderRadius: 4,
                    transition: 'background .12s ease'
                  }}
                >
                  <span style={{ width: 12, height: 12, borderRadius: 2, background: h.color }} />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ font: '500 14px/1.2 var(--font-body)' }}>{h.name}</div>
                    <div className="small" style={{ marginTop: 2 }}>{h.meta}</div>
                  </div>
                  <div className="r hd" style={{ fontSize: 14 }}>{h.valueLabel}</div>
                  <div className="r" style={{ fontSize: 13, color: 'var(--color-neutral-700)' }}>{h.shareLabel}</div>
                  <div className="r" style={{ fontSize: 13, color: 'var(--color-neutral-700)' }}>{h.intensityLabel}</div>
                </div>
              ))}
            </div>
          </div>

          <p className="foot-note" style={{ marginTop: 'auto' }}>
            Cell shares come from the PM2.5 distribution tilted by each cell's heavy-vehicle fraction, so freight-heavy cells carry more NOx and black carbon.
          </p>
        </div>

        {/* Gridded inventory, cell × hour */}
        <div className="blueprint panel" style={{ display: 'flex', flexDirection: 'column' }}>
          <div className="panel-head">
            <div>
              <h4>Gridded inventory, cell × hour</h4>
              <div className="meta" style={{ marginTop: 2 }}>{v.speciesLabel} · current hour outlined</div>
            </div>
          </div>

          <div className="heatmap-scroll-wrap" style={{ flex: 1, display: 'flex' }}>
            <div className="heatmap-inner" style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '124px 1fr', gap: 'var(--space-3)', alignItems: 'center', marginBottom: 4 }}>
                <div />
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(24, 1fr)', gap: 1.5 }}>
                  {v.hourHead.map((h, i) => (
                    <div
                      key={i}
                      style={{
                        fontSize: 11,
                        textAlign: 'center',
                        color: h.current ? 'var(--color-text)' : 'var(--color-neutral-600)',
                        fontWeight: h.current ? 600 : 400,
                        paddingBottom: 3
                      }}
                    >
                      {h.label}
                    </div>
                  ))}
                </div>
              </div>

              {v.heatRows.map(r => (
                <div
                  key={r.id}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '124px 1fr',
                    gap: 'var(--space-3)',
                    alignItems: 'stretch',
                    flex: '1 1 0',
                    minHeight: 24,
                    marginTop: 3
                  }}
                >
                  <div
                    onClick={r.pick}
                    style={{
                      font: (r.selected ? '600' : '500') + ' 13px/1.2 var(--font-body)',
                      cursor: 'pointer',
                      alignSelf: 'center',
                      color: 'var(--color-text)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap'
                    }}
                    title={r.name}
                  >
                    {r.name}
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(24, 1fr)', gap: 2 }}>
                    {r.cells.map((c, ci) => (
                      <div
                        key={ci}
                        title={c.title}
                        style={{
                          minWidth: 14,
                          borderRadius: 2,
                          background: c.color,
                          outline: c.current ? '2px solid var(--color-ink)' : 'none',
                          outlineOffset: -1
                        }}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-4)', flexWrap: 'wrap', marginTop: 'var(--space-4)', paddingTop: 'var(--space-3)', borderTop: '1px solid var(--color-rule)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span className="th" style={{ paddingBottom: 0 }}>Low</span>
              <div style={{ display: 'flex', gap: 2 }}>
                {v.legend.map(c => (
                  <span key={c} style={{ width: 18, height: 10, borderRadius: 2, background: c }} />
                ))}
              </div>
              <span className="th" style={{ paddingBottom: 0 }}>High</span>
            </div>
            <div style={{ fontSize: 12, color: 'var(--color-neutral-600)' }}>
              Hour-of-day corridor diurnal range {v.heatRangeLabel}.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
