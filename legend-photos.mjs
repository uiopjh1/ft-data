// يجهّز صور لاعبي أسئلة الترتيب (ومنهم المعتزلون) مسبقًا: يجرّب FotMob ثم Sofascore ثم ويكيبيديا،
// يتأكد أن الصورة تُحمَّل فعلًا، ويكتب النتيجة في legend_photos.json مع تقرير بكل مصدر جُرِّب.
// يُشغَّل على خوادم GitHub. التطبيق يقرأ legend_photos.json فقط ولا يبحث أثناء اللعب.
import fs from 'fs';
const H = { 'user-agent': 'Mozilla/5.0 (FTapp/1.0; github uiopjh1)', accept: 'application/json' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nz = (s) => { let t = String(s || '').toLowerCase(); try { t = t.normalize('NFD').replace(/[̀-ͯ]/g, ''); } catch (e) {} return t.replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim(); };
const tk = (s) => nz(s).split(' ').filter(Boolean);
const ONLY = process.env.ONLY ? JSON.parse(process.env.ONLY) : null;
const PLAYERS = JSON.parse(fs.readFileSync('legend_players.json', 'utf8')).filter((p) => !ONLY || ONLY.includes(p.en));
let WHY = '';
const out = fs.existsSync('legend_photos.json') ? JSON.parse(fs.readFileSync('legend_photos.json', 'utf8')) : { photos: {} };
if (!out.photos) out.photos = {};
const rep = { at: new Date().toISOString(), results: [] };

async function get(u, asJson) {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(u, { headers: H });
      if (r.ok) return asJson ? await r.json() : r;
      if (r.status === 404 || r.status === 400 || r.status === 403) return null;
    } catch (e) { /* retry */ }
    await sleep(1200 * (i + 1));
  }
  return null;
}
async function imgOk(url) {
  const r = await get(url, false);
  if (!r) return null;
  const ct = r.headers.get('content-type') || '';
  if (!/image/.test(ct)) return null;
  const n = (await r.arrayBuffer()).byteLength;
  return n > 3000 ? n : null;
}
// الاسم يطابق إذا ظهر آخر اسم (واسم أول إن وُجد) في الاسم المرشح
function nameHit(want, got, alts) {
  const g = tk(got).sort().join(' ');
  return [want, ...(alts || [])].some((x) => tk(x).sort().join(' ') === g);
}
const SRC = {
  async fotmob(p) {
    const j = await get('https://apigw.fotmob.com/searchapi/suggest?term=' + encodeURIComponent(p.en) + '&lang=en', true);
    const opts = [];
    for (const g of (j && j.squadMemberSuggest) || []) for (const o of g.options || []) opts.push(o);
    for (const o of opts) {
      const [nm, id] = String(o.text || '').split('|');
      if (!id || !nameHit(p.en, nm, p.alt)) continue;
      const url = 'https://images.fotmob.com/image_resources/playerimages/' + id + '.png';
      const n = await imgOk(url);
      if (n) return { url, id, name: nm, bytes: n };
    }
    return null;
  },
  async sofascore(p) {
    const j = await get('https://api.sofascore.com/api/v1/search/players?q=' + encodeURIComponent(p.en), true)
      || await get('https://api.sofascore.app/api/v1/search/players?q=' + encodeURIComponent(p.en), true);
    const rs = (j && (j.results || [])).map((x) => x.entity || x).filter((x) => x && x.id);
    for (const e of rs) {
      if (!nameHit(p.en, e.name, p.alt)) continue;
      const url = 'https://api.sofascore.app/api/v1/player/' + e.id + '/image';
      const n = await imgOk(url);
      if (n) return { url, id: e.id, name: e.name, bytes: n };
    }
    return null;
  },
  async wikipedia(p) {
    const title = p.wiki || p.en;
    const j = await get('https://en.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(title.replace(/ /g, '_')), true);
    if (!j) { WHY = 'summary فارغ'; return null; }
    if (j.type === 'disambiguation') { WHY = 'صفحة توضيحية'; return null; }
    const blob = nz((j.description || '') + ' ' + (j.extract || '').slice(0, 300));
    if (!/football|soccer|footballer/.test(blob)) { WHY = 'الوصف ليس لاعب كرة: ' + blob.slice(0, 60); return null; }
    if (!nameHit(p.en, j.title || '', p.alt)) { WHY = 'العنوان لا يطابق: ' + j.title; return null; }
    const url = j.thumbnail && j.thumbnail.source;
    if (!url) { WHY = 'لا صورة'; return null; }
    for (const u of [url, (j.originalimage && j.originalimage.source) || '']) {
      if (!u) continue;
      const n = await imgOk(u);
      if (n) return { url: u, name: j.title, bytes: n, license: 'ويكيبيديا / ويكيميديا كومنز: تُراجَع الرخصة' };
    }
    return null;
  },
};
for (const p of PLAYERS) {
  const r = { en: p.en, ar: p.ar, tried: {} };
  let pick = null;
  for (const k of ['fotmob', 'sofascore', 'wikipedia']) {
    if ((p.skip || []).includes(k)) continue;
    WHY = '';
    try { const x = await SRC[k](p); r.tried[k] = x ? { ok: true, name: x.name, bytes: x.bytes } : { ok: false, why: WHY }; if (x && !pick) pick = { src: k, ...x }; } catch (e) { r.tried[k] = { ok: false, err: String(e.message || e).slice(0, 80) }; }
    await sleep(300);
  }
  if (pick) { try { const rr = await get(pick.url, false); const b = Buffer.from(await rr.arrayBuffer()); fs.mkdirSync('legend_photos', { recursive: true }); const f = 'legend_photos/' + nz(p.en).replace(/ /g, '-') + '.' + (/jpe?g/.test(rr.headers.get('content-type') || '') ? 'jpg' : 'png'); fs.writeFileSync(f, b); pick.file = f; } catch (e) { /* بدون ملف */ } }
  if (!pick) delete out.photos[p.en];
  if (pick) out.photos[p.en] = { ar: p.ar, src: pick.src, url: pick.url, file: pick.file, name: pick.name, ...(pick.license ? { license: pick.license } : {}) };
  r.picked = pick ? pick.src : null;
  rep.results.push(r);
}
rep.found = rep.results.filter((x) => x.picked).length;
rep.missing = rep.results.filter((x) => !x.picked).map((x) => x.en);
if (ONLY) { const prev = fs.existsSync('legend_photos_report.json') ? JSON.parse(fs.readFileSync('legend_photos_report.json', 'utf8')) : { results: [] }; const keep = prev.results.filter((x) => !ONLY.includes(x.en)); rep.results = [...keep, ...rep.results]; rep.found = rep.results.filter((x) => x.picked).length; rep.missing = rep.results.filter((x) => !x.picked).map((x) => x.en); }
out.asOf = rep.at.slice(0, 10);
fs.writeFileSync('legend_photos.json', JSON.stringify(out, null, 1));
fs.writeFileSync('legend_photos_report.json', JSON.stringify(rep, null, 1));
console.log('found', rep.found, '/', PLAYERS.length, 'missing:', rep.missing.join(', '));
