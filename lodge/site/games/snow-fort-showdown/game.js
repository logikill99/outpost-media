/*
 * Snow Fort Showdown - North Pole Lodge
 * Turn-based snowball lobbing for two players on one device, or one player
 * against the computer. Plain script, no dependencies.
 *
 * World units: the playfield is always 1000 units wide. The view shows the
 * bottom 450 to 900 units of a 900 unit tall world, depending on the shape of
 * the screen, so both forts are on screen on every device.
 */
(function () {
  'use strict';

  /* ------------------------------------------------------------ constants */

  var SLUG = 'snow-fort-showdown';
  var K_BEST = 'npl.best.' + SLUG;
  var K_MUTED = 'npl.muted';
  var K_SETUP = 'npl.' + SLUG + '.setup';
  var K_STREAK = 'npl.' + SLUG + '.streak';

  var W = 1000, WH = 900, COL = 4, NCOL = 251;
  var PAD_Y = 830, PARAPET = 786, FLOOR_Y = 858;
  var HILL_X0 = 290, HILL_X1 = 710;
  var G = 520, VMAX = 806, WINDK = 10, DT = 1 / 120;
  var BALL_R = 9, HIT_R = 34, HITSQ = (HIT_R + BALL_R) * (HIT_R + BALL_R);
  var KID_CY = PARAPET - 42, ORIGIN_Y = PARAPET - 88, KID_TOP = PARAPET - 92;
  var FORT_X = [[16, 264], [736, 984]];
  var KID_X = [[62, 140, 218], [938, 860, 782]];        // index 0 is the rearmost defender
  var MERLON = [[28, 101, 179, 252], [972, 899, 821, 748]];
  var TAU = Math.PI * 2, DEG = Math.PI / 180;
  var TRAIL_MAX = 320, PV_MAX = 24, THINK_T = 0.95;
  var MIN_RATIO = 0.42, MAX_RATIO = 0.8, KS = 1.3;   // KS: the kids are drawn a touch larger than life

  // Each round is a little harder: taller ridge, more wind, shorter aim preview.
  var ROUNDS = [
    { peak: 128, wind: 3, step: 2, prev: 0.62, note: 'A gentle hill and a light breeze.' },
    { peak: 172, wind: 5, step: 3, prev: 0.50, note: 'Taller hill. Breezier, too.' },
    { peak: 212, wind: 8, step: 4, prev: 0.40, note: 'The big ridge. Hold on to your hats.' }
  ];

  // Computer opponent: how far off its first guess is (skew), how well it corrects
  // after a miss (gain), how steady its arm is (pJit, aJit), how badly it misreads
  // the wind (windErr) and how often it simply fluffs a throw (flub). Tuned so that
  // clearing a fort takes it about 14 throws on Gentle, 8 on Fair and 5 on Frosty.
  var LEVELS = [
    { name: 'Gentle', skew0: 0.10, skew1: 0.16, gain: 0.35, pJit: 0.125, aJit: 2.6, windErr: 1.1, flub: 0.55, flubSize: 0.24 },
    { name: 'Fair',   skew0: 0.04, skew1: 0.08, gain: 0.70, pJit: 0.056, aJit: 1.4, windErr: 0.6, flub: 0.28, flubSize: 0.14 },
    { name: 'Frosty', skew0: 0.015, skew1: 0.04, gain: 0.90, pJit: 0.031, aJit: 1.1, windErr: 0.5, flub: 0.1, flubSize: 0.1 }
  ];

  var C_NIGHT = '#0a1626', C_NIGHT2 = '#11243c', C_NIGHT3 = '#1a3352', C_PINE = '#0f4d3a', C_PINEB = '#2a9d6f',
      C_BERRY = '#c41e3a', C_BERRYD = '#8f1329', C_GOLD = '#f2c14e', C_GOLDD = '#c9962a', C_SNOW = '#f8f5ee',
      C_FROST = '#b9c7d8', C_COCOA = '#4a2c1a', C_EMBER = '#f08a3c', C_INK = '#1b2433', C_WOOD = '#8a5a3a',
      C_WHITE = '#ffffff';

  var KID_DEF = [
    [{ name: 'Pip', skin: '#f6d2b0', coat: '#c9962a', hat: 0 }, { name: 'Juno', skin: '#9a623c', coat: '#5f86b0', hat: 2 }, { name: 'Tam', skin: '#e0a877', coat: '#8a5a3a', hat: 1 }],
    [{ name: 'Fern', skin: '#e0a877', coat: '#b9c7d8', hat: 1 }, { name: 'Moss', skin: '#f6d2b0', coat: '#c9962a', hat: 0 }, { name: 'Wren', skin: '#9a623c', coat: '#a8633a', hat: 2 }]
  ];

  var Q_HIT = ['Splat! % waves the white flag.', 'Direct hit! % is out, and grinning.', 'Poof! % surrenders in style.', 'Bullseye! % is on cocoa duty now.'];
  var Q_SHORT = ['Plop. The hill says thanks.', 'Short! The ridge ate that one.', 'Into the hill. A bit more oomph?', 'The hill wins that one.'];
  var Q_NEAR = ['So close! Just short of the fort.', 'Nearly! A touch more power.', 'Close enough to make them flinch.'];
  var Q_WALL = ['Thunk. The wall held.', 'Wall hit! So close to a hat.', 'Clipped the fort. Nobody blinked.'];
  var Q_OWN = ['Oops. That one stayed at home.', 'Careful! That was your own fort.'];
  var Q_OUT = ['Whoosh! That one left the valley.', 'Too far. Somewhere, a pine tree flinched.', 'The wind took that one.'];

  /* -------------------------------------------------------------- helpers */

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function pick(arr) { return arr[(Math.random() * arr.length) | 0]; }
  function smooth(a, b, x) { var t = (x - a) / (b - a); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); }
  function gauss() { var u = 0; while (u === 0) u = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * Math.random()); }
  function mulberry(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function sget(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function sset(k, v) { try { window.localStorage.setItem(k, String(v)); } catch (e) { /* private browsing */ } }
  function el(id) { return document.getElementById(id); }
  function cls(node, name, on) { if (node) { if (on) node.classList.add(name); else node.classList.remove(name); } }
  function setText(node, txt) { if (node && node.textContent !== txt) node.textContent = txt; }

  /* ------------------------------------------------------------------ DOM */

  var main = el('sfs'), stage = el('sfs-stage'), field = el('sfs-field'), panel = el('sfs-panel'), ctl = el('sfs-ctl');
  var cv = el('sfs-canvas');
  if (!main || !stage || !field || !panel || !ctl || !cv || !cv.getContext) return;
  var ctx = cv.getContext('2d');
  if (!ctx) return;

  var elBanner = el('sfs-banner'), elBMain = el('sfs-banner-main'), elBSub = el('sfs-banner-sub');
  var elAng = el('sfs-ang'), elPow = el('sfs-pow'), btnThrow = el('sfs-throw'), btnPause = el('sfs-pause');
  var elPadText = el('sfs-pad-text'), elPull = el('sfs-pull'), elAnchor = el('sfs-anchor'), elKnob = el('sfs-knob');
  var ovTitle = el('sfs-title'), ovPause = el('sfs-paused'), ovOver = el('sfs-over'), elLive = el('sfs-live'), elToast = el('sfs-toast');
  var stepBtns = stage.querySelectorAll('.sfs-step');

  var bgC = document.createElement('canvas'), bgX = bgC.getContext('2d');
  var frC = document.createElement('canvas'), frX = frC.getContext('2d');
  var glowC = document.createElement('canvas');

  var RM = false;
  try {
    var rmq = window.matchMedia('(prefers-reduced-motion: reduce)');
    RM = rmq.matches;
    var rmFn = function () { RM = rmq.matches; };
    if (rmq.addEventListener) rmq.addEventListener('change', rmFn); else if (rmq.addListener) rmq.addListener(rmFn);
  } catch (e) { RM = false; }

  /* ---------------------------------------------------------------- state */

  var gstate = 'title';            // title | playing | paused | over
  var phase = 'idle';              // idle | intro | aim | think | fly | resolve | roundEnd | fadeOut
  var phaseT = 0, time = 0;
  var mode = 1, level = 0;         // players (1 or 2); computer level 0..2
  var round = 0, turn = 0, turnCount = 0, nextSide = 0, roundLoser = 1, matchWinner = -1, celebSide = -1, celebT = 0;
  var wind = 0, windVis = 0, windPulse = 0, windTxt = '0';
  var best = 0, streak = 0;
  var hintDone = false, autoAll = false, speed = 1;
  var fade = 0, fadeDir = 0, shake = 0, shakeOn = false;
  var bgSeed = 20261224, bgDirty = true, frontDirty = true, aimDirty = true;
  var flagX = 500, trees = [{ x: 400, s: 1 }, { x: 560, s: 1.2 }, { x: 620, s: 0.9 }];
  var hmap = new Float32Array(NCOL);
  var lift = [0, 0];                // how far each fort is raised this round (negative y = higher)
  var hitIdx = -1;
  var ball = { x: 0, y: 0, vx: 0, vy: 0, t: 0, n: 0, side: 0, active: false, out: false, outX: 0 };
  var acc = 0;
  var pv = new Float32Array(PV_MAX * 2), pvN = 0;
  var solA = 55, solP = 75, solErr = 0, simX = 0;
  var shownAng = -1, shownPow = -1, aimTxt = '';
  var teams = [mkTeam(0), mkTeam(1)];

  function mkKid(def, x, i) {
    return { name: def.name, skin: def.skin, coat: def.coat, hat: def.hat, x: x, out: false, outT: 0, drop: 0,
      sink: 0, sinkV: 0, sq: 0, hop: 0, hopV: 0, blink: 1 + i * 1.3 + Math.random() * 2, mood: 0, lx: 0, ly: 0, ph: Math.random() * 6 };
  }
  function mkTeam(side) {
    var kids = [], i;
    for (i = 0; i < 3; i++) kids.push(mkKid(KID_DEF[side][i], KID_X[side][i], i));
    return { side: side, dir: side ? -1 : 1, name: side ? 'Pine' : 'Berry', color: side ? C_PINEB : C_BERRY, deep: side ? C_PINE : C_BERRYD,
      light: side ? '#8fe6bf' : '#ff9db0', rib: side ? '#1a7a56' : C_BERRY, kids: kids, wins: 0, hits: 0, human: true, ang: 55, pow: 76,
      trail: new Float32Array(TRAIL_MAX * 2), trailN: 0, hasGhost: false, ghostA: 0, ghostP: 0, hasBall: false, swing: 0, cheerT: 0, winceT: 0,
      ai: { skew: 0, corr: 0, base: 56, target: -1, planA: 55, planP: 75, fromA: 55, fromP: 75 } };
  }

  function standing(side) { var k = teams[side].kids, n = 0, i; for (i = 0; i < 3; i++) if (!k[i].out) n++; return n; }
  function thrower(side) { var k = teams[side].kids, i; for (i = 0; i < 3; i++) if (!k[i].out) return i; return 0; }
  function originX(side) { return teams[side].kids[thrower(side)].x + teams[side].dir * 8; }
  function canAim() { return gstate === 'playing' && phase === 'aim' && teams[turn].human; }

  /* ---------------------------------------------------------------- audio */

  var AC = null, master = null, nbuf = null;
  var muted = sget(K_MUTED) === '1';

  function audioInit() {
    if (AC || muted) return;
    try {
      var Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return;
      AC = new Ctor();
      master = AC.createGain(); master.gain.value = 0.5; master.connect(AC.destination);
      var n = Math.floor(AC.sampleRate * 0.7), d, i;
      nbuf = AC.createBuffer(1, n, AC.sampleRate); d = nbuf.getChannelData(0);
      for (i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    } catch (e) { AC = null; master = null; nbuf = null; }
  }
  function audioKick() {
    audioInit();
    try {
      // iOS reports "interrupted" (not "suspended") after a phone call or a trip to another app
      if (AC && AC.state !== 'running' && AC.state !== 'closed' && AC.resume) {
        var pr = AC.resume();
        if (pr && pr.catch) pr.catch(function () { /* stays quiet until the next tap */ });
      }
    } catch (e) { /* no audio */ }
  }
  function tone(f, dur, vol, type, delay, f2) {
    if (muted || !AC) return;
    try {
      var t = AC.currentTime + (delay || 0), o = AC.createOscillator(), g = AC.createGain();
      o.type = type || 'sine'; o.frequency.setValueAtTime(f, t);
      if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.04);
    } catch (e) { /* no audio */ }
  }
  function hiss(dur, vol, f1, f2, q, delay, kind) {
    if (muted || !AC || !nbuf) return;
    try {
      var t = AC.currentTime + (delay || 0), s = AC.createBufferSource(), fl = AC.createBiquadFilter(), g = AC.createGain();
      s.buffer = nbuf; fl.type = kind || 'bandpass'; fl.Q.value = q || 1;
      fl.frequency.setValueAtTime(f1, t); fl.frequency.exponentialRampToValueAtTime(f2, t + dur);
      g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      s.connect(fl); fl.connect(g); g.connect(master); s.start(t, Math.random() * 0.2, dur + 0.05);
    } catch (e) { /* no audio */ }
  }
  var SFX = {
    tick: function () { tone(900, 0.035, 0.045, 'triangle'); },
    ui: function () { tone(620, 0.06, 0.09, 'triangle'); tone(930, 0.07, 0.06, 'sine', 0.045); },
    toss: function (p) { hiss(0.22, 0.2, 500 + p * 6, 1900 + p * 10, 1.2); tone(300, 0.16, 0.07, 'sine', 0, 640); },
    poof: function () { hiss(0.26, 0.3, 900, 220, 0.7, 0, 'lowpass'); tone(120, 0.16, 0.18, 'sine', 0, 60); },
    thunk: function () { hiss(0.12, 0.2, 500, 160, 0.8, 0, 'lowpass'); tone(170, 0.14, 0.2, 'triangle', 0, 80); },
    hit: function () { hiss(0.3, 0.3, 1400, 300, 0.7, 0, 'lowpass'); tone(700, 0.1, 0.14, 'triangle', 0.02); tone(1050, 0.16, 0.12, 'triangle', 0.1); },
    whoosh: function () { tone(880, 0.4, 0.07, 'sine', 0, 260); },
    turn: function () { tone(540, 0.07, 0.06, 'sine'); hiss(0.3, 0.035, 400, 900, 0.6); },
    round: function () { tone(523, 0.14, 0.12, 'triangle'); tone(659, 0.14, 0.12, 'triangle', 0.12); tone(988, 0.3, 0.12, 'triangle', 0.24); },
    win: function () { tone(523, 0.2, 0.11, 'triangle'); tone(698, 0.2, 0.11, 'triangle', 0.11); tone(784, 0.2, 0.11, 'triangle', 0.22); tone(1047, 0.2, 0.11, 'triangle', 0.33); tone(1319, 0.36, 0.1, 'triangle', 0.44); tone(1568, 0.5, 0.05, 'sine', 0.55); },
    lose: function () { tone(440, 0.22, 0.1, 'triangle'); tone(349, 0.32, 0.1, 'triangle', 0.2); }
  };

  function syncMuteUi() {
    var nodes = main.querySelectorAll('[data-act="mute"]'), i, n;
    for (i = 0; i < nodes.length; i++) {
      n = nodes[i];
      n.setAttribute('aria-pressed', muted ? 'false' : 'true');
      if (n.classList.contains('sfs-icon')) n.setAttribute('aria-label', muted ? 'Sound is off. Turn sound on' : 'Sound is on. Turn sound off');
      else n.textContent = muted ? 'Sound: off' : 'Sound: on';
    }
  }
  function toggleMute() {
    muted = !muted;
    sset(K_MUTED, muted ? '1' : '0');
    syncMuteUi();
    if (!muted) { audioKick(); SFX.ui(); }
  }
  // The mute setting is shared by the whole site: pick up a change made on another page or tab.
  function rereadMute() {
    var m = sget(K_MUTED) === '1';
    if (m !== muted) { muted = m; syncMuteUi(); }
  }

  /* -------------------------------------------------------------- terrain */

  function genTerrain(r) {
    var cfg = ROUNDS[r], peak = cfg.peak + rnd(-10, 22);
    var c1 = 500 + rnd(-60, 60), w1 = rnd(80, 120);
    var c2 = 500 + rnd(-140, 140), w2 = rnd(38, 64), a2 = rnd(0.2, 0.6);
    var c3 = 500 + rnd(-150, 150), w3 = rnd(26, 44), a3 = rnd(0.1, 0.35);
    var ph = rnd(0, 6.28), i, x, v, m = 0, mi = 125, t, tries, ok, j, hi, top = 1e9;
    // Round one is level ground. After that one fort sits on a higher bank, so last round's aim will not do.
    if (r === 0) { lift[0] = 0; lift[1] = 0; }
    else {
      hi = Math.random() < 0.5 ? 0 : 1;
      lift[hi] = -Math.round(r === 1 ? rnd(24, 38) : rnd(36, 54));
      lift[1 - hi] = -Math.round(rnd(0, r === 1 ? 6 : 14));
    }
    for (i = 0; i < NCOL; i++) {
      x = i * COL;
      v = Math.exp(-((x - c1) / w1) * ((x - c1) / w1)) + a2 * Math.exp(-((x - c2) / w2) * ((x - c2) / w2)) +
          a3 * Math.exp(-((x - c3) / w3) * ((x - c3) / w3)) + 0.03 * Math.sin(x * 0.07 + ph) + 0.035;
      v *= smooth(HILL_X0, HILL_X0 + 70, x) * smooth(HILL_X1, HILL_X1 - 70, x);
      hmap[i] = v;
      if (v > m) m = v;
    }
    for (i = 0; i < NCOL; i++) {
      x = i * COL;
      hmap[i] = PAD_Y + lift[0] + (lift[1] - lift[0]) * smooth(HILL_X0 + 20, HILL_X1 - 20, x) - hmap[i] / m * peak;
      if (hmap[i] < top) { top = hmap[i]; mi = i; }
    }
    flagX = mi * COL;
    for (t = 0; t < trees.length; t++) {
      tries = 0;
      do {
        x = rnd(340, 660); ok = Math.abs(x - flagX) > 34;
        for (j = 0; j < t && ok; j++) if (Math.abs(x - trees[j].x) < 36) ok = false;
        tries++;
      } while (!ok && tries < 30);
      trees[t].x = x; trees[t].s = rnd(0.85, 1.3);
    }
    frontDirty = true;
  }

  function groundY(x) {
    if (x <= 0) return hmap[0];
    if (x >= W) return hmap[NCOL - 1];
    var f = x / COL, i = f | 0;
    f -= i;
    return hmap[i] + (hmap[i + 1] - hmap[i]) * f;
  }

  // A ball that lands on the ridge leaves a small dent.
  function dent(x, r, depth) {
    var i0 = Math.max(0, Math.floor((x - r) / COL)), i1 = Math.min(NCOL - 1, Math.ceil((x + r) / COL)), i, cx, t, d, ny;
    for (i = i0; i <= i1; i++) {
      cx = i * COL;
      t = (cx - x) / r;
      if (t <= -1 || t >= 1) continue;
      d = depth * (0.5 + 0.5 * Math.cos(Math.PI * t));
      d *= smooth(HILL_X0 - 14, HILL_X0 + 22, cx) * smooth(HILL_X1 + 14, HILL_X1 - 22, cx);   // the fort pads stay level
      ny = hmap[i] + d;
      if (ny > FLOOR_Y) ny = FLOOR_Y;
      if (ny > hmap[i]) hmap[i] = ny;
    }
    frontDirty = true;
  }

  /* -------------------------------------------------------------- physics */

  // 0 nothing, 1 defender (hitIdx = which), 2 fort wall (hitIdx = whose), 3 snow, 4 left the valley
  function collide(x, y, side, ghost) {
    if (x < -70 || x > W + 70 || y > WH + 40) return 4;
    var kids, i, dx, dy, cy;
    if (!ghost) {
      cy = KID_CY + lift[1 - side];
      if (y > cy - 60) {
        kids = teams[1 - side].kids;
        for (i = 0; i < 3; i++) {
          if (kids[i].out) continue;
          dx = x - kids[i].x; dy = y - cy;
          if (dx * dx + dy * dy < HITSQ) { hitIdx = i; return 1; }
        }
      }
    }
    if (x >= FORT_X[0][0] && x <= FORT_X[0][1]) {
      if (y + BALL_R * 0.6 >= PARAPET + lift[0]) { hitIdx = 0; return 2; }
    } else if (x >= FORT_X[1][0] && x <= FORT_X[1][1]) {
      if (y + BALL_R * 0.6 >= PARAPET + lift[1]) { hitIdx = 1; return 2; }
    }
    if (y + BALL_R * 0.5 >= groundY(x)) return x >= 0 && x <= W ? 3 : 4;   // beyond a fort the snow is out of bounds
    return 0;
  }

  // How far from the target would this throw come down? (No defenders: pure aiming maths.)
  function simScore(side, ox, a, p, w, tx) {
    var d = side ? -1 : 1, an = a * DEG, v = VMAX * p / 100;
    var x = ox, y = ORIGIN_Y + lift[side], ty = KID_CY + lift[1 - side], vx = d * v * Math.cos(an), vy = -v * Math.sin(an), ax = w * WINDK, px, py, i, code, xc;
    for (i = 0; i < 1100; i++) {
      px = x; py = y;
      x += vx * DT + 0.5 * ax * DT * DT; y += vy * DT + 0.5 * G * DT * DT; vx += ax * DT; vy += G * DT;
      if (vy > 0 && py < ty && y >= ty) {
        xc = px + (x - px) * ((ty - py) / (y - py));
        if (d > 0 ? xc > HILL_X1 - 10 : xc < HILL_X0 + 10) return Math.abs(xc - tx);
      }
      code = collide(x, y, side, true);
      if (code) return 2000 + Math.abs(x - tx);
    }
    return 4000;
  }

  var ANG_TRY = [0, 6, -6, 12, 18, -12, 24];
  function solve(side, tIdx, base, w) {
    var ox = originX(side), tx = teams[1 - side].kids[tIdx].x, bestE = 1e9, k, a, p, e, lp, le, p0;
    for (k = 0; k < ANG_TRY.length; k++) {
      a = clamp(base + ANG_TRY[k], 28, 78); le = 1e9; lp = 60;
      for (p = 30; p <= 100; p += 2) { e = simScore(side, ox, a, p, w, tx); if (e < le) { le = e; lp = p; } }
      p0 = lp;
      for (p = p0 - 2; p <= p0 + 2; p += 0.25) { if (p > 100) break; e = simScore(side, ox, a, p, w, tx); if (e < le) { le = e; lp = p; } }
      if (le < bestE) { bestE = le; solA = a; solP = lp; }
      if (bestE < 5) break;
    }
    solErr = bestE;
  }

  // Runs a whole throw with no drawing (used by the automated balance check).
  function flyHeadless(side, a, p) {
    var d = side ? -1 : 1, an = a * DEG, v = VMAX * p / 100;
    var x = originX(side), y = ORIGIN_Y + lift[side], vx = d * v * Math.cos(an), vy = -v * Math.sin(an), ax = wind * WINDK, i, code = 0;
    for (i = 0; i < 1100; i++) {
      x += vx * DT + 0.5 * ax * DT * DT; y += vy * DT + 0.5 * G * DT * DT; vx += ax * DT; vy += G * DT;
      code = collide(x, y, side, false);
      if (code) break;
    }
    simX = x;
    return code || 4;
  }

  function nextWind() {
    var cfg = ROUNDS[round], mx = cfg.wind;
    var d = (1 + ((Math.random() * cfg.step) | 0)) * (Math.random() < 0.5 ? -1 : 1);
    var w = wind + d;
    if (w > mx || w < -mx) w = wind - d;
    w = clamp(w, -mx, mx);
    if (w === wind) w = wind > 0 ? wind - 1 : wind + 1;
    wind = w;
    windTxt = String(Math.abs(wind));
    windPulse = 0.45;
    aimDirty = true;
  }

  /* ------------------------------------------------------ computer player */

  function aiReset(tm) {
    var L = LEVELS[level], ai = tm.ai;
    ai.skew = (Math.random() < 0.5 ? -1 : 1) * rnd(L.skew0, L.skew1);
    ai.corr = 0; ai.base = rnd(50, 62); ai.target = -1;
  }

  // Works out a throw that would land, then spoils it by as much as the level allows.
  function aiPlan(tm) {
    var L = LEVELS[level], ai = tm.ai, en = teams[1 - tm.side], opts = 0, i, n, wEst;
    if (ai.target < 0 || en.kids[ai.target].out) {
      for (i = 0; i < 3; i++) if (!en.kids[i].out) opts++;
      n = (Math.random() * opts) | 0;
      for (i = 0; i < 3; i++) if (!en.kids[i].out) { if (n === 0) { ai.target = i; break; } n--; }
    }
    wEst = wind + gauss() * L.windErr * (0.5 + Math.abs(wind) * 0.3);
    solve(tm.side, ai.target, ai.base, wEst);
    ai.planA = clamp(solA + gauss() * L.aJit, 20, 84);
    ai.planP = clamp(solP * (1 + ai.skew + ai.corr + gauss() * L.pJit + (Math.random() < L.flub ? gauss() * L.flubSize : 0)), 20, 100);
    ai.fromA = tm.ang; ai.fromP = tm.pow;
  }

  // After a miss it does what a person does: too short, throw harder; too long, ease off;
  // smacked into the hill, aim higher.
  function aiObserve(tm, code, x) {
    var L = LEVELS[level], ai = tm.ai, en = teams[1 - tm.side];
    if (code === 1 || ai.target < 0) return;
    var tx = en.kids[ai.target].x, range = Math.abs(tx - originX(tm.side));
    var miss = (x - tx) * tm.dir;      // positive: too far
    if (code === 3 && (tm.dir > 0 ? x < flagX + 30 : x > flagX - 30)) ai.base = Math.min(74, ai.base + 5);
    ai.corr -= L.gain * 0.5 * clamp(miss / range, -0.3, 0.3);
    ai.corr = clamp(ai.corr, -0.25, 0.25);
  }

  /* ------------------------------------------------------------ game flow */

  function resetKids() {
    var s, i, kd;
    for (s = 0; s < 2; s++) {
      teams[s].hits = 0; teams[s].trailN = 0; teams[s].hasGhost = false; teams[s].hasBall = false; teams[s].swing = 0;
      teams[s].cheerT = 0; teams[s].winceT = 0;
      for (i = 0; i < 3; i++) {
        kd = teams[s].kids[i];
        kd.out = false; kd.outT = 0; kd.drop = 0; kd.sink = 0; kd.sinkV = 0; kd.sq = 0; kd.hop = 0; kd.hopV = 0; kd.mood = 0;
      }
    }
  }

  function newMatch() {
    teams[0].wins = teams[1].wins = 0;
    teams[0].human = !autoAll;
    teams[1].human = mode === 2 && !autoAll;
    matchWinner = -1;
    bgSeed = (Math.random() * 1e9) | 0;
    gstate = 'playing';
    startRound(0, 0);
    showOverlay(null);
    try { stage.focus({ preventScroll: true }); } catch (e) { /* older browsers */ }
    startLoop();
  }

  function startRound(r, startSide) {
    var s;
    round = r; nextSide = startSide; turnCount = 0; celebSide = -1;
    genTerrain(r); resetKids();
    wind = 0; windVis = 0; windTxt = '0';
    ball.active = false; pc = 0;
    for (s = 0; s < 2; s++) aiReset(teams[s]);
    if (r === 0) {
      // A friendly starting aim: on a calm first turn it lands on the middle defender.
      for (s = 0; s < 2; s++) {
        solve(s, 1, 55, 0);
        teams[s].ang = Math.round(solA); teams[s].pow = Math.round(solP);
        // ...and it stays on screen as a faint outline to line the first drag up with
        teams[s].ghostA = teams[s].ang; teams[s].ghostP = teams[s].pow; teams[s].hasGhost = true;
      }
    }
    phase = 'intro'; phaseT = 1.5;
    fade = 1; fadeDir = -1;
    bgDirty = frontDirty = aimDirty = true;
    showRibbon('Round ' + (r + 1), -1, 1.45, true);
    setBanner('Round ' + (r + 1), ROUNDS[r].note, -1);
    announce('Round ' + (r + 1) + '. ' + ROUNDS[r].note);
    if (r > 0) SFX.ui();
    updateControls(); updateDials();
  }

  function turnLabel(tm) {
    if (mode === 2) return tm.name + ' team’s throw';
    return tm.human ? 'Your throw' : tm.name + ' is thinking…';
  }
  function windWords() {
    return wind === 0 ? 'No wind.' : 'Wind ' + Math.abs(wind) + (wind > 0 ? ' to the right.' : ' to the left.');
  }

  function beginTurn(side) {
    var tm = teams[side];
    turn = side; turnCount++;
    if (!(round === 0 && turnCount === 1)) { nextWind(); SFX.turn(); }
    tm.hasBall = true; tm.swing = 0; aimDirty = true;
    if (tm.human) {
      phase = 'aim';
      if (!hintDone) setBanner(turnLabel(tm), HINT_TXT, side);
      else setBanner(turnLabel(tm), null, side);
      showRibbon(mode === 2 ? tm.name + '’s throw' : 'Your throw!', side, 1.1, false);
    } else {
      phase = 'think'; phaseT = THINK_T;
      aiPlan(tm);
      setBanner(turnLabel(tm), null, side);
      showRibbon(tm.name + '’s throw', side, 1.1, false);
    }
    announce(turnLabel(tm) + '. ' + windWords());
    updateControls(); updateDials();
  }

  function setAim(tm, a, p) {
    a = clamp(Math.round(a), 5, 88); p = clamp(Math.round(p), 10, 100);
    if (a === tm.ang && p === tm.pow) return false;
    tm.ang = a; tm.pow = p; aimDirty = true;
    updateDials();
    return true;
  }

  function fire() {
    if (!canAim()) return;
    cancelDrag();
    launch();
  }

  function launch() {
    var tm = teams[turn], an = tm.ang * DEG, v = VMAX * tm.pow / 100, kd = tm.kids[thrower(turn)];
    ball.x = originX(turn); ball.y = ORIGIN_Y + lift[turn];
    ball.vx = tm.dir * v * Math.cos(an); ball.vy = -v * Math.sin(an);
    ball.t = 0; ball.n = 0; ball.side = turn; ball.active = true; ball.out = false; acc = 0;
    tm.trailN = 0; tm.ghostA = tm.ang; tm.ghostP = tm.pow; tm.hasGhost = true; tm.hasBall = false; tm.swing = 1;
    kd.sq = 0.7;
    phase = 'fly';
    if (tm.human) { hintDone = true; if (toastT > 20) toastT = 0.01; }
    if (!tm.human) setBanner(tm.name + ' throws!', null, turn);
    SFX.toss(tm.pow);
    updateControls();
  }

  function stepFlight(dt) {
    var ax = wind * WINDK, tm = teams[ball.side], code = 0;
    acc += dt;
    while (acc >= DT && ball.active) {
      acc -= DT;
      ball.x += ball.vx * DT + 0.5 * ax * DT * DT; ball.y += ball.vy * DT + 0.5 * G * DT * DT;
      ball.vx += ax * DT; ball.vy += G * DT; ball.t += DT; ball.n++;
      if ((ball.n & 3) === 0 && tm.trailN < TRAIL_MAX) { tm.trail[tm.trailN * 2] = ball.x; tm.trail[tm.trailN * 2 + 1] = ball.y; tm.trailN++; }
      if (ball.out) {
        // Already out of the valley. Where the picture is wider than the valley, let it finish its arc.
        if (ball.t > 9 || ball.x < XL - 24 || ball.x > XR + 24 || ball.y + BALL_R * 0.5 >= groundY(ball.x)) impact(4);
        continue;
      }
      code = collide(ball.x, ball.y, ball.side, false);
      if (!code && ball.t > 9) code = 4;
      if (code === 4 && ball.t <= 9 && ball.x > XL - 24 && ball.x < XR + 24 && ball.y + BALL_R * 0.5 < groundY(ball.x)) {
        ball.out = true; ball.outX = ball.x;
      } else if (code) impact(code);
    }
  }

  function impact(code) {
    var side = ball.side, tm = teams[side], en = teams[1 - side], x = ball.x, y = ball.y, quip, hit = false, kd, own;
    ball.active = false;
    if (code === 1) {
      kd = en.kids[hitIdx];
      kd.out = true; kd.outT = 0; kd.drop = 0.3; kd.sq = 1;
      tm.hits++; hit = true;
      burst(kd.x, KID_CY + lift[1 - side], 26); sparkles(kd.x, KID_CY - 30 + lift[1 - side], 9); ring(x, y);
      popup('Got ' + kd.name + '!', kd.x, KID_TOP - 22 + lift[1 - side], tm.light);
      shake = 6; tm.cheerT = 1.3; en.winceT = 1.1;
      SFX.hit();
      quip = pick(Q_HIT).replace('%', kd.name);
    } else if (code === 2) {
      own = hitIdx === side;
      burst(x, PARAPET - 2 + lift[hitIdx], 10); ring(x, y); shake = 2;
      popup('Thunk!', clamp(x, 60, W - 60), PARAPET - 60 + lift[hitIdx], C_SNOW);
      SFX.thunk();
      quip = pick(own ? Q_OWN : Q_WALL);
    } else if (code === 3) {
      own = side === 0 ? x < flagX : x > flagX;
      dent(x, 30, 15);
      burst(x, y, 16); chunks(x, y, 5); ring(x, y); shake = 3;
      popup('Poof!', clamp(x, 60, W - 60), y - 26, C_SNOW);
      SFX.poof();
      quip = pick(own ? Q_SHORT : Q_NEAR);
    } else {
      if (y + BALL_R >= groundY(x) && x > XL && x < XR) { burst(x, y, 10); ring(x, y); SFX.poof(); }   // came down in the snow past a fort
      else SFX.whoosh();
      popup('Whoosh!', x, clamp(y - 26, viewTop + 110, 700), C_FROST);
      quip = pick(Q_OUT);
    }
    setBanner(null, quip, side);
    announce(quip);
    if (!tm.human) aiObserve(tm, code, ball.out ? ball.outX : x);
    phase = 'resolve'; phaseT = hit ? 1.3 : 0.85;
    updateControls();
  }

  function afterResolve() {
    if (standing(1 - turn) === 0) roundWon(turn);
    else beginTurn(1 - turn);
  }

  function roundWon(side) {
    var tm = teams[side], txt;
    tm.wins++; roundLoser = 1 - side; celebSide = side; celebT = 0;
    tm.cheerT = 99;
    matchWinner = tm.wins >= 2 ? side : -1;
    phase = 'roundEnd';
    if (matchWinner >= 0) {
      phaseT = 2.3;
      txt = tm.name + ' wins the match!';
      if (mode === 1 && side === 1) SFX.lose(); else SFX.win();
    } else {
      phaseT = 2.5;
      txt = tm.name + ' takes round ' + (round + 1) + '!';
      SFX.round();
    }
    showRibbon(txt, side, phaseT, true);
    setBanner(txt, matchWinner >= 0 ? '' : 'Next up: round ' + (round + 2) + '.', side);
    announce(txt);
    updateControls();
  }

  function endMatch() {
    var w = matchWinner, title, line, streakTxt;
    gstate = 'over'; phase = 'idle';
    if (mode === 1) {
      title = w === 0 ? 'You win!' : 'Pine wins this one';
      line = w === 0 ? 'Berry team takes the match. Pine is asking for a rematch.' : 'The computer takes the match. One more go?';
      if (autoAll) {
        streakTxt = 'Demo match. Nothing was saved.';
      } else if (level >= 1) {
        if (w === 0) {
          streak++;
          if (streak > best) { best = streak; sset(K_BEST, best); streakTxt = 'Win streak: ' + streak + '. A new best!'; }
          else streakTxt = 'Win streak: ' + streak + '. Best: ' + best + '.';
        } else {
          streak = 0;
          streakTxt = 'Win streak: 0. Best: ' + best + '.';
        }
        sset(K_STREAK, streak);
      } else {
        streakTxt = best > 0 ? 'Streaks count against Fair or Frosty. Best: ' + best + '.' : 'Beat Fair or Frosty to start a win streak.';
      }
    } else {
      title = teams[w].name + ' team wins!';
      line = 'Well thrown. The other team makes the cocoa.';
      streakTxt = 'Best win streak against the computer: ' + best + '.';
    }
    setText(el('sfs-h-over'), title);
    setText(el('sfs-over-line'), line);
    setText(el('sfs-over-a'), String(teams[0].wins));
    setText(el('sfs-over-b'), String(teams[1].wins));
    setText(el('sfs-over-streak'), streakTxt);
    setText(el('sfs-best'), String(best));
    showOverlay(ovOver);
    updateControls();
    focusLater(el('sfs-again'));
  }

  function toTitle() {
    gstate = 'title'; phase = 'idle'; ball.active = false; fade = 0; fadeDir = 0; rib.t = rib.life;
    cancelDrag(); hideToast();
    setText(el('sfs-best'), String(best));
    setBanner('Snow Fort Showdown', 'Lob snowballs over the hill.', -1);
    showOverlay(ovTitle);
    updateControls();
    startLoop();
    focusLater(el('sfs-play'));
  }

  function pauseGame() {
    if (gstate !== 'playing') return;
    holdStop();
    cancelDrag();
    gstate = 'paused';
    showOverlay(ovPause);
    stopLoop();
    render();
    focusLater(el('sfs-resume'));
  }
  function resumeGame() {
    if (gstate !== 'paused') return;
    gstate = 'playing';
    showOverlay(null);
    // A resize while paused lays out the controls with aiming disabled.
    aimDirty = true;
    updateControls();
    try { stage.focus({ preventScroll: true }); } catch (e) { /* older browsers */ }
    startLoop();
  }

  /* --------------------------------------------------------------- UI text */

  function showOverlay(which) {
    ovTitle.hidden = which !== ovTitle;
    ovPause.hidden = which !== ovPause;
    ovOver.hidden = which !== ovOver;
    try { stage.inert = !!which; } catch (e) { /* older browsers: the card still covers the controls */ }
    if (which) which.scrollTop = 0;
  }
  function focusLater(node) {
    if (!node) return;
    try { node.focus({ preventScroll: true }); } catch (e) { /* older browsers */ }
  }
  function setBanner(mainTxt, subTxt, side) {
    if (mainTxt !== null) setText(elBMain, mainTxt);
    if (subTxt !== null) { setText(elBSub, subTxt); showToast(subTxt, subTxt === HINT_TXT ? 99 : 3); }
    if (elBanner) elBanner.setAttribute('data-side', side === 0 ? '0' : side === 1 ? '1' : '');
  }
  function announce(txt) { setText(elLive, txt); }

  // Where the control bar has no room for the banner (a phone on its side), the same
  // line of text shows as a caption over the snow at the foot of the playfield.
  var toastT = 0, toastOn = false, HINT_TXT = 'Drag back anywhere, then let go.';
  function showToast(txt, life) {
    if (!elToast) return;
    if (!txt) { hideToast(); return; }
    setText(elToast, txt);
    toastT = life;
    if (!toastOn) { toastOn = true; elToast.classList.add('is-on'); }
  }
  function hideToast() {
    toastT = 0;
    if (toastOn && elToast) { toastOn = false; elToast.classList.remove('is-on'); }
  }

  function updateDials() {
    var tm = teams[turn], a = Math.round(tm.ang), p = Math.round(tm.pow);
    if (a === shownAng && p === shownPow) return;
    shownAng = a; shownPow = p;
    setText(elAng, a + '°'); setText(elPow, String(p));
    aimTxt = a + '°  ·  ' + p;
  }
  function updateControls() {
    var on = canAim(), i;
    if (btnThrow) btnThrow.disabled = !on;
    for (i = 0; i < stepBtns.length; i++) stepBtns[i].disabled = !on;
    cls(stage, 'is-wait', !on);
    cls(stage, 'is-pine', on && turn === 1);   // the little drag picture in the aim pad faces the other way
    if (elPadText) {
      setText(elPadText, on ? (stage.classList.contains('pad-small') ? 'Drag back on the picture, then let go.' : 'Drag anywhere to aim. Let go to throw.') :
        gstate !== 'playing' ? '' :
        phase === 'intro' || phase === 'fadeOut' ? 'Get ready…' :
        phase === 'roundEnd' ? 'Round over!' :
        !teams[turn].human ? teams[turn].name + ' is throwing. Keep your heads down!' :
        'Snowball away!');
    }
  }

  /* ------------------------------------------------------------------- fx */

  var PN = 220, pX = new Float32Array(PN), pY = new Float32Array(PN), pVX = new Float32Array(PN), pVY = new Float32Array(PN),
      pL = new Float32Array(PN), pM = new Float32Array(PN), pS = new Float32Array(PN), pT = new Uint8Array(PN), pc = 0;

  function spawn(x, y, vx, vy, life, size, type) {
    if (pc >= PN) return;
    pX[pc] = x; pY[pc] = y; pVX[pc] = vx; pVY[pc] = vy; pL[pc] = life; pM[pc] = life; pS[pc] = size; pT[pc] = type; pc++;
  }
  function burst(x, y, n) {
    var i, a, sp;
    if (RM) n = n >> 1;
    for (i = 0; i < n; i++) {
      a = rnd(-Math.PI, 0); sp = rnd(50, 250);
      spawn(x + rnd(-8, 8), y + rnd(-6, 4), Math.cos(a) * sp, Math.sin(a) * sp - 30, rnd(0.35, 0.85), rnd(3.5, 8), 0);
    }
  }
  function chunks(x, y, n) {
    var i;
    if (RM) return;
    for (i = 0; i < n; i++) spawn(x + rnd(-6, 6), y - 2, rnd(-150, 150), rnd(-300, -140), rnd(0.5, 0.9), rnd(3, 5), 2);
  }
  function sparkles(x, y, n) {
    var i;
    if (RM) n = 3;
    for (i = 0; i < n; i++) spawn(x + rnd(-24, 24), y + rnd(-16, 16), rnd(-90, 90), rnd(-170, -40), rnd(0.6, 1.1), rnd(4, 7), 1);
  }
  function updParticles(dt) {
    var i, wv = windVis * 4;
    for (i = pc - 1; i >= 0; i--) {
      pL[i] -= dt;
      if (pL[i] <= 0) {
        pc--;
        pX[i] = pX[pc]; pY[i] = pY[pc]; pVX[i] = pVX[pc]; pVY[i] = pVY[pc]; pL[i] = pL[pc]; pM[i] = pM[pc]; pS[i] = pS[pc]; pT[i] = pT[pc];
        continue;
      }
      pVY[i] += (pT[i] === 1 ? 170 : pT[i] === 2 ? 760 : 430) * dt;
      pVX[i] += wv * dt;
      pX[i] += pVX[i] * dt; pY[i] += pVY[i] * dt;
    }
  }
  function drawParticles(c) {
    var i, k, r, minR = 1.3 * PXU;
    c.fillStyle = C_WHITE;
    for (i = 0; i < pc; i++) {
      if (pT[i] === 1) continue;
      k = pL[i] / pM[i]; r = pS[i] * (0.35 + 0.65 * k); if (r < minR) r = minR;
      c.globalAlpha = k > 0.5 ? 0.95 : k * 1.9;
      c.beginPath(); c.arc(pX[i], pY[i], r, 0, TAU); c.fill();
    }
    c.fillStyle = C_GOLD;
    for (i = 0; i < pc; i++) {
      if (pT[i] !== 1) continue;
      k = pL[i] / pM[i]; r = pS[i] * (0.5 + 0.5 * Math.abs(Math.sin(k * 9 + i))); if (r < minR * 1.4) r = minR * 1.4;
      c.globalAlpha = k > 0.4 ? 1 : k * 2.5;
      c.fillRect(pX[i] - r, pY[i] - r * 0.22, r * 2, r * 0.44);
      c.fillRect(pX[i] - r * 0.22, pY[i] - r, r * 0.44, r * 2);
    }
    c.globalAlpha = 1;
  }

  // Slow background snowfall that leans with the wind.
  var FN = 42, fX = new Float32Array(FN), fY = new Float32Array(FN), fS = new Float32Array(FN), fV = new Float32Array(FN), fP = new Float32Array(FN);
  function resetFlakes() {
    var i;
    for (i = 0; i < FN; i++) { fX[i] = rnd(XL, XR); fY[i] = viewTop + Math.random() * viewH; fS[i] = rnd(1.4, 3.2); fV[i] = rnd(16, 40); fP[i] = Math.random() * 6; }
  }
  function updFlakes(dt) {
    var i;
    if (RM) return;
    for (i = 0; i < FN; i++) {
      fY[i] += fV[i] * dt;
      fX[i] += (windVis * 9 + Math.sin(time * 0.9 + fP[i]) * 7) * dt;
      if (fY[i] > WH + 6) { fY[i] = viewTop - 6; fX[i] = rnd(XL, XR); }
      if (fX[i] < XL - 8) fX[i] += XR - XL + 16; else if (fX[i] > XR + 8) fX[i] -= XR - XL + 16;
    }
  }
  function drawFlakes(c) {
    var i, r, minR = 0.8 * PXU;
    if (RM) return;
    c.fillStyle = C_WHITE; c.globalAlpha = 0.5;
    c.beginPath();
    for (i = 0; i < FN; i++) { r = fS[i] < minR ? minR : fS[i]; c.moveTo(fX[i] + r, fY[i]); c.arc(fX[i], fY[i], r, 0, TAU); }
    c.fill();
    c.globalAlpha = 1;
  }

  var pops = [], popI = 0, rings = [], ringI = 0;
  (function () {
    var i;
    for (i = 0; i < 6; i++) pops.push({ txt: '', x: 0, y: 0, t: 9, life: 1, col: C_SNOW });
    for (i = 0; i < 4; i++) rings.push({ x: 0, y: 0, t: 9 });
  })();
  function popup(txt, x, y, col) {
    var p = pops[popI];
    popI = (popI + 1) % pops.length;
    p.txt = txt; p.x = x; p.y = y; p.t = 0; p.life = 1.25; p.col = col || C_SNOW;
  }
  function ring(x, y) {
    var r = rings[ringI];
    ringI = (ringI + 1) % rings.length;
    r.x = x; r.y = y; r.t = 0;
  }
  var rib = { txt: '', side: -1, t: 9, life: 1, big: false, w: -1 };
  function showRibbon(txt, side, life, big) { rib.txt = txt; rib.side = side; rib.t = 0; rib.life = life; rib.big = big; rib.w = -1; }

  function celebrate(dt) {
    var x0, x1;
    if (celebSide < 0 || RM) return;
    celebT -= dt;
    if (celebT > 0) return;
    celebT = 0.1;
    x0 = FORT_X[celebSide][0]; x1 = FORT_X[celebSide][1];
    spawn(rnd(x0, x1), PARAPET + lift[celebSide] - rnd(90, 190), rnd(-40, 40), rnd(-60, 10), rnd(0.7, 1.2), rnd(4, 7), 1);
  }

  /* --------------------------------------------------------- kid animation */

  function updKids(dt) {
    var s, i, tm, kd, target, a, dx, dy, n, tx, ty, m, k = Math.min(1, dt * 9);
    for (s = 0; s < 2; s++) {
      tm = teams[s];
      if (tm.cheerT > 0) tm.cheerT -= dt;
      if (tm.winceT > 0) tm.winceT -= dt;
      if (tm.swing > 0) { tm.swing -= dt * 3.4; if (tm.swing < 0) tm.swing = 0; }
      for (i = 0; i < 3; i++) {
        kd = tm.kids[i];
        // Out: duck right down behind the wall, then pop back up to peek with a white flag.
        target = kd.out ? (kd.drop > 0 ? 76 : 24) : 0;
        if (kd.drop > 0) kd.drop -= dt;
        a = (target - kd.sink) * 240 - kd.sinkV * 16;
        kd.sinkV += a * dt; kd.sink += kd.sinkV * dt;
        if (kd.out) kd.outT += dt;
        if (kd.sq > 0.002) kd.sq *= Math.max(0, 1 - dt * 7); else kd.sq = 0;
        if (kd.hop > 0 || kd.hopV !== 0) {
          kd.hopV -= 900 * dt; kd.hop += kd.hopV * dt;
          if (kd.hop <= 0) { kd.hop = 0; kd.hopV = 0; kd.sq = 0.35; }
        } else if (!kd.out && tm.cheerT > 0 && !RM && Math.random() < dt * 5) {
          kd.hopV = rnd(90, 135);
        }
        kd.blink -= dt;
        if (kd.blink < -0.13) kd.blink = 1.8 + Math.random() * 4;
        // Eyes follow the snowball.
        if (ball.active) {
          dx = ball.x - kd.x; dy = ball.y - (PARAPET - 50 + lift[s]); n = Math.sqrt(dx * dx + dy * dy) || 1;
          tx = dx / n * 2.4; ty = dy / n * 1.9;
        } else { tx = tm.dir * 1.3; ty = 0; }
        kd.lx += (tx - kd.lx) * k; kd.ly += (ty - kd.ly) * k;
        if (kd.out) m = 3;
        else if (tm.cheerT > 0) m = 2;
        else if (tm.winceT > 0) m = 4;
        else if (ball.active && ball.side !== s && ball.vy > 0 && Math.abs(ball.x - kd.x) < 200) m = 1;
        else m = 0;
        kd.mood = m;
      }
    }
  }

  /* ---------------------------------------------------------------- canvas */

  var cssW = 0, cssH = 0, dpr = 1, KD = 1, S = 1, PXU = 1, viewTop = 0, viewH = WH, HU = 1, maxDrag = 150;
  // On a screen wider than the valley the picture carries on past both forts:
  // OX is where world x = 0 sits (CSS px), XL and XR are the world x of the picture's edges.
  var OX = 0, XL = 0, XR = W, EXT_MAX = 700;
  var FB = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
  var FD = '"Lodge Display", "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif';
  var F_HUD = '', F_SM = '', F_POP = '', F_RIB = '', F_BIG = '';

  function setWorld(c) { c.setTransform(KD, 0, 0, KD, OX * dpr, -viewTop * KD); }
  function circ(c, x, y, r) { c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); }
  function rr(c, x, y, w, h, r) {
    if (r > w / 2) r = w / 2;
    if (r > h / 2) r = h / 2;
    c.beginPath();
    c.moveTo(x + r, y); c.lineTo(x + w - r, y); c.arc(x + w - r, y + r, r, -Math.PI / 2, 0);
    c.lineTo(x + w, y + h - r); c.arc(x + w - r, y + h - r, r, 0, Math.PI / 2);
    c.lineTo(x + r, y + h); c.arc(x + r, y + h - r, r, Math.PI / 2, Math.PI);
    c.lineTo(x, y + r); c.arc(x + r, y + r, r, Math.PI, Math.PI * 1.5);
    c.closePath();
  }

  function refreshFonts() {
    try {
      var v = window.getComputedStyle(document.body).getPropertyValue('--f-display');
      v = v ? v.trim() : '';
      if (v) { ctx.font = '700 20px ' + v; if (String(ctx.font).indexOf('20px') >= 0) FD = v; }
    } catch (e) { /* keep the fallback stack */ }
    F_HUD = '700 ' + Math.max(12, Math.round(14 * HU)) + 'px ' + FB;
    F_SM = '700 ' + Math.max(11, Math.round(11.5 * HU)) + 'px ' + FB;
    F_POP = '700 ' + Math.max(16, Math.round(23 * HU)) + 'px ' + FD;
    F_RIB = '700 ' + Math.max(17, Math.round(22 * HU)) + 'px ' + FD;
    F_BIG = '700 ' + Math.max(24, Math.round(38 * HU)) + 'px ' + FD;
    rib.w = -1;
  }

  /* Static layer 1: sky, moon, far hills. Redrawn only when the canvas changes size. */
  function renderBg() {
    var c = bgX, w = bgC.width, h = bgC.height, R = mulberry(bgSeed), g, i, x, y, r, top, hh, a, s1, s2, s3, mx, my, tx, ty, th;
    c.setTransform(1, 0, 0, 1, 0, 0);
    g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#050b17'); g.addColorStop(0.55, C_NIGHT); g.addColorStop(1, '#1b3556');
    c.fillStyle = g; c.fillRect(0, 0, w, h);
    setWorld(c);

    // A band of northern lights
    s1 = R() * 6; s2 = R() * 6; s3 = R() * 6;
    for (x = Math.floor(XL / 6) * 6 - 6; x < XR + 8; x += 6) {
      top = viewTop + viewH * 0.1 + Math.sin(x * 0.008 + s1) * viewH * 0.05 + Math.sin(x * 0.021 + s2) * viewH * 0.02;
      hh = viewH * (0.2 + 0.07 * Math.sin(x * 0.013 + s3));
      a = 0.11 + 0.07 * Math.sin(x * 0.017 + s2);
      g = c.createLinearGradient(0, top, 0, top + hh);
      g.addColorStop(0, 'rgba(42,157,111,0)'); g.addColorStop(0.4, 'rgba(42,157,111,' + a.toFixed(3) + ')'); g.addColorStop(1, 'rgba(42,157,111,0)');
      c.fillStyle = g; c.fillRect(x, top, 6.6, hh);
    }

    // Stars
    // (stars, peaks and woods are laid out over a fixed span wider than any screen, so the
    //  picture inside the valley stays the same whatever the shape of the screen)
    for (i = 0; i < 288; i++) {
      x = -EXT_MAX + R() * (W + EXT_MAX * 2); y = viewTop + R() * (700 - viewTop); r = Math.max(0.55 * PXU, 0.6 + R() * 1.6);
      c.globalAlpha = 0.35 + R() * 0.65; c.fillStyle = R() < 0.15 ? C_GOLD : C_SNOW;
      circ(c, x, y, r);
      if (R() < 0.07) { c.fillRect(x - r * 3.2, y - r * 0.3, r * 6.4, r * 0.6); c.fillRect(x - r * 0.3, y - r * 3.2, r * 0.6, r * 6.4); }
    }
    c.globalAlpha = 1;

    // Moon with a soft halo
    mx = 690; my = viewTop + Math.max(72, viewH * 0.2);
    g = c.createRadialGradient(mx, my, 26, mx, my, 150);
    g.addColorStop(0, 'rgba(242,193,78,.26)'); g.addColorStop(0.4, 'rgba(242,193,78,.08)'); g.addColorStop(1, 'rgba(242,193,78,0)');
    c.fillStyle = g; c.fillRect(mx - 150, my - 150, 300, 300);
    c.fillStyle = '#fbf3d5'; circ(c, mx, my, 30);
    c.fillStyle = '#eadfb6'; circ(c, mx - 9, my - 8, 6); circ(c, mx + 10, my + 6, 8); circ(c, mx - 4, my + 14, 3.5); circ(c, mx + 12, my - 14, 3);

    // Far mountains
    c.fillStyle = '#0d1f36';
    c.beginPath(); x = -EXT_MAX - 10; c.moveTo(x, WH + 5);
    while (x < W + EXT_MAX + 80) { y = 588 + R() * 70; c.lineTo(x, y + 60 + R() * 30); x += 34 + R() * 44; c.lineTo(x, y); x += 34 + R() * 44; }
    c.lineTo(x, WH + 5); c.closePath(); c.fill();
    if (XL < -EXT_MAX || XR > W + EXT_MAX) c.fillRect(XL, 690, XR - XL, WH - 690);   // an extremely wide window: no gaps

    // Nearer rolling hills with a pine wood and a cabin
    s1 = R() * 6; s2 = R() * 6;
    c.fillStyle = '#132a46';
    x = Math.floor(XL / 10) * 10 - 10;
    c.beginPath(); c.moveTo(x, WH + 5);
    for (; x <= XR + 10; x += 10) c.lineTo(x, 716 + Math.sin(x * 0.011 + s1) * 20 + Math.sin(x * 0.027 + s2) * 8);
    c.lineTo(x, WH + 5); c.closePath(); c.fill();
    c.fillStyle = '#0b2035';
    for (i = 0; i < 82; i++) {
      tx = -EXT_MAX + R() * (W + EXT_MAX * 2); ty = 718 + Math.sin(tx * 0.011 + s1) * 20 + Math.sin(tx * 0.027 + s2) * 8; th = 16 + R() * 16;
      if (Math.abs(tx - 300) < 26) continue;
      c.beginPath(); c.moveTo(tx - th * 0.36, ty + 2); c.lineTo(tx + th * 0.36, ty + 2); c.lineTo(tx, ty - th); c.closePath(); c.fill();
    }
    tx = 300; ty = 716 + Math.sin(tx * 0.011 + s1) * 20 + Math.sin(tx * 0.027 + s2) * 8 + 2;
    g = c.createRadialGradient(tx, ty - 8, 2, tx, ty - 8, 44);
    g.addColorStop(0, 'rgba(240,138,60,.38)'); g.addColorStop(1, 'rgba(240,138,60,0)');
    c.fillStyle = g; c.fillRect(tx - 44, ty - 52, 88, 88);
    c.fillStyle = '#2a1a12'; c.fillRect(tx - 14, ty - 14, 28, 14);
    c.fillStyle = '#e9eef5'; c.beginPath(); c.moveTo(tx - 18, ty - 13); c.lineTo(tx, ty - 28); c.lineTo(tx + 18, ty - 13); c.closePath(); c.fill();
    c.fillStyle = '#2a1a12'; c.fillRect(tx + 6, ty - 28, 5, 9);
    c.fillStyle = C_GOLD; c.fillRect(tx - 9, ty - 10, 6, 6); c.fillRect(tx + 3, ty - 10, 6, 6);
    c.strokeStyle = 'rgba(185,199,216,.35)'; c.lineWidth = Math.max(2, 1.2 * PXU); c.lineCap = 'round';
    c.beginPath(); c.moveTo(tx + 8.5, ty - 31); c.bezierCurveTo(tx + 4, ty - 42, tx + 16, ty - 46, tx + 10, ty - 58); c.stroke();

    // Ground haze
    g = c.createLinearGradient(0, 700, 0, WH);
    g.addColorStop(0, 'rgba(40,74,116,0)'); g.addColorStop(1, 'rgba(40,74,116,.5)');
    c.fillStyle = g; c.fillRect(XL - 2, 700, XR - XL + 4, WH - 700);
  }

  function drawPine(c, x, y, s) {
    var i, w, ty;
    c.fillStyle = C_COCOA; c.fillRect(x - 2.4 * s, y - 9 * s, 4.8 * s, 12 * s);
    for (i = 0; i < 3; i++) {
      w = (14 - i * 3.4) * s; ty = y - (7 + i * 9.5) * s;
      c.fillStyle = i === 1 ? '#17694c' : '#1f8460';
      c.beginPath(); c.moveTo(x - w, ty); c.lineTo(x + w, ty); c.lineTo(x, ty - 15 * s); c.closePath(); c.fill();
      c.fillStyle = '#eef4fa';
      c.beginPath(); c.moveTo(x - w * 0.42, ty - 8.6 * s); c.lineTo(x + w * 0.42, ty - 8.6 * s); c.lineTo(x, ty - 15 * s); c.closePath(); c.fill();
    }
  }

  function drawFort(c, side) {
    var x0 = FORT_X[side][0], x1 = FORT_X[side][1], w = x1 - x0, i, g, row, bx, px, lx, ly;
    c.save();
    c.translate(0, lift[side]);
    c.fillStyle = '#f4f8fc';
    c.beginPath(); c.ellipse(x0 + w / 2, PAD_Y + 3, w / 2 + 18, 9, 0, 0, TAU); c.fill();
    g = c.createLinearGradient(0, PARAPET - 14, 0, PAD_Y + 8);
    g.addColorStop(0, C_WHITE); g.addColorStop(1, '#bfd0e4');
    c.fillStyle = g;
    rr(c, x0, PARAPET, w, PAD_Y - PARAPET + 8, 7); c.fill();
    for (i = 0; i < 4; i++) { rr(c, MERLON[side][i] - 12, PARAPET - 13, 24, 22, 5); c.fill(); }
    c.strokeStyle = 'rgba(88,120,164,.42)'; c.lineWidth = Math.max(1.2, 0.9 * PXU); c.lineCap = 'round';
    c.beginPath();
    for (row = 1; row <= 2; row++) { c.moveTo(x0 + 5, PARAPET + row * 15); c.lineTo(x1 - 5, PARAPET + row * 15); }
    for (row = 0; row < 3; row++) {
      for (bx = x0 + (row % 2 ? 20 : 36); bx < x1 - 8; bx += 32) { c.moveTo(bx, PARAPET + row * 15 + (row ? 1 : 4)); c.lineTo(bx, PARAPET + (row + 1) * 15 - 1); }
    }
    c.stroke();
    c.strokeStyle = 'rgba(88,120,164,.3)';
    c.beginPath(); c.moveTo(x0 + 4, PARAPET + 2.5); c.lineTo(x1 - 4, PARAPET + 2.5); c.stroke();
    // flag pole on the outer tower
    px = side ? x1 - 9 : x0 + 9;
    c.strokeStyle = C_WOOD; c.lineWidth = Math.max(2.6, 1.4 * PXU);
    c.beginPath(); c.moveTo(px, PARAPET - 12); c.lineTo(px, PARAPET - 90); c.stroke();
    c.fillStyle = C_GOLD; circ(c, px, PARAPET - 91, Math.max(3, 1.6 * PXU));
    // lantern on the inner tower
    lx = side ? x0 + 12 : x1 - 12; ly = PARAPET - 13;
    c.fillStyle = C_COCOA; c.fillRect(lx - 6, ly - 3, 12, 3.5); c.fillRect(lx - 5.5, ly - 18, 11, 3.5);
    c.fillStyle = C_GOLD; c.fillRect(lx - 4.5, ly - 15, 9, 12.5);
    c.fillStyle = C_EMBER; c.fillRect(lx - 1.8, ly - 11.5, 3.6, 7);
    c.strokeStyle = C_COCOA; c.lineWidth = Math.max(1.4, 0.9 * PXU);
    c.beginPath(); c.arc(lx, ly - 18, 4, Math.PI, 0); c.stroke();
    c.restore();
  }

  /* Static layer 2: the ridge, its trees and the two forts. Redrawn after every dent. */
  function renderFront() {
    var c = frX, i, g, R = mulberry(bgSeed ^ 0x5f3759), x, y;
    var xl = XL - 8, xr = XR + 8, yl = hmap[0], yr = hmap[NCOL - 1];
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, frC.width, frC.height);
    setWorld(c);
    for (i = 0; i < trees.length; i++) drawPine(c, trees[i].x, groundY(trees[i].x) + 4, trees[i].s);
    // a few more pines out on the flats, where the screen is wider than the valley
    for (i = 0; i < 8; i++) {
      x = 52 + i * 88 + R() * 40; y = 0.9 + R() * 0.5;
      if (-x > XL - 30) drawPine(c, -x, yl + 4, y);
      x = 60 + i * 88 + R() * 40; y = 0.9 + R() * 0.5;
      if (W + x < XR + 30) drawPine(c, W + x, yr + 4, y);
    }
    // the snowy ground carries on past both forts at the same height
    c.beginPath(); c.moveTo(xl, yl);
    for (i = 0; i < NCOL; i++) c.lineTo(i * COL, hmap[i]);
    c.lineTo(xr, yr); c.lineTo(xr, WH + 6); c.lineTo(xl, WH + 6); c.closePath();
    g = c.createLinearGradient(0, 560, 0, WH);
    g.addColorStop(0, C_WHITE); g.addColorStop(0.5, '#e3ecf6'); g.addColorStop(1, '#9db5d3');
    c.fillStyle = g; c.fill();
    // soft shade just under the crest, then a bright rim
    c.lineJoin = 'round'; c.lineCap = 'round';
    c.strokeStyle = 'rgba(126,158,198,.28)'; c.lineWidth = 7;
    c.beginPath(); c.moveTo(xl, yl + 9);
    for (i = 0; i < NCOL; i++) c.lineTo(i * COL, hmap[i] + 9);
    c.lineTo(xr, yr + 9);
    c.stroke();
    c.strokeStyle = C_WHITE; c.lineWidth = Math.max(3, 1.5 * PXU);
    c.beginPath(); c.moveTo(xl, yl + 1);
    for (i = 0; i < NCOL; i++) c.lineTo(i * COL, hmap[i] + 1);
    c.lineTo(xr, yr + 1);
    c.stroke();
    // sparkle in the snow
    c.fillStyle = C_WHITE;
    for (i = 0; i < 46; i++) {
      x = HILL_X0 - 20 + R() * (HILL_X1 - HILL_X0 + 40); y = groundY(x) + 14 + R() * 46;
      if (y > WH - 6) continue;
      c.globalAlpha = 0.5 + R() * 0.4;
      circ(c, x, y, Math.max(0.7 * PXU, 1 + R() * 1.2));
    }
    c.globalAlpha = 1;
    drawFort(c, 0); drawFort(c, 1);
  }

  function renderGlow() {
    var c = glowC.getContext('2d'), g;
    glowC.width = glowC.height = 64;
    if (!c) return;
    g = c.createRadialGradient(32, 32, 2, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,214,140,.75)'); g.addColorStop(0.35, 'rgba(240,138,60,.3)'); g.addColorStop(1, 'rgba(240,138,60,0)');
    c.fillStyle = g; c.fillRect(0, 0, 64, 64);
  }

  /* ---------------------------------------------------------- the snow kids */

  function drawHat(c, tm, kd, hx, hy, wv, wl) {
    var f = tm.dir, top = hy - 4;
    c.fillStyle = tm.color;
    if (kd.hat === 2) {
      // long stocking cap, tail streaming behind
      c.beginPath(); c.moveTo(hx + f * 12, top - 12);
      c.quadraticCurveTo(hx - f * 6, top - 36, hx - f * 30 + wl * 0.6, top - 24 + wv);
      c.quadraticCurveTo(hx - f * 16, top - 16, hx - f * 16, top - 6);
      c.closePath(); c.fill();
    }
    c.beginPath(); c.arc(hx, top, 18.6, Math.PI, 0); c.closePath(); c.fill();
    if (kd.hat === 0) {
      c.fillStyle = tm.deep; c.fillRect(hx - 13, top - 14, 26, 3.4);
      c.fillStyle = C_SNOW; rr(c, hx - 20, top - 5, 40, 9, 4.5); c.fill();
      circ(c, hx, top - 21.5, 6.5);
    } else if (kd.hat === 1) {
      c.fillStyle = tm.deep; rr(c, hx - 22, top - 5, 9.5, 21, 4.5); c.fill(); rr(c, hx + 12.5, top - 5, 9.5, 21, 4.5); c.fill();
      c.fillStyle = C_GOLD; rr(c, hx - 19.5, top - 6, 39, 8.5, 4); c.fill();
      circ(c, hx, top - 19.5, 4.6);
    } else {
      c.fillStyle = C_SNOW; rr(c, hx - 20, top - 5, 40, 9, 4.5); c.fill();
      circ(c, hx - f * 31 + wl * 0.6, top - 23 + wv, 5.6);
    }
    if (kd.out) {
      // a dollop of snow where the snowball landed
      c.fillStyle = C_WHITE;
      circ(c, hx - 8, top - 15, 8); circ(c, hx + 8, top - 16, 7); circ(c, hx, top - 21, 9.5);
    }
  }

  function drawKid(c, tm, kd, isThrower) {
    var f = tm.dir, bob = RM ? 0 : Math.sin(time * 2.1 + kd.ph) * 1.1, lean = 0, s = kd.sq;
    var wv = RM ? 0 : Math.sin(time * 5.2 + kd.ph) * 2.4, wl = clamp(windVis * 1.6, -9, 9);
    var hx = f * 1.5, hy = -38, ex = hx + f * 4, ey = hy + 1, mood = kd.mood, er;
    if (kd.sink > 68) return;
    if (isThrower) {
      if (tm.swing > 0) lean = f * tm.swing * 0.16;
      else if (phase === 'aim' || phase === 'think') lean = -f * (tm.pow / 100) * 0.09;
    }
    c.save();
    c.translate(kd.x, PARAPET + lift[tm.side]);
    c.scale(KS, KS);
    c.translate(0, kd.sink - kd.hop + bob);
    if (lean) c.rotate(lean);
    if (s > 0.01) c.scale(1 + s * 0.16, 1 - s * 0.2);

    c.fillStyle = kd.coat;
    c.beginPath(); c.ellipse(0, 8, 26, 26, 0, 0, TAU); c.fill();
    // scarf: tail first, then the band
    c.fillStyle = tm.deep;
    c.beginPath(); c.moveTo(-f * 7, -23); c.lineTo(-f * 24 + wl, -18 + wv); c.lineTo(-f * 23 + wl, -8 + wv); c.lineTo(-f * 7, -13); c.closePath(); c.fill();
    c.fillStyle = tm.color; rr(c, -15.5, -24, 31, 11, 5.5); c.fill();
    // head
    c.fillStyle = kd.skin; circ(c, hx, hy, 18);
    // cheeks
    c.fillStyle = C_BERRY; c.globalAlpha = mood === 3 ? 0.5 : 0.3;
    circ(c, ex - 11.5, ey + 6.5, 3.7); circ(c, ex + 11.5, ey + 6.5, 3.7);
    c.globalAlpha = 1;
    // eyes
    c.fillStyle = C_INK; c.strokeStyle = C_INK; c.lineWidth = 2.1; c.lineCap = 'round';
    if (mood === 2 || mood === 3) {
      c.beginPath(); c.arc(ex - 6.5, ey + 1.5, 3.1, Math.PI * 1.12, Math.PI * 1.88); c.stroke();
      c.beginPath(); c.arc(ex + 6.5, ey + 1.5, 3.1, Math.PI * 1.12, Math.PI * 1.88); c.stroke();
    } else if (kd.blink < 0 || mood === 4) {
      c.fillRect(ex - 9.2, ey - 0.9, 5.6, 1.9); c.fillRect(ex + 3.6, ey - 0.9, 5.6, 1.9);
    } else {
      er = mood === 1 ? 3.1 : 2.5;
      circ(c, ex - 6.5 + kd.lx, ey + kd.ly, er); circ(c, ex + 6.5 + kd.lx, ey + kd.ly, er);
    }
    // mouth
    if (mood === 1) { c.beginPath(); c.ellipse(ex, ey + 9.5, 2.7, 3.3, 0, 0, TAU); c.fill(); }
    else if (mood === 2) { c.beginPath(); c.arc(ex, ey + 6.5, 5.2, 0, Math.PI); c.closePath(); c.fill(); }
    else if (mood === 4) { c.fillRect(ex - 3.2, ey + 8, 6.4, 1.8); }
    else { c.beginPath(); c.arc(ex, ey + 5.5, 4.6, Math.PI * 0.16, Math.PI * 0.84); c.stroke(); }
    drawHat(c, tm, kd, hx, hy, wv, wl);
    c.restore();
  }

  // A mitten gripping the top of the wall; the thumb points at the kid's middle.
  function mitten(c, x, y, inner) {
    c.beginPath(); c.ellipse(x, y, 5.4, 6.2, 0, 0, TAU); c.fill();
    c.beginPath(); c.arc(x + inner * 4.4, y - 2.6, 2.7, 0, TAU); c.fill();
  }

  // Mittens, the throwing arm and the white flag sit in front of the wall.
  function drawKidFront(c, tm, kd, isThrower) {
    var f = tm.dir, bob = RM ? 0 : Math.sin(time * 2.1 + kd.ph) * 1.1, yb = kd.sink - kd.hop + bob;
    var sway, fl, p, k, rx, ry, hxp, hyp, aimOn;
    if (kd.out && kd.sink > 48) return;
    c.save();
    c.translate(kd.x, PARAPET + lift[tm.side]);
    c.scale(KS, KS);
    if (kd.out) {
      sway = RM ? 0.12 : Math.sin(time * 7 + kd.ph) * 0.3;
      fl = RM ? 0 : Math.sin(time * 11 + kd.ph) * 1.6;
      c.save();
      c.translate(-f * 16, -1 + (kd.sink - 24));
      c.rotate(sway - f * 0.1);
      c.strokeStyle = C_WOOD; c.lineWidth = Math.max(2.4, 1.2 * PXU); c.lineCap = 'round';
      c.beginPath(); c.moveTo(0, 0); c.lineTo(0, -46); c.stroke();
      c.fillStyle = C_WHITE; c.strokeStyle = 'rgba(96,128,170,.7)'; c.lineWidth = Math.max(1, 0.7 * PXU);
      c.beginPath(); c.moveTo(0, -46); c.lineTo(-f * 19, -44 + fl); c.lineTo(-f * 18, -32 + fl); c.lineTo(0, -33); c.closePath(); c.fill(); c.stroke();
      c.fillStyle = tm.deep; mitten(c, 0, 1, f);
      c.restore();
      c.fillStyle = tm.deep; mitten(c, f * 13, -1, -f);
      c.restore();
      return;
    }
    c.fillStyle = tm.deep;
    if (!isThrower) {
      mitten(c, -13, -1, 1); mitten(c, 13, -1, -1);
      c.restore();
      return;
    }
    mitten(c, f * 13, -1, -f);
    aimOn = phase === 'aim' || phase === 'think';
    p = aimOn ? tm.pow / 100 : 0; k = tm.swing;
    rx = -f * (19 + 8 * p); ry = yb - 50 + 9 * p;
    hxp = lerp(rx, f * 24, k); hyp = lerp(ry, yb - 48, k) - Math.sin(k * Math.PI) * 14;
    c.strokeStyle = kd.coat; c.lineWidth = 9; c.lineCap = 'round';
    c.beginPath(); c.moveTo(-f * 12, yb - 12); c.lineTo(hxp, hyp); c.stroke();
    c.fillStyle = tm.deep; circ(c, hxp, hyp, 6.6);
    if (tm.hasBall) {
      c.fillStyle = '#d5e2f0'; circ(c, hxp - f, hyp - 11, 8.2);
      c.fillStyle = C_WHITE; circ(c, hxp - f - 1.4, hyp - 12.4, 6.4);
    }
    c.restore();
  }

  function drawPennant(c, x, y, h, base, color) {
    var mag = Math.abs(windVis), dir = windVis < 0 ? -1 : 1, len = base + mag * 4.2, droop = Math.max(0, 1 - mag / 2.2), i, t, px, cy, hh;
    c.fillStyle = color;
    c.beginPath(); c.moveTo(x, y);
    for (i = 1; i <= 4; i++) {
      t = i / 4;
      px = x + dir * len * t * (1 - droop * 0.72);
      cy = y + h / 2 + droop * len * 0.75 * t + (RM ? 0 : Math.sin(time * (3.2 + mag) - i * 1.3) * (1 + mag * 0.35) * t);
      hh = h / 2 * (1 - t * 0.82);
      c.lineTo(px, cy - hh);
    }
    for (i = 4; i >= 1; i--) {
      t = i / 4;
      px = x + dir * len * t * (1 - droop * 0.72);
      cy = y + h / 2 + droop * len * 0.75 * t + (RM ? 0 : Math.sin(time * (3.2 + mag) - i * 1.3) * (1 + mag * 0.35) * t);
      hh = h / 2 * (1 - t * 0.82);
      c.lineTo(px, cy + hh);
    }
    c.lineTo(x, y + h); c.closePath(); c.fill();
  }

  function drawWindFlag(c) {
    var fx = flagX, gy = groundY(fx), top, k, x, lim = viewTop + 54 * HU * PXU;
    // On a short, wide screen the peak pokes up behind the wind readout.
    // Plant the flag a little way down the slope there, so it is never hidden.
    if (gy - 64 < lim) {
      for (k = 1; k <= 18; k++) {
        x = flagX + k * 8; if (groundY(x) - 64 >= lim) { fx = x; break; }
        x = flagX - k * 8; if (groundY(x) - 64 >= lim) { fx = x; break; }
      }
      gy = groundY(fx);
    }
    top = gy - 64;
    c.strokeStyle = C_WOOD; c.lineWidth = Math.max(3, 1.5 * PXU); c.lineCap = 'round';
    c.beginPath(); c.moveTo(fx, gy + 4); c.lineTo(fx, top); c.stroke();
    c.fillStyle = C_GOLD; circ(c, fx, top - 1, Math.max(3.4, 1.8 * PXU));
    drawPennant(c, fx, top + 3, Math.max(18, 9 * PXU), 20, C_GOLD);
  }

  /* --------------------------------------------------------- aim and ball */

  function computePreview() {
    aimDirty = false; pvN = 0;
    if (gstate !== 'playing' || phase !== 'aim') return;
    var tm = teams[turn], steps = Math.round(ROUNDS[round].prev / DT), d = tm.dir, an = tm.ang * DEG, v = VMAX * tm.pow / 100;
    var x = originX(turn), y = ORIGIN_Y + lift[turn], vx = d * v * Math.cos(an), vy = -v * Math.sin(an), ax = wind * WINDK, i;
    for (i = 1; i <= steps; i++) {
      x += vx * DT + 0.5 * ax * DT * DT; y += vy * DT + 0.5 * G * DT * DT; vx += ax * DT; vy += G * DT;
      if (collide(x, y, turn, true)) break;
      if (i % 5 === 0 && pvN < PV_MAX) { pv[pvN * 2] = x; pv[pvN * 2 + 1] = y; pvN++; }
    }
  }

  function arrowShape(c, ox, oy, a, len, f, wid) {
    var dx = f * Math.cos(a), dy = -Math.sin(a), nx = -dy, ny = dx, hx = ox + dx * len, hy = oy + dy * len, bx = ox + dx * (len - wid * 2.6), by = oy + dy * (len - wid * 2.6);
    c.beginPath();
    c.moveTo(ox + nx * wid * 0.35, oy + ny * wid * 0.35);
    c.lineTo(bx + nx * wid * 0.6, by + ny * wid * 0.6);
    c.lineTo(bx + nx * wid * 1.5, by + ny * wid * 1.5);
    c.lineTo(hx, hy);
    c.lineTo(bx - nx * wid * 1.5, by - ny * wid * 1.5);
    c.lineTo(bx - nx * wid * 0.6, by - ny * wid * 0.6);
    c.lineTo(ox - nx * wid * 0.35, oy - ny * wid * 0.35);
    c.closePath();
  }

  function drawAim(c) {
    var tm = teams[turn], kd, ox, oy = ORIGIN_Y + lift[turn], f = tm.dir, a, len, wid, i, r, k, dx, dy, t, bobY;
    if (gstate !== 'playing' || (phase !== 'aim' && phase !== 'think')) return;
    ox = originX(turn); kd = tm.kids[thrower(turn)];
    wid = Math.max(5, 2.6 * PXU);

    if (tm.human) {
      // where your last snowball went
      if (tm.trailN > 1) {
        c.fillStyle = C_SNOW; c.globalAlpha = 0.26; r = Math.max(2.4, 1.2 * PXU);
        c.beginPath();
        for (i = 1; i < tm.trailN; i += 2) { c.moveTo(tm.trail[i * 2] + r, tm.trail[i * 2 + 1]); c.arc(tm.trail[i * 2], tm.trail[i * 2 + 1], r, 0, TAU); }
        c.fill(); c.globalAlpha = 1;
      }
      // your last aim, as a faint outline to steer by
      if (tm.hasGhost && (tm.ghostA !== tm.ang || tm.ghostP !== tm.pow)) {
        c.strokeStyle = C_SNOW; c.globalAlpha = 0.5; c.lineWidth = Math.max(1.6, 1 * PXU); c.lineJoin = 'round';
        arrowShape(c, ox, oy, tm.ghostA * DEG, 30 + tm.ghostP * 0.66, f, wid); c.stroke();
        c.globalAlpha = 1;
      }
      // dotted preview: only the first part of the arc
      len = 30 + tm.pow * 0.66;
      c.fillStyle = C_SNOW;
      for (i = 0; i < pvN; i++) {
        dx = pv[i * 2] - ox; dy = pv[i * 2 + 1] - oy;
        if (dx * dx + dy * dy < (len + 10) * (len + 10)) continue;
        k = 1 - i / pvN;
        c.globalAlpha = 0.35 + 0.6 * k;
        circ(c, pv[i * 2], pv[i * 2 + 1], Math.max(3.4, 1.7 * PXU) * (0.6 + 0.4 * k));
      }
      c.globalAlpha = 1;
    }
    a = tm.ang * DEG; len = 30 + tm.pow * 0.66;
    c.lineJoin = 'round';
    arrowShape(c, ox, oy, a, len, f, wid);
    c.strokeStyle = C_NIGHT; c.lineWidth = Math.max(4, 2 * PXU); c.stroke();
    c.fillStyle = tm.human ? C_GOLD : tm.light; c.fill();

    // whose go it is: a bobbing marker, or thinking dots for the computer
    t = RM ? 0 : time;
    if (tm.human) {
      bobY = KID_TOP + lift[turn] - 30 - (RM ? 0 : Math.abs(Math.sin(time * 3.2)) * 7);
      r = Math.max(9, 4.6 * PXU);
      c.fillStyle = C_GOLD; c.strokeStyle = C_NIGHT; c.lineWidth = Math.max(2.4, 1.2 * PXU);
      c.beginPath(); c.moveTo(kd.x - r, bobY - r); c.lineTo(kd.x + r, bobY - r); c.lineTo(kd.x, bobY + r * 0.5); c.closePath(); c.stroke(); c.fill();
    } else {
      r = Math.max(4, 2.1 * PXU);
      c.fillStyle = C_SNOW;
      for (i = 0; i < 3; i++) circ(c, kd.x + (i - 1) * r * 3.2 - f * 4, KID_TOP + lift[turn] - 22 - Math.max(0, Math.sin(t * 9 - i * 0.9)) * r * 1.6, r);
    }
  }

  function drawBall(c) {
    var tm = teams[ball.side], n = tm.trailN, i, k, r = Math.max(BALL_R, 4.3 * PXU), sp, st;
    c.fillStyle = C_WHITE;
    for (i = Math.max(0, n - 9); i < n; i++) {
      k = (i - (n - 9)) / 9;
      c.globalAlpha = 0.08 + k * 0.4;
      circ(c, tm.trail[i * 2], tm.trail[i * 2 + 1], r * (0.3 + k * 0.6));
    }
    c.globalAlpha = 1;
    sp = Math.sqrt(ball.vx * ball.vx + ball.vy * ball.vy); st = RM ? 0 : Math.min(0.22, sp / 3600);
    c.save();
    c.translate(ball.x + ball.vx * acc, ball.y + ball.vy * acc); c.rotate(Math.atan2(ball.vy, ball.vx)); c.scale(1 + st, 1 - st * 0.7);
    c.fillStyle = '#cfdded'; circ(c, 0, 0, r);
    c.fillStyle = C_WHITE; circ(c, -r * 0.12, -r * 0.18, r * 0.8);
    c.restore();
  }

  function drawRings(c) {
    var i, rg, k;
    c.strokeStyle = C_WHITE;
    for (i = 0; i < rings.length; i++) {
      rg = rings[i];
      if (rg.t >= 0.4) continue;
      k = rg.t / 0.4;
      c.globalAlpha = (1 - k) * 0.8; c.lineWidth = Math.max(2, 1.1 * PXU) * (1.6 - k);
      c.beginPath(); c.arc(rg.x, rg.y, 10 + k * (RM ? 22 : 46), 0, TAU); c.stroke();
    }
    c.globalAlpha = 1;
  }

  /* ------------------------------------------------------------------ HUD */

  var STAR_X = [], STAR_Y = [];
  (function () {
    var i, a, r;
    for (i = 0; i < 10; i++) { a = -Math.PI / 2 + i * Math.PI / 5; r = i % 2 ? 0.44 : 1; STAR_X.push(Math.cos(a) * r); STAR_Y.push(Math.sin(a) * r); }
  })();
  function starPath(c, x, y, r) {
    var i;
    c.beginPath(); c.moveTo(x + STAR_X[0] * r, y + STAR_Y[0] * r);
    for (i = 1; i < 10; i++) c.lineTo(x + STAR_X[i] * r, y + STAR_Y[i] * r);
    c.closePath();
  }

  function drawHud(c) {
    var u = HU, pad = Math.round(8 * u), bw = 108 * u, bh = 42 * u, s, tm, x, y, active, i, cx, cy, cw2, chh, pulse, d, al, k, a, sc, h, w, sx, sy, p, rise;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.textBaseline = 'middle'; c.lineJoin = 'round';

    for (s = 0; s < 2; s++) {
      tm = teams[s]; x = s ? cssW - pad - bw : pad; y = pad;
      active = gstate === 'playing' && turn === s && (phase === 'aim' || phase === 'think' || phase === 'fly');
      c.globalAlpha = active ? 0.94 : 0.7; c.fillStyle = C_NIGHT2;
      rr(c, x, y, bw, bh, 11 * u); c.fill();
      c.globalAlpha = 1;
      c.strokeStyle = active ? tm.color : C_NIGHT3; c.lineWidth = active ? 2.4 : 1.2; c.stroke();
      // name, with the team colour
      c.fillStyle = tm.color; circ(c, s ? x + bw - 13 * u : x + 13 * u, y + 13 * u, 5 * u);
      c.font = F_HUD; c.fillStyle = C_SNOW; c.textAlign = s ? 'right' : 'left';
      c.fillText(tm.name, s ? x + bw - 23 * u : x + 23 * u, y + 13.5 * u);
      // rounds won
      for (i = 0; i < 2; i++) {
        starPath(c, s ? x + 13 * u + i * 16 * u : x + bw - 13 * u - i * 16 * u, y + 13 * u, 6.6 * u);
        if (i < tm.wins) { c.fillStyle = C_GOLD; c.fill(); }
        else { c.strokeStyle = 'rgba(185,199,216,.55)'; c.lineWidth = 1.2; c.stroke(); }
      }
      // hits this round
      for (i = 0; i < 3; i++) {
        c.beginPath(); c.arc(s ? x + bw - 14 * u - i * 15 * u : x + 14 * u + i * 15 * u, y + 30 * u, 5 * u, 0, TAU);
        if (i < tm.hits) { c.fillStyle = C_SNOW; c.fill(); }
        else { c.strokeStyle = 'rgba(185,199,216,.6)'; c.lineWidth = 1.3; c.stroke(); }
      }
      c.font = F_SM; c.fillStyle = C_FROST; c.textAlign = s ? 'left' : 'right';
      c.fillText('hits', s ? x + 9 * u : x + bw - 9 * u, y + 30.5 * u);
    }

    // wind
    cw2 = 122 * u; chh = 34 * u; cx = cssW / 2; cy = pad + chh / 2;
    pulse = windPulse > 0 && !RM ? 1 + 0.14 * Math.sin((1 - windPulse / 0.45) * Math.PI) : 1;
    c.save(); c.translate(cx, cy); c.scale(pulse, pulse);
    c.globalAlpha = 0.86; c.fillStyle = C_NIGHT2; rr(c, -cw2 / 2, -chh / 2, cw2, chh, chh / 2); c.fill(); c.globalAlpha = 1;
    c.strokeStyle = C_GOLD; c.lineWidth = 1.5; c.stroke();
    c.font = F_SM; c.fillStyle = C_FROST; c.textAlign = 'left'; c.fillText('WIND', -cw2 / 2 + 12 * u, 0.5);
    c.font = F_HUD; c.fillStyle = C_SNOW; c.textAlign = 'right';
    if (wind === 0) {
      c.fillText('calm', cw2 / 2 - 13 * u, 0.5);
    } else {
      c.fillText(windTxt, cw2 / 2 - 13 * u, 0.5);
      d = wind > 0 ? 1 : -1; al = (12 + Math.abs(wind) * 2.4) * u; x = 15 * u;
      c.strokeStyle = C_GOLD; c.fillStyle = C_GOLD; c.lineWidth = 3 * u; c.lineCap = 'round';
      c.beginPath(); c.moveTo(x - d * al / 2, 0); c.lineTo(x + d * (al / 2 - 5 * u), 0); c.stroke();
      c.beginPath(); c.moveTo(x + d * al / 2, 0); c.lineTo(x + d * (al / 2 - 8 * u), -5.5 * u); c.lineTo(x + d * (al / 2 - 8 * u), 5.5 * u); c.closePath(); c.fill();
    }
    c.restore();

    // snowball above the top of the screen
    if (ball.active && ball.y < viewTop - 4) {
      sx = clamp(ball.x * S + OX, 14, cssW - 14); sy = pad + chh + 12 * u; k = clamp(1 - (viewTop - ball.y) / 600, 0.45, 1);
      c.fillStyle = C_SNOW; c.strokeStyle = C_NIGHT; c.lineWidth = 2;
      c.beginPath(); c.moveTo(sx, sy - 7 * u * k); c.lineTo(sx + 7 * u * k, sy + 5 * u * k); c.lineTo(sx - 7 * u * k, sy + 5 * u * k); c.closePath(); c.stroke(); c.fill();
    }

    // the numbers for the current aim, beside the thrower
    if (S >= 0.56 && gstate === 'playing' && phase === 'aim' && teams[turn].human && aimTxt) {
      tm = teams[turn];
      sx = clamp(originX(turn) * S + OX - tm.dir * 4, 40 * u, cssW - 40 * u); sy = (KID_TOP + lift[turn] - 62 - viewTop) * S;
      if (sy < pad + bh + 12 * u) sy = pad + bh + 12 * u;
      c.font = F_HUD; c.textAlign = 'center';
      c.lineWidth = 4; c.strokeStyle = C_NIGHT; c.strokeText(aimTxt, sx, sy);
      c.fillStyle = C_GOLD; c.fillText(aimTxt, sx, sy);
    }

    // first throw: show the gesture
    if (gstate === 'playing' && phase === 'aim' && teams[turn].human && !hintDone && drag.id === null) drawHint(c, u);

    // ribbon: round banners and whose throw it is
    if (rib.t < rib.life) {
      k = rib.t / rib.life; a = rib.t < 0.12 ? rib.t / 0.12 : k > 0.85 ? (1 - k) / 0.15 : 1;
      sc = RM || rib.t > 0.22 ? 1 : 0.82 + 0.18 * Math.sin(rib.t / 0.22 * Math.PI * 0.5) + 0.06 * Math.sin(rib.t / 0.22 * Math.PI);
      c.font = rib.big ? F_BIG : F_RIB;
      if (rib.w < 0) rib.w = c.measureText(rib.txt).width;
      h = (rib.big ? 58 : 34) * u; w = rib.w + (rib.big ? 52 : 34) * u;
      y = rib.big ? Math.max(cssH * 0.3, pad + bh + h * 0.5 + 12 * u) : pad + chh + 12 * u + h / 2;
      sc *= Math.min(1, (cssW - 16) / w);
      c.save(); c.translate(cssW / 2, y); c.scale(sc, sc); c.globalAlpha = a * 0.96;
      c.fillStyle = rib.side === 0 ? teams[0].rib : rib.side === 1 ? teams[1].rib : C_NIGHT3;
      rr(c, -w / 2, -h / 2, w, h, h / 2); c.fill();
      c.strokeStyle = C_GOLD; c.lineWidth = rib.big ? 2.5 : 1.5; c.stroke();
      c.fillStyle = C_SNOW; c.textAlign = 'center'; c.fillText(rib.txt, 0, 1.5);
      c.restore(); c.globalAlpha = 1;
    }

    // score pop-ups
    c.font = F_POP; c.textAlign = 'center';
    for (i = 0; i < pops.length; i++) {
      p = pops[i];
      if (p.t >= p.life) continue;
      k = p.t / p.life; rise = (1 - (1 - k) * (1 - k)) * 34 * u;
      sc = RM || p.t > 0.16 ? 1 : 0.6 + 0.5 * Math.sin(p.t / 0.16 * Math.PI * 0.62);
      sx = clamp(p.x * S + OX, 46 * u, cssW - 46 * u); sy = Math.max(pad + bh + 16 * u, (p.y - viewTop) * S - rise);
      c.save(); c.translate(sx, sy); c.scale(sc, sc);
      c.globalAlpha = k > 0.7 ? (1 - k) / 0.3 : 1;
      c.lineWidth = 4; c.strokeStyle = C_NIGHT; c.strokeText(p.txt, 0, 0);
      c.fillStyle = p.col; c.fillText(p.txt, 0, 0);
      c.restore();
    }
    c.globalAlpha = 1;
  }

  // A ghost fingertip that drags back and lets go, until the first real throw.
  var DASH_ON = [2, 8], DASH_OFF = [];
  function drawHint(c, u) {
    var tm = teams[turn], f = tm.dir, a = tm.ang * DEG, L = maxDrag * tm.pow / 100;
    var bx = cssW / 2 + f * L * 0.3, by = Math.max(cssH * 0.31, 84 * u), t = RM ? 0.8 : (time % 2.2) / 2.2, k, ex, ey, al;
    k = t < 0.12 ? 0 : t < 0.7 ? smooth(0.12, 0.7, t) : 1;
    al = t < 0.1 ? t / 0.1 : t > 0.86 ? Math.max(0, (1 - t) / 0.14) : 1;
    if (RM) al = 1;
    ex = bx - f * Math.cos(a) * L * k; ey = by + Math.sin(a) * L * k;
    c.globalAlpha = 0.85 * al;
    c.strokeStyle = C_SNOW; c.lineWidth = 2.5; c.lineCap = 'round';
    c.setLineDash(DASH_ON);
    c.beginPath(); c.moveTo(bx, by); c.lineTo(ex, ey); c.stroke();
    c.setLineDash(DASH_OFF);
    c.beginPath(); c.arc(bx, by, 6, 0, TAU); c.stroke();
    c.globalAlpha = 0.3 * al; c.fillStyle = C_GOLD; circ(c, ex, ey, 14);
    c.globalAlpha = 0.95 * al; c.strokeStyle = C_GOLD; c.lineWidth = 3; c.beginPath(); c.arc(ex, ey, 14, 0, TAU); c.stroke();
    c.globalAlpha = 1;
  }

  /* --------------------------------------------------------------- render */

  function render() {
    var c = ctx, s, i, tm, th, lx, fl;
    if (!cssW) return;
    if (bgDirty) { bgDirty = false; renderBg(); }
    if (frontDirty) { frontDirty = false; renderFront(); }
    if (aimDirty) computePreview();

    c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1;
    c.drawImage(bgC, 0, 0);
    setWorld(c);
    drawFlakes(c);
    for (s = 0; s < 2; s++) {
      tm = teams[s]; th = gstate === 'playing' && s === turn && phase !== 'intro' && phase !== 'roundEnd' && phase !== 'fadeOut' ? thrower(s) : -1;
      if (phase === 'resolve' && tm.swing <= 0) th = -1;
      for (i = 0; i < 3; i++) drawKid(c, tm, tm.kids[i], i === th);
    }
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.drawImage(frC, 0, 0);
    setWorld(c);
    drawWindFlag(c);
    for (s = 0; s < 2; s++) {
      tm = teams[s]; th = gstate === 'playing' && s === turn && phase !== 'intro' && phase !== 'roundEnd' && phase !== 'fadeOut' ? thrower(s) : -1;
      if (phase === 'resolve' && tm.swing <= 0) th = -1;
      drawPennant(c, s ? FORT_X[1][1] - 9 : FORT_X[0][0] + 9, PARAPET - 88 + lift[s], Math.max(17, 8 * PXU), 22, tm.color);
      lx = s ? FORT_X[1][0] + 12 : FORT_X[0][1] - 12;
      fl = RM ? 0.7 : 0.62 + 0.14 * Math.sin(time * 7.3 + s * 2) + 0.08 * Math.sin(time * 13.1 + s);
      c.globalAlpha = fl; c.drawImage(glowC, lx - 34, PARAPET - 56 + lift[s], 68, 68); c.globalAlpha = 1;
      for (i = 0; i < 3; i++) drawKidFront(c, tm, tm.kids[i], i === th);
    }
    drawAim(c);
    if (ball.active) drawBall(c);
    drawParticles(c);
    drawRings(c);
    if (fade > 0) {
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalAlpha = fade > 1 ? 1 : fade; c.fillStyle = '#071120'; c.fillRect(0, 0, cv.width, cv.height); c.globalAlpha = 1;
    }
    drawHud(c);

    if (shake > 0.05 && !RM) {
      cv.style.transform = 'translate(' + ((Math.random() - 0.5) * shake).toFixed(1) + 'px,' + ((Math.random() - 0.5) * shake).toFixed(1) + 'px)';
      shakeOn = true;
    } else if (shakeOn) { cv.style.transform = ''; shakeOn = false; }
  }

  /* --------------------------------------------------------------- update */

  function updPhase(dt) {
    var tm, k;
    switch (phase) {
      case 'intro':
        phaseT -= dt;
        if (phaseT <= 0) beginTurn(nextSide);
        break;
      case 'think':
        tm = teams[turn]; phaseT -= dt;
        k = clamp(1 - phaseT / THINK_T, 0, 1); k = k * k * (3 - 2 * k);
        tm.ang = lerp(tm.ai.fromA, tm.ai.planA, k); tm.pow = lerp(tm.ai.fromP, tm.ai.planP, k);
        updateDials();
        if (phaseT <= 0) { tm.ang = tm.ai.planA; tm.pow = tm.ai.planP; launch(); }
        break;
      case 'fly':
        stepFlight(dt);
        break;
      case 'resolve':
        phaseT -= dt;
        if (phaseT <= 0) afterResolve();
        break;
      case 'roundEnd':
        phaseT -= dt; celebrate(dt);
        if (phaseT <= 0) {
          if (matchWinner >= 0) endMatch();
          else { phase = 'fadeOut'; phaseT = 0.4; fadeDir = 1; }
        }
        break;
      case 'fadeOut':
        phaseT -= dt;
        if (phaseT <= 0) startRound(round + 1, roundLoser);
        break;
    }
  }

  function update(dt) {
    var i;
    time += dt;
    windVis += (wind - windVis) * Math.min(1, dt * 5);
    if (windPulse > 0) windPulse -= dt;
    if (shake > 0) { shake -= dt * 22; if (shake < 0) shake = 0; }
    if (fadeDir) { fade += fadeDir * dt * 3; if (fade <= 0) { fade = 0; fadeDir = 0; } else if (fade >= 1) { fade = 1; } }
    updKids(dt); updParticles(dt); updFlakes(dt);
    for (i = 0; i < pops.length; i++) if (pops[i].t < pops[i].life) pops[i].t += dt;
    for (i = 0; i < rings.length; i++) if (rings[i].t < 0.4) rings[i].t += dt;
    if (rib.t < rib.life) rib.t += dt;
    if (toastOn) { toastT -= dt; if (toastT <= 0) hideToast(); }
    if (gstate === 'playing') updPhase(dt);
    else if (gstate === 'over') celebrate(dt);
  }

  var raf = 0, lastTs = 0, running = false;
  function frame(ts) {
    var dt, i;
    raf = 0;
    if (!running) return;
    dt = (ts - lastTs) / 1000; lastTs = ts;
    if (dt > 0.05) dt = 0.05;
    if (dt < 0) dt = 0;
    for (i = 0; i < speed; i++) update(dt);
    render();
    raf = window.requestAnimationFrame(frame);
  }
  function startLoop() {
    if (running || document.hidden) return;
    running = true; lastTs = window.performance.now();
    raf = window.requestAnimationFrame(frame);
  }
  function stopLoop() {
    running = false;
    if (raf) { window.cancelAnimationFrame(raf); raf = 0; }
  }

  /* --------------------------------------------------------------- layout */

  var hdrPad = -1, layoutQueued = false;

  // The shared header normally sits above the game in the page flow. If it ever
  // floats over the page instead, make room for it.
  function fixHeader() {
    try {
      var h = document.querySelector('[data-lodge-header]'), need = 0, hb, mt;
      if (h) {
        hb = h.getBoundingClientRect(); mt = main.getBoundingClientRect().top;
        if (hb.height > 0 && hb.bottom > mt + 0.5 && hb.top <= mt + 0.5) need = Math.round(hb.bottom - mt);
      }
      if (need !== hdrPad) {
        hdrPad = need;
        main.style.paddingTop = need ? need + 'px' : '';
        main.style.setProperty('--sfs-top', need + 'px');
      }
    } catch (e) { /* layout still works without this */ }
  }

  function layout() {
    var sw, sh, wide, ctlH, safeB, ch, fh, nd, bw, bh, room, ext;
    layoutQueued = false;
    fixHeader();
    sw = stage.clientWidth; sh = stage.clientHeight;
    if (sw < 40 || sh < 40) return;
    wide = sw / sh >= 1.15;
    cls(stage, 'is-bar', wide); cls(stage, 'is-stack', !wide); cls(stage, 'is-short', wide && sh < 440);
    // A narrow control bar has no room for the banner: its text moves to a caption over the snow.
    cls(stage, 'no-banner', wide && sw < 960);
    safeB = 0;
    try { safeB = parseFloat(window.getComputedStyle(panel).paddingBottom) || 0; } catch (e) { safeB = 0; }
    // Upright: give the banner a second line of text whenever the playfield can spare the height.
    cls(stage, 'is-roomy', !wide);
    ctlH = ctl.offsetHeight;
    if (!wide && sh - ctlH - safeB - 1 < sw * 0.62) { cls(stage, 'is-roomy', false); ctlH = ctl.offsetHeight; }
    if (wide) {
      fh = Math.max(90, sh - ctlH - safeB - 1); ch = fh;
    } else {
      ch = Math.max(90, Math.min(sw * MAX_RATIO, sh - ctlH - safeB - 1));
      fh = ch;
      room = sh - ctlH - safeB - ch;
      cls(stage, 'no-pad', room < 50);
      cls(stage, 'pad-small', room < 124);
    }
    sw = Math.max(60, Math.floor(sw)); ch = Math.max(40, Math.floor(ch));
    field.style.height = Math.floor(fh) + 'px';
    nd = Math.min(2, window.devicePixelRatio || 1);
    bw = Math.round(sw * nd); bh = Math.round(ch * nd);
    if (cv.width !== bw || cv.height !== bh) { cv.width = bw; cv.height = bh; }
    if (bgC.width !== bw || bgC.height !== bh) { bgC.width = frC.width = bw; bgC.height = frC.height = bh; }
    cv.style.width = sw + 'px'; cv.style.height = ch + 'px';
    // The whole valley always fits across, and at least MIN_RATIO of its width shows in height.
    cssW = sw; cssH = ch; dpr = bw / sw;
    S = Math.min(sw / W, ch / (W * MIN_RATIO)); PXU = 1 / S; KD = S * dpr;
    OX = (sw - W * S) / 2; ext = OX / S; XL = -ext; XR = W + ext;
    viewH = ch / S; viewTop = WH - viewH;
    HU = clamp(Math.min(sw, W * S * 1.25) / 560, 0.78, 1.3);
    maxDrag = clamp(Math.min(sw, W * S * 1.25) * 0.42, 120, 220);
    refreshFonts();
    bgDirty = frontDirty = aimDirty = true;
    resetFlakes();
    cancelDrag();
    updateControls();
    if (!running) render();
  }
  function queueLayout() {
    if (layoutQueued) return;
    layoutQueued = true;
    window.requestAnimationFrame(layout);
    // rAF does not run in a hidden tab; make sure the flag cannot stick.
    window.setTimeout(function () { if (layoutQueued) layout(); }, 300);
  }

  /* ---------------------------------------------------------------- input */

  var drag = { id: null, sx: 0, sy: 0, live: false, a0: 55, p0: 76, ox: 0, oy: 0 };

  function cancelDrag() {
    if (drag.id === null) return;
    try { stage.releasePointerCapture(drag.id); } catch (e) { /* already released */ }
    if (drag.live && canAim()) setAim(teams[turn], drag.a0, drag.p0);
    drag.id = null; drag.live = false;
    cls(stage, 'is-drag', false);
  }

  function placePull(x, y) {
    var ax = drag.sx - drag.ox, ay = drag.sy - drag.oy, bx = x - drag.ox, by = y - drag.oy, dx = bx - ax, dy = by - ay;
    var len = Math.sqrt(dx * dx + dy * dy), ang = Math.atan2(dy, dx);
    elAnchor.style.transform = 'translate(' + ax.toFixed(1) + 'px,' + ay.toFixed(1) + 'px)';
    elKnob.style.transform = 'translate(' + bx.toFixed(1) + 'px,' + by.toFixed(1) + 'px)';
    elPull.style.width = len.toFixed(1) + 'px';
    elPull.style.transform = 'translate(' + ax.toFixed(1) + 'px,' + ay.toFixed(1) + 'px) rotate(' + ang.toFixed(4) + 'rad)';
  }

  function onDown(e) {
    var r, tm;
    audioKick();
    if (e.target && e.target.closest && e.target.closest('button, a')) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (!canAim() || drag.id !== null) return;
    if (e.cancelable) e.preventDefault();
    tm = teams[turn];
    r = stage.getBoundingClientRect();
    drag.id = e.pointerId; drag.sx = e.clientX; drag.sy = e.clientY; drag.ox = r.left; drag.oy = r.top;
    drag.live = false; drag.a0 = tm.ang; drag.p0 = tm.pow;
    try { stage.setPointerCapture(e.pointerId); } catch (err) { /* fine without capture */ }
    if (elPull && elAnchor && elKnob) { placePull(e.clientX, e.clientY); cls(stage, 'is-drag', true); }
  }
  function onMove(e) {
    var tm, dx, dy, len, a;
    if (e.pointerId !== drag.id) return;
    if (e.cancelable) e.preventDefault();
    if (!canAim()) { cancelDrag(); return; }
    tm = teams[turn];
    dx = drag.sx - e.clientX; dy = drag.sy - e.clientY; len = Math.sqrt(dx * dx + dy * dy);
    if (elPull && elAnchor && elKnob) placePull(e.clientX, e.clientY);
    if (len < 14) {
      if (drag.live) { drag.live = false; setAim(tm, drag.a0, drag.p0); }
      return;
    }
    drag.live = true;
    a = Math.atan2(-dy, dx * tm.dir) / DEG;
    setAim(tm, a, len / maxDrag * 100);
  }
  function onUp(e) {
    var live;
    if (e.pointerId !== drag.id) return;
    audioKick();
    live = drag.live && canAim();
    try { stage.releasePointerCapture(drag.id); } catch (err) { /* already released */ }
    drag.id = null; drag.live = false;
    cls(stage, 'is-drag', false);
    if (live) { launch(); }
  }
  function onCancel(e) {
    if (e.pointerId !== drag.id) return;
    cancelDrag();
  }

  function stepAim(kind, dir, big) {
    var tm, n = big ? 5 : 1;
    if (!canAim()) return;
    tm = teams[turn];
    if (kind === 'angle') { if (setAim(tm, tm.ang + dir * n, tm.pow)) SFX.tick(); }
    else if (setAim(tm, tm.ang, tm.pow + dir * n)) SFX.tick();
  }

  var holdT = 0, holdI = 0;
  function holdStop() {
    if (holdT) { window.clearTimeout(holdT); holdT = 0; }
    if (holdI) { window.clearInterval(holdI); holdI = 0; }
  }
  function bindStep(btn) {
    var kind = btn.getAttribute('data-step'), dir = parseInt(btn.getAttribute('data-dir'), 10) || 1;
    btn.addEventListener(window.PointerEvent ? 'pointerdown' : 'touchstart', function (e) {
      if (e.type === 'touchstart' && e.cancelable) e.preventDefault();
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      audioKick(); holdStop();
      stepAim(kind, dir, false);
      holdT = window.setTimeout(function () {
        holdT = 0;
        holdI = window.setInterval(function () { if (canAim()) stepAim(kind, dir, false); else holdStop(); }, 70);
      }, 380);
    });
    btn.addEventListener('touchend', holdStop);
    btn.addEventListener('touchcancel', holdStop);
    btn.addEventListener('pointerup', holdStop);
    btn.addEventListener('pointerleave', holdStop);
    btn.addEventListener('pointercancel', holdStop);
    btn.addEventListener('click', function (e) {
      if (e.detail === 0) stepAim(kind, dir, false);     // keyboard activation
      else { try { stage.focus({ preventScroll: true }); } catch (err) { /* older browsers */ } }
    });
    btn.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  }

  function isButtonFocused() {
    var ae = document.activeElement;
    return !!ae && (ae.tagName === 'BUTTON' || ae.tagName === 'A');
  }

  function onKey(e) {
    var k = e.key, tm, big;
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.repeat && (k === 'm' || k === 'M' || k === 'p' || k === 'P' || k === 'Escape')) return;
    if (k === 'm' || k === 'M') { toggleMute(); return; }
    if (gstate === 'paused') {
      if (k === 'p' || k === 'P' || k === 'Escape') { e.preventDefault(); resumeGame(); }
      return;
    }
    if (gstate !== 'playing') {
      // title and match-over cards: Space or Enter starts a match unless a button has the focus
      if ((k === ' ' || k === 'Spacebar' || k === 'Enter') && !e.repeat && !isButtonFocused()) { e.preventDefault(); audioKick(); SFX.ui(); newMatch(); }
      return;
    }
    if (k === 'p' || k === 'P' || k === 'Escape') { e.preventDefault(); pauseGame(); return; }
    if (k === 'ArrowUp' || k === 'ArrowDown' || k === 'ArrowLeft' || k === 'ArrowRight') {
      e.preventDefault(); audioKick();
      if (!canAim()) return;
      tm = teams[turn]; big = e.shiftKey;
      if (k === 'ArrowUp') stepAim('angle', 1, big);
      else if (k === 'ArrowDown') stepAim('angle', -1, big);
      else if (k === 'ArrowRight') stepAim('power', tm.dir, big);     // the arrow that points at the other fort throws harder
      else stepAim('power', -tm.dir, big);
      return;
    }
    if (k === ' ' || k === 'Spacebar' || k === 'Enter') {
      if (isButtonFocused()) return;
      e.preventDefault(); audioKick();
      if (!e.repeat) fire();
    }
  }

  /* ------------------------------------------------------------ setup screen */

  function loadSetup() {
    var raw, o, n;
    try {
      raw = sget(K_SETUP);
      if (raw) { o = JSON.parse(raw); if (o && (o.m === 1 || o.m === 2)) mode = o.m; if (o && (o.l === 0 || o.l === 1 || o.l === 2)) level = o.l; }
    } catch (e) { mode = 1; level = 0; }
    n = parseInt(sget(K_BEST), 10); best = n > 0 ? n : 0;
    n = parseInt(sget(K_STREAK), 10); streak = n > 0 ? n : 0;
    if (streak > best) streak = best;
  }
  function saveSetup() { sset(K_SETUP, JSON.stringify({ m: mode, l: level })); }

  function syncSetupUi() {
    var nodes = ovTitle.querySelectorAll('[data-mode]'), i, note;
    for (i = 0; i < nodes.length; i++) nodes[i].setAttribute('aria-pressed', parseInt(nodes[i].getAttribute('data-mode'), 10) === mode ? 'true' : 'false');
    nodes = ovTitle.querySelectorAll('[data-level]');
    for (i = 0; i < nodes.length; i++) nodes[i].setAttribute('aria-pressed', parseInt(nodes[i].getAttribute('data-level'), 10) === level ? 'true' : 'false');
    el('sfs-levels').hidden = mode === 2;
    if (mode === 2) note = 'Pass the device back and forth. Berry team, on the left, throws first.';
    else if (level === 0) note = 'You are Berry, on the left. Gentle is a friendly warm-up.';
    else if (level === 1) note = 'You are Berry, on the left. Fair plays a proper match. Wins build your streak.';
    else note = 'You are Berry, on the left. Frosty rarely misses twice. Wins build your streak.';
    setText(el('sfs-note'), note);
    setText(el('sfs-best'), String(best));
  }

  // Older iPads send Touch Events without Pointer Events.
  function bindTouch(type, handler) {
    stage.addEventListener(type, function (e) {
      for (var i = 0; i < e.changedTouches.length; i++) {
        var t = e.changedTouches[i];
        handler({ pointerId: t.identifier, pointerType: 'touch', clientX: t.clientX, clientY: t.clientY,
          target: t.target, cancelable: e.cancelable, preventDefault: function () { if (e.cancelable) e.preventDefault(); } });
      }
    }, { passive: false });
  }
  function bindUi() {
    if (!window.PointerEvent) {
      bindTouch('touchstart', onDown); bindTouch('touchmove', onMove);
      bindTouch('touchend', onUp); bindTouch('touchcancel', onCancel);
    }
    var nodes, i;
    stage.addEventListener('pointerdown', onDown);
    stage.addEventListener('pointermove', onMove);
    stage.addEventListener('pointerup', onUp);
    stage.addEventListener('pointercancel', onCancel);
    stage.addEventListener('lostpointercapture', function (e) { if (e.pointerId === drag.id) cancelDrag(); });
    // Belt and braces: no scrolling, zooming, selecting or long-press menus on the play surface.
    stage.addEventListener('touchmove', function (e) { if (e.cancelable) e.preventDefault(); }, { passive: false });
    stage.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    stage.addEventListener('selectstart', function (e) { e.preventDefault(); });
    stage.addEventListener('dblclick', function (e) { e.preventDefault(); });
    document.addEventListener('gesturestart', function (e) { if (gstate === 'playing' && e.cancelable) e.preventDefault(); });

    for (i = 0; i < stepBtns.length; i++) bindStep(stepBtns[i]);
    if (btnThrow) btnThrow.addEventListener('click', function (e) {
      audioKick(); fire();
      if (e.detail !== 0) { try { stage.focus({ preventScroll: true }); } catch (err) { /* older browsers */ } }
    });
    if (btnPause) btnPause.addEventListener('click', function () { audioKick(); SFX.ui(); pauseGame(); });

    nodes = main.querySelectorAll('[data-act="mute"]');
    for (i = 0; i < nodes.length; i++) nodes[i].addEventListener('click', function (e) {
      toggleMute();
      // after a mouse click, Space should throw again, not flip the sound back
      if (e.detail !== 0 && gstate === 'playing' && stage.contains(this)) { try { stage.focus({ preventScroll: true }); } catch (err) { /* older browsers */ } }
    });

    nodes = ovTitle.querySelectorAll('[data-mode]');
    for (i = 0; i < nodes.length; i++) nodes[i].addEventListener('click', function () {
      mode = parseInt(this.getAttribute('data-mode'), 10) === 2 ? 2 : 1;
      audioKick(); SFX.tick(); saveSetup(); syncSetupUi();
    });
    nodes = ovTitle.querySelectorAll('[data-level]');
    for (i = 0; i < nodes.length; i++) nodes[i].addEventListener('click', function () {
      level = clamp(parseInt(this.getAttribute('data-level'), 10) || 0, 0, 2);
      audioKick(); SFX.tick(); saveSetup(); syncSetupUi();
    });
    el('sfs-play').addEventListener('click', function () { audioKick(); SFX.ui(); newMatch(); });
    el('sfs-again').addEventListener('click', function () { audioKick(); SFX.ui(); newMatch(); });
    el('sfs-setup').addEventListener('click', function () { audioKick(); SFX.ui(); syncSetupUi(); toTitle(); });
    el('sfs-resume').addEventListener('click', function () { audioKick(); SFX.ui(); resumeGame(); });
    el('sfs-quit').addEventListener('click', function () { audioKick(); SFX.ui(); syncSetupUi(); toTitle(); });

    window.addEventListener('keydown', onKey);
    window.addEventListener('keydown', function showKeys() {
      var keys = el('sfs-keys');
      if (keys) keys.hidden = false;
      window.removeEventListener('keydown', showKeys);
    });

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) { holdStop(); if (gstate === 'playing') pauseGame(); else stopLoop(); }
      else { rereadMute(); if (gstate !== 'paused') startLoop(); }
    });
    window.addEventListener('storage', function (e) { if (!e || e.key === K_MUTED || e.key === null) rereadMute(); });
    window.addEventListener('pagehide', function () { holdStop(); if (gstate === 'playing') pauseGame(); else stopLoop(); });
    window.addEventListener('pageshow', function () { rereadMute(); if (gstate !== 'paused' && !document.hidden) startLoop(); });
    window.addEventListener('blur', holdStop);

    window.addEventListener('resize', queueLayout);
    window.addEventListener('orientationchange', queueLayout);
    try { if (window.visualViewport) window.visualViewport.addEventListener('resize', queueLayout); } catch (e) { /* optional */ }
    try {
      if (window.ResizeObserver) {
        var ro = new window.ResizeObserver(queueLayout);
        ro.observe(stage);
        var hdr = document.querySelector('[data-lodge-header]');
        if (hdr) ro.observe(hdr);
      }
    } catch (e) { /* resize events are enough */ }
  }

  /* ----------------------------------------------------------- test hooks */

  window.__game = {
    state: function () { return gstate; },
    score: function () { return gstate === 'title' ? 0 : teams[turn].hits; },
    // Extras for automated playtests. Not used by the game itself.
    dev: {
      info: function () {
        return { phase: phase, round: round, turn: turn, wind: wind, angle: teams[turn].ang, power: teams[turn].pow, mode: mode, level: level,
          human: teams[turn].human, wins: [teams[0].wins, teams[1].wins], hits: [teams[0].hits, teams[1].hits],
          standing: [standing(0), standing(1)], maxDrag: maxDrag, streak: streak, best: best, running: running, viewH: viewH, css: [cssW, cssH],
          ball: [ball.x, ball.y, ball.active, ball.out], time: time, view: [XL, XR, viewTop], particles: pc, muted: muted, audio: AC ? AC.state : 'none' };
      },
      hint: function () {
        var en = teams[1 - turn].kids, t = !en[1].out ? 1 : !en[0].out ? 0 : 2;
        solve(turn, t, 55, wind);
        return { angle: solA, power: solP, err: solErr };
      },
      speed: function (n) { speed = clamp(n | 0, 1, 16); return speed; },
      auto: function (on) { autoAll = !!on; return autoAll; },
      // Average number of throws the computer needs to clear a fort (title screen only).
      trial: function (lv, r, n, tweak) {
        var keepL = level, keepR = round, total = 0, i, guard, tm = teams[1], code, key;
        if (gstate !== 'title') return -1;
        level = clamp(lv | 0, 0, 2); round = clamp(r | 0, 0, 2);
        if (tweak) for (key in tweak) if (Object.prototype.hasOwnProperty.call(tweak, key)) LEVELS[level][key] = tweak[key];
        for (i = 0; i < n; i++) {
          genTerrain(round); resetKids(); wind = 0; aiReset(tm); guard = 0;
          while (standing(0) > 0 && guard < 90) {
            nextWind(); aiPlan(tm);
            code = flyHeadless(1, tm.ai.planA, tm.ai.planP);
            if (code === 1) teams[0].kids[hitIdx].out = true;
            else if (code === 3) dent(simX, 30, 15);
            aiObserve(tm, code, simX);
            guard++;
          }
          total += guard;
        }
        level = keepL; round = keepR; wind = 0; windTxt = '0';
        genTerrain(0); resetKids();
        return total / n;
      }
    }
  };

  /* ----------------------------------------------------------------- init */

  loadSetup();
  renderGlow();
  genTerrain(0);
  bindUi();
  syncMuteUi();
  syncSetupUi();
  updateControls();
  updateDials();
  try {
    if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) el('sfs-keys').hidden = false;
  } catch (e) { /* keys stay hidden until one is pressed */ }
  layout();
  startLoop();
  try {
    if (document.fonts && document.fonts.ready) {
      if (document.fonts.load) document.fonts.load('700 20px "Lodge Display"').then(function () { refreshFonts(); if (!running) render(); }, function () { /* fallback font */ });
      document.fonts.ready.then(function () { refreshFonts(); queueLayout(); });
    }
  } catch (e) { /* fallback font */ }
  window.addEventListener('load', queueLayout);
})();
