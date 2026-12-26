const R = 6371, rad = Math.PI / 180;

export function parseCoord(s) {
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(s);
  if (!m) return null;
  const lat = +m[1], lon = +m[2];
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
}

export function distKm(a, b) {
  const s = Math.sin((b.lat - a.lat) * rad / 2) ** 2
    + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lon - a.lon) * rad / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

// Büyük daire üzerinde a→b arasında f oranındaki nokta
function between(a, b, f) {
  const d = distKm(a, b) / R;
  if (d < 1e-9) return { lat: a.lat, lon: a.lon };
  const A = Math.sin((1 - f) * d) / Math.sin(d), B = Math.sin(f * d) / Math.sin(d);
  const v = p => [Math.cos(p.lat * rad) * Math.cos(p.lon * rad), Math.cos(p.lat * rad) * Math.sin(p.lon * rad), Math.sin(p.lat * rad)];
  const [x, y, z] = v(a).map((c, i) => A * c + B * v(b)[i]);
  return { lat: Math.atan2(z, Math.hypot(x, y)) / rad, lon: Math.atan2(y, x) / rad };
}

export const routeLength = pts => pts.slice(1).reduce((s, p, i) => s + distKm(pts[i], p), 0);

// Rota boyunca eşit aralıklı n nokta
export function sampleRoute(pts, n) {
  const legs = pts.slice(1).map((p, i) => distKm(pts[i], p));
  const total = legs.reduce((a, b) => a + b, 0);
  return Array.from({ length: n }, (_, i) => {
    const km = total * i / (n - 1);
    let k = 0, start = 0;
    while (k < legs.length - 1 && km > start + legs[k]) start += legs[k++];
    const f = legs[k] ? Math.min(1, (km - start) / legs[k]) : 0;
    return { km, ...between(pts[k], pts[k + 1], f) };
  });
}

// p noktasından, a→b yönüne göre açı kadar dönük doğrultuda km uzaktaki nokta
export function offset(p, a, b, angle, km) {
  const c = Math.cos(p.lat * rad), t = Math.atan2((b.lon - a.lon) * c, b.lat - a.lat) + angle * rad;
  return { lat: p.lat + km * Math.cos(t) / 111.195, lon: p.lon + km * Math.sin(t) / (111.195 * c) };
}

// Koridor: rotanın iki yanında km uzaklığa kadar kalan yerler. pts: sampleRoute çıktısı.
// Her bacak ayrı ele alınır; böylece gidiş-dönüş rotalarında iki geçiş de sayılır.
export function corridor(places, pts, km) {
  const segs = [], total = pts.at(-1).km, step = total / (pts.length - 1), idx = x => Math.min(pts.length - 1, Math.max(0, Math.round(x / step)));
  for (let k = 1, start = 0; k < places.length; k++) {
    const end = start + distKm(places[k - 1], places[k]);
    const line = [{ ...places[k - 1], km: start }, ...pts.filter(p => p.km > start + 1e-6 && p.km < end - 1e-6), { ...places[k], km: end }];
    for (let i = 1; i < line.length; i++) segs.push({ a: line[i - 1], b: line[i], leg: k, ia: idx(line[i - 1].km), ib: idx(line[i].km), first: k === 1 && i === 1, last: k === places.length - 1 && i === line.length - 1 });
    start = end;
  }
  return {
    // Merkezi p olan, yarıçapı size km'lik parçaya değebilecek rota parçaları
    near: (p, size) => segs.filter(s => { const d = toSegment(p, s); return d.d <= km + size; }),
    // p'nin bağlı olduğu örnek numaraları; rotanın başından önce ve sonundan sonra kalan yerler sayılmaz
    hits(p, list) {
      const best = new Map();
      for (const s of list) { const d = toSegment(p, s); if (!best.has(s.leg) || d.d < best.get(s.leg).d) best.set(s.leg, { ...d, s }); }
      const out = [];
      for (const { d, t, s } of best.values()) if (d <= km && !(s.first && t < 0) && !(s.last && t > 1)) out.push(s.ia, s.ib);
      return out;
    },
  };
}
function toSegment(p, { a, b }) {
  const c = Math.cos(p.lat * rad) * 111.195, ax = (a.lon - p.lon) * c, ay = (a.lat - p.lat) * 111.195, dx = (b.lon - a.lon) * c, dy = (b.lat - a.lat) * 111.195;
  const t = -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1e-12), q = Math.min(1, Math.max(0, t));
  return { d: Math.hypot(ax + q * dx, ay + q * dy), t };
}
