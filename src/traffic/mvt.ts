/* Minimal Mapbox Vector Tile reader — just enough for TomTom's traffic flow
   tiles: a layer of line features, each with a handful of properties.
   Coordinates stay in tile units (0..extent, with a buffer beyond). */

export type MvtValue = string | number | boolean | null;
export interface MvtFeature { props: Record<string, MvtValue>; lines: number[][] }
export interface MvtLayer { name: string; extent: number; features: MvtFeature[] }

const text = new TextDecoder();
const zigzag = (n: number) => (n >>> 1) ^ -(n & 1);

export function readMvt(buf: Uint8Array): MvtLayer[] {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let pos = 0;

  const varint = () => {
    let r = 0, s = 1, b: number;
    do { b = buf[pos++]; r += (b & 0x7f) * s; s *= 128; } while (b & 0x80);
    return r;
  };
  const skip = (wire: number) => {
    if (wire === 0) varint();
    else if (wire === 1) pos += 8;
    else if (wire === 2) { const l = varint(); pos += l; }
    else if (wire === 5) pos += 4;
    else throw new Error('Unsupported protobuf wire type ' + wire);
  };
  const fields = (end: number, on: (field: number, wire: number) => void) => {
    while (pos < end) { const t = varint(); on(Math.floor(t / 8), t & 7); }
  };
  const str = () => { const l = varint(), s = text.decode(buf.subarray(pos, pos + l)); pos += l; return s; };
  /* Read the length before taking pos: `pos + varint()` would read pos first. */
  const sub = () => { const l = varint(); return pos + l; };
  const packed = () => { const end = sub(), out: number[] = []; while (pos < end) out.push(varint()); return out; };

  const value = (): MvtValue => {
    const end = sub();
    let v: MvtValue = null;
    fields(end, (f, w) => {
      if (f === 1) v = str();
      else if (f === 2) { v = view.getFloat32(pos, true); pos += 4; }
      else if (f === 3) { v = view.getFloat64(pos, true); pos += 8; }
      else if (f === 4 || f === 5) v = varint();
      else if (f === 6) v = zigzag(varint());
      else if (f === 7) v = varint() !== 0;
      else skip(w);
    });
    return v;
  };

  const layers: MvtLayer[] = [];
  fields(buf.length, (f, w) => {
    if (f !== 3) return skip(w);
    const end = sub();
    const keys: string[] = [], values: MvtValue[] = [];
    const raw: { tags: number[]; geom: number[] }[] = [];
    const layer: MvtLayer = { name: '', extent: 4096, features: [] };
    fields(end, (f2, w2) => {
      if (f2 === 1) layer.name = str();
      else if (f2 === 3) keys.push(str());
      else if (f2 === 4) values.push(value());
      else if (f2 === 5) layer.extent = varint();
      else if (f2 === 2) {
        const fe = sub();
        const feat = { tags: [] as number[], geom: [] as number[] };
        fields(fe, (f3, w3) => {
          if (f3 === 2) feat.tags = packed();
          else if (f3 === 4) feat.geom = packed();
          else skip(w3);
        });
        raw.push(feat);
      } else skip(w2);
    });
    layer.features = raw.map(r => {
      const props: Record<string, MvtValue> = {};
      for (let i = 0; i + 1 < r.tags.length; i += 2) props[keys[r.tags[i]]] = values[r.tags[i + 1]];
      return { props, lines: decodeLines(r.geom) };
    });
    layers.push(layer);
  });
  return layers;
}

/* MoveTo / LineTo / ClosePath command stream → polylines as flat [x, y, x, y, …]. */
function decodeLines(geom: number[]) {
  const out: number[][] = [];
  let cur: number[] | null = null, x = 0, y = 0, i = 0;
  while (i < geom.length) {
    const cmd = geom[i++], id = cmd & 7, n = cmd >> 3;
    if (id === 7) continue;
    for (let k = 0; k < n && i + 1 < geom.length; k++) {
      x += zigzag(geom[i++]); y += zigzag(geom[i++]);
      if (id === 1) { cur = [x, y]; out.push(cur); } else if (cur) cur.push(x, y);
    }
  }
  return out.filter(l => l.length >= 4);
}
