// يجيب قائمة الأسماء اللي ما لها ترجمة عربية من خادم FT (GET /names/missing)،
// ويشيل منها اللي صار لها اسم في القواميس (names.json, names2.json, names3.json) أو في موقع الدوري السعودي،
// ويكتب الباقي في names_missing.json عشان تنترجم كل أسبوع (شوف NAMES_WEEKLY.md).
import fs from 'node:fs';

const URL = 'https://ft-ai.a13281701.workers.dev/names/missing';
const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l').replace(/ø/g, 'o').replace(/đ/g, 'd').replace(/ß/g, 'ss').replace(/ı/g, 'i')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

let j = null;
for (let i = 0; i < 4 && !j; i++) {
  try {
    const r = await fetch(URL, { headers: { 'user-agent': 'ft-data names-missing' }, signal: AbortSignal.timeout(30000) });
    if (r.ok) j = await r.json();
    else console.log('http', r.status);
  } catch (e) {
    console.log('err', String(e));
  }
  if (!j) await new Promise((s) => setTimeout(s, 5000));
}
if (!j || !Array.isArray(j.players)) throw new Error('names list unavailable');

const have = new Set();
for (const f of ['names_all.json', 'names.json', 'names2.json', 'names3.json']) {
  try {
    const d = JSON.parse(fs.readFileSync(f, 'utf8'));
    Object.keys(d.players || {}).forEach((en) => have.add(norm(en)));
  } catch (e) {
    console.log('skip', f);
  }
}
try {
  const s = JSON.parse(fs.readFileSync('spl_players.json', 'utf8'));
  (s.players || []).forEach((p) => p.ar && have.add(norm(p.en)));
} catch (e) {
  /* نكمل */
}

const seen = new Set();
const players = [];
for (const p of j.players) {
  const k = norm(p.n);
  if (!k || have.has(k) || seen.has(k)) continue;
  seen.add(k);
  players.push({ n: p.n, first: p.first });
}
// أسماء طلبها التطبيق من 14 ديسمبر قبل القائمة (اسم مبسّط بحروف صغيرة)
for (const key of j.old || []) {
  if (!key.startsWith('p:')) continue;
  const k = key.slice(2);
  if (!k || have.has(k) || seen.has(k)) continue;
  seen.add(k);
  players.push({ n: k, first: '2026-12-14', lower: true });
}
const clubs = [];
const seenC = new Set();
for (const c of j.clubs || []) {
  const k = norm(c.n);
  if (!k || seenC.has(k)) continue;
  seenC.add(k);
  clubs.push({ n: c.n, first: c.first });
}
for (const key of j.old || []) {
  if (!key.startsWith('t:')) continue;
  const k = key.slice(2);
  if (!k || seenC.has(k)) continue;
  seenC.add(k);
  clubs.push({ n: k, first: '2026-12-14', lower: true });
}
players.sort((a, b) => (a.first < b.first ? -1 : a.first > b.first ? 1 : a.n.localeCompare(b.n)));
const out = { updated: new Date().toISOString(), note: 'names with no Arabic yet; translate weekly, see NAMES_WEEKLY.md', players, clubs };
fs.writeFileSync('names_missing.json', JSON.stringify(out, null, 1));
console.log('server', j.n, 'old', (j.old || []).length, '-> players', players.length, 'clubs', clubs.length);
