const socket = io();
const $ = id => document.getElementById(id);
const HEX = { r: 0xe5252f, y: 0xffc400, g: 0x2bab46, b: 0x1272d9, w: 0x111111 };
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
  $('edit').hidden = true;
  $('rename').hidden = true;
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
  $('edit').hidden = false;
  myName = l.players.find(p => p.id === l.you).name;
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
  $('edit').hidden = false;
  myName = s.players.find(p => p.id === s.you).name;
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

let myName = '';
$('edit').onclick = () => {
  $('newname').value = myName;
  $('rename').hidden = false;
  $('newname').focus();
};
$('save').onclick = () => {
  socket.emit('rename', { name: $('newname').value });
  $('rename').hidden = true;
};
$('cancel').onclick = () => $('rename').hidden = true;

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

// Card images live in public/CARDS. Each colored card has one source color, recolored for the other three.
const FILES = { 0: 'zero', 1: 'one', 2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six', 7: 'seven-swap', 8: 'eight', 9: 'nine',
  skip: 'skip', all: 'skip-everyone', rev: 'reverse', '+2': 'two-draw', '+4': 'four-draw', disc: 'discard-all' };
const SOURCE = { 7: 'yellow', skip: 'yellow', all: 'red', '+4': 'red', rev: 'blue' };
const WILD = { w4r: 'wild-reverse-four-draw', w6: 'wild-draw-six', w10: 'wild-ten-draw', roul: 'wild-roulette' };

function recolor(ctx, w, h, hex) {
  const image = ctx.getImageData(0, 0, w, h);
  const d = image.data;
  const tint = [hex >> 16, (hex >> 8) & 255, hex & 255];
  const chroma = [];
  for (let i = 0; i < d.length; i += 4) {
    const max = Math.max(d[i], d[i + 1], d[i + 2]);
    if (max > 60 && max - Math.min(d[i], d[i + 1], d[i + 2]) > max * 0.3) {
      chroma.push(i);
    }
  }
  const values = chroma.map(i => Math.max(d[i], d[i + 1], d[i + 2]));
  const ref = [...values].sort((x, y) => x - y)[Math.floor(values.length * 0.6)] || 255;
  chroma.forEach((i, k) => {
    const light = Math.min(1.08, values[k] / ref);
    tint.forEach((t, j) => d[i + j] = t * light);
  });
  ctx.putImageData(image, 0, 0);
}
function loadImage(src) {
  return new Promise(done => {
    const img = new Image();
    img.onload = () => done(img);
    img.onerror = () => done(null);
    img.src = src;
  });
}
function addTexture(key, img, tint) {
  if (!img) {
    return;
  }
  const t = scene.textures.createCanvas(key, 168, 260);
  t.context.drawImage(img, 0, 0, 168, 260);
  if (tint !== undefined) {
    recolor(t.context, 168, 260, tint);
  }
  t.refresh();
}
async function loadCards() {
  const colors = { r: 'red', y: 'yellow', g: 'green', b: 'blue' };
  const jobs = Object.entries(FILES).map(async ([v, file]) => {
    const source = SOURCE[v] || 'green';
    const img = await loadImage(`/CARDS/${file}-${source}.svg`);
    for (const [c, name] of Object.entries(colors)) {
      addTexture(c + v, img, HEX[c]);
    }
  });
  for (const [v, file] of Object.entries(WILD)) {
    jobs.push(loadImage(`/CARDS/${file}.svg`).then(img => addTexture('w' + v, img)));
  }
  await Promise.all(jobs);
  previous = state;
  draw();
}

function card(x, y, w, c) {
  const h = w * 1.55;
  const key = c ? c.c + c.v : '';
  let parts;
  if (c && scene.textures.exists(key)) {
    parts = [scene.add.image(0, 0, key).setDisplaySize(w, h)];
  } else {
    // drawn fallback: card back, or a card whose image is missing
    const g = scene.add.graphics();
    g.fillStyle(0xffffff).fillRoundedRect(-w / 2, -h / 2, w, h, w * 0.14);
    g.fillStyle(c ? HEX[c.c] : 0x17070b).fillRoundedRect(-w / 2 + 3, -h / 2 + 3, w - 6, h - 6, w * 0.11);
    const text = c ? LABEL[c.v] || c.v : 'NO\nMERCY';
    parts = [g, scene.add.text(0, 0, text, {
      fontFamily: 'Impact, sans-serif', align: 'center', color: '#fff', stroke: '#000', strokeThickness: 3,
      fontSize: Math.round(w * (text.length < 3 ? 0.55 : 0.24)) + 'px',
    }).setOrigin(0.5)];
  }
  return scene.add.container(x, y, parts).setSize(w, h);
}
function glow(w, color) {
  const g = scene.add.graphics();
  const h = w * 1.55;
  [[14, 0.15], [9, 0.3], [5, 1]].forEach(([width, alpha]) => {
    g.lineStyle(width, color, alpha).strokeRoundedRect(-w / 2 - 1, -h / 2 - 1, w + 2, h + 2, w * 0.14);
  });
  scene.tweens.add({ targets: g, alpha: 0.35, duration: 600, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
  return g;
}
function label(x, y, text, color = '#fff') {
  return scene.add.text(x, y, text, { fontFamily: 'system-ui, sans-serif', resolution: 2, fontSize: '15px', fontStyle: 'bold', color, align: 'center', stroke: '#000', strokeThickness: 3 }).setOrigin(0.5);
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
  const cw = Math.max(36, Math.min(84, W / 6.5, H / 9));
  const n = s.hand.length;
  const perRow = Math.max(6, Math.min(14, Math.floor((W - 16) / (cw * 0.55))));
  const rows = Math.max(1, Math.ceil(n / perRow));
  const handTop = H - cw * 1.55 - (rows - 1) * cw * 0.6 - 30;

  // round table: center of the free area above the hand
  const cx = W / 2, cy = (48 + handTop) / 2;
  const ry = Math.max(90, Math.min((handTop - 48) / 2 - 28, (W / 2 - 48) * 1.4));
  const rx = Math.max(100, Math.min(W / 2 - 48, ry * 1.2));
  scene.add.ellipse(cx, cy, rx * 2, ry * 2, 0x0f8a6a).setStrokeStyle(10, 0xffb703);

  const mine = s.players.findIndex(p => p.id === s.you);
  const spots = {};
  s.players.forEach((_, i) => {
    const p = s.players[(mine + i) % s.players.length];
    const a = Math.PI / 2 + i * 2 * Math.PI / s.players.length;
    const x = cx + Math.cos(a) * rx;
    const y = cy + Math.sin(a) * ry;
    spots[p.id] = { x, y };
    const turn = p.id === s.turn;
    scene.add.circle(x, y, 22, turn ? 0xffd23f : 0x17143a).setStrokeStyle(3, 0xffffff);
    if (turn) {
      const ring = scene.add.circle(x, y, 27).setStrokeStyle(4, 0xffd23f);
      scene.tweens.add({ targets: ring, scale: 1.3, alpha: 0.2, duration: 700, repeat: -1 });
    }
    label(x, y, p.out ? '✕' : String(p.n), turn ? '#fff' : '#ffd23f');
    label(x, y + 32, i ? p.name.slice(0, 10) : 'You', turn ? '#ffd23f' : '#fff');
  });

  [3, 2, 1].forEach(k => card(cx - cw * 0.62 - k * 3, cy - k * 3, cw));
  const pile = card(cx - cw * 0.62, cy, cw);
  if (s.turn === s.you && !s.roulette && !s.mustPlay) {
    pile.setInteractive({ useHandCursor: true }).on('pointerdown', () => socket.emit('draw'));
  }
  const tx = cx + cw * 0.62;
  glow(cw, HEX[s.color]).setPosition(tx, cy);
  s.under.forEach(c => {
    card(tx + (c.id % 7 - 3) * 4, cy + (c.id % 5 - 2) * 3, cw, c).setAngle(c.id % 31 - 15);
  });
  const top = card(tx, cy, cw, s.top);
  if (previous && previous.top.id !== s.top.id) {
    const from = spots[previous.turn];
    top.setPosition(from.x, from.y).setScale(0.5);
    scene.tweens.add({ targets: top, x: tx, y: cy, scale: 1, angle: 360, duration: 350 });
    if (s.top.c === 'w' || s.top.v.startsWith('+')) {
      scene.cameras.main.shake(200, 0.008);
    }
  }
  label(cx, cy - cw * 0.78 - 18, `${NAMES[s.color]} ${s.dir > 0 ? '↻' : '↺'}`);
  let hint = '';
  if (s.turn === s.you) {
    hint = s.mustPlay ? 'Play the card you drew' : 'Your turn';
  }
  if (s.pending) {
    hint = s.turn === s.you ? `Stack or take ${s.pending}` : `Stack: +${s.pending}`;
  }
  label(cx, cy + cw * 0.78 + 18, hint, '#ffd23f');
  if (s.pending) {
    const badge = label(tx + cw * 0.5, cy - cw * 0.7, `+${s.pending}`, '#ff5a5f').setFontSize(28);
    scene.tweens.add({ targets: badge, scale: 1.35, duration: 400, yoyo: true, repeat: -1 });
  }

  const old = new Set(previous ? previous.hand.map(c => c.id) : []);
  s.hand.forEach((c, i) => {
    const row = Math.floor(i / perRow);
    const count = Math.min(perRow, n - row * perRow);
    const gap = Math.min(cw + 6, (W - cw - 16) / Math.max(1, count - 1));
    const ok = s.playable.includes(c.id);
    const x = cx + (i % perRow - (count - 1) / 2) * gap;
    const y = H - cw * 0.8 - (rows - 1 - row) * cw * 0.6 - (ok ? 18 : 4);
    const view = card(x, y, cw, c).setAlpha(ok || s.turn !== s.you ? 1 : 0.75);
    if (!old.has(c.id)) {
      view.setPosition(cx - cw * 0.62, cy);
      scene.tweens.add({ targets: view, x, y, duration: 300, delay: Math.min(i * 30, 300) });
    }
    if (ok) {
      view.addAt(glow(cw, 0xfff36b), 0);
      view.setInteractive({ useHandCursor: true }).on('pointerdown', () => play(c));
      view.on('pointerover', () => scene.tweens.add({ targets: view, y: y - 16, scale: 1.12, duration: 120 }));
      view.on('pointerout', () => scene.tweens.add({ targets: view, y, scale: 1, duration: 120 }));
    }
  });
}

new Phaser.Game({
  type: Phaser.AUTO, parent: 'game', backgroundColor: '#1a1647',
  scale: { mode: Phaser.Scale.RESIZE, width: '100%', height: '100%' },
  scene: { create() {
    scene = this;
    this.scale.on('resize', () => {
      previous = state;
      draw();
    });
    draw();
    loadCards();
  } },
});
