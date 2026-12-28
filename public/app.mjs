import { profile, sample, grid, icing, groundAt, mechanical, TURB_NAMES, ICE_NAMES, FT } from './profil.mjs';
import { decode, ago } from './metar.mjs';
import { placeName, routeLabel, addRecent, validRecent, nearRoute, tafLines, defaultHour } from './yer.mjs';
import { activeWarnings, touches, densify, describe } from './uyari.mjs';

// İl/ilçe adları yerel dosyadan; yüklenemezse noktalar "Nokta 1" diye adlanır.
const PLACES = await fetch('/yerler.json').then(r => r.ok ? r.json() : []).catch(() => []);

const $ = id => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const NM = 1.852, SAAT = 3600e3, TERRAIN = '#7a7268';
const tsi = ms => new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'short', weekday: 'short', hour: '2-digit', minute: '2-digit' }).format(ms);
const utc = ms => new Date(ms).toISOString().slice(0, 16).replace('T', ' ') + 'Z';
const dir3 = d => String(Math.round(d / 10) * 10 || 360).padStart(3, '0');
const int = v => (Math.round(v) + 0).toLocaleString('tr-TR');

function msg(text, err) { $('mesaj').textContent = text; $('mesaj').hidden = !text; $('mesaj').className = err ? 'hata' : ''; }

// ---------- Harita ve rota ----------
// OpenStreetMap, Referer göndermeyen siteleri engeller; barındırıcının eklediği Referrer-Policy bunu bozmasın.
const tiles = () => L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 17, referrerPolicy: 'strict-origin-when-cross-origin', attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' });
let points = [], map = null, layer = null, spot = null, warnLayer = null;
if (window.L) {
  map = L.map('harita');
  tiles().addTo(map);
  // Son bakılan yer tarayıcıda saklanır; ilk açılışta Türkiye gösterilir.
  let view = null;
  try { view = JSON.parse(localStorage.getItem('harita')); } catch {}
  if (view && [view.lat, view.lon, view.zoom].every(Number.isFinite)) map.setView([view.lat, view.lon], view.zoom);
  else map.fitBounds([[35.8, 25.6], [42.2, 44.9]]);
  map.on('moveend', () => {
    const c = map.getCenter();
    try { localStorage.setItem('harita', JSON.stringify({ lat: c.lat, lon: c.lng, zoom: map.getZoom() })); } catch {}
  });
  warnLayer = L.layerGroup().addTo(map);
  layer = L.layerGroup().addTo(map);
  map.on('click', e => { const p = e.latlng.wrap(); add({ lat: p.lat, lon: p.lng }); });
} else {
  $('harita').append(el('p', '', 'Harita yüklenemedi. Noktaları yandaki kutudan yer adı veya koordinatla ekleyebilirsiniz.'));
}

function add(p) {
  if (points.length >= 10) return msg('En fazla 10 nokta eklenebilir.', true);
  points.push(named(p)); changed();
}
// Adı olmayan (haritadan konan) noktaya en yakın il/ilçenin adı verilir.
const named = p => p.ad ? p : { ...p, ad: placeName(PLACES, p) || undefined, yakin: true };
const label = (p, i) => p.ad || `Nokta ${i + 1}`;

function changed() {
  hours();
  check();
  const list = $('noktalar'); list.replaceChildren();
  if (!points.length) list.append(el('li', 'bos', 'Haritaya tıklayarak nokta ekleyebilirsiniz.'));
  points.forEach((p, i) => {
    const li = el('li'), x = el('button', '', '✕');
    x.type = 'button'; x.setAttribute('aria-label', `${label(p, i)} sil`);
    x.onclick = () => { points.splice(i, 1); changed(); };
    li.append(el('b', '', i + 1), el('span', '', (p.ad && !p.yakin ? p.ad : (p.ad ? p.ad + ' · ' : '') + `${p.lat.toFixed(3)}, ${p.lon.toFixed(3)}`)), x);
    list.append(li);
  });
  $('olustur').disabled = points.length < 2;
  $('sonSil').disabled = $('hepsiniSil').disabled = !points.length;
  if (!map) return;
  layer.clearLayers();
  if (D) { cursor = null; hover(); }
  if (points.length > 1) L.polyline(points.map(p => [p.lat, p.lon]), { color: '#1b64be', weight: 3, interactive: false }).addTo(layer);
  points.forEach((p, i) => {
    L.marker([p.lat, p.lon], { draggable: true, icon: L.divIcon({ className: 'nokta', html: String(i + 1), iconSize: [26, 26] }), title: label(p, i) })
      .on('dragend', e => { const q = e.target.getLatLng().wrap(); points[i] = named({ lat: q.lat, lon: q.lng }); changed(); }).addTo(layer);
  });
}

async function addByName(text) {
  const r = await fetch('/api/yer?' + new URLSearchParams({ ad: text })), j = await r.json();
  if (!r.ok) throw new Error(j.hata);
  add({ lat: j.lat, lon: j.lon, ad: /^-?\d/.test(j.ad) ? undefined : j.ad });
}
async function onAdd() {
  if (!$('yer').value.trim()) return;
  $('ekle').disabled = true;
  try { await addByName($('yer').value); $('yer').value = ''; } catch (e) { msg(e.message, true); }
  $('ekle').disabled = false;
}
$('ekle').onclick = onAdd;
$('yer').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); onAdd(); } });
$('sonSil').onclick = () => { points.pop(); changed(); };
$('hepsiniSil').onclick = () => { points = []; warnLayer?.clearLayers(); changed(); };

// ---------- Saat ----------
let picked = false; // saati kullanıcı mı seçti
function hours() {
  const s = $('saat'), old = +s.value, now = Date.now(), first = Math.floor(now / SAAT) * SAAT;
  // Ekranda formla aynı kesit duruyorsa saat değiştirilmez; yoksa kesit durduk yere eskimiş görünür.
  const keep = old >= first && (picked || (!!D && D.choice === choice()));
  if (+s.options[0]?.value !== first) s.replaceChildren(...Array.from({ length: 47 }, (_, i) => new Option(tsi(first + i * SAAT), first + i * SAAT)));
  if (!keep) picked = false;
  s.value = keep ? old : defaultHour(now);
}
hours(); setInterval(hours, 60e3);
$('saat').addEventListener('change', () => { picked = true; });
for (const id of ['saat', 'model']) $(id).addEventListener('change', check);

// Ekrandaki kesit, formdaki seçimle aynı mı?
const choice = () => JSON.stringify([points.map(p => [p.lat, p.lon]), $('saat').value, $('model').value]);
function check() {
  const old = !!D && D.choice !== choice();
  $('sonuc').classList.toggle('bekle', old);
  msg(!old ? '' : points.length < 2 ? 'Rota eksik. Yeni kesit için haritaya en az iki nokta eklemelisiniz.' : 'Seçim değişti. Yeni kesit için Oluştur\'a basınız.');
}

let ti = 0; // gösterilen saatin sırası
function hourButtons() {
  $('saatler').replaceChildren(...D.times.map((ms, i) => {
    const b = el('button', '', new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit' }).format(ms));
    b.type = 'button'; b.title = tsi(ms);
    b.onclick = () => { ti = i; draw(); };
    return b;
  }));
}

// ---------- Son rotalar ----------
let recent = [];
try { recent = validRecent(JSON.parse(localStorage.getItem('sonRotalar'))); } catch {}
function showRecent() {
  $('son').hidden = !recent.length;
  $('sonRotalar').replaceChildren(...recent.map(pts => {
    const b = el('button', '', routeLabel(pts));
    b.type = 'button'; b.title = `${routeLabel(pts)}: seçili saat ve modelle oluştur`;
    b.onclick = () => { points = pts.map(p => ({ ...p })); changed(); $('form').requestSubmit(); };
    return b;
  }));
}
function remember(pts) {
  recent = addRecent(recent, pts);
  try { localStorage.setItem('sonRotalar', JSON.stringify(recent)); } catch {}
  showRecent();
}
showRecent();

// ---------- METAR / TAF ----------
const MEYDAN_KM = 40;
let metarSeq = 0, acik = false; // acik: açıklamalar son bırakıldığı gibi açılır
// "… önce" yazıları sayfa açık kaldıkça ilerler.
const aged = (e, at) => { e.dataset.at = at; e.textContent = ago(at, Date.now()); return e; };
// 70 dakikadan eski gözlem uyarıyla gösterilir (METAR 30 veya 60 dakikada bir yayımlanır).
const obsAge = e => { const old = Date.now() - e.dataset.at > 70 * 60e3; e.className = old ? 'gozlem eski' : 'gozlem'; if (old) e.prepend('Eski gözlem: '); return e; };
setInterval(() => { for (const e of document.querySelectorAll('#meydanlar [data-at]')) { aged(e, +e.dataset.at); if (e.matches('.gozlem')) obsAge(e); } }, 30e3);
// Kodların tek tek açıklaması; tanınmayan kod tahmin edilmez.
function explain(m) {
  const box = el('details', 'cozum');
  box.open = acik; box.append(el('summary', '', 'Açıklama'));
  for (const text of [m.metar, m.taf]) if (text) {
    const dl = el('dl');
    for (const { k, t, bas, at } of decode(text, m.obs ?? Date.now(), m.ad)) {
      const dd = el('dd', `${bas ? 'bas' : ''}${t ? '' : ' yok'}`, t ?? 'Bu kod açıklanamadı');
      if (at) dd.append(' (', aged(el('span'), at), ')');
      dl.append(el('dt', bas ? 'bas' : '', k), dd);
    }
    box.append(dl);
  }
  box.addEventListener('toggle', () => { if (box.isConnected) acik = box.open; });
  return box;
}
async function airports() {
  if (!D) return;
  const my = ++metarSeq, path = D.places, box = $('meydanlar');
  let j;
  try {
    const r = await fetch('/api/metar'); j = await r.json();
    if (!r.ok) throw new Error(j.hata);
  } catch (e) { if (my === metarSeq) box.replaceChildren(el('p', 'not', `METAR/TAF alınamadı. ${e.message}`)); return; }
  if (my !== metarSeq) return;
  const near = nearRoute(j.list, path, MEYDAN_KM);
  if (!near.length) return box.replaceChildren(el('p', 'not', `Rotanın ${MEYDAN_KM} km çevresinde METAR veya TAF yayımlayan meydan bulunamadı.`));
  box.replaceChildren(...near.map(m => {
    const card = el('article'), head = el('h3', '', `${m.icao} `);
    head.append(el('span', '', `${m.ad} · rotaya ${(m.uzak / NM).toFixed(0)} NM`));
    if (m.metar) head.append(obsAge(aged(el('span'), m.obs)));
    card.append(head, m.metar ? el('code', '', m.metar) : el('p', 'not', `Güncel METAR yok. ${m.son ? `Son gözlem: ${hm(m.son)}` : m.son === 0 ? 'Kaynakta son 36 saate ait gözlem de yok.' : ''}`), ...(m.taf ? tafLines(m.taf).map((l, i) => el('code', i ? 'grup' : 'taf', l)) : [el('p', 'not', 'TAF yok')]), explain(m));
    return card;
  }));
}
// ---------- SIGMET ----------
const hm = ms => new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(ms);
const span = w => w.from ? `${hm(w.from)} – ${hm(w.to)} (TSİ)` : 'süresi okunamadı';
let warnSeq = 0;
async function warnings() {
  if (!D) return;
  const my = ++warnSeq;
  const path = densify(D.places), now = Date.now();
  let j;
  try {
    const r = await fetch('/api/sigmet'); j = await r.json();
    if (!r.ok) throw new Error(j.hata);
  } catch (e) {
    if (my !== warnSeq) return;
    warnLayer?.clearLayers();
    $('uyarilar').replaceChildren(el('p', 'uyariYok hata', `SIGMET alınamadı; bu, uyarı olmadığı anlamına gelmez. ${e.message}`));
    return;
  }
  if (my !== warnSeq) return;
  const list = activeWarnings(j.list, now).map(w => ({ ...w, rota: touches(w, path) })).sort((a, b) => ({ true: 0, null: 1, false: 2 })[a.rota] - ({ true: 0, null: 1, false: 2 })[b.rota]);
  const out = [];
  if (j.stale) out.push(el('p', 'uyariYok hata', `Kaynağa ulaşılamadı, ${hm(j.at)} kaydı gösteriliyor; yeni uyarılar eksik olabilir.`));
  if (!list.length) out.push(el('p', 'uyariYok', `NOAA listesinde şu an Türkiye için SIGMET görünmüyor; bu, uyarı olmadığı anlamına gelmez (son kontrol ${hm(j.at)}).`));
  for (const w of list) {
    const c = el('article', `sigmet${w.rota === false ? ' uzak' : ''}`), h = el('h3', '', `SIGMET ${w.no} `);
    h.append(el('b', '', w.rota ? 'Rota üzerinde' : w.rota === null ? 'Alanı okunamadı, lütfen metne bakınız' : 'Rota dışında'), el('span', '', `${w.fir === 'LTBB' ? 'İstanbul' : 'Ankara'} FIR · ${span(w)}${w.from > now ? ' · henüz başlamadı' : ''}`));
    const ozet = describe(w.text); c.append(h); if (ozet) c.append(el('p', 'ozet', ozet)); c.append(el('code', '', w.text)); out.push(c);
  }
  $('uyarilar').replaceChildren(...out);
  if (warnLayer) {
    warnLayer.clearLayers();
    for (const w of list) {
      const o = { color: '#c62f30', weight: w.rota === false ? 1 : 2.5, dashArray: '6 5', fillOpacity: w.rota === false ? 0.04 : 0.12, interactive: false }, tip = (x, t = '') => { if (w.rota !== false) x.bindTooltip(`SIGMET ${w.no}${t}`, { permanent: true, direction: 'center', className: 'uyariEtiket' }); x.addTo(warnLayer); }, ll = p => p.map(q => [q.lat, q.lon]);
      for (const p of w.area?.polys || []) tip(L.polygon(ll(p), o));
      for (const x of w.area?.sides || []) tip(L.polyline(ll(x.line), o), `: ${x.dir} tarafı`);
    }
  }
}
setInterval(() => { if (!document.hidden) { airports(); warnings(); } }, 5 * 60e3);

// ---------- Oluştur ----------
let D = null, profs = [], seq = 0;
$('form').addEventListener('submit', async e => {
  e.preventDefault();
  if (points.length < 2) return;
  const my = ++seq, want = +$('saat').value, made = choice(), names = points.map(label), route = points.slice();
  $('olustur').disabled = true; $('olustur').textContent = 'Oluşturuluyor…'; msg('');
  $('sonuc').classList.add('bekle');
  try {
    const rota = points.map(p => `${p.lat.toFixed(4)},${p.lon.toFixed(4)}`).join('>');
    const r = await fetch('/api/kesit?' + new URLSearchParams({ rota, model: $('model').value, saat: want }));
    const j = await r.json();
    // Bu arada başka rota istendiyse geç gelen cevap onun üstüne yazmaz.
    if (my !== seq) return;
    if (!r.ok) throw new Error(j.hata);
    const i = j.times.indexOf(want);
    if (i < 0) throw new Error(`${tsi(want)} için veri yok. Eldeki veri ${tsi(j.times[0])} – ${tsi(j.times.at(-1))} arasını kapsıyor.`);
    D = j; D.choice = made; D.places.forEach((p, k) => { p.ad = names[k]; }); cursor = null;
    ti = i; hourButtons();
    $('sonuc').hidden = false; check();
    if (D.stale) msg(`${D.reason || 'Kaynağa ulaşılamadı.'} ${tsi(D.fetchedAt)} tarihli son kayıt gösteriliyor.`);
    else if (D.eksik?.length) msg(`Şu an alınamadı: ${D.eksik.join(', ')}. Kesitte bu bilgiler yok; bir dakika sonra yeniden Oluştur'a basabilirsiniz.`);
    $('bilgi').textContent = `${names.join(' → ')} · ${(D.km / NM).toFixed(0)} NM · ${D.model}` + (D.run ? ` · model koşusu ${utc(D.run)}` : '') + ` · kaynak ${D.kaynak === 'API' ? 'yedek API (kotalı)' : 'açık arşiv'} · veri alındı ${tsi(D.fetchedAt)}`;
    if (map && !points.every(p => map.getBounds().contains([p.lat, p.lon]))) map.fitBounds(points.map(p => [p.lat, p.lon]), { padding: [60, 60], maxZoom: 10 });
    draw(); remember(route); airports(); warnings();
    $('sonuc').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (err) {
    if (my !== seq) return;
    // Eski grafik yeni rotaya aitmiş gibi ekranda kalmasın.
    D = null; $('sonuc').hidden = true; msg(err.message, true);
  }
  $('olustur').textContent = 'Oluştur'; $('olustur').disabled = points.length < 2;
});
$('tavan').addEventListener('change', () => draw());

// ---------- Paneller ----------
const range = (lim, u) => ['<' + lim[0], ...lim.slice(1).map((l, i) => `${lim[i]}–${l}`), '≥' + lim.at(-1)].map(s => s + u);
const BLUE_RED = ['#2166c4', '#7fb0ee', '#d3e4fb', '#ffffff', '#fbd9d3', '#f08d80', '#cf3a35'];
// Yer rüzgarı ve hamlesi: rüzgar ve türbülans grafiklerinin altında aynı satırlar
const YER = [['10 m kt', c => c.h.wind_speed_10m[ti] == null ? '–' : `${dir3(c.h.wind_direction_10m[ti])}/${int(c.h.wind_speed_10m[ti])}`], ['Hamle', c => c.h.wind_gusts_10m[ti] == null ? '–' : int(c.h.wind_gusts_10m[ti])]];
const PANELS = [
  { key: 'wind', ad: 'Rüzgar (kt)', lim: [10, 20, 30, 40, 50], renk: ['#eef5fe', '#cce3fd', '#9dc8f7', '#6aabf1', '#338ced', '#1b64be'], barbs: true, iso: 5, strip: YER,
    not: () => 'Alttaki satırlar yerden 10 m yükseklikteki rüzgar (yön/kt) ve hamledir (kt). Hamle, seçilen saatten önceki 1 saatin en yükseğidir.' },
  { key: 'rh', ad: 'Bağıl nem ve bulutluluk (%)', lim: [60, 70, 80, 90, 95], renk: ['#ffffff', '#e4f5e5', '#b9e3be', '#74c582', '#2a9440', '#0b4a1a'], iso: 5,
    names: ['<60', '60–70', '70–80 SCT', '80–90 SCT', '90–95 BKN', '≥95 OVC'] },
  { key: 'sev', ad: 'Türbülans indeksi', lim: [1, 2, 3, 4], renk: ['#ffffff', '#f7b0a8', '#dc3c3d', '#8a1015', '#2a0406'], names: ['Zayıf/yok (<2)', 'Hafif (2–4)', 'Orta (4–8)', 'Kuvvetli (8–16)', 'Çok kuvvetli (≥16)'], barbs: true,
    strip: [...YER, ['Mekanik', c => mechanical(c.h.wind_speed_10m[ti], c.arazi)]],
    not: () => 'Helimet\'teki Ellrod–Knapp indeksi ve sınırları (10⁻⁷ s⁻²): rüzgar kesmesi × (deformasyon − diverjans). İndeks yüksek irtifa için geliştirilmiştir. 5.000 ft altında, Helimet\'te olduğu gibi, genelde yüksek çıkar; tek başına şiddetli türbülans olduğu anlamına gelmez. ECMWF ve GFS modellerinin kaba ızgarası kıyıda bunu daha da büyütebilir. "Mekanik" satırı kılavuzdaki yüzey rüzgarı tablosudur; deniz, düz ve engebeli ayrımını arazi yüksekliğinden biz yapıyoruz. Oraj, termik ve dağ dalgası türbülansını göstermez. Sınırlar helikoptere göre ayarlı değildir.' },
  { key: 'cloud', ad: 'Bulut oranı (%)', lim: [10, 25, 50, 75, 90], renk: ['#f8f8fe', '#dcdcf8', '#b4b6f1', '#7a7fe6', '#3a41c6', '#15176f'], iso: 0,
    strip: [['Yağış mm', c => c.h.precipitation?.[ti] == null ? '–' : c.h.precipitation[ti].toLocaleString('tr-TR', { maximumFractionDigits: 1 })]],
    not: () => 'Yağış satırı bir önceki saatin yüzey yağışıdır.' },
  { key: 'ice', ad: 'Buzlanma koşulu', lim: [1, 2, 3], renk: ['#ffffff', '#e3c8ef', '#b070d0', '#571c80'], names: ['Koşul yok', 'Nem %70–80', 'Nem %80–90', 'Nem ≥%90'], iso: 0,
    not: () => 'Helimet kılavuzundaki kural: nem %70 üstü ve sıcaklık -1 ile -15°C arası. Yükselen hava şiddeti artırır; düşey hareket grafiğiyle birlikte değerlendirmenizi öneririz. Buzlanma tahmini değil, koşulun oluştuğu yerdir.' },
  { key: 'wcm', ad: 'Düşey hareket (cm/s)', lim: [-15, -5, -2, 2, 5, 15], renk: BLUE_RED, names: ['Alçalan ≥15', '5–15', '2–5', 'Zayıf', '2–5', '5–15', 'Yükselen ≥15'],
    not: () => `Kaynak: ${D.dikey}. Geniş alan ortalamasıdır; oraj ve yamaç akımları gibi dar hareketleri göstermez.` },
  { key: 'div5', ad: 'Diverjans (10⁻⁵ s⁻¹) ve rüzgar', lim: [-20, -10, -3, 3, 10, 20], renk: BLUE_RED, names: ['Konverjans ≥20', '10–20', '3–10', 'Zayıf', '3–10', '10–20', 'Diverjans ≥20'], barbs: true,
    not: () => 'Mavi: hava toplanıyor, yere yakınsa yükselir. Kırmızı: hava dağılıyor, yere yakınsa çöker. Rotanın iki yanındaki noktalardan hesaplanır.' },
];
const H = 400; // kart içindeki yükseklik
let buyuk = null; // büyütülmüş grafik
// Kartı pencerenin tamamına açar veya yerine döndürür. Saat düğmeleri de büyük görünüme taşınır.
function enlarge(P) {
  const on = buyuk !== P, zaman = $('saatler').parentNode;
  if (on && buyuk) enlarge(buyuk);
  cursor = null;
  if (on) {
    P.yer = el('div'); P.yer.style.height = P.fig.offsetHeight + 'px';
    P.fig.replaceWith(P.yer); document.body.append(P.fig); P.fig.querySelector('.baslik').after(zaman);
  } else { $('sonuc').prepend(zaman); P.yer.replaceWith(P.fig); }
  buyuk = on ? P : null;
  P.fig.classList.toggle('buyuk', on); document.body.classList.toggle('kilit', on);
  for (const e of document.body.children) if (e !== P.fig && e.id !== 'kucukHarita') e.inert = on;
  P.btn.lastChild.textContent = on ? 'Küçült' : 'Büyüt'; P.btn.setAttribute('aria-label', `${P.ad} grafiğini ${on ? 'küçült' : 'büyüt'}`);
  draw(); P.btn.focus({ preventScroll: true });
}
addEventListener('keydown', e => { if (e.key === 'Escape' && buyuk) enlarge(buyuk); });
addEventListener('resize', () => { if (buyuk) draw(); });
let cursor = null; // {km, ft}: bütün panellerde ortak imleç
const top_ = () => +$('tavan').value;
const tick = () => top_() > 6000 ? 2000 : 1000;
const nearest = km => D.cols.reduce((b, c, i) => Math.abs(c.km - km) < Math.abs(D.cols[b].km - km) ? i : b, 0);

for (const P of PANELS) {
  const fig = el('figure'), area = el('div', 'alan');
  P.cv = el('canvas'); P.tip = el('div', 'ipucu'); P.tip.hidden = true;
  P.cv.tabIndex = 0; P.cv.setAttribute('role', 'img'); P.cv.setAttribute('aria-label', `${P.ad} kesiti. Ok tuşlarıyla gezilebilir, değerler aşağıdaki tabloda.`);
  P.ctx = P.cv.getContext('2d'); P.area = area;
  P.M = { l: 56, r: 14, t: 26, b: 42 + (P.strip ? 2 + 17 * P.strip.length : 0) };
  area.append(P.cv, P.tip);
  const lg = el('div', 'lejant');
  const key = (cls, style, text) => { const s = el('span'), i = el('i', cls), t = document.createTextNode(text); Object.assign(i.style, style); s.append(i, t); lg.append(s); return t; };
  (P.names || range(P.lim, '')).forEach((t, i) => key('kutu', { background: P.renk[i] }, t));
  if (P.iso != null) key('cizgi', { borderColor: '#dc3c3d' }, '0°C');
  if (P.iso) key('cizgi', { borderColor: '#4a4a4a', borderTopWidth: '1px' }, 'Sıcaklık, 5°C aralık');
  key('kutu', { background: TERRAIN }, 'Rota altındaki arazi');
  P.wide = key('kutu', { background: `${TERRAIN}59`, border: '1px dashed #3f3a34' }, '');
  const bas = el('div', 'baslik');
  P.fig = fig; P.btn = el('button', 'buyut'); P.btn.type = 'button'; P.btn.title = 'Grafiğe çift tıklayarak da büyütüp küçültebilirsiniz';
  P.btn.innerHTML = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M9.5 2H14v4.5M14 2 9 7M6.5 14H2V9.5M2 14l5-5" fill="none" stroke="currentColor" stroke-width="1.6"/></svg><span>Büyüt</span>';
  P.btn.setAttribute('aria-label', `${P.ad} grafiğini büyüt`);
  P.btn.onclick = () => enlarge(P); P.cv.addEventListener('dblclick', () => enlarge(P));
  P.H = H; P.z = 1; // z: büyütülünce yazı ve oklar da bu oranda büyür
  bas.append(el('h2', '', P.ad), P.btn); fig.append(bas, area, lg);
  if (P.not) { P.note = el('p', 'not'); fig.append(P.note); }
  $('paneller').append(fig);
  P.x = km => P.M.l + km / D.km * (P.W - P.M.l - P.M.r);
  P.y = ft => P.H - P.M.b - ft / top_() * (P.H - P.M.t - P.M.b);
  P.km = x => (x - P.M.l) / (P.W - P.M.l - P.M.r) * D.km;
  P.ft = y => (P.H - P.M.b - y) / (P.H - P.M.t - P.M.b) * top_();
  const move = (x, y) => {
    if (!D) return;
    const inside = x >= P.M.l && x <= P.W - P.M.r && y >= P.M.t && y <= P.H - P.M.b;
    cursor = inside ? { km: P.km(x), ft: P.ft(y), P } : null; hover();
  };
  P.cv.addEventListener('pointermove', e => { const r = P.cv.getBoundingClientRect(); move((e.clientX - r.left) / P.z, (e.clientY - r.top) / P.z); });
  P.cv.addEventListener('pointerleave', () => move(-1, -1));
  P.cv.addEventListener('blur', () => move(-1, -1));
  P.cv.addEventListener('keydown', e => {
    const d = { ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, -12], ArrowDown: [0, 12] }[e.key];
    if (!d || !D) return;
    e.preventDefault();
    const x = cursor ? P.x(cursor.km) : P.W / 2, y = cursor ? P.y(cursor.ft) : P.H / 2;
    move(Math.min(P.W - P.M.r, Math.max(P.M.l, x + d[0])), Math.min(P.H - P.M.b, Math.max(P.M.t, y + d[1])));
  });
}
new ResizeObserver(() => draw()).observe($('paneller'));

function draw() {
  if (!D || $('sonuc').hidden) return;
  const t = ti;
  [...$('saatler').children].forEach((b, i) => b.setAttribute('aria-pressed', i === t));
  $('saatYazi').textContent = `${tsi(D.times[t])} (${utc(D.times[t]).slice(11)})`;
  profs = D.cols.map(c => profile(c, D.levels, t));
  for (const P of PANELS) panel(P, t);
  table(); hover();
}

function panel(P, t) {
  const { ctx, cv, M } = P, cw = P.area.clientWidth, ch = P === buyuk ? P.area.clientHeight : H;
  if (!cw) return;
  P.z = P === buyuk ? Math.min(1.6, Math.max(1, Math.min(cw / 700, ch / H))) : 1;
  P.W = cw / P.z; P.H = ch / P.z;
  const dpr = (devicePixelRatio || 1) * P.z;
  cv.width = cw * (devicePixelRatio || 1); cv.height = ch * (devicePixelRatio || 1);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, P.W, P.H);
  const x1 = P.W - M.r, y1 = P.H - M.b;
  ctx.save();
  ctx.beginPath(); ctx.rect(M.l, M.t, x1 - M.l, y1 - M.t); ctx.clip();
  field(P, x1, y1, dpr);
  const empty = !profs.some(p => p.some(q => q[P.key === 'ice' ? 'rh' : P.key === 'wind' ? 'u' : P.key] != null));
  if (P.not) P.note.textContent = P.not();
  const labels = P.iso == null ? [] : isotherms(P, x1, y1);
  if (P.barbs && !empty) barbs(P, x1);
  const land = k => { ctx.beginPath(); ctx.moveTo(M.l, y1); for (const g of D.ground) ctx.lineTo(P.x(g.km), P.y(Math.max(0, g[k] * FT))); ctx.lineTo(x1, y1); ctx.closePath(); };
  // İki yandaki en yüksek arazi: altındaki veri görünsün diye yarı saydam
  const wide = D.ground.every(g => g.cev != null);
  P.wide.textContent = wide ? `${D.koridor} NM sağ ve soldaki en yüksek arazi` : 'Yandaki arazi alınamadı';
  if (wide) {
    land('cev'); ctx.fillStyle = `${TERRAIN}59`; ctx.fill();
    ctx.strokeStyle = '#ffffffcc'; ctx.lineWidth = 3; ctx.stroke(); ctx.setLineDash([5, 3]); ctx.strokeStyle = '#3f3a34'; ctx.lineWidth = 1.5; ctx.stroke(); ctx.setLineDash([]);
  }
  land('elev');
  ctx.fillStyle = TERRAIN; ctx.fill(); ctx.strokeStyle = '#3f3a34'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.restore();
  for (const l of labels) halo(ctx, l.text, l.x, l.y, l.zero ? '#b3201f' : '#191919');
  axes(P, x1, y1);
  if (empty) { ctx.font = '600 15px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#191919'; ctx.fillText('Veri alınamadı', (M.l + x1) / 2, (M.t + y1) / 2); }
  if (P.strip) strip(P, y1);
  P.base = ctx.getImageData(0, 0, cv.width, cv.height);
}

const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
// Alan 4 px aralıkla hesaplanır, ekran pikseline yumuşak geçirilir. Sınıf sınırı yaklaşık 2 piksellik bir geçişle çizilir.
// Izgara düğümlerinin km ve yükseklikleri
const nodes = (P, nx, ny, st) => [Array.from({ length: nx }, (_, i) => Math.min(D.km, P.km(P.M.l + i * st))), Array.from({ length: ny }, (_, j) => P.ft(P.M.t + j * st) / FT)];
function field(P, x1, y1, dpr) {
  const { M, lim } = P, st = 4, w = x1 - M.l, h = y1 - M.t, nx = Math.ceil(w / st) + 1, ny = Math.ceil(h / st) + 1;
  // Buzlanmada nem ve sıcaklık ayrı ayrı ara değerlenir; böylece sıcaklık sınırı keskin kalır.
  const ice = P.key === 'ice', [g, T] = (ice ? ['rh', 'temp'] : [P.key]).map(k => grid(D.cols, profs, ...nodes(P, nx, ny, st), k));
  const cols = P.renk.map(rgb), soft = Math.min(...lim.slice(1).map((l, i) => l - lim[i])) * 0.12;
  const W = Math.round(w * dpr), HH = Math.round(h * dpr), off = new OffscreenCanvas(W, HH), o = off.getContext('2d'), img = o.createImageData(W, HH), px = img.data;
  const V = new Float32Array(W * HH);
  for (let y = 0, p = 0; y < HH; y++) {
    const gy = (y + 0.5) / dpr / st, j = Math.min(ny - 2, Math.floor(gy)), fy = gy - j;
    for (let x = 0; x < W; x++, p++) {
      const gx = (x + 0.5) / dpr / st, i = Math.min(nx - 2, Math.floor(gx)), fx = gx - i, q = j * nx + i;
      const mix = a => (a[q] * (1 - fx) + a[q + 1] * fx) * (1 - fy) + (a[q + nx] * (1 - fx) + a[q + nx + 1] * fx) * fy;
      const v = ice ? icing(mix(T), mix(g)) : mix(g);
      V[p] = v === null ? NaN : v;
    }
  }
  for (let y = 0, p = 0; y < HH; y++) for (let x = 0; x < W; x++, p++) {
    const v = V[p], t = p * 4;
    px[t + 3] = 255;
    // Veri yoksa gri: beyaz "yok/zayıf" anlamına geldiği için boş bırakılmaz.
    if (v !== v) { px[t] = px[t + 1] = px[t + 2] = 214; continue; }
    let c = 0; while (c < lim.length && v >= lim[c]) c++;
    // En yakın sınırın piksel olarak uzaklığı, değerin o noktadaki değişim hızından bulunur.
    // Değerin neredeyse sabit olduğu yerde sınır belirsizdir; orada yapay köşe çıkmasın diye biraz yumuşak kalır.
    const up = c < lim.length && (c === 0 || lim[c] - v < v - lim[c - 1]), d = v - lim[up ? c : c - 1];
    let f = up ? 0 : 1;
    if (Math.abs(d) < soft) {
      const dx = V[x < W - 1 ? p + 1 : p - 1] - v, dy = V[y < HH - 1 ? p + W : p - W] - v, half = Math.min(soft, Math.max(soft * 0.3, Math.hypot(dx || 0, dy || 0) * dpr));
      if (Math.abs(d) < half) f = 0.5 + d / half / 2;
    }
    const a = cols[up ? c : c - 1], b = cols[up ? c + 1 : c];
    px[t] = a[0] + (b[0] - a[0]) * f; px[t + 1] = a[1] + (b[1] - a[1]) * f; px[t + 2] = a[2] + (b[2] - a[2]) * f;
  }
  o.putImageData(img, 0, 0);
  P.ctx.drawImage(off, M.l, M.t, w, h);
}

function strip(P, y1) {
  const { ctx } = P, n = Math.max(2, Math.floor((P.W - P.M.l - P.M.r) / 82));
  ctx.font = '12px system-ui, sans-serif'; ctx.textBaseline = 'middle';
  P.strip.forEach(([name, text], k) => {
    const y = y1 + 48 + 17 * k;
    ctx.fillStyle = '#5c5c5c'; ctx.textAlign = 'left'; ctx.fillText(name, 2, y);
    ctx.fillStyle = '#191919'; ctx.textAlign = 'center';
    for (let i = 0; i < n; i++) { const km = D.km * (i + 0.5) / n; ctx.fillText(text(D.cols[nearest(km)]), P.x(km), y); }
  });
}

function halo(ctx, s, x, y, color) {
  ctx.font = '600 12px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineWidth = 4; ctx.lineJoin = 'round'; ctx.strokeStyle = '#fff'; ctx.strokeText(s, x, y);
  ctx.fillStyle = color; ctx.fillText(s, x, y);
}

// Eş sıcaklık eğrileri (marching squares). P.iso 0 ise yalnız 0°C çizilir.
function isotherms(P, x1, y1) {
  const { ctx, M } = P, st = 4, nx = Math.ceil((x1 - M.l) / st), ny = Math.ceil((y1 - M.t) / st);
  const flat = grid(D.cols, profs, ...nodes(P, nx + 1, ny + 1, st), 'temp');
  const g = Array.from({ length: nx + 1 }, (_, i) => Array.from({ length: ny + 1 }, (_, j) => { const v = flat[j * (nx + 1) + i]; return v !== v ? null : v; }));
  const all = g.flat().filter(v => v != null), out = [];
  if (!all.length) return out;
  const lo = all.reduce((a, b) => Math.min(a, b)), hi = all.reduce((a, b) => Math.max(a, b)), temps = [];
  if (P.iso) for (let T = Math.ceil(lo / P.iso) * P.iso; T <= hi; T += P.iso) temps.push(T + 0); else if (lo <= 0 && hi >= 0) temps.push(0);
  for (const T of temps) {
    const line = new Path2D(), L = T + 1e-6; let best = null;
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
      const c = [g[i][j], g[i + 1][j], g[i + 1][j + 1], g[i][j + 1]];
      if (c.some(v => v == null)) continue;
      const Q = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]], cut = [];
      for (let k = 0; k < 4; k++) {
        const a = c[k], b = c[(k + 1) % 4];
        if ((a < L) === (b < L)) continue;
        const f = (L - a) / (b - a), p = Q[k], q = Q[(k + 1) % 4];
        cut.push([M.l + (p[0] + (q[0] - p[0]) * f) * st, M.t + (p[1] + (q[1] - p[1]) * f) * st]);
      }
      for (let k = 0; k + 1 < cut.length; k += 2) {
        line.moveTo(...cut[k]); line.lineTo(...cut[k + 1]);
        const [x, y] = cut[k], d = Math.abs(x - (x1 - 60));
        if (x < x1 - 20 && x > M.l + 20 && y < P.y(groundAt(D.ground, P.km(x)) * FT) - 14 && y > M.t + 10 && (!best || d < best.d)) best = { x, y, d };
      }
    }
    ctx.lineCap = 'round';
    if (T === 0) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 5; ctx.stroke(line); }
    ctx.lineWidth = T === 0 ? 2.5 : 1; ctx.strokeStyle = T === 0 ? '#dc3c3d' : '#4a4a4a'; ctx.stroke(line);
    if (best && !out.some(o => Math.hypot(o.x - best.x, o.y - best.y) < 26)) out.push({ ...best, text: `${T}°C`, zero: T === 0 });
  }
  return out;
}

function barbs(P, x1) {
  const n = Math.max(3, Math.floor((x1 - P.M.l) / 58)), step = top_() / 10;
  for (let i = 0; i < n; i++) {
    const x = P.M.l + (i + 0.5) * (x1 - P.M.l) / n, km = P.km(x), g = groundAt(D.ground, km) * FT;
    for (let ft = step; ft < top_(); ft += step) {
      if (ft < g + step * 0.25) continue;
      const s = sample(D.cols, profs, km, ft / FT);
      if (s.wind != null) barb(P.ctx, x, P.y(ft), s.wind, s.dir);
    }
  }
}

// Kuzey yarımküre: sap rüzgarın geldiği yöne, tüyler saat yönüne bakar. Yarım 5, tam 10, bayrak 50 kt.
function barb(ctx, x, y, kt, dir) {
  let k = Math.round(kt / 5) * 5;
  const line = new Path2D(), flag = new Path2D();
  if (k < 5) line.arc(0, 0, 3, 0, 7);
  else {
    const L = 24; let p = -L;
    line.moveTo(0, 0); line.lineTo(0, -L);
    if (k === 5) p += 4;
    for (; k >= 50; k -= 50) { flag.moveTo(0, p); flag.lineTo(9, p + 2); flag.lineTo(0, p + 5); flag.closePath(); p += 7; }
    for (; k >= 10; k -= 10) { line.moveTo(0, p); line.lineTo(9, p - 4); p += 4; }
    if (k >= 5) { line.moveTo(0, p); line.lineTo(5, p - 2); }
  }
  ctx.save(); ctx.translate(x, y); ctx.rotate(dir * Math.PI / 180); ctx.lineCap = 'round';
  ctx.strokeStyle = '#ffffffcc'; ctx.lineWidth = 3.5; ctx.stroke(line); ctx.stroke(flag);
  ctx.strokeStyle = ctx.fillStyle = '#191919'; ctx.lineWidth = 1.3; ctx.stroke(line); ctx.fill(flag);
  ctx.restore();
}

function axes(P, x1, y1) {
  const { ctx, M } = P;
  ctx.font = '12px system-ui, sans-serif'; ctx.fillStyle = '#5c5c5c'; ctx.strokeStyle = '#c2c2c2'; ctx.lineWidth = 1;
  ctx.strokeRect(M.l, M.t, x1 - M.l, y1 - M.t);
  ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  for (let ft = 0; ft <= top_(); ft += tick()) ctx.fillText(int(ft), M.l - 6, P.y(ft));
  ctx.textAlign = 'left'; ctx.fillText('ft MSL', 4, 9);
  const nm = D.km / NM, st = [1, 2, 5, 10, 20, 50, 100].find(s => nm / s <= 8) || 100;
  ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  for (let d = 0; d <= nm; d += st) ctx.fillText(d, P.x(d * NM), y1 + 6);
  ctx.fillText('NM', (M.l + x1) / 2, y1 + 22);
  const r = Math.PI / 180, leg = (a, b) => 12742 * Math.asin(Math.sqrt(Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lon - a.lon) * r / 2) ** 2));
  let km = 0, last = -Infinity;
  ctx.font = '600 13px system-ui, sans-serif'; ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left'; ctx.fillStyle = ctx.strokeStyle = '#191919';
  D.places.forEach((p, i) => {
    if (i) km += leg(D.places[i - 1], p);
    const x = P.x(km), w = ctx.measureText(p.ad).width, left = i === 0 ? x : i === D.places.length - 1 ? x - w : x - w / 2;
    ctx.beginPath(); ctx.moveTo(x, M.t - 5); ctx.lineTo(x, M.t); ctx.stroke();
    if (left < last + 8) return;
    ctx.fillText(p.ad, left, M.t - 9); last = left + w;
  });
}

// ---------- Değerler ----------
// Bir noktadaki bütün değerlerin yazılışı; tablo ve ipucu aynı metni kullanır.
const TEXT = {
  wind: ['rüzgar', s => s.wind == null ? null : `${dir3(s.dir)}° / ${int(s.wind)} kt`],
  temp: ['sıcaklık', s => s.temp == null ? null : `${s.temp.toFixed(1)}°C`],
  rh: ['nem', s => s.rh == null ? null : `%${int(Math.floor(s.rh))}${s.rh >= 95 ? ' OVC' : s.rh >= 90 ? ' BKN' : s.rh >= 70 ? ' SCT' : ''}`],
  cloud: ['bulut', s => s.cloud == null ? null : `%${int(s.cloud)}`],
  sev: ['türbülans', s => s.sev == null ? null : `${TURB_NAMES[Math.min(4, Math.floor(s.sev))]} (${Math.floor((s.sev < 1 ? s.sev * 2 : 2 ** s.sev) + 1e-9)}${s.sev >= 5 ? '+' : ''})`],
  ice: ['buzlanma', s => s.ice == null ? null : ICE_NAMES[Math.floor(s.ice)]],
  wcm: ['düşey hareket', s => s.wcm == null ? null : `${s.wcm > 0.5 ? '↑' : s.wcm < -0.5 ? '↓' : ''}${Math.abs(s.wcm).toFixed(0)} cm/s`],
  div5: ['diverjans', s => s.div5 == null ? null : `${Math.round(s.div5) || 0}`],
};

// Büyük haritadaki kırmızı nokta ekranda görünmüyorsa aynı yer köşedeki küçük haritada gösterilir.
let mini = null; // {map, route, spot, choice}: ilk gerektiğinde kurulur
function miniMap(at) {
  const box = $('kucukHarita');
  // Büyütülmüş grafikte üstteki boş şeritte durur; dar pencerede grafiği kapatmasın diye açılmaz.
  if (buyuk && innerWidth < 1100) at = null;
  box.classList.toggle('serit', !!buyuk);
  if (at && !buyuk) {
    const q = map.latLngToContainerPoint(at), r = $('harita').getBoundingClientRect(), y = r.top + q.y;
    if (q.x >= 0 && q.x <= r.width && q.y >= 0 && q.y <= r.height && y >= 0 && y <= innerHeight) at = null;
  }
  box.classList.toggle('acik', !!at);
  if (!at) return;
  // Kutu imlecin karşı tarafında durur; grafik ekranı kaplıyorsa yukarı veya aşağı geçer.
  const c = cursor.P.cv.getBoundingClientRect(), wide = c.width < innerWidth * 0.7;
  box.classList.toggle('sol', wide && c.left + c.width / 2 > innerWidth / 2);
  box.classList.toggle('yukari', !wide && c.top + cursor.P.y(cursor.ft) * cursor.P.z > innerHeight / 2);
  if (!mini) {
    const m = L.map(box, { zoomControl: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, touchZoom: false, keyboard: false, zoomAnimation: false, fadeAnimation: false });
    m.attributionControl.setPrefix(false);
    m.setView(at, 9); tiles().addTo(m);
    mini = { map: m, route: L.layerGroup().addTo(m), spot: L.circleMarker(at, { radius: 6, color: '#dc3c3d', fillOpacity: 1, interactive: false }).addTo(m) };
  }
  const line = D.places.map(p => [p.lat, p.lon]), size = `${D.choice}${box.offsetWidth}`;
  if (mini.choice !== size) {
    mini.choice = size; mini.map.invalidateSize({ animate: false }); mini.route.clearLayers();
    L.polyline(line, { color: '#1b64be', weight: 3, interactive: false }).addTo(mini.route);
    line.forEach((p, i) => L.marker(p, { interactive: false, keyboard: false, icon: L.divIcon({ className: 'nokta', html: String(i + 1), iconSize: [22, 22] }) }).addTo(mini.route));
    mini.map.fitBounds(line, { padding: [26, 26], maxZoom: 12, animate: false });
  }
  mini.spot.setLatLng(at).bringToFront();
}

function hover() {
  for (const P of PANELS) {
    if (!P.base) continue;
    const { ctx, M, tip } = P;
    ctx.putImageData(P.base, 0, 0);
    if (!cursor || cursor.P !== P) tip.hidden = true;
    if (!cursor) continue;
    const x = P.x(cursor.km), y = P.y(cursor.ft);
    ctx.lineWidth = 1; ctx.strokeStyle = '#191919aa'; ctx.beginPath();
    ctx.moveTo(x, M.t); ctx.lineTo(x, P.H - M.b); ctx.moveTo(M.l, y); ctx.lineTo(P.W - M.r, y); ctx.stroke();
  }
  if (map) {
    spot?.remove(); spot = null;
    let at = null;
    if (cursor && D.choice === choice()) {
      let i = 0; while (i < D.cols.length - 2 && D.cols[i + 1].km < cursor.km) i++;
      const a = D.cols[i], b = D.cols[i + 1], f = (cursor.km - a.km) / (b.km - a.km);
      at = [a.lat + (b.lat - a.lat) * f, a.lon + (b.lon - a.lon) * f];
      spot = L.circleMarker(at, { radius: 6, color: '#dc3c3d', fillOpacity: 1, interactive: false }).addTo(map);
    }
    miniMap(at);
  }
  if (!cursor) return;
  const { km, ft, P } = cursor, g = groundAt(D.ground, km) * FT, s = sample(D.cols, profs, km, ft / FT);
  const rows = [[`${int(km / NM)} NM · ${int(Math.round(ft / 100) * 100)} ft`, '']];
  if (ft < g) rows.push([`${int(g)} ft`, 'arazi']);
  else {
    // Kutuda düşey hareket ve diverjans yazılmaz (grafikte ve tabloda var); buzlanma yalnız koşul varsa yazılır.
    for (const [k, [name, text]] of Object.entries(TEXT)) {
      if (k === 'wcm' || k === 'div5' || (k === 'ice' && !(s.ice >= 1))) continue;
      const v = text(s); if (v != null) rows.push([v, name]);
    }
    rows.push([`${int(ft - g)} ft`, 'araziden yükseklik']);
  }
  const side = D.ground[0].cev == null ? 0 : groundAt(D.ground, km, 'cev') * FT;
  if (side > 0) rows.push([`${int(side)} ft`, `${D.koridor} NM çevredeki en yüksek arazi`]);
  const tip = P.tip, x = P.x(km) * P.z, y = P.y(ft) * P.z, w = P.W * P.z;
  tip.replaceChildren(...rows.map(([v, l]) => { const d = el('div'); d.append(el('b', '', v), ' ' + l); return d; }));
  tip.hidden = false;
  tip.style.left = Math.max(0, x + 14 + tip.offsetWidth > w ? x - 14 - tip.offsetWidth : x + 14) + 'px';
  tip.style.top = Math.min(y + 14, P.H * P.z - tip.offsetHeight) + 'px';
}

function table() {
  const tb = el('table'), n = Math.min(9, D.cols.length), [, text] = TEXT[$('tabloSec').value];
  const row = (cells, tag) => { const r = tb.insertRow(); for (const c of cells) r.append(el(tag, '', c)); };
  const kms = Array.from({ length: n }, (_, i) => D.km * i / (n - 1));
  row(['ft \\ NM', ...kms.map(k => (k / NM).toFixed(0))], 'th');
  for (let ft = top_(); ft > 0; ft -= tick()) row([int(ft), ...kms.map(k => groundAt(D.ground, k) * FT > ft ? 'arazi' : text(sample(D.cols, profs, k, ft / FT)) ?? '–')], 'td');
  $('tablo').replaceChildren(tb);
}
$('tabloSec').append(...Object.entries(TEXT).map(([k, [name]]) => new Option(name, k)));
$('tabloSec').addEventListener('change', () => D && table());

changed();
// Paylaşılabilir adres: /?rota=Çanakkale>Gökçeada
const shared = new URLSearchParams(location.search).get('rota');
if (shared) {
  try {
    for (const s of shared.split('>').slice(0, 10)) await addByName(s);
    if (points.length > 1) $('form').requestSubmit();
  } catch (e) { msg(e.message, true); }
}
