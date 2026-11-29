import fs from 'fs';
const ids = { 'bruno': '208706', 'konsa': '199798', 'isak': '219168', 'guehi': '209036' };
const B = 'https://resources.premierleague.com/';
fs.mkdirSync('plt', { recursive: true });
const rep = [];
for (const [n, id] of Object.entries(ids)) {
  for (const [tag, u] of [['old110', B + `premierleague/photos/players/110x140/p${id}.png`], ['new110', B + `premierleague25/photos/players/110x140/${id}.png`], ['new250', B + `premierleague25/photos/players/250x250/${id}.png`]]) {
    try { const r = await fetch(u, { headers: { 'user-agent': 'Mozilla/5.0' } }); const b = Buffer.from(await r.arrayBuffer()); rep.push({ n, tag, s: r.status, bytes: b.length }); if (r.ok && b.length > 1000) fs.writeFileSync(`plt/${n}_${tag}.png`, b); } catch (e) { rep.push({ n, tag, err: e.message }); }
  }
}
fs.writeFileSync('plt/report.json', JSON.stringify(rep, null, 1)); console.log(JSON.stringify(rep));
