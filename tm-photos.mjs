// تجربة صور Transfermarkt للاعبين المنتقلين. نحتفظ بنسخة FotMob في photo_overrides_fotmob.json للمقارنة.
import fs from 'fs';
const H = { 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15', accept: 'text/html,application/json,image/*' };
const nz = (s) => { let t = String(s || '').toLowerCase(); try { t = t.normalize('NFD').replace(/[̀-ͯ]/g, ''); } catch (e) {} return t.replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim(); };
const STOP = new Set(['al', 'fc', 'sc', 'fk', 'club', 'the', 'cf', 'ac', 'as', 'ss', 'afc', 'united', 'city']);
const tk = (s) => nz(s).split(' ').filter((x) => x && !STOP.has(x));
const WANT = process.env.WANT ? JSON.parse(process.env.WANT) : [
  { slug: 'ezri-konsa', en: 'Ezri Konsa', teamEn: 'Arsenal' },
  { slug: 'marc-guehi', en: 'Marc Guehi', teamEn: 'Manchester City' },
  { slug: 'alexander-isak', en: 'Alexander Isak', teamEn: 'Liverpool' },
  { slug: 'bruno-guimaraes', en: 'Bruno Guimaraes', teamEn: 'Arsenal' },
];
const rep = { at: new Date().toISOString(), results: [] };
async function get(u, bin) { const r = await fetch(u, { headers: H }); if (!r.ok) throw new Error(u.slice(0, 80) + ' ' + r.status); return r; }
if (fs.existsSync('photo_overrides.json') && !fs.existsSync('photo_overrides_fotmob.json')) fs.copyFileSync('photo_overrides.json', 'photo_overrides_fotmob.json');
const ov = fs.existsSync('photo_overrides.json') ? JSON.parse(fs.readFileSync('photo_overrides.json', 'utf8')) : { photos: {} };
if (!ov.photos) ov.photos = {};
for (const p of WANT) {
  const r = { slug: p.slug };
  try {
    const html = await (await get('https://www.transfermarkt.com/schnellsuche/ergebnis/schnellsuche?query=' + encodeURIComponent(p.en))).text();
    r.htmlLen = html.length;
    const rows = html.split(/<tr class="(?:odd|even)"/).slice(1);
    const pt = new Set(tk(p.en));
    const tt = tk(p.teamEn);
    let best = null;
    const seen = [];
    for (const row of rows) {
      const idm = /\/profil\/spieler\/(\d+)/.exec(row);
      const pm = /(https:\/\/img\.a\.transfermarkt\.technology\/portrait\/[a-z]+\/[^"?\s]+)/.exec(row);
      if (!idm || !pm) continue;
      const nameM = /title="([^"]+)"[^>]*href="\/[^"]*\/profil\/spieler/.exec(row) || /<a[^>]*title="([^"]+)"[^>]*>/.exec(row);
      const blob = nz(row.replace(/<[^>]*>/g, ' ') + ' ' + (row.match(/title="[^"]*"/g) || []).join(' '));
      const nameHit = [...pt].filter((x) => blob.includes(x)).length >= Math.min(2, pt.size);
      const teamHit = tt.some((x) => blob.includes(x));
      seen.push(idm[1] + ':' + (nameM ? nameM[1] : '?') + ':' + (nameHit ? 'N' : '-') + (teamHit ? 'T' : '-'));
      if (nameHit && teamHit && !best) best = { id: idm[1], portrait: pm[1] };
    }
    r.seen = seen.slice(0, 6);
    if (!best) { r.status = 'nomatch'; rep.results.push(r); continue; }
    const sizes = ['header', 'big', 'medium'];
    let url = null, bytes = 0;
    for (const sz of sizes) {
      const u = best.portrait.replace(/\/portrait\/[a-z]+\//, '/portrait/' + sz + '/');
      try { const b = Buffer.from(await (await get(u)).arrayBuffer()); if (b.length > 4000) { url = u; bytes = b.length; break; } } catch (e) { /* التالي */ }
    }
    r.id = best.id; r.bytes = bytes;
    if (!url) { r.status = 'noimg'; rep.results.push(r); continue; }
    ov.photos[p.slug] = url; r.status = 'ok'; r.url = url;
  } catch (e) { r.status = 'err ' + String(e.message).slice(0, 100); }
  rep.results.push(r);
}
fs.writeFileSync('photo_overrides.json', JSON.stringify(ov, null, 1));
fs.writeFileSync('tm_report.json', JSON.stringify(rep, null, 1));
console.log(JSON.stringify(rep, null, 1));
