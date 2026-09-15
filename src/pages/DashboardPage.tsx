import type { SetState } from '../App';
import JunctionMap from '../components/JunctionMap';
import type { AppState, View } from '../model/buildView';

export default function DashboardPage({ state, setState, v }: { state: AppState; setState: SetState; v: View }) {
  const sortColor = (k: string) => state.matrixSort === k ? 'var(--color-accent-700)' : 'var(--color-neutral-700)';

  return (
    <div className="stack">
      {/* KPI Cards: Structured 4-column desktop / 2-column tablet & mobile grid */}
      <div className="dashboard-kpi-grid">
        {v.kpis.map(k => (
          <div key={k.kicker} className="blueprint kpi-card">
            <div className="kicker" style={{ fontSize: 11.5, letterSpacing: '.09em' }}>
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
                <span style={{ font: '700 32px/1 var(--font-heading)', letterSpacing: '-.01em', color: 'var(--color-text)' }}>
                  {k.value}
                </span>
                <span style={{ font: '600 13px/1 var(--font-heading)', color: 'var(--color-neutral-700)' }}>
                  {k.unit}
                </span>
              </div>
              <div className="pretty" style={{ fontSize: 12, color: 'var(--color-neutral-700)', marginTop: 5, lineHeight: 1.35 }}>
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
                      padding: '8px 12px',
                      marginTop: 3,
                      background: r.color + '14',
                      borderLeft: '3px solid ' + r.color
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                      <span className="swatch" style={{ background: r.color }} />
                      <span style={{ font: '600 14px/1.2 var(--font-heading)' }}>{r.name}</span>
                    </div>
                    <div className="r" style={{ font: '600 17px/1 var(--font-heading)', color: 'var(--color-neutral-800)' }}>
                      {r.numberLabel}
                    </div>
                    <div className="r">
                      <div style={{ font: '600 17px/1 var(--font-heading)', color: r.color }}>
                        {r.emissionPctLabel}
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--color-neutral-700)', marginTop: 2 }}>
                        {r.emissionUnitLabel}
                      </div>
                    </div>
                  </div>
                ))}

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 120px 140px', gap: 'var(--space-3)', borderTop: '1px solid var(--color-divider)', marginTop: 8, paddingTop: 10 }}>
                  <div className="th-lg">Total transport emission</div>
                  <div className="r hd" style={{ fontSize: 14.5 }}>100%</div>
                  <div className="r hd" style={{ fontSize: 14.5 }}>{v.gridTotalLabel}</div>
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
                      <span style={{ fontSize: 11.5, color: 'var(--color-neutral-800)', fontWeight: 500 }}>{s.label}</span>
                    </div>
                  ))}
                </div>

                {v.barRows.map(r => (
                  <div key={r.key} className="rule-row" style={{ display: 'grid', gridTemplateColumns: '124px 1fr 78px 52px', gap: 'var(--space-3)', alignItems: 'center', padding: '9px 0' }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ font: '600 13.5px/1.15 var(--font-heading)' }}>{r.name}</div>
                      <div className="small" style={{ marginTop: 2 }}>{r.countLabel}</div>
                    </div>
                    <div style={{ height: 26, background: 'rgba(29,31,32,.05)', border: '1px solid rgba(29,31,32,.12)', position: 'relative' }}>
                      <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: r.width, display: 'flex', transition: 'width .35s ease' }}>
                        {r.segs.map(g => <div key={g.key} title={g.title} style={{ width: g.width, background: g.color, height: '100%' }} />)}
                      </div>
                    </div>
                    <div className="r hd" style={{ fontSize: 13.5 }}>{r.totalLabel}</div>
                    <div className="r" style={{ fontSize: 12, color: 'var(--color-neutral-700)' }}>{r.shareLabel}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <p className="foot-note" style={{ marginTop: 'auto' }}>{v.apportionRead}</p>
        </div>

        {/* Cell Geography (Map) */}
        <div className="blueprint panel" style={{ padding: 0, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          <div style={{ padding: 'var(--space-4) var(--space-5) var(--space-3)' }}>
            <h4 className="h4">Cell geography — emission map of city</h4>
            <div className="meta" style={{ marginTop: 4 }}>
              Selected cell: <strong>{v.selectedName}</strong>
            </div>
          </div>
          <div style={{ flex: '1 1 auto', minHeight: 320, overflow: 'hidden', position: 'relative', borderTop: '1px solid var(--color-divider)', borderBottom: '1px solid var(--color-divider)' }}>
            <JunctionMap species={state.species} selected={state.selected} onSelect={id => setState({ selected: id })} />
          </div>
          <div className="meta pretty" style={{ padding: 'var(--space-3) var(--space-5)' }}>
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
                    background: h.selected ? 'rgba(156,42,31,.09)' : 'transparent',
                    transition: 'background .12s ease'
                  }}
                >
                  <span style={{ width: 13, height: 13, background: h.color, border: '1px solid rgba(29,31,32,.35)' }} />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ font: '600 13.5px/1.15 var(--font-heading)' }}>{h.name}</div>
                    <div className="small" style={{ marginTop: 2 }}>{h.meta}</div>
                  </div>
                  <div className="r hd" style={{ fontSize: 13.5 }}>{h.valueLabel}</div>
                  <div className="r" style={{ fontSize: 12, color: 'var(--color-neutral-800)' }}>{h.shareLabel}</div>
                  <div className="r" style={{ fontSize: 12, color: 'var(--color-neutral-800)' }}>{h.intensityLabel}</div>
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

          <div className="heatmap-scroll-wrap" style={{ flex: 1 }}>
            <div className="heatmap-inner">
              <div style={{ display: 'grid', gridTemplateColumns: '124px 1fr', gap: 'var(--space-3)', alignItems: 'center', marginBottom: 4 }}>
                <div />
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(24, 1fr)', gap: 1.5 }}>
                  {v.hourHead.map((h, i) => (
                    <div
                      key={i}
                      style={{
                        fontSize: 10.5,
                        fontFamily: 'var(--font-heading)',
                        textAlign: 'center',
                        color: h.current ? 'var(--color-accent-700)' : 'var(--color-neutral-700)',
                        fontWeight: h.current ? 700 : 500,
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
                    alignItems: 'center',
                    marginTop: 2,
                    padding: '2px 0'
                  }}
                >
                  <div
                    onClick={r.pick}
                    style={{
                      font: '600 12.5px/1.15 var(--font-heading)',
                      cursor: 'pointer',
                      color: r.selected ? 'var(--color-accent-700)' : 'var(--color-text)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap'
                    }}
                    title={r.name}
                  >
                    {r.name}
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(24, 1fr)', gap: 1.5 }}>
                    {r.cells.map((c, ci) => (
                      <div
                        key={ci}
                        title={c.title}
                        style={{
                          aspectRatio: '1',
                          width: '100%',
                          minWidth: 14,
                          background: c.color,
                          outline: c.current ? '2px solid #1a301d' : 'none',
                          outlineOffset: -1
                        }}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-4)', flexWrap: 'wrap', marginTop: 'auto', paddingTop: 'var(--space-3)', borderTop: '1px solid var(--color-divider)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span className="th" style={{ paddingBottom: 0 }}>Low</span>
              <div style={{ display: 'flex', gap: 2 }}>
                {v.legend.map(c => (
                  <span key={c} style={{ width: 18, height: 10, background: c, border: '1px solid rgba(29,31,32,.22)' }} />
                ))}
              </div>
              <span className="th" style={{ paddingBottom: 0 }}>High</span>
            </div>
            <div style={{ fontSize: 12, color: 'var(--color-neutral-700)' }}>
              Hour-of-day corridor diurnal range {v.heatRangeLabel}.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
