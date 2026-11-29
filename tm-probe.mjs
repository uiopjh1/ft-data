import fs from 'fs';
const H = { 'user-agent': 'ft-app-probe/1.0 (football app)', accept: 'application/json' };
const out = {};
const names = ['Ezri Konsa', 'Marc Guéhi', 'Alexander Isak', 'Bruno Guimarães'];
for (const n of names) {
  try {
    const q = `SELECT ?p ?tm WHERE { ?p rdfs:label "${n}"@en; wdt:P2446 ?tm; wdt:P106 wd:Q937857 } LIMIT 3`;
    const r = await fetch('https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(q), { headers: H });
    const j = await r.json();
    out[n] = { tm: j.results.bindings.map((b) => b.tm.value) };
    const id = out[n].tm[0];
    if (id) { const a = await fetch('https://tmapi-alpha.transfermarkt.technology/player/' + id, { headers: H }); const t = await a.text(); out[n].api = t.slice(0, 3000); out[n].len = t.length; 
      try { const jj = JSON.parse(t); out[n].keys = Object.keys(jj.data); } catch (e) {}
    }
  } catch (e) { out[n] = String(e.message); }
}
fs.writeFileSync('tm_probe.json', JSON.stringify(out, null, 1)); console.log(JSON.stringify(out, null, 1).slice(0, 6000));
