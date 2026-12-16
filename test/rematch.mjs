// Plays two matches in one room: checks UNO/catch rules, rematch voting and the win counter.
import { io } from 'socket.io-client';
const URL = process.env.URL || 'http://localhost:3000';
const fail = m => { console.error('FAIL', m); process.exit(1); };
setTimeout(() => fail('timeout'), 60000);
const errors = [];
let probes = false, firstWinner = null;
function bot(name, avatar, create) {
  const s = io(URL, { transports: ['websocket'], forceNew: true });
  let voted = false;
  s.on('err', m => errors.push(m));
  s.on('connect', () => create ? s.emit('create', { name, avatar, max: 2 }) : s.emit('random', { name, avatar }));
  if (create) {
    s.on('lobby', l => { if (l.players.length === 1 && !s.invited) { s.invited = true; bot('B', 2, false); } });
  }
  s.on('state', v => {
    if (create && !probes && v.hand.length > 2) {
      probes = true;
      s.emit('uno');    // more than 2 cards: must be rejected
      s.emit('catch');  // nobody exposed: must be rejected
    }
    if (v.winner) {
      if (!v.over) fail('missing over info');
      if (!voted && !firstWinner) {
        voted = true;
        if (create) {
          firstWinner = v.winner;
          const total = v.players.reduce((n, p) => n + p.wins, 0);
          if (total !== 1) fail('wins should total 1 after match 1, got ' + total);
        }
        setTimeout(() => s.emit('rematch'), 50);
      } else if (!voted) {
        voted = true;
        setTimeout(() => s.emit('rematch'), 50);
      }
      return;
    }
    if (voted && create) {
      const wins = v.players.find(p => p.id === firstWinner).wins;
      if (wins !== 1) fail('wins not kept in rematch');
      if (!errors.some(e => e.includes('2 cards or fewer'))) fail('uno was not rejected: ' + errors);
      if (!errors.some(e => e.includes('Nobody to catch'))) fail('catch was not rejected: ' + errors);
      console.log('PASS rematch started in the same room, winner keeps 1 win, UNO and catch checks ok');
      process.exit(0);
    }
    if (v.turn !== v.you) return;
    setTimeout(() => {
      const c = v.hand.find(x => v.playable.includes(x.id));
      if (v.roulette) s.emit('roulette', { color: 'r' });
      else if (c) s.emit('play', { card: c.id, color: 'b', target: v.players.find(p => p.id !== v.you && !p.out)?.id });
      else s.emit('draw');
    }, 3);
  });
}
bot('A', 1, true);
