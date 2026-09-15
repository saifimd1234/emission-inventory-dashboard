/* Vehicular emission inventory — Outer Ring Road corridor, Bengaluru.
   Dummy values in the shape of the real model: junction camera counts →
   Vahan lookup (age / fuel / BS stage) → emission factor → g per hour.
   Replace the numbers here when the survey workbook lands. */
(function () {
  var junctions = [
    { id: 'mrt', name: 'Marathahalli Bridge',  lat: 12.9569, lng: 77.7011, pm25: 112, veh: 10400, heavy: 0.052 },
    { id: 'kdb', name: 'Kadubeesanahalli',     lat: 12.9376, lng: 77.6952, pm25: 54,  veh: 7100,  heavy: 0.031 },
    { id: 'dvb', name: 'Devarabeesanahalli',   lat: 12.9299, lng: 77.6848, pm25: 74,  veh: 8300,  heavy: 0.038 },
    { id: 'ibl', name: 'Ibblur Junction',      lat: 12.9210, lng: 77.6740, pm25: 94,  veh: 9200,  heavy: 0.061 },
    { id: 'agr', name: 'Agara Junction',       lat: 12.9224, lng: 77.6398, pm25: 86,  veh: 8900,  heavy: 0.047 },
    { id: 'csb', name: 'Central Silk Board',   lat: 12.9176, lng: 77.6229, pm25: 128, veh: 9750,  heavy: 0.074 }
  ];

  var species = [
    { key: 'pm25', label: 'PM2.5', total: 548,   plain: 'Soot fine enough to reach deep into your lungs' },
    { key: 'pm10', label: 'PM10',  total: 731,   plain: 'Coarser road dust and grit you feel in your throat' },
    { key: 'nox',  label: 'NOx',   total: 24600, plain: 'Exhaust gas that stings the airways and builds smog' },
    { key: 'co',   label: 'CO',    total: 41300, plain: 'Carbon monoxide — starves the blood of oxygen' },
    { key: 'voc',  label: 'VOC',   total: 9800,  plain: 'Fuel vapour that cooks into smog in sunlight' },
    { key: 'bc',   label: 'BC',    total: 263,   plain: 'Black carbon — the black half of soot; also warms the air' },
    { key: 'oc',   label: 'OC',    total: 148,   plain: 'Organic carbon — the oily half of soot' },
    { key: 'so2',  label: 'SO2',   total: 412,   plain: 'Sulphur gas from fuel — sharp smelling, irritates lungs' }
  ];

  /* Six transport categories. share = fraction of that species' corridor
     total; ef = fleet-average emission factor for the species, g/km. */
  var classes = [
    { key: '2w',  name: '2-Wheeler',              short: '2W',  count: 26800 },
    { key: 'car', name: 'Car',                    short: 'Car', count: 19400 },
    { key: '3w',  name: '3-Wheeler',              short: '3W',  count: 3600  },
    { key: 'lcv', name: 'Light commercial',       short: 'LCV', count: 2050  },
    { key: 'bus', name: 'Bus',                    short: 'Bus', count: 1080  },
    { key: 'hcv', name: 'Heavy commercial',       short: 'HCV', count: 720   }
  ];

  var shares = {
    pm25: { '2w': .345, car: .195, '3w': .051, lcv: .111, bus: .137, hcv: .161 },
    pm10: { '2w': .300, car: .180, '3w': .050, lcv: .120, bus: .160, hcv: .190 },
    nox:  { '2w': .090, car: .240, '3w': .030, lcv: .090, bus: .260, hcv: .290 },
    co:   { '2w': .580, car: .270, '3w': .040, lcv: .040, bus: .030, hcv: .040 },
    voc:  { '2w': .620, car: .190, '3w': .060, lcv: .050, bus: .030, hcv: .050 },
    bc:   { '2w': .210, car: .170, '3w': .030, lcv: .100, bus: .230, hcv: .260 },
    oc:   { '2w': .380, car: .180, '3w': .060, lcv: .100, bus: .130, hcv: .150 },
    so2:  { '2w': .260, car: .300, '3w': .040, lcv: .100, bus: .130, hcv: .170 }
  };

  /* Assumed vehicle-kilometres travelled per day, from the survey ranges. */
  var vkt = { '2w': '30–40', '3w': '150–200', car: '40–55', lcv: '~200', bus: '~400', hcv: '~200' };

  /* Diurnal index for the corridor, 0–100, peaking in the evening. */
  var diurnal = [12, 8, 7, 8, 14, 26, 44, 68, 88, 96, 78, 66,
                 62, 60, 58, 64, 72, 86, 100, 94, 74, 52, 34, 20];

  var HEAVY_TILT = { nox: 3.2, bc: 3.0, pm10: 1.4, so2: 1.1, pm25: 0, oc: 0, co: -2.4, voc: -2.6 };
  var avgHeavy = junctions.reduce(function (s, j) { return s + j.heavy; }, 0) / junctions.length;
  var pmTotal = junctions.reduce(function (s, j) { return s + j.pm25; }, 0);

  /* Junction share of a species: its PM2.5 share, tilted by how heavy its
     traffic mix is — Silk Board runs more freight, so more NOx and BC. */
  function junctionShare(j, key) {
    var base = j.pm25 / pmTotal;
    var tilt = 1 + (HEAVY_TILT[key] || 0) * (j.heavy - avgHeavy);
    return base * Math.max(0.25, tilt);
  }

  function junctionValue(j, key, total) {
    var norm = junctions.reduce(function (s, k) { return s + junctionShare(k, key); }, 0);
    return (junctionShare(j, key) / norm) * total;
  }

  window.EMISSION_DATA = {
    corridor: 'Outer Ring Road · Marathahalli to Central Silk Board',
    city: 'Bengaluru',
    cellSize: 200,
    junctions: junctions,
    species: species,
    classes: classes,
    shares: shares,
    vkt: vkt,
    diurnal: diurnal,
    junctionValue: junctionValue,
    ramp: ['#a9dd7c', '#5fbe4f', '#f2c53d', '#ee8b2b', '#d8412f', '#7b1418']
  };
})();
