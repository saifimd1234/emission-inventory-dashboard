/* The SAFAR grid on the map, drawn tile by tile.

   The grid used to be one small image (one pixel per cell) stretched over
   its bounds. Zoomed in, the browser samples that image unevenly: at 400 m a
   cell is ~100 screen pixels, and columns came out 50, 110 or 167 pixels wide,
   shifted against the true cell edges, the pin and the hover. Here every
   screen pixel of every 256-pixel tile is mapped back to longitude and
   latitude (Web Mercator, exactly as Leaflet places tiles) and takes the cell
   whose edges contain it, so a cell is drawn exactly where its 0.004° box is
   at every zoom, and hit-testing (cellIndex) agrees with what is drawn.

   Smooth mode interpolates between cell centres (bilinear), for reading the
   pattern; the numbers behind it are still the cells'. */
import L from 'leaflet';
import type { Dataset } from './safar';

export interface GridPaint {
  ds: Dataset;
  /* per cell RGBA, alpha 0 where nothing is drawn */
  rgba: Uint8ClampedArray;
  /* per cell position on the colour ramp (−1 none), and the ramp itself: when
     given, smooth mode interpolates the ramp position instead of the colour */
  t?: Float32Array | null;
  lut?: Uint8ClampedArray | null;
  smooth: boolean;
  /* thin cell edges, drawn once a cell is at least this many screen pixels wide */
  lines: boolean;
  dark: boolean;
}

const LINE_MIN_PX = 14;

export class SafarGridLayer extends L.GridLayer {
  private paint: GridPaint | null = null;

  setPaint(p: GridPaint | null) {
    this.paint = p;
    /* repaint the tiles in place: no flash of empty tiles */
    const tiles = (this as unknown as { _tiles: Record<string, { el: HTMLCanvasElement; coords: L.Coords }> })._tiles || {};
    for (const k in tiles) this.drawTile(tiles[k].el, tiles[k].coords);
  }

  createTile(coords: L.Coords): HTMLElement {
    const c = document.createElement('canvas');
    this.drawTile(c, coords);
    return c;
  }

  private drawTile(canvas: HTMLCanvasElement, coords: L.Coords) {
    const ts = this.getTileSize(), dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.round(ts.x * dpr), H = Math.round(ts.y * dpr);
    if (canvas.width !== W) canvas.width = W;
    if (canvas.height !== H) canvas.height = H;
    canvas.style.width = ts.x + 'px';
    canvas.style.height = ts.y + 'px';
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, W, H);
    const p = this.paint;
    if (!p) return;
    const { ds } = p;
    const world = 256 * Math.pow(2, coords.z);

    /* fractional column / row (in cell units, cell centre = integer) of every
       pixel column / row of the tile */
    const fc = new Float64Array(W), fr = new Float64Array(H);
    for (let x = 0; x < W; x++) {
      const gx = coords.x * ts.x + (x + 0.5) / dpr;
      fc[x] = ((gx / world) * 360 - 180 - ds.lon0) / ds.dlon;
    }
    for (let y = 0; y < H; y++) {
      const gy = coords.y * ts.y + (y + 0.5) / dpr;
      const lat = (2 * Math.atan(Math.exp(Math.PI * (1 - 2 * gy / world))) - Math.PI / 2) * 180 / Math.PI;
      fr[y] = (lat - ds.lat0) / ds.dlat;
    }
    /* nothing of the grid in this tile */
    const cMin = Math.min(fc[0], fc[W - 1]), cMax = Math.max(fc[0], fc[W - 1]);
    const rMin = Math.min(fr[0], fr[H - 1]), rMax = Math.max(fr[0], fr[H - 1]);
    if (cMax < -1 || cMin > ds.cols || rMax < -1 || rMin > ds.rows) return;

    const img = ctx.createImageData(W, H), px = img.data, src = p.rgba, cols = ds.cols, rows = ds.rows;
    if (!p.smooth) {
      const ci = new Int32Array(W), ri = new Int32Array(H);
      for (let x = 0; x < W; x++) { const c = Math.round(fc[x]); ci[x] = c >= 0 && c < cols ? c : -1; }
      for (let y = 0; y < H; y++) { const r = Math.round(fr[y]); ri[y] = r >= 0 && r < rows ? r : -1; }
      for (let y = 0; y < H; y++) {
        const r = ri[y];
        if (r < 0) continue;
        const rowBase = r * cols, o = y * W * 4;
        for (let x = 0; x < W; x++) {
          const c = ci[x];
          if (c < 0) continue;
          const s = (rowBase + c) * 4;
          if (!src[s + 3]) continue;
          const d = o + x * 4;
          px[d] = src[s]; px[d + 1] = src[s + 1]; px[d + 2] = src[s + 2]; px[d + 3] = src[s + 3];
        }
      }
    } else {
      const t = p.t, lut = p.lut;
      const c0 = new Int32Array(W), wx = new Float32Array(W), r0 = new Int32Array(H), wy = new Float32Array(H);
      for (let x = 0; x < W; x++) { c0[x] = Math.floor(fc[x]); wx[x] = fc[x] - c0[x]; }
      for (let y = 0; y < H; y++) { r0[y] = Math.floor(fr[y]); wy[y] = fr[y] - r0[y]; }
      const at = (r: number, c: number) => (r >= 0 && r < rows && c >= 0 && c < cols ? r * cols + c : -1);
      const idx = [0, 0, 0, 0], w = [0, 0, 0, 0];
      for (let y = 0; y < H; y++) {
        const ra = r0[y], fy = wy[y], o = y * W * 4;
        if (ra < -1 || ra >= rows) continue;
        for (let x = 0; x < W; x++) {
          const ca = c0[x], fx = wx[x];
          if (ca < -1 || ca >= cols) continue;
          idx[0] = at(ra, ca); idx[1] = at(ra, ca + 1); idx[2] = at(ra + 1, ca); idx[3] = at(ra + 1, ca + 1);
          w[0] = (1 - fx) * (1 - fy); w[1] = fx * (1 - fy); w[2] = (1 - fx) * fy; w[3] = fx * fy;
          let ws = 0, a = 0, cr = 0, cg = 0, cb = 0, tt = 0;
          for (let k = 0; k < 4; k++) {
            const i = idx[k];
            if (i < 0) continue;
            const s = i * 4, al = src[s + 3];
            if (!al) continue;
            const wk = w[k];
            ws += wk; a += wk * al;
            if (t && lut) tt += wk * t[i];
            else { cr += wk * src[s]; cg += wk * src[s + 1]; cb += wk * src[s + 2]; }
          }
          if (ws <= 0) continue;
          const d = o + x * 4;
          if (t && lut) {
            const li = Math.round(Math.max(0, Math.min(1, tt / ws)) * 255) * 4;
            px[d] = lut[li]; px[d + 1] = lut[li + 1]; px[d + 2] = lut[li + 2];
          } else { px[d] = cr / ws; px[d + 1] = cg / ws; px[d + 2] = cb / ws; }
          /* the edge of the footprint fades over half a cell */
          px[d + 3] = a;
        }
      }
    }
    ctx.putImageData(img, 0, 0);

    /* cell edges, once cells are big enough to tell apart */
    const cellPx = Math.abs(fc[W - 1] - fc[0]) > 0 ? (W - 1) / Math.abs(fc[W - 1] - fc[0]) : 0;
    if (p.lines && cellPx >= LINE_MIN_PX * dpr) {
      ctx.fillStyle = p.dark ? 'rgba(255,255,255,0.22)' : 'rgba(20,20,20,0.16)';
      const lw = Math.max(1, Math.round(dpr));
      /* the pixel span of the grid inside this tile */
      let x0 = W, x1 = -1, y0 = H, y1 = -1;
      for (let x = 0; x < W; x++) if (fc[x] >= -0.5 && fc[x] <= cols - 0.5) { if (x < x0) x0 = x; x1 = x; }
      for (let y = 0; y < H; y++) if (fr[y] >= -0.5 && fr[y] <= rows - 0.5) { if (y < y0) y0 = y; y1 = y; }
      if (x1 >= x0 && y1 >= y0) {
        for (let x = Math.max(1, x0); x <= x1 + 1 && x < W; x++) {
          if (Math.floor(fc[x - 1] + 0.5) !== Math.floor(fc[x] + 0.5)) ctx.fillRect(x, y0, lw, y1 - y0 + 1);
        }
        for (let y = Math.max(1, y0); y <= y1 + 1 && y < H; y++) {
          if (Math.floor(fr[y - 1] + 0.5) !== Math.floor(fr[y] + 0.5)) ctx.fillRect(x0, y, x1 - x0 + 1, lw);
        }
      }
    }
  }
}
