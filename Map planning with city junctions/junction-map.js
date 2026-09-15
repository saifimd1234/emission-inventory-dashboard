/* <junction-map species="pm25" selected="csb"> — Leaflet plot of the 200 m
   camera cells on the ORR corridor. Owns its own container, so it never
   races the host's mount. Emits `junction-select`. */
(function () {
  var INK = '#1d1f20', DEEP = '#43090c', STEEL = '#7b1418', PAPER = '#f2f2f3';

  function fmt(v) {
    if (v >= 1000) return (v / 1000).toFixed(v >= 10000 ? 0 : 1) + ' kg';
    return Math.round(v) + ' g';
  }

  class JunctionMap extends HTMLElement {
    static get observedAttributes() { return ['species', 'selected']; }

    connectedCallback() {
      if (this._built) return;
      this._built = true;
      this.style.cssText = 'display:block;position:relative;width:100%;height:100%';
      this._el = document.createElement('div');
      this._el.style.cssText = 'position:absolute;inset:0;background:#e9e9ea';
      this.appendChild(this._el);
      this._wait();
    }

    attributeChangedCallback() { if (this._map) this._paint(); }

    _wait() {
      if (window.L && window.EMISSION_DATA && this._el.clientWidth > 0) return this._init();
      setTimeout(this._wait.bind(this), 60);
    }

    _emit(id) {
      this.dispatchEvent(new CustomEvent('junction-select', { detail: { id: id }, bubbles: true }));
    }

    _init() {
      var L = window.L, D = window.EMISSION_DATA, self = this;
      var pts = D.junctions.map(function (j) { return [j.lat, j.lng]; });

      var map = L.map(this._el, { zoomControl: true, scrollWheelZoom: true });
      this._map = map;

      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© OpenStreetMap contributors', maxZoom: 19
      }).addTo(map);
      map.getPane('tilePane').style.filter = 'grayscale(1) brightness(1.07) contrast(0.88)';

      L.polyline(pts, { color: '#9c2a1f', weight: 2, opacity: 0.5, dashArray: '5 5' }).addTo(map);

      this._rects = {};
      this._marks = {};
      D.junctions.forEach(function (j) {
        var dLat = (D.cellSize / 2) / 111320;
        var dLng = (D.cellSize / 2) / (111320 * Math.cos(j.lat * Math.PI / 180));
        var rect = L.rectangle(
          [[j.lat - dLat, j.lng - dLng], [j.lat + dLat, j.lng + dLng]],
          { color: DEEP, weight: 1, fillColor: STEEL, fillOpacity: 0.78 }
        ).addTo(map);
        rect.on('click', function () { self._emit(j.id); });
        self._rects[j.id] = rect;

        var mark = L.marker([j.lat, j.lng], {
          icon: L.divIcon({ className: 'jm-pin', iconSize: [190, 28], iconAnchor: [14, 14], html: '' }),
          keyboard: false
        }).addTo(map);
        mark.on('click', function () { self._emit(j.id); });
        self._marks[j.id] = mark;
      });

      map.fitBounds(L.latLngBounds(pts).pad(0.28));
      if (window.ResizeObserver) {
        new ResizeObserver(function () { map.invalidateSize(); }).observe(this._el);
      }
      this._paint();
    }

    _paint() {
      var D = window.EMISSION_DATA;
      var key = this.getAttribute('species') || 'pm25';
      var sel = this.getAttribute('selected');
      var spec = D.species.filter(function (s) { return s.key === key; })[0] || D.species[0];

      var vals = D.junctions.map(function (j) { return D.junctionValue(j, key, spec.total); });
      var min = Math.min.apply(null, vals), max = Math.max.apply(null, vals);
      var ramp = D.ramp;

      var self = this;
      D.junctions.forEach(function (j, i) {
        var t = max > min ? (vals[i] - min) / (max - min) : 0.5;
        var color = ramp[Math.min(ramp.length - 1, Math.floor(t * ramp.length * 0.999))];
        var on = sel === j.id;

        self._rects[j.id].setStyle({
          fillColor: color,
          fillOpacity: on ? 0.92 : 0.78,
          weight: on ? 2 : 1,
          color: on ? STEEL : DEEP
        });

        self._marks[j.id].getElement().innerHTML =
          '<div style="display:flex;align-items:center;gap:7px;cursor:pointer">' +
            '<span style="width:26px;height:26px;flex:none;background:' + color +
              ';border:1px solid ' + (on ? STEEL : DEEP) + ';box-shadow:0 0 0 ' + (on ? '3px' : '2px') +
              ' rgba(242,242,243,.8)' + (on ? ',0 0 0 4px ' + STEEL : '') + '"></span>' +
            '<span style="font:600 12.5px/1.1 \'Barlow Condensed\',sans-serif;letter-spacing:.01em;color:' + INK +
              ';background:rgba(242,242,243,.9);padding:3px 6px;border:1px solid rgba(29,31,32,.18);white-space:nowrap">' +
              fmt(vals[i]) + '</span>' +
          '</div>';
      });
    }
  }

  if (!customElements.get('junction-map')) customElements.define('junction-map', JunctionMap);
})();
