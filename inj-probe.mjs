import fs from 'fs';
const r = await fetch('https://www.sportsdunia.com/football-teams/al-qadsiah-injuries', { headers: { 'user-agent': 'Mozilla/5.0 (compatible; FTBot/1.0)', 'accept-language': 'en' } });
const h = await r.text();
const out = { status: r.status, len: h.length, nextData: h.includes('__NEXT_DATA__'), ldjson: (h.match(/application\/ld\+json/g) || []).length };
const i = h.indexOf('Yellow Card Suspension');
out.around = i >= 0 ? h.slice(Math.max(0, i - 1500), i + 1500) : h.slice(0, 2000);
const m = h.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
out.nextSample = m ? m[1].slice(0, 2500) : '';
fs.writeFileSync('inj_probe.json', JSON.stringify(out, null, 1));
