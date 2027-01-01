// يُشغَّل على خوادم GitHub كل 30 دقيقة ويكتب stats.json الذي يقرؤه التطبيق (طلب واحد بدل المئات)
import { writeFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { titleFinals, isFinalRound } from './title-finals.mjs';
const ROUNDS = {}; // أسماء الجولات التي رآها النظام في البطولات الرسمية (للتأكد من أن «Final» تُلتقط بصيغتها الحقيقية)

// المعرّف الثابت الوحيد: دوري روشن في ESPN (نظير 955 في Sofascore). بقية البطولات تُكتشف تلقائيًا من جدول كل نادٍ.
const LEAGUE = 'ksa.1';
// أسماء عربية للبطولات المعروفة (غير المعروفة تظهر باسمها الإنجليزي من ESPN)
const LABELS = {
  'ksa.1': 'دوري روشن', 'ksa.kings.cup': 'كأس الملك', 'ksa.super_cup': 'كأس السوبر',
  'afc.champions': 'دوري أبطال آسيا', 'afc.champions.two': 'دوري أبطال آسيا 2', 'afc.cup': 'دوري أبطال آسيا 2',
  'afc.champions_qual': 'تصفيات دوري أبطال آسيا', 'fifa.intercontinental_cup': 'كأس القارات للأندية', 'fifa.cwc': 'كأس العالم للأندية',
};
// البطولات الرسمية فقط تُحسب بطولات: أي بطولة قارية/دولية/سعودية جديدة تظهر في ESPN تُحسب تلقائياً،
// وتُستبعد الودية والتصفيات والشبابية والنسائية (قاعدة على اسم البطولة بدل قائمة يدوية)
const OFFICIAL_RE = /^(ksa|afc|fifa|caf|uefa|conmebol|concacaf)\./i;
const NOT_OFFICIAL_RE = /friend|qual|youth|\.u\d\d|\.w\.|women|olympic|reserve|asian\.cup|nations|world(\.|$)/i;
const isOfficialSlug = (slug) => OFFICIAL_RE.test(slug) && !NOT_OFFICIAL_RE.test(slug);
const isSaudiSuper = (name) => /saudi/i.test(name) && /super/i.test(name);
// تعريب أسماء البطولات الجديدة تلقائياً (وإلا يبقى اسم ESPN)
const AR_COMP = [
  [/champions league elite/i, 'دوري أبطال آسيا'], [/champions league two/i, 'دوري أبطال آسيا 2'], [/challenge league/i, 'دوري التحدي الآسيوي'],
  [/club world cup/i, 'كأس العالم للأندية'], [/intercontinental/i, 'كأس القارات للأندية'], [/arab.*(club|cup|champions)/i, 'البطولة العربية للأندية'],
  [/gulf.*champions/i, 'دوري أبطال الخليج'], [/king'?s cup/i, 'كأس الملك'], [/(asian|afc).*super|super.*(asian|afc)/i, 'السوبر الآسيوي'],
  [/super ?cup/i, 'كأس السوبر'], [/champions league/i, 'دوري أبطال'],
];
const arComp = (name) => {
  const m = AR_COMP.find(([re]) => re.test(name || ''));
  return m ? m[1] : '';
};
const now = new Date();
const y = now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1;
const B = 'https://site.api.espn.com/apis';

async function getJson(url, tries = 5) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url);
      if (r.ok) return await r.json();
      if (r.status === 404 || r.status === 400) throw new Error('HTTP ' + r.status);
    } catch (e) {
      if (i === tries - 1) throw e;
    }
    await new Promise((s) => setTimeout(s, 1500 * (i + 1)));
  }
  throw new Error('failed ' + url);
}
async function pool(jobs, size) {
  const out = [];
  let i = 0;
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (i < jobs.length) {
        const k = i++;
        out[k] = await jobs[k]().then((v) => ({ ok: true, v }), (e) => ({ ok: false, e }));
      }
    })
  );
  return out;
}
// الفائز: علامة ESPN أولاً، وإلا بالنتيجة، وإلا بركلات الترجيح
const wonBy = (me, op) => {
  if (me.winner === true) return true;
  if (op.winner === true) return false;
  const a = scoreOf(me);
  const b = scoreOf(op);
  if (a > b) return true;
  if (a < b) return false;
  const sa = Number(me.shootoutScore);
  const sb = Number(op.shootoutScore);
  return !Number.isNaN(sa) && !Number.isNaN(sb) && sa > sb;
};
const scoreOf = (c) => {
  const sc = c && c.score;
  if (sc && typeof sc === 'object') return Number(sc.value !== undefined ? sc.value : sc.displayValue);
  if (sc === undefined || sc === null || sc === '') return NaN;
  return Number(sc);
};
const stat = (e, n) => {
  const q = (e.stats || []).find((z) => z.name === n);
  return q ? Number(q.value) : NaN;
};
const isDone = (st) => st.state === 'post' || st.completed;
const statusOf = (ev) => {
  const c = ev.competitions && ev.competitions[0];
  return (c && c.status && c.status.type) || (ev.status && ev.status.type) || {};
};

// 1) أندية الدوري الحالية
const st = await getJson(`${B}/v2/sports/soccer/ksa.1/standings`);
const entries = ((st.children && st.children[0] ? st.children[0] : st).standings || {}).entries || [];
const teams = {};
entries.forEach((e) => {
  const t = e.team || {};
  if (t.id) teams[String(t.id)] = { id: String(t.id), name: t.displayName || t.name || '-', logo: t.logos && t.logos[0] ? t.logos[0].href : t.logo };
});
const ids = Object.keys(teams);
if (!ids.length) throw new Error('no teams');
let leagueChamp = null;
const top = entries.find((e) => stat(e, 'rank') === 1);
const totalG = (ids.length - 1) * 2;
// الحسم المبكر: يُعلن البطل عندما لا يستطيع أي نادٍ آخر اللحاق به ولا التعادل معه في النقاط ولو فاز بكل مبارياته المتبقية
const canCatch = (pts, gp, leadPts) => {
  const pot = pts + 3 * Math.max(0, totalG - gp);
  return !Number.isFinite(pot) || pot >= leadPts;
};
if (top && top.team) {
  const lp = stat(top, 'points');
  const full = stat(top, 'gamesPlayed') >= totalG;
  const early = Number.isFinite(lp) && entries.every((e) => e === top || !canCatch(stat(e, 'points'), stat(e, 'gamesPlayed'), lp));
  if (full || early) leagueChamp = String(top.team.id);
}

// 2) جداول كل نادٍ في كل بطولة
const slugOf = (ev) => {
  if (ev.league && ev.league.slug) return ev.league.slug;
  const re = /soccer\/([a-z0-9._]+)\//g;
  const s = JSON.stringify(ev.links || []) + JSON.stringify(ev.competitions && ev.competitions[0] ? ev.competitions[0].competitors || [] : []);
  let m;
  while ((m = re.exec(s))) if (m[1] !== 'all') return m[1];
  return '';
};
const compOf = (ev) => {
  const slug = slugOf(ev);
  const name = (ev.league && ev.league.name) || '';
  if (!slug || /friend/i.test(slug + ' ' + name)) return null;
  const superCup = isSaudiSuper(name);
  return { slug, key: slug === LEAGUE ? 'league' : slug, label: superCup ? 'كأس السوبر' : LABELS[slug] || arComp(name) || name || slug, official: slug === LEAGUE || isOfficialSlug(slug) || superCup };
};
// يكتشف بطولات كل نادٍ تلقائيًا من جدوله الشامل (all)، ثم يجلب جدول كل بطولة كاملًا
async function season(year, full) {
  const alls = await pool(ids.map((id) => () => getJson(`${B}/site/v2/sports/soccer/all/teams/${id}/schedule?season=${year}`).then((j) => ({ id, events: j.events || [] }))), 6);
  const out = [];
  const jobs = [];
  alls.filter((x) => x.ok).forEach((x) => {
    const by = {};
    x.v.events.forEach((ev) => {
      const c = compOf(ev);
      if (!c) return;
      (by[c.slug] = by[c.slug] || { id: x.v.id, c, events: [] }).events.push(ev);
    });
    by[LEAGUE] = by[LEAGUE] || { id: x.v.id, c: { slug: LEAGUE, key: 'league', label: LABELS[LEAGUE] }, events: [] };
    Object.values(by).forEach((g) => {
      if (full || g.c.slug === LEAGUE) {
        jobs.push(() => getJson(`${B}/site/v2/sports/soccer/${g.c.slug}/teams/${g.id}/schedule?season=${year}`).then((j) => { g.events = j.events || g.events; }).catch(() => {}));
      }
      out.push(g);
    });
  });
  await pool(jobs, 6);
  return out;
}

// 3) الموسم الحالي
const cur = await season(y, true);
if (!cur.some((x) => x.events.length)) throw new Error('no schedule data');
const start = new Date(y, 6, 1).getTime();
const games = [];
const finals = {};
cur.forEach((x) =>
  x.events.forEach((ev) => {
    const comp = ev.competitions && ev.competitions[0];
    if (!comp || !comp.competitors) return;
    const s = statusOf(ev);
    const rn = (ev.seasonType && ev.seasonType.name) || '';
    const when = new Date(ev.date).getTime();
    if (isFinalRound(rn) && !isDone(s) && when > Date.now() - 6 * 3600 * 1000) finals[ev.id] = { label: x.c.label, when, name: ev.name || '' };
    if (x.c.official && x.c.key !== 'league') ROUNDS[rn || '(فارغ)'] = (ROUNDS[rn || '(فارغ)'] || 0) + 1;
    if (!isDone(s)) return;
    const me = comp.competitors.find((c) => String((c.team && c.team.id) || c.id) === x.id);
    const op = comp.competitors.find((c) => c !== me);
    if (!me || !op) return;
    const gf = scoreOf(me);
    const ga = scoreOf(op);
    if (Number.isNaN(gf) || Number.isNaN(ga) || when < start) return;
    games.push({ id: x.id, mid: ev.id, key: x.c.key, when, gf, ga, opp: (op.team && op.team.displayName) || '', label: x.c.label, round: rn, won: wonBy(me, op), official: !!x.c.official, slug: x.c.slug, isHome: me.homeAway === 'home', oppId: (op.team && op.team.id) || '', oppLogo: (op.team && (op.team.logo || (op.team.logos && op.team.logos[0] && op.team.logos[0].href))) || '' });
  })
);

// 4) المواسم الماضية بعد آخر موسم في titles.json (_asOf): أبطالها يُضافون تلقائياً دون أي تعديل يدوي
let asOfYear = y - 2;
try {
  const tj = JSON.parse(readFileSync('titles.json', 'utf8'));
  if (Number(tj._asOf)) asOfYear = Number(tj._asOf);
} catch (e) {}
const prev = [];
// الموسم الماضي دائماً يُحسب (لعرض "آخر بطولة")، والتطبيق يستبعد من العدّ ما كان ضمن أرقام titles.json
for (let py = Math.max(Math.min(asOfYear + 1, y - 1), y - 4); py <= y - 1; py++) {
  const prevSeason = await season(py, false);
  const lastLeague = {};
  const lastLeagueGame = {};
  const pf = []; // نهائيات الموسم (تُحسم لاحقاً: مباراة واحدة أو ذهاب وإياب)
  const pts = {};
  const played = {};
  prevSeason.forEach((x) =>
    x.events.forEach((ev) => {
      const comp = ev.competitions && ev.competitions[0];
      if (!comp || !isDone(statusOf(ev))) return;
      const me = (comp.competitors || []).find((c) => String((c.team && c.team.id) || c.id) === x.id);
      const op = (comp.competitors || []).find((c) => c !== me);
      if (!me || !op) return;
      const when = new Date(ev.date).getTime();
      if (x.c.key === 'league') {
        lastLeague[x.id] = Math.max(lastLeague[x.id] || 0, when);
        const a = scoreOf(me);
        const b = scoreOf(op);
        if (!Number.isNaN(a) && !Number.isNaN(b) && when >= (lastLeagueGame[x.id] ? lastLeagueGame[x.id].when : 0)) lastLeagueGame[x.id] = { when, mid: ev.id, slug: x.c.slug, isHome: me.homeAway === 'home', oppId: (op.team && op.team.id) || '', oppLogo: (op.team && (op.team.logo || (op.team.logos && op.team.logos[0] && op.team.logos[0].href))) || '', gf: a, ga: b, opp: (op.team && op.team.displayName) || '' };
        if (!Number.isNaN(a) && !Number.isNaN(b)) {
          played[x.id] = (played[x.id] || 0) + 1;
          pts[x.id] = (pts[x.id] || 0) + (a > b ? 3 : a === b ? 1 : 0);
        }
        return;
      }
      if (x.c.official && isFinalRound((ev.seasonType && ev.seasonType.name) || '')) {
        pf.push({ id: x.id, key: x.c.key, label: x.c.label, official: true, round: 'Final', when, opp: (op.team && op.team.displayName) || '', gf: scoreOf(me), ga: scoreOf(op), won: wonBy(me, op), mid: ev.id, slug: x.c.slug, isHome: me.homeAway === 'home', oppId: (op.team && op.team.id) || '', oppLogo: (op.team && (op.team.logo || (op.team.logos && op.team.logos[0] && op.team.logos[0].href))) || '' });
      }
    })
  );
  titleFinals(pf, []).forEach((g) => {
    if (!prev.some((q) => q.id === g.id && q.label === g.label && Math.abs(q.when - g.when) < 10 * 86400e3)) prev.push({ id: g.id, label: g.label, when: g.when, opp: g.opp, score: `${g.gf}-${g.ga}`, mid: g.mid, slug: g.slug, isHome: g.isHome, oppId: g.oppId, oppLogo: g.oppLogo, gf: g.gf, ga: g.ga });
  });
  // بطل الدوري يُحسب فقط إن لعب موسماً كاملاً: نقارنه بأكثر عدد مباريات لعبه ناديٌ في الدوري (لا رقم ثابت، يصلح لـ18 أو 20 نادياً)
  const maxPlayed = Math.max(0, ...Object.values(played));
  const ranked = Object.keys(pts).filter((id) => maxPlayed >= 10 && played[id] >= maxPlayed).sort((a, b) => pts[b] - pts[a]);
  if (ranked.length && (ranked.length === 1 || pts[ranked[0]] > pts[ranked[1]]) && lastLeague[ranked[0]]) {
    const lg = lastLeagueGame[ranked[0]] || {};
    prev.push({ id: ranked[0], label: 'دوري روشن', when: lastLeague[ranked[0]], pts: pts[ranked[0]], mid: lg.mid, slug: lg.slug, isHome: lg.isHome, oppId: lg.oppId, oppLogo: lg.oppLogo, gf: lg.gf, ga: lg.ga, opp: lg.opp });
  }
}

// آخر بطولة بين كل أندية روشن (الموسم الحالي والماضي) + صورة تتويج من Wikimedia Commons إن وُجدت
const cand = prev.slice();
// تاريخ الحسم: نعيد نتائج الدوري بالترتيب الزمني، وأول مباراة بعدها لا يستطيع أحد اللحاق بالبطل = يوم التتويج
let leagueChampWhen = 0;
if (leagueChamp) {
  const byMid = {};
  games.filter((g) => g.key === 'league').forEach((g) => { (byMid[g.mid] = byMid[g.mid] || []).push(g); });
  const rounds = Object.values(byMid).sort((a, b) => a[0].when - b[0].when);
  const P = {};
  const G = {};
  ids.forEach((i) => { P[i] = 0; G[i] = 0; });
  for (const grp of rounds) {
    grp.forEach((g) => { G[g.id] += 1; P[g.id] += g.gf > g.ga ? 3 : g.gf === g.ga ? 1 : 0; });
    const cp = P[leagueChamp];
    if (ids.every((i) => i === leagueChamp || P[i] + 3 * Math.max(0, totalG - G[i]) < cp)) { leagueChampWhen = grp[0].when; break; }
  }
  const lw = games.filter((g) => g.key === 'league' && g.id === leagueChamp).reduce((a, g) => Math.max(a, g.when), 0);
  if (!leagueChampWhen) leagueChampWhen = lw;
  // مباراة الحسم: أول مباراة للبطل في يوم الحسم أو بعده (أو آخر مباراة له) لتُفتح تفاصيلها من البطاقة
  const mine = games.filter((g) => g.key === 'league' && g.id === leagueChamp).sort((a, b) => a.when - b.when);
  const cg = mine.find((g) => g.when >= leagueChampWhen - 3 * 3600e3) || mine[mine.length - 1] || {};
  cand.push({ id: leagueChamp, label: 'دوري روشن', when: leagueChampWhen || Date.now(), until: lw, mid: cg.mid, slug: cg.slug, isHome: cg.isHome, oppId: cg.oppId, oppLogo: cg.oppLogo, gf: cg.gf, ga: cg.ga, opp: cg.opp });
}
titleFinals(games, Object.values(finals)).forEach((g) => {
  cand.push({ id: g.id, label: g.label, when: g.when, opp: g.opp, score: `${g.gf}-${g.ga}`, mid: g.mid, slug: g.slug, isHome: g.isHome, oppId: g.oppId, oppLogo: g.oppLogo, gf: g.gf, ga: g.ga });
});
cand.sort((a, b) => b.when - a.when);
const last = cand[0] || null;

const EN = { 'دوري روشن': 'Saudi Pro League', 'كأس الملك': "King's Cup", 'كأس السوبر': 'Saudi Super Cup', 'دوري أبطال آسيا': 'AFC Champions League', 'دوري أبطال آسيا 2': 'AFC Champions League Two' };
async function findPhoto(l) {
  try {
    const club = teams[l.id].name;
    const short = club.replace(/^Al[ -]?/i, '').toLowerCase();
    const yr = String(new Date(l.when).getFullYear());
    const queries = [`${club} ${EN[l.label] || ''} ${yr} trophy`, `${club} ${yr} champions trophy celebration`];
    for (const q of queries) {
      const url = 'https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=15&prop=imageinfo&iiprop=url|mime|extmetadata&iiurlwidth=900&gsrsearch=' + encodeURIComponent(q);
      const r = await fetch(url, { headers: { 'User-Agent': 'FT-football-app/1.0 (github.com/uiopjh1/ft-data)' } });
      if (!r.ok) continue;
      const j = await r.json();
      const pages = Object.values((j.query && j.query.pages) || {});
      const ok = pages
        .map((p) => ({ p, ii: (p.imageinfo || [])[0] }))
        .filter(({ p, ii }) => {
          if (!ii || !/jpeg|png/.test(ii.mime || '')) return false;
          const name = (p.title || '').toLowerCase();
          const desc = String((ii.extmetadata && ii.extmetadata.ImageDescription && ii.extmetadata.ImageDescription.value) || '').toLowerCase();
          const date = String((ii.extmetadata && ii.extmetadata.DateTimeOriginal && ii.extmetadata.DateTimeOriginal.value) || '');
          const all = name + ' ' + desc;
          const club1 = all.includes(short) || all.includes(club.toLowerCase());
          const trophy = /troph|cup|shield|lift|hold|raising/.test(all);
          const recent = all.includes(yr) || date.includes(yr);
          return club1 && trophy && recent;
        });
      if (ok.length) {
        const { ii } = ok[0];
        const m = ii.extmetadata || {};
        const strip = (s) => String((s && s.value) || '').replace(/<[^>]*>/g, '').trim();
        return { url: ii.thumburl || ii.url, credit: [strip(m.Artist), strip(m.LicenseShortName)].filter(Boolean).join(' · ') };
      }
    }
  } catch (e) {}
  return null;
}

// ---- صورة التتويج من صحيفة الرياضية (أثناء التطوير؛ يلزم إذن قبل النشر) ----
const AR_TAG = {
  'Al Hilal': 'الهلال', 'Al Ittihad': 'الاتحاد', 'Al Nassr': 'النصر', 'Al Qadsiah': 'القادسية', 'Neom SC': 'نيوم', 'Al Ahli': 'الأهلي',
  'Al Kholood': 'الخلود', 'Al Diriyah': 'الدرعية', 'Al Ettifaq': 'الاتفاق', 'Al Hazem': 'الحزم', 'Al Riyadh': 'الرياض', 'Al Fayha': 'الفيحاء',
  'Al Khaleej': 'الخليج', 'Al Shabab': 'الشباب', 'Al Fateh': 'الفتح', 'Al Faisaly': 'الفيصلي', 'Al Taawoun': 'التعاون', 'Abha': 'أبها',
};
// اسم النادي بالعربي من ESPN نفسه (للأندية الجديدة التي ليست في القائمة أعلاه)
const AR_ESPN = {};
try {
  const sa = await getJson(`${B}/v2/sports/soccer/ksa.1/standings?lang=ar&region=sa`);
  (((sa.children && sa.children[0] ? sa.children[0] : sa).standings || {}).entries || []).forEach((e) => {
    if (e.team && e.team.id) AR_ESPN[String(e.team.id)] = String(e.team.displayName || e.team.name || '').replace(/^نادي\s+/, '').trim();
  });
} catch (e) {}
const UA = { 'User-Agent': 'Mozilla/5.0 (compatible; FT-app-dev/1.0)', 'Accept-Language': 'ar' };
const debug = [];
async function getHtml(url) {
  const r = await fetch(url, { headers: UA });
  if (!/\/tag\//.test(url) || !r.ok) debug.push(`${r.status} ${decodeURIComponent(url).slice(0, 90)}`);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return await r.text();
}
const clean = (s) => s.replace(/<[^>]*>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim();

// ---- فحص الصورة نفسها: هل فيها كأس/درع ظاهر؟ (نموذج CLIP مجاني يعمل داخل GitHub) ----
// يُحمَّل عند الحاجة فقط (حين توجد صور جديدة)، وإن فشل لأي سبب نرجع لفحص الوصف النصي ولا يتوقف السكربت.
const CUP_POS = [
  'a football team celebrating while holding a trophy',
  'a football player lifting a trophy',
  'a football player holding a cup',
  'a coach holding a trophy',
  'a football team posing with a trophy',
  'a player receiving a trophy on a podium',
];
const CUP_NEG = [
  'a football match being played on the pitch',
  'football players celebrating without a trophy',
  'a crowd of fans in a stadium',
  'a portrait of a person',
  'a press conference',
  'people in suits at a meeting',
  'a team logo or graphic',
  'a football player running with the ball',
];
let cupCache = {};
let imgFreq = {}; // معرّف الصورة -> مقالات ظهرت فيها (الصورة التي تتكرر في مقالات كثيرة قالب عام للموقع وليست صورة تتويج)
try {
  const cj = JSON.parse(readFileSync('cup_cache.json', 'utf8'));
  cupCache = cj.s || (cj.f ? {} : cj);
  imgFreq = cj.f || {};
} catch (e) {}
// صور عامة رصدناها تظهر في مقالات أندية مختلفة (قالب الموقع) وليست من مباراة بعينها
const GENERIC_IMG = new Set(['90f96f40aa', 'f05ad83f20', 'b45cf06da0', '9e3068a88b', 'e31bf627be', '011a632f2a', 'd9da8caf8b', 'f36eb732d9']);
// صورة تتكرر في 3 مقالات أو أكثر لا تُعد قالباً عاماً إلا إذا امتد ظهورها لأيام (فرق أرقام المقالات كبير)؛ صورة التتويج الحقيقية تتكرر في مقالات اليوم نفسه فقط
const freqSpread = (ids) => { const n = ids.map(Number).filter((x) => x > 0); return n.length ? Math.max(...n) - Math.min(...n) : 0; };
const isGeneric = (u) => {
  const m = String(u).match(/_([0-9a-f]{6,})\.(?:jpe?g|png)/i);
  return !!m && (GENERIC_IMG.has(m[1]) || ((imgFreq[m[1]] || []).length >= 3 && freqSpread(imgFreq[m[1]]) > 300));
};
let CLIP; // undefined = لم يُحمَّل بعد، null = غير متاح
async function loadClip() {
  if (CLIP !== undefined) return CLIP;
  CLIP = null;
  try {
    const { execSync } = await import('node:child_process');
    const { existsSync } = await import('node:fs');
    const entry = '/tmp/cl/node_modules/@xenova/transformers/src/transformers.js';
    if (!existsSync(entry)) execSync('npm install @xenova/transformers@2.17.2 --no-save --prefix /tmp/cl', { stdio: 'ignore', timeout: 300000 });
    const T = await import(pathToFileURL(entry).href);
    T.env.cacheDir = '/tmp/clip_cache';
    T.env.allowLocalModels = false;
    const clf = await T.pipeline('zero-shot-image-classification', 'Xenova/clip-vit-base-patch16');
    CLIP = { T, clf };
    debug.push('clip loaded');
  } catch (e) {
    debug.push('clip unavailable: ' + String(e.message || e).slice(0, 100));
  }
  return CLIP;
}
// الصحيفة لا تولّد مقاس 1200 لكل المقالات (الأقدم تعطي 404): نجرّب 1200 ثم المقاس الأصلي في المقال
const urlOk = {};
async function workingUrl(x) {
  for (const u of [x.url, x.orig].filter(Boolean)) {
    if (u in urlOk) { if (urlOk[u]) return u; continue; }
    for (let a = 0; a < 2; a++) {
      try {
        const r = await fetch(u, { headers: { ...UA, Referer: 'https://arriyadiyah.com/' } });
        urlOk[u] = r.ok;
        if (r.ok) return u;
        if (r.status === 404) break; // غير موجود فعلاً: لا فائدة من الإعادة
      } catch (e) { urlOk[u] = false; }
      await new Promise((res) => setTimeout(res, 900));
    }
  }
  return null;
}
// درجتان للصورة: o = مجموع الأوصاف الإيجابية، b = «صورة فيها كأس ذهبي» مقابل «بلا كأس». أو null إن تعذّر الفحص
// (اختُبرت على 10 صور معروفة: الصور ذات الكأس ≥ 0.83 و≥ 0.66، وبدون كأس ≤ 0.63 و≤ 0.49)
const CUP_BIN = ['a photo of people holding a golden trophy cup', 'a photo with no trophy'];
const CUP_C = ['a trophy cup clearly visible in the photo', 'players hugging and celebrating a goal on the pitch', 'a close-up of a footballer without any trophy'];
const CUP_O_MIN = 0.7;
const CUP_B_MIN = 0.6;
const CUP_C_MIN = 0.15; // فحص ثالث: كأس واضح مقابل احتفال/لاعب بلا كأس (يستبعد صور العناق والرقص بلا كأس)
async function cupScore(url) {
  const ck = 'b16c|' + url;
  if (Object.prototype.hasOwnProperty.call(cupCache, ck)) return cupCache[ck];
  const clip = await loadClip();
  if (!clip) return null;
  try {
    const r = await fetch(url, { headers: { ...UA, Referer: 'https://arriyadiyah.com/' } });
    if (!r.ok) { if (debug.length < 400) debug.push(`cup http ${r.status} ${url.slice(-50)}`); return null; }
    const buf = Buffer.from(await r.arrayBuffer());
    const img = await clip.T.RawImage.fromBlob(new Blob([buf]));
    const out = await clip.clf(img, CUP_POS.concat(CUP_NEG));
    const pos = out.filter((o) => CUP_POS.includes(o.label)).reduce((a, o) => a + o.score, 0);
    const bn = await clip.clf(img, CUP_BIN);
    const bin = (bn.find((o) => o.label === CUP_BIN[0]) || { score: 0 }).score;
    const cn = await clip.clf(img, CUP_C);
    const cc = (cn.find((o) => o.label === CUP_C[0]) || { score: 0 }).score;
    cupCache[ck] = { o: Math.round(pos * 100) / 100, b: Math.round(bin * 100) / 100, c: Math.round(cc * 100) / 100 };
    return cupCache[ck];
  } catch (e) {
    if (debug.length < 400) debug.push('cup err ' + String(e.message || e).slice(0, 120));
    return null;
  }
}
function bilinear(img, nw) {
  const nh = Math.max(1, Math.round((img.h * nw) / img.w));
  const d = new Float32Array(nw * nh);
  for (let y = 0; y < nh; y++) {
    const sy = ((y + 0.5) * img.h) / nh - 0.5;
    const y0 = Math.max(0, Math.min(img.h - 1, Math.floor(sy)));
    const y1 = Math.min(img.h - 1, y0 + 1);
    const fy = Math.max(0, sy - y0);
    for (let x = 0; x < nw; x++) {
      const sx = ((x + 0.5) * img.w) / nw - 0.5;
      const x0 = Math.max(0, Math.min(img.w - 1, Math.floor(sx)));
      const x1 = Math.min(img.w - 1, x0 + 1);
      const fx = Math.max(0, sx - x0);
      const a = img.d[y0 * img.w + x0] * (1 - fx) + img.d[y0 * img.w + x1] * fx;
      const b = img.d[y1 * img.w + x0] * (1 - fx) + img.d[y1 * img.w + x1] * fx;
      d[y * nw + x] = a * (1 - fy) + b * fy;
    }
  }
  return { w: nw, h: nh, d };
}
function stats(d) {
  let m = 0;
  for (let i = 0; i < d.length; i++) m += d[i];
  m /= d.length;
  let v = 0;
  for (let i = 0; i < d.length; i++) v += (d[i] - m) * (d[i] - m);
  return { m, s: Math.sqrt(v) };
}
// أعلى ارتباط (NCC) للقالب T داخل A
function bestMatch(A, T) {
  if (T.w > A.w || T.h > A.h) return -1;
  const tz = new Float32Array(T.d.length);
  const ts = stats(T.d);
  if (ts.s < 1e-3 || ts.s / Math.sqrt(T.d.length) < 6) return -1; // قالب مسطّح بلا تفاصيل
  for (let i = 0; i < T.d.length; i++) tz[i] = T.d[i] - ts.m;
  let best = -1;
  const win = new Float32Array(T.d.length);
  for (let y = 0; y <= A.h - T.h; y += 2) {
    for (let x = 0; x <= A.w - T.w; x += 2) {
      let k = 0;
      let m = 0;
      for (let j = 0; j < T.h; j++) for (let i = 0; i < T.w; i++) { const v = A.d[(y + j) * A.w + x + i]; win[k++] = v; m += v; }
      m /= win.length;
      let num = 0;
      let den = 0;
      for (let q = 0; q < win.length; q++) { const z = win[q] - m; num += z * tz[q]; den += z * z; }
      const c = num / (Math.sqrt(den) * ts.s + 1e-9);
      if (c > best) best = c;
    }
  }
  return best;
}
// هل B جزء (مقصوص/مقرّب) من A؟
function cropOf(A, B) {
  let best = -1;
  for (let f = 0.3; f <= 1.001; f += 0.1) {
    const T = bilinear(B, Math.max(8, Math.round(A.w * f)));
    const c = bestMatch(A, T);
    if (c > best) best = c;
  }
  return best;
}
const SAME = 0.65;

// يحذف الصور المكررة/المقصوصة من نفس الصورة. أي خطأ = نبقي كل الصور.
async function dedupePhotos(urls) {
  try {
    let sharp;
    try { sharp = (await import('sharp')).default; } catch (e) {
      const { execSync } = await import('node:child_process');
      const { createRequire } = await import('node:module');
      execSync('npm install sharp --no-save --prefix /tmp/sh', { stdio: 'ignore', timeout: 180000 });
      sharp = createRequire('/tmp/sh/')('sharp');
    }
    const imgs = [];
    for (const u of urls) {
      try {
        const r = await fetch(u, { headers: { ...UA, Referer: 'https://arriyadiyah.com/' } });
        if (!r.ok) { imgs.push(null); continue; }
        const buf = Buffer.from(await r.arrayBuffer());
        const o = await sharp(buf).greyscale().resize({ width: 96 }).raw().toBuffer({ resolveWithObject: true });
        imgs.push({ w: o.info.width, h: o.info.height, d: Float32Array.from(o.data) });
      } catch (e) { imgs.push(null); }
    }
    debug.push(`dedupe loaded ${imgs.filter(Boolean).length}/${urls.length} ` + imgs.map((m) => (m ? m.w + 'x' + m.h : 'x')).join(' '));
    const drop = new Set();
    for (let i = 0; i < urls.length; i++) {
      if (!imgs[i] || drop.has(i)) continue;
      for (let j = i + 1; j < urls.length; j++) {
        if (!imgs[j] || drop.has(j)) continue;
        // ندخل B داخل A (والعكس): الأكبر مساحة (الكاملة) هي التي نبقيها
        const aInB = cropOf(imgs[i], imgs[j]); // j جزء من i
        const bInA = cropOf(imgs[j], imgs[i]); // i جزء من j
        if (Math.max(aInB, bInA) > 0.6) debug.push(`dedupe pair ${i + 1}-${j + 1}: ${aInB.toFixed(2)} / ${bInA.toFixed(2)}`);
        if (aInB >= SAME && aInB >= bInA) { drop.add(j); debug.push(`dedupe: drop ${j + 1} (crop of ${i + 1}) ${aInB.toFixed(2)}`); }
        else if (bInA >= SAME) { drop.add(i); debug.push(`dedupe: drop ${i + 1} (crop of ${j + 1}) ${bInA.toFixed(2)}`); break; }
      }
    }
    debug.push(`dedupe removed ${drop.size} of ${urls.length}`);
    return urls.filter((_, i) => !drop.has(i));
  } catch (e) {
    debug.push('dedupe failed: ' + String(e.message || e).slice(0, 80));
    return urls;
  }
}
async function riyadiyahPhoto(l, maxPages = 70, extraTags = []) {
  const MAXT = process.env.TEST_PHOTO || Date.now() - (l.until || l.when) > 7 * 86400e3 ? 500 : 30; // لقب قديم (أو اختبار) يحتاج فحص مقالات أكثر للوصول لتاريخه
  const tag = AR_TAG[teams[l.id].name] || (/[\u0600-\u06FF]/.test(AR_ESPN[l.id] || '') ? AR_ESPN[l.id] : '');
  if (!tag) return null;
  const abs = (u) => (u.startsWith('//') ? 'https:' + u : u.startsWith('/') ? 'https://arriyadiyah.com' + u : u);
  const seen = {};
  const cands = [];
  let tried = 0;
  let stop = false;
  // صفحة وسم النادي قد تتأخر في إدراج المقال الجديد؛ نفحص معها وسم البطولة (fast_check.json → tags) فيظهر المقال فوراً
  const tagList = [tag, ...extraTags.filter(Boolean)];
  let ti = 0;
  for (let page = 1; ; page++) {
    if (tried >= MAXT) break;
    if (page > maxPages || stop) {
      if (++ti >= tagList.length) break;
      page = 1;
      stop = false;
    }
    const curTag = tagList[ti];
    if (!curTag) break;
    let html;
    try {
      html = await getHtml(`https://arriyadiyah.com/${/^\d+$/.test(String(curTag)) ? 'news/tags/' + curTag : 'tag/' + encodeURIComponent(curTag)}${page > 1 ? '?page=' + page : ''}`);
    } catch (e) {
      debug.push(`tag fetch failed ${curTag} p${page}`);
      page = maxPages; // ننتقل للوسم التالي
      continue;
    }
    const re = /<a[^>]+href="(?:https?:\/\/arriyadiyah\.com)?\/(\d{5,7})\/([^"]*)"[^>]*>([\s\S]*?)<\/a>/g;
    let m;
    while ((m = re.exec(html))) {
      const id = m[1];
      const slug = decodeURIComponent(m[2]).replace(/-/g, ' ');
      const title = clean(m[3]) || slug;
      if (seen[id]) continue;
      seen[id] = 1;
      if (!/تتويج|توج|توّج|لقب|رفع|الكأس|حفل|بطل|كأس|كاس|درع|سوبر|السوبر|نهائي|النهائي/.test(title + ' ' + slug)) continue; // سوبر/نهائي: مقال مثل «سوبر ثامن يدخل سجلّات رونالدو» فيه صور الكأس بلا كلمة تتويج في عنوانه؛ قبول الصورة يبقى بفحص الكأس
      // مقالات الجوائز الفردية («جوائز السوبر»، أفضل لاعب/حارس) تحمل صور كؤوس فردية لا صور تتويج الفريق
      if (/جوائز|جائزة|أفضل\s+(لاعب|حارس)|الحذاء|القفاز/.test(slug) && !/تتويج|توج|توّج|رفع/.test(slug)) continue; // نفحص العنوان في الرابط فقط: نص الرابط في الصفحة قد يحوي ملخصاً فيه كلمة «تتويجه»
      // مقالات التهاني وردود الفعل: صورتها الرئيسية كثيراً ما تكون صورة مركّبة عليها لقطة تغريدة أو نص، فلا تصلح صورة تتويج
      if (/تهان|يهنئ|هنأ|هنّأ|تهنئة|يبارك|مبروك|تغريد|ردود/.test(slug)) continue;
      if (tried >= MAXT) break;
      tried++;
      try {
        const art = await getHtml(`https://arriyadiyah.com/${id}/${m[2]}`);
        const d = art.match(/(\d{4})\.(\d{2})\.(\d{2})/);
        if (!d) continue;
        const ts = new Date(`${d[1]}-${d[2]}-${d[3]}T12:00:00Z`).getTime();
        if (ts < l.when - 1 * 24 * 3600e3) {
          stop = true;
          break;
        }
        if (ts > (l.until && l.until > l.when ? l.until : l.when) + 2 * 24 * 3600e3) continue; // الدوري: النافذة تمتد حتى آخر مباراة للبطل (حفل الرفع غالباً بعد الحسم)
        const t2 = slug + ' ' + title;
        let score = 0;
        if (/^\s*(حفل\s+)?تتويج\s+\S+\s*$/.test(slug)) score += 10;
        if (/^\s*تتويج/.test(slug) || /تتويج\s+\S+\s*$/.test(slug)) score += 6;
        if (/حفل\s+التتويج|يتوج|يتوّج|رفع\s+الكأس|رفع\s+الدرع|كأس\s+الدوري/.test(t2)) score += 4;
        if (/تتويج/.test(t2)) score += 3;
        if (/بطل/.test(t2)) score += 4; // «الهلال بطل كأس الملك»: عنوان مقال ما بعد النهائي مباشرة
        if (/السقوط|أزمة|صفقة|عقد|يخسر|يرحل|انسحب|ينسحب|مليون|مليار|دائرة|مشوار|أفكار|ترسم|تمهد|طريق|ليلة|يحتفل|احتفالات/.test(t2)) score -= 5;
        const og = art.match(/property="og:image"[^>]*content="([^"]+)"/) || art.match(/content="([^"]+)"[^>]*property="og:image"/);
        const all = [];
        const keys = {};
        const add = (u, alt) => {
          const h = u.match(/\/(\d+)_([0-9a-f]+)\.(jpe?g|png)/i);
          if (!h || Number(h[1]) < 800) return;
          if (keys[h[2]]) {
            // نفس الصورة بحجم آخر (مثلاً og بعرض 800 ثم صورة المقال بعرض 1024): نحتفظ بالأكبر ونستبقي وصف المقال
            const ex = all[keys[h[2]] - 1];
            if (Number(h[1]) > ex.w) {
              ex.w = Number(h[1]);
              ex.orig = abs(u).replace('//media', '/media');
              ex.url = abs(u).replace(/\/(\d+)_/, '/1200_').replace('//media', '/media');
            }
            if (alt && alt !== 'og' && (!ex.alt || ex.alt === 'og')) ex.alt = alt;
            return;
          }
          const fl = (imgFreq[h[2]] = imgFreq[h[2]] || []);
          if (!fl.includes(id) && fl.length < 6) fl.push(id);
          all.push({ url: abs(u).replace(/\/(\d+)_/, '/1200_').replace('//media', '/media'), orig: abs(u).replace('//media', '/media'), alt: alt || '', w: Number(h[1]) });
          keys[h[2]] = all.length;
        };
        if (og) add(og[1], 'og');
        for (const tg of art.match(/<img[^>]*>/gi) || []) {
          const src = tg.match(/(?:data-src|src)="([^"]*\/media\/thumb\/[^"]+)"/);
          if (!src) continue;
          const alt = (tg.match(/alt="([^"]*)"/) || [])[1] || '';
          const at = art.indexOf(tg);
          const cap = (art.slice(at, at + 900).match(/<figcaption[^>]*>([\s\S]*?)<\/figcaption>/) || [])[1] || '';
          add(src[1], clean(alt + ' ' + cap));
        }
        debug.push(`cand ${id} score ${score} imgs ${all.length} ${slug.slice(0, 40)}`);
        if (all.length) cands.push({ score, id, slug: m[2], all, ts }); // كل مقالات النافذة تدخل؛ الحكم على الكأس للفحص الآلي للصورة، والمقال الأعلى درجة تُعرض صوره أولاً
      } catch (e) {}
    }
  }
  // قسم «الصورة قصة» (ألبومات من عدة صور لنهائي البطولة): لا يظهر في وسم النادي، فنفحصه مباشرة
  try {
    const stopAt = l.when - 1 * 24 * 3600e3;
    const endAt = (l.until && l.until > l.when ? l.until : l.when) + 2 * 24 * 3600e3;
    let gTried = 0;
    gal: for (let gp = 1; gp <= 3; gp++) {
      let gh;
      try { gh = await getHtml(`https://arriyadiyah.com/gallery${gp > 1 ? '?&page=' + gp : ''}`); } catch (e) { debug.push(`gallery fetch failed p${gp}`); break; }
      const gre = /<a[^>]+href="(?:https?:\/\/arriyadiyah\.com)?\/(\d{5,7})\/([^"]*)"/g;
      let gm;
      while ((gm = gre.exec(gh))) {
        const id = gm[1];
        if (seen[id]) continue;
        seen[id] = 1;
        if (++gTried > 25) break gal;
        const art = await getHtml(`https://arriyadiyah.com/${id}/${gm[2]}`);
        const d = art.match(/(\d{4})\.(\d{2})\.(\d{2})/);
        if (!d) continue;
        const ts = new Date(`${d[1]}-${d[2]}-${d[3]}T12:00:00Z`).getTime();
        if (ts < stopAt) break gal;
        if (ts > endAt) continue;
        const body = clean(art.replace(/<script[\s\S]*?<\/script>/gi, ' '));
        const cap = body.split('الأكثر قراءة')[0].slice(0, 4000);
        if (!cap.includes(tag) || !/كأس|لقب|تتويج|بطل|السوبر|الدرع/.test(cap)) { debug.push(`gallery skip ${id} (no club/cup text)`); continue; }
        const all = [];
        const keys = {};
        for (const tg of art.match(/<img[^>]*>/gi) || []) {
          const src = tg.match(/(?:data-src|src)="([^"]*\/media\/thumb\/[^"]+)"/);
          if (!src) continue;
          const h = src[1].match(/\/(\d+)_([0-9a-f]+)\.(jpe?g|png)/i);
          if (!h || Number(h[1]) < 800 || keys[h[2]]) continue;
          const alt = (tg.match(/alt="([^"]*)"/) || [])[1] || '';
          all.push({ url: abs(src[1]).replace(/\/(\d+)_/, '/1200_').replace('//media', '/media'), orig: abs(src[1]).replace('//media', '/media'), alt: clean(alt), w: Number(h[1]) });
          keys[h[2]] = 1;
        }
        debug.push(`gallery cand ${id} imgs ${all.length} ${decodeURIComponent(gm[2]).slice(0, 30)}`);
        if (all.length) cands.push({ score: 0, id, slug: gm[2], all, ts });
      }
    }
  } catch (e) { debug.push('gallery err ' + String(e.message || e).slice(0, 80)); }
  if (!cands.length) return null;
  cands.sort((a, b) => b.score - a.score || b.all.length - a.all.length || a.ts - b.ts);
  // شرط أساسي: الكأس/الدرع ظاهر. لا نقبل صورة إلا إذا وصفها أو تعليقها يذكر الكأس أو الدرع أو رفعه/استلامه.
  // (كلمات عامة مثل «تتويج» و«احتفال» لا تكفي لأنها قد تصف صورة بلا كأس). ولا نرجع لصور بلا كأس إن لم نجد.
  const trophy = (x) => /كأس|الكأس|الكاس|درع|الدرع|يرفع|رفع|يحمل|حمل|يستلم|استلام|تسلم|يتسلم|كؤوس|trophy|cup/i.test(x.alt);
  let best = null;
  let flagged = [];
  for (const c of cands) {
    // 1) فحص الصورة نفسها بالنموذج: تُقبل إن كان احتمال الكأس ≥ 0.5، أو ≥ 0.3 مع وصف يذكر الكأس
    const scored = [];
    let clipOk = false;
    for (const x0 of c.all.slice(0, 14)) {
      if (isGeneric(x0.url) || isGeneric(x0.orig)) { debug.push(`skip generic ${c.id}`); continue; }
      if (/جائزة|جوائز|أفضل\s+(لاعب|حارس|مدافع)|هداف|القفاز|الحذاء/.test(x0.alt || '') && !/تتويج|يرفع|رفع/.test(x0.alt || '')) { debug.push(`skip alt ${c.id}: ${(x0.alt || '').slice(0, 60)}`); continue; } // كأس فردي لا كأس الفريق
      const wu = await workingUrl(x0);
      if (!wu) { debug.push(`skip nourl ${c.id}: ${String(x0.url).slice(-30)}`); continue; }
      const x = { ...x0, url: wu };
      const sc = await cupScore(x.url);
      if (sc !== null) clipOk = true;
      scored.push({ x, sc });
    }
    // 2) إن تعذّر النموذج كلياً: نرجع لفحص الوصف النصي فقط
    const f = clipOk
      ? scored.filter(({ sc }) => sc && sc.o >= CUP_O_MIN && sc.b >= CUP_B_MIN && (sc.c >= CUP_C_MIN || (sc.c >= 0.05 && sc.b >= 0.6))).sort((a, b) => b.sc.b - a.sc.b).map((o) => ({ ...o.x, _b: o.sc.b }))
      : c.all.filter(trophy);
    debug.push(`cup scores ${c.id}: ` + scored.map((o) => (o.sc === null ? 'x' : (o.x.url.match(/_([0-9a-f]+)\.\w+$/) || [])[1] + '=' + o.sc.o + '/' + o.sc.b + '/' + o.sc.c)).join(' ') + ` -> kept ${f.length}`);
    // نجمع الصور المقبولة من كل مقالات التتويج في النافذة (لا نقف عند أول مقال)، وصور أفضل مقال أولاً
    if (f.length) {
      if (!best) best = c;
      f.forEach((x) => {
        const hk = (String(x.url).match(/_([0-9a-f]{6,})\.(?:jpe?g|png)/i) || [])[1] || x.url;
        if (!flagged.some((y) => ((String(y.url).match(/_([0-9a-f]{6,})\.(?:jpe?g|png)/i) || [])[1] || y.url) === hk)) flagged.push(x);
      });
    }
  }
  if (!best) {
    debug.push(`no trophy-captioned photos in ${cands.length} articles`);
    return null;
  }
  // الأوضح كأساً أولاً (فالبطاقة تعرض الأقوى)، والصور الحدّية في آخر المعرض
  flagged.sort((a, b) => (b._b || 0) - (a._b || 0));
  const list = flagged.slice(0, 10);
  debug.push(`picked ${best.id} score ${best.score} imgs ${best.all.length} flagged ${flagged.length}`);
  const urls = await dedupePhotos(list.map((x) => x.url));
  return { v: 7, url: urls[0], credit: 'صحيفة الرياضية', source: `https://arriyadiyah.com/${best.id}`, all: urls, ts: best.ts, at: Date.now() };
}
// وضع الاختبار: TEST_PHOTO='id|when,id|when' يجرّب اختيار صورة نهائيات قديمة ويكتبها في photo_test.json فقط
// (يقرؤه «القسم التجريبي» في التطبيق)، ولا يلمس stats.json ولا كرت «آخر بطولة»
if (process.env.TEST_PHOTO) {
  const items = [];
  for (const spec of process.env.TEST_PHOTO.split(',').map((x) => x.trim()).filter(Boolean)) {
    const [tid, tw, tl] = spec.split('|');
    const when = Number(tw);
    const p = prev.find((x) => x.id === tid && Math.abs(x.when - when) < 2 * 86400e3) || {};
    const ph = await riyadiyahPhoto({ id: tid, when });
    items.push({ id: tid, label: p.label || tl || '', when, opp: p.opp || '', score: p.score || '', pts: p.pts || 0, mid: p.mid, slug: p.slug, isHome: p.isHome, oppId: p.oppId, oppLogo: p.oppLogo, gf: p.gf, ga: p.ga, photo: ph });
    console.log('TEST_RESULT ' + JSON.stringify({ club: teams[tid] && teams[tid].name, photo: ph, debug: debug.filter((d) => /^(cup scores|picked|no trophy|cand )/.test(d)) }));
    debug.length = 0;
  }
  writeFileSync('photo_test.json', JSON.stringify({ updated: Date.now(), items }));
  process.exit(0);
}
let old = null;
try {
  old = JSON.parse(readFileSync('stats.json', 'utf8')).last;
} catch (e) {}
if (last) {
  const same = old && old.id === last.id && old.label === last.label && old.photo && old.photo.v === 7 && Math.abs(old.when - last.when) < 36 * 3600e3;
  // لقب الدوري: نعيد البحث كل ~50 دقيقة حتى 3 أيام بعد آخر مباراة للبطل (قد يأتي حفل الرفع بعد الحسم بأسابيع)
  const refresh = last.until && Date.now() < last.until + 3 * 86400e3 && (!old || !old.photo || Date.now() - (old.photo.at || 0) > 50 * 60e3);
  if (same && !refresh) last.photo = old.photo;
  else last.photo = (await riyadiyahPhoto(last)) || (same ? old.photo : null) || (await findPhoto(last));
}

// أحدث صور تتويج لكل نادٍ (آخر 6 أيام): يستخدمها التطبيق لبطولات يكتشفها هو من Sofascore (العربية/الخليج/السوبر...)
let oldRecent = {};
try {
  oldRecent = JSON.parse(readFileSync('stats.json', 'utf8')).recent || {};
} catch (e) {}
const recent = {};
// نادٍ فاز بنهائي اليوم، أو مدرج في fast_check.json (ids + until): نفحص صور تتويجه كل 10 دقائق بدل 30 ليظهر المقال فور نشره
let fastIds = {};
let fastTags = [];
try {
  const fc = JSON.parse(readFileSync('fast_check.json', 'utf8'));
  if (fc && Number(fc.until) > Date.now()) { (fc.ids || []).forEach((i) => { fastIds[String(i)] = 1; }); fastTags = Array.isArray(fc.tags) ? fc.tags : []; }
} catch (e) {}
games.forEach((g) => { if (g.official !== false && isFinalRound(g.round) && g.won === true && Date.now() - g.when < 24 * 3600e3) fastIds[String(g.id)] = 1; });
for (const id of ids) {
  const o = oldRecent[id];
  if (o && Date.now() - o.checked < (fastIds[id] ? 9 : 30) * 60e3) {
    recent[id] = o;
    continue;
  }
  let ph = null;
  try {
    ph = await riyadiyahPhoto({ id, when: Date.now() - 1 * 24 * 3600e3 }, 4, fastIds[id] ? fastTags : []);
  } catch (e) {}
  // لا نفقد صورة سبق التقاطها: المقال يخرج من نافذة الفحص (يومان) لكن اللقب يبقى معروضاً، والتطبيق يطابق تاريخ الصورة مع تاريخ اللقب
  // ندمج مع الصور المقبولة سابقاً لنفس اللقب (فشل جلب صورة مؤقتاً أو خروج مقال من صفحات الوسم لا يُسقط صورة سبق قبولها)
  // مقال جديد عن النادي بعد اللقب (مثل مؤتمر صحفي) لا يمسح صور اللقب: نبقي صور اللقب أولاً وتاريخه الأقدم، ونضيف الجديدة بعدها
  const keyOf = (u) => (String(u).match(/_([0-9a-f]{6,})\.\w+$/) || [])[1] || u;
  const sameTitle = !!(ph && o && o.url && o.all && o.all.length && o.ts && Math.abs(o.ts - ph.ts) < 3 * 24 * 3600e3);
  const mergedAll = ph ? (() => {
    if (!sameTitle) return ph.all.slice(0, 10);
    const seen = new Set(o.all.map(keyOf));
    return o.all.concat(ph.all.filter((u) => !seen.has(keyOf(u)))).slice(0, 10);
  })() : null;
  // سجل الألقاب السابقة: مقال جديد عن لقب/حدث آخر يحل محل الحالي، لكن نحفظ القديم في hist ليختار التطبيق منه ما يطابق تاريخ اللقب
  const core = (e) => ({ ts: e.ts, url: e.url, all: e.all, source: e.source, credit: e.credit });
  const histOf = (cur, prevE) => {
    const out = [];
    const add = (e) => { if (e && e.url && e.all && e.all.length && e.source && e.source !== cur && !out.some((x) => x.source === e.source)) out.push(core(e)); };
    add(prevE);
    ((prevE && prevE.hist) || []).forEach(add);
    // نحتفظ بالألقاب السابقة حسب العمر لا حسب العدد: تبقى 90 يومًا (حتى 12 سجلًا)، فلا تُزاح بمقالات جديدة عن النادي
    return out.filter((e) => e.ts && Date.now() - e.ts < 90 * 86400e3).slice(0, 12);
  };
  if (ph) {
    const cur = sameTitle ? o.source : ph.source;
    const hist = histOf(cur, sameTitle ? { hist: o.hist } : o);
    recent[id] = sameTitle
      ? { checked: Date.now(), ts: Math.min(o.ts, ph.ts), url: mergedAll[0], all: mergedAll, source: o.source, credit: o.credit, hist }
      : { checked: Date.now(), ts: ph.ts, url: ph.url, all: mergedAll, source: ph.source, credit: ph.credit, hist };
    if (!hist.length) delete recent[id].hist;
  } else {
    recent[id] = o && o.url ? { ...o, checked: Date.now() } : { checked: Date.now() };
  }
}
// فحص مستقل: نعيد حساب جدول الدوري من مبارياتنا ونقارنه بجدول ESPN الرسمي (أي فرق يظهر في debug)
try {
  let okN = 0;
  entries.forEach((e) => {
    const id = String(e.team && e.team.id);
    const mine = { p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0 };
    games.filter((g) => g.key === 'league' && g.id === id).forEach((g) => {
      mine.p++; mine.gf += g.gf; mine.ga += g.ga;
      if (g.gf > g.ga) { mine.w++; mine.pts += 3; } else if (g.gf === g.ga) { mine.d++; mine.pts += 1; } else mine.l++;
    });
    const off = { p: stat(e, 'gamesPlayed'), w: stat(e, 'wins'), d: stat(e, 'ties'), l: stat(e, 'losses'), gf: stat(e, 'pointsFor'), ga: stat(e, 'pointsAgainst'), pts: stat(e, 'points') };
    const bad = Object.keys(mine).filter((k) => Number.isFinite(off[k]) && off[k] !== mine[k]);
    if (!bad.length) okN++;
    else debug.push('league check MISMATCH ' + (e.team.displayName || id) + ': ' + bad.map((k) => `${k} ours ${mine[k]} espn ${off[k]}`).join(', '));
  });
  debug.push(`league check: ${okN}/${entries.length} clubs match ESPN standings`);
} catch (e) {
  debug.push('league check failed: ' + String(e.message || e).slice(0, 80));
}
try {
  // أقرب مباريات دوري قادمة (لمعرفة متى نختبر التحديث)
  const up = [];
  (await season(y, false)).forEach((x) => x.events.forEach((ev) => {
    if (x.c.key !== 'league') return;
    const s0 = statusOf(ev);
    if (isDone(s0)) return;
    const w = new Date(ev.date).getTime();
    if (w > Date.now() - 3 * 3600e3) up.push(w + '|' + (ev.name || ''));
  }));
  debug.push('next league: ' + [...new Set(up)].sort().slice(0, 6).map((u) => new Date(Number(u.split('|')[0])).toISOString() + ' ' + u.split('|')[1]).join(' ;; '));
} catch (e) {
  debug.push('next league failed: ' + String(e.message || e).slice(0, 60));
}
debug.push('rounds seen: ' + JSON.stringify(ROUNDS));
debug.push('recent photos: ' + Object.values(recent).filter((x) => x.url).length);

try {
  const ks = Object.keys(cupCache);
  if (ks.length > 600) ks.slice(0, ks.length - 600).forEach((k) => delete cupCache[k]);
  const fk = Object.keys(imgFreq);
  if (fk.length > 3000) fk.slice(0, fk.length - 3000).forEach((k) => delete imgFreq[k]);
  writeFileSync('cup_cache.json', JSON.stringify({ s: cupCache, f: imgFreq }));
} catch (e) {}
writeFileSync(
  'stats.json',
  JSON.stringify({ updated: Date.now(), year: y, teams, games, leagueChamp, leagueChampWhen, last, recent, debug, finals: Object.values(finals).sort((a, b) => a.when - b.when), prev })
);
console.log('teams', ids.length, 'games', games.length, 'prev titles', prev.length);
