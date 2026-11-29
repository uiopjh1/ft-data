import fs from 'fs';
fs.mkdirSync('plt', { recursive: true });
const r = await fetch('https://images.fotmob.com/image_resources/playerimages/523761.png', { headers: { 'user-agent': 'Mozilla/5.0' } });
fs.writeFileSync('plt/naji_fotmob.png', Buffer.from(await r.arrayBuffer()));
console.log(r.status);
