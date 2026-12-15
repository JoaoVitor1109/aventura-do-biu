// =====================================================================
//  AVENTURA DO BIU — jogo de plataforma 2D feito em JavaScript puro
//  Abra o index.html no navegador para jogar.
// =====================================================================
'use strict';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

const W = 960;          // largura da tela (px)
const H = 544;          // altura da tela (px)
const T = 32;           // tamanho de cada bloco (px)
const ROWS = 17;        // linhas do mapa
const GRAVITY = 2000;
const STEP = 1 / 120;   // passo fixo da física

// Blocos sólidos: # chão, b tijolo, k cristal, u cristal usado, s mola
const SOLID = new Set(['#', 'b', 'k', 'u', 's']);

// ---------------------------------------------------------------------
//  SOM (gerado na hora com Web Audio, sem arquivos)
// ---------------------------------------------------------------------
let actx = null;
let muted = false;

function audioInit() {
  try {
    if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
    else if (actx.state === 'suspended') actx.resume();
  } catch (e) { actx = null; }
}

function tone(freq, dur, type = 'square', vol = 0.06, slideTo = null, delay = 0) {
  if (!actx || muted) return;
  const t = actx.currentTime + delay;
  const o = actx.createOscillator();
  const g = actx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(actx.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

const sfx = {
  jump:   () => tone(280, 0.16, 'square', 0.05, 640),
  coin:   () => { tone(988, 0.07); tone(1319, 0.22, 'square', 0.06, null, 0.07); },
  stomp:  () => tone(260, 0.14, 'triangle', 0.14, 70),
  bump:   () => tone(130, 0.08, 'triangle', 0.14),
  brick:  () => tone(160, 0.18, 'sawtooth', 0.06, 50),
  spring: () => tone(180, 0.32, 'sine', 0.14, 900),
  check:  () => { tone(660, 0.1); tone(880, 0.2, 'square', 0.06, null, 0.1); },
  die:    () => { [494, 466, 440, 392].forEach((f, i) => tone(f, 0.18, 'square', 0.06, null, i * 0.16)); },
  clear:  () => { [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, 0.16, 'square', 0.06, null, i * 0.11)); },
};

// ---------------------------------------------------------------------
//  ENTRADA (teclado + toque)
// ---------------------------------------------------------------------
const keys = {};
const touch = { left: false, right: false, jump: false };

addEventListener('keydown', (e) => {
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) e.preventDefault();
  audioInit();
  if (!e.repeat) onPress(e.code);
  keys[e.code] = true;
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

const input = {
  left:  () => keys.ArrowLeft || keys.KeyA || touch.left,
  right: () => keys.ArrowRight || keys.KeyD || touch.right,
  jump:  () => keys.Space || keys.ArrowUp || keys.KeyW || keys.KeyZ || touch.jump,
};

// Botões de toque
if ('ontouchstart' in window || navigator.maxTouchPoints > 0) {
  document.body.classList.add('is-touch');
}
document.querySelectorAll('#touch button').forEach((btn) => {
  const k = btn.dataset.key;
  const set = (v) => (e) => {
    e.preventDefault();
    audioInit();
    if (v && k === 'jump' && game.state !== 'play') onPress('Enter');
    touch[k] = v;
    btn.classList.toggle('held', v);
  };
  btn.addEventListener('pointerdown', set(true));
  btn.addEventListener('pointerup', set(false));
  btn.addEventListener('pointercancel', set(false));
  btn.addEventListener('pointerleave', set(false));
});
canvas.addEventListener('pointerdown', () => { audioInit(); if (game.state !== 'play') onPress('Enter'); });

function onPress(code) {
  if (code === 'KeyM') { muted = !muted; return; }
  if (code === 'Enter' || code === 'Space') {
    if (game.state === 'title') startGame();
    else if (game.state === 'gameover' || game.state === 'win') game.state = 'title';
  }
  if ((code === 'KeyP' || code === 'Escape') && game.state === 'play') game.paused = !game.paused;
}

// ---------------------------------------------------------------------
//  FASES — montadas com funções pequenas para ficar fácil de editar
// ---------------------------------------------------------------------
function buildLevel(def) {
  const grid = [];
  for (let r = 0; r < ROWS; r++) grid.push(new Array(def.width).fill('.'));
  const L = { grid, w: def.width, name: def.name, theme: def.theme, enemies: [], start: { x: 2, y: 13 }, goal: { x: 0, y: 14 }, checkpoints: [] };

  const api = {
    ground(a, b, top = 15) { for (let x = a; x <= b; x++) for (let y = top; y < ROWS; y++) grid[y][x] = '#'; },
    pillar(x, h) { for (let y = 15 - h; y < 15; y++) grid[y][x] = '#'; },
    stairs(x, n, dir = 1) { for (let i = 0; i < n; i++) api.pillar(x + i, dir > 0 ? i + 1 : n - i); },
    row(x, y, str) { [...str].forEach((c, i) => { if (c !== ' ') grid[y][x + i] = c; }); },
    plat(x, y, len, c = 'b') { for (let i = 0; i < len; i++) grid[y][x + i] = c; },
    coins(x, y, n) { for (let i = 0; i < n; i++) grid[y][x + i] = 'o'; },
    arc(x, y, n) { for (let i = 0; i < n; i++) grid[y - Math.round(Math.sin((i / (n - 1)) * Math.PI) * 2)][x + i] = 'o'; },
    spikes(a, b, y = 14) { for (let x = a; x <= b; x++) grid[y][x] = '^'; },
    spring(x, y = 14) { grid[y][x] = 's'; },
    slime(x, y = 14) { L.enemies.push(makeSlime(x, y)); },
    bird(x, y, range = 3) { L.enemies.push(makeBird(x, y, range)); },
    start(x, y = 14) { L.start = { x, y }; },
    checkpoint(x) { L.checkpoints.push({ x, on: false }); },
    goal(x, y = 14) { L.goal = { x, y }; },
  };
  def.build(api);
  return L;
}

const LEVELS = [
  {
    name: 'MUNDO 1 — CAMPOS VERDES',
    width: 160,
    theme: { skyTop: '#5ec4ff', skyBot: '#c6ecff', far: '#8fd3a8', near: '#5fb87a', dirt: '#8a5a3b', dirtDark: '#6b4229', grass: '#4cc95a', grassDark: '#2f9a3f' },
    build(L) {
      L.start(3);
      L.ground(0, 27);
      L.coins(7, 12, 3);
      L.row(12, 11, 'bkb');
      L.coins(13, 7, 1);
      L.slime(19);
      L.pillar(24, 2);

      L.arc(27, 11, 6);                    // moedas em arco por cima do buraco
      L.ground(32, 58);
      L.pillar(37, 1);
      L.slime(42); L.slime(46);
      L.row(40, 11, 'kkk');
      L.plat(49, 11, 4);
      L.coins(49, 10, 4);
      L.spikes(53, 55);

      L.ground(62, 92);
      L.checkpoint(64);
      L.stairs(69, 3);
      L.ground(72, 92, 12);                // um platô mais alto
      L.slime(76, 11);
      L.bird(82, 8, 3);
      L.row(84, 8, 'bbkbb');
      L.coins(85, 7, 3);

      L.plat(95, 12, 2);                   // ilhas sobre o buraco
      L.plat(99, 10, 2);
      L.coins(99, 9, 2);
      L.ground(103, 130);
      L.spring(105);
      L.coins(108, 4, 5);
      L.plat(108, 5, 6);
      L.slime(112); L.slime(116); L.slime(120);
      L.bird(124, 10, 2);
      L.row(114, 11, 'bkbkb');

      L.ground(134, 159);
      L.stairs(137, 4);
      L.stairs(141, 4, -1);
      L.coins(138, 9, 6);
      L.goal(152);
    },
  },
  {
    name: 'MUNDO 2 — POR DO SOL',
    width: 180,
    theme: { skyTop: '#ff7e5f', skyBot: '#feb47b', far: '#c46b7a', near: '#8e4a6b', dirt: '#6b4a5a', dirtDark: '#4e3343', grass: '#e0a23c', grassDark: '#b07a1f' },
    build(L) {
      L.start(3);
      L.ground(0, 22);
      L.row(8, 11, 'bkbkb');
      L.slime(14); L.slime(17);
      L.spikes(20, 21);

      L.plat(25, 12, 3);
      L.bird(27, 9, 2);
      L.ground(31, 50);
      L.spring(33);
      L.plat(36, 5, 6);
      L.coins(36, 4, 6);
      L.slime(44); L.slime(47);
      L.pillar(50, 2);

      L.plat(54, 11, 2);
      L.plat(58, 9, 2);
      L.plat(62, 11, 2);
      L.coins(58, 8, 2);
      L.bird(60, 6, 4);

      L.ground(66, 100);
      L.checkpoint(68);
      L.spikes(73, 75);
      L.row(72, 11, 'bbb');
      L.slime(80); L.slime(84); L.slime(88);
      L.stairs(92, 4);
      L.ground(96, 100, 11);
      L.bird(98, 6, 3);

      L.ground(105, 108, 11);              // colunas altas
      L.ground(112, 115, 9);
      L.coins(112, 8, 4);
      L.ground(119, 122, 11);
      L.bird(117, 6, 3);

      L.ground(126, 179);
      L.spring(128);
      L.coins(128, 3, 1);
      L.slime(133); L.slime(137); L.slime(141); L.slime(145);
      L.row(134, 11, 'kbkbk');
      L.spikes(149, 150);
      L.stairs(153, 5);
      L.ground(158, 179, 10);
      L.coins(160, 9, 5);
      L.slime(165, 9);
      L.goal(172, 9);
    },
  },
];

function makeSlime(tx, ty) {
  return { type: 'slime', x: tx * T + 2, y: (ty + 1) * T - 22, w: 28, h: 22, vx: 0, vy: 0, dir: -1, speed: 55, onGround: false, dead: 0, flip: false };
}

function makeBird(tx, ty, range) {
  return { type: 'bird', x0: tx * T, y0: ty * T, x: tx * T, y: ty * T, w: 28, h: 20, range: range * T, t: Math.random() * 6, dir: -1, dead: 0, flip: false };
}

// ---------------------------------------------------------------------
//  ESTADO DO JOGO
// ---------------------------------------------------------------------
const game = {
  state: 'title',   // title | play | dying | clear | gameover | win
  paused: false,
  levelIndex: 0,
  level: null,
  score: 0,
  coins: 0,
  lives: 3,
  time: 300,
  timer: 0,
  clock: 0,
  best: loadBest(),
};

const player = { x: 0, y: 0, w: 22, h: 28, vx: 0, vy: 0, face: 1, onGround: false, coyote: 0, jumpBuffer: 0, jumpHeld: false, anim: 0, invul: 0, respawn: null };
const cam = { x: 0 };
let particles = [];
let popups = [];
let bumps = {};

function loadBest() { try { return Number(localStorage.getItem('biu-best')) || 0; } catch (e) { return 0; } }
function saveBest() {
  if (game.score > game.best) {
    game.best = game.score;
    try { localStorage.setItem('biu-best', String(game.best)); } catch (e) { /* sem armazenamento */ }
  }
}

function startGame() {
  game.score = 0;
  game.coins = 0;
  game.lives = 3;
  loadLevel(0);
}

function loadLevel(i) {
  game.levelIndex = i;
  game.level = buildLevel(LEVELS[i]);
  game.time = 300;
  game.state = 'play';
  game.paused = false;
  particles = [];
  popups = [];
  bumps = {};
  const s = game.level.start;
  player.respawn = { x: s.x * T, y: (s.y + 1) * T - player.h };
  placePlayer();
  cam.x = 0;
}

function placePlayer() {
  Object.assign(player, { x: player.respawn.x, y: player.respawn.y, vx: 0, vy: 0, face: 1, onGround: false, coyote: 0, jumpBuffer: 0, invul: 1.5 });
}

// ---------------------------------------------------------------------
//  COLISÃO COM O MAPA
// ---------------------------------------------------------------------
function tileAt(tx, ty) {
  if (ty < 0 || ty >= ROWS || tx < 0 || tx >= game.level.w) return '.';
  return game.level.grid[ty][tx];
}

function solidAt(tx, ty) {
  if (tx < 0 || tx >= game.level.w) return true;   // paredes invisíveis nas pontas
  if (ty < 0 || ty >= ROWS) return false;
  return SOLID.has(game.level.grid[ty][tx]);
}

function moveX(o, dx) {
  o.x += dx;
  o.hitWall = 0;
  const top = Math.floor(o.y / T);
  const bot = Math.floor((o.y + o.h - 0.01) / T);
  if (dx > 0) {
    const tx = Math.floor((o.x + o.w - 0.01) / T);
    for (let ty = top; ty <= bot; ty++) if (solidAt(tx, ty)) { o.x = tx * T - o.w; o.vx = 0; o.hitWall = 1; break; }
  } else if (dx < 0) {
    const tx = Math.floor(o.x / T);
    for (let ty = top; ty <= bot; ty++) if (solidAt(tx, ty)) { o.x = (tx + 1) * T; o.vx = 0; o.hitWall = -1; break; }
  }
}

function moveY(o, dy, isPlayer = false) {
  o.y += dy;
  const left = Math.floor(o.x / T);
  const right = Math.floor((o.x + o.w - 0.01) / T);
  if (dy > 0) {
    const ty = Math.floor((o.y + o.h - 0.01) / T);
    for (let tx = left; tx <= right; tx++) {
      if (solidAt(tx, ty)) { o.y = ty * T - o.h; o.vy = 0; o.onGround = true; return; }
    }
  } else if (dy < 0) {
    const ty = Math.floor(o.y / T);
    let best = null;
    let bestDist = Infinity;
    const cx = o.x + o.w / 2;
    for (let tx = left; tx <= right; tx++) {
      if (solidAt(tx, ty)) {
        const d = Math.abs(tx * T + T / 2 - cx);
        if (d < bestDist) { bestDist = d; best = tx; }
      }
    }
    if (best !== null) {
      o.y = (ty + 1) * T;
      o.vy = 0;
      if (isPlayer) bumpTile(best, ty);
    }
  }
}

function overlap(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

// Bater a cabeça num bloco
function bumpTile(tx, ty) {
  const g = game.level.grid;
  const c = g[ty][tx];
  const px = tx * T + T / 2;
  const py = ty * T;
  if (c === 'b') {
    g[ty][tx] = '.';
    sfx.brick();
    addScore(50, px, py);
    for (let i = 0; i < 8; i++) {
      particles.push({ x: px, y: py + T / 2, vx: (Math.random() - 0.5) * 360, vy: -200 - Math.random() * 300, life: 0.9, color: game.level.theme.dirt === '#8a5a3b' ? '#c8693a' : '#b0576b', size: 6 + Math.random() * 4 });
    }
  } else if (c === 'k') {
    g[ty][tx] = 'u';
    bumps[tx + ',' + ty] = 0.2;
    game.coins++;
    sfx.coin();
    addScore(100, px, py - 10);
    particles.push({ x: px, y: py - 8, vx: 0, vy: -420, life: 0.45, coin: true, size: 10 });
    checkExtraLife();
  } else {
    bumps[tx + ',' + ty] = 0.2;
    sfx.bump();
  }
  // Inimigos em cima do bloco são derrubados
  for (const e of game.level.enemies) {
    if (!e.dead && Math.abs(e.y + e.h - py) < 4 && e.x + e.w > tx * T && e.x < (tx + 1) * T) knockEnemy(e);
  }
}

function addScore(n, x, y) {
  game.score += n;
  popups.push({ x, y, text: String(n), life: 0.8 });
}

function checkExtraLife() {
  if (game.coins > 0 && game.coins % 50 === 0) {
    game.lives++;
    popups.push({ x: player.x, y: player.y - 20, text: '+1 VIDA', life: 1.2 });
  }
}

// ---------------------------------------------------------------------
//  ATUALIZAÇÃO
// ---------------------------------------------------------------------
function update(dt) {
  game.clock += dt;
  for (const k in bumps) { bumps[k] -= dt; if (bumps[k] <= 0) delete bumps[k]; }
  updateParticles(dt);

  if (game.state === 'play' && !game.paused) {
    game.time -= dt;
    if (game.time <= 0) { game.time = 0; killPlayer(); }
    updatePlayer(dt);
    updateEnemies(dt);
    updateCamera(dt);
  } else if (game.state === 'dying') {
    player.vy += GRAVITY * dt;
    player.y += player.vy * dt;
    updateEnemies(dt);
    game.timer -= dt;
    if (game.timer <= 0) {
      if (game.lives <= 0) { game.state = 'gameover'; saveBest(); }
      else { placePlayer(); game.state = 'play'; game.time = Math.max(game.time, 120); }
    }
  } else if (game.state === 'clear') {
    // Conta o tempo restante como bônus
    if (game.time > 0) {
      const t = Math.min(game.time, dt * 120);
      game.time -= t;
      game.score += Math.round(t * 5);
    }
    game.timer -= dt;
    if (game.timer <= 0 && game.time <= 0) {
      if (game.levelIndex + 1 < LEVELS.length) loadLevel(game.levelIndex + 1);
      else { game.state = 'win'; saveBest(); }
    }
  }
}

function updatePlayer(dt) {
  const p = player;
  const dir = (input.right() ? 1 : 0) - (input.left() ? 1 : 0);
  const accel = p.onGround ? 2000 : 1300;

  if (dir) {
    p.vx += dir * accel * dt;
    if (p.onGround && Math.sign(p.vx) !== dir) p.vx += dir * 1600 * dt;   // vira mais rápido
    p.face = dir;
  } else if (p.onGround) {
    const f = 1900 * dt;
    p.vx = Math.abs(p.vx) <= f ? 0 : p.vx - Math.sign(p.vx) * f;
  } else {
    p.vx *= 1 - 1.2 * dt;
  }
  p.vx = Math.max(-270, Math.min(270, p.vx));

  // Pulo com "tempo de coiote" e "buffer" (fica mais gostoso de controlar)
  const jumpNow = input.jump();
  if (jumpNow && !p.jumpHeld) p.jumpBuffer = 0.12;
  p.jumpHeld = jumpNow;
  p.jumpBuffer -= dt;
  p.coyote = p.onGround ? 0.1 : p.coyote - dt;
  if (p.jumpBuffer > 0 && p.coyote > 0) {
    p.vy = -740;
    p.jumpBuffer = 0;
    p.coyote = 0;
    sfx.jump();
  }

  // Soltar o botão no meio do pulo = pulo mais baixo
  const extra = !jumpNow && p.vy < 0 ? 1.7 : 0;
  p.vy = Math.min(950, p.vy + GRAVITY * (1 + extra) * dt);

  p.onGround = false;
  moveX(p, p.vx * dt);
  moveY(p, p.vy * dt, true);

  // Mola
  if (p.onGround) {
    const ty = Math.floor((p.y + p.h + 1) / T);
    const tx = Math.floor((p.x + p.w / 2) / T);
    if (tileAt(tx, ty) === 's') {
      p.vy = jumpNow ? -1180 : -980;
      p.onGround = false;
      bumps[tx + ',' + ty] = 0.25;
      sfx.spring();
    }
  }

  p.anim += dt * (p.onGround ? Math.abs(p.vx) / 40 : 0);
  if (p.invul > 0) p.invul -= dt;

  // Moedas e espinhos
  const g = game.level.grid;
  const x0 = Math.floor(p.x / T), x1 = Math.floor((p.x + p.w) / T);
  const y0 = Math.floor(p.y / T), y1 = Math.floor((p.y + p.h) / T);
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      const c = tileAt(tx, ty);
      if (c === 'o') {
        g[ty][tx] = '.';
        game.coins++;
        sfx.coin();
        addScore(10, tx * T + T / 2, ty * T);
        checkExtraLife();
      } else if (c === '^') {
        const spike = { x: tx * T + 5, y: ty * T + 14, w: T - 10, h: T - 14 };
        if (overlap(p, spike)) { killPlayer(); return; }
      }
    }
  }

  // Caiu no buraco
  if (p.y > ROWS * T + 40) { killPlayer(); return; }

  // Checkpoints
  for (const cp of game.level.checkpoints) {
    if (!cp.on && p.x > cp.x * T) {
      cp.on = true;
      player.respawn = { x: cp.x * T, y: 15 * T - p.h };
      sfx.check();
      popups.push({ x: cp.x * T, y: 12 * T, text: 'CHECKPOINT!', life: 1.2 });
    }
  }

  // Portal de chegada
  const g0 = game.level.goal;
  const portal = { x: g0.x * T + 4, y: (g0.y - 1) * T, w: T - 8, h: 2 * T };
  if (overlap(p, portal)) {
    game.state = 'clear';
    game.timer = 1.6;
    sfx.clear();
    for (let i = 0; i < 30; i++) {
      const a = Math.random() * Math.PI * 2;
      particles.push({ x: portal.x + 12, y: portal.y + 32, vx: Math.cos(a) * 300, vy: Math.sin(a) * 300, life: 1, color: ['#ffd23f', '#7cf3ff', '#ff7ad9'][i % 3], size: 6 });
    }
  }
}

function updateEnemies(dt) {
  const list = game.level.enemies;
  for (let i = list.length - 1; i >= 0; i--) {
    const e = list[i];

    if (e.dead) {
      e.dead -= dt;
      if (e.flip) { e.vy = (e.vy || 0) + GRAVITY * dt; e.y += e.vy * dt; }
      if (e.dead <= 0) list.splice(i, 1);
      continue;
    }

    // Só se mexem quando estão perto da tela
    if (e.x > cam.x + W + 96 || e.x < cam.x - 300) continue;

    if (e.type === 'slime') {
      e.vy = Math.min(950, e.vy + GRAVITY * dt);
      e.onGround = false;
      e.vx = e.dir * e.speed;
      moveX(e, e.vx * dt);
      if (e.hitWall) e.dir *= -1;
      moveY(e, e.vy * dt);
      // Vira na beirada da plataforma
      if (e.onGround) {
        const ax = Math.floor((e.dir > 0 ? e.x + e.w + 2 : e.x - 2) / T);
        const by = Math.floor((e.y + e.h + 2) / T);
        if (!solidAt(ax, by)) e.dir *= -1;
      }
      if (e.y > ROWS * T + 40) { list.splice(i, 1); continue; }
    } else if (e.type === 'bird') {
      e.t += dt;
      e.x += e.dir * 70 * dt;
      if (e.x < e.x0 - e.range) e.dir = 1;
      if (e.x > e.x0 + e.range) e.dir = -1;
      e.y = e.y0 + Math.sin(e.t * 3) * 22;
    }

    // Encostou no jogador?
    if (game.state === 'play' && overlap(player, e)) {
      const fromAbove = player.vy > 0 && player.y + player.h - e.y < 16;
      if (fromAbove) {
        squashEnemy(e);
        player.vy = player.jumpHeld ? -640 : -420;
      } else if (player.invul <= 0) {
        killPlayer();
      }
    }
  }
}

function squashEnemy(e) {
  e.dead = 0.4;
  sfx.stomp();
  addScore(100, e.x + e.w / 2, e.y);
}

function knockEnemy(e) {
  e.dead = 1.2;
  e.flip = true;
  e.vy = -500;
  sfx.stomp();
  addScore(100, e.x + e.w / 2, e.y);
}

function killPlayer() {
  if (game.state !== 'play') return;
  game.state = 'dying';
  game.timer = 1.6;
  game.lives--;
  player.vy = -650;
  player.vx = 0;
  sfx.die();
}

function updateCamera(dt) {
  const target = player.x + player.w / 2 - W * 0.4;
  cam.x += (target - cam.x) * Math.min(1, dt * 8);
  cam.x = Math.max(0, Math.min(game.level.w * T - W, cam.x));
}

function updateParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life -= dt;
    p.vy += (p.coin ? 1400 : 1200) * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (p.life <= 0) particles.splice(i, 1);
  }
  for (let i = popups.length - 1; i >= 0; i--) {
    popups[i].life -= dt;
    popups[i].y -= 40 * dt;
    if (popups[i].life <= 0) popups.splice(i, 1);
  }
}

// ---------------------------------------------------------------------
//  DESENHO
// ---------------------------------------------------------------------
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawBackground(theme, camX) {
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, theme.skyTop);
  sky.addColorStop(1, theme.skyBot);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  // Nuvens
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  for (let i = 0; i < 8; i++) {
    const x = ((i * 260 - camX * 0.15) % (W + 300) + W + 300) % (W + 300) - 150;
    const y = 50 + (i * 53) % 120;
    ctx.beginPath();
    ctx.ellipse(x, y, 46, 18, 0, 0, Math.PI * 2);
    ctx.ellipse(x + 30, y - 10, 30, 18, 0, 0, Math.PI * 2);
    ctx.ellipse(x - 28, y - 4, 24, 14, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Morros (duas camadas com velocidades diferentes = efeito de profundidade)
  hills(theme.far, 0.25, 330, 70, 0.006);
  hills(theme.near, 0.5, 390, 55, 0.011);

  function hills(color, speed, base, amp, freq) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let x = 0; x <= W; x += 16) {
      const wx = x + camX * speed;
      ctx.lineTo(x, base - Math.abs(Math.sin(wx * freq)) * amp - Math.sin(wx * freq * 2.7) * 12);
    }
    ctx.lineTo(W, H);
    ctx.fill();
  }
}

function drawTiles(L, camX) {
  const theme = L.theme;
  const x0 = Math.max(0, Math.floor(camX / T));
  const x1 = Math.min(L.w - 1, Math.floor((camX + W) / T));
  for (let ty = 0; ty < ROWS; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      const c = L.grid[ty][tx];
      if (c === '.') continue;
      const x = Math.round(tx * T - camX);
      let y = ty * T;
      const b = bumps[tx + ',' + ty];
      if (b) y -= Math.sin((1 - b / 0.2) * Math.PI) * 8;

      if (c === '#') {
        ctx.fillStyle = theme.dirt;
        ctx.fillRect(x, y, T, T);
        ctx.fillStyle = theme.dirtDark;
        ctx.fillRect(x + 6, y + 12, 4, 4);
        ctx.fillRect(x + 20, y + 22, 4, 4);
        ctx.fillRect(x + 14, y + 4, 3, 3);
        if (tileAt(tx, ty - 1) !== '#') {
          ctx.fillStyle = theme.grass;
          ctx.fillRect(x, y, T, 9);
          ctx.fillStyle = theme.grassDark;
          ctx.fillRect(x, y + 9, T, 3);
          ctx.fillRect(x + 4, y + 12, 4, 2);
          ctx.fillRect(x + 22, y + 12, 4, 2);
        }
      } else if (c === 'b') {
        ctx.fillStyle = '#c8693a';
        ctx.fillRect(x, y, T, T);
        ctx.fillStyle = '#7a3a1c';
        ctx.fillRect(x, y + 15, T, 2);
        ctx.fillRect(x, y + 31, T, 1);
        ctx.fillRect(x + 15, y, 2, 15);
        ctx.fillRect(x + 6, y + 17, 2, 14);
        ctx.fillRect(x + 24, y + 17, 2, 14);
        ctx.fillStyle = 'rgba(255,255,255,0.18)';
        ctx.fillRect(x, y, T, 2);
      } else if (c === 'k') {
        const glow = 0.5 + Math.sin(game.clock * 5 + tx) * 0.5;
        ctx.fillStyle = '#7b4fd6';
        roundRect(x + 1, y + 1, T - 2, T - 2, 5);
        ctx.fill();
        ctx.fillStyle = `rgba(190,160,255,${0.5 + glow * 0.5})`;
        ctx.beginPath();
        ctx.moveTo(x + 16, y + 6);
        ctx.lineTo(x + 25, y + 16);
        ctx.lineTo(x + 16, y + 26);
        ctx.lineTo(x + 7, y + 16);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.fillRect(x + 14, y + 11, 3, 3);
      } else if (c === 'u') {
        ctx.fillStyle = '#6d6577';
        roundRect(x + 1, y + 1, T - 2, T - 2, 5);
        ctx.fill();
        ctx.fillStyle = '#544d5e';
        ctx.fillRect(x + 6, y + 6, 4, 4);
        ctx.fillRect(x + 22, y + 22, 4, 4);
      } else if (c === 'o') {
        const sx = Math.abs(Math.cos(game.clock * 4 + tx * 0.6));
        ctx.fillStyle = '#ffd23f';
        ctx.beginPath();
        ctx.ellipse(x + 16, y + 16, Math.max(2, 9 * sx), 11, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#e09a00';
        ctx.fillRect(x + 15, y + 9, 2, 14);
      } else if (c === '^') {
        ctx.fillStyle = '#c9ccd6';
        for (let i = 0; i < 3; i++) {
          ctx.beginPath();
          ctx.moveTo(x + i * 11, y + T);
          ctx.lineTo(x + i * 11 + 5, y + 12);
          ctx.lineTo(x + i * 11 + 10, y + T);
          ctx.fill();
        }
        ctx.fillStyle = '#8a8fa0';
        ctx.fillRect(x, y + T - 3, T, 3);
      } else if (c === 's') {
        const sq = bumps[tx + ',' + ty] ? 6 : 0;
        ctx.fillStyle = '#3a3a48';
        ctx.fillRect(x + 4, y + 24, T - 8, 8);
        ctx.strokeStyle = '#c9ccd6';
        ctx.lineWidth = 3;
        ctx.beginPath();
        for (let i = 0; i < 4; i++) {
          ctx.moveTo(x + 8, y + 22 - i * (4 - sq / 6) - sq);
          ctx.lineTo(x + 24, y + 20 - i * (4 - sq / 6) - sq);
        }
        ctx.stroke();
        ctx.fillStyle = '#e84a5f';
        roundRect(x + 2, y + 2 + sq, T - 4, 8, 3);
        ctx.fill();
      }
    }
  }
}

function drawCheckpoints(L, camX) {
  for (const cp of L.checkpoints) {
    const x = cp.x * T - camX + 14;
    const y = 15 * T;
    ctx.fillStyle = '#ddd';
    ctx.fillRect(x, y - 80, 4, 80);
    ctx.fillStyle = cp.on ? '#4cc95a' : '#9a9a9a';
    ctx.beginPath();
    ctx.moveTo(x + 4, y - 80);
    ctx.lineTo(x + 30, y - 70);
    ctx.lineTo(x + 4, y - 60);
    ctx.fill();
  }
}

function drawPortal(L, camX) {
  const x = L.goal.x * T - camX + 16;
  const y = L.goal.y * T;
  const t = game.clock;
  ctx.save();
  ctx.translate(x, y);
  for (let i = 0; i < 3; i++) {
    ctx.strokeStyle = ['#7cf3ff', '#ff7ad9', '#ffd23f'][i];
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.ellipse(0, 0, 22 - i * 5, 40 - i * 8, 0, t * (2 + i) + i, t * (2 + i) + i + Math.PI * 1.4);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(124,243,255,0.25)';
  ctx.beginPath();
  ctx.ellipse(0, 0, 18, 34, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 14px "Courier New", monospace';
  ctx.textAlign = 'center';
  ctx.fillText('FIM', x, y - 52);
}

// O herói: Biu, um robozinho laranja com antena
function drawHero(p, camX) {
  if (p.invul > 0 && game.state === 'play' && Math.floor(p.invul * 12) % 2 === 0) return;
  const x = p.x - camX + p.w / 2;
  const y = p.y;
  const moving = p.onGround && Math.abs(p.vx) > 20;
  const step = moving ? Math.sin(p.anim) * 3 : 0;
  const dying = game.state === 'dying';

  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  ctx.scale(p.face, 1);

  // pernas
  ctx.fillStyle = '#2d3047';
  if (!p.onGround && !dying) {
    ctx.fillRect(-9, 21, 6, 6);
    ctx.fillRect(3, 19, 6, 6);
  } else {
    ctx.fillRect(-9, 22 + Math.max(0, step), 6, 6 - Math.max(0, step));
    ctx.fillRect(3, 22 + Math.max(0, -step), 6, 6 - Math.max(0, -step));
  }

  // antena
  ctx.strokeStyle = '#2d3047';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 4);
  ctx.lineTo(-2 + (moving ? Math.sin(p.anim * 0.5) * 2 : 0), -5);
  ctx.stroke();
  ctx.fillStyle = '#ffd23f';
  ctx.beginPath();
  ctx.arc(-2 + (moving ? Math.sin(p.anim * 0.5) * 2 : 0), -6, 3.5, 0, Math.PI * 2);
  ctx.fill();

  // corpo
  ctx.fillStyle = '#ff7a3d';
  roundRect(-12, 3, 24, 21, 7);
  ctx.fill();
  ctx.fillStyle = '#e05a22';
  ctx.fillRect(-12, 19, 24, 3);

  // visor e olhos
  ctx.fillStyle = '#1d2b53';
  roundRect(-6, 7, 16, 10, 4);
  ctx.fill();
  ctx.fillStyle = dying ? '#ff5577' : '#7cf3ff';
  if (dying) {
    ctx.fillRect(-2, 10, 2, 2); ctx.fillRect(0, 12, 2, 2); ctx.fillRect(0, 10, 2, 2); ctx.fillRect(-2, 12, 2, 2);
    ctx.fillRect(5, 10, 2, 2); ctx.fillRect(7, 12, 2, 2); ctx.fillRect(7, 10, 2, 2); ctx.fillRect(5, 12, 2, 2);
  } else {
    const blink = Math.floor(game.clock * 10) % 40 === 0;
    ctx.fillRect(-1, blink ? 12 : 10, 3, blink ? 1 : 4);
    ctx.fillRect(5, blink ? 12 : 10, 3, blink ? 1 : 4);
  }
  // mãozinha
  ctx.fillStyle = '#ffb38a';
  ctx.fillRect(-15, 13 - (p.onGround ? 0 : 4), 4, 5);

  ctx.restore();
}

function drawEnemy(e, camX) {
  const x = e.x - camX;
  if (x < -60 || x > W + 60) return;
  ctx.save();

  if (e.type === 'slime') {
    // Gosma roxa
    if (e.flip) {
      ctx.translate(x + e.w / 2, e.y + e.h / 2);
      ctx.scale(1, -1);
      ctx.translate(-(x + e.w / 2), -(e.y + e.h / 2));
    }
    const squash = e.dead && !e.flip ? 0.35 : 1;
    const wob = e.dead ? 0 : Math.sin(game.clock * 10 + e.x) * 1.5;
    const h = e.h * squash;
    const y = e.y + e.h - h;
    ctx.fillStyle = '#9b4dca';
    ctx.beginPath();
    ctx.moveTo(x - wob, e.y + e.h);
    ctx.quadraticCurveTo(x - 2, y - 4, x + e.w / 2, y);
    ctx.quadraticCurveTo(x + e.w + 2, y - 4, x + e.w + wob, e.y + e.h);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#c690ec';
    ctx.fillRect(x + 6, y + 4 * squash, 5, 3);
    if (squash === 1) {
      const lx = e.dir > 0 ? 4 : 0;
      ctx.fillStyle = '#fff';
      ctx.fillRect(x + 8 + lx, y + 7, 6, 6);
      ctx.fillRect(x + 16 + lx, y + 7, 6, 6);
      ctx.fillStyle = '#1d1630';
      ctx.fillRect(x + 10 + lx + (e.dir > 0 ? 2 : 0), y + 9, 3, 3);
      ctx.fillRect(x + 18 + lx + (e.dir > 0 ? 2 : 0), y + 9, 3, 3);
      ctx.fillRect(x + 7 + lx, y + 5, 7, 2);
      ctx.fillRect(x + 16 + lx, y + 5, 7, 2);
    }
  } else if (e.type === 'bird') {
    // Zumbi-zum: um besouro voador azul
    const cx = x + e.w / 2;
    const cy = e.y + e.h / 2;
    ctx.translate(cx, cy);
    if (e.flip) ctx.scale(1, -1);
    ctx.scale(e.dir, 1);
    const flap = Math.sin(game.clock * 30) * 6;
    ctx.fillStyle = 'rgba(220,240,255,0.8)';
    ctx.beginPath();
    ctx.ellipse(-2, -8 - flap / 2, 8, 4 + Math.abs(flap) / 2, -0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#2f6bd8';
    ctx.beginPath();
    ctx.ellipse(0, 0, 14, 9, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1a3f8a';
    ctx.fillRect(-6, -8, 3, 16);
    ctx.fillRect(0, -8, 3, 16);
    ctx.fillStyle = '#fff';
    ctx.fillRect(8, -4, 5, 5);
    ctx.fillStyle = '#111';
    ctx.fillRect(10, -3, 2, 3);
    ctx.fillStyle = '#ffd23f';
    ctx.fillRect(13, 1, 4, 2);
  }
  ctx.restore();
}

function drawParticles(camX) {
  for (const p of particles) {
    ctx.globalAlpha = Math.min(1, p.life * 2);
    if (p.coin) {
      ctx.fillStyle = '#ffd23f';
      ctx.beginPath();
      ctx.ellipse(p.x - camX, p.y, 7, 10, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - camX - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
  }
  ctx.globalAlpha = 1;
  ctx.font = 'bold 16px "Courier New", monospace';
  ctx.textAlign = 'center';
  for (const t of popups) {
    ctx.globalAlpha = Math.min(1, t.life * 2);
    ctx.fillStyle = '#000';
    ctx.fillText(t.text, t.x - camX + 1, t.y + 1);
    ctx.fillStyle = '#fff';
    ctx.fillText(t.text, t.x - camX, t.y);
  }
  ctx.globalAlpha = 1;
}

function text(str, x, y, size = 20, color = '#fff', align = 'left') {
  ctx.font = `bold ${size}px "Courier New", monospace`;
  ctx.textAlign = align;
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillText(str, x + 2, y + 2);
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}

function drawHUD() {
  text('PONTOS', 24, 30, 16);
  text(String(game.score).padStart(6, '0'), 24, 52, 20);
  text('MOEDAS', 210, 30, 16);
  text('x' + String(game.coins).padStart(2, '0'), 210, 52, 20, '#ffd23f');
  text('VIDAS', 380, 30, 16);
  text('x' + game.lives, 380, 52, 20, '#ff9c6e');
  text('MUNDO', 540, 30, 16);
  text(game.levelIndex + 1 + '/' + LEVELS.length, 540, 52, 20);
  text('TEMPO', 936, 30, 16, '#fff', 'right');
  text(String(Math.ceil(game.time)), 936, 52, 20, game.time < 60 ? '#ff5577' : '#fff', 'right');
  text(muted ? 'SOM: OFF (M)' : 'SOM: ON (M)', 936, 76, 12, '#fff', 'right');
}

function overlay(alpha = 0.55) {
  ctx.fillStyle = `rgba(20,18,31,${alpha})`;
  ctx.fillRect(0, 0, W, H);
}

function drawTitle() {
  drawBackground(LEVELS[0].theme, game.clock * 40);
  ctx.fillStyle = LEVELS[0].theme.dirt;
  ctx.fillRect(0, 15 * T, W, 2 * T);
  ctx.fillStyle = LEVELS[0].theme.grass;
  ctx.fillRect(0, 15 * T, W, 9);

  const fake = { x: W / 2 - 11, y: 15 * T - 28 - Math.abs(Math.sin(game.clock * 3)) * 40, w: 22, h: 28, vx: 0, face: 1, onGround: false, anim: 0, invul: 0 };
  drawHero(fake, 0);

  text('AVENTURA DO BIU', W / 2, 150, 56, '#ffd23f', 'center');
  text('o robozinho atrás do portal perdido', W / 2, 190, 18, '#fff', 'center');

  const blink = Math.floor(game.clock * 2) % 2 === 0;
  if (blink) text(document.body.classList.contains('is-touch') ? 'TOQUE PARA COMEÇAR' : 'APERTE ENTER PARA COMEÇAR', W / 2, 270, 24, '#fff', 'center');

  text('← → ou A D: andar    ESPAÇO / ↑ / W: pular    P: pausar    M: som', W / 2, 330, 15, '#fff', 'center');
  text('Pise nas gosmas, pegue moedas e chegue ao portal!', W / 2, 356, 15, '#fff', 'center');
  if (game.best) text('RECORDE: ' + game.best, W / 2, 400, 18, '#7cf3ff', 'center');
}

function render() {
  ctx.clearRect(0, 0, W, H);

  if (game.state === 'title') { drawTitle(); return; }

  const L = game.level;
  const camX = Math.round(cam.x);
  drawBackground(L.theme, camX);
  drawTiles(L, camX);
  drawCheckpoints(L, camX);
  drawPortal(L, camX);
  for (const e of L.enemies) drawEnemy(e, camX);
  if (game.state !== 'clear') drawHero(player, camX);
  drawParticles(camX);
  drawHUD();

  if (game.paused) {
    overlay();
    text('PAUSADO', W / 2, H / 2, 48, '#fff', 'center');
    text('aperte P para continuar', W / 2, H / 2 + 40, 18, '#fff', 'center');
  } else if (game.state === 'clear') {
    text('FASE COMPLETA!', W / 2, H / 2 - 40, 48, '#ffd23f', 'center');
    text('bônus de tempo...', W / 2, H / 2, 18, '#fff', 'center');
  } else if (game.state === 'gameover') {
    overlay(0.7);
    text('FIM DE JOGO', W / 2, H / 2 - 20, 56, '#ff5577', 'center');
    text('pontos: ' + game.score, W / 2, H / 2 + 24, 22, '#fff', 'center');
    text('ENTER ou toque para voltar', W / 2, H / 2 + 70, 18, '#fff', 'center');
  } else if (game.state === 'win') {
    overlay(0.6);
    text('VOCÊ VENCEU!', W / 2, H / 2 - 40, 60, '#ffd23f', 'center');
    text('O Biu encontrou o portal perdido!', W / 2, H / 2, 20, '#fff', 'center');
    text('pontos: ' + game.score + '   moedas: ' + game.coins, W / 2, H / 2 + 36, 20, '#fff', 'center');
    text('ENTER ou toque para jogar de novo', W / 2, H / 2 + 80, 18, '#fff', 'center');
  } else if (game.state === 'play' && game.time > 296) {
    text(L.name, W / 2, 140, 28, '#fff', 'center');
  }
}

// ---------------------------------------------------------------------
//  LAÇO PRINCIPAL
// ---------------------------------------------------------------------
let last = performance.now();
let acc = 0;

function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  acc += dt;
  while (acc >= STEP) { update(STEP); acc -= STEP; }
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Atalho para testes no console do navegador
window.__biu = { game, player, loadLevel, startGame };
