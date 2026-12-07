const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const tests = [
  ['api-old', 'https://www.fotmob.com/api/leagues?id=535', {}],
  ['api-data+ref', 'https://www.fotmob.com/api/data/leagues?id=535', { referer: 'https://www.fotmob.com/', 'accept-language': 'en-US,en;q=0.9' }],
  ['html-league', 'https://www.fotmob.com/leagues/535/table/stars-league', { accept: 'text/html' }],
  ['html-team', 'https://www.fotmob.com/teams/8654/squad/x', { accept: 'text/html' }],
  ['apigw-league', 'https://apigw.fotmob.com/leagues?id=535', {}],
  ['apigw-team', 'https://apigw.fotmob.com/teams?id=8654', {}],
];
for (const [n, u, h] of tests) {
  try {
    const r = await fetch(u, { headers: { 'user-agent': UA, ...h }, signal: AbortSignal.timeout(30000) });
    const t = await r.text();
    console.log('PROBE', n, r.status, t.length, '__NEXT_DATA__' in {} || t.includes('__NEXT_DATA__') ? 'NEXT' : '', t.includes('pageUrl') ? 'pageUrl' : '', t.includes('"squad"') ? 'squad' : '', t.slice(0, 80).replace(/\s+/g, ' '));
  } catch (e) { console.log('PROBE', n, 'ERR', String(e)); }
}
