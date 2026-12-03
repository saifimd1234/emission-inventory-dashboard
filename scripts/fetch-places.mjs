/* Fetch sensitive and gathering places from OpenStreetMap (Overpass API)
   for a SAFAR grid's domain, and write a compact file the SAFAR + TomTom page
   loads: schools, hospitals, elderly care, parks, markets and malls, transit
   hubs and stadiums. Data © OpenStreetMap contributors, ODbL.

   Output: public/data/<region>-places.json
     { source, fetched, bbox, kinds: [...], places: [[kind, lat×1e5, lng×1e5, name]] }
   kind is an index into kinds. Ways and relations are reduced to their centre.
   Places with no name are kept only for hospitals, schools and parks.

   Usage: npm run fetch-places -- delhi   (or mumbai). */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/* The SAFAR grid footprints (public/data/safar/index.json), cell edges. */
const REGIONS = {
  delhi: [28.288, 76.788, 28.952, 77.588],
  mumbai: [18.855, 72.81, 19.255, 73.01]
};
const REGION = (process.argv[2] || 'delhi').toLowerCase();
const bbox = REGIONS[REGION];
if (!bbox) throw new Error(`Unknown region "${REGION}". Known: ${Object.keys(REGIONS).join(', ')}`);

/* kind order is the file's index; the page carries the labels and colours */
const KINDS = ['school', 'hospital', 'elderly', 'park', 'market', 'transit', 'stadium'];
const B = bbox.map(v => v.toFixed(4)).join(',');
const query = `[out:json][timeout:240];
(
  nwr["amenity"~"^(school|college|university|kindergarten)$"](${B});
  nwr["amenity"~"^(hospital|clinic)$"](${B});
  nwr["healthcare"="hospital"](${B});
  nwr["amenity"="nursing_home"](${B});
  nwr["social_facility"~"^(nursing_home|assisted_living)$"](${B});
  nwr["leisure"~"^(park|garden)$"]["name"](${B});
  nwr["amenity"="marketplace"](${B});
  nwr["shop"="mall"](${B});
  nwr["railway"="station"](${B});
  nwr["station"="subway"](${B});
  nwr["amenity"="bus_station"](${B});
  nwr["leisure"="stadium"](${B});
);
out center tags;`;

const ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];

async function fetchOverpass() {
  for (let attempt = 0; attempt < 3; attempt++) {
    for (const url of ENDPOINTS) {
      try {
        console.log('Querying', url);
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json', 'User-Agent': 'emission-inventory-dashboard/0.1 (places fetch)' },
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

function kindOf(t) {
  if (/^(hospital|clinic)$/.test(t.amenity || '') || t.healthcare === 'hospital') return 1;
  if (t.amenity === 'nursing_home' || /^(nursing_home|assisted_living)$/.test(t.social_facility || '')) return 2;
  if (/^(school|college|university|kindergarten)$/.test(t.amenity || '')) return 0;
  if (t.leisure === 'stadium') return 6;
  if (/^(park|garden)$/.test(t.leisure || '')) return 3;
  if (t.amenity === 'marketplace' || t.shop === 'mall') return 4;
  if (t.railway === 'station' || t.station === 'subway' || t.amenity === 'bus_station') return 5;
  return -1;
}

const data = await fetchOverpass();
const places = [];
const seen = new Set();
for (const el of data.elements || []) {
  const t = el.tags || {};
  const k = kindOf(t);
  if (k < 0) continue;
  const lat = el.lat ?? el.center?.lat, lon = el.lon ?? el.center?.lon;
  if (lat == null || lon == null) continue;
  const name = t['name:en'] || t.name || '';
  if (!name && ![0, 1, 3].includes(k)) continue;
  /* one entry per kind, name and ~100 m: a school mapped as a node and an area */
  const key = k + '|' + name + '|' + Math.round(lat * 1000) + '|' + Math.round(lon * 1000);
  if (seen.has(key)) continue;
  seen.add(key);
  places.push([k, Math.round(lat * 1e5), Math.round(lon * 1e5), name]);
}

const out = { source: 'OpenStreetMap contributors, ODbL', fetched: new Date().toISOString(), bbox, kinds: KINDS, places };
const file = resolve(dirname(fileURLToPath(import.meta.url)), `../public/data/${REGION}-places.json`);
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, JSON.stringify(out));
const counts = KINDS.map((k, i) => `${k} ${places.filter(p => p[0] === i).length}`).join(', ');
console.log(`Wrote ${places.length} places to ${file}: ${counts}`);
