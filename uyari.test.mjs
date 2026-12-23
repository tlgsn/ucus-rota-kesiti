import test from 'node:test';
import assert from 'node:assert/strict';
import { validity, activeWarnings, parseArea, touches, densify, describe } from './public/uyari.mjs';

// Bütün mesajlar uydurmadır.
const now = Date.UTC(2030, 4, 10, 4, 50), S = (text, fir = 'LTBB') => ({ fir, text });
const TURB = 'LTBB SIGMET 1 VALID 100300/100600 XXXX-\nLTBB ISTANBUL FIR SEV TURB FCST NW OF LINE N3630 E02730 - N4000 E02830 - N4200 E03030 FL180/340 STNR NC=';
const ICE = 'LTBB SIGMET 2 VALID 100400/100700 XXXX-\nLTBB ISTANBUL FIR SEV ICE FCST WI N3930 E02700 - N3930 E02900 - N3800 E02900\n- N3800 E02700 - N3930 E02700 FL060/140=';
const cg = densify([{ lat: 40.156, lon: 26.413 }, { lat: 40.201, lon: 25.909 }]), izmir = densify([{ lat: 38.4, lon: 27.1 }, { lat: 39.0, lon: 28.0 }]), van = densify([{ lat: 38.5, lon: 43.3 }, { lat: 39.9, lon: 44 }]);

test('geçerlilik; ay ve yıl geçişi', () => {
  assert.equal(validity(TURB, now).to, Date.UTC(2030, 4, 10, 6));
  assert.equal(validity('VALID 312200/010200', Date.UTC(2030, 11, 31, 23)).to, Date.UTC(2031, 0, 1, 2));
  assert.equal(validity('VALID 312200/010200', Date.UTC(2031, 0, 1, 1)).from, Date.UTC(2030, 11, 31, 22));
});
test('süresi geçen ve iptal edilen uyarı düşer, süresi okunamayan kalır', () => {
  assert.equal(activeWarnings([S(TURB)], now + 2 * 3600e3).length, 0);
  assert.equal(activeWarnings([S(TURB), S('LTBB SIGMET 3 VALID 100445/100600 XXXX-\nLTBB ISTANBUL FIR CNL SIGMET 1 100300/100600=')], now).length, 0);
  // Dünkü 1 numaranın iptali bugünkü 1 numarayı gizlemez; başka FIR'in iptali de.
  assert.equal(activeWarnings([S(TURB), S('LTBB SIGMET 2 VALID 092100/092400 XXXX-\nLTBB ISTANBUL FIR CNL SIGMET 1 092000/092400=')], now).length, 1);
  assert.equal(activeWarnings([S(TURB), S('LTAA SIGMET 2 VALID 100445/100600 XXXX-\nLTAA ANKARA FIR CNL SIGMET 1 100300/100600=', 'LTAA')], now).length, 1);
  assert.equal(activeWarnings([S('LTBB ISTANBUL FIR SEV ICE')], now).length, 1);
});
test('çizginin yanı ve poligon rotayla doğru karşılaştırılır', () => {
  const [turb, ice] = activeWarnings([S(TURB), S(ICE)], now);
  assert.deepEqual([turb.no, ice.no], ['1', '2']);
  assert.equal(touches(turb, cg), true); assert.equal(touches(turb, van), false);
  assert.equal(touches(ice, izmir), true); assert.equal(touches(ice, cg), false);
  const [east] = activeWarnings([S('LTBB SIGMET 4 VALID 100300/100600 XXXX-\nLTBB ISTANBUL FIR SEV TURB OBS E OF LINE N4030 E02930 - N3830 E02930 =')], now);
  assert.equal(touches(east, cg), false); assert.equal(touches(east, van), false);
  assert.equal(touches(east, [{ lat: 39.8, lon: 30.5 }]), true);
});
test('anlaşılmayan alan tahmin edilmez', () => {
  assert.equal(parseArea('LTBB ISTANBUL FIR SEV TURB WI 30NM OF N3900 E02700'), null);
  assert.equal(parseArea('LTBB ISTANBUL FIR SEV TURB FCST FL180/340'), null);
  assert.equal(touches(activeWarnings([S('LTBB SIGMET 1 VALID 100300/100600 XXXX-\nLTBB ISTANBUL FIR SEV TURB FCST FL180=')], now)[0], cg), null);
  assert.equal(parseArea('SEV ICE FCST N OF N3900 AND W OF E03000').sides.length, 2);
});
test('FIR sınırı AIP koordinatlarına göre', () => {
  const w = f => ({ fir: f, area: { polys: [], sides: [], all: true } }), at = (lat, lon) => [touches(w('LTBB'), [{ lat, lon }]), touches(w('LTAA'), [{ lat, lon }])];
  assert.deepEqual(at(37, 29.5), [true, false]); assert.deepEqual(at(37, 30.5), [false, true]);
  assert.deepEqual(at(40.5, 30.5), [true, false]); assert.deepEqual(at(40.5, 31.5), [false, true]);
  assert.deepEqual(at(37, 30), [true, true]);
});
test('Türkçe özet', () => {
  assert.equal(describe(TURB), 'Şiddetli türbülans, 18.000 ft – 34.000 ft arası');
  assert.equal(describe('LTBB ISTANBUL FIR EMBD TS OBS W OF E028 TOP FL360 STNR'), 'Bulut içine gömülü oraj, tepesi 36.000 ft');
  assert.equal(describe('LTBB ISTANBUL FIR BILINMEYEN'), '');
});
