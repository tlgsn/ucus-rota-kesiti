// En yakın il/ilçe adı. Liste: [ad, enlem, boylam, il merkezi mi (1/0)] (OpenStreetMap).
export function placeName(list, p) {
  const c = Math.cos(p.lat * Math.PI / 180);
  let best = null, d0 = Infinity;
  for (const [ad, lat, lon, city] of list) {
    const km = 111.2 * Math.hypot(lat - p.lat, (lon - p.lon) * c);
    // Yakın iki yerden il merkezi yeğlenir.
    if (km - (city ? 3 : 0) < d0) { d0 = km - (city ? 3 : 0); best = { ad, km }; }
  }
  return !best || best.km > 25 ? null : best.km <= 8 ? best.ad : `${best.ad} yakını`;
}

// Son sorgulanan rotalar: en yeni başta, aynı adlı rota bir kez, en çok 5.
export const routeLabel = pts => pts.map(p => p.ad || `${p.lat.toFixed(2)}, ${p.lon.toFixed(2)}`).join(' > ');
export function addRecent(list, pts) {
  const ad = routeLabel(pts);
  return [pts.map(({ lat, lon, ad }) => ({ lat, lon, ad })), ...list.filter(r => routeLabel(r) !== ad)].slice(0, 5);
}
export const validRecent = list => (Array.isArray(list) ? list : [])
  .filter(r => Array.isArray(r) && r.length > 1 && r.length <= 10 && r.every(p => Number.isFinite(p?.lat) && Number.isFinite(p?.lon))).slice(0, 5);

// Rotaya en çok maxKm uzaktaki meydanlar, rota sırasıyla. path: rota noktaları.
export function nearRoute(list, path, maxKm) {
  const out = [];
  for (const m of list) {
    const c = Math.cos(m.lat * Math.PI / 180) * 111.2, xy = p => [(p.lon - m.lon) * c, (p.lat - m.lat) * 111.2];
    let best = Infinity, at = 0, run = 0;
    for (let i = 1; i < path.length; i++) {
      const [ax, ay] = xy(path[i - 1]), [bx, by] = xy(path[i]), dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
      const t = len ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / (len * len))) : 0, d = Math.hypot(ax + t * dx, ay + t * dy);
      if (d < best) { best = d; at = run + t * len; }
      run += len;
    }
    if (best <= maxKm) out.push({ ...m, uzak: best, at });
  }
  return out.sort((a, b) => a.at - b.at || a.uzak - b.uzak);
}
// TAF'ı değişim gruplarından satırlara böler; PROB30 TEMPO birlikte kalır.
export const tafLines = taf => taf.trim().replace(/\s+/g, ' ').split(/ (?=(?:BECMG|PROB\d\d|FM\d{6})\b)|(?<!PROB\d\d) (?=TEMPO\b)/);

// Formda hazır gelen saat: içinde bulunulan saat; saatin bitmesine 20 dakika veya daha az kaldıysa bir sonraki.
export const defaultHour = now => Math.floor((now + 20 * 60e3) / 3600e3) * 3600e3;
