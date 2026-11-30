// نموذج توقع نقاط الفانتزي (نفس الملف يُستخدم في التطبيق والاختبار على الجولات الماضية)
// سجل اللاعب في مباراة: { m, g, a, s, yc, rc, pm, og, ps, r, b, gc }

export const isBack = (pos) => pos === 'G' || pos === 'D';

// نقاط المباراة مقسّمة: att (أهداف وصناعة)، cs (شباك نظيفة)، gp (خصم الأهداف المستقبلة)، oth (دقائق وتصديات وبطاقات ومكافأة)
export function parts(r, pos) {
  if (!r || !r.m) return { att: 0, cs: 0, gp: 0, oth: 0 };
  const back = isBack(pos);
  const att = r.g * (back ? 6 : pos === 'M' ? 5 : 4) + r.a * 3;
  const cs = r.m >= 60 && r.gc === 0 ? (back ? 4 : pos === 'M' ? 1 : 0) : 0;
  const gp = back ? -Math.floor(r.gc / 2) : 0;
  let oth = r.m >= 60 ? 2 : 1;
  if (pos === 'G') oth += Math.floor(r.s / 3) + 5 * r.ps;
  oth -= r.yc + 3 * r.rc + 2 * r.og + 2 * r.pm;
  oth += r.b || 0;
  return { att, cs, gp, oth };
}
export const pointsOf = (r, pos) => {
  const p = parts(r, pos);
  return p.att + p.cs + p.gp + p.oth;
};

const W5 = [5, 4, 3, 2, 1];

// hist: قائمة مباريات منتهية مرتبة من الأقدم إلى الأحدث: { t, ht, at, hs, as, P: { pid: {pos, ...stats} } }
// يعيد دالة predict(pid, pos, teamId, oppId, home) = نقاط متوقعة
export function buildModel(hist, opt = {}) {
  const o = { K: 2, decay: 0.85, nPlayed: 6, beta: 0.6, gamma: 0.6, home: 1, useOpp: true, useAvail: true, ...opt };
  // ---- متوسطات المراكز ----
  const base = {};
  ['G', 'D', 'M', 'F'].forEach((k) => { base[k] = { att: 0, cs: 0, gp: 0, oth: 0, n: 0 }; });
  hist.forEach((e) => {
    Object.keys(e.P).forEach((pid) => {
      const r = e.P[pid];
      if (!r.m || !base[r.pos]) return;
      const p = parts(r, r.pos);
      const b = base[r.pos];
      b.att += p.att; b.cs += p.cs; b.gp += p.gp; b.oth += p.oth; b.n += 1;
    });
  });
  ['G', 'D', 'M', 'F'].forEach((k) => {
    const b = base[k];
    if (b.n) { b.att /= b.n; b.cs /= b.n; b.gp /= b.n; b.oth /= b.n; } else { b.att = 0.3; b.cs = 0.5; b.gp = 0; b.oth = 1.5; }
  });
  // ---- قوة الفرق ----
  const T = {}; // id -> { gf, ga, n }
  let totG = 0;
  let totN = 0;
  let homeG = 0;
  let awayG = 0;
  hist.forEach((e) => {
    [[e.ht, e.hs, e.as], [e.at, e.as, e.hs]].forEach(([id, f, a]) => {
      const t = T[id] || (T[id] = { gf: 0, ga: 0, n: 0 });
      t.gf += f; t.ga += a; t.n += 1;
    });
    totG += e.hs + e.as; totN += 2; homeG += e.hs; awayG += e.as;
  });
  const g0 = totN ? totG / totN : 1.3;
  const H = o.home && awayG > 0 ? Math.sqrt((homeG + 5) / (awayG + 5)) : 1;
  const rate = (id, key) => {
    const t = T[id];
    const n = t ? t.n : 0;
    const s = t ? t[key] : 0;
    return (s + 3 * g0) / (n + 3); // انكماش نحو المتوسط
  };
  // ---- سجل كل لاعب ----
  const byP = {}; // pid -> [{ t, m, parts, team }]
  const teamMatches = {}; // team -> [{t, P}]
  hist.forEach((e) => {
    [e.ht, e.at].forEach((id) => { (teamMatches[id] || (teamMatches[id] = [])).push(e); });
  });
  const teamOfP = {};
  hist.forEach((e) => {
    Object.keys(e.P).forEach((pid) => {
      const r = e.P[pid];
      teamOfP[pid] = r.team;
      if (!r.m) return;
      (byP[pid] || (byP[pid] = [])).push({ t: e.t, parts: parts(r, r.pos), m: r.m });
    });
  });
  const avail = (pid, team) => {
    const ms = (teamMatches[team] || []).slice(-5).reverse();
    if (!ms.length) return 0.5;
    let s = 0;
    let w = 0;
    ms.forEach((e, i) => {
      const r = e.P[pid];
      w += W5[i];
      if (r && r.m > 0) s += W5[i] * (r.m >= 60 ? 1 : 0.6);
    });
    return w ? s / w : 0.5;
  };
  const predict = (pid, pos, team, opp, home) => {
    const b = base[pos] || base.M;
    const list = (byP[pid] || []).slice(-o.nPlayed).reverse();
    let W = 0;
    const acc = { att: 0, cs: 0, gp: 0, oth: 0 };
    list.forEach((x, i) => {
      const w = Math.pow(o.decay, i);
      W += w;
      acc.att += w * x.parts.att; acc.cs += w * x.parts.cs; acc.gp += w * x.parts.gp; acc.oth += w * x.parts.oth;
    });
    const est = {
      att: (acc.att + o.K * b.att) / (W + o.K),
      cs: (acc.cs + o.K * b.cs) / (W + o.K),
      gp: (acc.gp + o.K * b.gp) / (W + o.K),
      oth: (acc.oth + o.K * b.oth) / (W + o.K),
    };
    let a = o.useAvail ? avail(pid, team) : 1;
    if (!list.length) a = Math.min(a, 0.35);
    let attF = 1;
    let csF = 1;
    let gcF = 1;
    if (o.useOpp) {
      const hv = home ? H : 1 / H;
      const oppGA = rate(opp, 'ga');
      const oppGF = rate(opp, 'gf') * (home ? 1 / H : H); // الخصم يسجّل أقل خارج أرضه
      attF = Math.pow(oppGA / g0, o.beta) * hv;
      csF = Math.pow(g0 / oppGF, o.gamma);
      gcF = Math.pow(oppGF / g0, o.gamma);
    }
    return a * (est.att * attF + est.cs * csF + est.gp * gcF + est.oth);
  };
  predict.base = base;
  predict.g0 = g0;
  predict.H = H;
  return predict;
}

// النموذج القديم (للمقارنة): متوسط آخر 3 مباريات لُعبت، مع انكماش نحو متوسط المركز
export function buildOld(hist) {
  const posAvg = { G: [0, 0], D: [0, 0], M: [0, 0], F: [0, 0] };
  const byP = {};
  hist.forEach((e) => {
    Object.keys(e.P).forEach((pid) => {
      const r = e.P[pid];
      if (!r.m || !posAvg[r.pos]) return;
      const p = pointsOf(r, r.pos);
      posAvg[r.pos][0] += p; posAvg[r.pos][1] += 1;
      (byP[pid] || (byP[pid] = [])).push(p);
    });
  });
  const base = {};
  ['G', 'D', 'M', 'F'].forEach((k) => { base[k] = posAvg[k][1] ? posAvg[k][0] / posAvg[k][1] : 3; });
  return (pid, pos) => {
    const a = (byP[pid] || []).slice(-3);
    const n = a.length;
    const prior = base[pos] || 3;
    if (!n) return prior * 0.8;
    return (a.reduce((x, y) => x + y, 0) + prior * (4 - n)) / 4;
  };
}
