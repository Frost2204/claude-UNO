import { Game, Card, Player } from './engine';
import { RULES } from './rules';

export type Level = 'easy' | 'medium' | 'hard';
export type Move =
  | { t: 'play'; card: number; color?: string; target?: string }
  | { t: 'draw' }
  | { t: 'pass' }
  | { t: 'roulette'; color: string };

export const LEVELS: Level[] = ['easy', 'medium', 'hard'];
const COLORS = ['r', 'y', 'g', 'b'];
const ATTACKS = ['skip', 'all', '+2', '+4', 'w4r', 'w6', 'w10'];

// BOT_SPEED=10 makes bots 10x faster (used by tests). Default 1.
const SPEED = Math.max(0.05, Number(process.env.BOT_SPEED) || 1);
const pick = <T>(a: T[]): T => a[Math.floor(Math.random() * a.length)];

function counts(hand: Card[]) {
  const n: Record<string, number> = { r: 0, y: 0, g: 0, b: 0 };
  hand.forEach(c => {
    if (c.c !== 'w') {
      n[c.c]++;
    }
  });
  return n;
}

function bestColor(hand: Card[]) {
  const n = counts(hand);
  const max = Math.max(...COLORS.map(c => n[c]));
  return pick(COLORS.filter(c => n[c] === max));
}

function neighbor(g: Game, dir: number): Player {
  const n = g.players.length;
  let i = g.turn;
  do {
    i = (i + dir + n) % n;
  } while (g.players[i].out);
  return g.players[i];
}

// Seconds a bot "thinks" before it moves.
export function thinkTime(level: Level) {
  const [lo, hi] = level === 'easy' ? [1400, 2300] : level === 'medium' ? [1000, 1800] : [800, 1500];
  return (lo + Math.random() * (hi - lo)) / SPEED;
}
// Chance that a bot remembers to say UNO, and that it catches someone who forgot.
export const UNO_CHANCE: Record<Level, number> = { easy: 0.5, medium: 0.85, hard: 1 };
export const CATCH_CHANCE: Record<Level, number> = { easy: 0.1, medium: 0.45, hard: 0.85 };
export function catchTime(level: Level) {
  const [lo, hi] = level === 'easy' ? [2500, 4000] : level === 'medium' ? [1200, 2500] : [600, 1100];
  return (lo + Math.random() * (hi - lo)) / SPEED;
}

export function chooseMove(g: Game, id: string, level: Level): Move {
  const me = g.players.find(p => p.id === id)!;
  const hand = me.hand;

  if (g.roulette) {
    if (level === 'hard') {
      // the color I hold the fewest of is the most common in the deck, so it shows up sooner
      const n = counts(hand);
      const min = Math.min(...COLORS.map(c => n[c]));
      return { t: 'roulette', color: pick(COLORS.filter(c => n[c] === min)) };
    }
    return { t: 'roulette', color: pick(COLORS) };
  }

  const options = hand.filter(c => g.playable(c));
  if (!options.length) {
    return { t: 'draw' };
  }
  if (g.must !== null) {
    // just drew a playable card: easy bots sometimes keep it and pass
    const keep = level === 'easy' ? 0.3 : level === 'medium' ? 0.1 : 0;
    if (Math.random() < keep) {
      return { t: 'pass' };
    }
  }
  if (g.pending > 0 && level === 'easy' && Math.random() < 0.5) {
    return { t: 'draw' }; // easy bots sometimes just take the penalty
  }

  const others = g.players.filter(p => !p.out && p.id !== id);
  const next = neighbor(g, g.dir);
  const prev = neighbor(g, -g.dir);
  const own = counts(hand);
  const anyLow = others.some(p => p.hand.length <= 3);
  const fewest = (list: Player[]) => list.reduce((a, b) => (b.hand.length < a.hand.length ? b : a));
  const targetFor = (): string | undefined => {
    if (!others.length) {
      return undefined;
    }
    return level === 'easy' ? pick(others).id : fewest(others).id;
  };

  const score = (c: Card): number => {
    if (level === 'easy') {
      return Math.random();
    }
    const hard = level === 'hard';
    let s = Math.random() * (hard ? 0.6 : 2);
    const n = c.c === 'w' ? 0 : own[c.c];
    if (c.c === 'w') {
      s -= hard ? 2.5 : 3.5; // keep wilds for later
      if (hand.length <= 2) {
        s += 6; // finishing
      }
    } else {
      s += 0.25 * n; // keep playing my longest color
    }
    const attack = ATTACKS.includes(c.v) || (c.v === 'rev' && others.length === 1);
    if (attack) {
      s += hard ? (next.hand.length <= 3 ? 6 : 1) : anyLow ? 2 : 0.5;
    }
    if (c.v === 'disc') {
      s += (n - 1) * 1.2;
    }
    if (c.v === '7' && hand.length > 1) {
      const t = others.find(p => p.id === targetFor());
      if (hard && t) {
        s += (hand.length - 1 - t.hand.length) * 0.8;
      }
    }
    if (c.v === '0' && hard) {
      s += (hand.length - 1 - prev.hand.length) * 0.8;
    }
    if (hard && g.pending > 0) {
      s -= (RULES.drawValue[c.v] ?? 0) * 0.3; // spend the smallest stacker that works
    }
    if (hard && hand.length >= 18) {
      s += c.v === 'disc' ? 5 : c.v === '7' || c.v === '0' ? 2 : 0;
    }
    return s;
  };

  let card = options[0];
  let best = -Infinity;
  for (const c of options) {
    const v = score(c);
    if (v > best) {
      best = v;
      card = c;
    }
  }

  const rest = hand.filter(c => c !== card);
  let color: string | undefined;
  if (card.c === 'w' && card.v !== 'roul') {
    color = level === 'easy' ? pick(COLORS) : bestColor(rest.length ? rest : hand);
  }
  const target = card.v === '7' && hand.length > 1 ? targetFor() : undefined;
  return { t: 'play', card: card.id, color, target };
}
