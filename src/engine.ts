import { randomInt } from 'crypto';
import { RULES } from './rules';

export type Card = { id: number; c: string; v: string };
export type Player = { id: string; name: string; avatar: number; wins: number; uno: boolean; hand: Card[]; out: boolean; bot?: string; place?: number };
const ordinal = (n: number) => `${n}${[, 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? 'th'}`;
const COLORS = ['r', 'y', 'g', 'b'];
const COLOR_NAME: Record<string, string> = { r: 'Red', y: 'Yellow', g: 'Green', b: 'Blue' };
const VALUE_NAME: Record<string, string> = { skip: 'Skip', all: 'Skip All', rev: 'Reverse', disc: 'Discard All', w4r: 'Wild Reverse +4', w6: 'Wild +6', w10: 'Wild +10', roul: 'Color Roulette' };
export function cardName(c: Card) {
  const v = VALUE_NAME[c.v] ?? c.v;
  return c.c === 'w' ? v : `${COLOR_NAME[c.c]} ${v}`;
}

function shuffle<T>(a: T[]): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export class Game {
  players: Player[];
  deck: Card[] = [];
  pile: Card[] = [];
  color = 'r';
  turn = 0;
  dir = 1;
  pending = 0;
  minStack = 0;
  must: number | null = null;
  roulette = false;
  winner: string | null = null;
  log: string[] = [];
  vulnerable: string | null = null; // player with 1 card who has not called UNO, can be caught
  last: boolean; // true: players who empty their hand finish with a place and the game goes on until one player is left
  finishCount = 0;
  elimOrder: string[] = [];

  constructor(seats: { id: string; name: string; avatar: number; wins?: number; bot?: string }[], opts: { last?: boolean } = {}) {
    this.last = !!opts.last;
    let id = 0;
    const add = (c: string, v: string, n: number) => {
      for (let i = 0; i < n; i++) {
        this.deck.push({ id: id++, c, v });
      }
    };
    COLORS.forEach(c => Object.entries(RULES.perColor).forEach(([v, n]) => add(c, v, n)));
    Object.entries(RULES.wilds).forEach(([v, n]) => add('w', v, n));
    shuffle(this.deck);
    this.players = seats.map(s => ({ id: s.id, name: s.name, avatar: s.avatar, wins: s.wins ?? 0, bot: s.bot, uno: false, out: false, hand: this.deck.splice(0, RULES.handSize) }));
    const first = this.deck.findIndex(c => /^[1-689]$/.test(c.v));
    this.pile.push(...this.deck.splice(first, 1));
    this.color = this.pile[0].c;
    this.turn = randomInt(this.players.length);
  }

  get top() { return this.pile[this.pile.length - 1]; }
  get current() { return this.players[this.turn]; }
  private alive() { return this.players.filter(p => !p.out); }

  playable(c: Card): boolean {
    if (this.must !== null) {
      return c.id === this.must;
    }
    if (this.pending > 0) {
      return RULES.stacking && (RULES.drawValue[c.v] ?? 0) >= this.minStack;
    }
    return c.c === 'w' || c.c === this.color || c.v === this.top.v;
  }

  private take(): Card | undefined {
    if (!this.deck.length) {
      this.deck = shuffle(this.pile.splice(0, this.pile.length - 1));
    }
    return this.deck.pop();
  }

  private give(p: Player, n: number) {
    for (let i = 0; i < n; i++) {
      const c = this.take();
      if (!c) {
        return;
      }
      p.hand.push(c);
    }
  }

  private advance(steps = 1) {
    const n = this.players.length;
    for (let i = 0; i < steps || this.current.out; i++) {
      do {
        this.turn = (this.turn + this.dir + n) % n;
      } while (this.current.out && this.alive().length > 0);
    }
  }

  // The match is over when one player is left. In "last standing" mode the winner is whoever finished first.
  private endIfDone() {
    const alive = this.alive();
    if (this.winner || alive.length > 1) {
      return;
    }
    if (this.last) {
      const first = this.players.find(p => p.place === 1);
      this.winner = (first ?? alive[0] ?? this.players[0]).id;
    } else if (alive.length === 1) {
      this.winner = alive[0].id;
    }
  }

  private eliminate(p: Player, why: string) {
    p.out = true;
    this.elimOrder.push(p.id);
    this.pile.unshift(...p.hand.splice(0));
    this.log.push(`${p.name} is out (${why})`);
    this.endIfDone();
  }

  // Last standing mode: a player who plays their last card keeps a place and the others play on.
  private finish(p: Player) {
    p.out = true;
    p.place = ++this.finishCount;
    p.uno = false;
    if (this.vulnerable === p.id) {
      this.vulnerable = null;
    }
    this.log.push(`${p.name} finished ${ordinal(p.place)}!`);
    this.endIfDone();
  }

  ranking(): string[] {
    const done = this.players.filter(p => p.place).sort((a, b) => a.place! - b.place!);
    const left = this.players.filter(p => !p.out);
    const gone = this.elimOrder.slice().reverse().map(id => this.players.find(p => p.id === id)!);
    return [...done, ...left, ...gone].map(p => p.id);
  }

  private mercy() {
    for (const p of this.alive()) {
      if (p.hand.length >= RULES.mercyLimit && !this.winner) {
        this.eliminate(p, 'mercy rule');
      }
    }
  }

  private check(pid: string) {
    if (this.winner || this.current.id !== pid) {
      throw new Error('Not your turn');
    }
  }

  play(pid: string, cardId: number, color?: string, target?: string) {
    this.check(pid);
    const me = this.current;
    const card = me.hand.find(c => c.id === cardId);
    if (this.roulette || !card || !this.playable(card)) {
      throw new Error('You cannot play that card');
    }
    if (card.c === 'w' && card.v !== 'roul' && !COLORS.includes(color ?? '')) {
      throw new Error('Choose a color');
    }
    const other = this.alive().find(p => p.id === target && p !== me);
    const swapping = card.v === '7' && RULES.sevenSwaps && me.hand.length > 1;
    if (swapping && !other) {
      throw new Error('Choose a player to swap with');
    }
    me.hand.splice(me.hand.indexOf(card), 1);
    this.pile.push(card);
    this.must = null;
    if (card.c !== 'w') {
      this.color = card.c;
    } else if (card.v !== 'roul') {
      this.color = color!;
    }
    this.log.push(`${me.name} played ${cardName(card)}${card.c === 'w' && card.v !== 'roul' ? ` and chose ${COLOR_NAME[color!]}` : ''}`);
    if (card.v === 'disc') {
      const same = me.hand.filter(c => c.c === card.c);
      me.hand = me.hand.filter(c => c.c !== card.c);
      this.pile.splice(this.pile.length - 1, 0, ...same);
      this.log.push(`${me.name} discarded ${same.length} more`);
    }
    if (!me.hand.length) {
      if (!this.last) {
        this.winner = me.id;
        return;
      }
      this.finish(me);
      if (this.winner) {
        return;
      }
    }
    let steps = 1;
    if (card.v === 'skip') {
      steps = 2;
    }
    if (card.v === 'all') {
      steps = 0;
      this.log.push('Everyone else is skipped');
    }
    if (card.v === 'rev' || card.v === 'w4r') {
      this.dir *= -1;
      if (card.v === 'rev' && this.alive().length === 2) {
        steps = 0;
      }
    }
    const value = RULES.drawValue[card.v];
    if (value) {
      this.pending += value;
      this.minStack = value;
    }
    if (card.v === 'w4r' && this.alive().length === 2 && !me.out) {
      // with 2 players the reverse works like a skip: the other player takes the penalty and it is my turn again
      const foe = this.alive().find(p => p !== me)!;
      this.log.push(`${foe.name} draws ${this.pending}`);
      this.give(foe, this.pending);
      this.pending = 0;
      this.minStack = 0;
      steps = 0;
    }
    if (swapping && other) {
      [me.hand, other.hand] = [other.hand, me.hand];
      this.log.push(`${me.name} swapped hands with ${other.name}`);
    }
    if (card.v === '0' && RULES.zeroPasses) {
      const n = this.players.length;
      const order = this.players.map((_, i) => this.players[(this.turn + i * this.dir + n * n) % n]).filter(p => !p.out);
      const hands = order.map(p => p.hand);
      order.forEach((p, i) => p.hand = hands[(i - 1 + order.length) % order.length]);
      this.log.push('Hands passed around');
    }
    if (card.v === 'roul') {
      this.roulette = true;
    }
    this.mercy();
    if (!this.winner) {
      this.advance(steps);
    }
  }

  // Draws ONE card from the deck. It can be any card. If it can be played, the player may play it
  // or keep it and pass (see pass()). If it cannot be played, the turn simply ends.
  draw(pid: string) {
    this.check(pid);
    const me = this.current;
    if (this.roulette || this.must !== null) {
      throw new Error('You cannot draw now');
    }
    if (this.pending) {
      this.log.push(`${me.name} draws ${this.pending}`);
      this.give(me, this.pending);
      this.pending = 0;
      this.mercy();
      if (!this.winner) {
        this.advance();
      }
      return;
    }
    const c = this.take();
    if (!c) {
      this.log.push(`${me.name} cannot draw, the deck is empty`);
      this.advance();
      return;
    }
    me.hand.push(c);
    this.log.push(`${me.name} drew a card`);
    this.mercy();
    if (this.winner) {
      return;
    }
    if (me.out) {
      this.advance();
      return;
    }
    if (this.playable(c)) {
      this.must = c.id; // play it now or keep it and pass
    } else {
      this.advance(); // not playable: the turn ends (normal UNO: one draw per turn)
    }
  }

  // After drawing a playable card the player may keep it and end the turn.
  pass(pid: string) {
    this.check(pid);
    if (this.must === null || this.roulette) {
      throw new Error('You can only skip after drawing a playable card');
    }
    this.log.push(`${this.current.name} kept the card and passed`);
    this.must = null;
    this.advance();
  }

  chooseRoulette(pid: string, color: string) {
    this.check(pid);
    if (!this.roulette || !COLORS.includes(color)) {
      throw new Error('Invalid choice');
    }
    const me = this.current;
    let c: Card | undefined;
    let n = 0;
    do {
      c = this.take();
      if (c) {
        me.hand.push(c);
        n++;
      }
    } while (c && c.c !== color);
    this.log.push(`${me.name} took ${n} cards from roulette`);
    this.roulette = false;
    this.color = color;
    this.mercy();
    if (!this.winner) {
      this.advance();
    }
  }

  sizes(): Record<string, number> {
    return Object.fromEntries(this.players.map(p => [p.id, p.hand.length]));
  }

  // Call after every play, draw or roulette pick. Tracks who can be caught for not calling UNO.
  afterAction(before: Record<string, number>, actor: string) {
    if (this.winner) {
      this.vulnerable = null;
      return;
    }
    if (this.vulnerable && this.vulnerable !== actor) {
      this.vulnerable = null; // the next player moved, the catch window is over
    }
    for (const p of this.players) {
      if (p.hand.length > 2) {
        p.uno = false;
      }
    }
    // Only the player who played down to one card can be caught. A swap (7) or a hand pass (0)
    // can leave someone with 1 card through no fault of theirs, so those never expose a player.
    const me = this.players.find(p => p.id === actor);
    const handsMoved = this.top.v === '7' || this.top.v === '0';
    if (me && !me.out && !handsMoved && me.hand.length === 1 && before[actor] > 1 && !me.uno) {
      this.vulnerable = actor;
    }
  }

  callUno(pid: string) {
    const p = this.players.find(x => x.id === pid);
    if (!p || p.out || this.winner) {
      throw new Error('You cannot call UNO now');
    }
    if (p.hand.length > 2) {
      throw new Error('Call UNO when you have 2 cards or fewer');
    }
    if (p.uno) {
      return;
    }
    p.uno = true;
    if (this.vulnerable === pid) {
      this.vulnerable = null;
    }
    this.log.push(`${p.name} called UNO!`);
  }

  catchUno(pid: string) {
    const me = this.players.find(x => x.id === pid);
    const target = this.players.find(x => x.id === this.vulnerable);
    if (!me || me.out || this.winner || !target || target === me || target.hand.length !== 1) {
      throw new Error('Nobody to catch');
    }
    this.give(target, 2);
    this.vulnerable = null;
    this.log.push(`${me.name} caught ${target.name} without UNO! +2`);
    this.mercy();
  }

  forfeit(pid: string) {
    const p = this.players.find(x => x.id === pid);
    if (!p || p.out || this.winner) {
      return;
    }
    const wasTurn = p === this.current;
    this.eliminate(p, 'left');
    if (wasTurn && !this.winner) {
      this.pending = 0;
      this.must = null;
      this.roulette = false;
      this.advance();
    }
  }

  view(pid: string) {
    const me = this.players.find(p => p.id === pid); // undefined for a spectator
    const mine = !!me && this.current === me && !this.winner;
    return {
      you: pid, spectator: !me, hand: me ? me.hand : [],
      playable: mine && me && !this.roulette ? me.hand.filter(c => this.playable(c)).map(c => c.id) : [],
      players: this.players.map(p => ({ id: p.id, name: p.name, avatar: p.avatar, wins: p.wins, bot: p.bot ?? null, uno: p.uno && p.hand.length <= 2, n: p.hand.length, out: p.out, place: p.place ?? null })),
      turn: this.current.id, dir: this.dir, top: this.top, under: this.pile.slice(-5, -1), color: this.color, pending: this.pending,
      vulnerable: this.vulnerable, roulette: this.roulette, mustPlay: this.must !== null, winner: this.winner, log: this.log,
      endMode: this.last ? 'last' : 'first', ranking: this.winner && this.last ? this.ranking() : null,
    };
  }
}
