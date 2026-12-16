import { io } from 'socket.io-client';
const URL = process.env.URL || 'http://localhost:3000';
const COUNT = Number(process.env.BOTS || 4);
let started = false, rejected = 0, moves = 0, dropped = false;
const fail = m => {
  console.error('FAIL', m);
  process.exit(1);
};
setTimeout(() => fail('timeout'), 60000);
function bot(i) {
  const s = io(URL, { transports: ['websocket'], forceNew: true });
  let token;
  s.on('joined', t => token = t);
  s.on('err', () => rejected++);
  s.on('connect', () => {
    if (token) {
      s.emit('rejoin', { token });
    }
  });
  s.on('state', v => {
    if (v.players.some(p => 'hand' in p)) {
      fail('leaked hand');
    }
    if (v.winner) {
      console.log(`PASS ${COUNT} players, ${moves} moves, ${rejected} invalid actions rejected, reconnect ${dropped}`);
      process.exit(0);
    }
    if (i === 0 && !dropped && moves > 5) {
      dropped = true;
      s.disconnect();
      setTimeout(() => s.connect(), 100);
      return;
    }
    if (v.turn !== v.you) {
      if (moves < 8) {
        s.emit('draw');
      }
      return;
    }
    setTimeout(() => {
      moves++;
      const c = v.hand.find(x => v.playable.includes(x.id));
      if (v.roulette) {
        s.emit('roulette', { color: 'r' });
      } else if (c) {
        const target = v.players.find(p => p.id !== v.you && !p.out)?.id;
        s.emit('play', { card: c.id, color: 'b', target });
      } else {
        s.emit('draw');
      }
    }, 5);
  });
  return s;
}
const first = bot(0);
first.on('lobby', l => {
  if (l.players.length === 1 && !started) {
    started = true;
    for (let i = 1; i < COUNT; i++) {
      bot(i).emit('random', { name: 'bot' + i });
    }
  }
});
first.emit('create', { name: 'bot0', max: COUNT });
