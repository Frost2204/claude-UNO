// Every draw card against every draw card, with 2 and 4 players (run `npm run build` first).
import assert from 'node:assert';
import { Game } from '../dist/engine.js';

const VALUE = { '+2': 2, '+4': 4, w4r: 4, w6: 6, w10: 10 };
const make = (v, id) =>
{
  return { id, c: v.startsWith('w') ? 'w' : 'r', v };
};
let checked = 0;
for (const count of [2, 4])
{
  for (const first of Object.keys(VALUE))
  {
    for (const second of Object.keys(VALUE))
    {
      const seats = Array.from({ length: count }, (_, i) => ({ id: 'p' + i, name: 'P' + i, avatar: 0 }));
      const g = new Game(seats);
      g.turn = 0;
      g.color = 'r';
      g.players[0].hand = [make(first, 900), make('+2', 901), make('+2', 902)];
      g.players.slice(1).forEach((p, i) =>
      {
        p.hand = [make(second, 910 + i), make('+2', 920 + i), make('+2', 930 + i)];
      });
      g.play('p0', 900, 'r');
      assert.strictEqual(g.pending, VALUE[first]);
      const next = g.current;
      assert.notStrictEqual(next.id, 'p0');
      const card = next.hand[0];
      const allowed = VALUE[second] >= VALUE[first];
      assert.strictEqual(g.view(next.id).playable.includes(card.id), allowed, `${second} on ${first}, ${count} players`);
      if (allowed)
      {
        g.play(next.id, card.id, 'r');
        assert.strictEqual(g.pending, VALUE[first] + VALUE[second]);
      }
      checked++;
    }
  }
}
console.log(`PASS stacking: ${checked} combinations`);
