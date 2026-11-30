/* Mapbox Traffic v1 drawn as map lines. Mapbox serves this tileset only as
   vector tiles, so each tile is decoded here and painted on a canvas, one line
   per road and direction, coloured by its congestion class. */
import L from 'leaflet';
import { readMvt } from '../traffic/mvt';

/* Congestion class → line colour, free-flowing to standstill: TomTom's flow colours, so either overlay reads the same. */
export const MAPBOX_TRAFFIC_COLOR: Record<string, string> = {
  low: '#3cb54a', moderate: '#f7b500', heavy: '#e2231a', severe: '#7a0c0c'
};
const WIDTH: Record<string, number> = {
  motorway: 3, trunk: 3, primary: 2.6, secondary: 2.2, tertiary: 1.8,
  motorway_link: 1.8, trunk_link: 1.8, primary_link: 1.6, secondary_link: 1.4, tertiary_link: 1.4
};

const tileUrl = (z: number, x: number, y: number, token: string) =>
  `https://api.mapbox.com/v4/mapbox.mapbox-traffic-v1/${z}/${x}/${y}.vector.pbf?access_token=${encodeURIComponent(token)}`;

class MapboxTrafficLayer extends L.GridLayer {
  constructor(private token: string, opts: L.GridLayerOptions) { super(opts); }

  protected createTile(coords: L.Coords, done: L.DoneCallback) {
    const token = this.token, size = this.getTileSize(), dpr = window.devicePixelRatio || 1;
    const c = L.DomUtil.create('canvas') as HTMLCanvasElement;
    c.width = size.x * dpr; c.height = size.y * dpr;
    fetch(tileUrl(coords.z, coords.x, coords.y, token))
      .then(res => res.ok ? res.arrayBuffer() : Promise.reject(new Error(`Mapbox traffic tile HTTP ${res.status}`)))
      .then(buf => {
        const ctx = c.getContext('2d')!;
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        for (const l of readMvt(new Uint8Array(buf))) {
          if (l.name !== 'traffic') continue;
          const k = c.width / l.extent;
          for (const f of l.features) {
            const col = MAPBOX_TRAFFIC_COLOR[String(f.props.congestion)];
            if (!col) continue;
            ctx.strokeStyle = col;
            ctx.lineWidth = (WIDTH[String(f.props.class)] ?? 1.2) * dpr;
            ctx.beginPath();
            for (const ln of f.lines) for (let i = 0; i + 1 < ln.length; i += 2) {
              if (i === 0) ctx.moveTo(ln[0] * k, ln[1] * k); else ctx.lineTo(ln[i] * k, ln[i + 1] * k);
            }
            ctx.stroke();
          }
        }
        done(undefined, c);
      })
      .catch(err => done(err, c));
    return c;
  }
}

/* Tileset zooms 6–16; Leaflet scales the z16 tiles beyond that. */
export const mapboxTrafficLayer = (token: string, opts: L.GridLayerOptions = {}): L.GridLayer =>
  new MapboxTrafficLayer(token, { minNativeZoom: 6, maxNativeZoom: 16, maxZoom: 19, attribution: 'Traffic © Mapbox', ...opts });
