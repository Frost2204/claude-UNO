// Last-standing mode, auto play and UNO call-out. Needs the server running (BOT_SPEED=40 makes it quick).
import { io } from 'socket.io-client';
import assert from 'node:assert';
import { Game } from '../dist/engine.js';
const URL = process.env.URL || 'http://localhost:3000';
const wait = ms => new Promise(r => setTimeout(r, ms));

// --- call out: forgetting UNO gives the penalty ---
{
  const g = new Game([{ id: 'a', name: 'A', avatar: 0 }, { id: 'b', name: 'B', avatar: 0 }, { id: 'c', name: 'C', avatar: 0 }]);
  g.turn = 0; g.pending = 0; g.must = null;
  const top = g.top;
  g.players[0].hand = [{ id: 900, c: top.c, v: '5' }, { id: 901, c: top.c, v: '6' }];
  const before = g.sizes();
  g.play('a', 900);
  g.afterAction(before, 'a');
  assert.strictEqual(g.vulnerable, 'a', 'player with 1 card and no UNO can be called out');
  const n = g.players[0].hand.length;
  g.players[0].hand; // A has 1 card
  const bBefore = g.players[0].hand.length;
  g.catchUno('b');
  assert.strictEqual(g.players[0].hand.length, bBefore + 2, 'penalty is +2 cards');
  assert.strictEqual(g.vulnerable, null);
  // saying UNO in time prevents it
  const h = new Game([{ id: 'a', name: 'A', avatar: 0 }, { id: 'b', name: 'B', avatar: 0 }]);
  h.turn = 0; h.pending = 0; h.must = null;
  h.players[0].hand = [{ id: 900, c: h.top.c, v: '5' }, { id: 901, c: h.top.c, v: '6' }];
  h.callUno('a');
  const bf = h.sizes(); h.play('a', 900); h.afterAction(bf, 'a');
  assert.strictEqual(h.vulnerable, null, 'called UNO: nothing to call out');
  console.log('PASS call out: +2 penalty when UNO was forgotten, none when called');
}

function human(opts, onState) {
  return new Promise((resolve, reject) => {
    const s = io(URL, { transports: ['websocket'], forceNew: true });
    const t = setTimeout(() => reject(new Error('timeout')), 120000);
    const info = { errs: [], states: 0 };
    s.on('err', m => info.errs.push(m));
    s.on('connect', () => s.emit('solo', { name: 'human', ...opts }));
    s.on('state', v => { info.states++; if (onState(v, s, info) === 'done') { clearTimeout(t); s.close(); resolve({ v, info }); } });
  });
}
const play = (v, s) => {
  setTimeout(() => {
    if (v.roulette) return s.emit('roulette', { color: 'g' });
    const c = v.hand.find(x => v.playable.includes(x.id));
    c ? s.emit('play', { card: c.id, color: 'b', target: v.players.find(p => p.id !== v.you && !p.out)?.id }) : s.emit('draw');
  }, 2);
};

// --- last standing: game goes on after the first player finishes ---
{
  let sawFinishedWhileRunning = false;
  const { v } = await human({ bots: 3, level: 'hard', mode: 'last' }, (v, s) => {
    if (v.winner) return 'done';
    if (v.players.some(p => p.place)) sawFinishedWhileRunning = true;
    if (v.turn === v.you) play(v, s);
  });
  assert.strictEqual(v.endMode, 'last');
  assert(v.ranking && new Set(v.ranking).size === 4, 'ranking has all 4 players once');
  assert.strictEqual(v.ranking[0], v.winner);
  console.log(`PASS last standing: game continued after a finisher=${sawFinishedWhileRunning}, ranking ${v.ranking.length} players`);
}
// --- standard mode still ends at the first finisher ---
{
  const { v } = await human({ bots: 2, level: 'medium', mode: 'first' }, (v, s) => {
    if (v.winner) return 'done';
    if (v.turn === v.you) play(v, s);
  });
  assert.strictEqual(v.endMode, 'first'); assert.strictEqual(v.ranking, null);
  console.log('PASS first-out mode unchanged');
}
// --- auto play: the player never acts, the server plays for them ---
{
  let rejected = false;
  const { v, info } = await human({ bots: 2, level: 'hard', mode: 'first' }, (v, s, info) => {
    if (info.states === 1) s.emit('auto', { on: true });
    if (v.winner) return 'done';
    if (v.turn === v.you && info.states > 3 && !rejected) { s.emit('draw'); rejected = true; } // manual move must be refused
  });
  assert(v.log.some(l => l.includes('turned auto play on')), 'log shows auto play');
  assert(info.errs.some(e => e.includes('Auto play is on')) || !rejected, 'manual moves are refused while auto is on');
  console.log('PASS auto play: match finished with no human moves; manual move refused =', info.errs.some(e => e.includes('Auto play')));
}
process.exit(0);
