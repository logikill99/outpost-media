/*
 * Elf Slalom - North Pole Lodge
 * An original downhill slalom: one small elf, a moonlit slope, candy-cane gates.
 * Vanilla JavaScript, no dependencies. Everything is drawn in code.
 *
 * World units: the piste is a band 400 units wide (x from -200 to 200) and the
 * elf's distance down the hill is the world y. The camera only moves in y.
 */
(function () {
  'use strict';

  // ---------------------------------------------------------------- constants
  var SLUG = 'elf-slalom';
  var K_BEST = 'npl.best.' + SLUG;
  var K_MUTED = 'npl.muted';
  var TAU = Math.PI * 2;

  var BAND = 400;            // playable width in world units
  var EDGE = 186;            // the elf can travel to +-EDGE
  var ROW = 60;              // spacing between rows of pines
  var TUMBLE_T = 0.9;        // seconds spent tumbling after a crash
  var INVULN_T = 2.5;        // seconds of safety after a crash (includes the tumble)
  var MAX_MULT = 5;
  var STREAK_STEP = 3;       // gates per multiplier step
  var M_PER_UNIT = 1 / 25;   // score metres per world unit
  var FLANK_X = 236;         // where the decorative side forest begins
  var ELF_SCALE = 0.92;
  var DASH_SCARF = [3, 4.6], DASH_NONE = [];
  var POP_RISE = 34;         // how far a pop-up floats up, in world units

  // entity kinds (for the depth-sorted draw list) and item types
  var K_PINE = 1, K_GATE = 2, K_ITEM = 3, K_BALL = 4, K_ELF = 5;
  var T_STAR = 1, T_DRIFT = 2, T_ICE = 3, T_COCOA = 4, T_SIGN = 5, T_SAP = 6;

  // particle types
  var P_SNOW = 0, P_GOLD = 1, P_MINT = 2, P_PINE = 3;
  var P_COLORS = ['#ffffff', '#ffd978', '#9af5cd', '#1c6b50'];

  var OOFS = ['Oof!', 'Timber!', 'Whoops!', 'Pine nap!', 'Ouch!'];

  // ------------------------------------------------------------------ helpers
  var clamp = function (v, a, b) { return (v < a ? a : v > b ? b : v); };
  var rnd = function (a, b) { return a + Math.random() * (b - a); };
  var $ = function (id) { return document.getElementById(id); };
  var fmt = function (n) { return String(Math.floor(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); };
  var now = function () { return (window.performance && performance.now ? performance.now() : Date.now()); };

  var store = {
    get: function (k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { window.localStorage.setItem(k, String(v)); } catch (e) { /* private browsing */ } }
  };

  // difficulty curves, all driven by distance travelled (world units)
  var speedAt = function (y) { return Math.min(660, 240 + 300 * (1 - Math.exp(-y / 36000)) + y * 0.0009); };
  var corridorAt = function (y) { return 102 + 56 * Math.exp(-Math.max(0, y) / 16000); };
  var gateWidthAt = function (y) { return 72 + 54 * Math.exp(-y / 30000); };
  var gateOffsetAt = function (y) { return 135 - 73 * Math.exp(-y / 24000); };
  var gateSpacingAt = function (y) { return 400 + 130 * Math.exp(-y / 30000); };

  // ---------------------------------------------------------------------- DOM
  var stage = $('es-stage');
  var canvas = $('es-canvas');
  if (!stage || !canvas || !canvas.getContext) return;
  var ctx = canvas.getContext('2d', { alpha: false }) || canvas.getContext('2d');
  if (!ctx) return;

  var el = {
    score: $('es-score'), mult: $('es-mult'), streak: $('es-streak'), pips: $('es-pips'),
    lives: $('es-lives'), rule: $('es-rule'), toast: $('es-toast'), toastText: $('es-toast-text'),
    sound: $('es-sound'), pause: $('es-pause'),
    title: $('es-title'), paused: $('es-paused'), over: $('es-over'),
    play: $('es-play'), resume: $('es-resume'), restart: $('es-restart'), again: $('es-again'),
    keys: $('es-keys'), bestTitle: $('es-best-title'), bestOver: $('es-best-over'),
    final: $('es-final'), stats: $('es-stats'), quip: $('es-quip'), overH: $('es-over-h')
  };
  var pipEls = el.pips ? el.pips.getElementsByTagName('i') : [];
  var heartEls = el.lives ? el.lives.getElementsByTagName('svg') : [];

  var reduced = false;
  try {
    var mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    reduced = mq.matches;
    var onMq = function () { reduced = mq.matches; syncLoop(); };
    if (mq.addEventListener) mq.addEventListener('change', onMq);
    else if (mq.addListener) mq.addListener(onMq);
  } catch (e) { /* no matchMedia */ }

  var fontDisplay = '"Lodge Display","Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif';
  // The lodge's display face draws its zero as a small raised ring, so "+20"
  // reads as "+2o". When that face is in use, canvas text borrows its capital O.
  var zeroFix = false;
  var disp = function (t) { return (zeroFix ? t.replace(/0/g, 'O') : t); };
  function readFont() {
    try {
      var v = getComputedStyle(document.documentElement).getPropertyValue('--font-display').trim();
      if (v) fontDisplay = v;
    } catch (e) { /* keep the fallback stack */ }
    try {
      var loaded = false;
      if (/^\s*["']?Lodge Display/i.test(fontDisplay) && document.fonts && document.fonts.forEach) {
        document.fonts.forEach(function (f) { if (/Lodge Display/i.test(f.family) && f.status === 'loaded') loaded = true; });
      }
      zeroFix = loaded;
    } catch (e) { zeroFix = false; }
  }

  // -------------------------------------------------------------------- state
  var state = 'title';
  var running = false, rafId = 0, lastT = 0;
  var overAt = 0;
  var lastInputKeyboard = false;

  var W = {
    attract: true,
    time: 0, dist: 0, x: 0, vx: 0, speedNow: 0,
    slow: 1, launch: 1, ease: 1,
    rot: 0, rot2: 0, pop: 0, squash: 0,
    ice: 0, tumble: 0, tumbleDir: 1, bounce: 0, invuln: 0, dying: false,
    lives: 3, bonus: 0, streak: 0, bestStreak: 0, gates: 0, stars: 0,
    sprayAcc: 0, bellT: 0, hitBy: ''
  };

  var gen = { gateY: 0, gateX: 0, idx: 0, side: 1, rowY: 0, ay: 0, ax: 0, signM: 250, cocoaAt: -99, iceLast: false };
  var gates = [], pines = [], items = [], balls = [];
  var pool = { gate: [], pine: [], item: [], ball: [] };
  var elfProxy = { k: K_ELF, y: 0 };
  var drawList = [];
  var fx = { shake: 0 };

  var input = { left: false, right: false, pid: null, mode: 0, downX: 0, t0: 0, hold: 0, tx: 0, rel: false, ax: 0, ac: 0, lx: 0 };
  var downs = [];            // fingers (or the mouse button) down on the slope right now, oldest first

  // view: how world units map to the canvas
  var view = { w: 0, h: 0, dpr: 1, s: 1, P: 1, visW: BAND, visH: 700, elfTop: 190, elfTopPlay: 190, cx: 0.5, cxTarget: 0.5, wide: false,
    hudB1: 0, hudLB: 0, hudLR: 0, hudRL: 0, popSide: false, popRise: POP_RISE };

  // ----------------------------------------------------------------- particles
  var PN = 240;
  var pX = new Float32Array(PN), pY = new Float32Array(PN), pVX = new Float32Array(PN), pVY = new Float32Array(PN);
  var pLife = new Float32Array(PN), pMax = new Float32Array(PN), pSize = new Float32Array(PN);
  var pType = new Uint8Array(PN);
  var pHead = 0;

  function spawnP(type, x, y, vx, vy, life, size) {
    var i = pHead;
    pHead = (pHead + 1) % PN;
    pType[i] = type; pX[i] = x; pY[i] = y; pVX[i] = vx; pVY[i] = vy;
    pLife[i] = life; pMax[i] = life; pSize[i] = size;
  }

  function burst(type, x, y, n, speed, life, size) {
    if (reduced) n = Math.ceil(n * 0.4);
    var carry = W.speedNow * 0.72;
    for (var i = 0; i < n; i++) {
      var a = Math.random() * TAU, v = speed * (0.35 + Math.random() * 0.65);
      spawnP(type, x, y, Math.cos(a) * v, Math.sin(a) * v * 0.8 + carry, life * (0.6 + Math.random() * 0.5), size * (0.7 + Math.random() * 0.6));
    }
  }

  function updateParticles(dt) {
    var drag = Math.exp(-dt * 2.4);
    for (var i = 0; i < PN; i++) {
      if (pLife[i] <= 0) continue;
      pLife[i] -= dt;
      pX[i] += pVX[i] * dt;
      pY[i] += pVY[i] * dt;
      pVX[i] *= drag;
    }
  }

  function clearParticles() {
    for (var i = 0; i < PN; i++) pLife[i] = 0;
  }

  // -------------------------------------------------------------------- popups
  var pops = [];
  for (var i = 0; i < 12; i++) pops.push({ life: 0, max: 1, x: 0, oy: 0, text: '', col: '#fff', sz: 1, rise: POP_RISE, placed: false });
  var popI = 0;

  var popStack = 0, popStackT = -9, popStackH = 0, popLastH = 0, popLastLife = 1;

  // Words that pop up by the elf ("+20", "Oof!"). He skis near the top of the
  // screen, right under the HUD, so they are laid out with some care: in lanes
  // just above his hat when there is room there, otherwise beside him, and
  // never behind a HUD pill. readHud() works out which and how far they float.
  function popup(text, x, oy, col, sz, life) {
    var p = pops[popI];
    popI = (popI + 1) % pops.length;
    sz = sz || 1;
    text = disp(text);
    var s = view.s;
    var byElf = oy < 0 && Math.abs(x - W.x) < 150;
    if (byElf) {
      // Words that arrive together are stacked, each above the last (allowing
      // for how far the last one has already floated up).
      var since = W.time - popStackT;
      popStack = since >= 0 && since < 0.5 ? (popStack + 1) % 3 : 0;
      popStackH = popStack ? popStackH + popLastH + view.popRise * Math.min(1, since / popLastLife) : 0;
      popLastH = (28 * sz + 3) / s;
      popLastLife = life || 0.95;
      popStackT = W.time;
      var w = 80 / s;
      try { ctx.font = popFont; w = ctx.measureText(text).width * sz * 1.15; } catch (e) { /* keep the guess */ }
      var cxPx = view.cx * view.w, lane = popStackH;
      if (view.popSide) {
        x = W.x + (W.x > 0 ? -1 : 1) * (26 / s + w / 2);
        oy = -4 - lane;
      } else {
        oy = -42 - 15 * sz / s - lane;
      }
      var top = (view.elfTop + oy - view.popRise) * s - 15 * sz;    // its top edge when it has floated up, stage px
      if (!view.popSide && top < view.hudB1) { oy += (view.hudB1 - top) / s; top = view.hudB1; }
      var lo0 = (6 - cxPx) / s + w / 2, hi0 = (view.w - 6 - cxPx) / s - w / 2;
      var lo = lo0, hi = hi0;
      if (top < view.hudLB) lo = Math.max(lo, (view.hudLR + 8 - cxPx) / s + w / 2);
      if (view.popSide && top < view.hudB1) hi = Math.min(hi, (view.hudRL - 8 - cxPx) / s - w / 2);
      if (lo <= hi) x = clamp(x, lo, hi);
      else {
        // no room beside the pills: sit just below them instead
        if (!view.popSide) oy += (view.hudLB - top) / s;
        if (lo0 <= hi0) x = clamp(x, lo0, hi0);
      }
    }
    p.text = text; p.x = x; p.oy = oy; p.col = col; p.sz = sz;
    p.rise = byElf ? view.popRise : POP_RISE;
    p.placed = byElf;
    p.max = p.life = life || 0.95;
  }

  // -------------------------------------------------------------------- trails
  var TN = 64;
  var tLX = new Float32Array(TN), tRX = new Float32Array(TN), tY = new Float32Array(TN);
  var tHead = 0, tCount = 0, tLastY = -1e9, tGap = false;

  function trailPush(lx, rx, y) {
    tLX[tHead] = lx; tRX[tHead] = rx; tY[tHead] = y;
    tHead = (tHead + 1) % TN;
    if (tCount < TN) tCount++;
    tLastY = y;
  }

  // --------------------------------------------------------------------- audio
  var audio = { ac: null, master: null, noise: null, carve: null, failed: false, muted: store.get(K_MUTED) === '1', carveT: 0, wakeAt: -1e9, queued: 0 };

  function audioInit() {
    if (audio.ac || audio.failed) return;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) { audio.failed = true; return; }
      var ac = new AC();
      var master = ac.createGain();
      master.gain.value = audio.muted ? 0 : 0.85;
      master.connect(ac.destination);
      var len = Math.floor(ac.sampleRate * 0.9);
      var buf = ac.createBuffer(1, len, ac.sampleRate);
      var data = buf.getChannelData(0);
      for (var i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      // a quiet, steady "shhh" of skis that swells in the turns
      var src = ac.createBufferSource();
      src.buffer = buf; src.loop = true;
      var bp = ac.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = 2600; bp.Q.value = 0.5;
      var cg = ac.createGain();
      cg.gain.value = 0;
      src.connect(bp); bp.connect(cg); cg.connect(master);
      src.start(0);
      audio.ac = ac; audio.master = master; audio.noise = buf; audio.carve = cg;
    } catch (e) {
      audio.failed = true; audio.ac = null;
    }
  }

  function audioWake() {
    audioInit();
    try {
      if (audio.ac && audio.ac.state !== 'running') {
        audio.wakeAt = now();
        var p = audio.ac.resume();
        if (p && p.catch) p.catch(function () { /* still locked: stay silent */ });
      }
    } catch (e) { /* ignore */ }
  }

  function audioRest(suspend) {
    try {
      if (!audio.ac) return;
      if (audio.carve) audio.carve.gain.setTargetAtTime(0, audio.ac.currentTime, 0.03);
      if (suspend && audio.ac.state === 'running') {
        var p = audio.ac.suspend();
        if (p && p.catch) p.catch(function () { /* ignore */ });
      }
    } catch (e) { /* ignore */ }
  }

  function audioOk() {
    if (!audio.ac || audio.muted) return false;
    if (audio.ac.state === 'running') { audio.queued = 0; return true; }
    // Some browsers take a moment to start a context after the tap that woke it:
    // let the first few sounds queue up so that the opening chime is not lost.
    return now() - audio.wakeAt < 300 && audio.queued++ < 4;
  }

  function tone(f, dur, type, vol, delay, f2) {
    if (!audioOk()) return;
    try {
      var ac = audio.ac, t = ac.currentTime + (delay || 0);
      var o = ac.createOscillator(), g = ac.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(f, t);
      if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(audio.master);
      o.start(t); o.stop(t + dur + 0.04);
    } catch (e) { /* ignore */ }
  }

  function hiss(dur, vol, freq, q, delay) {
    if (!audioOk()) return;
    try {
      var ac = audio.ac, t = ac.currentTime + (delay || 0);
      var s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
      s.buffer = audio.noise;
      f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q || 0.7;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      s.connect(f); f.connect(g); g.connect(audio.master);
      s.start(t, Math.random() * 0.4); s.stop(t + dur + 0.04);
    } catch (e) { /* ignore */ }
  }

  var GATE_NOTES = [587, 659, 740, 880, 988];
  var sfx = {
    gate: function (mult, perfect) {
      var f = GATE_NOTES[clamp(mult - 1, 0, 4)];
      tone(f, 0.16, 'triangle', 0.2);
      tone(f * 1.5, 0.22, 'sine', 0.1, 0.045);
      if (perfect) tone(f * 2, 0.28, 'sine', 0.09, 0.1);
    },
    multUp: function (mult) { var f = GATE_NOTES[clamp(mult - 1, 0, 4)]; tone(f, 0.26, 'sine', 0.12, 0.14, f * 1.5); },
    star: function () { tone(1320, 0.09, 'sine', 0.14); tone(1760, 0.16, 'sine', 0.1, 0.05); },
    miss: function () { tone(230, 0.24, 'sine', 0.2, 0, 140); },
    crash: function () {
      hiss(0.32, 0.4, 900, 0.7);
      tone(300, 0.36, 'triangle', 0.24, 0, 90);
      tone(2200, 0.07, 'sine', 0.07, 0.1);
      tone(1850, 0.09, 'sine', 0.06, 0.2);
    },
    drift: function () { hiss(0.28, 0.3, 520, 0.8); },
    ice: function () { tone(1900, 0.32, 'sine', 0.06, 0, 2500); tone(2850, 0.26, 'sine', 0.035, 0.03); },
    ball: function () { tone(120, 0.34, 'sine', 0.2, 0, 70); },
    life: function () { tone(660, 0.12, 'triangle', 0.16); tone(990, 0.22, 'triangle', 0.14, 0.1); },
    over: function () { tone(392, 0.26, 'triangle', 0.18); tone(311, 0.26, 'triangle', 0.18, 0.2); tone(233, 0.55, 'triangle', 0.18, 0.4); },
    best: function () { tone(1047, 0.14, 'sine', 0.12, 0.75); tone(1568, 0.14, 'sine', 0.1, 0.87); tone(2093, 0.3, 'sine', 0.09, 0.99); },
    ui: function () { tone(880, 0.05, 'sine', 0.09); },
    start: function () { tone(523, 0.08, 'triangle', 0.15); tone(784, 0.16, 'triangle', 0.15, 0.08); },
    sign: function () { tone(988, 0.1, 'sine', 0.08); },
    bell: function () { tone(2500 + Math.random() * 500, 0.06, 'sine', 0.03); }
  };

  function audioCarve() {
    if (!audio.ac || !audio.carve) return;
    var t = W.time;
    if (Math.abs(t - audio.carveT) < 0.09) return;
    audio.carveT = t;
    var g = 0;
    if (state === 'playing' && !audio.muted && W.tumble <= 0) {
      g = 0.012 + clamp(Math.abs(W.vx) / 520, 0, 1) * 0.085;
    }
    try { audio.carve.gain.setTargetAtTime(g, audio.ac.currentTime, 0.07); } catch (e) { /* ignore */ }
  }

  function setMuted(m) {
    audio.muted = !!m;
    store.set(K_MUTED, audio.muted ? '1' : '0');
    try { if (audio.master) audio.master.gain.value = audio.muted ? 0 : 0.85; } catch (e) { /* ignore */ }
    syncSoundButton();
  }

  function syncSoundButton() {
    if (!el.sound) return;
    el.sound.classList.toggle('is-muted', audio.muted);
    el.sound.setAttribute('aria-pressed', audio.muted ? 'false' : 'true');
    el.sound.setAttribute('aria-label', audio.muted ? 'Sound effects are off' : 'Sound effects are on');
    el.sound.title = audio.muted ? 'Turn sound on' : 'Turn sound off';
  }

  // ------------------------------------------------------------------- sprites
  // Static art is drawn once into small offscreen canvases at the current
  // pixel scale, so the frame loop only blits images.
  var SPR = { ready: false };
  var spriteP = 0, spriteFW = -1, spriteTimer = 0;
  var seed = 1;
  var sr = function () { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  var srnd = function (a, b) { return a + sr() * (b - a); };

  function mk(wu, hu, ax, ay, draw, cap) {
    var P = Math.min(view.P, cap || 3);
    var c = document.createElement('canvas');
    c.width = Math.max(2, Math.ceil(wu * P));
    c.height = Math.max(2, Math.ceil(hu * P));
    var g = c.getContext('2d');
    g.scale(c.width / wu, c.height / hu);
    draw(g);
    return { c: c, w: wu, h: hu, ax: ax, ay: ay };
  }

  function tierPath(g, cx, baseY, topY, hw) {
    var hgt = baseY - topY;
    g.beginPath();
    g.moveTo(cx - hw, baseY);
    g.quadraticCurveTo(cx - hw * 0.36, baseY - hgt * 0.5, cx, topY);
    g.quadraticCurveTo(cx + hw * 0.36, baseY - hgt * 0.5, cx + hw, baseY);
    g.quadraticCurveTo(cx + hw * 0.5, baseY + hgt * 0.17, cx, baseY + hgt * 0.07);
    g.quadraticCurveTo(cx - hw * 0.5, baseY + hgt * 0.17, cx - hw, baseY);
    g.closePath();
  }

  function paintPine(g, cx, by, hw, hgt, tiers) {
    g.fillStyle = 'rgba(16,36,66,0.30)';
    g.beginPath(); g.ellipse(cx + hw * 0.2, by + 1, hw * 0.95, hw * 0.3, 0, 0, TAU); g.fill();
    g.fillStyle = '#3b2314';
    g.fillRect(cx - 2.6, by - hgt * 0.17, 5.2, hgt * 0.18);
    for (var i = 0; i < tiers; i++) {
      var f = i / tiers;
      var baseY = by - hgt * 0.12 - f * hgt * 0.74;
      var th = hgt * (0.5 - f * 0.12);
      var w = hw * (1 - f * 0.6);
      tierPath(g, cx, baseY, baseY - th, w);
      g.fillStyle = '#10553f';
      g.fill();
      g.save();
      g.clip();
      g.fillStyle = '#0a3a2b';
      g.fillRect(cx + w * 0.1, baseY - th, w, th * 1.3);
      g.fillStyle = '#dfe9f8';
      g.beginPath(); g.ellipse(cx - w * 0.36, baseY - th * 0.6, w * 0.5, th * 0.34, -0.55, 0, TAU); g.fill();
      g.fillStyle = '#ffffff';
      g.beginPath(); g.ellipse(cx - w * 0.38, baseY - th * 0.7, w * 0.27, th * 0.17, -0.55, 0, TAU); g.fill();
      g.restore();
    }
  }

  function paintPole(g, dir, mode) {
    var bx = dir > 0 ? 12 : 34, by = 74, top = 24, r = 8.5;
    g.fillStyle = 'rgba(16,36,66,0.28)';
    g.beginPath(); g.ellipse(bx + 3, by + 1, 9.5, 3.4, 0, 0, TAU); g.fill();
    var path = function () {
      g.beginPath();
      g.moveTo(bx, by);
      g.lineTo(bx, top + r);
      if (dir > 0) g.arc(bx + r, top + r, r, Math.PI, 0, false);
      else g.arc(bx - r, top + r, r, 0, Math.PI, true);
      g.lineTo(bx + dir * 2 * r, top + r + 4);
    };
    g.lineJoin = 'round';
    g.lineCap = 'round';
    path(); g.strokeStyle = '#5c0d1c'; g.lineWidth = 9.6; g.stroke();
    path(); g.strokeStyle = '#fbf7ef'; g.lineWidth = 7; g.stroke();
    g.lineCap = 'butt';
    g.setLineDash([5.5, 6.5]);
    g.lineDashOffset = 3;
    path(); g.strokeStyle = '#c41e3a'; g.lineWidth = 7; g.stroke();
    g.setLineDash([]);
    // soft highlight down one side
    g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(bx - 1.8, by - 3); g.lineTo(bx - 1.8, top + r + 2); g.stroke();
    // snow at the foot
    g.fillStyle = '#eef4fc';
    g.beginPath(); g.ellipse(bx, by, 7.5, 3, 0, 0, TAU); g.fill();
    // lantern
    var hx = bx + dir * 2 * r, hy = top + r + 4;
    g.strokeStyle = '#3b2314'; g.lineWidth = 1.3;
    g.beginPath(); g.moveTo(hx, hy); g.lineTo(hx, hy + 4.5); g.stroke();
    g.fillStyle = '#3b2314';
    g.beginPath(); g.moveTo(hx - 5.4, hy + 6.4); g.lineTo(hx, hy + 2.6); g.lineTo(hx + 5.4, hy + 6.4); g.closePath(); g.fill();
    g.fillRect(hx - 4.6, hy + 6, 9.2, 11.2);
    g.fillStyle = mode === 1 ? '#a8f7d2' : mode === 2 ? '#53647d' : '#ffd978';
    g.fillRect(hx - 3.2, hy + 7.2, 6.4, 8.6);
    if (mode !== 2) {
      g.fillStyle = mode === 1 ? '#f0fff8' : '#fff6cf';
      g.fillRect(hx - 1.5, hy + 8.6, 3, 5.6);
    }
    g.fillStyle = '#3b2314';
    g.fillRect(hx - 0.5, hy + 7.2, 1, 8.6);
    g.fillRect(hx - 5.2, hy + 16.6, 10.4, 1.8);
  }

  function paintGlow(g, r, inner, mid, outer) {
    var gr = g.createRadialGradient(r, r, 0, r, r, r);
    gr.addColorStop(0, inner);
    gr.addColorStop(0.38, mid);
    gr.addColorStop(1, outer);
    g.fillStyle = gr;
    g.fillRect(0, 0, r * 2, r * 2);
  }

  function starPath(g, cx, cy, R, r) {
    g.beginPath();
    for (var i = 0; i < 10; i++) {
      var a = -Math.PI / 2 + i * Math.PI / 5, rad = i % 2 ? r : R;
      g.lineTo(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad);
    }
    g.closePath();
  }

  function buildSprites() {
    seed = 20261224;

    // snow tile (seamless): soft moguls and a few glints, so speed is visible
    {
      var tp = Math.max(96, Math.round(256 * Math.min(view.P, 2)));
      var c = document.createElement('canvas');
      c.width = c.height = tp;
      var g = c.getContext('2d');
      g.scale(tp / 256, tp / 256);
      g.fillStyle = '#9fb8dc';
      g.fillRect(0, 0, 256, 256);
      for (var i = 0; i < 18; i++) {
        var x = srnd(0, 256), y = srnd(0, 256), r = srnd(26, 58), light = i % 2 === 0;
        for (var ox = -256; ox <= 256; ox += 256) {
          for (var oy = -256; oy <= 256; oy += 256) {
            var px = x + ox, py = y + oy;
            if (px + r < 0 || px - r > 256 || py + r < 0 || py - r > 256) continue;
            var gr = g.createRadialGradient(px, py, 0, px, py, r);
            gr.addColorStop(0, light ? 'rgba(232,242,255,0.22)' : 'rgba(86,118,172,0.17)');
            gr.addColorStop(1, light ? 'rgba(232,242,255,0)' : 'rgba(86,118,172,0)');
            g.fillStyle = gr;
            g.beginPath(); g.arc(px, py, r, 0, TAU); g.fill();
          }
        }
      }
      for (var i = 0; i < 46; i++) {
        var x = srnd(3, 253), y = srnd(3, 253), r = srnd(0.6, 1.5);
        g.fillStyle = 'rgba(255,255,255,' + srnd(0.45, 0.95).toFixed(2) + ')';
        g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
      }
      SPR.snow = c;
      SPR.snowT = Math.round(256 * view.P) / view.P;   // lands on whole device pixels
    }

    SPR.pine = [
      mk(76, 106, 38, 94, function (g) { return paintPine(g, 38, 94, 26, 76, 3); }),
      mk(76, 106, 38, 94, function (g) { return paintPine(g, 38, 94, 22, 88, 4); }),
      mk(76, 106, 38, 94, function (g) { return paintPine(g, 38, 94, 29, 66, 3); }),
      mk(44, 62, 22, 55, function (g) { return paintPine(g, 22, 55, 14.5, 44, 2); })
    ];

    SPR.pole = [];
    for (var m = 0; m < 3; m++) {
      SPR.pole.push([
        mk(46, 80, 12, 74, function (g) { return paintPole(g, 1, m); }),
        mk(46, 80, 34, 74, function (g) { return paintPole(g, -1, m); })
      ]);
    }

    SPR.glow = mk(64, 64, 32, 32, function (g) { return paintGlow(g, 32, 'rgba(255,232,160,0.78)', 'rgba(242,193,78,0.30)', 'rgba(242,193,78,0)'); }, 2);
    SPR.glowG = mk(64, 64, 32, 32, function (g) { return paintGlow(g, 32, 'rgba(200,255,228,0.80)', 'rgba(110,230,170,0.30)', 'rgba(110,230,170,0)'); }, 2);
    SPR.pool = mk(64, 64, 32, 32, function (g) { return paintGlow(g, 32, 'rgba(255,214,128,0.42)', 'rgba(255,200,110,0.18)', 'rgba(255,200,110,0)'); }, 2);
    SPR.poolG = mk(64, 64, 32, 32, function (g) { return paintGlow(g, 32, 'rgba(150,245,196,0.40)', 'rgba(120,235,180,0.16)', 'rgba(120,235,180,0)'); }, 2);

    SPR.star = mk(36, 36, 18, 18, function (g) {
      g.lineJoin = 'round';
      starPath(g, 18, 18.6, 13, 6.2);
      g.strokeStyle = '#a9761a'; g.lineWidth = 3.6; g.stroke();
      g.fillStyle = '#f2c14e'; g.fill();
      starPath(g, 16.8, 17.2, 7.4, 3.6);
      g.fillStyle = '#fff0b8'; g.fill();
    });

    SPR.drift = mk(92, 50, 46, 30, function (g) {
      g.fillStyle = 'rgba(16,36,66,0.24)';
      g.beginPath(); g.ellipse(49, 39, 38, 8.5, 0, 0, TAU); g.fill();
      var mound = function () {
        g.beginPath();
        g.moveTo(7, 38);
        g.bezierCurveTo(12, 16, 30, 5, 44, 6);
        g.bezierCurveTo(62, 6, 79, 18, 85, 38);
        g.quadraticCurveTo(46, 46, 7, 38);
        g.closePath();
      };
      mound(); g.fillStyle = '#f3f7fd'; g.fill();
      g.save(); mound(); g.clip();
      g.fillStyle = '#c3d3ec';
      g.beginPath(); g.ellipse(62, 42, 40, 17, -0.2, 0, TAU); g.fill();
      g.fillStyle = '#ffffff';
      g.beginPath(); g.ellipse(34, 16, 18, 7, -0.35, 0, TAU); g.fill();
      g.restore();
      g.fillStyle = '#ffffff';
      g.beginPath(); g.arc(58, 16, 1.3, 0, TAU); g.arc(24, 27, 1.1, 0, TAU); g.arc(70, 27, 1, 0, TAU); g.fill();
    });

    SPR.ice = mk(120, 160, 60, 80, function (g) {
      var gr = g.createRadialGradient(52, 66, 6, 60, 80, 80);
      gr.addColorStop(0, 'rgba(226,246,255,0.92)');
      gr.addColorStop(0.7, 'rgba(150,204,240,0.86)');
      gr.addColorStop(1, 'rgba(104,160,216,0.82)');
      g.fillStyle = gr;
      g.beginPath(); g.ellipse(60, 80, 57, 77, 0, 0, TAU); g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.75)'; g.lineWidth = 2.2;
      g.beginPath(); g.ellipse(60, 80, 55, 75, 0, 0, TAU); g.stroke();
      g.lineCap = 'round';
      g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 3;
      g.beginPath(); g.moveTo(34, 62); g.lineTo(56, 34); g.stroke();
      g.lineWidth = 2;
      g.beginPath(); g.moveTo(48, 70); g.lineTo(62, 52); g.stroke();
      g.beginPath(); g.moveTo(66, 122); g.lineTo(84, 98); g.stroke();
    }, 2);

    SPR.ball = mk(48, 48, 24, 24, function (g) {
      g.beginPath(); g.arc(24, 24, 20, 0, TAU);
      g.fillStyle = '#f6f9fe'; g.fill();
      g.save(); g.clip();
      g.fillStyle = '#9fb6dc';
      g.beginPath(); g.arc(34, 35, 21, 0, TAU); g.fill();
      g.fillStyle = '#dbe6f6';
      g.beginPath(); g.arc(25, 25, 19, 0, TAU); g.fill();
      g.fillStyle = '#f6f9fe';
      g.beginPath(); g.arc(20, 19, 17, 0, TAU); g.fill();
      g.fillStyle = '#ffffff';
      g.beginPath(); g.ellipse(15.5, 13.5, 6.5, 4, -0.6, 0, TAU); g.fill();
      g.restore();
      g.strokeStyle = '#5c7fb8'; g.lineWidth = 1.8;
      g.beginPath(); g.arc(24, 24, 19.1, 0, TAU); g.stroke();
    });

    SPR.marks = mk(48, 48, 24, 24, function (g) {
      g.fillStyle = 'rgba(84,116,170,0.7)';
      g.beginPath(); g.ellipse(24, 9.5, 3.6, 2.3, 0, 0, TAU); g.fill();
      g.beginPath(); g.ellipse(37, 28, 2.5, 3.4, 0.4, 0, TAU); g.fill();
      g.beginPath(); g.ellipse(13, 31, 3.2, 2.3, -0.5, 0, TAU); g.fill();
      g.beginPath(); g.ellipse(25, 23, 2.2, 2.2, 0, 0, TAU); g.fill();
      g.beginPath(); g.ellipse(30, 38, 2.6, 1.8, 0.2, 0, TAU); g.fill();
    });

    SPR.cocoa = mk(40, 44, 20, 38, function (g) {
      g.fillStyle = 'rgba(16,36,66,0.26)';
      g.beginPath(); g.ellipse(21, 39, 13, 4, 0, 0, TAU); g.fill();
      g.lineCap = 'round';
      g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(15, 12); g.quadraticCurveTo(11, 8, 15, 4); g.stroke();
      g.beginPath(); g.moveTo(22, 12); g.quadraticCurveTo(26, 7, 22, 2); g.stroke();
      g.strokeStyle = '#8f1329'; g.lineWidth = 3.4;
      g.beginPath(); g.arc(29.5, 26, 5.5, -1.2, 1.2); g.stroke();
      g.fillStyle = '#c41e3a';
      g.beginPath(); g.moveTo(8, 17); g.lineTo(30, 17); g.lineTo(28.5, 34); g.quadraticCurveTo(28, 38, 24, 38); g.lineTo(14, 38); g.quadraticCurveTo(10, 38, 9.5, 34); g.closePath(); g.fill();
      g.fillStyle = '#f8f5ee';
      g.beginPath(); g.ellipse(19, 17, 11, 3.4, 0, 0, TAU); g.fill();
      g.fillStyle = '#4a2c1a';
      g.beginPath(); g.ellipse(19, 17.3, 8.8, 2.2, 0, 0, TAU); g.fill();
      g.fillStyle = '#f8f5ee';
      g.beginPath();
      g.moveTo(19, 33.5);
      g.bezierCurveTo(12, 29, 14, 23.5, 19, 26.6);
      g.bezierCurveTo(24, 23.5, 26, 29, 19, 33.5);
      g.fill();
    });

    SPR.sign = mk(60, 52, 30, 48, function (g) {
      g.fillStyle = 'rgba(16,36,66,0.26)';
      g.beginPath(); g.ellipse(33, 49, 12, 3.2, 0, 0, TAU); g.fill();
      g.fillStyle = '#3b2314';
      g.fillRect(28, 22, 4.4, 27);
      g.fillStyle = '#5a3620';
      g.beginPath(); g.moveTo(5, 6); g.lineTo(55, 6); g.lineTo(55, 27); g.lineTo(5, 27); g.closePath(); g.fill();
      g.fillStyle = '#7b4c2c';
      g.fillRect(6.5, 7.5, 47, 18);
      g.fillStyle = '#f3f7fd';
      g.beginPath(); g.moveTo(3, 8); g.quadraticCurveTo(16, 0, 30, 4.5); g.quadraticCurveTo(44, 0, 57, 8); g.quadraticCurveTo(44, 10.5, 30, 8.5); g.quadraticCurveTo(16, 11, 3, 8); g.fill();
    });

    buildFlank();
    spriteP = view.P;
    SPR.ready = true;
  }

  // The dark forest that frames the piste on wide windows: one tall tile that
  // repeats down the screen (and is mirrored for the other side).
  function flankWidth() {
    var need = view.visW * 0.5 - FLANK_X;
    return need > 3 ? Math.min(560, Math.ceil(need / 20) * 20 + 20) : 0;
  }

  function buildFlank() {
    var FW = flankWidth();
    spriteFW = FW;
    if (!FW) { SPR.flank = null; return; }
    var Pf = Math.min(view.P, 1.5), TH = 720;
    var c = document.createElement('canvas');
    c.width = Math.max(2, Math.ceil(FW * Pf));
    c.height = Math.max(2, Math.round(TH * Pf));
    var g = c.getContext('2d');
    g.scale(c.width / FW, c.height / TH);
    seed = 771177;
    var list = [];
    var row = 0;
    for (var ry = 22; ry < TH; ry += 45, row++) {
      for (var x = 48 + (row % 2) * 24; x < FW + 34; x += 48) {
        var px = x + srnd(-13, 13), py = ry + srnd(-12, 12), sc = srnd(0.92, 1.3), v = Math.floor(srnd(0, 3));
        list.push({ x: px, y: py, sc: sc, v: v });
        if (py < 130) list.push({ x: px, y: py + TH, sc: sc, v: v });
        if (py > TH - 14) list.push({ x: px, y: py - TH, sc: sc, v: v });
      }
    }
    list.sort(function (a, b) { return a.y - b.y; });
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      if (p.v === 0) paintPine(g, p.x, p.y, 26 * p.sc, 76 * p.sc, 3);
      else if (p.v === 1) paintPine(g, p.x, p.y, 22 * p.sc, 88 * p.sc, 4);
      else paintPine(g, p.x, p.y, 29 * p.sc, 66 * p.sc, 3);
    }
    var gr = g.createLinearGradient(0, 0, FW, 0);
    gr.addColorStop(0, 'rgba(10,22,38,0)');
    gr.addColorStop(Math.min(0.5, 90 / FW), 'rgba(10,22,38,0.36)');
    gr.addColorStop(1, 'rgba(10,22,38,0.9)');
    g.fillStyle = gr;
    g.fillRect(0, 0, FW, TH);
    SPR.flank = c;
    SPR.flankT = Math.round(TH * view.P) / view.P;
  }

  function scheduleSprites() {
    if (!SPR.ready) { buildSprites(); return; }
    clearTimeout(spriteTimer);
    spriteTimer = setTimeout(function () {
      try { buildSprites(); if (!running) render(); } catch (e) { /* keep the old sprites */ }
    }, 140);
  }

  // --------------------------------------------------------------------- world
  function pathX(y) {
    var ay = gen.ay, ax = gen.ax;
    for (var i = 0; i < gates.length; i++) {
      var g = gates[i];
      if (y <= g.y) {
        var u = (y - ay) / (g.y - ay);
        if (u < 0) u = 0;
        return ax + (g.x - ax) * (0.5 - 0.5 * Math.cos(Math.PI * u));
      }
      ay = g.y; ax = g.x;
    }
    return ax;
  }

  var easeLine = function (x0, x1, u) { return x0 + (x1 - x0) * (0.5 - 0.5 * Math.cos(Math.PI * u)); };

  function addPine(x, y) {
    var p = pool.pine.pop() || { k: K_PINE, x: 0, y: 0, v: 0, sc: 1, r: 0, hit: 0 };
    p.x = x; p.y = y; p.hit = 0;
    p.v = (Math.random() * 3) | 0;
    p.sc = rnd(0.86, 1.16);
    p.r = 14.5 * p.sc;
    pines.push(p);
  }

  function addItem(t, x, y) {
    var it = pool.item.pop() || { k: K_ITEM, t: 0, x: 0, y: 0, r: 0, rx: 0, ry: 0, hit: 0, ph: 0, val: 0, label: '' };
    it.t = t; it.x = x; it.y = y; it.hit = 0; it.val = 0;
    it.ph = Math.random() * TAU;
    it.r = 0; it.rx = 0; it.ry = 0;
    items.push(it);
    return it;
  }

  function genRow(y) {
    var c = pathX(y), h = corridorAt(y);
    for (var side = -1; side <= 1; side += 2) {
      var x = c + side * (h + rnd(2, 16));
      while (side * x < 292) {
        addPine(x, y + rnd(-15, 15));
        x += side * rnd(50, 66);
      }
    }
  }

  function placeItems(i, y0, x0, y1, x1) {
    var span = y1 - y0;
    var p = 1 - Math.exp(-y1 / 35000);
    var hw = corridorAt(y1);
    var xLim = BAND / 2 - 26;

    if (W.attract) {
      if (Math.random() < 0.75) addItem(T_STAR, easeLine(x0, x1, 0.5), y0 + span * 0.5);
      return;
    }

    // a signpost every 250 metres, tucked against the trees
    while (gen.signM / M_PER_UNIT <= y1) {
      var sy = gen.signM / M_PER_UNIT;
      if (sy > y0 + 20) {
        var side = (gen.signM / 250) % 2 ? 1 : -1;
        var sx = clamp(easeLine(x0, x1, (sy - y0) / span) + side * (corridorAt(sy) - 12), -xLim, xLim);
        var sg = addItem(T_SIGN, sx, sy);
        sg.val = gen.signM;
        sg.label = disp(fmt(gen.signM) + ' m');
      }
      gen.signM += 250;
    }

    if (i < 2) {
      addItem(T_STAR, easeLine(x0, x1, 0.5), y0 + span * 0.5);
      return;
    }

    var hadIce = false;
    for (var s = 0; s < 2; s++) {
      var u = s === 0 ? rnd(0.27, 0.42) : rnd(0.58, 0.73);
      var y = y0 + span * u, lx = easeLine(x0, x1, u);
      var wDrift = i >= 3 ? 0.16 + 0.1 * p : 0;
      var wIce = i >= 6 && !hadIce && !gen.iceLast ? 0.07 + 0.12 * p : 0;
      var wSap = i >= 18 ? 0.05 + 0.16 * p : 0;
      var r = Math.random();

      // a mug of cocoa gives a life back; they turn up less often the further you get
      if (s === 1 && W.lives < 3 && i - gen.cocoaAt >= 16 + Math.min(24, Math.floor(i / 12)) && Math.random() < 0.5) {
        addItem(T_COCOA, clamp(lx + rnd(-16, 16), -xLim, xLim), y);
        gen.cocoaAt = i;
        continue;
      }
      if ((r -= 0.36) < 0) {
        if (Math.random() < 0.24) {
          for (var k = -1; k <= 1; k++) {
            var uu = u + k * 0.075;
            addItem(T_STAR, clamp(easeLine(x0, x1, uu), -xLim, xLim), y0 + span * uu);
          }
        } else {
          addItem(T_STAR, clamp(lx + rnd(-16, 16), -xLim, xLim), y);
        }
      } else if ((r -= wDrift) < 0) {
        var sgn = Math.random() < 0.5 ? -1 : 1;
        var off = sgn * rnd(Math.max(0, 40 - 46 * p), Math.max(44, hw - 34));
        var it = addItem(T_DRIFT, clamp(lx + off, -xLim, xLim), y);
        it.r = rnd(27, 35);
      } else if ((r -= wIce) < 0) {
        var sgn = Math.random() < 0.5 ? -1 : 1;
        var it = addItem(T_ICE, clamp(lx + sgn * rnd(8, 44), -xLim + 20, xLim - 20), y);
        it.rx = rnd(42, 54); it.ry = rnd(60, 80);
        hadIce = true;
      } else if ((r -= wSap) < 0) {
        var sgn = Math.random() < 0.5 ? -1 : 1;
        var off = sgn * rnd(52, Math.max(56, hw - 24));
        var it = addItem(T_SAP, clamp(lx + off, -xLim, xLim), y);
        it.r = 10;
      }
    }
    gen.iceLast = hadIce;

    // now and then a snowball rolls across the piste
    if (i >= 16 && balls.length === 0 && Math.random() < 0.08 + 0.14 * p) {
      var b = pool.ball.pop() || { k: K_BALL, x: 0, y: 0, vx: 0, vy: 0, r: 20, rot: 0, live: 0, dead: 0 };
      var side = Math.random() < 0.5 ? -1 : 1;
      b.y = y0 + span * 0.5;
      b.x = clamp(easeLine(x0, x1, 0.5) + side * (hw - 34), -xLim, xLim);
      b.vx = -side * rnd(70, 110 + 40 * p);
      b.vy = 0; b.r = rnd(18, 23); b.rot = 0; b.live = 0; b.dead = 0;
      balls.push(b);
    }
  }

  function genGate() {
    var i = gen.idx, y0 = gen.gateY, x0 = gen.gateX;
    var bias = W.attract ? 15000 : 0;   // the title-screen demo borrows a mid-run look
    var y = y0 + (i === 0 ? 640 : gateSpacingAt(y0 + bias) * rnd(0.94, 1.1));
    var w = gateWidthAt(y + bias);
    var off = gateOffsetAt(y + bias);
    var r = Math.random();
    var f;
    if (i < 2) { gen.side = -gen.side; f = 0.5; }                        // two gentle gates to learn on
    else if (i < 4 || r < 0.78) { gen.side = -gen.side; f = rnd(0.75, 1); }
    else if (r < 0.9) { f = rnd(0.5, 0.9); }
    else { f = rnd(-0.2, 0.2); }
    var x = gen.side * off * f;
    var lim = BAND / 2 - w / 2 - 34;
    x = clamp(x, -lim, lim);
    var maxDx = (y - y0) * 0.5;
    x = clamp(x, x0 - maxDx, x0 + maxDx);
    var g = pool.gate.pop() || { k: K_GATE, x: 0, y: 0, w: 0, st: 0, pop: 0, i: 0 };
    g.x = x; g.y = y; g.w = w; g.st = 0; g.pop = 0; g.i = i;
    gates.push(g);
    placeItems(i, y0, x0, y, x);
    gen.gateY = y; gen.gateX = x; gen.idx = i + 1;
  }

  function ensureWorld() {
    var camTop = W.dist - view.elfTop;
    var need = Math.max(camTop + view.visH + 240, W.dist + 800);
    while (gen.gateY < need + 760) genGate();
    while (gen.rowY < need) { genRow(gen.rowY); gen.rowY += ROW; }
    var cut = camTop - 200;
    while (pines.length && pines[0].y < cut) pool.pine.push(pines.shift());
    while (items.length && items[0].y < cut) pool.item.push(items.shift());
    while (gates.length > 1 && gates[0].y < cut - 80) {
      var g = gates.shift();
      gen.ay = g.y; gen.ax = g.x;
      pool.gate.push(g);
    }
    for (var i = balls.length - 1; i >= 0; i--) {
      if (balls[i].dead || balls[i].y < cut) pool.ball.push(balls.splice(i, 1)[0]);
    }
  }

  function resetWorld(attract) {
    while (gates.length) pool.gate.push(gates.pop());
    while (pines.length) pool.pine.push(pines.pop());
    while (items.length) pool.item.push(items.pop());
    while (balls.length) pool.ball.push(balls.pop());
    clearParticles();
    for (var i = 0; i < pops.length; i++) pops[i].life = 0;
    tHead = 0; tCount = 0; tLastY = -1e9; tGap = false;

    W.attract = !!attract;
    W.time = 0; W.dist = 0; W.x = 0; W.vx = 0; W.speedNow = 0;
    W.slow = 1; W.launch = attract ? 1 : 0; W.ease = 1;
    W.rot = 0; W.rot2 = 0; W.pop = 0; W.squash = 0;
    W.ice = 0; W.tumble = 0; W.bounce = 0; W.invuln = 0; W.dying = false;
    W.lives = 3; W.bonus = 0; W.streak = 0; W.bestStreak = 0; W.gates = 0; W.stars = 0;
    W.sprayAcc = 0; W.bellT = 0; W.hitBy = '';
    popStack = 0; popStackT = -9; popStackH = 0; popLastH = 0; popLastLife = 1;
    fx.shake = 0;

    gen.gateY = 0; gen.gateX = 0; gen.idx = 0; gen.side = Math.random() < 0.5 ? -1 : 1;
    gen.ay = 0; gen.ax = 0; gen.signM = 250; gen.cocoaAt = -99; gen.iceLast = false;
    gen.rowY = -Math.ceil((view.elfTop + 260) / ROW) * ROW;
    ensureWorld();
  }

  // ------------------------------------------------------------------ gameplay
  var multNow = function () { return Math.min(MAX_MULT, 1 + Math.floor(W.streak / STREAK_STEP)); };
  var currentScore = function () { return (W.attract ? 0 : Math.floor(W.dist * M_PER_UNIT) + W.bonus); };

  function crossGate(g) {
    var dx = W.x - g.x, half = g.w / 2;
    if (W.attract) { g.st = 1; g.pop = 1; return; }
    if (W.tumble > 0 || W.dying) { g.st = 3; return; }       // mid-tumble gates do not count either way
    if (Math.abs(dx) <= half + 5) {
      var before = multNow();
      W.streak++;
      W.gates++;
      if (W.streak > W.bestStreak) W.bestStreak = W.streak;
      var m = multNow();
      var perfect = Math.abs(dx) <= Math.max(9, g.w * 0.16);
      var pts = (perfect ? 30 : 20) * m;
      W.bonus += pts;
      g.st = 1; g.pop = 1;
      W.pop = 1;
      if (m > before) popup('Streak \u00d7' + m + '!', W.x, -54, '#f2c14e', 1.25, 1.2);
      else popup((perfect ? 'Perfect! +' : '+') + pts, W.x, -54, perfect ? '#ffe9a3' : '#f8f5ee', perfect ? 1.12 : 1);
      burst(P_MINT, g.x - half + 17, g.y - 28, 7, 90, 0.5, 2.6);
      burst(P_MINT, g.x + half - 17, g.y - 28, 7, 90, 0.5, 2.6);
      if (perfect) burst(P_GOLD, W.x, g.y - 10, 8, 110, 0.5, 2.6);
      sfx.gate(m, perfect);
      if (m > before) {
        sfx.multUp(m);
        flashClass(el.streak, 'is-bump', 340);
      }
    } else {
      g.st = 2;
      var had = W.streak;
      W.streak = 0;
      popup(had >= STREAK_STEP ? 'Streak lost!' : 'Missed!', clamp(g.x, -130, 130), -44, '#ffc9d0', 1.05, 1.1);
      sfx.miss();
      if (had > 0) flashClass(el.streak, 'is-lost', 440);
      flashClass(el.rule, 'is-flash', 1150);
    }
  }

  function crash(cx, cy, pine, what) {
    W.hitBy = what;
    W.lives--;
    W.tumble = TUMBLE_T;
    W.invuln = INVULN_T;
    W.tumbleDir = W.x >= cx ? 1 : -1;
    var b = (pathX(W.dist + 90) - W.x) * 2.2;
    if (Math.abs(b) < 70) b = W.tumbleDir * 90;
    W.bounce = clamp(b, -190, 190);
    W.vx = W.bounce;
    W.ice = 0;
    fx.shake = reduced ? 0 : 1;
    tGap = true;
    burst(P_SNOW, W.x, W.dist - 6, 20, 190, 0.6, 3.4);
    if (pine) burst(P_PINE, cx, cy - 30, 10, 150, 0.6, 2.6);
    popup(OOFS[(Math.random() * OOFS.length) | 0], W.x, -70, '#ffffff', 1.25, 1.1);
    sfx.crash();
    flashClass(el.lives, 'is-hit', 440);
    if (W.lives <= 0) { W.lives = 0; W.dying = true; }
  }

  function step(h) {
    var prevY = W.dist;
    var target = W.attract ? 150 : speedAt(W.dist);

    if (W.launch < 1) W.launch = Math.min(1, W.launch + h / 1.1);
    if (W.ease < 1) W.ease = Math.min(1, W.ease + h / 0.7);
    if (W.tumble > 0) W.slow += (0.26 - W.slow) * (1 - Math.exp(-h / 0.14));
    else W.slow += (1 - W.slow) * (1 - Math.exp(-h / 0.8));
    var v = target * W.slow * (0.45 + 0.55 * W.launch) * (0.35 + 0.65 * W.ease);
    W.speedNow = v;

    // steering
    var desired = 0, grip = 13;
    if (W.attract) {
      desired = clamp((pathX(W.dist + 70) - W.x) * 5, -320, 320);
      grip = 7;
    } else if (W.tumble > 0) {
      desired = W.bounce; grip = 5;
    } else {
      if (input.mode === 2) {
        desired = clamp((input.tx - W.x) * 11, -680, 680);
      } else {
        var dir = 0;
        if (input.mode === 1) { if (now() - input.t0 > 70) dir = input.hold; }
        else dir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
        desired = dir * (240 + 0.6 * (target - 240));
      }
      if (W.ice > 0) grip = 3;            // on ice the skis answer slowly
    }
    W.vx += (desired - W.vx) * (1 - Math.exp(-grip * h));
    W.x += W.vx * h;
    if (W.x > EDGE) { W.x = EDGE; if (W.vx > 0) W.vx = 0; }
    else if (W.x < -EDGE) { W.x = -EDGE; if (W.vx < 0) W.vx = 0; }
    W.dist += v * h;

    if (W.ice > 0) W.ice -= h;
    if (W.invuln > 0) W.invuln -= h;
    if (W.tumble > 0) {
      W.tumble -= h;
      if (W.tumble <= 0) {
        W.tumble = 0; W.squash = 1;
        if (W.dying) { endRun(); return; }
        if (input.mode === 2 && input.rel) anchorDrag(input.lx);
      }
    }

    var ex = W.x, ey = W.dist;

    // gates crossed during this step
    for (var i = 0; i < gates.length; i++) {
      var g = gates[i];
      if (g.y > ey) break;
      if (g.st === 0 && g.y > prevY) crossGate(g);
    }

    // ski trails
    if (ey - tLastY >= 8) {
      if (W.tumble > 0) tGap = true;
      else {
        if (tGap) { trailPush(NaN, NaN, ey); tGap = false; }
        var c = Math.cos(W.rot) * 5.6 * ELF_SCALE;
        trailPush(ex - c, ex + c, ey - 6);
      }
    }

    if (W.attract) {
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        if (it.t === T_STAR && !it.hit && Math.abs(it.y - ey) < 24 && Math.abs(it.x - ex) < 30) {
          it.hit = 1;
          burst(P_GOLD, it.x, it.y - 12, 8, 110, 0.5, 2.6);
        }
      }
      return;
    }

    var vulnerable = W.invuln <= 0 && W.tumble <= 0 && !W.dying;

    // pines (rows are generated in order, so the list is sorted by y, give or take the jitter)
    if (vulnerable) {
      for (var i = 0; i < pines.length; i++) {
        var p = pines[i], dy = p.y - ey;
        if (dy > 70) break;
        if (dy < -24 || dy > 24) continue;
        var dx = p.x - ex, rr = p.r + 8;
        if (dx * dx + dy * dy * 1.4 < rr * rr) { p.hit = 1; crash(p.x, p.y, true, 'pine'); break; }
      }
    }

    // A final tumble cannot collect cocoa or stars after the last life is lost.
    for (var i = 0; !W.dying && i < items.length; i++) {
      var it = items[i], dy = it.y - ey;
      if (dy < -110 || dy > 110) continue;
      var dx = it.x - ex;
      switch (it.t) {
        case T_STAR:
          if (!it.hit && dx * dx + dy * dy < 900) {
            it.hit = 1;
            W.stars++;
            var pts = 10 * multNow();
            W.bonus += pts;
            popup('+' + pts, it.x, -40, '#ffd978', 0.95, 0.8);
            burst(P_GOLD, it.x, it.y - 12, 9, 120, 0.5, 2.8);
            sfx.star();
          }
          break;
        case T_COCOA:
          if (!it.hit && dx * dx + dy * dy < 900) {
            it.hit = 1;
            if (W.lives < 3) W.lives++;
            popup('+1 life!', W.x, -74, '#ffb0bb', 1.15, 1.2);
            burst(P_GOLD, it.x, it.y - 14, 12, 120, 0.6, 2.8);
            sfx.life();
          }
          break;
        case T_DRIFT:
          if (!it.hit && W.tumble <= 0) {
            var nx = dx / it.r, ny = dy / (it.r * 0.56);
            if (nx * nx + ny * ny < 1) {
              it.hit = 1;
              W.slow = Math.min(W.slow, 0.5);
              W.squash = 1;
              if (!reduced) fx.shake = Math.max(fx.shake, 0.45);
              popup('Poof!', W.x, -58, '#ffffff', 1.05, 0.8);
              burst(P_SNOW, it.x, it.y - 6, 16, 150, 0.55, 3.6);
              sfx.drift();
            }
          }
          break;
        case T_ICE: {
          var nx = dx / it.rx, ny = dy / it.ry;
          if (nx * nx + ny * ny < 1 && W.tumble <= 0) {
            if (W.ice <= 0) {
              popup('Slippery!', W.x, -58, '#d6f1ff', 1.05, 0.8);
              burst(P_SNOW, W.x, W.dist, 6, 80, 0.4, 2);
              sfx.ice();
            }
            W.ice = 0.35;
          }
          break;
        }
        case T_SAP:
          if (vulnerable && W.tumble <= 0 && dx * dx + dy * dy * 1.4 < (it.r + 8) * (it.r + 8)) {
            it.hit = 1;
            crash(it.x, it.y, true, 'sapling');
          }
          break;
        case T_SIGN:
          if (!it.hit && it.y <= ey) {
            it.hit = 1;
            popup(it.label, W.x, -96, '#f2c14e', 1.05, 1.2);
            sfx.sign();
          }
          break;
        default:
      }
    }

    // snowballs
    for (var i = 0; i < balls.length; i++) {
      var b = balls[i];
      if (b.dead) continue;
      if (!b.live) {
        if (b.y < ey - view.elfTop + view.visH + 70) {
          b.live = 1; b.vy = target * 0.42;
          popup('Snowball!', b.x, Math.min(b.y - ey, view.visH - view.elfTop) - 64, '#d6f1ff', 1, 1.3);
          sfx.ball();
        }
        continue;
      }
      b.x += b.vx * h;
      b.y += b.vy * h;
      b.rot += (b.vx / b.r) * h;
      var c = pathX(b.y), lim = corridorAt(b.y) - 22;
      if (b.x > c + lim || b.x > BAND / 2 - 24) b.vx = -Math.abs(b.vx);
      else if (b.x < c - lim || b.x < -BAND / 2 + 24) b.vx = Math.abs(b.vx);
      var dx = b.x - ex, dy = b.y - ey, rr = b.r * 0.8 + 9;
      if (vulnerable && W.tumble <= 0 && dx * dx + dy * dy < rr * rr) {
        b.dead = 1;
        burst(P_SNOW, b.x, b.y - 10, 22, 200, 0.6, 4);
        crash(b.x, b.y, false, 'snowball');
      }
    }
  }

  function update(dt) {
    W.time += dt;
    var n = Math.max(1, Math.ceil(dt / 0.011));
    var h = dt / n;
    for (var i = 0; i < n && state !== 'over'; i++) step(h);
    if (state === 'over') return;
    ensureWorld();

    // visual follow-through
    var rotT = -Math.atan2(W.vx, Math.max(140, W.speedNow)) * 0.9;
    W.rot += (rotT - W.rot) * (1 - Math.exp(-dt * 16));
    W.rot2 += (W.rot - W.rot2) * (1 - Math.exp(-dt * 4.5));
    W.pop *= Math.exp(-dt * 7);
    W.squash *= Math.exp(-dt * 6);
    if (fx.shake > 0) fx.shake = Math.max(0, fx.shake - dt * 3.2);
    for (var i = 0; i < gates.length; i++) if (gates[i].pop > 0) gates[i].pop = Math.max(0, gates[i].pop - dt * 2.6);
    for (var i = 0; i < pines.length; i++) if (pines[i].hit > 0) pines[i].hit = Math.max(0, pines[i].hit - dt * 2.2);

    // spray off the ski edges in hard turns
    if (W.tumble <= 0 && W.launch > 0.3) {
      var hard = clamp((Math.abs(W.vx) - 150) / 380, 0, 1) + clamp(Math.abs(W.rot - W.rot2) * 1.6, 0, 0.8);
      W.sprayAcc += hard * (reduced ? 22 : 62) * dt;
      while (W.sprayAcc >= 1) {
        W.sprayAcc -= 1;
        var sgn = W.vx >= 0 ? -1 : 1;
        spawnP(P_SNOW, W.x + sgn * rnd(2, 9), W.dist + rnd(-8, 10), sgn * rnd(40, 150), W.speedNow * rnd(0.55, 0.85) - rnd(0, 40), rnd(0.25, 0.5), rnd(1.6, 3.2));
      }
      W.bellT -= dt;
      if (!W.attract && W.bellT <= 0 && Math.abs(W.rot - W.rot2) > 0.3) { W.bellT = 0.35; sfx.bell(); }
    }
    // at the top multiplier the skis leave a little gold dust
    if (!W.attract && W.tumble <= 0 && multNow() >= MAX_MULT && Math.random() < dt * (reduced ? 5 : 16)) {
      spawnP(P_GOLD, W.x + rnd(-8, 8), W.dist - rnd(4, 14), rnd(-20, 20), W.speedNow * rnd(0.5, 0.75), rnd(0.35, 0.6), rnd(1.4, 2.4));
    }
    // a few snowflakes kicked up by a rolling snowball
    for (var i = 0; i < balls.length; i++) {
      var b = balls[i];
      if (b.live && !b.dead && Math.random() < dt * 14) spawnP(P_SNOW, b.x + rnd(-8, 8), b.y, rnd(-30, 30), b.vy * 0.5, 0.4, rnd(1.5, 2.6));
    }

    updateParticles(dt);
    for (var i = 0; i < pops.length; i++) if (pops[i].life > 0) pops[i].life -= dt;
    if (view.cx !== view.cxTarget) {
      view.cx += (view.cxTarget - view.cx) * (1 - Math.exp(-dt * 7));
      if (Math.abs(view.cx - view.cxTarget) < 0.002) view.cx = view.cxTarget;
    }
    hudSync(false);
    audioCarve();
  }

  // ------------------------------------------------------------------- drawing
  var PATH_N = 52;
  var pathC = new Float32Array(PATH_N), pathH = new Float32Array(PATH_N), pathY = new Float32Array(PATH_N);
  var popFont = '', signFont = '';

  function setFonts() {
    popFont = '700 ' + (22 / view.s).toFixed(2) + 'px ' + fontDisplay;
    signFont = '700 12px ' + fontDisplay;
  }

  function drawElf() {
    var t = W.time;
    var tumbling = W.tumble > 0;
    var rot = W.rot, sc = ELF_SCALE * (1 + W.pop * 0.16), spread = 0;
    if (tumbling) {
      var u = 1 - W.tumble / TUMBLE_T;
      rot = reduced ? Math.sin(u * TAU * 1.5) * 0.5 : u * TAU * 2 * W.tumbleDir;
      sc *= 1 + Math.sin(u * Math.PI) * 0.22;
      spread = Math.sin(u * Math.PI) * 0.7;
    }
    var bend = clamp(W.rot2 - W.rot, -0.7, 0.7);

    ctx.save();
    ctx.translate(W.x, W.dist);
    ctx.fillStyle = 'rgba(16,34,60,0.28)';
    ctx.beginPath(); ctx.ellipse(3, 4, 15 * sc, 6.5 * sc, 0, 0, TAU); ctx.fill();

    if (W.invuln > 0 && !tumbling) ctx.globalAlpha = reduced ? 0.6 : (Math.sin(t * 34) > 0 ? 0.92 : 0.38);
    ctx.rotate(rot);
    ctx.scale(sc * (1 + W.squash * 0.14), sc * (1 - W.squash * 0.14));
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // skis
    for (var s = -1; s <= 1; s += 2) {
      ctx.save();
      ctx.translate(s * 6.2, 2);
      if (spread) ctx.rotate(s * spread);
      ctx.strokeStyle = '#3b2314'; ctx.lineWidth = 4.8;
      ctx.beginPath(); ctx.moveTo(0, -17); ctx.lineTo(0, 23); ctx.stroke();
      ctx.strokeStyle = '#f08a3c'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(0, 17); ctx.lineTo(0, 23); ctx.stroke();
      ctx.restore();
    }

    // scarf: knotted at the neck, two striped tails streaming out behind
    for (var k = 0; k < 2; k++) {
      var len = k === 0 ? 6.6 : 4.8, ph = k * 1.7, a0 = k === 0 ? 0.72 : 1.2;
      var px = 6, py = -10;
      ctx.beginPath(); ctx.moveTo(px, py);
      for (var j = 1; j <= 5; j++) {
        var a = a0 * (1 - j * 0.13) + bend * j * 0.5 + Math.sin(t * 11 + ph - j * 0.9) * 0.1 * j;
        px += Math.sin(a) * len; py -= Math.cos(a) * len;
        ctx.lineTo(px, py);
      }
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#a86518'; ctx.lineWidth = 6.8; ctx.stroke();
      ctx.strokeStyle = '#f2c14e'; ctx.lineWidth = 4.6; ctx.stroke();
      ctx.lineCap = 'butt';
      ctx.setLineDash(DASH_SCARF);
      ctx.strokeStyle = '#f08a3c'; ctx.stroke();
      ctx.setLineDash(DASH_NONE);
      ctx.lineCap = 'round';
    }

    // poles
    ctx.strokeStyle = '#3b2314'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(-15.5, 2); ctx.lineTo(-21, -22); ctx.moveTo(15.5, 2); ctx.lineTo(21, -22); ctx.stroke();

    // boots
    ctx.fillStyle = '#3b2314';
    ctx.beginPath(); ctx.ellipse(-6.2, 3, 3.7, 5.2, 0, 0, TAU); ctx.ellipse(6.2, 3, 3.7, 5.2, 0, 0, TAU); ctx.fill();

    // arms
    ctx.strokeStyle = '#1f7d58'; ctx.lineWidth = 5.2;
    ctx.beginPath(); ctx.moveTo(-9, -5); ctx.lineTo(-15, 1.5); ctx.moveTo(9, -5); ctx.lineTo(15, 1.5); ctx.stroke();

    // coat
    ctx.fillStyle = '#1f7d58';
    ctx.beginPath(); ctx.ellipse(0, -3.5, 11.6, 9.6, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#2fae7b';
    ctx.beginPath(); ctx.ellipse(-1.4, -4.6, 9.6, 7.6, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#f8f5ee'; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.arc(0, -3.5, 10.2, 0.5, Math.PI - 0.5); ctx.stroke();

    // mittens
    ctx.fillStyle = '#c41e3a';
    ctx.beginPath(); ctx.arc(-15.5, 2, 3.7, 0, TAU); ctx.arc(15.5, 2, 3.7, 0, TAU); ctx.fill();

    // ears, cheeks and the tip of a nose
    ctx.fillStyle = '#eec09a';
    ctx.beginPath(); ctx.moveTo(-6.5, -12); ctx.lineTo(-15.5, -16.5); ctx.lineTo(-7.5, -7.5); ctx.closePath();
    ctx.moveTo(6.5, -12); ctx.lineTo(15.5, -16.5); ctx.lineTo(7.5, -7.5); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#f7d9b9';
    ctx.beginPath(); ctx.ellipse(0, -9.2, 6.8, 5, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#f29c9c';
    ctx.beginPath(); ctx.arc(-4.4, -7, 1.6, 0, TAU); ctx.arc(4.4, -7, 1.6, 0, TAU); ctx.fill();
    ctx.fillStyle = '#e8a384';
    ctx.beginPath(); ctx.arc(0, -5.2, 2, 0, TAU); ctx.fill();

    // hat: fur trim, cap, a floppy point and the bell
    var ha = bend * 1.3 + Math.sin(t * 8) * 0.07 - 0.22;
    var tx = Math.sin(ha) * 21, ty = -14 - Math.cos(ha) * 21;
    ctx.fillStyle = '#f8f5ee';
    ctx.beginPath(); ctx.arc(0, -13.5, 9, 0, TAU); ctx.fill();
    ctx.fillStyle = '#c41e3a';
    ctx.beginPath(); ctx.arc(0, -14, 7, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-6.4, -16); ctx.quadraticCurveTo(-4.5 + tx * 0.35, -27, tx, ty); ctx.quadraticCurveTo(5.5 + tx * 0.6, -24, 6.4, -16); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#a3162e';
    ctx.beginPath(); ctx.moveTo(2, -15); ctx.quadraticCurveTo(3.5 + tx * 0.55, -24, tx, ty); ctx.quadraticCurveTo(5.5 + tx * 0.6, -24, 6.4, -16); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#b5182f';
    ctx.beginPath(); ctx.arc(2.2, -12.4, 3.6, 0, TAU); ctx.fill();
    ctx.fillStyle = '#c9962a';
    ctx.beginPath(); ctx.arc(tx, ty, 3.9, 0, TAU); ctx.fill();
    ctx.fillStyle = '#f2c14e';
    ctx.beginPath(); ctx.arc(tx, ty, 3.1, 0, TAU); ctx.fill();
    ctx.fillStyle = '#fff3c4';
    ctx.beginPath(); ctx.arc(tx - 1, ty - 1, 1.1, 0, TAU); ctx.fill();

    ctx.restore();

    // dizzy stars
    if (tumbling) {
      ctx.fillStyle = '#ffd978';
      ctx.beginPath();
      for (var i = 0; i < 3; i++) {
        var a = t * 9 + i * TAU / 3;
        var sx = W.x + Math.cos(a) * 20, sy = W.dist - 26 + Math.sin(a) * 7;
        ctx.moveTo(sx + 2.6, sy); ctx.arc(sx, sy, 2.6, 0, TAU);
      }
      ctx.fill();
    }
  }

  function drawGate(g) {
    var hl = g.x - g.w / 2, hr = g.x + g.w / 2;
    var set = SPR.pole[g.st === 1 ? 1 : g.st === 2 ? 2 : 0];
    var L = set[0], R = set[1];
    var k = 1 + g.pop * 0.1;
    ctx.drawImage(L.c, hl - L.ax * k, g.y - L.ay * k, L.w * k, L.h * k);
    ctx.drawImage(R.c, hr - R.ax * k, g.y - R.ay * k, R.w * k, R.h * k);
    if (g.st !== 2) {
      var gl = g.st === 1 ? SPR.glowG : SPR.glow;
      var r = 27 * (1 + g.pop * 0.9) * (1 + 0.05 * Math.sin(W.time * 9 + g.i));
      ctx.drawImage(gl.c, hl + 17 * k - r, g.y - 26 * k - r, r * 2, r * 2);
      ctx.drawImage(gl.c, hr - 17 * k - r, g.y - 26 * k - r, r * 2, r * 2);
    }
  }

  function drawItem(it) {
    switch (it.t) {
      case T_STAR: {
        if (it.hit) return;
        var bob = reduced ? 0 : Math.sin(W.time * 4 + it.ph) * 2.2;
        ctx.fillStyle = 'rgba(16,36,66,0.22)';
        ctx.beginPath(); ctx.ellipse(it.x + 2, it.y + 2, 8, 2.8, 0, 0, TAU); ctx.fill();
        var gr = 22 + (reduced ? 0 : Math.sin(W.time * 6 + it.ph) * 2);
        ctx.drawImage(SPR.glow.c, it.x - gr, it.y - 14 + bob - gr, gr * 2, gr * 2);
        ctx.drawImage(SPR.star.c, it.x - 15, it.y - 29 + bob, 30, 30);
        break;
      }
      case T_COCOA: {
        if (it.hit) return;
        var s = SPR.cocoa;
        ctx.drawImage(SPR.glow.c, it.x - 28, it.y - 44, 56, 56);
        ctx.drawImage(s.c, it.x - s.ax, it.y - s.ay, s.w, s.h);
        break;
      }
      case T_SAP: {
        var s = SPR.pine[3];
        var wob = it.hit ? Math.sin(W.time * 40) * 2 : 0;
        ctx.drawImage(s.c, it.x - s.ax + wob, it.y - s.ay, s.w, s.h);
        break;
      }
      case T_SIGN: {
        var s = SPR.sign;
        ctx.drawImage(s.c, it.x - s.ax, it.y - s.ay, s.w, s.h);
        ctx.fillStyle = '#f8f5ee';
        ctx.font = signFont;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(it.label, it.x, it.y - 30.5);
        break;
      }
      default:
    }
  }

  function drawBall(b) {
    var k = b.r / 20, cy = b.y - b.r * 0.82;
    ctx.fillStyle = 'rgba(16,36,66,0.28)';
    ctx.beginPath(); ctx.ellipse(b.x + 4, b.y + 2, b.r * 0.95, b.r * 0.34, 0, 0, TAU); ctx.fill();
    ctx.drawImage(SPR.ball.c, b.x - 24 * k, cy - 24 * k, 48 * k, 48 * k);
    ctx.save();
    ctx.translate(b.x, cy);
    ctx.rotate(b.rot);
    ctx.drawImage(SPR.marks.c, -24 * k, -24 * k, 48 * k, 48 * k);
    ctx.restore();
  }

  function render() {
    if (!SPR.ready) return;
    var P = view.P, pw = canvas.width, ph = canvas.height;
    var camTop = W.dist - view.elfTop;
    var shx = 0, shy = 0;
    if (fx.shake > 0) {
      var a = fx.shake * fx.shake * 7;
      shx = Math.sin(W.time * 71) * a;
      shy = Math.cos(W.time * 57) * a * 0.7;
    }
    var ox = Math.round(view.cx * pw + shx * P);
    var oy = Math.round((shy - camTop) * P);
    ctx.setTransform(P, 0, 0, P, ox, oy);
    ctx.globalAlpha = 1;
    var top = -oy / P - 2, bot = (ph - oy) / P + 2;
    var xl = -ox / P - 2, xr = (pw - ox) / P + 2;

    // 1. snow
    var T = SPR.snowT;
    for (var ty = Math.floor(top / T) * T; ty < bot; ty += T) {
      for (var tx = Math.floor(xl / T) * T; tx < xr; tx += T) ctx.drawImage(SPR.snow, tx, ty, T, T);
    }

    // 2. the groomed piste, a paler ribbon that follows the gates
    var n = Math.min(PATH_N, Math.ceil((bot - top) / 42) + 2);
    var stepY = (bot - top + 24) / (n - 1);
    for (var i = 0; i < n; i++) {
      var y = top - 12 + i * stepY;
      pathY[i] = y; pathC[i] = pathX(y); pathH[i] = corridorAt(y) - 4;
    }
    ctx.beginPath();
    ctx.moveTo(pathC[0] - pathH[0], pathY[0]);
    for (var i = 1; i < n; i++) ctx.lineTo(pathC[i] - pathH[i], pathY[i]);
    for (var i = n - 1; i >= 0; i--) ctx.lineTo(pathC[i] + pathH[i], pathY[i]);
    ctx.closePath();
    ctx.fillStyle = 'rgba(236,244,255,0.36)';
    ctx.fill();
    ctx.lineJoin = 'round';
    ctx.lineWidth = 18;
    ctx.strokeStyle = 'rgba(236,244,255,0.13)';
    ctx.stroke();

    // 3. ice
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (it.t === T_ICE && it.y > top - 100 && it.y < bot + 100) ctx.drawImage(SPR.ice.c, it.x - it.rx, it.y - it.ry, it.rx * 2, it.ry * 2);
    }

    // 4. ski trails
    if (tCount > 1) {
      ctx.lineCap = 'round';
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = 'rgba(78,112,170,0.5)';
      for (var side = 0; side < 2; side++) {
        var arr = side ? tRX : tLX;
        var pen = false;
        ctx.beginPath();
        for (var j = 0; j < tCount; j++) {
          var idx = (tHead - tCount + j + TN * 2) % TN;
          var x = arr[idx];
          if (x !== x) { pen = false; continue; }
          if (pen) ctx.lineTo(x, tY[idx]); else { ctx.moveTo(x, tY[idx]); pen = true; }
        }
        if (pen && W.tumble <= 0 && !tGap) ctx.lineTo(W.x + (side ? 4.8 : -4.8), W.dist - 2);
        ctx.stroke();
      }
    }

    // 5. snowdrifts
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (it.t !== T_DRIFT || it.y < top - 60 || it.y > bot + 60) continue;
      var s = SPR.drift, k = it.r / 36, sy = it.hit ? 0.62 : 1;
      ctx.drawImage(s.c, it.x - s.ax * k, it.y - s.ay * k * sy, s.w * k, s.h * k * sy);
    }

    // 6. lantern light on the snow and the line between the poles
    for (var i = 0; i < gates.length; i++) {
      var g = gates[i];
      if (g.y < top - 40 || g.y > bot + 40) continue;
      var hl = g.x - g.w / 2, hr = g.x + g.w / 2;
      if (g.st !== 2) {
        var pl = g.st === 1 ? SPR.poolG : SPR.pool;
        ctx.drawImage(pl.c, hl - 34, g.y - 15, 96, 32);
        ctx.drawImage(pl.c, hr - 62, g.y - 15, 96, 32);
      }
      ctx.fillStyle = g.st === 1 ? 'rgba(120,235,180,0.85)' : g.st === 2 ? 'rgba(84,104,140,0.5)' : 'rgba(255,214,128,0.9)';
      var dots = Math.max(3, Math.round((g.w - 16) / 11));
      var gap = (g.w - 16) / dots;
      for (var d = 0; d <= dots; d++) ctx.fillRect(hl + 8 + d * gap - 1.5, g.y - 1.5, 3, 3);
    }

    // 7. everything that stands up, sorted back to front
    drawList.length = 0;
    for (var i = 0; i < pines.length; i++) {
      var p = pines[i];
      if (p.y > bot + 110) break;
      if (p.y > top - 12 && p.x > xl - 40 && p.x < xr + 40) drawList.push(p);
    }
    for (var i = 0; i < gates.length; i++) {
      var g = gates[i];
      if (g.y > top - 6 && g.y < bot + 84) drawList.push(g);
    }
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (it.t !== T_DRIFT && it.t !== T_ICE && it.y > top - 10 && it.y < bot + 70) drawList.push(it);
    }
    for (var i = 0; i < balls.length; i++) if (balls[i].live && !balls[i].dead) drawList.push(balls[i]);
    elfProxy.y = W.dist;
    drawList.push(elfProxy);
    for (var i = 1; i < drawList.length; i++) {
      var e = drawList[i], y = e.y;
      var j = i - 1;
      while (j >= 0 && drawList[j].y > y) { drawList[j + 1] = drawList[j]; j--; }
      drawList[j + 1] = e;
    }
    for (var i = 0; i < drawList.length; i++) {
      var e = drawList[i];
      switch (e.k) {
        case K_PINE: {
          var s = SPR.pine[e.v];
          var wob = e.hit > 0 ? Math.sin(W.time * 42) * 3.5 * e.hit : 0;
          ctx.drawImage(s.c, e.x - s.ax * e.sc + wob, e.y - s.ay * e.sc, s.w * e.sc, s.h * e.sc);
          break;
        }
        case K_GATE: drawGate(e); break;
        case K_ITEM: drawItem(e); break;
        case K_BALL: drawBall(e); break;
        case K_ELF: drawElf(); break;
        default:
      }
    }

    // 8. the dark woods on either side (wide windows only)
    if (SPR.flank && (xr > FLANK_X || xl < -FLANK_X)) {
      var FT = SPR.flankT, FW = spriteFW;
      for (var side = 1; side >= -1; side -= 2) {
        var far = side > 0 ? xr : -xl;
        if (far <= FLANK_X) continue;
        ctx.save();
        if (side < 0) ctx.scale(-1, 1);
        var offY = side < 0 ? Math.round(FT * 0.5 * P) / P : 0;
        for (var ty = Math.floor((top - offY) / FT) * FT + offY; ty < bot; ty += FT) ctx.drawImage(SPR.flank, FLANK_X, ty, FW, FT);
        if (far > FLANK_X + FW - 1) {
          ctx.fillStyle = 'rgba(10,22,38,0.9)';
          ctx.fillRect(FLANK_X + FW - 0.5, top, far - FLANK_X - FW + 2, bot - top);
        }
        ctx.restore();
      }
    }

    // 9. particles
    for (var t = 0; t < 4; t++) {
      var any = false;
      for (var i = 0; i < PN; i++) {
        if (pLife[i] <= 0 || pType[i] !== t) continue;
        if (!any) { ctx.fillStyle = P_COLORS[t]; ctx.beginPath(); any = true; }
        var r = pSize[i] * Math.min(1, pLife[i] / pMax[i] * 1.6);
        ctx.moveTo(pX[i] + r, pY[i]);
        ctx.arc(pX[i], pY[i], r, 0, TAU);
      }
      if (any) ctx.fill();
    }

    // 10. where is the next gate? a small marker on the bottom edge
    if (!W.attract) {
      for (var i = 0; i < gates.length; i++) {
        var g = gates[i];
        if (g.st !== 0) continue;
        if (g.y > bot + 10) {
          var yy = bot - 14 / view.s, a = 7 / view.s;
          ctx.globalAlpha = 0.6 + 0.3 * Math.sin(W.time * 8);
          ctx.fillStyle = '#f2c14e';
          ctx.beginPath(); ctx.moveTo(g.x - a, yy - a); ctx.lineTo(g.x + a, yy - a); ctx.lineTo(g.x, yy + a * 0.6); ctx.closePath(); ctx.fill();
          ctx.globalAlpha = 1;
        }
        break;
      }
    }

    // 11. score pop-ups (sized in screen pixels, so they read on any device)
    var anyPop = false;
    for (var i = 0; i < pops.length; i++) if (pops[i].life > 0) { anyPop = true; break; }
    if (anyPop) {
      var fs = 22 / view.s;
      ctx.font = popFont;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = fs * 0.24;
      ctx.strokeStyle = 'rgba(10,22,38,0.9)';
      var lim = Math.min(xr, -xl) - 70 / view.s;
      for (var i = 0; i < pops.length; i++) {
        var p = pops[i];
        if (p.life <= 0) continue;
        var u = 1 - p.life / p.max;
        var sc = p.sz * (u < 0.14 ? 0.55 + (u / 0.14) * 0.6 : 1.15 - Math.min(1, (u - 0.14) * 5) * 0.15);
        ctx.globalAlpha = Math.min(1, p.life / p.max * 3.2);
        ctx.save();
        ctx.translate(p.placed ? p.x : clamp(p.x, -lim, lim), W.dist + p.oy - u * (reduced ? Math.min(12, p.rise) : p.rise));
        ctx.scale(sc, sc);
        ctx.strokeText(p.text, 0, 0);
        ctx.fillStyle = p.col;
        ctx.fillText(p.text, 0, 0);
        ctx.restore();
      }
      ctx.globalAlpha = 1;
    }
  }

  // ----------------------------------------------------------------------- HUD
  var hud = { score: -1, mult: -1, pips: -1, lives: -1, t: -1 };

  function hudSync(force) {
    var sc = currentScore();
    if (sc !== hud.score && (force || Math.abs(W.time - hud.t) > 0.09)) {
      hud.score = sc; hud.t = W.time;
      if (el.score) el.score.textContent = fmt(sc);
    }
    var m = multNow();
    if (m !== hud.mult) {
      hud.mult = m;
      if (el.mult) el.mult.textContent = '\u00d7' + m;
      if (el.streak) el.streak.classList.toggle('is-max', m >= MAX_MULT);
    }
    var pips = m >= MAX_MULT ? 3 : W.streak % STREAK_STEP;
    if (pips !== hud.pips) {
      hud.pips = pips;
      for (var i = 0; i < pipEls.length; i++) pipEls[i].classList.toggle('is-on', i < pips);
    }
    if (W.lives !== hud.lives) {
      hud.lives = W.lives;
      for (var i = 0; i < heartEls.length; i++) heartEls[i].classList.toggle('is-lost', i >= W.lives);
      if (el.lives) el.lives.setAttribute('aria-label', W.lives === 1 ? '1 life left' : W.lives + ' lives left');
    }
  }

  function flashClass(node, cls, ms) {
    if (!node) return;
    node.classList.remove(cls);
    void node.offsetWidth;   // restart the animation
    node.classList.add(cls);
    clearTimeout(node._esT);
    node._esT = setTimeout(function () { return node.classList.remove(cls); }, ms);
  }

  var toastTimer = 0;
  function toast(text, ms) {
    if (!el.toast || !el.toastText) return;
    el.toastText.textContent = text;
    el.toast.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { return el.toast.classList.remove('is-on'); }, ms || 2400);
  }

  function hideToast() {
    clearTimeout(toastTimer);
    if (el.toast) el.toast.classList.remove('is-on');
  }

  var memBest = 0;             // survives when storage is unavailable (private browsing)
  var readBest = function () {
    var v = parseInt(store.get(K_BEST), 10);
    return Math.max(v > 0 ? v : 0, memBest);
  };

  function showBestOnTitle() {
    if (!el.bestTitle) return;
    var b = readBest();
    el.bestTitle.textContent = b > 0 ? 'Best: ' + fmt(b) : 'No best score yet. Go carve one!';
  }

  // ---------------------------------------------------------------- game flow
  function setState(s) {
    state = s;
    stage.setAttribute('data-state', s);
    if (el.title) el.title.hidden = s !== 'title';
    if (el.paused) el.paused.hidden = s !== 'paused';
    if (el.over) el.over.hidden = s !== 'over';
    if (el.pause) el.pause.setAttribute('aria-label', s === 'paused' ? 'Resume' : 'Pause');
    view.cxTarget = s === 'title' && view.wide ? 0.27 : 0.5;
    if (reduced || s !== 'playing') view.cx = view.cxTarget;
    applyCamera();
  }

  function startLoop() {
    if (running) return;
    running = true;
    lastT = 0;
    rafId = requestAnimationFrame(frame);
  }

  function stopLoop() {
    running = false;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
  }

  // Run the loop only when something is moving and someone can see it.
  function syncLoop() {
    var want = !document.hidden && (state === 'playing' || (state === 'title' && !reduced));
    if (want) startLoop();
    else { stopLoop(); render(); }
  }

  function frame(ts) {
    if (!running) return;
    rafId = requestAnimationFrame(frame);
    var dt = lastT ? (ts - lastT) / 1000 : 1 / 60;
    lastT = ts;
    if (dt <= 0) return;
    if (dt > 0.05) dt = 0.05;
    update(dt);
    render();
  }

  function startGame() {
    audioWake();
    hideToast();
    setState('playing');               // (on wide windows the piste glides to the middle)
    resetWorld(false);
    input.pid = null; input.mode = 0;
    input.left = input.right = false;
    downs.length = 0;
    hud.score = hud.mult = hud.pips = hud.lives = -1;
    hudSync(true);
    readHud();
    sfx.start();
    toast('Ski between the candy canes!', 2400);
    lastT = 0;
    syncLoop();
  }

  function pauseGame() {
    if (state !== 'playing') return;
    setState('paused');
    input.pid = null; input.mode = 0; input.left = input.right = false;
    downs.length = 0;
    audioRest(false);
    syncLoop();
    if (el.resume && lastInputKeyboard) { try { el.resume.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
  }

  function resumeGame() {
    if (state !== 'paused') return;
    audioWake();
    setState('playing');
    W.ease = 0;          // ease back up to speed instead of lurching
    lastT = 0;
    syncLoop();
  }

  function endRun() {
    var sc = currentScore();
    var best = readBest();
    var isBest = sc > best;
    if (isBest) { best = sc; memBest = sc; store.set(K_BEST, String(sc)); }
    overAt = now();
    if (el.final) el.final.textContent = fmt(sc);
    if (el.bestOver) {
      el.bestOver.textContent = isBest ? 'New best! The lodge record is yours.' : 'Best: ' + fmt(best);
      el.bestOver.classList.toggle('is-new', isBest);
    }
    if (el.overH) el.overH.textContent = isBest ? 'New best run!' : 'Run complete!';
    if (el.stats) {
      el.stats.innerHTML = '<span>Gates <b>' + W.gates + '</b></span> <span>Best streak <b>' + W.bestStreak + '</b></span> <span>Stars <b>' + W.stars +
        '</b></span> <span>Distance <b>' + fmt(W.dist * M_PER_UNIT) + ' m</b></span>';
    }
    if (el.quip) {
      el.quip.textContent = sc < 300 ? 'The trees send their regards.'
        : sc < 1200 ? 'A solid run. The cocoa is still warm.'
        : sc < 3500 ? 'Now that is carving. The reindeer are impressed.'
        : sc < 8000 ? 'Blazing! The lanterns could barely keep up.'
        : 'Legendary. They will name a candy cane after you.';
    }
    hudSync(true);
    hideToast();
    for (var i = 0; i < pops.length; i++) pops[i].life = 0;
    setState('over');
    audioRest(false);
    sfx.over();
    if (isBest) sfx.best();
    input.pid = null; input.mode = 0;
    downs.length = 0;
    stopLoop();
    render();
    showBestOnTitle();
    if (el.again && lastInputKeyboard) { try { el.again.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
  }

  // --------------------------------------------------------------------- input
  function clientToWorldX(clientX) {
    var r = canvas.getBoundingClientRect();
    return (clientX - r.left - view.cx * r.width) / view.s;
  }

  // The newest finger steers. If it lifts while an older one is still down
  // (two thumbs, one on each side), the older one takes over again.
  function takeControl(id, clientX, atOnce) {
    var r = canvas.getBoundingClientRect();
    input.pid = id;
    input.mode = 1;
    input.downX = input.lx = clientX;
    input.t0 = now() - (atOnce ? 1000 : 0);
    input.hold = clientX < r.left + r.width / 2 ? -1 : 1;
    // On a wide screen the piste is a strip in the middle. A finger out in the
    // trees cannot point at a spot on the snow, so from there a drag is relative:
    // the elf moves as far as the finger does.
    input.rel = Math.abs(clientToWorldX(clientX)) > BAND / 2 + 12;
  }

  function anchorDrag(clientX) {
    input.ax = W.x;
    input.ac = clientX;
    input.tx = W.x;
  }

  function dropPointer(id) {
    for (var i = downs.length - 1; i >= 0; i--) if (downs[i].id === id) downs.splice(i, 1);
  }

  function onDown(e) {
    audioWake();
    lastInputKeyboard = false;
    if (state !== 'playing') return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    dropPointer(e.pointerId);
    if (downs.length >= 4) downs.shift();
    downs.push({ id: e.pointerId, x: e.clientX });
    takeControl(e.pointerId, e.clientX, false);
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    e.preventDefault();
  }

  function onMove(e) {
    if (state !== 'playing') return;
    for (var i = 0; i < downs.length; i++) if (downs[i].id === e.pointerId) downs[i].x = e.clientX;
    if (e.pointerId !== input.pid) return;
    input.lx = e.clientX;
    if (input.mode === 1) {
      // A quick slide is a drag straight away. Once a press has settled into a
      // hold, a resting thumb may roll a little without turning into a drag.
      var quick = now() - input.t0 < 220;
      if (Math.abs(e.clientX - input.downX) > (quick ? 12 : 34)) {
        input.mode = 2;
        // a quick slide counts from where the finger landed; a hold that turns
        // into a slide counts from here, so the elf does not jump
        if (input.rel) anchorDrag(quick ? input.downX : e.clientX);
      }
    }
    if (input.mode === 2) {
      if (input.rel) {
        var x = input.ax + (e.clientX - input.ac) / view.s * 1.25;
        // at the edge of the piste the anchor slides along, so turning back answers at once
        if (x > EDGE) { input.ax -= x - EDGE; x = EDGE; }
        else if (x < -EDGE) { input.ax += -EDGE - x; x = -EDGE; }
        input.tx = x;
      } else {
        input.tx = clamp(clientToWorldX(e.clientX), -EDGE, EDGE);
      }
    }
    e.preventDefault();
  }

  var pointerEnd = function (e) {
    dropPointer(e.pointerId);
    if (e.pointerId !== input.pid) return;
    if (downs.length && state === 'playing') {
      var d = downs[downs.length - 1];
      takeControl(d.id, d.x, true);
    } else {
      input.pid = null;
      input.mode = 0;
    }
  };
  // Older iPads send Touch Events without Pointer Events.
  function bindTouch(type, handler) {
    canvas.addEventListener(type, function (e) {
      for (var i = 0; i < e.changedTouches.length; i++) {
        var t = e.changedTouches[i];
        handler({ pointerId: t.identifier, pointerType: 'touch', clientX: t.clientX, clientY: t.clientY,
          target: t.target, cancelable: e.cancelable, preventDefault: function () { if (e.cancelable) e.preventDefault(); } });
      }
    }, { passive: false });
  }
  if (!window.PointerEvent) {
    bindTouch('touchstart', onDown); bindTouch('touchmove', onMove);
    bindTouch('touchend', pointerEnd); bindTouch('touchcancel', pointerEnd);
  }
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', pointerEnd);
  canvas.addEventListener('pointercancel', pointerEnd);
  canvas.addEventListener('lostpointercapture', pointerEnd);

  // no scrolling, pinching, selecting or long-press menus on the slope
  var block = function (e) { if (e.cancelable) e.preventDefault(); };
  canvas.addEventListener('touchstart', block, { passive: false });
  canvas.addEventListener('touchmove', block, { passive: false });
  stage.addEventListener('contextmenu', block);
  stage.addEventListener('selectstart', block);
  stage.addEventListener('gesturestart', block);
  stage.addEventListener('dblclick', block);

  function isControl(node) {
    return !!(node && node.closest && node.closest('button, a, input, select, textarea'));
  }

  window.addEventListener('keydown', function (e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    var c = e.code, k = e.key;
    lastInputKeyboard = true;
    if (el.keys && el.keys.hidden) el.keys.hidden = false;
    if (c === 'ArrowLeft' || c === 'KeyA' || k === 'ArrowLeft') {
      input.left = true;
      if (state === 'playing') e.preventDefault();
    } else if (c === 'ArrowRight' || c === 'KeyD' || k === 'ArrowRight') {
      input.right = true;
      if (state === 'playing') e.preventDefault();
    } else if (c === 'KeyP' || k === 'Escape') {
      if (e.repeat) return;
      if (state === 'playing') pauseGame();
      else if (state === 'paused') resumeGame();
    } else if (c === 'KeyM') {
      if (!e.repeat) { audioWake(); setMuted(!audio.muted); }
    } else if (k === ' ' || k === 'Spacebar' || k === 'Enter') {
      if (isControl(e.target)) return;      // the focused button handles it
      e.preventDefault();
      if (e.repeat) return;
      if (state === 'title') startGame();
      else if (state === 'paused') resumeGame();
      else if (state === 'over' && now() - overAt > 450) startGame();
    } else if (state === 'playing' && (c === 'ArrowUp' || c === 'ArrowDown')) {
      e.preventDefault();
    }
  });

  window.addEventListener('keyup', function (e) {
    var c = e.code, k = e.key;
    if (c === 'ArrowLeft' || c === 'KeyA' || k === 'ArrowLeft') input.left = false;
    else if (c === 'ArrowRight' || c === 'KeyD' || k === 'ArrowRight') input.right = false;
  });

  window.addEventListener('blur', function () { input.left = input.right = false; });

  var onClick = function (node, fn) { if (node) node.addEventListener('click', fn); };
  onClick(el.play, function () { if (state === 'title') startGame(); });
  onClick(el.again, function () { if (state === 'over' && now() - overAt > 350) startGame(); });
  onClick(el.resume, function () { return resumeGame(); });
  onClick(el.restart, function () { if (state === 'paused') startGame(); });
  onClick(el.pause, function () {
    audioWake();
    if (state === 'playing') { sfx.ui(); pauseGame(); }
    else if (state === 'paused') resumeGame();
  });
  onClick(el.sound, function () {
    audioWake();
    setMuted(!audio.muted);
    if (!audio.muted) setTimeout(function () { return sfx.ui(); }, 60);
  });

  // ------------------------------------------------------------- page plumbing
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      if (state === 'playing') pauseGame();
      stopLoop();
      audioRest(true);
    } else {
      syncLoop();
    }
  });
  window.addEventListener('pagehide', function () {
    if (state === 'playing') pauseGame();
    stopLoop();
    audioRest(true);
  });
  window.addEventListener('pageshow', function () { measure(); syncLoop(); });
  window.addEventListener('storage', function (e) {
    if (e && e.key === K_MUTED) {
      audio.muted = e.newValue === '1';
      try { if (audio.master) audio.master.gain.value = audio.muted ? 0 : 0.85; } catch (err) { /* ignore */ }
      syncSoundButton();
    }
  });

  // Browsers without dynamic viewport units (iOS before 15.4) size the stage
  // from 100vh, which hides its foot under the toolbar: set the height by hand.
  var needsVhFix = true;
  try { needsVhFix = !(window.CSS && CSS.supports && CSS.supports('height', '100dvh')); } catch (e) { /* assume it is needed */ }

  function measure() {
    if (needsVhFix && window.innerHeight) {
      var h = Math.max(120, Math.round(window.innerHeight - stage.getBoundingClientRect().top));
      if (stage.style.height !== h + 'px') stage.style.height = h + 'px';
    }
    var r = stage.getBoundingClientRect();
    var w = Math.max(160, Math.round(r.width)), h = Math.max(120, Math.round(r.height));
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    if (w * h * dpr * dpr > 4.6e6) dpr = Math.max(1, Math.sqrt(4.6e6 / (w * h)));
    var s = Math.min(w / BAND, Math.max(h / 700, 0.62));
    var pw = Math.round(w * dpr), ph = Math.round(h * dpr);
    if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
    view.w = w; view.h = h; view.dpr = dpr; view.s = s; view.P = s * dpr;
    view.visW = w / s; view.visH = h / s;
    view.elfTopPlay = view.visH < 600 ? Math.max(96, view.visH * 0.21) : view.visH * 0.29;
    view.wide = w / h >= 1.25 && w >= 560;
    stage.classList.toggle('es-wide', view.wide);
    view.cxTarget = state === 'title' && view.wide ? 0.27 : 0.5;
    if (!running || reduced || state !== 'playing') view.cx = view.cxTarget;
    applyCamera();
    setFonts();
    readHud();
    if (!SPR.ready || Math.abs(view.P - spriteP) > spriteP * 0.01 || flankWidth() !== spriteFW) scheduleSprites();
    ensureWorld();
    if (!running) render();
  }

  // Where the HUD pills sit over the slope, in stage pixels: the bottom of the
  // top row, the bottom and right edge of the left-hand column, and the left
  // edge of the pills on the right. From that: do pop-ups fit above the elf's
  // hat (two lanes of them), and how far may they float? All zero, and plain
  // defaults, while the HUD is hidden.
  function readHud() {
    view.hudB1 = view.hudLB = view.hudLR = 0;
    view.hudRL = view.w;
    view.popSide = false;
    view.popRise = POP_RISE;
    if (state === 'title' || !el.pause || !el.rule || !el.streak || !el.score || !el.lives) return;
    try {
      var st = stage.getBoundingClientRect();
      var b = el.pause.getBoundingClientRect(), r = el.rule.getBoundingClientRect(), lv = el.lives.getBoundingClientRect();
      var k = el.streak.getBoundingClientRect(), sc = el.score.parentNode.getBoundingClientRect();
      if (!b.height || !k.height) return;
      var s = view.s;
      view.hudB1 = b.bottom - st.top + 2;
      view.hudLB = Math.max(r.bottom, k.bottom, sc.bottom) - st.top + 2;
      view.hudLR = Math.max(r.right, k.right, sc.right) - st.left;
      view.hudRL = lv.left - st.left;
      var lane0Top = (view.elfTop - 42) * s - 36;       // top of the first line above the hat (a big one)
      var room = lane0Top - 30 - view.hudB1;            // slack left for floating with two lines stacked
      if (room < 6) {
        view.popSide = true;
        view.popRise = 10 / s;
      } else {
        var rise = Math.min(POP_RISE * s, room);
        if (view.hudLB > view.hudB1 + 4 && lane0Top - view.hudLB >= 10) rise = Math.min(rise, lane0Top - view.hudLB);
        view.popRise = Math.max(8, rise) / s;
      }
    } catch (e) { view.hudB1 = view.hudLB = view.hudLR = 0; view.hudRL = view.w; view.popSide = false; view.popRise = POP_RISE; }
  }

  // On the portrait title screen the card sits at the bottom, so the demo elf
  // skis a little higher up where he can be seen.
  function applyCamera() {
    var top = view.elfTopPlay;
    if (state === 'title' && !view.wide && el.title) {
      var card = el.title.querySelector('.es-card');
      if (card) {
        var room = (card.getBoundingClientRect().top - stage.getBoundingClientRect().top) / view.s;
        top = clamp(room * 0.56, 84, view.elfTopPlay);
      }
    }
    view.elfTop = top;
  }

  var measureQueued = false;
  function queueMeasure() {
    if (measureQueued) return;
    measureQueued = true;
    requestAnimationFrame(function () { measureQueued = false; try { measure(); } catch (e) { /* ignore */ } });
    // rAF does not run in a hidden tab; make sure the flag clears anyway
    setTimeout(function () { if (measureQueued) { measureQueued = false; try { measure(); } catch (e) { /* ignore */ } } }, 250);
  }

  window.addEventListener('resize', queueMeasure);
  window.addEventListener('orientationchange', queueMeasure);
  try { if (window.visualViewport) window.visualViewport.addEventListener('resize', queueMeasure); } catch (e) { /* ignore */ }
  try { if (window.ResizeObserver) new ResizeObserver(queueMeasure).observe(stage); } catch (e) { /* ignore */ }

  // ---------------------------------------------------------------- test hooks
  window.__game = {
    state: function () { return state; },
    score: function () { return currentScore(); },
    // extra read-only details for playtests
    debug: function () {
      var next = null;
      for (var i = 0; i < gates.length; i++) if (gates[i].st === 0) { next = { x: gates[i].x, y: gates[i].y, w: gates[i].w }; break; }
      return {
        x: W.x, dist: W.dist, speed: W.speedNow, lives: W.lives, streak: W.streak, mult: multNow(), gates: W.gates, stars: W.stars,
        time: W.time, aim: pathX(W.dist + 110), next: next, scale: view.s, cx: view.cx, visW: view.visW, visH: view.visH,
        muted: audio.muted, running: running, pines: pines.length, items: items.length, hitBy: W.hitBy,
        ahead: items.filter(function (it) { return it.y > W.dist && !it.hit; }).slice(0, 8).map(function (it) { return ({ t: it.t, x: it.x, y: it.y }); }),
        balls: balls.map(function (b) { return ({ x: b.x, y: b.y, live: b.live }); }), tumble: W.tumble, invuln: W.invuln, ice: W.ice, slow: W.slow
      };
    },
    pathAt: function (y) { return pathX(y); }
  };

  // ---------------------------------------------------------------------- boot
  readFont();
  syncSoundButton();
  showBestOnTitle();
  try {
    if (window.matchMedia('(hover: hover) and (pointer: fine)').matches && el.keys) el.keys.hidden = false;
  } catch (e) { /* ignore */ }

  setState('title');
  resetWorld(true);
  measure();
  // let the demo elf settle into the course before the first frame is shown
  for (var i = 0; i < 150; i++) { step(1 / 60); if (i % 10 === 0) ensureWorld(); }
  W.rot = W.rot2 = -Math.atan2(W.vx, 150) * 0.9;
  ensureWorld();
  hudSync(true);
  render();
  syncLoop();

  try {
    if (document.fonts && document.fonts.ready && document.fonts.ready.then) {
      document.fonts.ready.then(function () { readFont(); setFonts(); if (!running) render(); });
    }
    if (document.fonts && document.fonts.load) {
      document.fonts.load('700 20px "Lodge Display"').then(function () { readFont(); setFonts(); if (!running) render(); }, function () {});
    }
  } catch (e) { /* ignore */ }
  window.addEventListener('load', function () { readFont(); setFonts(); queueMeasure(); });
})();
