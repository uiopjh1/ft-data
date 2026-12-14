// أسماء لاعبي دوري أدنوك للمحترفين الإماراتي بالعربي والإنجليزي من الموقع الرسمي uaeproleague.ae
// (robots.txt يسمح بالكل، وشروط الاستخدام لا تمنع؛ نطلب صفحات قليلة مع فاصل ثانيتين)
import fs from 'node:fs';
const UA = 'Mozilla/5.0 (compatible; FT-football-app/1.0; names)';
const BASE = 'https://www.uaeproleague.ae';
const wait = (ms) => new Promise((s) => setTimeout(s, ms));
async function get(u, json) {
  await wait(2000);
  const r = await fetch(u, { headers: { 'User-Agent': UA, 'X-Requested-With': 'XMLHttpRequest', Accept: json ? 'application/json, text/javascript, */*' : 'text/html' }, signal: AbortSignal.timeout(30000) });
  const t = await r.text();
  if (!r.ok) throw new Error(r.status + ' ' + u);
  return t;
}
const dec = (s) => String(s || '').replace(/&#0?39;|&#x27;|&apos;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
// يرجع {slug: name} من HTML قائمة الفريق
function players(html) {
  const out = {};
  const re = /<a[^>]+href=["'][^"']*\/player\/([a-z0-9-]+)[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    const inner = m[2];
    const named = inner.match(/class=["'][^"']*(?:name|title)[^"']*["'][^>]*>([\s\S]*?)<\//i);
    const full = inner.match(/class=["'][^"']*fullname[^"']*["'][^>]*>([\s\S]*?)<\//i);
    const nm = dec(full ? full[1] : named ? named[1] : inner);
    const nat = (inner.match(/\/flags\/([A-Z]{2})\.png/) || [])[1] || '';
    const cit = dec((inner.match(/citizen-info[^>]*>([\s\S]*?)<\//) || [])[1]);
    if (nm && (!out[m[1]] || nm.length > out[m[1]].name.length)) out[m[1]] = { name: nm, nat, cit };
  }
  return out;
}
const debug = {};
const clubsHtml = await get(BASE + '/en/clubs');
const slugs = [...new Set([...clubsHtml.matchAll(/\/en\/clubs\/([a-z0-9-]+)["']/g)].map((m) => m[1]))];
console.log('clubs', slugs.join(' '));
const rows = [];
for (const slug of slugs) {
  try {
    const page = await get(`${BASE}/en/clubs/${slug}`);
    const uuid = (page.match(/\/clubs\/([0-9a-f-]{36})\/content\/squad/) || [])[1];
    const clubEn = dec((page.match(/<h[12][^>]*>([\s\S]{1,80}?)<\/h[12]>/) || [])[1]);
    // معرف "الموسم والمسابقة" الحالي للدوري
    let sc = '';
    const seasonJs = (page.match(/season\s*=\s*(\{[\s\S]*?\});/) || [])[1];
    if (seasonJs) {
      try {
        const seas = JSON.parse(seasonJs);
        const cur = seas['19'] || seas[Object.keys(seas).sort((a, b) => b - a)[0]] || [];
        const lg = cur.find((x) => /pro league/i.test(x.name)) || cur[0];
        sc = lg ? lg.id : '';
        if (!debug.season) debug.season = JSON.stringify(cur).slice(0, 600);
      } catch (e) { debug.seasonErr = String(e).slice(0, 100) + ' ' + seasonJs.slice(0, 300); }
    } else if (!debug.noSeason) debug.noSeason = slug;
    if (!uuid) { console.log('no uuid', slug); continue; }
    const q = `?seasonCompetition=${encodeURIComponent(sc)}&person_status_id=`;
    const en = JSON.parse(await get(`${BASE}/en/clubs/${uuid}/content/squad${q}`, true)).squad || '';
    const ar = JSON.parse(await get(`${BASE}/ar/clubs/${uuid}/content/squad${q}`, true)).squad || '';
    if (!debug.sample) debug.sample = en.replace(/\s+/g, ' ').slice(0, 2500) + '\n-----\n' + ar.replace(/\s+/g, ' ').slice(0, 1500);
    const pe = players(en), pa = players(ar);
    const arPage = slug ? '' : '';
    let n = 0;
    for (const [ps, nameEn] of Object.entries(pe)) {
      if (!pa[ps]) continue;
      rows.push({ id: ps, en: nameEn.name, ar: pa[ps].name, nat: nameEn.nat, status: nameEn.cit, club: clubEn || slug, clubSlug: slug });
      n++;
    }
    console.log(slug, uuid, 'sc', sc, 'en', Object.keys(pe).length, 'ar', Object.keys(pa).length, 'pairs', n);
  } catch (e) { console.log('ERR', slug, String(e).slice(0, 150)); }
}
fs.writeFileSync('uae_players.json', JSON.stringify({ updated: new Date().toISOString(), source: 'uaeproleague.ae (official)', players: rows }, null, 1));
console.log('total', rows.length);
