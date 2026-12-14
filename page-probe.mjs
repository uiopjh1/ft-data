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
    const links = [...new Set([...t.matchAll(/href=["']([^"'#]{3,200})["']/g)].map((m) => m[1]))].filter((h) => !/\.(css|js|png|jpg|svg|ico|woff2?)(\?|$)/i.test(h)).slice(0, 250);
    const isJson = /json|xml/.test(r.headers.get('content-type') || '') || /^\s*[\[{<]\?*x?/.test(t.slice(0, 5)) && !/<html/i.test(t.slice(0, 500));
    const text = isJson ? t.slice(0, 6000) : t.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 4000);
    const scripts = isJson ? '' : [...t.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]).filter((x) => /name/i.test(x) && x.length > 200).map((x) => x.slice(0, 2500)).slice(0, 3).join('\n---\n');
    const wins = []; for (const key of ['id="nav-squad"', 'squad', 'Squad and Manager', '/player/']) { let k = 0, at = -1; while ((at = t.indexOf(key, at + 1)) >= 0 && k < 4) { k++; wins.push(key + ' @' + at + ': ' + t.slice(Math.max(0, at - 300), at + 2500).replace(/\s+/g, ' ')); } } const win = [...t.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]).filter((x) => /squad/i.test(x)).map((x) => { const i = x.search(/squad/i); return x.slice(Math.max(0, i - 1500), i + 3500); }).join('\n=====\n').slice(0, 20000) + '\nJSFILES: ' + [...t.matchAll(/<script[^>]+src=["']([^"']+)/g)].map((m) => m[1]).join(' '); fs.appendFileSync('probe_summary.txt', `\nWIN: ${win}\n`);
    const ctx = [...t.matchAll(/.{0,300}(?:player|squad).{0,300}/gi)].map((m) => m[0].replace(/\s+/g, ' ')).slice(0, 6).join('\n~~ ');
    const ttl = (t.match(/<title>([\s\S]*?)<\/title>/) || [])[1]; const h1 = [...t.matchAll(/<h[1-3][^>]*>([\s\S]{0,200}?)<\/h[1-3]>/g)].map((m) => m[1].replace(/<[^>]+>/g, '').trim()).slice(0, 15).join(' | ');
    fs.appendFileSync('probe_summary.txt', `TITLE: ${ttl}\nH: ${h1}\nCTX: ${ctx}\n`);
    fs.appendFileSync('probe_summary.txt', `\n\n######## ${i} ${u}\n${r.status} ${r.url} ${r.headers.get('content-type')} len=${t.length}\nLINKS: ${links.join(' ')}\nTEXT: ${text}\nSCRIPTS: ${scripts}\n`);
    console.log(i, r.status, u, t.length);
  } catch (e) { console.log(i, 'ERR', u, String(e).slice(0, 100)); }
  await new Promise((s) => setTimeout(s, 2000));
}
