// مراجعة لمرة واحدة: يقارن أسماء names3.json (ترجمة يدوية) بأسماء ويكيبيديا العربية للاعبين في Wikidata.
// بدل آلاف الطلبات الصغيرة (Wikidata يحدها)، نسوي 3 طلبات كبيرة لقاعدة Wikidata (QLever، وإذا فشل WDQS)
// ونطابق محلياً. نبدّل الاسم بس إذا لقينا لاعب واحد مؤكد له صفحة في ويكيبيديا العربية، وعدد كلمات الاسم نفسه.
// غير كذا يبقى الاسم اليدوي. النسخة اليدوية محفوظة في names3_hand.json.
import fs from 'node:fs';

const UA = 'FT-football-app-names-batch/1.0 (one-time batch job; 3 queries)';
const DRY = process.env.DRY === '1';
const ENDPOINTS = ['https://qlever.cs.uni-freiburg.de/api/wikidata', 'https://query.wikidata.org/sparql'];
const PFX = `PREFIX wdt: <http://www.wikidata.org/prop/direct/>
PREFIX wd: <http://www.wikidata.org/entity/>
PREFIX schema: <http://schema.org/>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX skos: <http://www.w3.org/2004/02/skos/core#>
`;
const sleep = (ms) => new Promise((s) => setTimeout(s, ms));

async function sparql(name, q, min = 0) {
  for (const ep of ENDPOINTS) {
    for (let i = 0; i < 3; i++) {
      try {
        const t = Date.now();
        const r = await fetch(ep, {
          method: 'POST',
          headers: { 'User-Agent': UA, Accept: 'text/tab-separated-values', 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ query: PFX + q }),
          signal: AbortSignal.timeout(300000),
        });
        const txt = await r.text();
        if (r.status !== 200) {
          console.log(name, ep, 'http', r.status, txt.slice(0, 200).replace(/\s+/g, ' '));
          await sleep(20000 * (i + 1));
          continue;
        }
        const rows = txt.split('\n').slice(1).filter(Boolean).map((l) => l.split('\t').map(cell));
        if (rows.length < min) {
          console.log(name, ep, 'too few rows', rows.length, '- retry');
          await sleep(65000);
          continue;
        }
        console.log(name, ep, 'rows', rows.length, 'sec', Math.round((Date.now() - t) / 1000), 'sample', JSON.stringify(rows.slice(0, 2)));
        return rows;
      } catch (e) {
        console.log(name, ep, 'err', String(e).slice(0, 200));
        await sleep(20000 * (i + 1));
      }
    }
  }
  throw new Error('query failed: ' + name);
}
// خانة TSV: <http://www.wikidata.org/entity/Q1> أو "نص"@ar
function cell(c) {
  c = c.trim();
  let m = c.match(/^<http:\/\/www\.wikidata\.org\/entity\/(Q\d+)>$/);
  if (m) return m[1];
  m = c.match(/^"(.*)"(@[\w-]+|\^\^.*)?$/s);
  if (m) return m[1].replace(/\\"/g, '"').replace(/\\\\/g, '\\');
  return c;
}

const fold = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ø/g, 'o').replace(/æ/g, 'ae').replace(/ß/g, 'ss').replace(/ł/g, 'l').replace(/đ/g, 'd').replace(/ı/g, 'i')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
const CLUB_STOP = new Set(['fc', 'sc', 'cf', 'club', 'ac', 'as', 'cd', 'fk', 'sk', 'afc', 'cfc', 'sfc', 'de', 'the', 'saudi', 'football', 'futbol', 'clube', 'esporte', 'sport', 'sports', 'cultural', 'sporting']);
const clubKey = (s) =>
  fold(s)
    .split(' ')
    .filter((w) => w && !CLUB_STOP.has(w))
    .join(' ')
    .replace(/\b(al|el) /g, 'al');

const EN_JOIN = new Set(['al', 'el', 'abdul', 'abd', 'abu', 'bin', 'ben', 'de', 'da', 'do', 'dos', 'das', 'di', 'del', 'van', 'von', 'der', 'den', 'le', 'la', 'mac', 'mc', 'ibn', 'ould']);
const AR_JOIN = new Set(['عبد', 'أبو', 'ابو', 'بن', 'دي', 'دا', 'دو', 'دوس', 'داس', 'ديل', 'فان', 'فون', 'دير', 'دن', 'لو', 'لا', 'ولد']);
function words(arr, join) {
  let n = 0;
  for (let i = 0; i < arr.length; i++) {
    n++;
    if (join.has(arr[i]) && i < arr.length - 1) i++;
  }
  return n;
}
const enWords = (s) => words(fold(s).split(' ').filter(Boolean), EN_JOIN);
const arWords = (s) => words(s.split(' ').filter(Boolean), AR_JOIN);

function cleanAr(s) {
  if (!s) return '';
  const t = s
    .replace(/\(.*?\)/g, ' ')
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/ی/g, 'ي')
    .replace(/ک/g, 'ك')
    .replace(/[-‐–_]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!/^[ء-ي ]+$/.test(t) || t.length < 3) return '';
  return t;
}
const loose = (a) => a.replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/ /g, '');

// ===== 1) الطلبات الثلاثة =====
const players = await sparql(
  'players',
  `SELECT ?p ?ar ?en WHERE {
  ?p wdt:P106 wd:Q937857 .
  ?a schema:about ?p ; schema:isPartOf <https://ar.wikipedia.org/> ; schema:name ?ar .
  { ?p rdfs:label ?en } UNION { ?p skos:altLabel ?en }
  FILTER(LANG(?en) = "en" || LANG(?en) = "mul")
}`,
  80000
);
await sleep(65000);
const teams = await sparql(
  'teams',
  `SELECT ?p ?t WHERE {
  ?p wdt:P106 wd:Q937857 .
  ?a schema:about ?p ; schema:isPartOf <https://ar.wikipedia.org/> .
  ?p wdt:P54 ?t .
}`
);
await sleep(65000); // QLever يسمح بـ30 ثانية تشغيل كل دقيقة
const clubs = await sparql(
  'clubs',
  `SELECT ?c ?en WHERE {
  ?c wdt:P31/wdt:P279* wd:Q476028 .
  { ?c rdfs:label ?en } UNION { ?c skos:altLabel ?en }
  FILTER(LANG(?en) = "en" || LANG(?en) = "mul")
}`
);

await sleep(65000);
const nat = await sparql(
  'nationality',
  `SELECT ?p ?c WHERE {
  ?p wdt:P106 wd:Q937857 .
  ?a schema:about ?p ; schema:isPartOf <https://ar.wikipedia.org/> .
  ?p wdt:P27 ?c .
}`
);
// الدول العربية: الاسم العربي في ويكيبيديا هو الاسم الحقيقي. باقي الدول نخلي الكتابة اليدوية
// لأن ويكيبيديا العربية أحياناً تكتب الأسماء الأجنبية بشكل غريب (جوليين، شارليس، تيتيح)
const ARAB = new Set(['Q851', 'Q878', 'Q846', 'Q817', 'Q398', 'Q842', 'Q805', 'Q796', 'Q858', 'Q810', 'Q822', 'Q219060', 'Q79', 'Q1049', 'Q1016', 'Q948', 'Q262', 'Q1028', 'Q1025', 'Q1045', 'Q977', 'Q970']);
const arab = new Set(nat.filter(([p, c]) => ARAB.has(c)).map(([p]) => p));

const arOf = {};
const byName = {};
for (const [p, ar, en] of players) {
  if (!p || !ar) continue;
  arOf[p] = ar;
  const k = fold(en);
  if (!k) continue;
  (byName[k] = byName[k] || new Set()).add(p);
}
const teamsOf = {};
for (const [p, t] of teams) (teamsOf[p] = teamsOf[p] || new Set()).add(t);
const clubByKey = {};
for (const [c, en] of clubs) {
  const k = clubKey(en);
  if (k) (clubByKey[k] = clubByKey[k] || new Set()).add(c);
}

// ===== 2) المطابقة =====
const src = JSON.parse(fs.readFileSync('names3_src.json', 'utf8')); // [[اسم, نادي]]
const file = JSON.parse(fs.readFileSync('names3.json', 'utf8'));
const report = { total: 0, changed: [], foreignKept: [], same: 0, noWikidata: 0, notSure: 0, wordsDiffer: [], noArabic: 0, byClub: 0, byNameOnly: 0, clubsFound: 0, clubsTotal: 0 };
const clubSeen = {};
for (const [name, club] of src) {
  if (!file.players[name]) continue;
  report.total++;
  const cq = clubByKey[clubKey(club)] || new Set();
  if (!(club in clubSeen)) {
    clubSeen[club] = cq.size > 0;
    report.clubsTotal++;
    if (cq.size) report.clubsFound++;
  }
  const cand = [...(byName[fold(name)] || [])];
  if (!cand.length) { report.noWikidata++; continue; }
  const atClub = cand.filter((p) => [...(teamsOf[p] || [])].some((t) => cq.has(t)));
  let pick = null;
  let how = '';
  if (atClub.length === 1) { pick = atClub[0]; how = 'club'; }
  else if (atClub.length === 0 && cand.length === 1) { pick = cand[0]; how = 'name'; }
  if (!pick) { report.notSure++; continue; }
  const ar = cleanAr(arOf[pick]);
  if (!ar) { report.noArabic++; continue; }
  const old = file.players[name].ar;
  if (loose(ar) === loose(old)) { report.same++; continue; }
  if (arWords(ar) !== enWords(name)) { report.wordsDiffer.push({ en: name, old, ar, q: pick }); continue; }
  if (!arab.has(pick)) { report.foreignKept.push({ en: name, old, ar, q: pick, how }); continue; }
  how === 'club' ? report.byClub++ : report.byNameOnly++;
  report.changed.push({ en: name, club, old, ar, q: pick, how });
  if (!DRY) file.players[name].ar = ar;
}
report.kept = report.total - report.changed.length;
report.missingClubs = Object.keys(clubSeen).filter((c) => !clubSeen[c]);
fs.writeFileSync('names3_wd_report.json', JSON.stringify(report, null, 1));
if (!DRY) fs.writeFileSync('names3.json', JSON.stringify(file));
console.log(JSON.stringify({ ...report, changed: report.changed.length, wordsDiffer: report.wordsDiffer.length, foreignKept: report.foreignKept.length, missingClubs: report.missingClubs.length }));
console.log(report.changed.slice(0, 60).map((x) => `${x.en} | ${x.old} -> ${x.ar} (${x.how})`).join('\n'));
