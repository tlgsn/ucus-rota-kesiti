// Bir noktanın dikey profili ve kesit üzerinde ara değer hesabı. Yükseklikler metre.
const rad = Math.PI / 180;
export const FT = 3.28084;

// Ellrod–Knapp TI2 indeksi, 10⁻⁷ s⁻². Helimet grafiklerini çizen RIP programındaki (NCAR/RIP, fields.f) tanımın aynısı.
export const turbIndex = (shear, def, div) => Math.max(0, shear * (def - div) * 1e7);
// Helimet kılavuzundaki sınırlar 2/4/8/16; ölçekte 1 hafif, 2 orta, 3 kuvvetli, 4 çok kuvvetli.
export const severity = ti => ti < 2 ? ti / 2 : Math.min(5, Math.log2(ti));
export const TURB_NAMES = ['zayıf/yok', 'hafif', 'orta', 'kuvvetli', 'çok kuvvetli'];

// Buzlanma koşulu (Helimet kılavuzu s. 19): nem %70 üstü ve sıcaklık -1 ile -15°C arası. Nem arttıkça şiddet artar.
export const ICE_NAMES = ['koşul yok', 'nem %70–80', 'nem %80–90', 'nem %90 üstü'];
export function icing(temp, rh) {
  if (temp == null || rh == null) return null;
  return temp > -1 || temp < -15 ? 0 : Math.max(0, Math.min((rh - 60) / 10, 3.99));
}

export function profile(col, levels, t) {
  const h = col.h, uv = (s, d) => s == null || d == null ? [null, null] : [-s * Math.sin(d * rad), -s * Math.cos(d * rad)];
  const [u0, v0] = uv(h.wind_speed_10m?.[t], h.wind_direction_10m?.[t]);
  const out = [{ z: col.elev + 10, u: u0, v: v0, temp: h.temperature_2m?.[t], rh: h.relative_humidity_2m?.[t], cloud: null, div: h.div_10m?.[t], def: h.def_10m?.[t] }];
  for (const l of levels) {
    const g = k => h[`${k}_${l}hPa`]?.[t];
    const z = g('geopotential_height');
    // Yer altında kalan seviyeler modelin uydurduğu değerlerdir, atılır.
    if (z == null || z < col.elev + 30) continue;
    const [u, v] = uv(g('wind_speed'), g('wind_direction'));
    out.push({ z, u, v, temp: g('temperature'), rh: g('relative_humidity'), cloud: g('cloud_cover'), div: g('div'), def: g('def'), w: g('w') });
  }
  out.forEach((p, i) => {
    const a = out[Math.max(0, i - 1)], b = out[Math.min(out.length - 1, i + 1)];
    if (p.div != null) p.div5 = p.div * 1e5;
    if (p.w != null) p.wcm = p.w * 100;
    if (a === b || p.div == null || p.def == null || [a.u, b.u].includes(null)) return;
    p.ti = turbIndex(Math.hypot(b.u - a.u, b.v - a.v) * 0.514444 / (b.z - a.z), p.def, p.div);
    p.sev = severity(p.ti);
  });
  return out;
}

// Taşma yapmayan kübik ara değer (PCHIP): nokta değerlerini aynen korur, arada yeni tepe/çukur üretmez.
const slope = (h0, h1, d0, d1) => d0 * d1 <= 0 ? 0 : 3 * (h0 + h1) / ((2 * h1 + h0) / d0 + (h1 + 2 * h0) / d1);
function hermite(x0, x1, y0, y1, m0, m1, x) {
  const h = x1 - x0, t = (x - x0) / h, t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * h * m0 + (3 * t2 - 2 * t3) * y1 + (t3 - t2) * h * m1;
}
export function curve(x, y) {
  const n = x.length, h = [], d = [], m = [];
  for (let i = 0; i < n - 1; i++) { h.push(x[i + 1] - x[i]); d.push((y[i + 1] - y[i]) / h[i]); }
  for (let i = 0; i < n; i++) m.push(n < 2 ? 0 : i === 0 ? d[0] : i === n - 1 ? d[n - 2] : slope(h[i - 1], h[i], d[i - 1], d[i]));
  return q => {
    if (!n) return null;
    if (q <= x[0]) return y[0];
    if (q >= x[n - 1]) return y[n - 1];
    let i = 0; while (x[i + 1] < q) i++;
    return hermite(x[i], x[i + 1], y[i], y[i + 1], m[i], m[i + 1], q);
  };
}

export function atHeight(prof, z, key) {
  const c = prof.curves ??= {};
  if (!c[key]) { const p = prof.filter(q => q[key] != null); c[key] = curve(p.map(q => q.z), p.map(q => q[key])); }
  return c[key](z);
}

// Rota boyunca ara değer: at(i), i. sütunun değeri. Yalnız komşu sütunlara bakar.
export function across(cols, km, at) {
  let i = 0;
  while (i < cols.length - 2 && cols[i + 1].km < km) i++;
  const a = Math.max(0, i - 1), x = [], y = [];
  for (let k = a; k <= Math.min(cols.length - 1, i + 2); k++) { const v = at(k); if (v != null) { x.push(cols[k].km); y.push(v); } }
  return curve(x, y)(km);
}

export function value(cols, profs, km, z, key) {
  if (key === 'ice') return icing(value(cols, profs, km, z, 'temp'), value(cols, profs, km, z, 'rh'));
  if (key !== 'wind') return across(cols, km, i => atHeight(profs[i], z, key));
  const u = value(cols, profs, km, z, 'u'), v = value(cols, profs, km, z, 'v');
  return u == null || v == null ? null : Math.hypot(u, v);
}

// value() ile aynı sonucu bütün ızgara için verir; her satırda sütun değerleri ve eğriler bir kez hesaplanır.
// Dönen dizi satır satır: [j * kms.length + i], değer yoksa NaN.
export function grid(cols, profs, kms, zs, key) {
  const n = kms.length, out = new Float64Array(n * zs.length);
  if (key === 'ice' || key === 'wind') {
    const [a, b] = (key === 'ice' ? ['temp', 'rh'] : ['u', 'v']).map(k => grid(cols, profs, kms, zs, k));
    for (let q = 0; q < out.length; q++) out[q] = a[q] !== a[q] || b[q] !== b[q] ? NaN : key === 'ice' ? icing(a[q], b[q]) : Math.hypot(a[q], b[q]);
    return out;
  }
  const seg = kms.map(km => { let i = 0; while (i < cols.length - 2 && cols[i + 1].km < km) i++; return i; });
  zs.forEach((z, j) => {
    const v = profs.map(p => atHeight(p, z, key)), f = [];
    for (let i = 0; i < n; i++) {
      const s = seg[i];
      if (!f[s]) {
        const x = [], y = [];
        for (let k = Math.max(0, s - 1); k <= Math.min(cols.length - 1, s + 2); k++) if (v[k] != null) { x.push(cols[k].km); y.push(v[k]); }
        f[s] = curve(x, y);
      }
      out[j * n + i] = f[s](kms[i]) ?? NaN;
    }
  });
  return out;
}

export function sample(cols, profs, km, z) {
  const g = k => value(cols, profs, km, z, k), u = g('u'), v = g('v');
  return {
    wind: g('wind'), dir: u == null || v == null ? null : (Math.atan2(-u, -v) / rad + 360) % 360,
    temp: g('temp'), rh: g('rh'), cloud: g('cloud'), sev: g('sev'), div5: g('div5'), wcm: g('wcm'), ice: g('ice'),
  };
}

export function groundAt(ground, km, key = 'elev') {
  let i = 0;
  while (i < ground.length - 2 && ground[i + 1].km < km) i++;
  const a = ground[i], b = ground[i + 1];
  return a[key] + (b[key] - a[key]) * Math.min(1, Math.max(0, (km - a.km) / (b.km - a.km)));
}

// Yüzey rüzgarına göre mekanik türbülans, Helimet kılavuzu s. 18. Arazi sınıfını sunucu belirler.
export function mechanical(kt, arazi) {
  if (kt == null) return '–';
  const i = kt < 15 ? 0 : kt <= 30 ? 1 : 2;
  return { deniz: ['hafif', 'orta', 'orta/kuv.'], düz: ['hafif', 'orta', 'kuvvetli'], engebeli: ['hafif–orta', 'kuvvetli', 'aşırı'] }[arazi]?.[i] ?? '–';
}
