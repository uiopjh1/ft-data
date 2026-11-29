// تجربة فقط: هل يوفّر FotMob الطول والقدم وتاريخ الميلاد لللاعبين الناقصين؟ لا تغيّر أي بيانات حقيقية
import fs from 'fs';
const H = { 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15', accept: 'application/json' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function gj(u) { for (let i = 0; i < 3; i++) { try { const r = await fetch(u, { headers: H, signal: AbortSignal.timeout(30000) }); if (r.ok) return await r.json(); } catch (e) {} await sleep(800 * (i + 1)); } return null; }
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const TESTS = [
  ['Faisal Fallatah', 'Al-Ahli'], ['Salman Al-Jadani', 'Al-Ahli'], ['Osama Al-Dughma', 'Al-Ahli'], ['Abdulaziz Al-Qarawi', 'Al-Qadsiah'],
  ['Anas Al-Ahmadi', 'Al-Qadsiah'], ['Elias Abu Bakr Sheikh', 'Al-Qadsiah'], ['Mohammed Al-Sarnokh', 'Al-Hilal'], ['Suhaib Al-Hosawi', 'Al-Ittihad'],
  ['Desire Bian', 'Neom'], ['Zasili Baika', 'Neom'], ['Ahmed Al-Anazi', 'Neom'], ['Mohammed Al-Darwish', 'Al-Hazem'],
];
const out = [];
for (const [name, club] of TESTS) {
  const row = { name, club, hit: null };
  const j = await gj('https://apigw.fotmob.com/searchapi/suggest?term=' + encodeURIComponent(name) + '&lang=en');
  const opts = [];
  for (const g of (j && j.squadMemberSuggest) || []) for (const o of g.options || []) opts.push(o);
  row.options = opts.slice(0, 6).map((o) => `${o.text}|${o.payload && o.payload.teamName}|${o.payload && o.payload.id}`);
  const last = norm(name).split(' ').pop();
  const hit = opts.find((o) => norm(o.text).includes(last) && norm(o.payload && o.payload.teamName).split(' ').some((w) => w.length > 2 && norm(club).includes(w)));
  if (hit) {
    const d = await gj('https://www.fotmob.com/api/data/playerData?id=' + hit.payload.id);
    row.hit = { id: hit.payload.id, text: hit.text, team: hit.payload.teamName };
    if (d) {
      row.birth = d.birthDate && d.birthDate.utcTime;
      row.info = (d.playerInformation || []).map((x) => `${x.title || (x.translationKey || '')}=${x.value && (x.value.fallback != null ? x.value.fallback : x.value.key != null ? x.value.key : JSON.stringify(x.value))}`);
    }
  }
  out.push(row);
  await sleep(300);
}
fs.writeFileSync('fotmob_bio_test.json', JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
