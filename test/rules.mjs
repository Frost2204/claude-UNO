// Checks the draw rules directly on the engine (run `npm run build` first).
import assert from 'node:assert';
import { Game } from '../dist/engine.js';

const seats = [{ id: 'a', name: 'A', avatar: 0 }, { id: 'b', name: 'B', avatar: 1 }];
let ok = 0;
for (let round = 0; round < 300; round++) {
  const g = new Game(seats);
  g.turn = 0;
  const me = g.players[0];
  g.pending = 0;
  g.must = null;
  // give player A a hand with nothing playable
  me.hand = g.deck.filter(c => c.c !== 'w' && c.c !== g.color && c.v !== g.top.v).slice(0, 3);
  g.deck = g.deck.filter(c => !me.hand.includes(c));
  assert(!me.hand.some(c => g.playable(c)), 'setup: nothing playable');
  const size = me.hand.length;
  g.draw('a');
  // exactly ONE card is drawn per draw
  assert.strictEqual(me.hand.length, size + 1, 'draw takes exactly one card');
  const drawn = me.hand[me.hand.length - 1];
  if (g.playable(drawn) || g.must !== null) {
    // playable: player keeps the turn and may play it or pass
    assert.strictEqual(g.must, drawn.id, 'drawn playable card is offered');
    assert.strictEqual(g.current.id, 'a');
    assert.throws(() => g.draw('a'), 'cannot draw again while holding the drawn card');
    g.pass('a');
    assert.strictEqual(g.current.id, 'b', 'pass ends the turn');
    assert.strictEqual(me.hand.length, size + 1, 'passed card stays in hand');
    assert.strictEqual(g.must, null);
  } else {
    // not playable: still A's turn, A must draw again
    assert.strictEqual(g.current.id, 'a', 'turn continues after a dud');
    assert.strictEqual(g.must, null);
    assert.throws(() => g.pass('a'), 'cannot skip without a playable drawn card');
  }
  ok++;
}
// the drawn card is NOT always a playable one
let duds = 0;
for (let i = 0; i < 200; i++) {
  const g = new Game(seats);
  g.turn = 0;
  const me = g.players[0];
  me.hand = g.deck.filter(c => c.c !== 'w' && c.c !== g.color && c.v !== g.top.v).slice(0, 3);
  g.deck = g.deck.filter(c => !me.hand.includes(c));
  g.draw('a');
  if (g.must === null) duds++;
}
assert(duds > 20 && duds < 200, `drawn card is random (duds: ${duds}/200)`);
console.log(`PASS rules: ${ok} rounds, one card per draw, play-or-skip works, ${duds}/200 draws were non-playable`);
