// يجمع بيانات مباريات دوري روشن (دقائق وأهداف لكل لاعب) ثم يختبر نموذج التوقع الجديد على الجولات الماضية
import fs from 'fs';
import { buildModel, buildOld, pointsOf } from './fantasy/xpModel.mjs';

const API = 'https://api.sofascore.com/api/v1';
const TID = 955;
const HDR = { 'user-agent': 'Mozilla/5.0', accept: 'application/json' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(u, tries = 4) {
  let last = '';
  for (let i = 0; i < tries; i += 1) {
    try {
      const r = await fetch(u, { headers: HDR });
      if (r.ok) return await r.json();
      last = 'HTTP ' + r.status;
      if (r.status === 404) throw new Error(last);
    } catch (e) { last = String(e.message || e); if (last === 'HTTP 404') throw e; }
    await sleep(900 * (i + 1));
  }
  throw new Error(last + ' ' + u);
}

const FILE = 'fantasy/events.json';
const SYN = process.argv.includes('--synthetic');
let store = { sid: 0, cur: 0, events: [] };
if (fs.existsSync(FILE)) { try { store = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (e) { /* جديد */ } }

async function buildEvent(e) {
  const [lu, inc] = await Promise.all([get(`${API}/event/${e.id}/lineups`), get(`${API}/event/${e.id}/incidents`).catch(() => ({ incidents: [] }))]);
  const incs = inc.incidents || [];
  const hasInc = incs.length > 0;
  const P = {};
  const side = (arr, gc, team) => {
    (arr || []).forEach((x) => {
      if (!x.player) return;
      const st = x.statistics || {};
      P[x.player.id] = {
        pos: x.position || x.player.position || 'M', team, sub: !!x.substitute,
        m: Number(st.minutesPlayed || 0), g: hasInc ? 0 : Number(st.goals || 0), a: hasInc ? 0 : Number(st.goalAssist || 0),
        s: Number(st.saves || 0), yc: 0, rc: 0, pm: 0, og: hasInc ? 0 : Number(st.ownGoals || 0), ps: Number(st.penaltySave || 0),
        r: Number(st.rating || 0), b: 0, gc: Number(gc || 0),
      };
    });
  };
  side(lu.home && lu.home.players, e.as, e.ht);
  side(lu.away && lu.away.players, e.hs, e.at);
  incs.forEach((i) => {
    const pid = i.player && i.player.id;
    if (!pid || !P[pid]) return;
    if (i.incidentType === 'goal') {
      if (i.incidentClass === 'ownGoal') P[pid].og += 1;
      else { P[pid].g += 1; const a = i.assist1 && i.assist1.id; if (a && P[a]) P[a].a += 1; }
    } else if (i.incidentType === 'card') {
      if (i.incidentClass === 'yellow') P[pid].yc += 1; else P[pid].rc += 1;
    } else if (i.incidentType === 'inGamePenalty' && /miss/i.test(i.incidentClass || '')) P[pid].pm += 1;
  });
  const rated = Object.keys(P).filter((k) => P[k].r > 0 && P[k].m > 0).sort((a, b) => P[b].r - P[a].r);
  [3, 2, 1].forEach((b, idx) => { if (rated[idx]) P[rated[idx]].b = b; });
  return P;
}

async function collect() {
  const ss = await get(`${API}/unique-tournament/${TID}/seasons`);
  const sid = ss.seasons[0].id;
  const rr = await get(`${API}/unique-tournament/${TID}/season/${sid}/rounds`);
  const cur = (rr.currentRound && rr.currentRound.round) || 1;
  if (store.sid !== sid) store = { sid, cur, events: [] };
  store.cur = cur;
  const have = new Set(store.events.map((x) => x.id));
  let added = 0;
  for (let r = 1; r <= cur; r += 1) {
    let j;
    try { j = await get(`${API}/unique-tournament/${TID}/season/${sid}/events/round/${r}`); } catch (e) { console.log('round', r, 'failed', e.message); continue; }
    const evs = (j.events || []).filter((e) => e.status && e.status.type === 'finished' && !have.has(e.id));
    for (let i = 0; i < evs.length; i += 4) {
      await Promise.all(evs.slice(i, i + 4).map(async (e) => {
        try {
          const P = await buildEvent({ id: e.id, ht: e.homeTeam.id, at: e.awayTeam.id, hs: e.homeScore.current, as: e.awayScore.current });
          store.events.push({ id: e.id, round: r, t: (e.startTimestamp || 0) * 1000, ht: e.homeTeam.id, at: e.awayTeam.id, hs: e.homeScore.current, as: e.awayScore.current, P });
          added += 1;
        } catch (err) { console.log('event', e.id, 'failed', err.message); }
      }));
      await sleep(300);
    }
    console.log('round', r, 'ok, total events', store.events.length);
  }
  fs.mkdirSync('fantasy', { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(store));
  console.log('collected', added, 'new events; total', store.events.length, 'season', sid, 'cur', cur);
}

function synthetic() {
  const events = [];
  let id = 1;
  const rnd = (() => { let s = 7; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; })();
  for (let r = 1; r <= 10; r += 1) {
    for (let k = 0; k < 8; k += 1) {
      const ht = 1 + k * 2;
      const at = 2 + k * 2;
      const hs = Math.floor(rnd() * 4);
      const as = Math.floor(rnd() * 3);
      const P = {};
      [[ht, as], [at, hs]].forEach(([team, gc]) => {
        for (let i = 0; i < 14; i += 1) {
          const pos = i === 0 ? 'G' : i < 5 ? 'D' : i < 9 ? 'M' : 'F';
          P[team * 100 + i] = { pos, team, sub: i > 10, m: i > 11 && rnd() < 0.7 ? 0 : 90, g: rnd() < 0.08 ? 1 : 0, a: rnd() < 0.08 ? 1 : 0, s: pos === 'G' ? 3 : 0, yc: 0, rc: 0, pm: 0, og: 0, ps: 0, r: 6 + rnd() * 2, b: 0, gc };
        }
      });
      events.push({ id: id++, round: r, t: r * 1e9 + k, ht, at, hs, as, P });
    }
  }
  store = { sid: 1, cur: 10, events };
}

function pearson(x, y) {
  const n = x.length;
  const mx = x.reduce((a, b) => a + b, 0) / n;
  const my = y.reduce((a, b) => a + b, 0) / n;
  let sxy = 0; let sx = 0; let sy = 0;
  for (let i = 0; i < n; i += 1) { sxy += (x[i] - mx) * (y[i] - my); sx += (x[i] - mx) ** 2; sy += (y[i] - my) ** 2; }
  return sx && sy ? sxy / Math.sqrt(sx * sy) : 0;
}

function backtest() {
  const evs = store.events.slice().sort((a, b) => a.t - b.t);
  const rounds = [...new Set(evs.map((e) => e.round))].sort((a, b) => a - b);
  const variants = {
    'قديم (آخر 3 مباريات)': { old: true },
    'جديد: احتمال اللعب فقط': { opt: { useOpp: false } },
    'جديد: + المنافس والأرض (0.6)': { opt: { beta: 0.6, gamma: 0.6 } },
    'جديد: المنافس 0.3': { opt: { beta: 0.3, gamma: 0.3 } },
    'جديد: المنافس 1.0': { opt: { beta: 1.0, gamma: 1.0 } },
    'جديد: بدون أرض': { opt: { home: 0 } },
    'جديد: آخر 4 مباريات': { opt: { nPlayed: 4 } },
    'جديد: آخر 8 مباريات': { opt: { nPlayed: 8 } },
    'جديد: انكماش 4': { opt: { K: 4 } },
  };
  const res = {};
  Object.keys(variants).forEach((k) => { res[k] = { n: 0, ae: 0, se: 0, px: [], py: [], team: [], top30: [] }; });
  const oracle = [];
  const used = [];
  rounds.forEach((R) => {
    if (R < 5) return;
    const hist = evs.filter((e) => e.round < R);
    const target = evs.filter((e) => e.round === R);
    if (hist.length < 30 || !target.length) return;
    used.push(R);
    // عالم اللاعبين: كل من ظهر مع فريقه سابقاً + من ظهر في مباريات الجولة
    const team = {};
    const posOf = {};
    hist.forEach((e) => Object.keys(e.P).forEach((pid) => { team[pid] = e.P[pid].team; posOf[pid] = e.P[pid].pos; }));
    const fix = [];
    target.forEach((e) => {
      Object.keys(e.P).forEach((pid) => { if (!(pid in team)) { team[pid] = e.P[pid].team; posOf[pid] = e.P[pid].pos; } });
      fix.push({ team: e.ht, opp: e.at, home: true, e });
      fix.push({ team: e.at, opp: e.ht, home: false, e });
    });
    const rows = [];
    Object.keys(team).forEach((pid) => {
      const f = fix.find((x) => x.team === team[pid]);
      if (!f) return;
      const r = f.e.P[pid];
      rows.push({ pid, pos: posOf[pid], team: team[pid], opp: f.opp, home: f.home, actual: r ? pointsOf(r, r.pos || posOf[pid]) : 0 });
    });
    const sel = (key) => {
      const by = { G: 1, D: 4, M: 4, F: 2 };
      const cnt = {}; const club = {};
      const sorted = rows.slice().sort((a, b) => b[key] - a[key]);
      const xi = [];
      sorted.forEach((x) => {
        if ((cnt[x.pos] || 0) >= by[x.pos] || (club[x.team] || 0) >= 3) return;
        cnt[x.pos] = (cnt[x.pos] || 0) + 1; club[x.team] = (club[x.team] || 0) + 1; xi.push(x);
      });
      const sum = xi.reduce((a, b) => a + b.actual, 0) + (xi[0] ? xi[0].actual : 0);
      return sum;
    };
    rows.forEach((x) => { x.oracle = x.actual; });
    oracle.push(sel('oracle'));
    Object.keys(variants).forEach((name) => {
      const v = variants[name];
      const pred = v.old ? buildOld(hist) : buildModel(hist, v.opt);
      rows.forEach((x) => { x.p = v.old ? pred(x.pid, x.pos) : pred(x.pid, x.pos, x.team, x.opp, x.home); });
      const R_ = res[name];
      rows.forEach((x) => { R_.n += 1; R_.ae += Math.abs(x.p - x.actual); R_.se += (x.p - x.actual) ** 2; R_.px.push(x.p); R_.py.push(x.actual); });
      R_.team.push(sel('p'));
      const top = rows.slice().sort((a, b) => b.p - a.p).slice(0, 30);
      R_.top30.push(top.reduce((a, b) => a + b.actual, 0) / top.length);
    });
  });
  const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
  const out = [];
  out.push(`# اختبار نموذج التوقع على الجولات الماضية`);
  out.push(`الجولات المختبَرة: ${used.join(', ')} (من ${store.events.length} مباراة)`);
  out.push(`\nأفضل فريق ممكن (لو عرفنا النتائج مسبقاً): متوسط ${avg(oracle).toFixed(1)} نقطة في الجولة\n`);
  out.push('| النموذج | الخطأ المتوسط | الارتباط | أفضل 30 (متوسط نقاطهم) | فريق مثالي 4-4-2 بالتوقع |');
  out.push('|---|---|---|---|---|');
  const summary = {};
  Object.keys(variants).forEach((name) => {
    const R_ = res[name];
    const row = { mae: R_.ae / R_.n, rmse: Math.sqrt(R_.se / R_.n), r: pearson(R_.px, R_.py), top30: avg(R_.top30), team: avg(R_.team) };
    summary[name] = row;
    out.push(`| ${name} | ${row.mae.toFixed(3)} | ${row.r.toFixed(3)} | ${row.top30.toFixed(2)} | ${row.team.toFixed(1)} |`);
  });
  fs.writeFileSync('fantasy/backtest.md', out.join('\n'));
  fs.writeFileSync('fantasy/backtest.json', JSON.stringify({ used, oracle: avg(oracle), summary }, null, 1));
  console.log(out.join('\n'));
}

if (SYN) synthetic(); else await collect();
backtest();
