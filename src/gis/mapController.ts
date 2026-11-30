/* Imperative Leaflet layer stack for the city grid and traffic pages:
     tiles → grid canvas → road network → overlay tiles → cell outlines → domain frame → junction icons
   Grid appearance stretches one pixel per cell with no interpolation; smooth
   appearance takes an upsampled raster, lets the browser interpolate it, and
   drops every cell cue (outlines, frame, cell boxes). */
import L from 'leaflet';
import type { ComputeResult, JunctionPaint } from './engine';
import { cellBounds, centre, cellOf, gridBounds, toLatLng, toXY, type GridGeom } from './projection';
import { mapboxTrafficLayer } from './mapboxTraffic';
import { pollutionColor } from './pollutionColor';
import { ALERT_G_HR, isAlert } from './alerts';

export type OverlaySource = { kind: 'raster'; url: string; attribution: string } | { kind: 'mapbox-traffic'; token: string };

export interface JunctionView {
  id: string; name: string; lat: number; lng: number; veh: number; heavy: number;
  corridor: boolean; snapM: number; road: string;
}
export interface HoverInfo { row: number; col: number; value: number; base: number | null; lat: number; lng: number; smooth: boolean }

/* What the grid canvas needs from a model run. */
export type Raster = Pick<ComputeResult, 'geom' | 'bounds' | 'px' | 'rgba' | 'values'> & { smooth?: boolean; baseValues?: Float32Array | null };

/* ImageOverlay that positions a canvas instead of an <img>. */
const CanvasOverlay = (L.ImageOverlay as unknown as { extend(p: object): new (c: HTMLCanvasElement, b: L.LatLngBoundsExpression, o: L.ImageOverlayOptions) => L.ImageOverlay }).extend({
  _initImage(this: { _url: HTMLCanvasElement; _image: HTMLCanvasElement; _zoomAnimated: boolean; options: L.ImageOverlayOptions; _updateZIndex(): void }) {
    const c = this._image = this._url;
    L.DomUtil.addClass(c, 'leaflet-image-layer');
    if (this._zoomAnimated) L.DomUtil.addClass(c, 'leaflet-zoom-animated');
    c.onselectstart = () => false;
    c.onmousemove = () => false;
    if (this.options.zIndex != null) this._updateZIndex();
  }
});

/* Cell outlines, drawn at screen resolution once cells are big enough to read. */
class GridLines extends L.Layer {
  private canvas: HTMLCanvasElement | null = null;
  private geom: GridGeom | null = null;
  private lmap: L.Map | null = null;

  onAdd(map: L.Map) {
    this.lmap = map;
    this.canvas = L.DomUtil.create('canvas', 'gis-gridlines');
    map.getPane('gridLinesPane')!.appendChild(this.canvas);
    map.on('moveend zoomend resize', this.redraw, this);
    map.on('zoomstart', this.hide, this);
    this.redraw();
    return this;
  }

  onRemove(map: L.Map) {
    map.off('moveend zoomend resize', this.redraw, this);
    map.off('zoomstart', this.hide, this);
    this.canvas?.remove();
    this.canvas = null; this.lmap = null;
    return this;
  }

  setGeom(g: GridGeom) { this.geom = g; this.redraw(); }

  private hide() { if (this.canvas) this.canvas.style.display = 'none'; }

  redraw() {
    const map = this.lmap, c = this.canvas, g = this.geom;
    if (!map || !c) return;
    const size = map.getSize(), dpr = window.devicePixelRatio || 1;
    c.width = size.x * dpr; c.height = size.y * dpr;
    c.style.width = size.x + 'px'; c.style.height = size.y + 'px';
    L.DomUtil.setPosition(c, map.containerPointToLayerPoint([0, 0]));
    c.style.display = '';
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.x, size.y);
    if (!g) return;
    const [[s, w], [n, e]] = gridBounds(g);
    const p0 = map.latLngToContainerPoint([n, w]), p1 = map.latLngToContainerPoint([s, e]);
    const cw = (p1.x - p0.x) / g.n, ch = (p1.y - p0.y) / g.n;
    if (cw < 5) return;
    ctx.strokeStyle = `rgba(29,31,32,${Math.min(0.34, 0.1 + (cw - 5) / 60).toFixed(3)})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    const c0 = Math.max(0, Math.floor(-p0.x / cw)), c1 = Math.min(g.n, Math.ceil((size.x - p0.x) / cw));
    const r0 = Math.max(0, Math.floor(-p0.y / ch)), r1 = Math.min(g.n, Math.ceil((size.y - p0.y) / ch));
    const top = Math.max(0, p0.y), bottom = Math.min(size.y, p1.y), left = Math.max(0, p0.x), right = Math.min(size.x, p1.x);
    for (let k = c0; k <= c1; k++) { const x = Math.round(p0.x + k * cw) + 0.5; ctx.moveTo(x, top); ctx.lineTo(x, bottom); }
    for (let k = r0; k <= r1; k++) { const y = Math.round(p0.y + k * ch) + 0.5; ctx.moveTo(left, y); ctx.lineTo(right, y); }
    ctx.stroke();
  }
}

const ROAD_STYLE = [
  { weight: 2.3, opacity: 0.6 },
  { weight: 2.0, opacity: 0.55 },
  { weight: 1.5, opacity: 0.45 },
  { weight: 1.05, opacity: 0.34 },
  { weight: 0.7, opacity: 0.24 }
];


/* Bilinear read of a per-cell field at a map position (cell centres as nodes). */
function sample(arr: Float32Array, g: GridGeom, lat: number, lng: number) {
  const [x, y] = toXY(lat, lng);
  const u = (x - g.xmin) / g.cell - 0.5, v = (g.ymax - y) / g.cell - 0.5;
  const c0 = Math.floor(u), r0 = Math.floor(v), fx = u - c0, fy = v - r0;
  const cl = (i: number) => Math.max(0, Math.min(g.n - 1, i));
  const at = (r: number, c: number) => arr[cl(r) * g.n + cl(c)];
  return (at(r0, c0) * (1 - fx) + at(r0, c0 + 1) * fx) * (1 - fy) + (at(r0 + 1, c0) * (1 - fx) + at(r0 + 1, c0 + 1) * fx) * fy;
}

export class MapController {
  readonly map: L.Map;
  private canvas = document.createElement('canvas');
  private overlay: L.ImageOverlay;
  private lines = new GridLines();
  private roads: L.Polyline[] = [];
  private frame: L.Rectangle;
  private hoverRect: L.Rectangle;
  private selRect: L.Rectangle;
  private selPoint: L.CircleMarker;
  private markers = new Map<string, L.Marker>();
  private overlayTiles: L.GridLayer | null = null;
  private overlayId = '';
  private highlight: L.Polyline | null = null;
  private areaRect: L.Rectangle | null = null;
  private skipClick = false;
  private junctions: JunctionView[] = [];
  geom: GridGeom | null = null;
  values: Float32Array | null = null;
  private baseValues: Float32Array | null = null;
  private smooth = false;
  private sel: [number, number] | null = null;
  private fitted = false;
  private raf = 0;
  private ro: ResizeObserver;
  private dead = false;
  private opts = { roads: true, grid: true, junctions: true };

  constructor(el: HTMLElement, private h: {
    onHover: (h: HoverInfo | null) => void;
    onCellClick: (row: number, col: number, lat: number, lng: number) => void;
    onJunctionClick: (id: string) => void;
  }) {
    const map = this.map = L.map(el, { zoomControl: true, zoomSnap: 0.25, minZoom: 9, maxZoom: 18 })
      .setView([centre().lat, centre().lng], 11);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: 'Roads and basemap © OpenStreetMap contributors', maxZoom: 19
    }).addTo(map);
    map.getPane('tilePane')!.style.filter = 'grayscale(1) brightness(1.07) contrast(0.88)';

    ([['gridPane', 410], ['roadsPane', 420], ['overlayTilesPane', 425], ['gridLinesPane', 430], ['framePane', 440]] as const).forEach(([name, z]) => {
      const p = map.createPane(name);
      p.style.zIndex = String(z);
      p.style.pointerEvents = 'none';
    });

    this.canvas.style.imageRendering = 'pixelated';
    this.overlay = new CanvasOverlay(this.canvas, [[0, 0], [0, 0]], { pane: 'gridPane', opacity: 0.82, interactive: false });
    this.frame = L.rectangle([[0, 0], [0, 0]], { pane: 'framePane', color: '#7b1418', weight: 1.4, dashArray: '6 5', fill: false, interactive: false });
    this.hoverRect = L.rectangle([[0, 0], [0, 0]], { pane: 'framePane', color: '#1d1f20', weight: 1, fill: false, interactive: false });
    this.selRect = L.rectangle([[0, 0], [0, 0]], { pane: 'framePane', color: '#1d1f20', weight: 2.2, fill: false, interactive: false });
    this.selPoint = L.circleMarker([0, 0], { pane: 'framePane', radius: 6, color: '#1d1f20', weight: 2, fillColor: '#fff', fillOpacity: 0.55, interactive: false });

    map.on('mousemove', (e: L.LeafletMouseEvent) => {
      cancelAnimationFrame(this.raf);
      this.raf = requestAnimationFrame(() => this.hover(e.latlng));
    });
    map.on('mouseout', () => { cancelAnimationFrame(this.raf); this.hoverRect.remove(); this.h.onHover(null); });
    map.on('click', (e: L.LeafletMouseEvent) => {
      if (this.skipClick) { this.skipClick = false; return; }
      if (!this.geom || this.cancelDraw) return;
      const cell = cellOf(this.geom, e.latlng.lat, e.latlng.lng);
      if (cell) this.h.onCellClick(cell[0], cell[1], e.latlng.lat, e.latlng.lng);
    });
    this.ro = new ResizeObserver(() => { if (!this.dead) map.invalidateSize(); });
    this.ro.observe(el);
  }

  private hover(ll: L.LatLng) {
    const g = this.geom, vals = this.values;
    if (this.dead || !g || !vals) return;
    const cell = cellOf(g, ll.lat, ll.lng);
    if (!cell) { this.hoverRect.remove(); this.h.onHover(null); return; }
    const [row, col] = cell;
    if (this.smooth) {
      this.hoverRect.remove();
      this.h.onHover({
        row, col, lat: ll.lat, lng: ll.lng, smooth: true,
        value: sample(vals, g, ll.lat, ll.lng),
        base: this.baseValues ? sample(this.baseValues, g, ll.lat, ll.lng) : null
      });
      return;
    }
    this.hoverRect.setBounds(L.latLngBounds(cellBounds(g, row, col)));
    if (!this.map.hasLayer(this.hoverRect)) this.hoverRect.addTo(this.map);
    const i = row * g.n + col;
    this.h.onHover({ row, col, lat: ll.lat, lng: ll.lng, smooth: false, value: vals[i], base: this.baseValues ? this.baseValues[i] : null });
  }

  setRoads(ways: [number, number[], string, string?][]) {
    if (this.dead) return;
    const groups: L.LatLngTuple[][][] = [[], [], [], [], []];
    ways.forEach(([code, flat]) => {
      const rc = (code % 100) % 10;
      const line: L.LatLngTuple[] = [];
      for (let i = 0; i < flat.length; i += 2) line.push([flat[i] / 1e5, flat[i + 1] / 1e5]);
      groups[rc].push(line);
    });
    const renderer = L.canvas({ pane: 'roadsPane', padding: 0.4 });
    this.roads = groups.map((lines, rc) => L.polyline(lines, {
      renderer, color: '#1d1f20', weight: ROAD_STYLE[rc].weight, opacity: ROAD_STYLE[rc].opacity, interactive: false, smoothFactor: 1.2
    }));
    if (this.opts.roads) this.roads.slice().reverse().forEach(l => l.addTo(this.map));
  }

  setJunctions(list: JunctionView[]) {
    if (this.dead) return;
    this.junctions = list;
    list.forEach(j => {
      const m = L.marker([j.lat, j.lng], { icon: this.icon(-1, false), keyboard: false, riseOnHover: true });
      m.bindTooltip(j.name, { direction: 'top', offset: [0, -12], className: 'gis-tip', opacity: 1 });
      m.on('click', () => this.h.onJunctionClick(j.id));
      this.markers.set(j.id, m);
      if (this.opts.junctions) m.addTo(this.map);
    });
  }

  /* A round point, dark green (low) to maroon (high) by the junction's place on
     the colour scale, with a slow glow that pulses on and off. */
  private icon(t: number, on: boolean, alert = false) {
    const color = t < 0 ? '#9a9a9e' : pollutionColor(t);
    const delay = -((t < 0 ? 0 : t) * 2.2).toFixed(2);
    return L.divIcon({
      className: 'gis-jn-wrap',
      iconSize: [24, 24], iconAnchor: [12, 12],
      html: `<div class="gis-jn${on ? ' on' : ''}" style="--jn:${color};animation-delay:${delay}s">${alert ? '<span class="gis-jn-alert" aria-label="Above alert level">!</span>' : ''}</div>`
    });
  }

  setResult(res: ComputeResult, selected: string | null, label: (p: JunctionPaint) => string) {
    if (this.dead) return;
    this.setRaster(res);
    this.paintJunctions(res.junctions, selected, label);
  }

  setRaster(res: Raster) {
    if (this.dead) return;
    const { geom } = res;
    this.geom = geom;
    this.values = res.values;
    this.baseValues = res.baseValues ?? null;
    this.smooth = !!res.smooth;
    if (this.canvas.width !== res.px) { this.canvas.width = res.px; this.canvas.height = res.px; }
    this.canvas.style.imageRendering = res.smooth ? 'auto' : 'pixelated';
    const ctx = this.canvas.getContext('2d')!;
    ctx.putImageData(new ImageData(res.rgba as unknown as Uint8ClampedArray<ArrayBuffer>, res.px, res.px), 0, 0);
    const b = L.latLngBounds(res.bounds);
    this.overlay.setBounds(b);
    if (!this.map.hasLayer(this.overlay)) this.overlay.addTo(this.map);
    this.frame.setBounds(b);
    if (res.smooth) { this.frame.remove(); this.hoverRect.remove(); }
    else if (!this.map.hasLayer(this.frame)) this.frame.addTo(this.map);
    this.lines.setGeom(geom);
    this.syncGridLines();
    if (this.sel && (this.sel[0] >= geom.n || this.sel[1] >= geom.n)) this.sel = null;
    this.drawSelection();
    if (!this.fitted) { this.map.fitBounds(b, { padding: [8, 8] }); this.fitted = true; }
  }

  /* A tile layer drawn above the grid — TomTom's raster flow tiles or Mapbox's
     traffic vector tiles drawn as lines — or none. */
  setOverlayTiles(src: OverlaySource | null, opacity = 1) {
    if (this.dead) return;
    const id = src ? JSON.stringify(src) : '';
    if (this.overlayTiles && this.overlayId !== id) { this.overlayTiles.remove(); this.overlayTiles = null; }
    this.overlayId = id;
    if (!src) return;
    if (!this.overlayTiles) {
      const o = { pane: 'overlayTilesPane', opacity, maxZoom: 19 };
      this.overlayTiles = (src.kind === 'mapbox-traffic'
        ? mapboxTrafficLayer(src.token, o)
        : L.tileLayer(src.url, { ...o, attribution: src.attribution, crossOrigin: true })).addTo(this.map);
    } else this.overlayTiles.setOpacity(opacity);
  }

  /* Outline one or more lines on top of everything, e.g. the road under a click. */
  setHighlight(lines: [number, number][][] | null) {
    if (this.dead) return;
    this.highlight?.remove(); this.highlight = null;
    const ok = (lines || []).filter(l => l.length > 1);
    if (ok.length) {
      this.highlight = L.polyline(ok, { pane: 'framePane', color: '#1d1f20', weight: 5, opacity: 0.8, interactive: false }).addTo(this.map);
    }
  }

  /* A dashed outline for a chosen area, or none. */
  setArea(bounds: [[number, number], [number, number]] | null) {
    if (this.dead) return;
    this.areaRect?.remove(); this.areaRect = null;
    if (bounds) this.areaRect = L.rectangle(bounds, { pane: 'framePane', color: '#1d1f20', weight: 2, dashArray: '7 5', fill: false, interactive: false }).addTo(this.map);
  }

  /* Next drag on the map draws a box instead of panning; the box comes back
     as [[south, west], [north, east]], or null if cancelled. */
  drawBox(done: (b: [[number, number], [number, number]] | null) => void) {
    if (this.dead) return;
    const map = this.map, el = map.getContainer();
    let start: L.LatLng | null = null, box: L.Rectangle | null = null;
    map.dragging.disable();
    el.classList.add('gis-drawing');
    const finish = (b: [[number, number], [number, number]] | null) => {
      map.off('mousedown', down); map.off('mousemove', move); map.off('mouseup', up);
      this.cancelDraw = null;
      el.classList.remove('gis-drawing');
      map.dragging.enable();
      box?.remove();
      done(b);
    };
    const down = (e: L.LeafletMouseEvent) => {
      start = e.latlng;
      box = L.rectangle(L.latLngBounds(start, start), { pane: 'framePane', color: '#9c2a1f', weight: 2, fillOpacity: 0.08, interactive: false }).addTo(map);
    };
    const move = (e: L.LeafletMouseEvent) => { if (start && box) box.setBounds(L.latLngBounds(start, e.latlng)); };
    const up = (e: L.LeafletMouseEvent) => {
      if (!start) return;
      const b = L.latLngBounds(start, e.latlng);
      this.skipClick = true;
      finish(b.getNorth() - b.getSouth() > 1e-4 && b.getEast() - b.getWest() > 1e-4
        ? [[b.getSouth(), b.getWest()], [b.getNorth(), b.getEast()]] : null);
    };
    map.on('mousedown', down); map.on('mousemove', move); map.on('mouseup', up);
    this.cancelDraw = () => finish(null);
  }
  cancelDraw: (() => void) | null = null;

  paintJunctions(paint: JunctionPaint[], selected: string | null, label: (p: JunctionPaint) => string) {
    if (this.dead) return;
    paint.forEach(p => {
      const m = this.markers.get(p.id);
      if (!m) return;
      const alert = isAlert(p);
      m.setIcon(this.icon(p.t, p.id === selected, alert));
      const j = this.junctions.find(x => x.id === p.id);
      m.setTooltipContent(`<b>${j ? j.name : p.id}</b><br>${label(p)}`
        + (alert ? `<br><span class="gis-tip-alert">! Over ${ALERT_G_HR} g/hr in its cell</span>` : ''));
      m.setZIndexOffset(p.id === selected ? 1000 : alert ? 800 : Math.round(p.t * 500));
    });
  }

  selectCell(row: number | null, col: number | null) {
    if (this.dead) return;
    this.sel = row == null || col == null ? null : [row, col];
    this.drawSelection();
  }

  /* A cell box in grid appearance, a point at the cell centre in smooth appearance. */
  private drawSelection() {
    const g = this.geom;
    if (!this.sel || !g) { this.selRect.remove(); this.selPoint.remove(); return; }
    const [row, col] = this.sel;
    if (this.smooth) {
      this.selRect.remove();
      this.selPoint.setLatLng(toLatLng(g.xmin + (col + 0.5) * g.cell, g.ymax - (row + 0.5) * g.cell));
      if (!this.map.hasLayer(this.selPoint)) this.selPoint.addTo(this.map);
    } else {
      this.selPoint.remove();
      this.selRect.setBounds(L.latLngBounds(cellBounds(g, row, col)));
      if (!this.map.hasLayer(this.selRect)) this.selRect.addTo(this.map);
    }
  }

  private syncGridLines() {
    const want = this.opts.grid && !this.smooth && !!this.geom;
    if (want) { if (!this.map.hasLayer(this.lines)) this.lines.addTo(this.map); } else this.lines.remove();
  }

  flyTo(lat: number, lng: number) {
    if (this.dead) return;
    this.map.flyTo([lat, lng], Math.max(this.map.getZoom(), 14), { duration: 0.6 });
  }

  fitGrid() {
    if (!this.dead && this.geom) this.map.flyToBounds(L.latLngBounds(gridBounds(this.geom)), { padding: [8, 8], duration: 0.5 });
  }

  setOpacity(o: number) { if (!this.dead) this.overlay.setOpacity(o); }

  setVisibility(opts: { roads: boolean; grid: boolean; junctions: boolean }) {
    this.opts = opts;
    if (this.dead) return;
    this.roads.forEach(l => { if (opts.roads) { if (!this.map.hasLayer(l)) l.addTo(this.map); } else l.remove(); });
    this.syncGridLines();
    this.markers.forEach(m => { if (opts.junctions) { if (!this.map.hasLayer(m)) m.addTo(this.map); } else m.remove(); });
  }

  /* Stop any fly animation and the resize observer before removing the map,
     or Leaflet runs a frame against panes that no longer exist. */
  destroy() {
    this.dead = true;
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.map.stop();
    this.map.off();
    this.map.remove();
  }
}
