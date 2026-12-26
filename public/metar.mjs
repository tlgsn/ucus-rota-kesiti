// METAR / TAF kodlarını Türkçe açıklar. Tanınmayan kod tahmin edilmez: t = null döner.
const AY = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'], two = n => String(n).padStart(2, '0'), int = n => n.toLocaleString('tr-TR');
// Mesajda ay yoktur; gözlem saatine en yakın olan ay alınır. Sonuç Türkiye saatidir (UTC+3).
function when(d, h, m, ref) {
  const r = new Date(ref), all = [-1, 0, 1].map(k => new Date(Date.UTC(r.getUTCFullYear(), r.getUTCMonth() + k, d, h, m))).filter((x, i) => new Date(x - h * 3600e3 - m * 60e3).getUTCDate() === +d);
  const t = all.sort((a, b) => Math.abs(a - ref) - Math.abs(b - ref))[0];
  if (!t || h > 24 || m > 59) return null;
  const y = new Date(+t + 3 * 3600e3);
  return { at: +t, gun: `${y.getUTCDate()} ${AY[y.getUTCMonth()]}`, saat: `${two(y.getUTCHours())}:${two(y.getUTCMinutes())}` };
}
function period(s, ref) {
  const m = /^(\d\d)(\d\d)\/(\d\d)(\d\d)$/.exec(s), a = m && when(m[1], +m[2], 0, ref), b = m && when(m[3], +m[4], 0, ref);
  return a && b ? `${a.gun} ${a.saat} – ${a.gun === b.gun ? '' : b.gun + ' '}${b.saat}` : null;
}

const YON = ['kuzey', 'kuzeydoğu', 'doğu', 'güneydoğu', 'güney', 'güneybatı', 'batı', 'kuzeybatı'];
const BIRIM = { KT: 'kt', MPS: 'm/sn', KMH: 'km/sa' };
const speed = (p, n, u) => `${+n} ${BIRIM[u]}${p ? "'dan fazla" : ''}`;
function wind(c) {
  const m = /^(\d{3}|VRB|\/\/\/)(P?)(\d\d\d?|\/\/)(?:G(P?)(\d\d\d?))?(KT|MPS|KMH)$/.exec(c);
  if (!m) return null;
  if (m[1] === '///' || m[3] === '//') return 'Rüzgar ölçülemedi';
  if (+m[1] > 360) return null;
  if (m[1] === '000' && +m[3] === 0) return 'Rüzgar sakin';
  return `Rüzgar ${m[1] === 'VRB' ? 'değişken yönden' : `${m[1]}° yönünden (${YON[Math.round(m[1] / 45) % 8]})`} ${speed(m[2], m[3], m[6])}${m[5] ? `, hamle ${speed(m[4], m[5], m[6])}` : ''}`;
}

const YAGIS = { RA: 'yağmur', DZ: 'çisenti', SN: 'kar', SG: 'kar taneleri', PL: 'buz paletleri', GR: 'dolu', GS: 'küçük dolu veya kar paletleri', IC: 'buz kristalleri', UP: 'türü belirlenemeyen yağış' };
const OLAY = { BR: 'pus', FG: 'sis', FU: 'duman', VA: 'volkanik kül', DU: 'yaygın toz', SA: 'kum', HZ: 'kuru pus', PO: 'toz veya kum hortumu', SQ: 'ani kuvvetli rüzgar (bora)', FC: 'huni bulutu (hortum)', SS: 'kum fırtınası', DS: 'toz fırtınası' };
const SIFAT = { MI: 'yere yakın, sığ', BC: 'parça parça', PR: 'meydanın bir kısmında', DR: 'yerde sürüklenen', BL: 'savrulan', SH: 'sağanak', FZ: 'donan' };
function weather(c) {
  const m = /^(RE)?(\+|-|VC)?(MI|BC|PR|DR|BL|SH|TS|FZ)?((?:RA|DZ|SN|SG|PL|GR|GS|IC|UP)*)(BR|FG|FU|VA|DU|SA|HZ|PO|SQ|FC|SS|DS)?$/.exec(c);
  if (!m || !(m[4] || m[5] || m[3] === 'TS' || m[3] === 'SH')) return null;
  const [, re, k, sifat, yagis, olay] = m, now = !re && k !== 'VC';
  const guc = k === '-' ? 'hafif ' : k === '+' ? 'kuvvetli ' : yagis && now ? 'orta şiddette ' : '';
  const ad = yagis ? yagis.match(/../g).map(x => YAGIS[x]).join(' ve ') : '';
  let t;
  if (sifat === 'TS') t = yagis ? `oraj, ${guc}${ad}` : now ? 'oraj, yağış yok' : 'oraj';
  else if (yagis) t = `${guc}${sifat ? SIFAT[sifat] + ' ' : ''}${ad}`;
  else if (olay) t = c === '+FC' ? 'hortum (yere veya suya inmiş)' : `${guc}${sifat ? SIFAT[sifat] + ' ' : ''}${OLAY[olay]}${c === 'FG' ? " (görüş 1 km'den az)" : c === 'BR' ? ' (görüş 1–5 km)' : ''}`;
  else t = 'sağanak yağış';
  if (yagis && olay) t += ` ve ${OLAY[olay]}`;
  if (k === 'VC') t = `meydanın yakınında (yaklaşık 8–16 km) ${t}`;
  if (re) t = `az önce ${t} vardı; bitti veya hafifledi`;
  return t[0].toLocaleUpperCase('tr') + t.slice(1);
}

const ORAN = { FEW: 'Az bulut (1–2/8)', SCT: 'Dağınık bulut (3–4/8)', BKN: 'Parçalı bulut (5–7/8)', OVC: 'Gökyüzü kapalı (8/8)' };
const CB = { CB: ', kümülonimbüs (oraj bulutu)', TCU: ', yüksek gelişen kümülüs', '///': ', cinsi ölçülemedi' };
const base = h => h === '///' ? 'yüksekliği ölçülemedi' : +h === 0 ? "tabanı meydandan 100 ft'ten alçak" : `tabanı meydandan ${int(h * 100)} ft yukarıda`;
function cloud(c) {
  let m = /^(FEW|SCT|BKN|OVC)(\d{3}|\/\/\/)(CB|TCU|\/\/\/)?$/.exec(c);
  if (m) return `${ORAN[m[1]]}, ${base(m[2])}${CB[m[3]] ?? ''}`;
  if (m = /^VV(\d{3}|\/\/\/)$/.exec(c)) return m[1] === '///' ? 'Gökyüzü görünmüyor, dikey görüş ölçülemedi' : `Gökyüzü görünmüyor, dikey görüş ${+m[1] ? int(m[1] * 100) + ' ft' : "100 ft'ten az"}`;
  if (m = /^\/{6}(CB|TCU|\/\/\/)?$/.exec(c)) return `Bulut miktarı ve yüksekliği ölçülemedi${m[1] === 'CB' || m[1] === 'TCU' ? CB[m[1]] : ''}`;
  return null;
}

const KM = m => m >= 5000 && m % 1000 === 0 ? `${m / 1000} km` : `${int(m)} m`;
const PUSULA = { N: 'kuzeyde', NE: 'kuzeydoğuda', E: 'doğuda', SE: 'güneydoğuda', S: 'güneyde', SW: 'güneybatıda', W: 'batıda', NW: 'kuzeybatıda' };
function visibility(c) {
  let m = /^(\d{4})(NDV|N|NE|E|SE|S|SW|W|NW)?$/.exec(c);
  if (m) return `Görüş ${PUSULA[m[2]] ? PUSULA[m[2]] + ' ' : ''}${m[1] === '9999' ? '10 km veya daha fazla' : m[1] === '0000' ? "50 m'den az" : KM(+m[1])}`;
  if (m = /^([PM]?)((?:\d+ )?\d+(?:\/\d+)?)SM$/.exec(c)) return `Görüş ${m[2]} mil${m[1] === 'P' ? "den fazla" : m[1] === 'M' ? 'den az' : ''}`;
  return null;
}

const pist = s => s === '88' ? 'Bütün pistler' : s === '99' ? 'Pist (önceki rapor yineleniyor)' : `Pist ${s}`;
const TORTU = ['temiz ve kuru', 'nemli', 'ıslak veya su birikintili', 'kırağı veya don kaplı', 'kuru kar', 'ıslak kar', 'sulu kar (slush)', 'buz', 'sıkışmış kar', 'donmuş tekerlek izleri'];
const ALAN = { 1: "%10'dan az", 2: '%11–25', 5: '%26–50', 9: '%51–100' }, DERIN = { 92: '10 cm', 93: '15 cm', 94: '20 cm', 95: '25 cm', 96: '30 cm', 97: '35 cm', 98: '40 cm veya fazla' };
const FREN = { 91: 'kötü', 92: 'orta–kötü', 93: 'orta', 94: 'orta–iyi', 95: 'iyi' };
function runway(c) {
  let m = /^R(\d\d[LCR]?)\/([PM]?)(\d{4})(?:V([PM]?)(\d{4}))?(FT)?\/?([UDN])?$/.exec(c);
  const uz = (p, n, ft) => `${int(+n)} ${ft ? 'ft' : 'm'}${p === 'P' ? "'den fazla" : p === 'M' ? "'den az" : ''}`;
  if (m) return `Pist ${m[1]} görüş mesafesi ${uz(m[2], m[3], m[6])}${m[5] ? ` ile ${uz(m[4], m[5], m[6])} arasında` : ''}${{ U: ', artıyor', D: ', azalıyor', N: ', değişmiyor' }[m[7]] ?? ''}`;
  if (m = /^R(\d\d[LCR]?)\/\/\/\/\/$/.exec(c)) return `Pist ${m[1]} görüş mesafesi ölçülemedi`;
  if (m = /^R(\d\d[LCR]?)\/CLRD(?:\d\d|\/\/)$/.exec(c)) return `${pist(m[1])}: pist temizlendi`;
  if (/^R\/SNOCLO$/.test(c)) return 'Meydan kar nedeniyle kapalı';
  if (m = /^R(\d\d[LCR]?)\/(\d|\/)([1259]|\/)(\d\d|\/\/)(\d\d|\/\/)$/.exec(c)) {
    const [, r, t, a, d, f] = m, out = [t === '/' ? 'yüzey durumu bildirilmedi' : TORTU[t]];
    if (a !== '/') out.push(`pistin ${ALAN[a]}'i kaplı`.replace("az'i", 'azı').replace(/(\d)'i/, '$1 kadarı'));
    if (d !== '//') { if (d === '91') return null; out.push(d === '99' ? 'pist kullanım dışı' : d === '00' ? "kalınlık 1 mm'den az" : `kalınlık ${DERIN[d] ?? +d + ' mm'}`); }
    if (f !== '//') { if (f > 95 && f < 99) return null; out.push(f === '99' ? 'frenleme ölçümü güvenilmez' : FREN[f] ? `frenleme ${FREN[f]}` : `sürtünme katsayısı 0,${f}`); }
    return `${pist(r)}: ${out.join(', ')}`;
  }
  return null;
}

const DERECE = s => `${s[0] === 'M' ? '-' : ''}${+s.replace('M', '')}°C`;
const CINS = { CI: 'sirrus', CC: 'sirrokümülüs', CS: 'sirrostratüs', AC: 'altokümülüs', AS: 'altostratüs', NS: 'nimbostratüs', SC: 'stratokümülüs', ST: 'stratüs', CU: 'kümülüs', CB: 'kümülonimbüs (oraj bulutu)', TCU: 'yüksek gelişen kümülüs' };
const SABIT = {
  METAR: 'Meydanın olağan hava gözlemi', SPECI: 'Hava belirgin değiştiği için yapılan özel gözlem', TAF: 'Meydan hava tahmini',
  AUTO: 'Gözlemi otomatik istasyon yaptı', COR: 'Düzeltilmiş mesaj', AMD: 'Güncellenmiş tahmin', NIL: 'Mesaj yok', CNL: 'Tahmin iptal edildi',
  CAVOK: 'Görüş 10 km veya fazla; 5.000 ft altında (veya en yüksek sektör emniyet irtifasının altında) bulut yok, oraj bulutu ve önemli hava olayı yok',
  NSC: 'Uçuş için önemli bulut yok', NCD: 'Otomatik istasyon bulut algılamadı', SKC: 'Gökyüzü açık', CLR: 'Bulut algılanmadı', NSW: 'Önemli hava olayı sona eriyor',
  NOSIG: 'Önümüzdeki 2 saatte önemli değişiklik beklenmiyor', '//': 'Hava olayı ölçülemedi', '////': 'Görüş ölçülemedi', 'Q////': 'Basınç ölçülemedi',
  'WS ALL RWY': 'Bütün pistlerde alçak seviye rüzgar kesmesi (windshear)',
};
function group(c, ref, taf) {
  if (Object.hasOwn(SABIT, c)) return SABIT[c];
  let m, t;
  if (m = /^(\d\d)(\d\d)(\d\d)Z$/.exec(c)) return (t = when(m[1], +m[2], +m[3], ref)) && `${taf ? 'Yayım' : 'Gözlem'} zamanı: ${t.gun} ${t.saat}`;
  if (/^\d{4}\/\d{4}$/.test(c)) return (t = period(c, ref)) && `Geçerlilik: ${t}`;
  if (m = /^(?:PROB(\d\d) ?)?(TEMPO|BECMG)?(?: ?(\d{4}\/\d{4}))?$/.exec(c)) {
    const p = m[3] ? period(m[3], ref) : 'Önümüzdeki 2 saat içinde';
    return p && `${p}${m[3] ? ' arasında' : ''}${m[1] ? ` %${+m[1]} olasılıkla` : ''}${m[2] === 'TEMPO' ? ' geçici olarak' : m[2] ? ' değişip şöyle kalacak' : ''}:`;
  }
  if (m = /^FM(\d\d)(\d\d)(\d\d)$/.exec(c)) return (t = when(m[1], +m[2], +m[3], ref)) && `${t.gun} ${t.saat} itibarıyla:`;
  if (m = /^(FM|TL|AT)(\d\d)(\d\d)$/.exec(c)) return +m[2] > 24 || +m[3] > 59 ? null : `${{ FM: 'Başlangıç', TL: 'Bitiş', AT: 'Değişim' }[m[1]]} saati: ${two((+m[2] + 3) % 24)}:${m[3]}`;
  if (m = /^(\d{3})V(\d{3})$/.exec(c)) return `Rüzgar yönü ${m[1]}° ile ${m[2]}° arasında değişiyor`;
  if (m = /^(M?\d\d|\/\/)\/(M?\d\d|\/\/)$/.exec(c)) return `Sıcaklık ${m[1] === '//' ? 'ölçülemedi' : DERECE(m[1])}, çiğ noktası ${m[2] === '//' ? 'ölçülemedi' : DERECE(m[2])}`;
  if (m = /^Q(\d{4})$/.exec(c)) return `Basınç (QNH) ${+m[1]} hPa`;
  if (m = /^A(\d\d)(\d\d)$/.exec(c)) return `Basınç (QNH) ${m[1]},${m[2]} inHg (${Math.floor(`${m[1]}.${m[2]}` * 33.8639)} hPa)`;
  if (m = /^T([XN])(M?\d\d)\/(\d\d)(\d\d)Z$/.exec(c)) return (t = when(m[3], +m[4], 0, ref)) && `En ${m[1] === 'X' ? 'yüksek' : 'düşük'} sıcaklık ${DERECE(m[2])}, ${t.gun} ${t.saat}`;
  if (m = /^WS R(?:WY)?(\d\d[LCR]?)$/.exec(c)) return `Pist ${m[1]} için alçak seviye rüzgar kesmesi (windshear)`;
  if (m = /^WS(\d{3})\/(\d{5,6}(?:G\d\d)?KT)$/.exec(c)) return (t = wind(m[2])) && `${int(m[1] * 100)} ft'te rüzgar kesmesi (windshear). ${t}`;
  return wind(c) ?? visibility(c) ?? cloud(c) ?? runway(c) ?? weather(c);
}
function remark(c) {
  let m;
  if (m = /^RWY(\d\d[LCR]?)$/.exec(c)) return `Pist ${m[1]} için:`;
  if ((m = /^([1-8])(TCU|C[ICSUB]|A[CS]|NS|S[CT])(\d{3})$/.exec(c)) && CINS[m[2]]) return `${m[1]}/8 ${CINS[m[2]]}, ${base(m[3])}`;
  return /^\d{3}V\d{3}$/.test(c) ? group(c) : wind(c);
}

// Mesajın ne kadar eski olduğu
export function ago(at, now) {
  const dk = Math.max(0, Math.round((now - at) / 60e3));
  return dk < 120 ? `${dk} dk önce` : dk < 48 * 60 ? `${Math.round(dk / 60)} saat önce` : `${Math.round(dk / 1440)} gün önce`;
}

// → [{k: kod, t: açıklama | null, bas: yeni bölüm mü, at: gözlem veya yayım zamanı (ms)}]
export function decode(text, ref, name) {
  const taf = /^\s*TAF\b/.test(text);
  const s = text.trim().replace(/\s+/g, ' ').replace(/=$/, '').trim();
  // Birlikte okunan kodlar tek satırda kalır.
  const parts = s.match(/PROB\d\d(?: TEMPO)?(?: \d{4}\/\d{4})?(?= |$)|(?:TEMPO|BECMG)(?: \d{4}\/\d{4})?(?= |$)|WS (?:ALL RWY|R(?:WY)?\d\d[LCR]?)(?= |$)|\d+ \d\/\d+SM(?= |$)|\S+/g) ?? [];
  let rmk = false, named = false;
  return parts.map(k => {
    if (k === 'RMK') { rmk = true; return { k, t: 'Ek bilgiler:', bas: true }; }
    if (rmk) return { k, t: remark(k), bas: false };
    if (!named && /^[A-Z]{4}$/.test(k) && !Object.hasOwn(SABIT, k)) { named = true; return { k, t: name ? `${name} meydanı` : 'Meydanın ICAO kodu', bas: false }; }
    const z = /^(\d\d)(\d\d)(\d\d)Z$/.exec(k), at = z && when(z[1], +z[2], +z[3], ref)?.at;
    return { k, t: group(k, ref, taf), bas: /^(PROB|TEMPO|BECMG|FM\d{6})/.test(k), ...(at && { at }) };
  });
}
