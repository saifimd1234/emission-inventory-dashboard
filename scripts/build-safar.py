"""Convert the SAFAR 2018 gridded emission workbooks in data/ into compact
binary grids the dashboard can load (public/data/safar/).

    python scripts/build-safar.py

Each dataset becomes one little-endian Float32 file, sector-major:
    value[sector][row][col], row 0 = southernmost cell centre, col 0 = westernmost.
Units are kept as in the source: tonnes per grid cell per year (2018).
Cells missing from a workbook are written as 0. The workbooks' TOTAL column
is dropped: it equals the sector sum to within rounding, and the page sums
the sectors it shows.
"""
import json
import math
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'public' / 'data' / 'safar'

SECTORS = ['TRN', 'WB', 'IND', 'TPP', 'RES', 'OTH']

DATASETS = [
    {
        'id': 'delhi-pm25', 'region': 'Delhi NCR', 'res': '400 m', 'pollutant': 'PM2.5',
        'file': ROOT / 'data/Re__SAFAR_EMISSION_DATA_400_m_X_400_m/GRIDDED_DELHI-PM25-Annual-2018.xlsx',
        'sheet': 'Annual-PM25', 'lon': 'LONG', 'lat': 'LAT',
        'cols': {'TRN': 'TR-2018', 'WB': 'WB-2018', 'IND': 'IN-2018', 'TPP': 'TP-2018', 'RES': 'RES-2018', 'OTH': 'OTR-2018'},
    },
    {
        'id': 'delhi-pm10', 'region': 'Delhi NCR', 'res': '400 m', 'pollutant': 'PM10',
        'file': ROOT / 'data/Re__SAFAR_EMISSION_DATA_400_m_X_400_m/GRIDDED-DELHI-PM10-Annual-2018.xlsx',
        'sheet': 'Annual-PM10', 'lon': 'LONG', 'lat': 'LAT',
        'cols': {'TRN': 'TR-2018', 'WB': 'WB-2018', 'IND': 'IN-2018', 'TPP': 'TP-2018', 'RES': 'RES-2018', 'OTH': 'OTR-2018'},
    },
    {
        'id': 'india-pm25', 'region': 'India', 'res': '10 km', 'pollutant': 'PM2.5',
        'file': ROOT / 'data/SAFAR_EMISSION_DATA_10_KM_X_10_KM/PM2.5_Total.xlsx',
        'sheet': 'PM2.5', 'lon': 'Longitude', 'lat': 'Latitude',
        'cols': {k: k for k in SECTORS},
    },
    {
        'id': 'india-pm10', 'region': 'India', 'res': '10 km', 'pollutant': 'PM10',
        'file': ROOT / 'data/SAFAR_EMISSION_DATA_10_KM_X_10_KM/PM10_Total.xlsx',
        'sheet': 'PM10', 'lon': 'Longitude', 'lat': 'Latitude',
        'cols': {k: k for k in SECTORS},
    },
    # Mumbai: the national 10 km cells whose centres lie inside the Greater
    # Mumbai extremes, 18.89-19.27 N and 72.77-72.98 E.
    {
        'id': 'mumbai-pm25', 'region': 'Mumbai', 'res': '10 km', 'pollutant': 'PM2.5',
        'domain': 'Greater Mumbai, cells centred within 18.89–19.27° N, 72.77–72.98° E',
        'file': ROOT / 'data/SAFAR_EMISSION_DATA_10_KM_X_10_KM/Mumbai_Extent_PM2.5_PM10.xlsx',
        'sheet': 'PM2.5', 'lon': 'Longitude', 'lat': 'Latitude',
        'cols': {k: k for k in SECTORS},
    },
    {
        'id': 'mumbai-pm10', 'region': 'Mumbai', 'res': '10 km', 'pollutant': 'PM10',
        'domain': 'Greater Mumbai, cells centred within 18.89–19.27° N, 72.77–72.98° E',
        'file': ROOT / 'data/SAFAR_EMISSION_DATA_10_KM_X_10_KM/Mumbai_Extent_PM2.5_PM10.xlsx',
        'sheet': 'PM10', 'lon': 'Longitude', 'lat': 'Latitude',
        'cols': {k: k for k in SECTORS},
    },
]


def grid_axis(values: np.ndarray):
    """Origin, step and count of an evenly spaced axis of cell centres."""
    u = np.unique(np.round(values, 6))
    step = float(np.median(np.diff(u)))
    n = int(round((u[-1] - u[0]) / step)) + 1
    return float(u[0]), step, n


def build(ds):
    df = pd.read_excel(ds['file'], sheet_name=ds['sheet'])
    df = df.dropna(subset=[ds['lon'], ds['lat']])
    lon0, dlon, ncols = grid_axis(df[ds['lon']].to_numpy())
    lat0, dlat, nrows = grid_axis(df[ds['lat']].to_numpy())
    ci = np.rint((df[ds['lon']].to_numpy() - lon0) / dlon).astype(int)
    ri = np.rint((df[ds['lat']].to_numpy() - lat0) / dlat).astype(int)

    grid = np.zeros((len(SECTORS), nrows, ncols), dtype='<f4')
    totals = {}
    for s, key in enumerate(SECTORS):
        v = pd.to_numeric(df[ds['cols'][key]], errors='coerce').fillna(0).clip(lower=0).to_numpy()
        grid[s, ri, ci] = v
        totals[key] = round(float(v.sum()), 1)

    OUT.mkdir(parents=True, exist_ok=True)
    name = ds['id'] + '.bin'
    (OUT / name).write_bytes(grid.tobytes())
    print(f"{ds['id']}: {ncols} x {nrows} cells, {len(df)} rows, step {dlon:.4f} x {dlat:.4f} deg, "
          f"{(OUT / name).stat().st_size / 1e6:.2f} MB")
    return {
        'id': ds['id'], 'region': ds['region'], 'res': ds['res'], 'pollutant': ds['pollutant'],
        'bin': name, 'cols': ncols, 'rows': nrows,
        'lon0': round(lon0, 6), 'lat0': round(lat0, 6), 'dlon': round(dlon, 6), 'dlat': round(dlat, 6),
        'sectors': SECTORS, 'totals': totals,
        'source': ds['file'].relative_to(ROOT).as_posix(),
        **({'domain': ds['domain']} if 'domain' in ds else {}),
    }


def box_totals(coarse, fine):
    """Sector totals of the coarse grid over cells whose centres fall inside
    the fine grid's domain: the same area seen by the other inventory."""
    grid = np.fromfile(OUT / coarse['bin'], dtype='<f4').reshape(len(SECTORS), coarse['rows'], coarse['cols'])
    w = fine['lon0'] - fine['dlon'] / 2
    e = fine['lon0'] + (fine['cols'] - 0.5) * fine['dlon']
    s = fine['lat0'] - fine['dlat'] / 2
    n = fine['lat0'] + (fine['rows'] - 0.5) * fine['dlat']
    lons = coarse['lon0'] + np.arange(coarse['cols']) * coarse['dlon']
    lats = coarse['lat0'] + np.arange(coarse['rows']) * coarse['dlat']
    cm = (lons >= w) & (lons <= e)
    rm = (lats >= s) & (lats <= n)
    sub = grid[:, rm][:, :, cm]
    return {
        'dataset': coarse['id'], 'cells': int(rm.sum() * cm.sum()),
        'totals': {k: round(float(sub[i].sum()), 1) for i, k in enumerate(SECTORS)},
    }


def main():
    built = [build(ds) for ds in DATASETS]
    by_id = {d['id']: d for d in built}
    for pol in ('pm25', 'pm10'):
        by_id[f'delhi-{pol}']['compare'] = box_totals(by_id[f'india-{pol}'], by_id[f'delhi-{pol}'])
    index = {
        'title': 'SAFAR gridded emission inventory',
        'year': 2018,
        'unit': 'tonnes per grid cell per year',
        'cellRef': 'centre',
        'datasets': built,
    }
    (OUT / 'index.json').write_text(json.dumps(index, indent=1))
    print('wrote', OUT / 'index.json')


if __name__ == '__main__':
    main()
