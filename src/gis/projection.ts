/* The grid lives in a local metric CRS so every cell is an exact square in
   metres: Equidistant Cylindrical, true scale at the city's latitude.
     PROJ: +proj=eqc +lat_ts=12.9716 +lon_0=77.5946 +datum=WGS84 +units=m
   x = a·cos(φts)·(λ − λ0),  y = a·φ.  Local coordinates below are taken
   relative to the city centre; add CENTRE_Y for the absolute northing. */

export const CENTRE = { lat: 12.9716, lng: 77.5946 };
const A = 6378137;
const DEG = Math.PI / 180;
const LAT0 = CENTRE.lat * DEG, LON0 = CENTRE.lng * DEG;
const KX = A * Math.cos(LAT0);

export const CENTRE_Y = A * LAT0;
export const PROJ4 = `+proj=eqc +lat_ts=${CENTRE.lat} +lat_0=0 +lon_0=${CENTRE.lng} +x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs`;
export const PRJ_WKT = `PROJCS["Bengaluru_EQC",GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],PROJECTION["Equidistant_Cylindrical"],PARAMETER["False_Easting",0.0],PARAMETER["False_Northing",0.0],PARAMETER["Central_Meridian",${CENTRE.lng}],PARAMETER["Standard_Parallel_1",${CENTRE.lat}],UNIT["Meter",1.0]]`;

export function toXY(lat: number, lng: number): [number, number] {
  return [(lng * DEG - LON0) * KX, (lat * DEG - LAT0) * A];
}

export function toLatLng(x: number, y: number): [number, number] {
  return [(y / A + LAT0) / DEG, (x / KX + LON0) / DEG];
}

/* Geometry of a square grid centred on the city. Row 0 is the north edge. */
export interface GridGeom { n: number; cell: number; xmin: number; ymax: number }

export function gridGeom(domainKm: number, cellM: number, maxPerSide: number): GridGeom {
  const n = Math.max(4, Math.min(maxPerSide, Math.round(domainKm * 1000 / cellM)));
  const size = n * cellM;
  return { n, cell: cellM, xmin: -size / 2, ymax: size / 2 };
}

export function cellOf(g: GridGeom, lat: number, lng: number): [number, number] | null {
  const [x, y] = toXY(lat, lng);
  const col = Math.floor((x - g.xmin) / g.cell), row = Math.floor((g.ymax - y) / g.cell);
  return row >= 0 && row < g.n && col >= 0 && col < g.n ? [row, col] : null;
}

/* [[south, west], [north, east]] of one cell, or of the whole grid. */
export function cellBounds(g: GridGeom, row: number, col: number): [[number, number], [number, number]] {
  const x0 = g.xmin + col * g.cell, y1 = g.ymax - row * g.cell;
  return [toLatLng(x0, y1 - g.cell), toLatLng(x0 + g.cell, y1)];
}

export function gridBounds(g: GridGeom): [[number, number], [number, number]] {
  const size = g.n * g.cell;
  return [toLatLng(g.xmin, g.ymax - size), toLatLng(g.xmin + size, g.ymax)];
}
