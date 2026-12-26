// Open-Meteo'nun Amazon S3'teki açık arşivinden (CC-BY 4.0) noktasal okuma. Dosyaların yalnız gereken parçaları indirilir.
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { corridor } from './rota.mjs';
import { OmFileReader, OmDataType } from '@openmeteo/file-reader';
import { curve } from './public/profil.mjs';

const S3 = process.env.ARCHIVE_URL || 'https://openmeteo.s3.amazonaws.com';
const TAIL = 65536, PARALLEL = 128, KEEP = 10 * 60e3;

let active = 0; const waiting = [];
async function limited(fn) {
  if (active >= PARALLEL) await new Promise(ok => waiting.push(ok)); else active++;
  try { return await fn(); } finally { const next = waiting.shift(); if (next) next(); else active--; }
}
class Changed extends Error {}
async function range(url, header, etag) {
  for (let n = 1; ; n++) {
    try {
      return await limited(async () => {
        const r = await fetch(url, { headers: { range: header, ...(etag && { 'if-match': etag }) }, signal: AbortSignal.timeout(10000) });
        if (r.status === 412) throw new Changed('Dosya okunurken güncellendi.');
        if (r.status !== 206) throw Object.assign(new Error(`Arşiv HTTP ${r.status}`), { status: r.status });
        const body = new Uint8Array(await r.arrayBuffer());
        return { body, etag: r.headers.get('etag'), size: Number(r.headers.get('content-range').split('/')[1]) };
      });
    } catch (e) {
      if (e instanceof Changed || (e.status && e.status < 500) || n === 3) throw e;
      await new Promise(ok => setTimeout(ok, 200 * n));
    }
  }
}

// Uzak dosya: açılışta son 64 KB (dizin dahil) alınır. Sonraki okumalar aynı sürüme (ETag) bağlıdır; dosya değişirse hata verir.
class Remote {
  constructor(url) { this.url = url; this.parts = new Map(); }
  async open() { const r = await range(this.url, `bytes=-${TAIL}`); this.tail = r.body; this.etag = r.etag; this.size = r.size; return this; }
  async count() { return this.size; }
  async getBytes(offset, size) {
    const from = this.size - this.tail.length;
    if (offset >= from) return this.tail.slice(offset - from, offset - from + size);
    const key = offset + ':' + size;
    if (!this.parts.has(key)) {
      const p = range(this.url, `bytes=${offset}-${offset + size - 1}`, this.etag).then(r => r.body);
      p.catch(() => this.parts.delete(key));
      this.parts.set(key, p);
    }
    return (await this.parts.get(key)).slice();
  }
}
const files = new Map();
// Süren okumalar bitsin diye bellek bir dakika sonra bırakılır.
function drop(path, f) {
  files.delete(path);
  setTimeout(() => f.reader.then(r => r.dispose()).catch(() => {}), 60e3).unref();
}
function openFile(path) {
  const hit = files.get(path);
  if (hit && Date.now() - hit.at < KEEP) return hit.reader;
  for (const [k, v] of files) if (Date.now() - v.at >= KEEP) drop(k, v);
  const reader = new Remote(`${S3}/${path}`).open().then(b => OmFileReader.create(b));
  files.set(path, { at: Date.now(), reader });
  reader.catch(() => files.delete(path));
  return reader;
}
// Dosya güncellenmişse bir kez baştan açılır.
async function withFile(path, fn) {
  try { return await fn(await openFile(path)); }
  catch (e) { if (!(e instanceof Changed)) throw e; if (files.has(path)) drop(path, files.get(path)); return fn(await openFile(path)); }
}
const cut = (reader, ranges) => reader.read({ type: OmDataType.FloatArray, ranges: ranges.map(([start, end]) => ({ start, end })) });

// ---- Izgaralar
const GRID = {
  dwd_icon_eu_native: { native: true },
  ncep_gfs025: { nx: 1440, ny: 721, lat0: -90, dy: 0.25, dx: 0.25 },
  ncep_gfs013: { nx: 3072, ny: 1536, lat0: -0.11714935 * 1535 / 2, dy: 0.11714935, dx: 360 / 3072 },
  ecmwf_ifs025: { nx: 1440, ny: 721, lat0: -90, dy: 0.25, dx: 0.25 },
};
const DIR = new URL('./cache/izgara/', import.meta.url), once = new Map();
// Büyük, değişmeyen dosyalar bir kez indirilip diskte tutulur.
async function whole(path) {
  const file = new URL(path.replaceAll('/', '_'), DIR);
  let buf = await readFile(file).catch(() => null);
  if (!buf) {
    const r = await fetch(`${S3}/${path}`, { signal: AbortSignal.timeout(60000) });
    if (!r.ok) throw new Error(`Arşiv HTTP ${r.status}`);
    buf = Buffer.from(await r.arrayBuffer());
    await mkdir(DIR, { recursive: true });
    // Yarım kalan indirme bozuk dosya bırakmasın.
    const tmp = new URL(file.href + '.tmp'); await writeFile(tmp, buf); await rename(tmp, file);
  }
  return OmFileReader.create({ count: async () => buf.length, getBytes: async (o, n) => new Uint8Array(buf.subarray(o, o + n)) });
}
function nativeGrid(domain) {
  if (!once.has(domain)) {
    const p = (async () => {
      const [c, h] = await Promise.all([whole(`data/${domain}/static/coordinates.om`), whole(`data/${domain}/static/HSURF.om`)]);
      const all = async r => cut(r, r.getDimensions().map(n => [0, n]));
      return { lat: await all(await c.getChildByName('lat')), lon: await all(await c.getChildByName('lon')), h: await all(h) };
    })();
    once.set(domain, p); p.catch(() => once.delete(domain));
  }
  return once.get(domain);
}
const rad = Math.PI / 180;
// Her nokta için en yakın hücre: {y, x, lat, lon, elev}
async function cells(domain, pts) {
  const g = GRID[domain], sea = h => h <= -999 || h !== h ? 0 : h;
  if (g.native) {
    const { lat, lon, h } = await nativeGrid(domain);
    g.count = lat.length;
    return pts.map(p => {
      const c = Math.cos(p.lat * rad); let best = -1, d0 = Infinity;
      for (let i = 0; i < lat.length; i++) {
        const a = lat[i] - p.lat; if (a > 0.2 || a < -0.2) continue;
        const b = (lon[i] - p.lon) * c, d = a * a + b * b;
        if (d < d0) { d0 = d; best = i; }
      }
      if (best < 0 || d0 > 0.01) return null;
      return { y: 0, x: best, lat: lat[best], lon: lon[best], elev: sea(h[best]) };
    });
  }
  return Promise.all(pts.map(async p => {
    const y = Math.round((p.lat - g.lat0) / g.dy), x = (Math.round((p.lon + 180) / g.dx) + g.nx) % g.nx;
    const [h] = await withFile(`data/${domain}/static/HSURF.om`, r => cut(r, [[y, y + 1], [x, x + 1]]));
    return { y, x, lat: g.lat0 + y * g.dy, lon: x * g.dx - 180, elev: sea(h) };
  }));
}

const metas = new Map();
async function meta(domain) {
  const hit = metas.get(domain);
  if (hit && Date.now() - hit.at < 60e3) return hit.value;
  const r = await fetch(`${S3}/data/${domain}/static/meta.json`, { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`Arşiv HTTP ${r.status}`);
  const value = await r.json(); metas.set(domain, { at: Date.now(), value });
  return value;
}

// ICON ızgarası yeniden düzenlenirse eldeki koordinatlar yanlış hücreyi gösterir; o durumda okuma reddedilir.
function check(domain, r) {
  const g = GRID[domain];
  if (g.native && r.getDimensions()[1] !== g.count) throw new Error('Arşivdeki ızgara değişmiş; cache/izgara silinmeli.');
  return true;
}
// Bir değişkenin [from, to) zaman adımlarını (UTC, adım = meta süresi) her hücre için okur.
async function series(domain, name, cs, from, to) {
  const m = await meta(domain), L = m.chunk_time_length, out = cs.map(() => new Float32Array(to - from).fill(NaN)), jobs = [];
  for (let k = Math.floor(from / L); k * L < to; k++) {
    const a = Math.max(from, k * L), b = Math.min(to, (k + 1) * L);
    jobs.push(withFile(`data/${domain}/${name}/chunk_${k}.om`, r => check(domain, r) && Promise.all(cs.map(async (c, i) => {
      if (c) out[i].set(await cut(r, [[c.y, c.y + 1], [c.x, c.x + 1], [a - k * L, b - k * L]]), a - from);
    }))));
  }
  await Promise.all(jobs);
  return out;
}

// Saatlik seri. Kaynak 3 saatlikse (ECMWF) aradaki saatler PCHIP ile bulunur; yağış 3 saate eşit bölünür.
async function hourly(domain, name, cs, h0, n) {
  const st = (await meta(domain)).temporal_resolution_seconds / 3600;
  if (st === 1) return series(domain, name, cs, h0, h0 + n);
  const a = Math.floor(h0 / st) - 1, b = Math.ceil((h0 + n) / st) + 2, raw = await series(domain, name, cs, a, b);
  return raw.map(v => {
    if (name === 'precipitation') return Float32Array.from({ length: n }, (_, k) => v[Math.ceil((h0 + k) / st) - a] / st);
    const x = [], y = [];
    v.forEach((q, i) => { if (q === q) { x.push((a + i) * st); y.push(q); } });
    const f = curve(x, y);
    // Verinin bittiği yerden ötesi uydurulmaz.
    return Float32Array.from({ length: n }, (_, k) => x.length && h0 + k >= x[0] && h0 + k <= x.at(-1) ? f(h0 + k) : NaN);
  });
}

const every25 = Array.from({ length: 21 }, (_, i) => 1000 - 25 * i);
const ICON = [1000, 950, 925, 900, 850, 800, 700, 600, 500], IFS = [1000, 925, 850, 700, 600, 500];
// basınç: seviye verisinin, yuzey: yer verisinin, hamle: 10 m hamlesinin klasörü
const SOURCES = {
  icon_eu: { basinc: 'dwd_icon_eu_native', yuzey: 'dwd_icon_eu_native', levels: ICON, dikey: ['ecmwf_ifs025', IFS] },
  ecmwf_ifs025: { basinc: 'ecmwf_ifs025', yuzey: 'ecmwf_ifs025', levels: IFS, dikey: ['ecmwf_ifs025', IFS] },
  gfs_seamless: { basinc: 'ncep_gfs025', yuzey: 'ncep_gfs013', levels: every25, dikey: ['ncep_gfs025', every25], bulut: true },
};

// Nemden bulut oranı (Sundqvist): Open-Meteo API'sinin bulut verisi olmayan modellerde kullandığı formül.
export function cloudFromHumidity(rh, hPa) {
  const crit = 0.7 + 0.2 * Math.exp(1 - (1013.25 / hPa) ** 4);
  return Math.max(1 - Math.sqrt(Math.max(1 - rh / 100, 0) / (1 - crit)), 0) * 100;
}
const num = (v, d) => v === v && v != null ? Number(v.toFixed(d)) : null;

// API ile aynı biçimde kesit verisi. points: rota noktaları, around: türev için yan noktalar, h0: ilk saat (epoch saat), n: saat sayısı.
export async function fetchSection(model, points, around, h0, n, optional) {
  const S = SOURCES[model], pts = [...points, ...around], count = points.length;
  const [pc, sc, m] = await Promise.all([cells(S.basinc, pts), cells(S.yuzey, pts), meta(S.basinc)]);
  if ([...pc, ...sc].some(c => !c)) return null;
  const out = pts.map((_, i) => ({ lat: sc[i].lat, lon: sc[i].lon, plat: pc[i].lat, plon: pc[i].lon, elev: sc[i].elev, h: {} }));
  const put = async (domain, name, cs, set) => (await hourly(domain, name, cs, h0, n)).forEach((v, i) => set(out[i].h, Array.from(v)));
  const windAt = async (domain, l, cs, from) => {
    const [u, v] = await Promise.all(['u', 'v'].map(c => hourly(domain, `wind_${c}_component_${l}`, cs, h0, n)));
    u.forEach((a, i) => {
      const h = out[from + i].h, all = Array.from(a);
      h['wind_speed_' + l] = all.map((x, t) => num(Math.hypot(x, v[i][t]) * 1.943844, 2));
      h['wind_direction_' + l] = all.map((x, t) => num((Math.atan2(-x, -v[i][t]) / rad + 360) % 360, 1));
    });
  };
  const main = [
    windAt(S.yuzey, '10m', sc.slice(0, count), 0),
    ...[['temperature_2m', 1], ['relative_humidity_2m', 0], ['precipitation', 2]].map(([k, d]) => put(S.yuzey, k, sc.slice(0, count), (h, v) => { h[k] = v.map(x => num(x, d)); })),
    put(S.basinc, 'wind_gusts_10m', pc.slice(0, count), (h, v) => { h.wind_gusts_10m = v.map(x => num(x * 1.943844, 1)); }),
    ...S.levels.flatMap(l => {
      const k = `${l}hPa`, cs = pc.slice(0, count);
      return [
        windAt(S.basinc, k, cs, 0),
        put(S.basinc, 'temperature_' + k, cs, (h, v) => { h['temperature_' + k] = v.map(x => num(x, 2)); }),
        put(S.basinc, 'geopotential_height_' + k, cs, (h, v) => { h['geopotential_height_' + k] = v.map(x => num(x, 1)); }),
        put(S.basinc, 'relative_humidity_' + k, cs, (h, v) => {
          h['relative_humidity_' + k] = v.map(x => num(Math.min(100, x), 1));
          if (!S.bulut) h['cloud_cover_' + k] = v.map(x => num(cloudFromHumidity(x, l), 1));
        }),
        ...(S.bulut ? [put(S.basinc, 'cloud_cover_' + k, cs, (h, v) => { h['cloud_cover_' + k] = v.map(x => num(x, 1)); })] : []),
      ];
    }),
  ];
  const side = Promise.all([windAt(S.yuzey, '10m', sc.slice(count), count), ...S.levels.map(l => windAt(S.basinc, `${l}hPa`, pc.slice(count), count))]);
  const [vd, vl] = S.dikey;
  const lift = cells(vd, points).then(cs => Promise.all(vl.map(l => put(vd, `vertical_velocity_${l}hPa`, cs, (h, v) => { h[`w_${l}hPa`] = v.map(x => num(x, 3)); }))));
  const [, sideOk] = await Promise.all([Promise.all(main), optional(side, 'türbülans ve diverjans'), optional(lift, 'düşey hareket')]);
  return { main: out.slice(0, count), side: sideOk ? out.slice(count) : null, levels: S.levels, run: m.last_run_initialisation_time * 1000 };
}

// Copernicus GLO-90 arazi yüksekliği (90 m), metre
export function elevations(pts) {
  return Promise.all(pts.map(p => {
    const lat = Math.floor(p.lat), y = Math.min(1199, Math.round((p.lat - lat) * 1200)), x = Math.round((p.lon + 180) * 1200) % 432000;
    return withFile(`data/copernicus_dem90/static/lat_${lat}.om`, async r => { const [v] = await cut(r, [[y, y + 1], [x, x + 1]]); return v === v && v > -500 ? Math.round(v) : 0; });
  }));
}

// Rotanın iki yanındaki koridorda, her örnek noktaya düşen en yüksek arazi (m). Koridordaki bütün 90 m'lik hücrelere bakılır.
export async function corridorMax(places, pts, km) {
  const way = corridor(places, pts, km), N = 60, max = new Array(pts.length).fill(null), tiles = new Map();
  // Dosya 60×60 hücrelik parçalardan oluşur; koridora değen parçalar aynı anda okunur.
  for (const p of pts) {
    const dy = km / 111.195, dx = dy / Math.cos(p.lat * Math.PI / 180), n = x => Math.floor(x * 1200 / N);
    for (let y = n(p.lat - dy); y <= n(p.lat + dy); y++) for (let x = n(p.lon + 180 - dx); x <= n(p.lon + 180 + dx); x++) tiles.set(y + ',' + x, [y, x]);
  }
  await Promise.all([...tiles.values()].map(async ([ty, tx]) => {
    const list = way.near({ lat: (ty + 0.5) * N / 1200, lon: (tx + 0.5) * N / 1200 - 180 }, 5);
    if (!list.length) return;
    const lat = Math.floor(ty * N / 1200), y0 = ty * N - lat * 1200, x0 = tx * N;
    const v = await withFile(`data/copernicus_dem90/static/lat_${lat}.om`, r => cut(r, [[y0, y0 + N], [x0, x0 + N]]));
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const e = v[j * N + i];
      if (!(e > -500)) continue;
      for (const k of way.hits({ lat: lat + (y0 + j) / 1200, lon: (x0 + i) / 1200 - 180 }, list)) if (max[k] === null || e > max[k]) max[k] = e;
    }
  }));
  if (max.every(m => m === null)) throw new Error('Koridor arazisi boş geldi.');
  return max.map((m, i) => Math.round(m ?? max[i - 1] ?? max[i + 1] ?? 0));
}
