import express from 'express';
import { createServer } from 'http';
import { Server, Socket } from 'socket.io';
import { randomUUID } from 'crypto';
import path from 'path';
import { Game } from './engine';
import { RULES } from './rules';

type Seat = { id: string; token: string; name: string; avatar: number; ready: boolean; sid: string | null; timer?: NodeJS.Timeout };
type Room = { id: string; max: number; seats: Seat[]; game?: Game };

const PORT = Number(process.env.PORT || 3000);
const GRACE = Number(process.env.RECONNECT_SECONDS || 60) * 1000;
const MAX_ROOMS = Number(process.env.MAX_ROOMS || 200);
const app = express();
app.use(express.static(path.join(__dirname, '../public')));
app.get('/phaser.js', (_q, r) => r.sendFile(path.join(__dirname, '../node_modules/phaser/dist/phaser.min.js')));
const http = createServer(app);
const io = new Server(http, { maxHttpBufferSize: 4096 });
const rooms = new Map<string, Room>();

const list = () => [...rooms.values()].map(r => ({
  id: r.id, host: r.seats[0]?.name, n: r.seats.length, max: r.max, started: !!r.game,
}));
const AVATARS = 10;
const cleanAvatar = (v: unknown) => {
  const n = Math.floor(Number(v));
  return n >= 0 && n < AVATARS ? n : 0;
};
const lobbyUpdate = () => io.emit('rooms', list());

function sync(room: Room) {
  for (const s of room.seats) {
    if (!s.sid) {
      continue;
    }
    if (room.game) {
      io.to(s.sid).emit('state', room.game.view(s.id));
    } else {
      io.to(s.sid).emit('lobby', {
        you: s.id, max: room.max, room: room.id, host: room.seats[0].id,
        players: room.seats.map(p => ({ id: p.id, name: p.name, avatar: p.avatar, ready: p.ready })),
      });
    }
  }
  if (room.game?.winner) {
    room.seats.forEach(s => clearTimeout(s.timer));
    rooms.delete(room.id);
    lobbyUpdate();
  }
}

function maybeStart(room: Room) {
  const enough = room.seats.length >= RULES.minPlayers;
  if (!room.game && enough && (room.seats.length === room.max || room.seats.every(s => s.ready))) {
    room.game = new Game(room.seats);
    lobbyUpdate();
  }
}

function leave(room: Room, seat: Seat) {
  clearTimeout(seat.timer);
  seat.sid = null;
  if (room.game) {
    room.game.forfeit(seat.id);
    seat.token = '';
  } else {
    room.seats = room.seats.filter(s => s !== seat);
    maybeStart(room);
  }
  const occupied = room.seats.some(s => s.sid || (room.game && s.token));
  if (!occupied) {
    room.seats.forEach(s => clearTimeout(s.timer));
    rooms.delete(room.id);
  } else {
    sync(room);
  }
  lobbyUpdate();
}

io.on('connection', (socket: Socket) => {
  let room: Room | undefined;
  let seat: Seat | undefined;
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

  const join = (r: Room | undefined, raw: unknown, avatar?: unknown) => {
    const name = String(raw ?? '').trim().slice(0, 16);
    if (active()) {
      throw new Error('You are already in a room');
    }
    if (!name) {
      throw new Error('Enter a display name');
    }
    if (!r || r.game || r.seats.length >= r.max) {
      throw new Error('That room is not available');
    }
    room = r;
    seat = { id: randomUUID().slice(0, 8), token: randomUUID(), name, avatar: cleanAvatar(avatar), ready: false, sid: socket.id };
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
    return { id: randomUUID().slice(0, 8), max: n, seats: [] };
  };

  on('create', d => join(fresh(d.max), d.name, d.avatar));
  on('join', d => join(rooms.get(String(d.room)), d.name, d.avatar));
  on('random', d => {
    const open = [...rooms.values()].filter(r => !r.game && r.seats.length < r.max);
    join(open[Math.floor(Math.random() * open.length)] ?? fresh(4), d.name, d.avatar);
  });
  on('rejoin', d => {
    for (const r of rooms.values()) {
      const s = r.seats.find(x => x.token && x.token === d.token);
      if (s) {
        clearTimeout(s.timer);
        room = r;
        seat = s;
        s.sid = socket.id;
        sync(r);
        return;
      }
    }
    socket.emit('gone');
  });

  const act = (event: string, fn: (g: Game, id: string, d: any) => void) => on(event, d => {
    if (!active()?.game) {
      throw new Error('No active match');
    }
    fn(room!.game!, seat!.id, d);
    sync(room!);
  });
  act('play', (g, id, d) => g.play(id, Number(d.card), d.color, d.target));
  act('draw', (g, id) => g.draw(id));
  act('roulette', (g, id, d) => g.chooseRoulette(id, d.color));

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
    if (room!.seats[0] !== seat) {
      throw new Error('Only the host can start');
    }
    if (room!.seats.length < RULES.minPlayers) {
      throw new Error('You need at least 2 players');
    }
    room!.game = new Game(room!.seats);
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
    if (active()) {
      leave(room!, seat!);
      room = undefined;
      seat = undefined;
    }
  });
  socket.on('disconnect', () => {
    if (!active()) {
      return;
    }
    const r = room!;
    const s = seat!;
    if (!r.game) {
      leave(r, s);
      return;
    }
    s.sid = null;
    s.timer = setTimeout(() => leave(r, s), GRACE);
  });
});

http.listen(PORT, '0.0.0.0', () => console.log(`Listening on ${PORT}`));
