// SIGMET ayrıştırma ve rotayla karşılaştırma.

// "VALID 230200/230500" → ms; ay ve yıl, şimdiye en yakın olacak biçimde seçilir.
export function validity(text, now) {
  const m = text.match(/VALID\s+(\d{2})(\d{2})(\d{2})\/(\d{2})(\d{2})(\d{2})/);
  if (!m) return null;
  const at = (d, h, mi) => {
    const t = new Date(now);
    return [-1, 0, 1].map(k => Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + k, +d, +h, +mi))
      .filter(x => new Date(x).getUTCDate() === +d || +h === 24).reduce((a, b) => Math.abs(b - now) < Math.abs(a - now) ? b : a);
  };
  return { from: at(m[1], m[2], m[3]), to: at(m[4], m[5], m[6]) };
}

// Süresi geçmemiş ve iptal edilmemiş SIGMET'ler; list: [{fir, text}]
export function activeWarnings(list, now) {
  const out = [], seq = t => t.match(/(\w+)\s+VALID\b/)?.[1], valid = t => t.match(/VALID\s+(\d{6}\/\d{6})/)?.[1];
  // Numaralar her gün 00Z'de baştan başlar; iptal yalnız numara ve geçerlilik süresi birlikte tutarsa uygulanır.
  const cancelled = new Set();
  for (const w of list) { const c = w.text.match(/CNL\s+SIGMET\s+(\w+)\s+(\d{6}\/\d{6})/); if (c) cancelled.add([w.fir, c[1], c[2]].join()); }
  for (const w of list) {
    if (/\bCNL\b/.test(w.text) || cancelled.has([w.fir, seq(w.text), valid(w.text)].join())) continue;
    const v = validity(w.text, now);
    // Süresi okunamayan uyarı gizlenmez.
    if (v && v.to <= now) continue;
    out.push({ ...w, ...v, no: seq(w.text) || '', area: parseArea(w.text) });
  }
  return out.sort((a, b) => a.from - b.from);
}

const PT = '[NS]\\d{4}\\s*[EW]\\d{5}|[NS]\\d{2}\\s*[EW]\\d{3}';
const deg = s => { const v = s.slice(1), k = s[0] === 'N' || s[0] === 'S' ? 2 : 3; return (+v.slice(0, k) + (+(v.slice(k) || 0)) / 60) * (s[0] === 'S' || s[0] === 'W' ? -1 : 1); };
const points = s => [...s.matchAll(new RegExp(PT, 'g'))].map(m => { const [a, b] = m[0].split(/\s*(?=[EW])/); return { lat: deg(a), lon: deg(b) }; });
// Metindeki alan: {polys:[[nokta]], sides:[{dir, line}]}; anlaşılamazsa null.
export function parseArea(text) {
  const t = text.replace(/\s+/g, ' '), chain = `(?:${PT})(?: ?- ?(?:${PT}))+`, polys = [], sides = [];
  if (/\bENTIRE FIR\b/.test(t)) return { polys, sides, all: true };
  if (/\d\s*(NM|KM) (OF|WID)|\bWID\b|\bAPRX\b/.test(t)) return null;
  let rest = t.replace(new RegExp(`\\bWI (${chain})`, 'g'), (_, c) => { polys.push(points(c)); return ''; });
  rest = rest.replace(new RegExp(`\\b([NSEW]{1,3}) OF LINE (${chain})`, 'g'), (_, dir, c) => { sides.push({ dir, line: points(c) }); return ''; });
  rest = rest.replace(/\b([NSEW]) OF ([NSEW]\d{2,5})\b(?! ?[EW]\d)/g, (_, dir, c) => {
    const v = deg(c), ns = /[NS]/.test(c[0]);
    sides.push({ dir, line: ns ? [{ lat: v, lon: 24 }, { lat: v, lon: 46 }] : [{ lat: 34, lon: v }, { lat: 44, lon: v }] }); return '';
  });
  // Anlaşılmayan bir konum kaldıysa tahmin yürütülmez.
  if (new RegExp(PT).test(rest) || /\bOF LINE\b|\bOF [NSEW]\d/.test(rest) || (!polys.length && !sides.length)) return null;
  return { polys, sides };
}

function inside(poly, p) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.lat > p.lat) !== (b.lat > p.lat) && p.lon < (b.lon - a.lon) * (p.lat - a.lat) / (b.lat - a.lat) + a.lon) c = !c;
  }
  return c;
}
const DIR = { N: [0, 1], S: [0, -1], E: [1, 0], W: [-1, 0] };
function onSide({ dir, line }, p) {
  const v = [...dir].reduce((s, k) => [s[0] + DIR[k][0], s[1] + DIR[k][1]], [0, 0]);
  let best = null, d0 = Infinity;
  for (let i = 1; i < line.length; i++) {
    const k = Math.cos(p.lat * Math.PI / 180), ax = (line[i - 1].lon - p.lon) * k, ay = line[i - 1].lat - p.lat, dx = (line[i].lon - line[i - 1].lon) * k, dy = line[i].lat - line[i - 1].lat;
    const q = Math.min(1, Math.max(0, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1))), d = Math.hypot(ax + q * dx, ay + q * dy);
    if (d < d0) { d0 = d; best = { ax, ay, dx, dy }; }
  }
  // Noktanın ve yön okunun doğruya göre aynı yanda olması gerekir.
  const cross = (x, y) => best.dx * y - best.dy * x;
  return cross(-best.ax, -best.ay) * cross(v[0], v[1]) >= 0;
}
// İstanbul/Ankara FIR ortak sınırı (AIP Türkiye ENR 2.1): 360456N-0295958E, 385956N-0295958E, 392956N-0305958E, 424756N-0305958E.
// Sınırın iki yanında 0.1° pay var; oradaki rota her iki FIR'de sayılır.
const firLon = lat => 29.9994 + Math.min(1, Math.max(0, (lat - 38.9989) / 0.5));
const inFir = (fir, p) => fir === 'LTBB' ? p.lon <= firLon(p.lat) + 0.1 : p.lon >= firLon(p.lat) - 0.1;
// Rota uyarı alanına giriyor mu: true / false / null (alan okunamadı ama rota o FIR'de)
export function touches(w, path) {
  const near = path.filter(p => inFir(w.fir, p));
  if (w.area?.polys.length && path.some(p => w.area.polys.some(g => inside(g, p)) && w.area.sides.every(s => onSide(s, p)))) return true;
  if (!near.length) return false;
  if (!w.area) return null;
  if (w.area.all) return true;
  return !w.area.polys.length && near.some(p => w.area.sides.every(s => onSide(s, p)));
}
// Rotayı ~2 km aralıklı noktalara böler; dar alanlar atlanmasın.
export function densify(path) {
  const out = [path[0]];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i], n = Math.max(1, Math.ceil(111.2 * Math.hypot(b.lat - a.lat, (b.lon - a.lon) * Math.cos(a.lat * Math.PI / 180)) / 2));
    for (let k = 1; k <= n; k++) out.push({ lat: a.lat + (b.lat - a.lat) * k / n, lon: a.lon + (b.lon - a.lon) * k / n });
  }
  return out;
}

// Uyarının kısa Türkçe özeti; tanınmayan olay için boş döner, ham metin zaten gösterilir.
const EVENTS = [
  [/\bSEV TURB\b/, 'Şiddetli türbülans'], [/\bMOD TURB\b/, 'Orta şiddette türbülans'], [/\bSEV ICE\b/, 'Şiddetli buzlanma'], [/\bMOD ICE\b/, 'Orta şiddette buzlanma'],
  [/\bSEV MTW\b/, 'Şiddetli dağ dalgası'], [/\bMOD MTW\b/, 'Orta şiddette dağ dalgası'], [/\bEMBD TS(GR)?\b/, 'Bulut içine gömülü oraj'], [/\bOBSC TS(GR)?\b/, 'Pusla örtülü oraj'],
  [/\bSQL TS(GR)?\b/, 'Oraj hattı'], [/\bFRQ TS(GR)?\b/, 'Sık oraj'], [/\bISOL TS(GR)?\b/, 'Tek tük oraj'], [/\bOCNL TS(GR)?\b/, 'Yer yer oraj'],
  [/\bISOL CB\b/, 'Tek tük CB bulutu'], [/\bOCNL CB\b/, 'Yer yer CB bulutu'], [/\bFRQ CB\b/, 'Sık CB bulutu'], [/\bISOL TCU\b/, 'Tek tük TCU bulutu'], [/\bOCNL TCU\b/, 'Yer yer TCU bulutu'], [/\bFRQ TCU\b/, 'Sık TCU bulutu'],
  [/\bHVY SS\b/, 'Şiddetli kum fırtınası'], [/\bHVY DS\b/, 'Şiddetli toz fırtınası'], [/\bVA (CLD|ERUPTION)\b/, 'Volkanik kül'], [/\bMT OBSC\b/, 'Dağlar örtülü'], [/\bSFC WIND\b/, 'Kuvvetli yer rüzgârı'],
];
export function describe(text) {
  const t = text.replace(/\s+/g, ' '), ft = n => (+n * 100).toLocaleString('tr-TR') + ' ft', vis = t.match(/\bSFC VIS (?:BLW )?(\d{4})M\b/), out = EVENTS.filter(([re]) => re.test(t)).map(x => x[1]);
  if (vis) out.push(`Görüş ${+vis[1]} m altında`);
  if (!out.length) return '';
  if (/TS(GR)\b/.test(t)) out.push('dolu');
  const a = t.match(/\b(SFC|FL\d{3})\/(?:FL)?(\d{3})\b/), b = t.match(/\b(TOPS?(?: ABV)?|ABV|BLW) FL(\d{3})\b/);
  if (a) out.push(`${a[1] === 'SFC' ? 'yer' : ft(a[1].slice(2))} – ${ft(a[2])} arası`);
  else if (b) out.push(b[1].endsWith('ABV') ? (b[1] === 'ABV' ? `${ft(b[2])} üstünde` : `tepesi ${ft(b[2])} üstünde`) : b[1] === 'BLW' ? `${ft(b[2])} altında` : `tepesi ${ft(b[2])}`);
  return out.join(', ');
}
