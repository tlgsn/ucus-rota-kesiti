import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCoord, sampleRoute, routeLength, corridor } from './rota.mjs';
import { profile, sample, value, grid, groundAt, turbIndex, severity, icing, mechanical, curve } from './public/profil.mjs';

const near = (a, b, e = 0.01) => assert.ok(Math.abs(a - b) < e, `${a} ≠ ${b}`);
const hourly = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, [v]]));

test('koordinat', () => {
  assert.deepEqual(parseCoord('39.95, 32.69'), { lat: 39.95, lon: 32.69 });
  assert.equal(parseCoord('Bolu'), null);
  assert.equal(parseCoord('95,32'), null);
});

test('rota örnekleme uçları ve ara noktayı tutar', () => {
  const r = [{ lat: 40, lon: 32 }, { lat: 41, lon: 32 }, { lat: 41, lon: 30 }];
  const s = sampleRoute(r, 11);
  near(s[0].lat, 40); near(s[10].lon, 30); near(s[10].km, routeLength(r));
  near(routeLength(r.slice(0, 2)), 111.19, 0.1);
});

const mk = (km, elev, s, d) => ({ km, elev, h: hourly({
  wind_speed_10m: s, wind_direction_10m: d, temperature_2m: 10, relative_humidity_2m: 50,
  wind_speed_1000hPa: 99, wind_direction_1000hPa: d, temperature_1000hPa: 99, relative_humidity_1000hPa: 99, cloud_cover_1000hPa: 99, geopotential_height_1000hPa: 100,
  wind_speed_850hPa: s, wind_direction_850hPa: d, temperature_850hPa: 0, relative_humidity_850hPa: 90, cloud_cover_850hPa: 40, geopotential_height_850hPa: 1510,
}) });

test('yer altındaki seviye atılır', () => {
  const p = profile(mk(0, 500, 10, 270), [1000, 850], 0);
  assert.equal(p.length, 2);
  assert.ok(p.every(x => x.temp !== 99));
});

test('yön 350°/010° arasında kuzeyden geçer, 180° olmaz', () => {
  const cols = [mk(0, 500, 20, 350), mk(10, 500, 20, 10)];
  const s = sample(cols, cols.map(c => profile(c, [1000, 850], 0)), 5, 1010);
  assert.ok(s.dir < 0.01 || s.dir > 359.99, String(s.dir));
  near(s.temp, 5); near(s.wind, 20 * Math.cos(10 * Math.PI / 180)); near(s.cloud, 40);
});

test('arazi ara değeri', () => near(groundAt([{ km: 0, elev: 0 }, { km: 2, elev: 100 }], 1), 50));

test('Ellrod indeksi: 10 kt/1000 ft kesme, 1e-4 deformasyon', () => {
  near(turbIndex(10 * 0.514444 / 304.8, 1e-4, 0), 16.88);
  near(turbIndex(0.01, 1e-4, 5e-5), 5); assert.equal(turbIndex(0.01, 1e-5, 5e-5), 0);
});
test('Helimet sınırları 2/4/8/16', () => { [2, 4, 8, 16].forEach((t, i) => near(severity(t), i + 1, 1e-9)); assert.ok(severity(1.9) < 1); });
test('buzlanma yalnız -1…-15°C ve nem ≥ %70 iken', () => {
  assert.equal(Math.floor(icing(-5, 85)), 2); assert.equal(Math.floor(icing(-1, 95)), 3); assert.equal(Math.floor(icing(-15, 95)), 3);
  for (const [t, h] of [[0, 95], [-16, 95], [-5, 69]]) assert.ok(icing(t, h) < 1);
});
test('mekanik türbülans tablosu', () => {
  assert.equal(mechanical(14, 'deniz'), 'hafif'); assert.equal(mechanical(20, 'engebeli'), 'kuvvetli'); assert.equal(mechanical(31, 'düz'), 'kuvvetli');
});
test('ara değer noktaları korur, taşmaz', () => {
  const x = [0, 1, 3, 4, 7], y = [0, 0, 90, 100, 20], f = curve(x, y);
  x.forEach((q, i) => near(f(q), y[i], 1e-9));
  for (let q = 0; q <= 7; q += 0.05) assert.ok(f(q) >= -1e-9 && f(q) <= 100 + 1e-9);
});

test('hızlı ızgara, tek tek hesapla birebir aynı', () => {
  const mk = (km, k) => ({ km, p: [10, 700, 1500, 3000, 5000].map((z, i) => ({ z: z + 20 * k, u: 3 * i - k * k, v: 5 - i * k, temp: 12 - 6 * i + k, rh: 60 + 9 * i - 3 * k, sev: k === 2 && i < 2 ? null : i * 0.7 + k * 0.3 })) });
  const c = [0, 9, 20, 28, 41].map(mk), profs = c.map(x => x.p), kms = Array.from({ length: 42 }, (_, i) => i), zs = [5400, 3100, 1500, 900, 200, 0];
  for (const key of ['temp', 'sev', 'wind', 'ice']) {
    const g = grid(c, profs, kms, zs, key);
    zs.forEach((z, j) => kms.forEach((km, i) => assert.equal(g[j * kms.length + i], value(c, profs, km, z, key))));
  }
});

const cor = (places, p, n = 201) => { const pts = sampleRoute(places, n), way = corridor(places, pts, 3.7), list = way.near(p, 0); return [...new Set(way.hits(p, list).map(i => pts[i].km))]; };
const A = { lat: 39, lon: 30 }, B = { lat: 39, lon: 30.4 }, KM = 111.195;
test('koridor: 2 NM içindeki yer sayılır, dışındaki sayılmaz', () => {
  const mid = cor([A, B], { lat: 39 + 3 / KM, lon: 30.2 });
  assert.ok(mid.length); mid.forEach(km => near(km, routeLength([A, B]) / 2, 0.3));
  assert.ok(cor([A, B], { lat: 39 - 3 / KM, lon: 30.2 }).length);
  assert.equal(cor([A, B], { lat: 39 + 4.2 / KM, lon: 30.2 }).length, 0);
});
test('koridor: rotanın başından önce ve sonundan sonra kalan yer sayılmaz', () => {
  assert.equal(cor([A, B], { lat: 39, lon: 29.98 }).length, 0);
  assert.equal(cor([A, B], { lat: 39, lon: 30.42 }).length, 0);
});
test('koridor: dönüşün dış köşesi ve gidiş-dönüşün iki geçişi de sayılır', () => {
  const C = { lat: 39.3, lon: 30.4 }, leg = routeLength([A, B]);
  const out = cor([A, B, C], { lat: 39 - 2 / KM, lon: 30.4 + 2 / (KM * Math.cos(39 * Math.PI / 180)) });
  assert.ok(out.length); out.forEach(km => near(km, leg, 0.5));
  const back = cor([A, B, A], { lat: 39 + 1 / KM, lon: 30.1 });
  assert.ok(back.some(km => Math.abs(km - leg / 4) < 0.5) && back.some(km => Math.abs(km - leg * 7 / 4) < 0.5));
});
