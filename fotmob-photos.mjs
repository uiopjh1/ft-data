// تجربة صور FotMob للاعبين الذين انتقلوا (صورة الرابطة عليها قميص النادي السابق).
// يبحث عن اللاعب في FotMob، يتأكد أن الصورة موجودة، ثم يكتبها في photo_overrides.json (تظهر لكل المستخدمين).
import fs from 'fs';
const H = { 'user-agent': 'Mozilla/5.0', accept: 'application/json' };
const nz = (s) => { let t = String(s || '').toLowerCase(); try { t = t.normalize('NFD').replace(/[̀-ͯ]/g, ''); } catch (e) {} return t.replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim(); };
const STOP = new Set(['al', 'fc', 'sc', 'fk', 'club', 'the', 'cf', 'ac', 'as', 'ss', 'afc']);
const tk = (s) => nz(s).split(' ').filter((x) => x && !STOP.has(x));
const WANT = process.env.WANT ? JSON.parse(process.env.WANT) : [
  { slug: 'ezri-konsa', en: 'Ezri Konsa', teamEn: 'Arsenal' },
  { slug: 'marc-guehi', en: 'Marc Guehi', teamEn: 'Manchester City' },
  { slug: 'alexander-isak', en: 'Alexander Isak', teamEn: 'Liverpool' },
];
const rep = { at: new Date().toISOString(), results: [] };
async function get(u) { const r = await fetch(u, { headers: H }); if (!r.ok) throw new Error(u.slice(0, 70) + ' ' + r.status); return r; }
const ov = fs.existsSync('photo_overrides.json') ? JSON.parse(fs.readFileSync('photo_overrides.json', 'utf8')) : { photos: {} };
if (!ov.photos) ov.photos = {};
for (const p of WANT) {
  const r = { slug: p.slug };
  try {
    const j = await (await get('https://apigw.fotmob.com/searchapi/suggest?term=' + encodeURIComponent(p.en) + '&lang=en')).json();
    const opts = [];
    for (const g of (j.squadMemberSuggest || [])) for (const o of (g.options || [])) opts.push(o);
    r.n = opts.length;
    r.top = opts.slice(0, 3).map((o) => JSON.stringify(o).slice(0, 300));
    const pt = new Set(tk(p.en));
    const tt = tk(p.teamEn);
    let best = null;
    for (const o of opts) {
      const [nm, id] = String(o.text || '').split('|');
      if (!id) continue;
      const nt = tk(nm);
      const hit = nt.length && nt.filter((x) => pt.has(x)).length >= Math.min(2, nt.length);
      const blob = nz(JSON.stringify(o.payload || o));
      const teamHit = tt.some((x) => blob.includes(x));
      if (hit && teamHit) { best = { id, nm }; break; }
    }
    if (!best) { r.status = 'nomatch'; rep.results.push(r); continue; }
    const url = 'https://images.fotmob.com/image_resources/playerimages/' + best.id + '.png';
    const img = await get(url);
    const buf = Buffer.from(await img.arrayBuffer());
    r.id = best.id; r.name = best.nm; r.bytes = buf.length;
    if (buf.length < 4000) { r.status = 'tiny'; rep.results.push(r); continue; }
    ov.photos[p.slug] = url;
    r.status = 'ok'; r.url = url;
  } catch (e) { r.status = 'err ' + String(e.message).slice(0, 100); }
  rep.results.push(r);
}
fs.writeFileSync('photo_overrides.json', JSON.stringify(ov, null, 1));
fs.writeFileSync('fotmob_report.json', JSON.stringify(rep, null, 1));
console.log(JSON.stringify(rep, null, 1));
