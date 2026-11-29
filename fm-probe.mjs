import fs from 'fs';
const H = { 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15', accept: 'application/json' };
const out = { leagues: {} };
const names = ['Qatar Stars League', 'UAE Pro League', 'Egyptian Premier League', 'Botola Pro', 'Ligue 1 Algeria', 'Tunisian Ligue 1', 'Super Lig', 'Liga Portugal', 'Belgian Pro League', 'Scottish Premiership', 'MLS', 'Championship', 'Liga MX', 'Brasileirao', 'Argentine Liga Profesional', 'J1 League', 'Iraq Stars League', 'Jordanian Pro League', 'Kuwait Premier League', 'Saudi First Division', 'Rwanda Premier League'];
for (const n of names) {
  try {
    const j = await (await fetch('https://apigw.fotmob.com/searchapi/suggest?term=' + encodeURIComponent(n) + '&lang=en', { headers: H })).json();
    const arr = [];
    for (const g of j.leagueSuggest || []) for (const o of g.options || []) arr.push(o.text + ' ' + JSON.stringify(o.payload || {}).slice(0, 80));
    out.leagues[n] = arr.slice(0, 3);
  } catch (e) { out.leagues[n] = String(e.message); }
}
try {
  const r = await fetch('https://www.fotmob.com/api/data/leagues?id=9906', { headers: H }); const t = await r.text();
  out.league = { s: r.status, len: t.length, head: t.slice(0, 600) };
  const jj = JSON.parse(t); out.leagueKeys = Object.keys(jj);
  const tb = jj.table || jj.tableData; out.tableKeys = tb ? JSON.stringify(tb).slice(0, 600) : null;
} catch (e) { out.league = String(e.message); }
try {
  const r = await fetch('https://www.fotmob.com/api/data/teams?id=10205', { headers: H }); const t = await r.text();
  const jj = JSON.parse(t); out.teamKeys = Object.keys(jj); out.squad = JSON.stringify(jj.squad).slice(0, 900);
} catch (e) { out.team = String(e.message); }
fs.writeFileSync('fm_probe.json', JSON.stringify(out, null, 1)); console.log('ok');
