// Plays a full match: 1 human (this script) against server bots of every level.
import { io } from 'socket.io-client';
const URL = process.env.URL || 'http://localhost:3000';
const results = [];
function run(level) {
  return new Promise((resolve, reject) => {
    const s = io(URL, { transports: ['websocket'], forceNew: true });
    const t = setTimeout(() => reject(new Error(`timeout (${level})`)), 120000);
    let moves = 0, passes = 0, single = true, lastN = null;
    s.on('err', m => console.log('  err', m));
    s.on('connect', () => s.emit('solo', { name: 'human', bots: 3, level }));
    s.on('state', v => {
      if (v.winner) { clearTimeout(t); s.close(); return resolve({ level, moves, passes, winner: v.players.find(p => p.id === v.winner).name }); }
      if (v.turn !== v.you || v.roulette && false) return;
      setTimeout(() => {
        if (v.roulette) return s.emit('roulette', { color: 'g' });
        const c = v.hand.find(x => v.playable.includes(x.id));
        moves++;
        if (c) {
          // after drawing a playable card, sometimes keep it and pass
          if (v.mustPlay && moves % 3 === 0) { passes++; return s.emit('pass'); }
          const target = v.players.find(p => p.id !== v.you && !p.out)?.id;
          s.emit('play', { card: c.id, color: 'b', target });
        } else s.emit('draw');
      }, 5);
    });
  });
}
for (const level of ['easy', 'medium', 'hard']) {
  const r = await run(level);
  console.log(`PASS ${level}: winner ${r.winner}, ${r.moves} human moves, ${r.passes} skips`);
}
process.exit(0);
