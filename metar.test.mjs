import test from 'node:test';
import assert from 'node:assert/strict';
import { decode, ago } from './public/metar.mjs';
const ref = Date.UTC(2026, 11, 26, 13, 50), of = (text, at = ref) => Object.fromEntries(decode(text, at, 'Çanakkale').map(x => [x.k, x.t]));

test('METAR kodları açıklanır, saatler Türkiye saatine çevrilir', () => {
  const d = of('METAR LTBH 261350Z 03018KT 9999 SCT015 BKN030 OVC080 08/M06 Q1021=');
  assert.equal(d.LTBH, 'Çanakkale meydanı');
  assert.equal(d['261350Z'], 'Gözlem zamanı: 26 Ara 16:50');
  assert.equal(d['03018KT'], 'Rüzgar 030° yönünden (kuzeydoğu) 18 kt');
  assert.equal(d['9999'], 'Görüş 10 km veya daha fazla');
  assert.equal(d.SCT015, 'Dağınık bulut (3–4/8), tabanı meydandan 1.500 ft yukarıda');
  assert.equal(d['08/M06'], 'Sıcaklık 8°C, çiğ noktası -6°C');
  assert.equal(d.Q1021, 'Basınç (QNH) 1021 hPa');
});
test('TAF değişim grupları ve olasılık', () => {
  const l = decode('TAF LTFM 261040Z 2612/2718 02018G28KT PROB30 TEMPO 2620/2624 +TSGRRA BECMG 2706/2709 CAVOK FM271200 00000KT', ref);
  assert.equal(l.find(x => x.k === '2612/2718').t, 'Geçerlilik: 26 Ara 15:00 – 27 Ara 21:00');
  assert.equal(l.find(x => x.k === '02018G28KT').t, 'Rüzgar 020° yönünden (kuzey) 18 kt, hamle 28 kt');
  const p = l.find(x => x.k === 'PROB30 TEMPO 2620/2624');
  assert.equal(p.t, '26 Ara 23:00 – 27 Ara 03:00 arasında %30 olasılıkla geçici olarak:'); assert.ok(p.bas);
  assert.equal(l.find(x => x.k === '+TSGRRA').t, 'Oraj, kuvvetli dolu ve yağmur');
  assert.match(l.find(x => x.k === 'BECMG 2706/2709').t, /değişip şöyle kalacak/);
  assert.equal(l.find(x => x.k === 'FM271200').t, '27 Ara 15:00 itibarıyla:');
  assert.equal(l.find(x => x.k === '00000KT').t, 'Rüzgar sakin');
});
test('ay ve yıl sonu doğru çevrilir', () => {
  assert.match(of('METAR LTBH 312250Z', Date.UTC(2026, 11, 31, 22, 50))['312250Z'], /1 Oca 01:50/);
  assert.match(of('TAF LTBH 311640Z 3118/0118', Date.UTC(2026, 11, 31, 17))['3118/0118'], /31 Ara 21:00 – 1 Oca 21:00/);
  assert.match(of('TAF LTBH 281640Z 2818/2824', Date.UTC(2027, 1, 28, 17))['2818/2824'], /28 Şub 21:00 – 1 Mar 03:00/);
});
test('RMK: pist rüzgarı ve bulut cinsi; bilinmeyen kod tahmin edilmez', () => {
  const d = of('METAR LTFC 261420Z 06003KT 9999 RESHRA BKN10010/04 370V400 RMK RWY23 11006KT 4CU030 QFE760');
  assert.equal(d.RWY23, 'Pist 23 için:'); assert.equal(d['4CU030'], '4/8 kümülüs, tabanı meydandan 3.000 ft yukarıda');
  assert.equal(d.RESHRA, 'Az önce sağanak yağmur vardı; bitti veya hafifledi');
  assert.equal(d['BKN10010/04'], null); assert.equal(d.QFE760, null);
  assert.equal(of('METAR LTFC 40018KT')['40018KT'], null); assert.equal(of('METAR LTFC XXRA')['XXRA'], null);
});
test('pist görüşü ve rüzgar kesmesi', () => {
  const d = of('METAR LTFM 261350Z R35L/P2000N R17R/0600V1000D WS R35L R06C/590236');
  assert.equal(d['R35L/P2000N'], "Pist 35L görüş mesafesi 2.000 m'den fazla, değişmiyor");
  assert.equal(d['R17R/0600V1000D'], 'Pist 17R görüş mesafesi 600 m ile 1.000 m arasında, azalıyor');
  assert.match(d['WS R35L'], /Pist 35L .*rüzgar kesmesi/); assert.match(d['R06C/590236'], /ıslak kar.*2 mm.*0,36/);
});
test('gözlem ve yayım zamanı ne kadar önce', () => {
  const at = text => decode(text, ref).find(x => x.at)?.at;
  assert.equal(at('METAR LTBH 261350Z'), ref);
  assert.equal(at('TAF LTBH 260440Z 2606/2706'), Date.UTC(2026, 11, 26, 4, 40));
  assert.equal(ago(ref, ref + 10 * 60e3), '10 dk önce'); assert.equal(ago(ref, ref + 90 * 60e3), '90 dk önce');
  assert.equal(ago(ref, ref + 4 * 3600e3), '4 saat önce'); assert.equal(ago(ref, ref - 60e3), '0 dk önce');
});
