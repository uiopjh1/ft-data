// مراجعة لمرة واحدة: يقارن أسماء names3.json (ترجمة يدوية) بالأسماء العربية في Wikidata
// ويبدّل الاسم فقط إذا لقينا لاعب واحد مؤكد (لاعب كرة + لعب للنادي نفسه حسب Wikidata).
// غير كذا يبقى الاسم اليدوي. مجاني، طلب واحد في كل مرة، مع ذاكرة عشان لو انقطع نكمل.
import fs from 'node:fs';

const UA = 'FT-football-app-names-batch/1.0 (one-time batch job; serial requests, low rate)';
const API = 'https://www.wikidata.org/w/api.php';
const CACHE_FILE = 'names3_wd_cache.json';
const LIMIT = +(process.env.LIMIT || 0); // للتجربة على عدد صغير
const DRY = process.env.DRY === '1';

const t0 = Date.now();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cache = fs.existsSync(CACHE_FILE) ? JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8')) : { s: {}, e: {} };
let calls = 0;
let fails = 0;

async function api(params) {
  const u = API + '?' + new URLSearchParams({ format: 'json', maxlag: '5', ...params });
  for (let i = 0; i < 6; i++) {
    calls++;
    try {
      const r = await fetch(u, { headers: { 'User-Agent': UA, 'Api-User-Agent': UA }, signal: AbortSignal.timeout(30000) });
      if (r.status !== 200) {
        if (fails++ < 20) console.log('http', r.status, params.action, (await r.text()).slice(0, 200).replace(/\s+/g, ' '));
        if (r.status === 403) { await sleep(5000); continue; }
      }
      if (r.status === 429 || r.status >= 500) {
        const ra = +(r.headers.get('retry-after') || 0);
        await sleep(Math.max(ra * 1000, 2000 * (i + 1)));
        continue;
      }
      const j = await r.json();
      if (j.error && j.error.code === 'maxlag') {
        await sleep(5000 * (i + 1));
        continue;
      }
      await sleep(120);
      return j;
    } catch (e) {
      if (fails++ < 20) console.log('err', params.action, String(e).slice(0, 200));
      await sleep(2000 * (i + 1));
    }
  }
  return null;
}

async function search(q) {
  if (cache.s[q]) return cache.s[q];
  const j = await api({ action: 'wbsearchentities', search: q, language: 'en', uselang: 'en', type: 'item', limit: '7' });
  const res = j && j.search ? j.search.map((x) => ({ id: x.id, d: x.description || '', l: x.label || '' })) : null;
  if (res) cache.s[q] = res;
  return res || [];
}

const P = (cl, p) => ((cl && cl[p]) || []).map((c) => c.mainsnak && c.mainsnak.datavalue && c.mainsnak.datavalue.value && c.mainsnak.datavalue.value.id).filter(Boolean);

async function entities(ids) {
  const need = [...new Set(ids)].filter((id) => !cache.e[id]);
  for (let i = 0; i < need.length; i += 50) {
    const part = need.slice(i, i + 50);
    const j = await api({ action: 'wbgetentities', ids: part.join('|'), props: 'labels|claims', languages: 'ar|en' });
    if (!j || !j.entities) continue;
    for (const id of part) {
      const e = j.entities[id];
      if (!e || e.missing !== undefined) { cache.e[id] = { x: 1 }; continue; }
      const cl = e.claims || {};
      cache.e[id] = {
        ar: (e.labels && e.labels.ar && e.labels.ar.value) || '',
        en: (e.labels && e.labels.en && e.labels.en.value) || '',
        occ: P(cl, 'P106'),
        sport: P(cl, 'P641'),
        inst: P(cl, 'P31'),
        teams: P(cl, 'P54'),
      };
    }
  }
}

const FOOTBALL_PLAYER = new Set(['Q937857', 'Q628099', 'Q21057452']); // لاعب كرة، مدرب كرة، حارس
const isFootballer = (e) => e && !e.x && (e.occ.some((o) => FOOTBALL_PLAYER.has(o)) || e.sport.includes('Q2736'));
const CLUB_TYPES = new Set(['Q476028', 'Q103229495', 'Q1478437', 'Q15944511', 'Q6979593']);
const isClub = (e) => e && !e.x && (e.inst.some((t) => CLUB_TYPES.has(t)) || e.sport.includes('Q2736'));
const footballish = (d) => !d || /foot|soccer|club|sport/i.test(d);

function cleanAr(s) {
  if (!s) return '';
  let t = s
    .replace(/\(.*?\)/g, ' ')
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/ی/g, 'ي')
    .replace(/ک/g, 'ك')
    .replace(/[-‐–_]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!/^[ء-ي ]+$/.test(t)) return '';
  if (t.length < 3) return '';
  return t;
}
const same = (a, b) => a.replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي') === b.replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');

function save() {
  fs.writeFileSync(CACHE_FILE, JSON.stringify(cache));
}

const src = JSON.parse(fs.readFileSync('names3_src.json', 'utf8')); // [[اسم, نادي]]
const file = JSON.parse(fs.readFileSync('names3.json', 'utf8'));
let list = src.filter(([n]) => file.players[n]);
if (LIMIT) list = list.slice(0, LIMIT);

// 1) الأندية
const clubQ = {};
const clubNames = [...new Set(list.map((x) => x[1]).filter(Boolean))];
for (const c of clubNames) {
  const r = await search(c);
  const cand = r.filter((x) => footballish(x.d)).map((x) => x.id);
  await entities(cand);
  clubQ[c] = new Set(cand.filter((id) => isClub(cache.e[id])));
}
save();
console.log('clubs', clubNames.length, 'found', Object.values(clubQ).filter((s) => s.size).length, 'calls', calls);

// 2) اللاعبين
const report = { changed: [], same: 0, noWikidata: 0, noArabic: 0, notSure: 0, noClubMatch: 0, total: list.length };
let n = 0;
for (const [name, club] of list) {
  n++;
  if (n % 100 === 0) { save(); console.log(n, 'calls', calls, 'sec', Math.round((Date.now() - t0) / 1000)); }
  const r = await search(name);
  const cand = r.filter((x) => footballish(x.d)).map((x) => x.id);
  await entities(cand);
  const fb = cand.filter((id) => isFootballer(cache.e[id]));
  if (!fb.length) { report.noWikidata++; continue; }
  const cq = clubQ[club] || new Set();
  const byClub = fb.filter((id) => cache.e[id].teams.some((t) => cq.has(t)));
  if (byClub.length !== 1) {
    if (byClub.length > 1) report.notSure++;
    else report.noClubMatch++;
    continue;
  }
  const e = cache.e[byClub[0]];
  const ar = cleanAr(e.ar);
  if (!ar) { report.noArabic++; continue; }
  const old = file.players[name].ar;
  if (same(ar, old)) { report.same++; continue; }
  report.changed.push({ en: name, club, old, ar, q: byClub[0] });
  if (!DRY) file.players[name].ar = ar;
}
save();
report.calls = calls;
report.kept = report.total - report.changed.length;
fs.writeFileSync('names3_wd_report.json', JSON.stringify(report, null, 1));
if (!DRY) {
  if (!fs.existsSync('names3_hand.json')) fs.writeFileSync('names3_hand.json', fs.readFileSync('names3.json'));
  fs.writeFileSync('names3.json', JSON.stringify(file));
}
console.log(JSON.stringify({ ...report, changed: report.changed.length }));
