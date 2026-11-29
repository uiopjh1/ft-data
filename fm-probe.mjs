import fs from 'fs';
const H = { 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15', accept: 'application/json' };
const out = {};
const j = await (await fetch('https://apigw.fotmob.com/searchapi/suggest?term=Georges%20Mikautadze&lang=en', { headers: H })).json();
const ids = [];
for (const g of j.squadMemberSuggest || []) for (const o of g.options || []) ids.push(o.text + ' ' + JSON.stringify(o.payload));
out.search = ids.slice(0, 6);
const id = (ids[0] || '').split('|')[1]?.split(' ')[0];
for (const u of [`https://www.fotmob.com/api/playerData?id=${id}`, `https://apigw.fotmob.com/playerData?id=${id}`, `https://www.fotmob.com/api/data/playerData?id=${id}`]) {
  try { const r = await fetch(u, { headers: H }); const t = await r.text(); out[u] = { s: r.status, len: t.length, head: t.slice(0, 700) }; } catch (e) { out[u] = String(e.message); }
}
fs.writeFileSync('fm_probe.json', JSON.stringify(out, null, 1)); console.log(JSON.stringify(out, null, 1));
