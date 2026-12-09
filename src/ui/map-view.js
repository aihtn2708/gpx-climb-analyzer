/** Leaflet map of the course, segments and checkpoints (Leaflet is loaded as a global `L`). */
import { indexAtKm } from '../core/profile.js';
import { esc } from './dom.js';
import { fmt, typeLabel } from './format.js';

const TILES = {
  topo: ['https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', { maxZoom: 17, attribution: '© OpenStreetMap, SRTM | © OpenTopoMap (CC-BY-SA)' }],
  osm: ['https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }],
};

export class MapView {
  /**
   * @param {HTMLElement} el
   * @param {{onPick?: (seg) => void}} handlers
   */
  constructor(el, { onPick } = {}) {
    this.L = window.L;
    this.available = !!this.L;
    this.onPick = onPick;
    this.layers = [];
    if (!this.available) { el.closest('.map-panel').style.display = 'none'; return; }
    const L = this.L;
    this.map = L.map(el, { zoomControl: true, attributionControl: true });
    const topo = L.tileLayer(...TILES.topo).addTo(this.map);
    L.control.layers({ 'Địa hình (OpenTopoMap)': topo, 'OpenStreetMap': L.tileLayer(...TILES.osm) }).addTo(this.map);
  }

  setData(analysis, segs) {
    if (!this.available) return;
    const L = this.L, prof = analysis.profile;
    const at = (i) => [prof.lat[i], prof.lon[i]];
    this.prof = prof;
    this.layers.forEach(l => l.remove());
    this.layers = [];
    this.selLayer = null;
    const add = (layer) => { this.layers.push(layer.addTo(this.map)); return layer; };

    const stride = Math.max(1, Math.floor(prof.lat.length / 4000));
    const ll = [];
    for (let i = 0; i < prof.lat.length; i += stride) ll.push(at(i));
    const track = add(L.polyline(ll, { color: '#ffffff', weight: 6, opacity: 0.9 }));
    add(L.polyline(ll, { color: '#222', weight: 2.5, opacity: 0.9 }));

    for (const s of segs) {
      const pts = [];
      for (let i = s.i0; i <= s.i1; i += 2) pts.push(at(i));
      add(L.polyline(pts, { color: s.type === 'climb' ? '#ff2a2a' : '#3a9bff', weight: 5, opacity: 0.85 })
        .bindTooltip(`${typeLabel(s)} #${s.rank}: ${fmt(s.lengthKm, 2)} km · ${fmt(s.gainAbs)} m · ${fmt(Math.abs(s.avgGrade), 1)}%`)
        .on('click', () => this.onPick && this.onPick(s)));
    }
    for (const w of analysis.waypoints) {
      add(L.circleMarker(at(indexAtKm(prof, w.km)), { radius: 5, color: '#8ac4ff', fillColor: '#12263b', fillOpacity: 1, weight: 2 })
        .bindTooltip(`${esc(w.name)} · km ${w.km.toFixed(2)}`));
    }
    this.hoverMarker = add(L.circleMarker(at(0), { radius: 6, color: '#000', weight: 2, fillColor: '#d7f23a', fillOpacity: 0, opacity: 0 }));
    setTimeout(() => { this.map.invalidateSize(); this.map.fitBounds(track.getBounds(), { padding: [16, 16] }); }, 0);
  }

  highlight(seg) {
    if (!this.available || !seg) return;
    if (this.selLayer) this.selLayer.remove();
    const pts = [];
    for (let i = seg.i0; i <= seg.i1; i++) pts.push([this.prof.lat[i], this.prof.lon[i]]);
    this.selLayer = this.L.polyline(pts, { color: '#d7f23a', weight: 8, opacity: 1 }).addTo(this.map);
  }

  /** Show the hover marker at profile index i (null hides it). */
  hover(i) {
    if (!this.available || !this.hoverMarker) return;
    if (i === null) { this.hoverMarker.setStyle({ opacity: 0, fillOpacity: 0 }); return; }
    this.hoverMarker.setLatLng([this.prof.lat[i], this.prof.lon[i]]);
    this.hoverMarker.setStyle({ opacity: 1, fillOpacity: 1 });
  }
}
