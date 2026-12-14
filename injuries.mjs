// إصابات وإيقافات الدوري السعودي: تُجلب كل بضع ساعات من صفحات الأندية (بيانات منظمة JSON-LD) وتُحفظ في inj.json
import fs from 'fs';
const SLUGS = ['al-hilal','al-nassr','al-ittihad','al-ahli','al-qadsiah','al-ettifaq','al-shabab','al-taawoun','al-fateh','al-fayha','al-khaleej','al-kholood','al-riyadh','neom-sc','al-hazm','al-hazem','abha','al-faisaly','al-diriyah','diriyah','al-okhdood','al-akhdoud','al-wehda','damac-fc','al-najma','al-orobah','al-raed'];
const H = { 'user-agent': 'Mozilla/5.0 (compatible; FTBot/1.0)', 'accept-language': 'en' };
const out = { _ts: Date.now(), teams: {}, failed: {} };
for (const slug of SLUGS) {
  try {
    const r = await fetch(`https://www.sportsdunia.com/football-teams/${slug}-injuries`, { headers: H });
    if (!r.ok) { out.failed[slug] = r.status; continue; }
    const h = await r.text();
    const blocks = [...h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    let feed = null;
    for (const b of blocks) { try { const j = JSON.parse(b); if (j && j['@type'] === 'DataFeed') { feed = j; break; } } catch (e) { /* التالي */ } }
    if (!feed) { out.failed[slug] = 'nofeed'; continue; }
    const items = [];
    let team = '';
    (feed.dataFeedElement || []).forEach((e) => {
      const pr = {};
      (e.additionalProperty || []).forEach((x) => { pr[x.name] = x.value; });
      if (pr.affectedAthleteTeam) team = pr.affectedAthleteTeam;
      if (String(e.status || '') !== 'Active') return;
      items.push({ p: pr.affectedAthleteName || '', type: e.name || '', from: pr.startDate || '', to: pr.endDate || '', games: pr.gamesMissed == null ? null : pr.gamesMissed });
    });
    out.teams[slug] = { name: ({ 'al-hazm': 'Al Hazem' })[slug] || team || slug, mod: feed.dateModified || '', items };
  } catch (e) { out.failed[slug] = String(e && e.message || e).slice(0, 60); }
  await new Promise((r) => setTimeout(r, 400));
}
fs.writeFileSync('inj.json', JSON.stringify(out));
console.log(Object.keys(out.teams).length, 'ok', JSON.stringify(out.failed));
