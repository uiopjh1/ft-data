// فحص لمرة واحدة: أي مواقع فيها أسماء لاعبين بالعربي ونقدر نقرأها بأدب (حالة الصفحة، robots.txt، وجود حروف عربية)
import fs from 'node:fs';
const UA = 'Mozilla/5.0 (compatible; FT-football-app/1.0; names check)';
const urls = (process.env.URLS || fs.readFileSync('ar-sources-urls.txt', 'utf8')).split('\n').map((s) => s.trim()).filter((s) => s && !s.startsWith('#'));
const out = [];
const robotsSeen = {};
for (const u of urls) {
  const row = { u };
  try {
    const host = new URL(u).origin;
    if (!(host in robotsSeen)) {
      try {
        const r = await fetch(host + '/robots.txt', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
        const t = r.ok ? await r.text() : '';
        robotsSeen[host] = r.status + ' ' + t.split('\n').filter((l) => /^(user-agent|disallow|allow|crawl-delay)/i.test(l.trim())).slice(0, 25).join(' ; ').slice(0, 900);
      } catch (e) {
        robotsSeen[host] = 'err ' + String(e).slice(0, 80);
      }
    }
    const r = await fetch(u, { headers: { 'User-Agent': UA, 'Accept-Language': 'ar' }, redirect: 'follow', signal: AbortSignal.timeout(25000) });
    const t = await r.text();
    row.status = r.status;
    row.final = r.url;
    row.type = r.headers.get('content-type');
    row.len = t.length;
    const ar = t.match(/[ء-ي]{2,}(?: [ء-ي]{2,}){1,3}/g) || [];
    row.arCount = ar.length;
    row.arSample = [...new Set(ar)].slice(0, 25).join(' | ');
    row.head = t.slice(0, 300).replace(/\s+/g, ' ');
    const hrefs = [...t.matchAll(/(?:href=|\"url\":)\"([^\"]{3,200})\"/g)].map((m) => m[1]);
    row.links = [...new Set(hrefs.filter((h) => /player|team|club|squad|roster|lineup|لاعب|اندية|فرق|profile|person/i.test(h)))].slice(0, 200);
  } catch (e) {
    row.err = String(e).slice(0, 150);
  }
  out.push(row);
  console.log(JSON.stringify(row).slice(0, 1500));
  await new Promise((s) => setTimeout(s, 1500));
}
fs.writeFileSync('ar_sources_probe.json', JSON.stringify({ when: new Date().toISOString(), robots: robotsSeen, out }, null, 1));
console.log(JSON.stringify(robotsSeen, null, 1));
