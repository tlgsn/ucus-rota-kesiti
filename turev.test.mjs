import test from 'node:test';
import assert from 'node:assert/strict';
import { gradients, windUV } from './turev.mjs';
import { offset, distKm } from './rota.mjs';

const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} ≠ ${b}`);
// 37° eğik rota: merkez, önü, arkası ve iki yanı
const t = 37 * Math.PI / 180, cross = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]
  .map(([s, n]) => ({ x: 1e4 * (s * Math.sin(t) - n * Math.cos(t)), y: 1e4 * (s * Math.cos(t) + n * Math.sin(t)) }));
const field = f => cross.map(p => ({ ...p, ...f(p.x, p.y) })), a = 1e-4;

test('saf diverjans', () => { const g = gradients(field((x, y) => ({ u: a * x, v: a * y }))); near(g.div, 2 * a); near(g.def, 0); });
test('saf deformasyon', () => { const g = gradients(field((x, y) => ({ u: a * x, v: -a * y }))); near(g.div, 0); near(g.def, 2 * a); });
test('saf dönme', () => { const g = gradients(field((x, y) => ({ u: -a * y, v: a * x }))); near(g.div, 0); near(g.def, 0); });
test('çizgi üzerindeki veya aynı hücredeki noktalar hesaplanmaz', () => {
  assert.equal(gradients([0, 1, 2, 3].map(i => ({ x: i * 1e4, y: i * 1e4, u: i, v: 0 }))), null);
  assert.equal(gradients([0, 0, 0].map(() => ({ x: 5, y: 5, u: 1, v: 1 }))), null);
});
test('rüzgar bileşenleri: 270° batıdan eser, u artı', () => { const w = windUV(10, 270); near(w.u, 5.14444, 1e-4); near(w.v, 0); });
test('yan nokta: kuzeye giden rotanın 90° sağı doğudur', () => {
  const p = { lat: 40, lon: 30 }, q = offset(p, p, { lat: 41, lon: 30 }, 90, 10);
  assert.ok(q.lon > 30); near(q.lat, 40, 1e-6); near(distKm(p, q), 10, 0.05);
});
