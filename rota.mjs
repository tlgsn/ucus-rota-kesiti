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
