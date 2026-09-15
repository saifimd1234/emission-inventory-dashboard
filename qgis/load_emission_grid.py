"""
Load an emission grid exported from the dashboard into QGIS.

The dashboard's "QGIS map" page draws the grid in a local metric CRS
(Equidistant Cylindrical, true scale at Bengaluru's latitude), so every cell
is an exact square in metres. This script reads the exported raster with
that CRS, applies the same green -> maroon log colour ramp, draws the cell
outlines, and adds the OSM road network and the tracked junctions.

How to run (QGIS 3.28 or later):
  1. In the dashboard, open QGIS map and click
       "Grid raster (.asc + .prj)"  and  "Junctions (.geojson)".
  2. In QGIS: Plugins > Python Console > Show Editor > Open Script > this file.
  3. Set EXPORT_DIR below if the files are not in your Downloads folder.
  4. Click Run.
"""
import glob
import json
import math
import os

from qgis.core import (
    QgsColorRampShader,
    QgsCoordinateReferenceSystem,
    QgsFeature,
    QgsField,
    QgsFillSymbol,
    QgsGeometry,
    QgsGraduatedSymbolRenderer,
    QgsLineSymbol,
    QgsMarkerSymbol,
    QgsPalLayerSettings,
    QgsPointXY,
    QgsProject,
    QgsRasterBandStats,
    QgsRasterLayer,
    QgsRasterShader,
    QgsRendererRange,
    QgsRuleBasedRenderer,
    QgsSingleBandPseudoColorRenderer,
    QgsTextFormat,
    QgsVectorLayer,
    QgsVectorLayerSimpleLabeling,
)
from qgis.PyQt.QtCore import QVariant
from qgis.PyQt.QtGui import QColor

try:
    import processing
except ImportError:  # outside the QGIS desktop
    processing = None

# ── settings ────────────────────────────────────────────────────────────────
EXPORT_DIR = None            # None = your Downloads folder
REPO_DIR = None              # None = the folder above this script
DRAW_CELL_OUTLINES = True    # skipped automatically above MAX_OUTLINE_CELLS
MAX_OUTLINE_CELLS = 250_000
ADD_OSM_BASEMAP = True
OPACITY = 0.82

# Must match src/gis/projection.ts and src/gis/params.ts
PROJ4 = ("+proj=eqc +lat_ts=12.9716 +lat_0=0 +lon_0=77.5946 +x_0=0 +y_0=0 "
         "+datum=WGS84 +units=m +no_defs")
RAMP_STOPS = [
    (0.00, "#2e9d4f"),
    (0.20, "#8cc63f"),
    (0.40, "#f2c53d"),
    (0.60, "#ee8b2b"),
    (0.78, "#d8412f"),
    (0.90, "#9c2a1f"),
    (1.00, "#5c0f12"),
]
LOG_DECADES = 3
ROAD_CLASSES = ["motorway", "trunk", "primary", "secondary", "tertiary"]
ROAD_STYLE = {"motorway": (0.6, 170), "trunk": (0.5, 150), "primary": (0.4, 120),
              "secondary": (0.28, 90), "tertiary": (0.18, 60)}


def newest(folder, pattern):
    files = glob.glob(os.path.join(folder, pattern))
    return max(files, key=os.path.getmtime) if files else None


def ramp_colour(t):
    t = max(0.0, min(1.0, t))
    for (t0, c0), (t1, c1) in zip(RAMP_STOPS, RAMP_STOPS[1:]):
        if t <= t1:
            k = (t - t0) / (t1 - t0) if t1 > t0 else 0
            a, b = QColor(c0), QColor(c1)
            return QColor(round(a.red() + (b.red() - a.red()) * k),
                          round(a.green() + (b.green() - a.green()) * k),
                          round(a.blue() + (b.blue() - a.blue()) * k))
    return QColor(RAMP_STOPS[-1][1])


def fmt(v):
    if v >= 1000:
        return f"{v / 1000:.1f} kg"
    if v >= 10:
        return f"{v:.0f} g"
    return f"{v:.2g} g"


def log_items(vmax, steps=32):
    """Colour-ramp items spaced evenly in log10 over LOG_DECADES below the peak."""
    floor = vmax / 10 ** LOG_DECADES
    clear = QColor(0, 0, 0, 0)
    items = [QgsColorRampShader.ColorRampItem(floor, clear, "below floor")]
    for i in range(steps + 1):
        t = i / steps
        v = floor * 10 ** (t * LOG_DECADES)
        colour = ramp_colour(t)
        colour.setAlpha(round(255 * min(1.0, 0.28 + t * 6)))
        items.append(QgsColorRampShader.ColorRampItem(v, colour, fmt(v) if i % 8 == 0 else ""))
    return items


project = QgsProject.instance()
crs = QgsCoordinateReferenceSystem.fromProj(PROJ4)
downloads = EXPORT_DIR or os.path.join(os.path.expanduser("~"), "Downloads")
if REPO_DIR is None:
    try:
        REPO_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    except NameError:
        REPO_DIR = os.getcwd()

# ── basemap ─────────────────────────────────────────────────────────────────
if ADD_OSM_BASEMAP and not project.mapLayersByName("OpenStreetMap"):
    osm = QgsRasterLayer("type=xyz&url=https://tile.openstreetmap.org/{z}/{x}/{y}.png&zmax=19&zmin=0",
                         "OpenStreetMap", "wms")
    if osm.isValid():
        osm.renderer().setOpacity(0.55)
        project.addMapLayer(osm)

# ── grid raster ─────────────────────────────────────────────────────────────
asc = newest(downloads, "bengaluru_*.asc")
if not asc:
    raise FileNotFoundError(f"No bengaluru_*.asc in {downloads}. Export it from the dashboard first.")

name = os.path.splitext(os.path.basename(asc))[0]
grid = QgsRasterLayer(asc, "Emission grid · " + name.replace("bengaluru_", ""))
if not grid.isValid():
    raise RuntimeError("QGIS could not read " + asc)
grid.setCrs(crs)

stats = grid.dataProvider().bandStatistics(1, QgsRasterBandStats.Max)
vmax = stats.maximumValue or 1.0
ramp = QgsColorRampShader()
ramp.setColorRampType(QgsColorRampShader.Interpolated)
ramp.setColorRampItemList(log_items(vmax))
ramp.setClip(True)
shader = QgsRasterShader()
shader.setRasterShaderFunction(ramp)
renderer = QgsSingleBandPseudoColorRenderer(grid.dataProvider(), 1, shader)
renderer.setOpacity(OPACITY)
grid.setRenderer(renderer)
project.addMapLayer(grid)
project.setCrs(crs)

ext = grid.extent()
cell = grid.rasterUnitsPerPixelX()
ncells = grid.width() * grid.height()
print(f"Grid {grid.width()} x {grid.height()} cells, {cell:.0f} m, peak {vmax:.4g}")

# ── cell outlines with the value attached ───────────────────────────────────
if DRAW_CELL_OUTLINES and processing and ncells <= MAX_OUTLINE_CELLS:
    extent = f"{ext.xMinimum()},{ext.xMaximum()},{ext.yMinimum()},{ext.yMaximum()}"
    cells = processing.run("native:creategrid", {
        "TYPE": 2, "EXTENT": extent, "HSPACING": cell, "VSPACING": cell,
        "HOVERLAY": 0, "VOVERLAY": 0, "CRS": crs, "OUTPUT": "memory:cells"})["OUTPUT"]
    cells = processing.run("native:zonalstatisticsfb", {
        "INPUT": cells, "INPUT_RASTER": grid, "RASTER_BAND": 1, "COLUMN_PREFIX": "load_",
        "STATISTICS": [2], "OUTPUT": "memory:cells"})["OUTPUT"]  # 2 = mean
    cells.setName(f"Grid cells · {cell:.0f} m")
    cells.setCrs(crs)
    outline = QgsFillSymbol.createSimple({"color": "0,0,0,0", "outline_color": "29,31,32,70",
                                          "outline_width": "0.1"})
    cells.renderer().setSymbol(outline)
    project.addMapLayer(cells)
elif DRAW_CELL_OUTLINES:
    print(f"Skipping cell outlines: {ncells:,} cells is above {MAX_OUTLINE_CELLS:,}.")

# ── road network ────────────────────────────────────────────────────────────
roads_json = os.path.join(REPO_DIR, "public", "data", "bengaluru-roads.json")
if os.path.exists(roads_json) and not project.mapLayersByName("OSM roads"):
    with open(roads_json, encoding="utf-8") as f:
        data = json.load(f)
    roads = QgsVectorLayer("LineString?crs=EPSG:4326", "OSM roads", "memory")
    pr = roads.dataProvider()
    pr.addAttributes([QgsField("class", QVariant.String), QgsField("name", QVariant.String),
                      QgsField("link", QVariant.Int), QgsField("oneway", QVariant.Int)])
    roads.updateFields()
    feats = []
    for code, flat, road_name in data["ways"]:
        rc = (code % 100) % 10
        pts = [QgsPointXY(flat[i + 1] / 1e5, flat[i] / 1e5) for i in range(0, len(flat), 2)]
        feat = QgsFeature(roads.fields())
        feat.setGeometry(QgsGeometry.fromPolylineXY(pts))
        feat.setAttributes([ROAD_CLASSES[rc], road_name, int((code % 100) >= 10), int(code >= 100)])
        feats.append(feat)
    pr.addFeatures(feats)
    root = QgsRuleBasedRenderer.Rule(None)
    for cls in ROAD_CLASSES:
        width, alpha = ROAD_STYLE[cls]
        sym = QgsLineSymbol.createSimple({"color": f"29,31,32,{alpha}", "width": str(width)})
        root.appendChild(QgsRuleBasedRenderer.Rule(sym, 0, 0, f"\"class\" = '{cls}'", cls))
    roads.setRenderer(QgsRuleBasedRenderer(root))
    project.addMapLayer(roads)
    print(f"Roads: {len(feats):,} ways")

# ── junctions ───────────────────────────────────────────────────────────────
gj = newest(downloads, "bengaluru_junctions*.geojson")
if gj:
    junc = QgsVectorLayer(gj, "Tracked junctions", "ogr")
    floor = vmax / 10 ** LOG_DECADES
    ranges = []
    for i in range(12):
        lo_t, hi_t = i / 12, (i + 1) / 12
        lo, hi = floor * 10 ** (lo_t * LOG_DECADES), floor * 10 ** (hi_t * LOG_DECADES)
        sym = QgsMarkerSymbol.createSimple({
            "name": "square", "size": "4.2", "color": ramp_colour((lo_t + hi_t) / 2).name(),
            "outline_color": "255,255,255", "outline_width": "0.45"})
        ranges.append(QgsRendererRange(lo if i else 0, hi if i < 11 else 1e30, sym, f"{fmt(lo)} – {fmt(hi)}"))
    junc.setRenderer(QgsGraduatedSymbolRenderer("cell_value", ranges))
    label = QgsPalLayerSettings()
    label.fieldName = "name"
    label.enabled = True
    text = QgsTextFormat()
    text.setSize(8)
    label.setFormat(text)
    junc.setLabeling(QgsVectorLayerSimpleLabeling(label))
    junc.setLabelsEnabled(True)
    project.addMapLayer(junc)

try:
    from qgis.utils import iface
    iface.mapCanvas().setExtent(ext)
    iface.mapCanvas().refresh()
except Exception:
    pass

print("Loaded. Values are", "g per km² per hour" if "km2" in name else "g per cell per hour (unless exported per km²)")
