import express from 'express';
import { createServer } from 'http';
import { Server, Socket } from 'socket.io';
import { randomUUID } from 'crypto';
import path from 'path';
import { Game } from './engine';
import { Level, LEVELS, chooseMove, thinkTime, catchTime, UNO_CHANCE, CATCH_CHANCE } from './bot';
import { RULES } from './rules';

type Seat = { id: string; token: string; name: string; avatar: number; wins: number; rematch: boolean; ready: boolean; sid: string | null; timer?: NodeJS.Timeout; bot?: Level; sub?: Level; auto?: boolean };
type Watcher = { id: string; token: string; name: string; sid: string | null; timer?: NodeJS.Timeout };
type Room = { id: string; max: number; seats: Seat[]; game?: Game; counted?: boolean; solo?: boolean; takeover: boolean; endMode: 'first' | 'last'; watchers: Watcher[]; botTimer?: NodeJS.Timeout; catchKey?: string };

const PORT = Number(process.env.PORT || 3000);
const GRACE = Number(process.env.RECONNECT_SECONDS || 60) * 1000;
const MAX_ROOMS = Number(process.env.MAX_ROOMS || 200);
const app = express();
app.use(express.static(path.join(__dirname, '../public')));
app.get('/phaser.js', (_q, r) => r.sendFile(path.join(__dirname, '../node_modules/phaser/dist/phaser.min.js')));
const http = createServer(app);
const io = new Server(http, { maxHttpBufferSize: 4096 });
const rooms = new Map<string, Room>();

const humanHost = (r: Room) => r.seats.find(s => !s.bot);
const list = () => [...rooms.values()].filter(r => !r.game?.winner && !r.solo).map(r => ({
  id: r.id, host: humanHost(r)?.name, watching: r.watchers.length, n: r.seats.length, max: r.max, started: !!r.game,
}));
const AVATARS = 10;
const cleanAvatar = (v: unknown) => {
  const n = Math.floor(Number(v));
  return n >= 0 && n < AVATARS ? n : 0;
};
const lobbyUpdate = () => io.emit('rooms', list());
// a bot seat, a human seat on auto play (random cards), or a human seat a bot is covering
const lvl = (s: Seat): Level | undefined => s.bot ?? (s.auto ? 'easy' : s.sub);
const newGame = (room: Room) => new Game(room.seats, { last: room.endMode === 'last' });
// what the table shows next to a player: bot icon for bots, auto play and takeover
function flagBot(room: Room, seat: Seat) {
  const p = room.game?.players.find(x => x.id === seat.id);
  if (p) {
    p.bot = seat.bot ?? (seat.auto ? 'auto' : seat.sub);
  }
}
const cleanLevel = (v: unknown): Level => (LEVELS.includes(v as Level) ? (v as Level) : 'medium');
const BOT_NAMES = ['Pixel', 'Turbo', 'Nova', 'Bolt', 'Echo', 'Mochi', 'Zippy', 'Blip', 'Juno', 'Rex', 'Pip', 'Waffles'];

function addBot(room: Room, level: Level) {
  if (room.game || room.seats.length >= room.max) {
    throw new Error('The room is full');
  }
  const used = new Set(room.seats.map(s => s.name));
  const free = BOT_NAMES.filter(n => !used.has(n));
  const name = (free.length ? free : BOT_NAMES)[Math.floor(Math.random() * (free.length || BOT_NAMES.length))];
  room.seats.push({
    id: randomUUID().slice(0, 8), token: 'bot:' + randomUUID(), name, avatar: Math.floor(Math.random() * AVATARS), wins: 0,
    rematch: true, ready: true, sid: null, bot: level,
  });
}

// ---------- bots ----------
function botAct(room: Room, seat: Seat, game: Game) {
  if (room.game !== game || game.winner || game.current.id !== seat.id)
  {
    botTick(room); // this timer is old: start one for whoever has the turn now
    return;
  }
  const level = lvl(seat);
  if (!level)
  {
    return; // the player came back
  }
  const move = chooseMove(game, seat.id, level);
  const me = game.current;
  if (move.t === 'play' && me.hand.length === 2 && !me.uno && Math.random() < UNO_CHANCE[level]) {
    game.callUno(seat.id);
  }
  const before = game.sizes();
  try {
    if (move.t === 'play') {
      game.play(seat.id, move.card, move.color, move.target);
    } else if (move.t === 'roulette') {
      game.chooseRoulette(seat.id, move.color);
    } else if (move.t === 'pass') {
      game.pass(seat.id);
    } else {
      game.draw(seat.id);
    }
  } catch {
    // never let a bot stall the match
    try {
      game.draw(seat.id);
    } catch {
      try {
        game.pass(seat.id);
      } catch {
        game.forfeit(seat.id);
      }
    }
  }
  game.afterAction(before, seat.id);
  sync(room);
}

function botTick(room: Room) {
  const g = room.game;
  if (!g || g.winner || rooms.get(room.id) !== room) {
    return;
  }
  // bots may catch a player who forgot to say UNO
  if (g.vulnerable) {
    const key = `${g.vulnerable}:${g.pile.length}:${g.log.length}`;
    if (room.catchKey !== key) {
      room.catchKey = key;
      const target = g.vulnerable;
      for (const b of room.seats.filter(s => lvl(s) && s.id !== target)) {
        const alive = g.players.find(p => p.id === b.id && !p.out);
        if (alive && Math.random() < CATCH_CHANCE[lvl(b)!]) {
          setTimeout(() => {
            if (rooms.get(room.id) !== room || room.game !== g || g.winner || g.vulnerable !== target) {
              return;
            }
            try {
              g.catchUno(b.id);
              sync(room);
            } catch {}
          }, catchTime(lvl(b)!));
          break;
        }
      }
    }
  }
  const seat = room.seats.find(s => s.id === g.current.id);
  const level = seat && lvl(seat);
  if (!seat || !level || room.botTimer) {
    return;
  }
  room.botTimer = setTimeout(() => {
    room.botTimer = undefined;
    if (rooms.get(room.id) === room) {
      botAct(room, seat, g);
    }
  }, thinkTime(level));
}

// A player disconnected and the host had "bot takes over" on: a bot plays their seat until they return.
function takeOver(room: Room, seat: Seat) {
  const g = room.game;
  if (!g || g.winner || seat.sid || seat.bot || !seat.token || rooms.get(room.id) !== room) {
    return;
  }
  const p = g.players.find(x => x.id === seat.id);
  if (!p || p.out) {
    return;
  }
  seat.sub = 'medium';
  flagBot(room, seat);
  g.log.push(`${seat.name} disconnected, a bot is playing for them`);
  sync(room);
}

function gameView(room: Room, g: Game, id: string) {
  const view: any = g.view(id);
  if (g.winner) {
    view.over = {
      present: room.seats.filter(x => x.sid).map(x => x.id),
      votes: room.seats.filter(x => x.sid && x.rematch).map(x => x.id),
      others: room.seats.filter(x => x.bot).length,
    };
  }
  return view;
}

function sync(room: Room) {
  const g = room.game;
  if (g?.winner && !room.counted) {
    // match just ended: count the win once and drop players who already left
    room.counted = true;
    const seat = room.seats.find(x => x.id === g.winner);
    const player = g.players.find(x => x.id === g.winner);
    if (seat && player) {
      seat.wins++;
      player.wins = seat.wins;
    }
    for (const x of room.seats.filter(y => !y.token)) {
      clearTimeout(x.timer);
    }
    room.seats = room.seats.filter(x => x.token);
    for (const x of room.seats)
    {
      if (!x.sid && !x.bot)
      {
        clearTimeout(x.timer);
        x.timer = setTimeout(() => leave(room, x), GRACE);
      }
    }
    lobbyUpdate();
  }
  for (const s of room.seats) {
    if (!s.sid) {
      continue;
    }
    if (g) {
      io.to(s.sid).emit('state', gameView(room, g, s.id));
    } else {
      io.to(s.sid).emit('lobby', {
        you: s.id, max: room.max, room: room.id, host: humanHost(room)?.id,
        players: room.seats.map(p => ({ id: p.id, name: p.name, avatar: p.avatar, ready: p.ready, bot: p.bot ?? null })), takeover: room.takeover, endMode: room.endMode,
      });
    }
  }
  if (g) {
    for (const w of room.watchers) {
      if (w.sid) {
        io.to(w.sid).emit('state', gameView(room, g, w.id));
      }
    }
  }
  botTick(room);
}

function maybeRematch(room: Room) {
  if (!room.game?.winner) {
    return;
  }
  const here = room.seats.filter(s => s.sid || s.bot);
  if (here.length < RULES.minPlayers || !here.every(s => s.bot || s.rematch)) {
    return;
  }
  room.seats.filter(s => !s.sid && !s.bot).forEach(s => clearTimeout(s.timer));
  room.seats = here;
  room.seats.forEach(s => {
    s.rematch = !!s.bot;
    s.ready = !!s.bot;
    s.sub = undefined;
    s.auto = false;
  });
  room.catchKey = undefined;
  room.game = newGame(room);
  room.counted = false;
  lobbyUpdate();
}

function maybeStart(room: Room) {
  const enough = room.seats.length >= RULES.minPlayers;
  if (!room.game && enough && (room.seats.length === room.max || room.seats.every(s => s.ready))) {
    room.game = newGame(room);
    lobbyUpdate();
  }
}

function leave(room: Room, seat: Seat) {
  clearTimeout(seat.timer);
  seat.sid = null;
  if (room.game?.winner) {
    room.seats = room.seats.filter(s => s !== seat);
    maybeRematch(room);
  } else if (room.game) {
    room.game.forfeit(seat.id);
    seat.token = '';
  } else {
    room.seats = room.seats.filter(s => s !== seat);
    maybeStart(room);
  }
  const finished = !!room.game?.winner;
  const occupied = room.seats.some(s => !s.bot && (s.sid || (room.game && !finished && s.token)));
  if (!occupied) {
    room.seats.forEach(s => clearTimeout(s.timer));
    clearTimeout(room.botTimer);
    room.watchers.forEach(w => {
      clearTimeout(w.timer);
      if (w.sid) {
        io.to(w.sid).emit('gone');
      }
    });
    rooms.delete(room.id);
  } else {
    sync(room);
  }
  lobbyUpdate();
}

io.on('connection', (socket: Socket) => {
  let room: Room | undefined;
  let seat: Seat | undefined;
  let watchRoom: Room | undefined;
  let watcher: Watcher | undefined;
  socket.emit('rooms', list());

  const on = (event: string, fn: (d: any) => void) => socket.on(event, (d: any) => {
    try {
      fn(d ?? {});
    } catch (e) {
      socket.emit('err', (e as Error).message);
    }
  });

  const active = () => {
    if (!room || !seat || rooms.get(room.id) !== room || seat.sid !== socket.id) {
      room = undefined;
      seat = undefined;
    }
    return room;
  };

  const watching = () => {
    if (!watchRoom || !watcher || rooms.get(watchRoom.id) !== watchRoom || watcher.sid !== socket.id) {
      watchRoom = undefined;
      watcher = undefined;
    }
    return watchRoom;
  };
  const watch = (r: Room | undefined, raw: unknown) => {
    if (active() || watching()) {
      throw new Error('You are already in a room');
    }
    if (!r || !r.game) {
      throw new Error('That room is not available');
    }
    if (r.watchers.length >= 20) {
      throw new Error('Too many people are watching this room');
    }
    const name = String(raw ?? '').trim().slice(0, 16) || 'Guest';
    watchRoom = r;
    watcher = { id: randomUUID().slice(0, 8), token: randomUUID(), name, sid: socket.id };
    r.watchers.push(watcher);
    socket.emit('joined', watcher.token);
    sync(r);
    lobbyUpdate();
  };
  const join = (r: Room | undefined, raw: unknown, avatar?: unknown) => {
    const name = String(raw ?? '').trim().slice(0, 16);
    if (active() || watching()) {
      throw new Error('You are already in a room');
    }
    if (!name) {
      throw new Error('Enter a display name');
    }
    if (!r || r.game || r.seats.length >= r.max) {
      throw new Error('That room is not available');
    }
    room = r;
    seat = { id: randomUUID().slice(0, 8), token: randomUUID(), name, avatar: cleanAvatar(avatar), wins: 0, rematch: false, ready: false, sid: socket.id };
    r.seats.push(seat);
    rooms.set(r.id, r);
    socket.emit('joined', seat.token);
    maybeStart(r);
    sync(r);
    lobbyUpdate();
  };
  const fresh = (max: unknown): Room => {
    if (rooms.size >= MAX_ROOMS) {
      throw new Error('Server is full');
    }
    const n = Math.min(RULES.maxPlayers, Math.max(RULES.minPlayers, Math.floor(Number(max)) || 4));
    return { id: randomUUID().slice(0, 8), max: n, seats: [], watchers: [], takeover: true, endMode: 'first' };
  };

  on('create', d => join(fresh(d.max), d.name, d.avatar));
  on('join', d => {
    const r = rooms.get(String(d.room));
    if (r?.game) {
      watch(r, d.name); // the match already started: join as a spectator
    } else {
      join(r, d.name, d.avatar);
    }
  });
  on('watch', d => watch(rooms.get(String(d.room)), d.name));
  on('endmode', d => {
    if (!active() || room!.game) {
      return;
    }
    if (humanHost(room!) !== seat) {
      throw new Error('Only the host can change this');
    }
    room!.endMode = d.mode === 'last' ? 'last' : 'first';
    sync(room!);
  });
  // AFK helper: while it is on, a bot plays random legal cards for this player
  on('auto', d => {
    if (!active() || !room!.game || room!.game.winner) {
      return;
    }
    const on = !!d.on;
    if (!!seat!.auto === on) {
      return;
    }
    seat!.auto = on;
    flagBot(room!, seat!);
    room!.game.log.push(`${seat!.name} turned auto play ${on ? 'on' : 'off'}`);
    sync(room!);
  });
  on('takeover', d => {
    if (!active() || room!.game) {
      return;
    }
    if (humanHost(room!) !== seat) {
      throw new Error('Only the host can change this');
    }
    room!.takeover = !!d.on;
    sync(room!);
  });
  on('random', d => {
    const open = [...rooms.values()].filter(r => !r.game && r.seats.length < r.max);
    join(open[Math.floor(Math.random() * open.length)] ?? fresh(4), d.name, d.avatar);
  });
  on('solo', d => {
    const bots = Math.min(RULES.maxPlayers - 1, Math.max(1, Math.floor(Number(d.bots)) || 1));
    const level = cleanLevel(d.level);
    const r = fresh(bots + 1);
    r.solo = true;
    r.takeover = false;
    r.endMode = d.mode === 'last' ? 'last' : 'first';
    join(r, d.name, d.avatar);
    for (let i = 0; i < bots; i++) {
      addBot(r, level);
    }
    r.game = newGame(r);
    sync(r);
  });
  on('addbot', d => {
    if (!active() || room!.game) {
      return;
    }
    if (humanHost(room!) !== seat) {
      throw new Error('Only the host can add bots');
    }
    addBot(room!, cleanLevel(d.level));
    lobbyUpdate();
    sync(room!);
  });
  on('removebot', d => {
    if (!active() || room!.game) {
      return;
    }
    if (humanHost(room!) !== seat) {
      throw new Error('Only the host can remove bots');
    }
    room!.seats = room!.seats.filter(s => !(s.bot && s.id === d.id));
    lobbyUpdate();
    sync(room!);
  });
  on('rejoin', d => {
    for (const r of rooms.values()) {
      const s = r.seats.find(x => !x.bot && x.token && x.token === d.token);
      if (s) {
        clearTimeout(s.timer);
        room = r;
        seat = s;
        s.sid = socket.id;
        if (s.sub) {
          // the player is back: they take their seat from the bot
          s.sub = undefined;
          flagBot(r, s);
          r.game?.log.push(`${s.name} is back and took the seat`);
        }
        sync(r);
        return;
      }
      const w = r.watchers.find(x => x.token === d.token);
      if (w) {
        clearTimeout(w.timer);
        watchRoom = r;
        watcher = w;
        w.sid = socket.id;
        sync(r);
        return;
      }
    }
    socket.emit('gone');
  });

  const act = (event: string, fn: (g: Game, id: string, d: any) => void, track = true) => on(event, d => {
    if (!active()?.game) {
      throw new Error('No active match');
    }
    const g = room!.game!;
    if (seat!.auto && event !== 'uno' && event !== 'catch') {
      throw new Error('Auto play is on. Turn it off to play yourself');
    }
    const before = g.sizes();
    fn(g, seat!.id, d);
    if (track) {
      g.afterAction(before, seat!.id);
    }
    sync(room!);
  });
  act('play', (g, id, d) => g.play(id, Number(d.card), d.color, d.target));
  act('draw', (g, id) => g.draw(id));
  act('pass', (g, id) => g.pass(id));
  act('roulette', (g, id, d) => g.chooseRoulette(id, d.color));
  act('uno', (g, id) => g.callUno(id), false);
  act('catch', (g, id) => g.catchUno(id), false);
  on('rematch', () => {
    if (!active() || !room!.game?.winner) {
      return;
    }
    seat!.rematch = !seat!.rematch;
    maybeRematch(room!);
    sync(room!);
  });

  on('ready', () => {
    if (active() && !room!.game) {
      seat!.ready = !seat!.ready;
      maybeStart(room!);
      sync(room!);
    }
  });
  on('start', () => {
    if (!active() || room!.game) {
      return;
    }
    if (humanHost(room!) !== seat) {
      throw new Error('Only the host can start');
    }
    if (room!.seats.length < RULES.minPlayers) {
      throw new Error('You need at least 2 players');
    }
    room!.game = newGame(room!);
    lobbyUpdate();
    sync(room!);
  });
  on('rename', d => {
    const name = String(d.name ?? '').trim().slice(0, 16);
    if (!active()) {
      return;
    }
    if (name) {
      seat!.name = name;
    }
    if (d.avatar !== undefined) {
      seat!.avatar = cleanAvatar(d.avatar);
    }
    const player = room!.game?.players.find(p => p.id === seat!.id);
    if (player) {
      player.name = seat!.name;
      player.avatar = seat!.avatar;
    }
    sync(room!);
    lobbyUpdate();
  });
  on('leave', () => {
    if (watching()) {
      clearTimeout(watcher!.timer);
      watchRoom!.watchers = watchRoom!.watchers.filter(w => w !== watcher);
      watchRoom = undefined;
      watcher = undefined;
      lobbyUpdate();
      return;
    }
    if (active()) {
      leave(room!, seat!);
      room = undefined;
      seat = undefined;
    }
  });
  socket.on('disconnect', () => {
    if (watching()) {
      const r = watchRoom!;
      const w = watcher!;
      w.sid = null;
      w.timer = setTimeout(() => {
        r.watchers = r.watchers.filter(x => x !== w);
        lobbyUpdate();
      }, GRACE);
      return;
    }
    if (!active()) {
      return;
    }
    const r = room!;
    const s = seat!;
    if (!r.game || r.game.winner) {
      leave(r, s);
      return;
    }
    s.sid = null;
    if (r.takeover) {
      s.timer = setTimeout(() => takeOver(r, s), 6000); // short wait so a page refresh does not trigger it
    } else {
      s.timer = setTimeout(() => leave(r, s), GRACE);
    }
  });
});

http.listen(PORT, '0.0.0.0', () => console.log(`Listening on ${PORT}`));
