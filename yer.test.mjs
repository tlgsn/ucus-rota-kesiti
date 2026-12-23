import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { placeName, addRecent, validRecent, routeLabel, nearRoute, tafLines, defaultHour } from './public/yer.mjs';
const L = JSON.parse(readFileSync(new URL('./public/yerler.json', import.meta.url)));

test('haritadan konan nokta en yakın il/ilçe adını alır', () => {
  assert.equal(placeName(L, { lat: 40.1555, lon: 26.4127 }), 'Çanakkale');
  assert.equal(placeName(L, { lat: 40.2011, lon: 25.909 }), 'Gökçeada');
  assert.equal(placeName(L, { lat: 40.22, lon: 27.25 }), 'Biga');
  assert.equal(placeName(L, { lat: 43.2, lon: 34 }), null); // Karadeniz ortası
});
test('son rotalar: en yeni başta, tekrar yok, en çok 5', () => {
  const r = (a, b) => [{ lat: 40, lon: 26, ad: a }, { lat: 41, lon: 27, ad: b }];
  let l = []; for (const b of ['A', 'B', 'C', 'D', 'E', 'F', 'C']) l = addRecent(l, r('X', b));
  assert.deepEqual(l.map(routeLabel), ['X > C', 'X > F', 'X > E', 'X > D', 'X > B']);
});
test('bozuk kayıt atılır', () => { assert.deepEqual(validRecent({}), []); assert.deepEqual(validRecent([[{ lat: 1 }], null, 5]), []); });
test('rotaya yakın meydanlar rota sırasıyla gelir, uzaktakiler gelmez', () => {
  const list = [{ icao: 'LTFK', lat: 40.2, lon: 25.883 }, { icao: 'LTBH', lat: 40.14, lon: 26.425 }, { icao: 'LTAC', lat: 40.12, lon: 32.99 }];
  const r = nearRoute(list, [{ lat: 40.1555, lon: 26.4127 }, { lat: 40.2011, lon: 25.909 }], 40);
  assert.deepEqual(r.map(x => x.icao), ['LTBH', 'LTFK']); assert.ok(r[0].uzak < 3);
});
test('TAF satırları', () => {
  assert.deepEqual(tafLines('TAF LTFM 230440Z 2306/2412 20012KT CAVOK BECMG 2400/2403 4000 BR PROB40 TEMPO 2404/2407 2200 TEMPO 2408/2409 BKN006'),
    ['TAF LTFM 230440Z 2306/2412 20012KT CAVOK', 'BECMG 2400/2403 4000 BR', 'PROB40 TEMPO 2404/2407 2200', 'TEMPO 2408/2409 BKN006']);
});

test('son 20 dakikada hazır saat bir sonraki saattir', () => {
  const at = (h, m) => Date.UTC(2026, 11, 23, h, m);
  assert.equal(defaultHour(at(10, 0)), at(10, 0)); assert.equal(defaultHour(at(10, 39)), at(10, 0));
  assert.equal(defaultHour(at(10, 40)), at(11, 0)); assert.equal(defaultHour(at(23, 50)), at(24, 0));
});
