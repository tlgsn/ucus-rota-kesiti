import http from 'node:http';
import { readFile, writeFile, mkdir, readdir, unlink } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { sampleRoute, routeLength, parseCoord, offset, distKm } from './rota.mjs';
import { gradients, windUV, toXY } from './turev.mjs';

// Ana kaynak kotasız açık arşiv; kütüphanesi kurulu değilse yalnız API kullanılır.
const archive = await import('./arsiv.mjs').catch(e => { console.error('Arşiv okuyucu yüklenemedi, API kullanılacak:', e.message); return null; });

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const FORECAST = process.env.FORECAST_URL || 'https://api.open-meteo.com';
const METAR = process.env.METAR_URL || 'https://aviationweather.gov/api/data/metar';
const TAF = process.env.TAF_URL || 'https://aviationweather.gov/api/data/taf';
const ISIGMET = process.env.ISIGMET_URL || 'https://aviationweather.gov/api/data/isigmet?format=json';
const GEO = 'https://geocoding-api.open-meteo.com/v1/search';

const LEVELS = [1000, 975, 950, 925, 900, 850, 800, 700, 600, 500];
const VARS = ['wind_speed', 'wind_direction', 'temperature', 'relative_humidity', 'cloud_cover', 'geopotential_height'];
const SURFACE = ['wind_speed_10m', 'wind_direction_10m', 'temperature_2m', 'relative_humidity_2m', 'wind_gusts_10m', 'precipitation'];
const MODELS = {
  // yan: türev için rotanın iki yanına konan noktaların uzaklığı (km), modelin çözünürlüğüne göre
  // dikey: düşey hızın alındığı model (ICON-EU bu veriyi vermiyor)
  icon_eu: { ad: 'ICON-EU (DWD)', meta: 'dwd_icon_eu', yan: 10, dikey: 'ecmwf_ifs025' },
  ecmwf_ifs025: { ad: 'ECMWF IFS 0.25°', meta: 'ecmwf_ifs025', yan: 28, dikey: 'ecmwf_ifs025' },
  gfs_seamless: { ad: 'GFS (NOAA)', meta: 'ncep_gfs025', yan: 28, dikey: 'gfs_seamless' },
};
const HOUR = 3600e3;

class UserError extends Error {}

// Kaynak çok sayıda eşzamanlı isteği reddediyor: en fazla 2 istek açılır, 429 gelirse beklenip yeniden denenir.
let active = 0;
const waiting = [];
// Kota mesajı: ne zaman açılacağı Türkiye saatiyle. Günlük kota UTC gece yarısı (TSİ 03:00) yenilenir.
function quotaText(reason, now = Date.now()) {
  const [kota, ms] = /daily/i.test(reason) ? ['günlük', 24 * HOUR] : /hourly/i.test(reason) ? ['saatlik', HOUR] : ['dakikalık', 60e3];
  const open = new Date((Math.floor(now / ms) + 1) * ms).toLocaleTimeString('tr-TR', { timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit' });
  return `Open-Meteo ücretsiz ${kota} kotası doldu. Açılacağı saat: ${open}.`;
}

async function getJson(url) {
  if (active >= 2) await new Promise(ok => waiting.push(ok)); else active++;
  try {
    for (let n = 1; ; n++) {
      const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
      const j = await r.json().catch(() => ({}));
      if (r.ok && !j.error) return j;
      if (/limit exceeded/i.test(j.reason)) {
        throw new Error(quotaText(j.reason));
      }
      if (r.status !== 429 || n === 3) throw new Error(j.reason || `HTTP ${r.status}`);
      await new Promise(ok => setTimeout(ok, n * 700));
    }
  } finally {
    const next = waiting.shift();
    if (next) next(); else active--;
  }
}

// Taze kayıt varsa onu, yoksa yenisini döndürür. Kaynak çökerse son başarılı kaydı "stale" olarak verir.
// Aynı anahtar için aynı anda gelen istekler tek sorguyu paylaşır.
const inflight = new Map();
function cached(key, ttl, fn) {
  if (!inflight.has(key)) inflight.set(key, load(key, ttl, fn).finally(() => inflight.delete(key)));
  return inflight.get(key);
}
async function load(key, ttl, fn) {
  const file = new URL(`./cache/${createHash('sha1').update(key).digest('hex')}.json`, import.meta.url);
  let old = null;
  try { old = JSON.parse(await readFile(file, 'utf8')); } catch {}
  // Bir kısmı alınamamış kayıt yalnız bir dakika tutulur.
  if (old && Date.now() - old.at < (old.value?.eksik?.length ? 60e3 : ttl)) return { ...old, stale: false };
  try {
    const rec = { at: Date.now(), value: await fn() };
    await mkdir(new URL('./cache/', import.meta.url), { recursive: true });
    await writeFile(file, JSON.stringify(rec));
    return { ...rec, stale: false };
  } catch (e) {
    if (old && !(e instanceof UserError)) return { ...old, stale: true, reason: e.message };
    throw e;
  }
}

async function resolvePlace(text) {
  const c = parseCoord(text);
  if (c) return { ad: `${c.lat.toFixed(3)}, ${c.lon.toFixed(3)}`, ...c };
  const q = new URLSearchParams({ name: text, count: 1, language: 'tr', countryCode: 'TR' });
  const { value } = await cached('geo:' + text.toLocaleLowerCase('tr'), 90 * 24 * HOUR, async () => {
    const hit = (await getJson(`${GEO}?${q}`)).results?.[0];
    if (!hit) throw new UserError(`"${text}" bulunamadı. Koordinat da yazabilirsiniz: 40.73,31.60`);
    return { ad: hit.name, il: hit.admin1, lat: hit.latitude, lon: hit.longitude };
  });
  return value;
}

async function terrain(points) {
  const parts = [];
  for (let i = 0; i < points.length; i += 100) parts.push(points.slice(i, i + 100));
  const res = await Promise.all(parts.map(p => getJson(`${FORECAST}/v1/elevation?` + new URLSearchParams({
    latitude: p.map(x => x.lat.toFixed(4)).join(), longitude: p.map(x => x.lon.toFixed(4)).join(),
  }))));
  return res.flatMap(r => r.elevation);
}

// Seçilen saatin 1 saat öncesi ile 4 saat sonrası çekilir.
const BEFORE = 1, AFTER = 4;
const isoHour = ms => new Date(ms).toISOString().slice(0, 16);

// Süresi geçmiş kesit kayıtlarını siler; arazi ve yer adı kayıtları kalır.
async function prune() {
  const dir = new URL('./cache/', import.meta.url);
  for (const f of await readdir(dir).catch(() => [])) {
    if (!f.endsWith('.json')) continue;
    try {
      const last = JSON.parse(await readFile(new URL(f, dir), 'utf8')).value?.times?.at(-1);
      if (last < Date.now()) await unlink(new URL(f, dir));
    } catch {}
  }
}

// Yedek yol: Open-Meteo API'si (kotalı). Arşivle aynı biçimde döner.
async function fromApi(model, points, around, h0, n, optional) {
  const forecast = (pts, vars, m) => getJson(`${FORECAST}/v1/forecast?` + new URLSearchParams({
    latitude: pts.map(p => p.lat.toFixed(4)).join(), longitude: pts.map(p => p.lon.toFixed(4)).join(),
    elevation: pts.map(() => 'nan').join(), cell_selection: 'nearest',
    hourly: vars.join(), wind_speed_unit: 'kn', models: m, start_hour: isoHour(h0 * HOUR), end_hour: isoHour((h0 + n - 1) * HOUR),
  }));
  const wind = LEVELS.flatMap(l => [`wind_speed_${l}hPa`, `wind_direction_${l}hPa`]);
  const [data, side, lift, meta] = await Promise.all([
    forecast(points, [...SURFACE, ...LEVELS.flatMap(l => VARS.map(v => `${v}_${l}hPa`))], model),
    optional(forecast(around, ['wind_speed_10m', 'wind_direction_10m', ...wind], model), 'türbülans ve diverjans'),
    optional(forecast(points, LEVELS.map(l => `vertical_velocity_${l}hPa`), MODELS[model].dikey), 'düşey hareket'),
    getJson(`${FORECAST}/data/${MODELS[model].meta}/static/meta.json`).catch(() => null),
  ]);
  if (data.some(d => d.hourly.wind_speed_850hPa?.[0] == null)) return null;
  // GFS'de dönen koordinat yüzey ızgarasınındır; seviye verisi 0.25° ızgaradadır.
  const grid = model === 'gfs_seamless' ? x => Math.round(x * 4) / 4 : null;
  const cell = pts => (d, i) => ({
    lat: d.latitude, lon: d.longitude, elev: d.elevation ?? 0, h: d.hourly,
    plat: grid ? grid(pts[i].lat) : d.latitude, plon: grid ? grid(pts[i].lon) : d.longitude,
  });
  const main = data.map(cell(points));
  if (lift) main.forEach((c, i) => { for (const l of LEVELS) c.h[`w_${l}hPa`] = lift[i].hourly[`vertical_velocity_${l}hPa`]; });
  return { main, side: side && side.map(cell(around)), levels: LEVELS, run: meta?.last_run_initialisation_time ? meta.last_run_initialisation_time * 1000 : null };
}

// Rota boyunca arazi: arşivden ~200 m aralıkla, olmazsa API'den en çok 200 noktayla.
const KORIDOR = 2; // NM, rotanın her iki yanında
async function groundProfile(places, km) {
  const get = async (n, name, fn) => {
    const pts = sampleRoute(places, n), key = `elev:${name}:` + pts.map(p => p.lat.toFixed(4) + p.lon.toFixed(4)).join();
    // cev: iki yandaki en yüksek arazi; yalnız arşivden okunabilir, okunamazsa boş kalır.
    const wide = name === 'dem90' ? cached(key.replace('elev:', `koridor${KORIDOR}:`), 3650 * 24 * HOUR, () => archive.corridorMax(places, pts, KORIDOR * 1.852)).then(r => r.value, e => { console.error('Koridor arazisi:', e.message); }) : null;
    const [{ value }, cev] = await Promise.all([cached(key, 3650 * 24 * HOUR, () => fn(pts)), wide]);
    return pts.map((p, i) => ({ km: +p.km.toFixed(3), elev: value[i], ...(cev && { cev: Math.max(cev[i], value[i]) }) }));
  };
  if (archive) try { return await get(Math.min(1500, Math.max(100, Math.ceil(km / 0.2) + 1)), 'dem90', archive.elevations); } catch (e) { console.error('Arşiv arazisi:', e.message); }
  return get(Math.min(200, Math.max(100, Math.ceil(km) + 1)), 'api', terrain);
}

async function buildSection(places, model, hour) {
  const km = routeLength(places);
  const points = sampleRoute(places, Math.min(25, Math.max(6, Math.ceil(km / 12) + 1)));
  const { yan, dikey } = MODELS[model];
  // Rotanın iki yanı ve uçlarının ötesi: yatay rüzgar türevleri için
  const around = points.flatMap((p, i) => {
    const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)];
    const out = [offset(p, a, b, 90, yan), offset(p, a, b, -90, yan)];
    if (i === 0) out.push(offset(p, a, b, 180, yan));
    if (i === points.length - 1) out.push(offset(p, a, b, 0, yan));
    return out;
  });
  const h0 = hour / HOUR - BEFORE, n = BEFORE + AFTER + 1;
  const load = async () => {
    // Yan veriler gelmezse rüzgar, nem ve bulut yine gösterilir.
    for (const [kaynak, fn] of [['arşiv', archive?.fetchSection], ['API', fromApi]]) {
      if (!fn) continue;
      const eksik = [], optional = (p, ad) => p.then(x => x, e => { console.error(kaynak, ad + ':', e.message); eksik.push(ad); return null; });
      try {
        const got = await fn(model, points, around, h0, n, optional);
        if (!got || got.main.some(c => !c.h.wind_speed_850hPa.some(v => v != null))) throw new UserError(`${MODELS[model].ad} bu rotayı veya saati kapsamıyor. Lütfen başka bir model seçiniz.`);
        return { ...got, eksik, kaynak };
      } catch (e) {
        if (kaynak === 'API') throw e;
        console.error('Arşivden alınamadı, API deneniyor:', e.message);
      }
    }
  };
  const [{ main, side, levels, run, eksik, kaynak }, land] = await Promise.all([load(), groundProfile(places, km)]);
  if (kaynak === 'arşiv' && land[0].cev == null) eksik.push('yandaki arazi');
  const times = Array.from({ length: n }, (_, k) => (h0 + k) * HOUR);
  const all = [...main, ...(side || [])], reach = Math.max(1.7 * yan, 1.15 * points[1].km);
  // Uzaklıklar istenen noktaya değil, modelin hücresine göre; yüzey ve seviye ızgarası farklı olabilir (GFS).
  const cellsNear = (me, a, b) => all.filter(c => distKm({ lat: me[a], lon: me[b] }, { lat: c[a], lon: c[b] }) <= reach)
    .map(c => ({ ...toXY({ lat: me[a], lon: me[b] }, { lat: c[a], lon: c[b] }), elev: c.elev, h: c.h }));
  const cols = main.map((me, i) => {
    const h = me.h, low = cellsNear(me, 'lat', 'lon'), high = cellsNear(me, 'plat', 'plon');
    for (const l of ['10m', ...levels.map(l => l + 'hPa')]) {
      const g = times.map((_, t) => side && gradients((l === '10m' ? low : high)
        // Yer altında kalan seviyedeki rüzgar uydurmadır, türeve katılmaz.
        .filter(c => l === '10m' || h['geopotential_height_' + l]?.[t] > c.elev)
        .map(c => ({ x: c.x, y: c.y, ...windUV(c.h['wind_speed_' + l]?.[t], c.h['wind_direction_' + l]?.[t]) }))));
      h['div_' + l] = g.map(x => x && +x.div.toExponential(3));
      h['def_' + l] = g.map(x => x && +x.def.toExponential(3));
    }
    const heights = [...land.filter(g => Math.abs(g.km - points[i].km) <= 5).map(g => g.elev), ...low.filter(c => Math.hypot(c.x, c.y) <= 12000).map(c => c.elev)];
    const here = land.filter(g => Math.abs(g.km - points[i].km) <= 2).map(g => g.elev);
    const arazi = here.every(e => e <= 0) ? 'deniz' : Math.max(...heights) - Math.min(...heights) >= 150 ? 'engebeli' : 'düz';
    return { km: points[i].km, lat: points[i].lat, lon: points[i].lon, elev: me.elev, arazi, h };
  });
  return { model: MODELS[model].ad, dikey: MODELS[dikey].ad, kaynak, km, places, levels, run, times, koridor: KORIDOR, ground: land, cols, eksik };
}

async function section(q) {
  const model = q.get('model') || 'icon_eu';
  if (!Object.hasOwn(MODELS, model)) throw new UserError('Bilinmeyen model.');
  const names = (q.get('rota') || '').slice(0, 500).split('>').map(s => s.trim()).filter(Boolean);
  if (names.length < 2 || names.length > 10) throw new UserError('Rota 2–10 nokta olmalı. Örnek: Ankara > Bolu > İstanbul');
  const places = await Promise.all(names.map(resolvePlace));
  const km = routeLength(places);
  if (km < 5 || km > 1000) throw new UserError(`Rota 5–1000 km arasında olmalı (şu an ${km.toFixed(0)} km).`);
  const hour = Number(q.get('saat')), now = Math.floor(Date.now() / HOUR) * HOUR;
  if (!Number.isInteger(hour) || hour % HOUR || hour < now - HOUR || hour > now + 48 * HOUR) throw new UserError('Saat geçersiz. Lütfen önümüzdeki 48 saatten birini seçiniz.');
  const key = `kesit7:${model}:${hour}:` + places.map(p => `${p.lat},${p.lon}`).join('>');
  const r = await cached(key, HOUR / 2, () => buildSection(places, model, hour));
  if (r.value.times.at(-1) < Date.now()) throw new Error('Kaynağa ulaşılamıyor, kayıtlı verinin de süresi dolmuş.');
  return { ...r.value, places, fetchedAt: r.at, stale: r.stale, reason: r.reason };
}

// Türkiye ve çevresindeki bütün meydanların son METAR/TAF'ı tek seferde alınır; rota dışarı gönderilmez.
async function airports() {
  const r = await cached('metar2', 5 * 60e3, async () => {
    const get = async url => {
      const a = await fetch(url, { headers: { 'user-agent': 'route-section-tool' }, signal: AbortSignal.timeout(15000) });
      if (!a.ok) throw new Error(`METAR kaynağı HTTP ${a.status}`);
      return a.status === 204 ? [] : a.json();
    }, optional = (p, ad) => p.catch(e => { console.error(ad + ':', e.message); return null; });
    const area = 'bbox=35.5,25.5,42.5,45&format=json', now = Date.now();
    const [obs, fcst] = await Promise.all([get(`${METAR}?${area}&taf=true`), optional(get(`${TAF}?${area}`), 'TAF')]);
    const placed = x => Number.isFinite(x.lat) && Number.isFinite(x.lon);
    const row = (x, more) => ({ icao: x.icaoId, ad: String(x.name || '').split(',')[0].replace(/ (Arpt|Airport|Intl|AB)\b|[()]/g, '').trim(), lat: x.lat, lon: x.lon, ...more });
    const tafs = new Map((fcst ?? []).filter(x => x.rawTAF && placed(x) && x.validTimeTo * 1000 > now).map(x => [x.icaoId, x]));
    const list = obs.filter(x => x.rawOb && placed(x) && Number.isFinite(x.obsTime))
      .map(x => row(x, { obs: x.obsTime * 1000, metar: x.rawOb, taf: tafs.get(x.icaoId)?.rawTAF ?? x.rawTaf ?? null }));
    if (!list.length) throw new Error('METAR kaynağı boş döndü.');
    // son: 0 = son 36 saatte gözlem yok, null = öğrenilemedi.
    // Bazı meydanlar her gün gözlem yayımlamaz; geçerli TAF'ı olanlar yine listelenir, son gözlemin saati ayrıca sorulur.
    const have = new Set(list.map(x => x.icao)), rest = [...tafs.values()].filter(x => !have.has(x.icaoId)), last = {};
    const recent = rest.length ? await optional(get(`${METAR}?ids=${rest.map(x => x.icaoId).join()}&format=json&hours=36`), 'Son METAR') : [];
    for (const x of recent ?? []) last[x.icaoId] = Math.max(last[x.icaoId] ?? 0, x.obsTime * 1000);
    list.push(...rest.map(x => row(x, { obs: null, son: recent && (last[x.icaoId] ?? 0), metar: null, taf: x.rawTAF })));
    return list;
  });
  return { list: r.value, stale: r.stale };
}

// Türkiye FIR'lerinin (LTBB, LTAA) SIGMET'leri. Bütün liste istenir, rota dışarı gönderilmez.
async function sigmets() {
  const r = await cached('sigmet', 5 * 60e3, async () => {
    const a = await fetch(ISIGMET, { headers: { 'user-agent': 'route-section-tool' }, signal: AbortSignal.timeout(20000) });
    if (!a.ok) throw new Error(`SIGMET kaynağı HTTP ${a.status}`);
    const j = await a.json();
    if (!Array.isArray(j)) throw new Error('SIGMET kaynağı beklenmeyen yanıt verdi.');
    return j.filter(x => x.firId === 'LTBB' || x.firId === 'LTAA').map(x => ({ fir: x.firId, text: String(x.rawSigmet || '').replace(/^[A-Z]{4}\d\d [A-Z]{4} \d{6}\s*/, '') }));
  });
  return { list: r.value, at: r.at, stale: r.stale };
}

const FILES = {
  '/': ['public/index.html', 'text/html'],
  '/app.mjs': ['public/app.mjs', 'text/javascript'],
  '/profil.mjs': ['public/profil.mjs', 'text/javascript'],
  '/uyari.mjs': ['public/uyari.mjs', 'text/javascript'],
  '/yer.mjs': ['public/yer.mjs', 'text/javascript'],
  '/metar.mjs': ['public/metar.mjs', 'text/javascript'],
  '/yerler.json': ['public/yerler.json', 'application/json'],
};

http.createServer(async (req, res) => {
  const send = (code, type, body) => res.writeHead(code, { 'content-type': type + '; charset=utf-8', 'cache-control': 'no-store' }).end(body);
  try {
    // Çözülemeyen adres (ör. "//") sunucuyu durdurmasın.
    if (!URL.canParse(req.url, 'http://x')) throw new UserError('Adres geçersiz.');
    const u = new URL(req.url, 'http://x');
    if (FILES[u.pathname]) {
      const [f, type] = FILES[u.pathname];
      return send(200, type, await readFile(new URL(f, import.meta.url)));
    }
    if (u.pathname === '/api/kesit') return send(200, 'application/json', JSON.stringify(await section(u.searchParams)));
    if (u.pathname === '/api/sigmet') return send(200, 'application/json', JSON.stringify(await sigmets()));
    if (u.pathname === '/api/metar') return send(200, 'application/json', JSON.stringify(await airports()));
    if (u.pathname === '/api/yer') {
      const ad = (u.searchParams.get('ad') || '').trim().slice(0, 100);
      if (ad.length < 2) throw new UserError('Lütfen yer adı, ICAO kodu veya koordinat yazınız.');
      return send(200, 'application/json', JSON.stringify(await resolvePlace(ad)));
    }
    send(404, 'text/plain', 'Yok');
  } catch (e) {
    const user = e instanceof UserError;
    if (!user) console.error(e);
    send(user ? 400 : 502, 'application/json', JSON.stringify({ hata: user ? e.message : `Veri alınamadı: ${e.message}` }));
  }
}).on('listening', () => { prune(); setInterval(prune, HOUR).unref(); }).listen(PORT, HOST, () => console.log(`http://${HOST}:${PORT}`));
