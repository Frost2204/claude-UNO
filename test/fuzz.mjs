// Random bot-vs-bot games straight on the engine (run `npm run build` first).
import assert from 'node:assert';
import { Game } from '../dist/engine.js';
import { chooseMove } from '../dist/bot.js';

const LEVELS = ['easy', 'medium', 'hard'];
const stats = { games: 0, w4r: 0, w4r2p: 0, errors: 0, finishedBefore: 0 };
for (let i = 0; i < 1500; i++) {
  const n = 2 + (i % 9);
  const last = i % 2 === 0;
  const seats = Array.from({ length: n }, (_, k) => ({ id: 'p' + k, name: 'P' + k, avatar: 0 }));
  const g = new Game(seats, { last });
  const level = LEVELS[i % 3];
  let steps = 0;
  while (!g.winner) {
    assert(++steps < 20000, `game never ends (n=${n}, last=${last})`);
    const me = g.current;
    assert(!me.out, 'a finished/eliminated player must never have the turn');
    // Wild Reverse +4 is a wild: with nothing pending it must always be playable
    const w = me.hand.find(c => c.v === 'w4r');
    if (w && !g.pending && g.must === null && !g.roulette) {
      assert(g.playable(w), 'wild reverse +4 must be playable');
      stats.w4r++;
    }
    const m = chooseMove(g, me.id, level);
    const before = g.sizes();
    try {
      if (m.t === 'play') {
        const wasW4r = me.hand.find(c => c.id === m.card)?.v === 'w4r';
        const alive = g.players.filter(p => !p.out).length;
        g.play(me.id, m.card, m.color, m.target);
        if (wasW4r && alive === 2 && !me.out && !g.winner) {
          assert.notStrictEqual(g.current.id, me.id, '2 players: the other player gets a chance to stack');
          assert(g.pending >= 4, 'the penalty waits for the other player');
          stats.w4r2p++;
        }
      } else if (m.t === 'roulette') g.chooseRoulette(me.id, m.color);
      else if (m.t === 'pass') g.pass(me.id);
      else g.draw(me.id);
    } catch (e) { stats.errors++; throw e; }
    g.afterAction(before, me.id);
    if (g.players.some(p => p.place) && !g.winner) stats.finishedBefore++;
  }
  stats.games++;
  if (last) {
    const r = g.ranking();
    assert.strictEqual(new Set(r).size, n, 'ranking lists everyone once');
    assert.strictEqual(r.length, n);
    assert.strictEqual(g.winner, r[0], 'winner is first in the ranking');
  } else {
    assert(g.players.find(p => p.id === g.winner), 'winner exists');
  }
}
console.log('PASS fuzz', JSON.stringify(stats));
