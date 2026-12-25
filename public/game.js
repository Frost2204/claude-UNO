const socket = io();
const $ = id => document.getElementById(id);
const HEX = { r: 0xe5252f, y: 0xffc400, g: 0x2bab46, b: 0x1272d9, w: 0x111111 };
const NAMES = { r: 'Red', y: 'Yellow', g: 'Green', b: 'Blue' };
const LABEL = { skip: 'SKIP', all: 'SKIP\nALL', rev: 'REV', disc: 'DROP\nCOLOR', w4r: 'REV\n+4', w6: '+6', w10: '+10', roul: 'COLOR\nSPIN' };
let state = null, previous = null, scene = null, toastTimer, toastHeld = false;
const TOP = 62; // space kept free at the top of the table for the log and buttons
const store = {
  get: (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
};

// ---------- color themes (each one is a matching dark or light combo) ----------
// bg/bgA/bgB = page, table/rim = the round table, node = player circles, accent = whose turn it is,
// ink = text color on light themes, b1/b2 = button colors.
const PALETTES = {
  midnight: { n: 'Midnight Grape', dark: 1, bg: '#1a1647', bgA: '#35307a', bgB: '#12102e', table: 0x0f8a6a, rim: 0xffb703, node: 0x17143a, accent: 0xffd23f, b1: '#ffe066', b2: '#ffb703' },
  cloud: { n: 'Cloud Candy', dark: 0, bg: '#e4e0ff', bgA: '#ffffff', bgB: '#d6d0ff', table: 0x3fb28f, rim: 0xff9f1c, node: 0xffffff, accent: 0xff7a00, ink: '#1b1740', b1: '#ffe066', b2: '#ffb703' },
  bubblegum: { n: 'Bubblegum Pop', dark: 0, bg: '#ffd9e8', bgA: '#fff4f9', bgB: '#ffc2dc', table: 0xff8fb8, rim: 0xffffff, node: 0xffffff, accent: 0xd6246e, ink: '#4a1230', b1: '#ffb3d1', b2: '#ff7eb0' },
  cocoa: { n: 'Cocoa Mint', dark: 1, bg: '#241915', bgA: '#4a342d', bgB: '#1c120f', table: 0x3f9c82, rim: 0xe8c39e, node: 0x3a2a26, accent: 0x7ef0cb, b1: '#bdf5e1', b2: '#6fd9b6' },
  ocean: { n: 'Ocean Pearl', dark: 0, bg: '#d6eeff', bgA: '#f2faff', bgB: '#b9e0fb', table: 0x3b9ccf, rim: 0xffffff, node: 0xffffff, accent: 0xff5a45, ink: '#0b2a44', b1: '#9fe0ff', b2: '#53b8f2' },
  berry: { n: 'Berry Night', dark: 1, bg: '#240a2f', bgA: '#4a1a63', bgB: '#190522', table: 0x8a35b0, rim: 0xff7ac8, node: 0x2e1040, accent: 0xffd166, b1: '#ffb3e1', b2: '#ff6fbd' },
  peach: { n: 'Peach Sunset', dark: 0, bg: '#ffe6d1', bgA: '#fff6ec', bgB: '#ffd3b0', table: 0xe9805f, rim: 0xffe0a3, node: 0xffffff, accent: 0x7b2fe0, ink: '#4a2012', b1: '#ffd0a8', b2: '#ff9d6b' },
  forest: { n: 'Forest Moss', dark: 1, bg: '#0f2a1e', bgA: '#1f5a3e', bgB: '#0a1c14', table: 0x2f7d4f, rim: 0xd9b44a, node: 0x12301f, accent: 0xffe066, b1: '#d4f5a8', b2: '#9ede54' },
  lavender: { n: 'Lavender Milk', dark: 0, bg: '#efe7ff', bgA: '#ffffff', bgB: '#e1d4ff', table: 0x9b7fe0, rim: 0xffffff, node: 0xffffff, accent: 0xe0368a, ink: '#2b1a5a', b1: '#d9c8ff', b2: '#b496ff' },
  cola: { n: 'Cherry Cola', dark: 1, bg: '#2b0a12', bgA: '#5a1424', bgB: '#1d060c', table: 0xa8283d, rim: 0xffd1a3, node: 0x3a0f19, accent: 0xffd23f, b1: '#ffc2a3', b2: '#ff8a5c' },
};
const hex = n => '#' + n.toString(16).padStart(6, '0');
let themeName = store.get('palette', '') || (matchMedia('(prefers-color-scheme: light)').matches ? 'cloud' : 'midnight');
if (!PALETTES[themeName]) { themeName = 'midnight'; }
const T = () => {
  const p = PALETTES[themeName];
  return { ...p, nodeText: p.dark ? '#ffffff' : p.ink, plate: p.dark ? 0x000000 : 0xffffff, accentText: hex(p.accent), arrow: p.dark ? 0x9ff5d6 : 0xffffff };
};
function applyTheme() {
  const p = PALETTES[themeName], r = document.documentElement.style;
  r.setProperty('--text', p.dark ? '#fff' : p.ink);
  r.setProperty('--bg', `radial-gradient(circle at 50% 35%,${p.bgA},${p.bgB} 75%)`);
  r.setProperty('--modal', p.bgB + 'ee');
  r.setProperty('--btn1', p.b1);
  r.setProperty('--btn2', p.b2);
  r.setProperty('--accent', hex(p.accent));
  if (scene) {
    scene.cameras.main.setBackgroundColor(p.bg);
  }
}
function buildThemePanel() {
  const box = $('themepanel');
  box.textContent = '';
  add(box, 'h3', '🎨 Themes');
  Object.entries(PALETTES).forEach(([key, p]) => {
    const b = document.createElement('button');
    b.className = 'pal' + (key === themeName ? ' sel' : '');
    const dots = add(b, 'div', '', 'dots');
    [p.bgA, hex(p.table), hex(p.accent)].forEach(c => { const i = document.createElement('i'); i.style.background = c; dots.append(i); });
    add(b, 'span', p.n);
    add(b, 'small', p.dark ? '🌙' : '☀️');
    b.onclick = () => {
      themeName = key;
      store.set('palette', key);
      applyTheme();
      buildThemePanel();
      previous = state;
      draw();
      if (state) { updateHud(state); }
    };
    box.append(b);
  });
}
applyTheme();
$('theme').onclick = () => {
  $('sndpanel').hidden = true;
  $('histpanel').hidden = true;
  buildThemePanel();
  $('themepanel').hidden = !$('themepanel').hidden;
};

// ---------- sound effects (files in public/sfx) ----------
const Sound = (() => {
  const names = ['click', 'card_play', 'card_draw', 'turn', 'skip', 'reverse', 'wild', 'penalty', 'swap', 'roulette', 'out', 'win', 'lose', 'join', 'uno', 'catch'];
  const buffers = {};
  let ctx, master, vol = Number(store.get('vol', 70)) / 100, muted = store.get('muted', '0') === '1';
  const apply = () => { if (master) master.gain.value = muted ? 0 : vol * vol; };
  function init() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.connect(ctx.destination);
    apply();
    names.forEach(async n => {
      try {
        const res = await fetch(`/sfx/${n}.mp3`);
        buffers[n] = await ctx.decodeAudioData(await res.arrayBuffer());
      } catch {}
    });
  }
  return {
    init,
    play(n, delay = 0) {
      if (!ctx || muted || !vol || !buffers[n]) return;
      const src = ctx.createBufferSource();
      src.buffer = buffers[n];
      src.connect(master);
      src.start(ctx.currentTime + delay);
    },
    get vol() { return vol; }, get muted() { return muted; },
    setVol(v) { vol = v / 100; store.set('vol', v); apply(); },
    setMuted(m) { muted = m; store.set('muted', m ? '1' : '0'); apply(); },
  };
})();
for (const ev of ['pointerdown', 'keydown']) {
  addEventListener(ev, () => Sound.init(), { passive: true });
}
document.addEventListener('click', e => {
  if (e.target.closest('button') && !e.target.closest('#sndpanel')) {
    Sound.play('click');
  }
});
function syncSoundUi() {
  $('vol').value = Math.round(Sound.vol * 100);
  $('volnum').textContent = Sound.muted ? 'muted' : Math.round(Sound.vol * 100);
  $('mute').textContent = Sound.muted ? 'Unmute' : 'Mute';
  $('snd').textContent = Sound.muted || !Sound.vol ? '🔇' : '🔊';
}
$('snd').onclick = () => { $('themepanel').hidden = true; $('histpanel').hidden = true; $('sndpanel').hidden = !$('sndpanel').hidden; };
$('vol').oninput = e => {
  Sound.setVol(Number(e.target.value));
  if (Sound.muted && Sound.vol) {
    Sound.setMuted(false);
  }
  syncSoundUi();
};
$('vol').onchange = () => Sound.play('card_play');
$('mute').onclick = () => {
  Sound.setMuted(!Sound.muted);
  syncSoundUi();
};
syncSoundUi();

// ---------- profile icons (files in public/avatars) ----------
const AVATARS = ['0-fox', '1-cat', '2-panda', '3-frog', '4-robot', '5-owl', '6-bear', '7-bunny', '8-alien', '9-penguin'];
const avatarSrc = i => `/avatars/${AVATARS[i] || AVATARS[0]}.svg`;
let myAvatar = Math.min(AVATARS.length - 1, Math.max(0, Number(store.get('avatar', 0)) || 0));
function picker(box, current, onPick) {
  box.textContent = '';
  AVATARS.forEach((_, i) => {
    const img = document.createElement('img');
    img.src = avatarSrc(i);
    img.alt = `Icon ${i + 1}`;
    img.tabIndex = 0;
    img.className = i === current ? 'sel' : '';
    const choose = () => {
      onPick(i);
      picker(box, i, onPick);
    };
    img.onclick = choose;
    img.onkeydown = e => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), choose());
    box.append(img);
  });
}
picker($('avatars'), myAvatar, i => {
  myAvatar = i;
  store.set('avatar', i);
});
$('name').value = store.get('name', '');
$('name').addEventListener('input', () => store.set('name', $('name').value));
const me = () => ({ name: $('name').value, avatar: myAvatar });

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
const LOG_ICON = [[/played/, '🃏'], [/draws|drew|took/, '📥'], [/UNO|caught/, '🔔'], [/swapped|passed around/, '🔄'], [/out \(/, '❌'], [/skip|kept|passed/, '⏭️']];
const logLine = l => `${(LOG_ICON.find(([re]) => re.test(l)) || [0, '•'])[1]} ${l}`;
function toast(text) {
  const t = $('toast');
  t.textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.textContent = '', 3500);
}

// ---------- live log (right side toggle, saved) and full move history (left side) ----------
let logOn = store.get('log', matchMedia('(min-width: 700px)').matches ? '1' : '0') === '1';
function renderLog(s) {
  const lb = $('logbtn');
  lb.hidden = !s;
  lb.classList.toggle('off', !logOn);
  lb.textContent = logOn ? '📜 Log: on' : '📜 Log: off';
  $('histbtn').hidden = !s;
  $('leavebtn').hidden = !s || (!!s.winner && !s.spectator);
  $('leavebtn').textContent = s && s.spectator ? '🚪 Stop watching' : '🚪 Leave';
  const p = $('logpanel');
  p.hidden = !s || !logOn || !s.log.length;
  if (!p.hidden) {
    p.textContent = '';
    s.log.slice(-4).forEach(l => add(p, 'div', logLine(l)));
  }
  if (!$('histpanel').hidden) {
    renderHistory(s);
  }
}
function renderHistory(s) {
  const box = $('histpanel');
  const old = box.querySelector('.list');
  const atEnd = !old || old.scrollTop + old.clientHeight >= old.scrollHeight - 30;
  box.textContent = '';
  const h = add(box, 'h3', `All moves (${s.log.length})`);
  add(h, 'span', 'start → now').style.opacity = '.55';
  const list = add(box, 'div', '', 'list');
  s.log.forEach((l, i) => {
    const d = add(list, 'div', '');
    add(d, 'b', String(i + 1));
    d.append(logLine(l));
  });
  if (!s.log.length) { add(list, 'div', 'No moves yet'); }
  if (atEnd) { list.scrollTop = list.scrollHeight; } else { list.scrollTop = old.scrollTop; }
}
$('logbtn').onclick = () => {
  logOn = !logOn;
  store.set('log', logOn ? '1' : '0');
  renderLog(state);
};
$('leavebtn').onclick = () =>
{
  if (state && state.spectator)
  {
    leaveRoom();
    return;
  }
  ask('Leave this game?\nYou will be out of the match.', [['Leave game', leaveRoom], ['Stay', () =>
  {
    $('modal').dataset.kind = '';
    if (state && !state.winner && state.roulette && state.turn === state.you)
    {
      openRoulette(false);
    }
  }]]);
  $('modal').dataset.kind = 'leave';
};
$('histbtn').onclick = () => {
  const open = $('histpanel').hidden;
  $('sndpanel').hidden = true;
  $('themepanel').hidden = true;
  $('histpanel').hidden = !open;
  if (open && state) { renderHistory(state); }
};
function ask(title, options) {
  const m = $('modal');
  m.dataset.kind = '';
  m.textContent = title;
  m.hidden = false;
  return options.map(([text, fn, keep]) => button(m, text, () => {
    if (!keep) {
      m.hidden = true;
    }
    fn();
  }));
}
function leaveRoom() {
  socket.emit('leave');
  toMenu();
}
function toMenu() {
  hideHud();
  $('edit').hidden = true;
  $('rename').hidden = true;
  sessionStorage.removeItem('token');
  state = null;
  previous = null;
  draw();
  show('menu');
}

$('botn').value = store.get('botn', '3');
$('botlvl').value = store.get('botlvl', 'medium');
$('endmode').value = store.get('endmode', 'first');
$('solo').onclick = () => {
  store.set('botn', $('botn').value);
  store.set('botlvl', $('botlvl').value);
  store.set('endmode', $('endmode').value);
  socket.emit('solo', { ...me(), bots: Number($('botn').value), level: $('botlvl').value, mode: $('endmode').value });
};
for (const id of ['create', 'random']) {
  $(id).onclick = () => socket.emit(id, { ...me(), max: $('max').value });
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
    if (r.started) {
      // the match already began: anyone can watch it
      button(row, `👀 Watch ${r.host}'s game (${r.n} playing${r.watching ? `, ${r.watching} watching` : ''})`,
        () => socket.emit('watch', { room: r.id, name: me().name })).className = 'quiet';
    } else {
      button(row, `${r.host}'s room, ${r.n}/${r.max}`, () => socket.emit('join', { room: r.id, ...me() })).disabled = r.n >= r.max;
    }
  }
});
const invited = new URLSearchParams(location.search).get('room');
if (invited) {
  const join = button($('menu'), 'Join your friend\'s room', () => socket.emit('join', { room: invited, ...me() }));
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
  hideHud();
  show('lobby');
  $('edit').hidden = false;
  setMe(l.players.find(p => p.id === l.you));
  const box = $('lobby');
  box.textContent = '';
  const sheet = add(box, 'div', '', 'sheet');
  add(sheet, 'h2', 'Waiting room');
  add(sheet, 'p', `${l.players.length} of ${l.max} players`);
  for (let i = 0; i < l.max; i++) {
    const p = l.players[i];
    let text = 'Empty seat';
    if (p) {
      text = p.bot ? `🤖 ${p.name} (${p.bot})` : p.name + (p.id === l.you ? ' (you)' : '') + (p.id === l.host ? ' ★ host' : '') + (p.ready ? ' ✓' : '');
    }
    const row = add(sheet, 'div', '', p ? 'seat' : 'seat empty');
    if (p) {
      const img = document.createElement('img');
      img.src = avatarSrc(p.avatar);
      img.alt = '';
      row.append(img);
    }
    add(row, 'span', text).style.flex = '1';
    if (p && p.bot && l.you === l.host) {
      button(row, '✕', () => socket.emit('removebot', { id: p.id })).className = 'mini';
    }
  }
  const modeText = l.endMode === 'last' ? 'Play until ONE player is left' : 'Ends when the first player runs out of cards';
  if (l.you === l.host) {
    const em = button(sheet, `🏁 Game end: ${modeText}`, () => socket.emit('endmode', { mode: l.endMode === 'last' ? 'first' : 'last' }));
    em.className = 'quiet';
    em.style.marginBottom = '6px';
  } else {
    add(sheet, 'p', `Game end: ${modeText} (host decides)`).style.fontSize = '13px';
  }
  if (l.you === l.host) {
    // chosen before the match starts, locked once it begins
    const t = button(sheet, `🤖 Bot covers a player who disconnects: ${l.takeover ? 'ON' : 'OFF'}`, () => socket.emit('takeover', { on: !l.takeover }));
    t.className = 'quiet';
    t.style.marginBottom = '6px';
  } else {
    add(sheet, 'p', `Bot covers a player who disconnects: ${l.takeover ? 'ON' : 'OFF'} (host decides)`).style.fontSize = '13px';
  }
  if (l.you === l.host && l.players.length < l.max) {
    const row = add(sheet, 'div', '', 'botrow');
    const sel = add(row, 'select', '');
    sel.setAttribute('aria-label', 'Bot difficulty');
    [['easy', 'Easy bot'], ['medium', 'Medium bot'], ['hard', 'Hard bot']].forEach(([v, t]) => {
      const o = add(sel, 'option', t);
      o.value = v;
    });
    sel.value = store.get('botlvl', 'medium');
    sel.onchange = () => store.set('botlvl', sel.value);
    button(row, '🤖 Add bot', () => socket.emit('addbot', { level: sel.value }));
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
  release();
  const rouletteShown = !$('modal').hidden && $('modal').dataset.kind === 'roulette'; // picker already on screen
  const choiceShown = !$('modal').hidden && ['pick', 'swap'].includes($('modal').dataset.kind) ? $('modal').dataset.card : null;
  show(null);
  $('edit').hidden = !!s.spectator;
  if (!s.spectator) {
    setMe(s.players.find(p => p.id === s.you));
  }
  const old = state;
  state = s;
  const m = $('modal');
  const needRoulette = !s.winner && !s.spectator && s.roulette && s.turn === s.you;
  const leaveShown = !m.hidden && m.dataset.kind === 'leave';
  m.hidden = true;
  try {
    reactSounds(old, s);
    previous = old && old.winner && !s.winner ? null : old; // a rematch starts with a clean table
    updateHud(s);
    draw();
  } catch (e) {
    console.error(e); // a drawing problem must never hide the color picker
  }
  if (leaveShown && !s.winner)
  {
    m.hidden = false;
    return;
  }
  if (needRoulette) {
    openRoulette(rouletteShown);
    return;
  }
  if (choiceShown !== null && !s.winner && s.turn === s.you && !s.roulette && s.playable.includes(Number(choiceShown))) {
    $('modal').hidden = false; // a color/swap choice is still valid: a background update must not close it
    return;
  }
  if (s.winner && s.spectator) {
    const w = s.players.find(p => p.id === s.winner);
    const board = s.ranking ? '\n\n' + s.ranking.map((id, i) => `${['🥇', '🥈', '🥉'][i] || `${i + 1}.`} ${s.players.find(p => p.id === id).name}`).join('\n') : '';
    ask(`${w.name} wins!${board}\n\nWaiting for the next match...`, [['Stop watching', leaveRoom]]);
  } else if (s.winner) {
    const w = s.players.find(p => p.id === s.winner);
    const over = s.over || { present: [], votes: [] };
    const voted = over.votes.includes(s.you);
    const board = s.ranking ? '\n\n' + s.ranking.map((id, i) => `${['🥇', '🥈', '🥉'][i] || `${i + 1}.`} ${s.players.find(p => p.id === id).name}${id === s.you ? ' (you)' : ''}`).join('\n') : '';
    const title = `${w.id === s.you ? 'You win!' : `${w.name} wins`}${board}\n\nPlay again: ${over.votes.length}/${over.present.length}`;
    const [again] = ask(title, [
      [voted ? 'Waiting for others (tap to cancel)' : 'Play again', () => socket.emit('rematch'), true],
      ['Leave room', leaveRoom],
    ]);
    const company = over.present.length + (over.others || 0);
    again.disabled = company < 2;
    if (company < 2) {
      again.textContent = 'No one left to play with';
    }
  }
});

// ---------- UNO / catch buttons and the wins panel ----------
$('uno').onclick = () => socket.emit('uno');
$('autobtn').onclick = () => socket.emit('auto', { on: !(state && state.players.find(p => p.id === state.you)?.bot === 'auto') });
$('wins').onclick = () => $('winspanel').hidden = !$('winspanel').hidden;
function hideHud() {
  $('autobtn').hidden = true;
  $('leavebtn').hidden = true;
  $('histpanel').hidden = true;
  $('logpanel').hidden = true;
  $('logbtn').hidden = true;
  $('histbtn').hidden = true;
  $('turnbar').hidden = true;
  $('unobar').hidden = true;
  $('wins').hidden = true;
  $('winspanel').hidden = true;
}
function updateHud(s) {
  const mine = s.players.find(p => p.id === s.you);
  const alive = !s.winner && mine && !mine.out;
  const target = alive && s.vulnerable && s.vulnerable !== s.you ? s.players.find(p => p.id === s.vulnerable) : null;
  $('uno').hidden = !(alive && s.hand.length <= 2 && !mine.uno);
  $('uno').classList.toggle('urgent', s.vulnerable === s.you);
  $('catch').hidden = true; // calling someone out now happens with the red button on their profile circle
  $('unobar').hidden = $('uno').hidden;
  // big AUTO PLAY button for AFK players
  const ab = $('autobtn');
  ab.hidden = !!s.spectator || !!s.winner || !mine || mine.out;
  const autoOn = !!mine && mine.bot === 'auto';
  ab.classList.toggle('on', autoOn);
  ab.textContent = autoOn ? '🤖 AUTO PLAY: ON (tap to stop)' : '🤖 AUTO PLAY: OFF';
  renderLog(s);
  // big "whose turn" bar at the top
  const tb = $('turnbar');
  const cur = s.players.find(p => p.id === s.turn);
  tb.hidden = !!s.winner || !cur;
  if (cur && !s.winner) {
    tb.textContent = '';
    tb.className = cur.id === s.you ? 'mine' : '';
    const img = document.createElement('img');
    img.src = avatarSrc(cur.avatar);
    img.alt = '';
    tb.append(img);
    add(tb, 'span', cur.id === s.you ? '👉 YOUR TURN!' : `${s.spectator ? '👀 ' : ''}${cur.bot ? '🤖 ' : ''}${cur.name}'s turn`);
  }
  // wins by each player in this room
  $('wins').hidden = false;
  const box = $('winspanel');
  box.textContent = '';
  add(box, 'h3', '🏆 Wins');
  const best = Math.max(0, ...s.players.map(p => p.wins));
  [...s.players].sort((a, b) => b.wins - a.wins).forEach(p => {
    const row = add(box, 'div', '', 'winrow');
    const img = document.createElement('img');
    img.src = avatarSrc(p.avatar);
    img.alt = '';
    row.append(img);
    add(row, 'span', p.name + (p.id === s.you ? ' (you)' : ''));
    add(row, 'b', (best > 0 && p.wins === best ? '👑 ' : '') + p.wins);
  });
}

let myName = '', draftAvatar = 0;
function setMe(p) {
  myName = p.name;
  myAvatar = p.avatar;
  store.set('avatar', p.avatar);
  store.set('name', p.name);
  $('name').value = p.name;
  picker($('avatars'), myAvatar, i => { myAvatar = i; store.set('avatar', i); });
}
$('edit').onclick = () => {
  $('newname').value = myName;
  draftAvatar = myAvatar;
  picker($('newavatars'), draftAvatar, i => draftAvatar = i);
  $('rename').hidden = false;
  $('newname').focus();
};
$('save').onclick = () => {
  socket.emit('rename', { name: $('newname').value, avatar: draftAvatar });
  $('rename').hidden = true;
};
$('cancel').onclick = () => $('rename').hidden = true;

// Who was just caught without calling UNO (their hand grew by 2 while they were exposed).
function caughtId(prev, s) {
  const before = prev && prev.vulnerable && prev.players.find(p => p.id === prev.vulnerable);
  const now = before && s.players.find(p => p.id === before.id);
  return now && now.n === before.n + 2 && !now.out ? now.id : null;
}
function newUno(prev, s) {
  return prev ? s.players.find(p => p.uno && prev.players.find(q => q.id === p.id && !q.uno)) : null;
}
function reactSounds(prev, s) {
  if (s.winner) {
    if (!prev || !prev.winner) {
      Sound.play(s.winner === s.you ? 'win' : 'lose');
    }
    return;
  }
  if (!prev || prev.winner) {
    Sound.play('join');
    if (s.turn === s.you) {
      Sound.play('turn', 0.4);
    }
    return;
  }
  const topChanged = prev.top.id !== s.top.id;
  const t = s.top;
  if (topChanged) {
    if (s.log.slice(-3).some(l => l.includes('swapped'))) {
      Sound.play('swap');
    } else if (t.v === 'roul') {
      Sound.play('roulette');
    } else if (t.v === 'skip' || t.v === 'all') {
      Sound.play('skip');
    } else if (t.v === 'rev' || t.v === 'w4r') {
      Sound.play('reverse');
    } else if (t.v.startsWith('+') || t.v === 'w6' || t.v === 'w10') {
      Sound.play('penalty');
    } else if (t.c === 'w') {
      Sound.play('wild');
    } else {
      Sound.play('card_play');
    }
  } else if (s.dir !== prev.dir) {
    Sound.play('reverse');
  }
  const caught = caughtId(prev, s);
  const handsGrew = s.hand.length > prev.hand.length || s.players.some((p, i) => prev.players[i] && p.n > prev.players[i].n);
  if (caught) {
    Sound.play('catch');
  } else if (handsGrew) {
    Sound.play('card_draw', topChanged ? 0.25 : 0);
  }
  if (newUno(prev, s)) {
    Sound.play('uno');
  }
  if (s.players.filter(p => p.out).length > prev.players.filter(p => p.out).length) {
    Sound.play('out', 0.3);
  }
  if (s.turn === s.you && prev.turn !== s.you) {
    Sound.play('turn', 0.45);
  }
}

// ---------- sending actions safely ----------
// One action at a time: ignore extra clicks until the server answers (stops double clicks playing or drawing twice).
let busy = false, busyTimer;
function sendAction(event, payload) {
  if (busy) {
    return;
  }
  busy = true;
  clearTimeout(busyTimer);
  busyTimer = setTimeout(() => busy = false, 800);
  socket.emit(event, payload);
}
function release() {
  busy = false;
  clearTimeout(busyTimer);
}
socket.on('err', release);
const myTurn = () => !!state && !state.winner && state.turn === state.you;
// Only the main (left) mouse button or a touch counts. Right and middle clicks do nothing.
const mainButton = pointer => !(pointer && pointer.event && pointer.event.button > 0);

function pickColor(title, fn, mandatory = false) {
  // a mandatory picker (roulette) stays on screen until the server's next state replaces it,
  // so a dropped click can never leave the player stuck without a way to choose
  const options = Object.entries(NAMES).map(([c, n]) => [n, () => {
    if (!myTurn()) {
      toast('It is not your turn');
      return;
    }
    fn(c);
  }, mandatory]);
  if (!mandatory) {
    options.push(['Cancel', () => {}]);
  }
  ask(title, options);
}
function openRoulette(alreadyShown) {
  const m = $('modal');
  if (alreadyShown && m.children.length) {
    m.hidden = false; // same picker, no rebuild or flicker
    return;
  }
  pickColor('Color roulette!\nThe card before you made you pick a color.\nYou draw until that color shows up.', color => sendAction('roulette', { color }), true);
  m.dataset.kind = 'roulette';
}
// if an error comes back while the picker is needed, bring it back
socket.on('err', () => {
  if (state && !state.winner && !state.spectator && state.roulette && state.turn === state.you) {
    setTimeout(() => openRoulette(false), 50);
  }
});
function play(card) {
  if (!myTurn() || !state.playable.includes(card.id)) {
    return;
  }
  const send = extra => sendAction('play', { card: card.id, ...extra });
  if (card.c === 'w' && card.v !== 'roul') {
    pickColor('Pick a color', color => send({ color }));
    $('modal').dataset.kind = 'pick';
    $('modal').dataset.card = String(card.id);
  } else if (card.v === '7' && state.hand.length > 1) {
    const others = state.players.filter(p => p.id !== state.you && !p.out);
    ask('Swap hands with', [...others.map(p => [`${p.name} (${p.n} cards)`, () => send({ target: p.id })]), ['Cancel', () => {}]]);
    $('modal').dataset.kind = 'swap';
    $('modal').dataset.card = String(card.id);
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
async function loadAvatars() {
  await Promise.all(AVATARS.map(async (_, i) => {
    const img = await loadImage(avatarSrc(i));
    if (!img) { return; }
    const t = scene.textures.createCanvas('av' + i, 96, 96);
    const c = t.context;
    c.beginPath();
    c.arc(48, 48, 48, 0, Math.PI * 2);
    c.clip();
    c.drawImage(img, 0, 0, 96, 96);
    t.refresh();
  }));
  draw();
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

// Big word that pops up in the middle of the table (SKIP!, +6!, UNO! ...).
function burst(text, color = '#ffd23f', slot = 0) {
  const { width: W, height: H } = scene.scale;
  const size = Math.round(Math.max(28, Math.min(72, W / 7) * Math.min(1, 11 / text.length))); // long text shrinks to fit
  const t = scene.add.text(W / 2, H * 0.4 + slot * size * 1.05, text, {
    fontFamily: 'Impact, sans-serif', fontSize: size + 'px', color, stroke: '#000', strokeThickness: 8, align: 'center', resolution: 2,
  }).setOrigin(0.5).setDepth(50).setScale(0.2).setAngle(-8 + slot * 6);
  scene.tweens.add({ targets: t, scale: 1.15, angle: 0, duration: 300, ease: 'Back.Out' });
  scene.tweens.add({ targets: t, alpha: 0, y: t.y - 60, delay: 900, duration: 500, onComplete: () => t.destroy() });
}
function confetti() {
  const { width: W, height: H } = scene.scale;
  const colors = [0xe5252f, 0xffc400, 0x2bab46, 0x1272d9, 0xffffff, 0xc77dff];
  for (let i = 0; i < 90; i++) {
    const piece = scene.add.rectangle(Math.random() * W, -20, 8 + Math.random() * 8, 12 + Math.random() * 10, colors[i % colors.length]).setDepth(40);
    scene.tweens.add({
      targets: piece, y: H + 30, x: piece.x + (Math.random() - 0.5) * 160, angle: 360 * (Math.random() > 0.5 ? 2 : -2),
      delay: Math.random() * 700, duration: 2000 + Math.random() * 1800, ease: 'Sine.easeIn', onComplete: () => piece.destroy(),
    });
  }
}
function announcements(s, prev) {
  const out = [];
  s.players.forEach(p => {
    const before = prev.players.find(q => q.id === p.id);
    if (p.place && before && !before.place) {
      out.push([`${p.id === s.you ? 'YOU ARE' : p.name.toUpperCase().slice(0, 8) + ' IS'} #${p.place}!`, '#7CFFB2']);
    }
  });
  if (prev.top.id !== s.top.id) {
    const v = s.top.v;
    const value = { '+2': 2, '+4': 4, w4r: 4, w6: 6, w10: 10 }[v];
    if (value) {
      out.push([`${v === 'w4r' ? 'REVERSE ' : ''}${s.pending > value ? 'STACK ' : ''}+${s.pending || value}!`, '#ff5a5f']);
    } else if (v === 'skip') {
      out.push(['SKIP!', '#ffd23f']);
    } else if (v === 'all') {
      out.push(['SKIP ALL!', '#ffd23f']);
    } else if (v === 'rev') {
      out.push(['REVERSE!', '#5ac8fa']);
    } else if (v === 'disc') {
      out.push(['DROP COLOR!', '#ffb703']);
    } else if (v === 'roul') {
      out.push(['ROULETTE!', '#c77dff']);
    } else if (v === '7' && s.log.slice(-3).some(l => l.includes('swapped'))) {
      out.push(['SWAP!', '#c77dff']);
    } else if (v === '0' && s.log.slice(-3).some(l => l.includes('passed around'))) {
      out.push(['PASS!', '#9ff5d6']);
    }
  }
  if (newUno(prev, s)) {
    out.push(['UNO!', '#ff3b3b']);
  }
  if (caughtId(prev, s)) {
    out.push(['CAUGHT! +2', '#ff9f1c']);
  }
  if (s.players.filter(p => p.out).length > prev.players.filter(p => p.out).length) {
    out.push(['OUT!', '#999999']);
  }
  return out;
}

// Arrows that travel around the table in the direction the turns are going.
function directionRing(cx, cy, rx, ry, dir) {
  const g = scene.add.graphics();
  g.lineStyle(3, 0xffffff, 0.18).strokeEllipse(cx, cy, rx * 2, ry * 2);
  const count = 8;
  const arrows = [];
  for (let k = 0; k < count; k++) {
    arrows.push(scene.add.triangle(cx, cy, -8, -9, 11, 0, -8, 9, T().arrow, 0.8));
  }
  const place = off => arrows.forEach((a, k) => {
    // screen angle grows clockwise, which is the direction of play when dir > 0
    const ang = Math.PI / 2 + ((k + off) / count) * Math.PI * 2 * dir;
    const tx = -rx * Math.sin(ang) * dir, ty = ry * Math.cos(ang) * dir;
    a.setPosition(cx + Math.cos(ang) * rx, cy + Math.sin(ang) * ry).setRotation(Math.atan2(ty, tx));
    a.setAlpha(0.35 + 0.55 * Math.abs(Math.sin(((k + off) / count) * Math.PI * 2 + off)));
  });
  place(0);
  const drive = { v: 0 };
  scene.tweens.add({ targets: drive, v: 1, duration: 5000, repeat: -1, onUpdate: () => place(drive.v) });
}

function draw() {
  if (!scene) {
    return;
  }
  scene.tweens.killAll();
  scene.children.removeAll(true);
  scene.cameras.main.setBackgroundColor(T().bg);
  const s = state;
  if (!s) {
    return;
  }
  const { width: W, height: H } = scene.scale;
  const cw = Math.max(36, Math.min(84, W / 6.5, H / 9));
  const n = s.hand.length;
  const perRow = Math.max(6, Math.min(14, Math.floor((W - 16) / (cw * 0.55))));
  const rows = Math.max(1, Math.ceil(n / perRow));
  const handTop = s.spectator ? H - 26 : H - cw * 1.55 - (rows - 1) * cw * 0.6 - 30;

  // round table: center of the free area above the hand
  const cx = W / 2, cy = (TOP + handTop) / 2;
  const BASE0 = Math.max(28, Math.min(40, W / 13));
  // leave room for the player circle + name plate at the bottom (above the hand) and the arrow at the top
  const ry = Math.max(80, Math.min((handTop - TOP) / 2 - BASE0 - 46, (W / 2 - 48) * 1.4));
  const rx = Math.max(100, Math.min(W / 2 - 48, ry * 1.2));
  scene.add.ellipse(cx, cy, rx * 2, ry * 2, T().table).setStrokeStyle(10, T().rim);
  // many players: shrink the circles to fit around the table, and below ~24px show only names
  const NP = s.players.length;
  const BASE = Math.max(15, Math.min(BASE0, Math.min(rx, ry) * 2 * Math.PI / NP * 0.36));
  const crowded = NP > 6;
  const nameOnly = BASE < 24;
  directionRing(cx, cy, rx * 0.74, ry * 0.74, s.dir);
  $('unobar').hidden = $('unobar').hidden || !!s.spectator;
  $('unobar').style.bottom = Math.max(8, H - handTop + 8) + 'px';

  const mine = Math.max(0, s.players.findIndex(p => p.id === s.you)); // a spectator sees the table from seat 1
  const spots = {};
  const th = T();
  s.players.forEach((_, i) => {
    const p = s.players[(mine + i) % s.players.length];
    const a = Math.PI / 2 + i * 2 * Math.PI / s.players.length;
    const x = cx + Math.cos(a) * rx;
    const y = cy + Math.sin(a) * ry;
    spots[p.id] = { x, y };
    const turn = p.id === s.turn && !s.winner && !p.out;
    const R = BASE; // same size for everyone: the active player is shown with animation only
    if (turn) {
      // soft breathing glow (alpha only), a gold ring, three dots orbiting the circle and a bouncing arrow
      const glowRing = scene.add.circle(x, y, R + 9, th.accent, 0.5);
      scene.tweens.add({ targets: glowRing, alpha: 0.12, duration: 700, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      scene.add.circle(x, y, R + 4).setStrokeStyle(4, th.accent);
      const dots = [0, 1, 2].map(() => scene.add.circle(x, y, Math.max(3, R * 0.12), 0xffffff).setStrokeStyle(2, th.accent));
      const spin = { v: 0 };
      const orbit = () => dots.forEach((d, k) => {
        const ang = spin.v + k * (Math.PI * 2 / 3);
        d.setPosition(x + Math.cos(ang) * (R + 10), y + Math.sin(ang) * (R + 10));
      });
      orbit();
      scene.tweens.add({ targets: spin, v: Math.PI * 2, duration: 1800, repeat: -1, onUpdate: orbit });
      const pk = Math.max(0.6, R / 40);
      const ptr = scene.add.triangle(x, y - R - 22 * pk, -12 * pk, -10 * pk, 12 * pk, -10 * pk, 0, 10 * pk, th.accent).setStrokeStyle(3, 0xffffff);
      scene.tweens.add({ targets: ptr, y: ptr.y - 7, duration: 420, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    }
    scene.add.circle(x, y, R, th.node).setStrokeStyle(4, turn ? 0xffffff : th.rim);
    const key = 'av' + p.avatar;
    if (nameOnly) {
      label(x, y, p.name.slice(0, 3).toUpperCase(), th.nodeText).setFontSize(Math.round(R * 0.8)).setStroke('#000', 0).setAlpha(p.out ? 0.4 : 1);
    } else if (scene.textures.exists(key)) {
      scene.add.image(x, y, key).setDisplaySize(R * 2 - 6, R * 2 - 6).setAlpha(p.out ? 0.35 : 1);
    }
    // card count badge on the corner of the icon
    const bx = x + R * 0.78, by = y + R * 0.78, br = Math.max(9, R * 0.38);
    const badge = scene.add.circle(bx, by, br, p.place ? 0x1f8a4c : p.out ? 0x555555 : th.node).setStrokeStyle(3, turn ? th.accent : th.rim);
    const num = label(bx, by, p.place ? `#${p.place}` : p.out ? '✕' : String(p.n), p.place || p.out ? '#fff' : th.nodeText).setFontSize(Math.round(br * (p.place ? 0.95 : 1.25))).setStroke('#000', 0);
    const before = previous && previous.players.find(q => q.id === p.id);
    if (before && before.n !== p.n) {
      // the card count pops when it changes
      [badge, num].forEach(o => scene.tweens.add({ targets: o, scale: { from: 1.7, to: 1 }, duration: 420, ease: 'Back.Out' }));
    }
    if (p.bot) {
      label(x - R * 0.78, y + R * 0.78, '🤖').setFontSize(Math.round(br * 1.4)).setStroke('#000', 0);
    }
    if (p.uno && !p.out) {
      const tag = label(x - R * 0.8, y - R * 0.8, 'UNO!', '#ff5a5f').setFontSize(Math.max(10, Math.round(R * 0.36))).setAngle(-12);
      scene.tweens.add({ targets: tag, scale: 1.2, duration: 450, yoyo: true, repeat: -1 });
    }
    if (s.vulnerable === p.id && !s.winner && !s.spectator && p.id !== s.you) {
      // this player has one card and did not say UNO: anyone can call them out for a +2 penalty
      const bw = crowded ? 92 : 120, bh = crowded ? 24 : 30, by2 = y + R + (crowded ? 40 : 50);
      const gfx = scene.add.graphics();
      gfx.fillStyle(0xe5252f).fillRoundedRect(-bw / 2, -bh / 2, bw, bh, 10).lineStyle(2, 0xffffff).strokeRoundedRect(-bw / 2, -bh / 2, bw, bh, 10);
      const t = scene.add.text(0, 0, '🚨 CALL OUT UNO', { fontFamily: 'system-ui, sans-serif', fontSize: (crowded ? 10 : 12) + 'px', fontStyle: 'bold', color: '#fff', resolution: 2 }).setOrigin(0.5);
      const cxo = Math.min(W - bw / 2 - 4, Math.max(bw / 2 + 4, x)); // keep it on screen
      const callOut = scene.add.container(cxo, by2, [gfx, t]).setSize(bw, bh).setDepth(12);
      callOut.setInteractive({ useHandCursor: true }).on('pointerdown', pointer => mainButton(pointer) && socket.emit('catch'));
      scene.tweens.add({ targets: callOut, alpha: 0.55, duration: 450, yoyo: true, repeat: -1 });
    }
    // name plate: gold for the active player
    const cut = crowded ? 7 : 10;
    const name = s.spectator ? p.name.slice(0, cut) : turn && i === 0 ? 'YOUR TURN' : i ? p.name.slice(0, cut) : 'You';
    const py = y + R + (crowded ? 13 : 18);
    if (nameOnly && !turn) {
      return; // too crowded for name plates: the circle already shows the name
    }
    const txt = scene.add.text(x, py, name, {
      fontFamily: 'system-ui, sans-serif', resolution: 2, fontSize: (crowded ? (turn ? 13 : 11) : (turn ? 16 : 14)) + 'px', fontStyle: 'bold',
      color: turn ? '#1b1230' : th.nodeText,
    }).setOrigin(0.5);
    const pw = txt.width + (crowded ? 10 : 18), ph = txt.height + (crowded ? 3 : 6);
    const plate = scene.add.graphics();
    plate.fillStyle(turn ? th.accent : th.plate, turn ? 1 : th.dark ? 0.6 : 0.9).fillRoundedRect(x - pw / 2, py - ph / 2, pw, ph, ph / 2);
    if (turn) { plate.lineStyle(2, 0xffffff).strokeRoundedRect(x - pw / 2, py - ph / 2, pw, ph, ph / 2); }
    txt.setDepth(1);
    plate.setDepth(0.5);
  });

  [3, 2, 1].forEach(k => card(cx - cw * 0.62 - k * 3, cy - k * 3, cw));
  const pile = card(cx - cw * 0.62, cy, cw);
  if (s.turn === s.you && s.roulette && !s.winner) {
    pile.addAt(glow(cw, T().accent), 0);
    pile.setInteractive({ useHandCursor: true }).on('pointerdown', pointer => mainButton(pointer) && openRoulette(false));
  }
  if (s.turn === s.you && !s.roulette && !s.mustPlay) {
    if (s.pending || !s.playable.length) {
      pile.addAt(glow(cw, T().accent), 0); // glows when drawing is your only move
    }
    pile.setInteractive({ useHandCursor: true }).on('pointerdown', pointer => mainButton(pointer) && sendAction('draw'));
  }
  const tx = cx + cw * 0.62;
  glow(cw, HEX[s.color]).setPosition(tx, cy);
  s.under.forEach(c => {
    card(tx + (c.id % 7 - 3) * 4, cy + (c.id % 5 - 2) * 3, cw, c).setAngle(c.id % 31 - 15);
  });
  const top = card(tx, cy, cw, s.top);
  if (previous && previous.top.id !== s.top.id) {
    const from = spots[previous.turn] || { x: cx, y: cy };
    top.setPosition(from.x, from.y).setScale(0.45).setDepth(25);
    // the card flies in an arc, grows past full size, then settles with a ripple and sparks
    const lift = Math.min(70, Math.abs(from.y - cy) * 0.35 + 30);
    scene.tweens.add({ targets: top, x: tx, scale: 1.12, angle: 360, duration: 480, ease: 'Sine.easeOut' });
    scene.tweens.add({ targets: top, y: { from: from.y, to: cy }, duration: 480, ease: 'Quad.easeIn' });
    scene.tweens.add({ targets: top, scale: 1, delay: 480, duration: 160, ease: 'Back.Out' });
    scene.time.delayedCall(470, () => {
      if (!scene || state !== s) { return; }
      const ring = scene.add.circle(tx, cy, cw * 0.55).setStrokeStyle(5, HEX[s.color] || 0xffffff).setDepth(24);
      scene.tweens.add({ targets: ring, scale: 2.6, alpha: 0, duration: 520, ease: 'Cubic.easeOut', onComplete: () => ring.destroy() });
      for (let k = 0; k < 10; k++) {
        const ang = k * Math.PI / 5;
        const spark = scene.add.circle(tx, cy, 4, k % 2 ? 0xffffff : (HEX[s.color] || 0xffd23f)).setDepth(24);
        scene.tweens.add({ targets: spark, x: tx + Math.cos(ang) * cw * 1.1, y: cy + Math.sin(ang) * cw * 1.1, alpha: 0, scale: 0.2, duration: 520, ease: 'Cubic.easeOut', onComplete: () => spark.destroy() });
      }
    });
    if (s.top.c === 'w' || s.top.v.startsWith('+')) {
      scene.cameras.main.shake(250, 0.01);
    }
  }
  if (previous) {
    // cards flying from the deck to any opponent who just drew
    s.players.forEach(p => {
      const before = previous.players.find(q => q.id === p.id);
      const gained = before ? p.n - before.n : 0;
      if (p.id === s.you || gained <= 0 || !spots[p.id]) {
        return;
      }
      for (let k = 0; k < Math.min(gained, 6); k++) {
        const flying = card(cx - cw * 0.62, cy, cw * 0.7).setDepth(30);
        scene.tweens.add({
          targets: flying, x: spots[p.id].x, y: spots[p.id].y, scale: 0.4, angle: (k % 2 ? 1 : -1) * (10 + k * 8), alpha: 0.2,
          delay: k * 110, duration: 420, ease: 'Cubic.easeIn', onComplete: () => flying.destroy(),
        });
      }
    });
    announcements(s, previous).slice(0, 3).forEach(([text, color], slot) => burst(text, color, slot));
  }
  if (!previous && !s.winner && s.log.length === 0) {
    // opening deal: cards fly from the deck to every opponent
    s.players.forEach((p, idx) => {
      if (p.id === s.you || !spots[p.id]) {
        return;
      }
      for (let k = 0; k < Math.min(p.n, 7); k++) {
        const flying = card(cx - cw * 0.62, cy, cw * 0.7).setDepth(30);
        scene.tweens.add({
          targets: flying, x: spots[p.id].x, y: spots[p.id].y, scale: 0.35, angle: (k % 2 ? 1 : -1) * 25, alpha: 0.15,
          delay: k * 120 + idx * 45, duration: 380, ease: 'Cubic.easeIn', onComplete: () => flying.destroy(),
        });
      }
    });
  }
  if (s.winner && !(previous && previous.winner)) {
    confetti();
    scene.time.delayedCall(900, () => scene && state === s && confetti());
    const w = s.players.find(p => p.id === s.winner);
    burst(`${w.id === s.you ? 'YOU WIN' : w.name.toUpperCase() + ' WINS'}!`, '#ffd23f');
    const at = spots[s.winner];
    if (at) {
      for (let k = 0; k < 3; k++) {
        const ring = scene.add.circle(at.x, at.y, BASE).setStrokeStyle(5, T().accent).setDepth(35);
        scene.tweens.add({ targets: ring, scale: 3.2, alpha: 0, delay: k * 280, duration: 900, repeat: 2, ease: 'Cubic.easeOut' });
      }
    }
  }
  label(cx, cy - cw * 0.78 - 18, `${NAMES[s.color]} ${s.dir > 0 ? '↻' : '↺'}`);
  label(cx, cy - cw * 0.78 - 38, s.dir > 0 ? 'Clockwise ↻' : 'Counter-clockwise ↺', '#9ff5d6');
  let hint = '';
  if (s.turn === s.you && s.roulette) {
    hint = 'Color roulette: pick a color (tap the deck if the menu is gone)';
  } else if (s.turn === s.you) {
    hint = s.mustPlay ? 'You can play the card you drew, or keep it and skip' : s.playable.length ? 'Your turn: play a card, or tap the deck to draw' : 'Nothing to play: tap the deck to draw a card';
  }
  const meP = s.players.find(p => p.id === s.you);
  if (meP && meP.place && !s.winner) {
    hint = `You finished #${meP.place}! Watching the others play on...`;
  }
  if (s.pending) {
    hint = `Stack: +${s.pending}`;
    if (s.turn === s.you)
    {
      hint = s.playable.length ? `Stack a +${s.minStack} or higher, or take ${s.pending}` : `No +${s.minStack} or higher: tap the deck to take ${s.pending}`;
    }
  }
  label(cx, cy + cw * 0.78 + 18, hint, '#ffd23f').setWordWrapWidth(Math.max(120, rx * 1.15)).setOrigin(0.5, 0);
  if (s.turn === s.you && s.mustPlay && !s.winner) {
    // the drawn card is playable: play it, or keep it in the hand and end the turn
    const bw = Math.min(220, W - 24), bh = 40, by = cy + cw * 0.78 + 70;
    const g = scene.add.graphics();
    g.fillStyle(0x000000, 0.35).fillRoundedRect(-bw / 2, -bh / 2 + 4, bw, bh, 12);
    g.fillStyle(T().accent).fillRoundedRect(-bw / 2, -bh / 2, bw, bh, 12).lineStyle(3, 0xffffff).strokeRoundedRect(-bw / 2, -bh / 2, bw, bh, 12);
    const txt = scene.add.text(0, 0, 'Keep card & skip turn', { fontFamily: 'system-ui, sans-serif', fontSize: '16px', fontStyle: 'bold', color: '#1b1230', resolution: 2 }).setOrigin(0.5);
    scene.add.container(cx, by, [g, txt]).setSize(bw, bh).setDepth(10)
      .setInteractive({ useHandCursor: true }).on('pointerdown', pointer => mainButton(pointer) && sendAction('pass'));
  }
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
      scene.tweens.add({ targets: view, x, y, duration: 380, delay: Math.min(i * 70, 700), ease: 'Cubic.easeOut' });
    }
    if (ok) {
      view.addAt(glow(cw, 0xfff36b), 0);
      view.setInteractive({ useHandCursor: true }).on('pointerdown', pointer => mainButton(pointer) && play(c));
      view.on('pointerover', () => scene.tweens.add({ targets: view, y: y - 16, scale: 1.12, duration: 120 }));
      view.on('pointerout', () => scene.tweens.add({ targets: view, y, scale: 1, duration: 120 }));
    }
  });
}

new Phaser.Game({
  type: Phaser.AUTO, parent: 'game', backgroundColor: '#1a1647',
  // Phaser listens to the whole window by default, so a tap on a color button also hit the deck behind it
  input: { windowEvents: false },
  scale: { mode: Phaser.Scale.RESIZE, width: '100%', height: '100%' },
  scene: { create() {
    scene = this;
    this.input.mouse.disableContextMenu();
    this.cameras.main.setBackgroundColor(T().bg);
    this.scale.on('resize', () => {
      previous = state;
      draw();
    });
    draw();
    loadCards();
    loadAvatars();
  } },
});
