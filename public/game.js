const socket = io();
const $ = id => document.getElementById(id);
const HEX = { r: 0xd7263d, y: 0xe9b200, g: 0x238b45, b: 0x1d63c4, w: 0x111111 };
const NAMES = { r: 'Red', y: 'Yellow', g: 'Green', b: 'Blue' };
const LABEL = { skip: 'SKIP', all: 'SKIP\nALL', rev: 'REV', disc: 'DROP\nCOLOR', w4r: 'REV\n+4', w6: '+6', w10: '+10', roul: 'COLOR\nSPIN' };
let state = null, previous = null, scene = null, toastTimer;

function button(parent, text, fn) {
  const b = document.createElement('button');
  b.textContent = text;
  b.onclick = fn;
  parent.append(b);
  return b;
}
function show(id) {
  for (const p of ['menu', 'lobby']) {
    $(p).hidden = p !== id;
  }
  $('modal').hidden = true;
}
function toast(text) {
  $('toast').textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').textContent = '', 3000);
}
function ask(title, options) {
  const m = $('modal');
  m.textContent = title;
  m.hidden = false;
  for (const [text, fn] of options) {
    button(m, text, () => {
      m.hidden = true;
      fn();
    });
  }
}
function toMenu() {
  sessionStorage.removeItem('token');
  state = null;
  previous = null;
  draw();
  show('menu');
}

for (const id of ['create', 'random']) {
  $(id).onclick = () => socket.emit(id, { name: $('name').value, max: $('max').value });
}
socket.on('connect', () => {
  const token = sessionStorage.getItem('token');
  if (token) {
    socket.emit('rejoin', { token });
  }
});
socket.on('disconnect', () => toast('Connection lost. Reconnecting'));
socket.on('gone', toMenu);
socket.on('joined', t => sessionStorage.setItem('token', t));
socket.on('err', toast);
socket.on('rooms', rooms => {
  const box = $('rooms');
  box.textContent = rooms.length ? '' : 'No rooms yet. Create one.';
  for (const r of rooms) {
    const row = document.createElement('div');
    box.append(row);
    const b = button(row, `${r.host}'s room, ${r.n}/${r.max}${r.started ? ' (playing)' : ''}`,
      () => socket.emit('join', { room: r.id, name: $('name').value }));
    b.disabled = r.started || r.n >= r.max;
  }
});
const invited = new URLSearchParams(location.search).get('room');
if (invited) {
  const join = button($('menu'), 'Join your friend\'s room', () => socket.emit('join', { room: invited, name: $('name').value }));
  $('max').before(join);
}
function add(parent, tag, text, cls = '') {
  const e = document.createElement(tag);
  e.textContent = text;
  e.className = cls;
  parent.append(e);
  return e;
}
socket.on('lobby', l => {
  show('lobby');
  const box = $('lobby');
  box.textContent = '';
  const sheet = add(box, 'div', '', 'sheet');
  add(sheet, 'h2', 'Waiting room');
  add(sheet, 'p', `${l.players.length} of ${l.max} players`);
  for (let i = 0; i < l.max; i++) {
    const p = l.players[i];
    let text = 'Empty seat';
    if (p) {
      text = p.name + (p.id === l.you ? ' (you)' : '') + (p.id === l.host ? ' ★ host' : '') + (p.ready ? ' ✓' : '');
    }
    add(sheet, 'div', text, p ? 'seat' : 'seat empty');
  }
  const link = `${location.origin}/?room=${l.room}`;
  const field = add(sheet, 'input', '');
  field.value = link;
  field.readOnly = true;
  button(sheet, 'Copy invite link', async () => {
    try {
      await navigator.clipboard.writeText(link);
      toast('Link copied');
    } catch {
      field.select();
      toast('Press and hold the link to copy it');
    }
  });
  if (l.you === l.host) {
    const start = button(sheet, l.players.length < 2 ? 'Need 2 players to start' : 'Start game', () => socket.emit('start'));
    start.disabled = l.players.length < 2;
  } else {
    button(sheet, 'I\'m ready', () => socket.emit('ready'));
  }
  button(sheet, 'Leave room', () => {
    socket.emit('leave');
    toMenu();
  }).className = 'quiet';
});
socket.on('state', s => {
  show(null);
  previous = state;
  state = s;
  draw();
  if (s.log.length) {
    toast(s.log.join(' | '));
  }
  if (s.winner) {
    sessionStorage.removeItem('token');
    const w = s.players.find(p => p.id === s.winner);
    ask(w.id === s.you ? 'You win!' : `${w.name} wins`, [['Back to menu', toMenu]]);
  } else if (s.roulette && s.turn === s.you) {
    pickColor('Color roulette: pick your color', color => socket.emit('roulette', { color }));
  }
});

function pickColor(title, fn) {
  ask(title, Object.entries(NAMES).map(([c, n]) => [n, () => fn(c)]));
}
function play(card) {
  const send = extra => socket.emit('play', { card: card.id, ...extra });
  if (card.c === 'w' && card.v !== 'roul') {
    pickColor('Pick a color', color => send({ color }));
  } else if (card.v === '7' && state.hand.length > 1) {
    const others = state.players.filter(p => p.id !== state.you && !p.out);
    ask('Swap hands with', others.map(p => [`${p.name} (${p.n} cards)`, () => send({ target: p.id })]));
  } else {
    send({});
  }
}

function card(x, y, w, c) {
  const h = w * 1.5;
  const g = scene.add.graphics();
  g.fillStyle(0xffffff).fillRoundedRect(-w / 2, -h / 2, w, h, w * 0.14);
  g.fillStyle(c ? HEX[c.c] : 0x222222).fillRoundedRect(-w / 2 + 3, -h / 2 + 3, w - 6, h - 6, w * 0.11);
  const text = c ? LABEL[c.v] || c.v : 'NO\nMERCY';
  const t = scene.add.text(0, 0, text, {
    fontFamily: 'Impact, sans-serif', align: 'center', color: '#fff', stroke: '#000', strokeThickness: 3,
    fontSize: Math.round(w * (text.length < 3 ? 0.55 : 0.24)) + 'px',
  }).setOrigin(0.5);
  return scene.add.container(x, y, [g, t]).setSize(w, h);
}
function label(x, y, text, color = '#fff') {
  return scene.add.text(x, y, text, { fontSize: '14px', color, align: 'center' }).setOrigin(0.5);
}

function draw() {
  if (!scene) {
    return;
  }
  scene.tweens.killAll();
  scene.children.removeAll(true);
  const s = state;
  if (!s) {
    return;
  }
  const { width: W, height: H } = scene.scale;
  const cw = Math.max(40, Math.min(84, W / 7, H / 8));
  const cx = W / 2, cy = H * 0.45;
  const mine = s.players.findIndex(p => p.id === s.you);
  const order = s.players.map((_, i) => s.players[(mine + i) % s.players.length]);
  const spots = {};
  order.forEach((p, i) => {
    const a = Math.PI / 2 + i * 2 * Math.PI / order.length;
    const x = cx + Math.cos(a) * W * 0.38;
    const y = i ? cy + Math.sin(a) * H * 0.3 : H - cw * 1.5 - 55;
    spots[p.id] = { x, y };
    label(x, y, `${p.id === s.turn ? '▶ ' : ''}${p.name}\n${p.out ? 'OUT' : p.n + ' cards'}`, p.id === s.turn ? '#ffd23f' : '#fff');
  });

  const pile = card(cx - cw * 0.7, cy, cw);
  if (s.turn === s.you && !s.roulette && !s.mustPlay) {
    pile.setInteractive({ useHandCursor: true }).on('pointerdown', () => socket.emit('draw'));
  }
  const top = card(cx + cw * 0.7, cy, cw, s.top);
  if (previous && previous.top.id !== s.top.id) {
    const from = spots[previous.turn];
    top.setPosition(from.x, from.y).setScale(0.5);
    scene.tweens.add({ targets: top, x: cx + cw * 0.7, y: cy, scale: 1, angle: 360, duration: 350 });
    if (s.top.c === 'w' || s.top.v.startsWith('+')) {
      scene.cameras.main.shake(200, 0.008);
    }
  }
  scene.add.circle(cx, cy - cw - 12, 10, HEX[s.color]).setStrokeStyle(2, 0xffffff);
  label(cx, cy - cw - 34, `${NAMES[s.color]} ${s.dir > 0 ? '↻' : '↺'}`);
  let hint = '';
  if (s.turn === s.you) {
    hint = s.mustPlay ? 'Play the card you drew' : 'Your turn';
  }
  if (s.pending) {
    hint = s.turn === s.you ? `Stack, or tap the pile to take ${s.pending}` : `Stack: +${s.pending}`;
  }
  label(cx, cy + cw + 12, hint, '#ffd23f');

  // Large hands wrap into rows of 12 so every card stays tappable
  const n = s.hand.length;
  const perRow = 12;
  const rows = Math.ceil(n / perRow);
  const old = new Set(previous ? previous.hand.map(c => c.id) : []);
  s.hand.forEach((c, i) => {
    const row = Math.floor(i / perRow);
    const count = Math.min(perRow, n - row * perRow);
    const gap = Math.min(cw + 6, (W - cw - 16) / Math.max(1, count - 1));
    const ok = s.playable.includes(c.id);
    const x = cx + (i % perRow - (count - 1) / 2) * gap;
    const y = H - cw * 0.75 - (rows - 1 - row) * cw * 0.6 - (ok ? 18 : 6);
    const view = card(x, y, cw, c).setAlpha(ok || s.turn !== s.you ? 1 : 0.55);
    if (!old.has(c.id)) {
      view.setPosition(cx - cw * 0.7, cy);
      scene.tweens.add({ targets: view, x, y, duration: 300, delay: Math.min(i * 30, 300) });
    }
    if (ok) {
      view.setInteractive({ useHandCursor: true }).on('pointerdown', () => play(c));
    }
  });
}

new Phaser.Game({
  type: Phaser.AUTO, parent: 'game', backgroundColor: '#3b0d18',
  scale: { mode: Phaser.Scale.RESIZE, width: '100%', height: '100%' },
  scene: { create() {
    scene = this;
    this.scale.on('resize', () => {
      previous = state;
      draw();
    });
    draw();
  } },
});
