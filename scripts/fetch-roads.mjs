/* Fetch a city's major-road network from OpenStreetMap (Overpass API)
   and write a compact file the GIS page loads at runtime.

   Coverage is a 60 km × 60 km box around the city centre, which is the
   largest domain the grid slider allows. Road data © OpenStreetMap
   contributors, ODbL.

   Output: public/data/<city>-roads.json
     { centre, bbox, classes: [...], ways: [[code, [lat,lng, lat,lng, ...] * 1e5 ints, name, ref?]] }
   ref is the OSM route reference (NH44, SH35, MDR 3, …) when the way has one;
   the TomTom page classifies national, state/district and other roads by it.

   Usage: npm run fetch-roads -- bengaluru   (or delhi; default bengaluru).
   The centres must match src/data/cities.ts. */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const CENTRES = {
  bengaluru: { lat: 12.9716, lng: 77.5946 },
  delhi: { lat: 28.6139, lng: 77.2090 }
};
const CITY = (process.argv[2] || 'bengaluru').toLowerCase();
const CENTRE = CENTRES[CITY];
if (!CENTRE) throw new Error(`Unknown city "${CITY}". Known: ${Object.keys(CENTRES).join(', ')}`);
const HALF_KM = 30;
const CLASSES = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary'];

const dLat = HALF_KM / 111.32;
const dLng = HALF_KM / (111.32 * Math.cos(CENTRE.lat * Math.PI / 180));
const bbox = [CENTRE.lat - dLat, CENTRE.lng - dLng, CENTRE.lat + dLat, CENTRE.lng + dLng];

const query = `[out:json][timeout:180];
way["highway"~"^(${CLASSES.join('|')})(_link)?$"](${bbox.map(v => v.toFixed(5)).join(',')});
out geom;`;

const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter'
];

async function fetchOverpass() {
  for (let attempt = 0; attempt < 3; attempt++) {
    for (const url of ENDPOINTS) {
      try {
        console.log('Querying', url);
        const res = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'Accept': 'application/json',
            'User-Agent': 'emission-inventory-dashboard/0.1 (road network fetch)'
          },
          body: 'data=' + encodeURIComponent(query)
        });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return await res.json();
      } catch (e) {
        console.warn('  failed:', e.message);
      }
    }
    await new Promise(r => setTimeout(r, 15000));
  }
  throw new Error('All Overpass endpoints failed');
}

/* Douglas–Peucker in local metres; tolerance well below the smallest cell. */
function simplify(pts, tolM) {
  if (pts.length < 3) return pts;
  const kx = 111320 * Math.cos(CENTRE.lat * Math.PI / 180), ky = 111320;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const ax = pts[a].lon * kx, ay = pts[a].lat * ky;
    const bx = pts[b].lon * kx, by = pts[b].lat * ky;
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy || 1e-9;
    let worst = -1, wd = 0;
    for (let i = a + 1; i < b; i++) {
      const px = pts[i].lon * kx, py = pts[i].lat * ky;
      const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
      const ex = ax + t * dx - px, ey = ay + t * dy - py;
      const d = ex * ex + ey * ey;
      if (d > wd) { wd = d; worst = i; }
    }
    if (worst > 0 && wd > tolM * tolM) {
      keep[worst] = 1;
      stack.push([a, worst], [worst, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

const data = await fetchOverpass();
const ways = [];
let vertices = 0;
for (const el of data.elements || []) {
  if (el.type !== 'way' || !el.geometry || el.geometry.length < 2) continue;
  const hw = (el.tags && el.tags.highway) || '';
  const isLink = hw.endsWith('_link');
  const cls = CLASSES.indexOf(hw.replace('_link', ''));
  if (cls < 0) continue;
  const pts = simplify(el.geometry, 6);
  const flat = [];
  pts.forEach(p => { flat.push(Math.round(p.lat * 1e5), Math.round(p.lon * 1e5)); });
  vertices += pts.length;
  const ow = (el.tags && el.tags.oneway) || '';
  const oneway = ow === 'yes' || ow === '1' || ow === 'true' || ow === '-1' ||
    hw.startsWith('motorway') || (el.tags && el.tags.junction === 'roundabout');
  /* code = class index, +10 for a slip road / ramp, +100 for a one-way
     carriageway (dual carriageways are mapped as two one-way ways). */
  const tags = el.tags || {};
  const way = [cls + (isLink ? 10 : 0) + (oneway ? 100 : 0), flat, tags.name || tags.ref || ''];
  if (tags.ref) way.push(tags.ref);
  ways.push(way);
}

const out = { source: 'OpenStreetMap contributors, ODbL', fetched: new Date().toISOString(), centre: CENTRE, bbox, classes: CLASSES, ways };
const file = resolve(dirname(fileURLToPath(import.meta.url)), `../public/data/${CITY}-roads.json`);
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, JSON.stringify(out));
console.log(`Wrote ${ways.length} ways, ${vertices} vertices → ${file}`);
