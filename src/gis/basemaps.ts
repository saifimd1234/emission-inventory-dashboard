/* Basemap styles shared by the national maps (India overview, SAFAR
   inventory). The two Bhuvan styles draw India's official boundary at the
   national zoom and hand over to OpenStreetMap at city zoom; the others can
   have Bhuvan laid over them as a boundaries overlay. */
import L from 'leaflet';

export const BHUVAN_TILES = 'https://bhuvan-vec1.nrsc.gov.in/bhuvan/gwc/service/wmts?layer=india3&style=&tilematrixset=EPSG%3A900913&Service=WMTS&Request=GetTile&Version=1.0.0&Format=image%2Fpng&TileMatrix=EPSG%3A900913%3A{z}&TileCol={x}&TileRow={y}';
const OSM_TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const OSM_ATTR = '© OpenStreetMap contributors';
export const BHUVAN_ATTR = 'Map © <a href="https://bhuvan.nrsc.gov.in" target="_blank" rel="noopener">Bhuvan, ISRO/NRSC</a>';
const ESRI_ATTR = 'Tiles © <a href="https://www.esri.com" target="_blank" rel="noopener">Esri</a>';
const esri = (service: string) => `https://server.arcgisonline.com/ArcGIS/rest/services/${service}/MapServer/tile/{z}/{y}/{x}`;

export type BasemapId = 'political' | 'grey' | 'streets' | 'esri' | 'terrain' | 'satellite' | 'light' | 'dark';
const bhuvanPair = () => [
  L.tileLayer(BHUVAN_TILES, { attribution: BHUVAN_ATTR, minZoom: 4, maxZoom: 9, maxNativeZoom: 9 }),
  L.tileLayer(OSM_TILES, { attribution: OSM_ATTR, minZoom: 9.1, maxZoom: 18 })
];
export const BASEMAPS: Record<BasemapId, { label: string; filter: string; dark: boolean; official: boolean; layers: () => L.TileLayer[] }> = {
  streets: { label: 'Streets (OpenStreetMap)', filter: '', dark: false, official: false, layers: () => [L.tileLayer(OSM_TILES, { attribution: OSM_ATTR, maxZoom: 18 })] },
  esri: { label: 'Streets (Esri)', filter: '', dark: false, official: false, layers: () => [L.tileLayer(esri('World_Street_Map'), { attribution: ESRI_ATTR, maxZoom: 18 })] },
  terrain: { label: 'Terrain', filter: '', dark: false, official: false, layers: () => [L.tileLayer(esri('World_Topo_Map'), { attribution: ESRI_ATTR, maxZoom: 18 })] },
  satellite: { label: 'Satellite', filter: '', dark: true, official: false, layers: () => [L.tileLayer(esri('World_Imagery'), { attribution: ESRI_ATTR + ', Maxar, Earthstar Geographics', maxZoom: 18 })] },
  light: { label: 'Light grey canvas', filter: '', dark: false, official: false, layers: () => [L.tileLayer(esri('Canvas/World_Light_Gray_Base'), { attribution: ESRI_ATTR, maxZoom: 16 })] },
  dark: { label: 'Dark canvas', filter: '', dark: true, official: false, layers: () => [L.tileLayer(esri('Canvas/World_Dark_Gray_Base'), { attribution: ESRI_ATTR, maxZoom: 16 })] },
  political: { label: 'Political (Bhuvan)', filter: '', dark: false, official: true, layers: bhuvanPair },
  grey: { label: 'Political, grey (Bhuvan)', filter: 'grayscale(1) brightness(1.07) contrast(0.88)', dark: false, official: true, layers: bhuvanPair }
};

/* Reference layers drawn above a data overlay, so roads and place names stay
   readable through it: Esri's transportation and boundaries-and-places
   references (transparent tiles), dark variants for the dark styles. */
const ref = (service: string, maxNativeZoom: number, pane: string) =>
  L.tileLayer(esri(service), { pane, attribution: ESRI_ATTR, maxZoom: 19, maxNativeZoom });
export function roadsOnTop(pane: string): L.TileLayer {
  return ref('Reference/World_Transportation', 19, pane);
}
export function namesOnTop(id: BasemapId, pane: string): L.TileLayer {
  if (id === 'light') return ref('Canvas/World_Light_Gray_Reference', 16, pane);
  if (id === 'dark') return ref('Canvas/World_Dark_Gray_Reference', 16, pane);
  return ref('Reference/World_Boundaries_and_Places', 19, pane);
}
