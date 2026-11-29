import fs from 'fs';
const H = { 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15', accept: '*/*' };
const out = {};
for (const u of ['https://www.transfermarkt.com/schnellsuche/ergebnis/schnellsuche?query=Ezri+Konsa','https://tmapi-alpha.transfermarkt.technology/player/340282','https://tmapi-alpha.transfermarkt.technology/search?query=Konsa','https://www.transfermarkt.com/ceapi/transferHistory/list/340282']) {
  try { const r = await fetch(u, { headers: H }); const t = await r.text(); out[u] = { s: r.status, len: t.length, head: t.slice(0, 500) }; } catch (e) { out[u] = String(e.message); }
}
fs.writeFileSync('tm_probe.json', JSON.stringify(out, null, 1)); console.log(JSON.stringify(out, null, 1));
