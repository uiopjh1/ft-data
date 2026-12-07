// صور لاعبي الدوريات الإضافية من FotMob (الدوريات التي ليس لها ملف صور رسمي). تُقرأ كلها من تشكيلات FotMob نفسها،
// فالاسم والنادي والصورة من مصدر واحد (لا خلط بين لاعبين بنفس الاسم). التطبيق يطابق بالاسم + النادي كباقي الدوريات.
import fs from 'fs';
const H = { 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15', accept: 'application/json' };
const slug = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function gj(u, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(u, { headers: H, signal: AbortSignal.timeout(30000) }); if (r.ok) return await r.json(); if (!globalThis.__d) { globalThis.__d = 1; console.log('DIAG', u, r.status, (await r.text()).slice(0, 200)); } } catch (e) { if (!globalThis.__d) { globalThis.__d = 1; console.log('DIAG-ERR', u, String(e)); } }
    await sleep(800 * (i + 1));
  }
  return null;
}

// FotMob يرفض الآن /api/data بلا توقيع (401)، لكن صفحات الويب تعمل وتحمل نفس البيانات داخل __NEXT_DATA__
const UAW = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
async function pageData(u, pick, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(u, { headers: { 'user-agent': UAW, accept: 'text/html' }, signal: AbortSignal.timeout(30000) });
      if (r.ok) {
        const t = await r.text();
        const m = t.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
        if (m) {
          const j = JSON.parse(m[1]);
          let hit = null;
          const dfs = (o, d = 0) => {
            if (hit || !o || d > 12) return;
            if (Array.isArray(o)) { for (const x of o) dfs(x, d + 1); return; }
            if (typeof o === 'object') { if (pick(o)) { hit = o; return; } for (const v of Object.values(o)) dfs(v, d + 1); }
          };
          dfs(j);
          if (hit) return hit;
        }
      } else if (!globalThis.__d2) { globalThis.__d2 = 1; console.log('DIAG2', u, r.status); }
    } catch (e) { /* إعادة */ }
    await sleep(800 * (i + 1));
  }
  return null;
}
// [الاسم, رقم FotMob المعروف | null, نص البحث, رمز الدولة]
const LEAGUES = [
  ['Qatar Stars League', 535], ['UAE Pro League', 538], ['Botola Pro', 530], ['Algeria Ligue 1', 516],
  ['Super Lig', 71], ['Liga Portugal', 61], ['Belgian Pro League', 40], ['MLS', 130], ['Championship', 48],
  ['Liga MX', 230], ['Brasileirao', 268], ['Liga Profesional', 112], ['J1 League', 223],
  ['Iraq Stars League', 524], ['Kuwait Premier League', 529], ['Saudi First Division', 10721],
  ['Egypt', null, 'Premier League Egypt', 'EGY'], ['Tunisia', null, 'Ligue 1 Tunisia', 'TUN'], ['Scotland', null, 'Premiership Scotland', 'SCO'],
  ['Jordan', null, 'Jordan League', 'JOR'], ['Oman', null, 'Oman Professional League', 'OMA'], ['Bahrain', null, 'Bahraini Premier League', 'BHR'],
];
const log = { leagues: [], skipped: [] };
const teams = new Map();
for (const [name, id0, term, cc] of LEAGUES) {
  let id = id0;
  if (!id) {
    const j = await gj('https://apigw.fotmob.com/searchapi/suggest?term=' + encodeURIComponent(term) + '&lang=en');
    const opts = [];
    for (const g of (j && j.leagueSuggest) || []) for (const o of g.options || []) opts.push(o);
    const hit = opts.find((o) => o.payload && o.payload.countryCode === cc && !/women|femenil|cup|2|qualif|relegation|playoff|u\d\d/i.test(o.text || ''));
    if (hit) id = Number(hit.payload.id);
  }
  if (!id) { log.skipped.push(name); continue; }
  const lg = await pageData('https://www.fotmob.com/leagues/' + id + '/table/x', (o) => o.table && (Array.isArray(o.table) || typeof o.table === 'object') && JSON.stringify(o.table).includes('/teams/'));
  const found = [];
  const walk = (o, d = 0) => {
    if (!o || d > 8) return;
    if (Array.isArray(o)) { o.forEach((x) => walk(x, d + 1)); return; }
    if (typeof o === 'object') {
      if (o.id && o.name && o.pageUrl && /\/teams\//.test(o.pageUrl)) found.push({ id: o.id, name: o.name });
      Object.values(o).forEach((x) => walk(x, d + 1));
    }
  };
  walk(lg && lg.table);
  found.forEach((t) => { if (!teams.has(t.id)) teams.set(t.id, { ...t, lg: name }); });
  log.leagues.push({ name, id, teams: found.length });
  await sleep(250);
}
console.log('teams', teams.size);
const prev = fs.existsSync('fotmob_players.json') ? JSON.parse(fs.readFileSync('fotmob_players.json', 'utf8')) : { players: [] };
const okPrev = new Set((prev.players || []).map((p) => String(p.i)).filter(Boolean));
const players = [];
const queue = [...teams.values()];
const worker = async () => {
  while (queue.length) {
    const t = queue.shift();
    const d = await pageData('https://www.fotmob.com/teams/' + t.id + '/squad/x', (o) => o.squad && Array.isArray(o.squad.squad));
    const groups = (d && d.squad && d.squad.squad) || [];
    for (const g of groups) {
      if (/coach/i.test(g.title || '')) continue;
      for (const m of g.members || []) {
        if (!m.id || !m.name || m.role && /coach/i.test(m.role.key || '')) continue;
        players.push({ slug: slug(m.name), en: m.name, ar: '', team: slug(t.name), teamEn: t.name, img: 'https://images.fotmob.com/image_resources/playerimages/' + m.id + '.png', _id: String(m.id) });
      }
    }
    await sleep(200);
  }
};
await Promise.all(Array.from({ length: 4 }, worker));
console.log('players raw', players.length);
// التحقق من وجود صورة فعلية: صور جديدة فقط، وصور الظل المتكررة (نفس المحتوى لأكثر من 12 لاعباً) تُستبعد
const crypto = await import('crypto');
const bad = new Set();
const hashes = new Map();
const todo = players.filter((p) => !okPrev.has(p._id));
console.log('to check', todo.length);
const q2 = todo.slice();
const w2 = async () => {
  while (q2.length) {
    const p = q2.shift();
    try {
      const r = await fetch(p.img, { headers: H, signal: AbortSignal.timeout(20000) });
      const b = Buffer.from(await r.arrayBuffer());
      if (!r.ok || b.length < 4000) { bad.add(p._id); continue; }
      const h = crypto.createHash('md5').update(b).digest('hex');
      hashes.set(h, (hashes.get(h) || 0) + 1);
      p._h = h;
    } catch (e) { bad.add(p._id); }
  }
};
await Promise.all(Array.from({ length: 10 }, w2));
const placeholder = new Set([...hashes].filter(([, n]) => n > 12).map(([h]) => h));
// صيغة مضغوطة (e الاسم، t النادي، i رقم FotMob) لتقليل الحجم؛ التطبيق يوسّعها إلى نفس صيغة باقي الدوريات
const out = players.filter((p) => !bad.has(p._id) && !(p._h && placeholder.has(p._h))).map((p) => ({ e: p.en, t: p.teamEn, i: p._id }));
log.total = out.length; log.bad = bad.size; log.placeholders = placeholder.size;
if (out.length < 500) { console.log('too few, not writing', JSON.stringify(log)); process.exit(1); }
fs.writeFileSync('fotmob_players.json', JSON.stringify({ updated: new Date().toISOString(), compact: true, players: out }));
fs.writeFileSync('fotmob_players_report.json', JSON.stringify(log, null, 1));
console.log(JSON.stringify(log));
