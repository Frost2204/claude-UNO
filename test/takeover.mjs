// Bot takeover + spectators. Needs the server running.
import { io } from 'socket.io-client';
import assert from 'node:assert';
const URL = process.env.URL || 'http://localhost:3000';
const wait = ms => new Promise(r => setTimeout(r, ms));
const mk = () => io(URL, { transports: ['websocket'], forceNew: true });

for (const on of [true, false]) {
  const a = mk(), b = mk();
  let la = null, sa = null, sb = null, tokB = null;
  a.on('lobby', l => la = l); a.on('state', v => sa = v);
  b.on('state', v => sb = v); b.on('joined', t => tokB = t);
  await wait(200);
  a.emit('create', { name: 'Ann', max: 3 });
  await wait(300);
  b.emit('join', { room: la.room, name: 'Bob' });
  await wait(300);
  a.emit('takeover', { on }); await wait(200);
  assert.strictEqual(la.takeover, on, 'toggle reaches the lobby');
  b.emit('ready'); await wait(200);
  a.emit('start'); await wait(400);
  assert(sa && sb, 'game started');
  // toggle is locked once the game began
  a.emit('takeover', { on: !on }); await wait(200);
  // Bob drops the connection
  b.close();
  await wait(on ? 7500 : 1500);
  if (on) {
    const p = sa.players.find(p => p.name === 'Bob');
    assert(p.bot, 'a bot covers Bob after he disconnects');
    console.log('PASS takeover ON: bot took Bob\'s seat');
    // Bob comes back with his token and takes the seat back
    const b2 = mk(); let sb2 = null; b2.on('state', v => sb2 = v);
    await wait(200); b2.emit('rejoin', { token: tokB }); await wait(500);
    assert(sb2 && !sb2.players.find(p => p.name === 'Bob').bot, 'Bob has his seat back');
    assert(sb2.log.some(l => l.includes('is back')), 'log says he is back');
    console.log('PASS takeover: Bob rejoined and took his seat back');
    // a late joiner watches
    const w = mk(); let sw = null; w.on('state', v => sw = v);
    await wait(200); w.emit('join', { room: la.room, name: 'Watcher' }); await wait(500);
    assert(sw && sw.spectator && sw.hand.length === 0 && sw.players.length === 2, 'late joiner is a spectator');
    w.emit('play', { card: 1 }); await wait(200);
    console.log('PASS spectator: late joiner sees the table, no hand');
    w.close(); b2.close();
  } else {
    assert(!sa.players.find(p => p.name === 'Bob').bot, 'no bot when toggle is off');
    console.log('PASS takeover OFF: no bot (waits the normal grace time)');
  }
  a.close();
}
process.exit(0);
