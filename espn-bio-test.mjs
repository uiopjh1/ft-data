// تجربة فقط: كم لاعباً في الدوري السعودي عنده طول وتاريخ ميلاد في ESPN؟
import fs from 'fs';
const H = { 'user-agent': 'Mozilla/5.0', accept: 'application/json' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function gj(u) { for (let i = 0; i < 3; i++) { try { const r = await fetch(u, { headers: H, signal: AbortSignal.timeout(30000) }); if (r.ok) return await r.json(); } catch (e) {} await sleep(800 * (i + 1)); } return null; }
const base = 'https://site.api.espn.com/apis/site/v2/sports/soccer/ksa.1';
const t = await gj(base + '/teams');
const teams = (((t && t.sports && t.sports[0] && t.sports[0].leagues && t.sports[0].leagues[0]) || {}).teams || []).map((x) => x.team);
const rep = { teams: teams.length, players: 0, height: 0, dob: 0, young: 0, youngHeight: 0, sample: [], noHeight: [] };
for (const tm of teams) {
  const r = await gj(base + '/teams/' + tm.id + '/roster');
  const ath = (r && r.athletes) || [];
  for (const a of ath) {
    rep.players++;
    const h = a.height || a.displayHeight;
    const dob = a.dateOfBirth;
    if (h) rep.height++;
    if (dob) rep.dob++;
    const age = Number(a.age);
    if (age && age <= 21) { rep.young++; if (h) rep.youngHeight++; }
    if (!h && rep.noHeight.length < 25) rep.noHeight.push(`${a.fullName} (${tm.displayName}) age=${a.age}`);
    if (rep.sample.length < 6) rep.sample.push({ n: a.fullName, club: tm.displayName, h: a.displayHeight, dob, age: a.age });
  }
  await sleep(200);
}
fs.writeFileSync('espn_bio_test.json', JSON.stringify(rep, null, 1));
console.log(JSON.stringify(rep, null, 1));
