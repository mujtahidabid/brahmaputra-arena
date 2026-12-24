const http = require('http'), fs = require('fs'), path = require('path');
const { WebSocketServer } = require('ws');
const page = path.join(__dirname, 'public', 'index.html');
const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  fs.createReadStream(page).pipe(res);
});
// walls: [x, z, width, depth]
const walls = [[0,0,6,6],[-12,-10,8,2],[12,10,8,2],[-12,12,2,8],[12,-12,2,8]];
const spawns = [[-18,-18],[18,18],[-18,18],[18,-18]];
const players = new Map();
let nextId = 1;
const wss = new WebSocketServer({ server, maxPayload: 1024 });
const send = m => { const s = JSON.stringify(m); wss.clients.forEach(c => c.readyState === 1 && c.send(s)); };
const spawn = p => { const [x,z] = spawns[Math.random()*4|0]; Object.assign(p, {x, z, hp:100}); };
const nums = (...a) => a.every(Number.isFinite);

function wallDistance(o, d) {
  let best = 100;
  for (const [x,z,w,dp] of walls) {
    let near = 0, far = best;
    const min = [x-w/2, 0, z-dp/2], max = [x+w/2, 3, z+dp/2];
    for (let i = 0; i < 3; i++) {
      let a = (min[i]-o[i])/d[i], b = (max[i]-o[i])/d[i];
      if (a > b) [a,b] = [b,a];
      near = Math.max(near, a); far = Math.min(far, b);
    }
    if (near <= far) best = near;
  }
  return best;
}

wss.on('connection', ws => {
  const id = nextId++;
  const p = { id, name:'Player '+id, kills:0, deaths:0, last:0 };
  spawn(p); players.set(id, p);
  ws.send(JSON.stringify({ type:'welcome', id, walls, x:p.x, z:p.z }));
  ws.on('error', () => {});
  ws.on('close', () => players.delete(id));
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m) return;
    if (m.type === 'name') p.name = String(m.name).slice(0,16) || p.name;
    // Position is trusted from the client: fine for friends, not cheat-proof.
    if (m.type === 'move' && nums(m.x, m.z)) {
      p.x = Math.max(-20, Math.min(20, m.x)); p.z = Math.max(-20, Math.min(20, m.z));
    }
    if (m.type === 'shoot' && Array.isArray(m.d) && m.d.length === 3 && nums(...m.d)) {
      const len = Math.hypot(...m.d);
      if (!len || Date.now() - p.last < 250) return;
      p.last = Date.now();
      const d = m.d.map(v => v/len), o = [p.x, 1.6, p.z];
      let hit = null, best = wallDistance(o, d);
      for (const e of players.values()) {
        if (e === p) continue;
        const v = [e.x-o[0], 1-o[1], e.z-o[2]];
        const t = v[0]*d[0] + v[1]*d[1] + v[2]*d[2];
        if (t > 0 && t < best && Math.hypot(v[0]-d[0]*t, v[1]-d[1]*t, v[2]-d[2]*t) < 0.9) { hit = e; best = t; }
      }
      if (!hit) return;
      hit.hp -= 25;
      if (hit.hp <= 0) {
        p.kills++; hit.deaths++; spawn(hit);
        send({ type:'respawn', id:hit.id, x:hit.x, z:hit.z });
      }
    }
  });
});
setInterval(() => send({ type:'state', players:[...players.values()] }), 50);
server.listen(process.env.PORT || 3000, () => console.log('Arena running'));
