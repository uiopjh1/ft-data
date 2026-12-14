// فحص لمرة واحدة: يحفظ صفحات قليلة (للاطلاع على شكلها فقط، لا ترفع للمستودع)
import fs from 'node:fs';
const UA = 'Mozilla/5.0 (compatible; FT-football-app/1.0; names check)';
const urls = fs.readFileSync('page-probe-urls.txt', 'utf8').split('\n').map((s) => s.trim()).filter((s) => s && !s.startsWith('#'));
fs.mkdirSync('probe-out', { recursive: true });
let i = 0;
for (const u of urls) {
  i++;
  try {
    const r = await fetch(u, { headers: { 'User-Agent': UA, 'Accept-Language': 'ar,en' }, signal: AbortSignal.timeout(30000) });
    const t = await r.text();
    fs.writeFileSync(`probe-out/${String(i).padStart(2, '0')}.txt`, `${u}\n${r.status} ${r.url} ${r.headers.get('content-type')}\n\n` + t);
    console.log(i, r.status, u, t.length);
  } catch (e) { console.log(i, 'ERR', u, String(e).slice(0, 100)); }
  await new Promise((s) => setTimeout(s, 2000));
}
