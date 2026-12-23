// Yatay rüzgar türevleri: çevredeki noktalara en küçük karelerle düzlem oturtulur.
// Noktalar {x, y (metre, doğu/kuzey), u, v (m/s)}. Sonuç eksen dönmesinden etkilenmez, köşeli rotada da geçerlidir.
export function gradients(pts) {
  const seen = new Set(), p = pts.filter(q => q.u != null && q.v != null && !seen.has(q.x + ',' + q.y) && seen.add(q.x + ',' + q.y)), n = p.length;
  if (n < 3) return null;
  const m = k => p.reduce((s, q) => s + q[k], 0) / n, x0 = m('x'), y0 = m('y'), u0 = m('u'), v0 = m('v');
  let xx = 0, yy = 0, xy = 0, xu = 0, yu = 0, xv = 0, yv = 0;
  for (const q of p) {
    const x = q.x - x0, y = q.y - y0, u = q.u - u0, v = q.v - v0;
    xx += x * x; yy += y * y; xy += x * y; xu += x * u; yu += y * u; xv += x * v; yv += y * v;
  }
  const det = xx * yy - xy * xy;
  // Noktalar neredeyse tek çizgideyse türev güvenilmez.
  if (det < 0.02 * ((xx + yy) / 2) ** 2) return null;
  const ux = (xu * yy - yu * xy) / det, uy = (yu * xx - xu * xy) / det, vx = (xv * yy - yv * xy) / det, vy = (yv * xx - xv * xy) / det;
  return { div: ux + vy, def: Math.hypot(ux - vy, vx + uy) };
}

const rad = Math.PI / 180;
export function windUV(speedKt, dir) {
  if (speedKt == null || dir == null) return { u: null, v: null };
  const s = speedKt * 0.514444;
  return { u: -s * Math.sin(dir * rad), v: -s * Math.cos(dir * rad) };
}

// Merkeze göre metre (küçük alan için düzlem yaklaşımı)
export const toXY = (c, p) => ({ x: Math.round((p.lon - c.lon) * 111195 * Math.cos(c.lat * rad)), y: Math.round((p.lat - c.lat) * 111195) });
