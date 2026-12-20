/* Cocoa Catch - North Pole Lodge
   An original catch game: art, sounds and code were all made for this site.
   Plain script, no dependencies. Everything is drawn in code on one canvas. */
(function () {
  'use strict';

  /* ------------------------------------------------------------------ helpers */
  var TAU = Math.PI * 2;
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function rr(a, b) { return a + Math.random() * (b - a); }
  function easeOutBack(t) { t -= 1; return 1 + 2.70158 * t * t * t + 1.70158 * t * t; }
  function $(id) { return document.getElementById(id); }
  function lsGet(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { window.localStorage.setItem(k, v); } catch (e) { /* private mode */ } }
  function fmt(n) { try { return n.toLocaleString('en-US'); } catch (e) { return String(n); } }

  var SLUG = 'cocoa-catch';
  var KEY_BEST = 'npl.best.' + SLUG;
  var KEY_MUTE = 'npl.muted';

  var C = {
    night: '#0a1626', pine: '#0f4d3a', pineB: '#2a9d6f', berry: '#c41e3a', berryD: '#8f1329',
    gold: '#f2c14e', goldD: '#c9962a', snow: '#f8f5ee', frost: '#b9c7d8', cocoa: '#4a2c1a', ember: '#f08a3c',
    pink: '#ff9aa8', ink: '#2a1710'
  };

  /* ---------------------------------------------------------------------- DOM */
  var stage = $('stage'), canvas = $('game'), mainEl = $('main'), hud = $('hud'), probe = $('probe');
  if (!stage || !canvas || !canvas.getContext) return;
  var ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return;
  var bg = document.createElement('canvas'), bgx = bg.getContext('2d', { alpha: false });

  var elScore = $('score'), elMult = $('mult'), elLives = $('lives'), elWave = $('waveLabel'), elLive = $('live');
  var hudLeft = hud ? hud.querySelector('.cc-hud-left') : null;
  var hearts = elLives ? elLives.querySelectorAll('.cc-heart') : [];
  var btnSound = $('btnSound'), btnPause = $('btnPause'), btnPlay = $('btnPlay'), btnResume = $('btnResume'),
    btnRestart = $('btnRestart'), btnAgain = $('btnAgain');
  var screens = { title: $('screenTitle'), pause: $('screenPause'), over: $('screenOver') };

  var reduce = false;
  try {
    var mqRM = window.matchMedia('(prefers-reduced-motion: reduce)');
    reduce = mqRM.matches;
    var onRM = function (e) { reduce = e.matches; };
    if (mqRM.addEventListener) mqRM.addEventListener('change', onRM); else if (mqRM.addListener) mqRM.addListener(onRM);
  } catch (e) { /* no matchMedia */ }

  var fontStack = '"Lodge Display","Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif';
  var bodyStack = 'system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif';
  var FONTS = ['', '', '', ''], NFONTS = ['', '', '', ''];
  function readFonts() {
    try {
      var v = window.getComputedStyle(document.documentElement).getPropertyValue('--font-display');
      if (v && v.trim()) fontStack = v.trim();
      v = window.getComputedStyle(document.documentElement).getPropertyValue('--font-body');
      if (v && v.trim()) bodyStack = v.trim();
    } catch (e) { /* keep fallback */ }
    NFONTS[0] = '800 14px ' + bodyStack;
    NFONTS[1] = '800 18px ' + bodyStack;
    NFONTS[2] = '800 21px ' + bodyStack;
    NFONTS[3] = '800 30px ' + bodyStack;
    FONTS[0] = '700 17px ' + fontStack;
    FONTS[1] = '700 22px ' + fontStack;
    FONTS[2] = '700 27px ' + fontStack;
    FONTS[3] = '700 36px ' + fontStack;
  }
  readFonts();

  /* -------------------------------------------------------------------- audio */
  var audio = { ctx: null, master: null, failed: false, muted: lsGet(KEY_MUTE) === '1', noise: null };

  function audioKick() {
    if (audio.failed) return;
    try {
      if (!audio.ctx) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) { audio.failed = true; return; }
        audio.ctx = new AC();
        audio.master = audio.ctx.createGain();
        audio.master.gain.value = 0.55;
        audio.master.connect(audio.ctx.destination);
      }
      if (audio.ctx.state !== 'running' && audio.ctx.resume) {
        var p = audio.ctx.resume();
        if (p && p.catch) p.catch(function () { /* stays silent */ });
      }
    } catch (e) { audio.failed = true; audio.ctx = null; }
  }

  function tone(f0, f1, dur, type, vol, delay) {
    if (audio.muted || !audio.ctx) return;
    try {
      var ac = audio.ctx, t0 = ac.currentTime + (delay || 0);
      var o = ac.createOscillator(), gn = ac.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f0, t0);
      if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
      gn.gain.setValueAtTime(0.0001, t0);
      gn.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
      gn.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(gn); gn.connect(audio.master);
      o.start(t0); o.stop(t0 + dur + 0.04);
    } catch (e) { /* never break the game for a sound */ }
  }

  function hiss(dur, vol, freq, delay) {
    if (audio.muted || !audio.ctx) return;
    try {
      var ac = audio.ctx, t0 = ac.currentTime + (delay || 0), i;
      if (!audio.noise) {
        var len = Math.floor(ac.sampleRate * 0.4), buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0);
        for (i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        audio.noise = buf;
      }
      var src = ac.createBufferSource(), fl = ac.createBiquadFilter(), gn = ac.createGain();
      src.buffer = audio.noise;
      fl.type = 'bandpass'; fl.frequency.value = freq; fl.Q.value = 0.8;
      gn.gain.setValueAtTime(vol, t0);
      gn.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(fl); fl.connect(gn); gn.connect(audio.master);
      src.start(t0); src.stop(t0 + dur + 0.03);
    } catch (e) { /* silent */ }
  }

  var sfx = {
    plop: function (size, streak) {
      var f = 430 + Math.min(streak, 24) * 11 + (size === 0 ? 110 : size === 2 ? -90 : 0);
      tone(f * 1.7, f, 0.09, 'sine', 0.24, 0);
      tone(f * 0.52, f * 0.4, 0.13, 'sine', 0.14, 0.01);
      hiss(0.05, 0.05, 2200, 0);
    },
    cane: function () { tone(988, 988, 0.08, 'triangle', 0.17, 0); tone(1480, 1480, 0.13, 'triangle', 0.15, 0.075); },
    mint: function () { tone(1568, 1568, 0.3, 'sine', 0.16, 0); tone(2349, 2349, 0.34, 'sine', 0.07, 0.02); },
    star: function () {
      tone(740, 740, 0.1, 'triangle', 0.15, 0); tone(988, 988, 0.1, 'triangle', 0.15, 0.06);
      tone(1245, 1245, 0.1, 'triangle', 0.15, 0.12); tone(1661, 1661, 0.24, 'triangle', 0.14, 0.18);
    },
    mult: function () { tone(880, 1320, 0.14, 'triangle', 0.15, 0.03); },
    full: function () {
      tone(587, 587, 0.09, 'triangle', 0.15, 0); tone(880, 880, 0.09, 'triangle', 0.15, 0.07);
      tone(1175, 1760, 0.26, 'sine', 0.15, 0.14); hiss(0.2, 0.04, 6000, 0.14);
    },
    life: function () { tone(523, 1047, 0.24, 'sine', 0.18, 0); },
    hit: function () { tone(190, 52, 0.3, 'sawtooth', 0.2, 0); hiss(0.2, 0.3, 420, 0); },
    ting: function () { tone(1320, 1980, 0.09, 'square', 0.05, 0); },
    miss: function () { tone(250, 170, 0.16, 'sine', 0.1, 0); },
    thud: function () { hiss(0.07, 0.08, 260, 0); },
    tink: function () { tone(2600, 1900, 0.06, 'triangle', 0.05, 0); hiss(0.06, 0.04, 5200, 0); },
    wave: function () { tone(659, 659, 0.16, 'triangle', 0.14, 0); tone(988, 988, 0.26, 'triangle', 0.14, 0.13); },
    over: function () {
      tone(415, 392, 0.24, 'triangle', 0.16, 0.25); tone(311, 294, 0.26, 'triangle', 0.16, 0.5);
      tone(220, 185, 0.5, 'triangle', 0.16, 0.76);
    },
    best: function () {
      tone(1047, 1047, 0.09, 'triangle', 0.13, 0); tone(1397, 1397, 0.09, 'triangle', 0.13, 0.08);
      tone(1760, 1760, 0.09, 'triangle', 0.13, 0.16); tone(2217, 2217, 0.3, 'sine', 0.12, 0.24);
    },
    click: function () { tone(660, 520, 0.05, 'square', 0.05, 0); }
  };

  function buzz(ms) { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) { /* no haptics */ } }

  function paintSound() {
    if (!btnSound) return;
    btnSound.classList.toggle('is-muted', audio.muted);
    btnSound.setAttribute('aria-label', audio.muted ? 'Sound is off. Turn sound on' : 'Sound is on. Turn sound off');
  }
  function setMuted(m) {
    audio.muted = !!m;
    lsSet(KEY_MUTE, audio.muted ? '1' : '0');
    paintSound();
    if (!audio.muted) { audioKick(); sfx.click(); }
  }

  /* ------------------------------------------------------------------- layout */
  var MUG_H = 76, RIM_RY = 9, MUG_W = 84, MUG_WIDE = 124, POWER_T = 7, ICE_HANG = 0.8, EDGE = 30, EDGE_R = 54;
  var L = {
    ready: false, W: 0, H: 0, dpr: 1, u: 1, k: 1, fx: 0, ox: 0, LW: 380, LH: 620, x0: 0, x1: 380,
    counterY: 520, counterH: 80, baseY: 537, rimY: 470, wx0: 8, wx1: 372, wy0: 58, wy1: 510,
    gx: 0, gy: 0, gw: 1, gh: 1, hangY: 90, bannerY: 200, rectL: 0, rectT: 0, insetCss: -1, hudCss: -1, lightN: 0
  };
  var SH = { x: 0, y: 0 };
  var T = 0; // ambient clock, seconds

  function setT(x, y, rot, sx, sy) {
    var k = L.k;
    if (rot) {
      var c = Math.cos(rot), s = Math.sin(rot);
      ctx.setTransform(k * c * sx, k * s * sx, -k * s * sy, k * c * sy, L.ox + k * (x + SH.x), k * (y + SH.y));
    } else {
      ctx.setTransform(k * sx, 0, 0, k * sy, L.ox + k * (x + SH.x), k * (y + SH.y));
    }
  }

  var jsHeight = false;
  function fixHeight() {
    // CSS sizes <main> with 100dvh minus the header. If that does not match the
    // real space (no dvh support, or a header we did not expect), take over.
    try {
      var r = mainEl.getBoundingClientRect();
      var want = Math.max(160, Math.round(window.innerHeight - r.top));
      if (jsHeight || Math.abs(r.height - want) > 2) { jsHeight = true; mainEl.style.height = want + 'px'; }
    } catch (e) { /* keep CSS height */ }
  }

  /* ----------------------------------------------------------------- entities */
  var T_MS = 0, T_MM = 1, T_ML = 2, T_CANE = 3, T_STAR = 4, T_MINT = 5, T_HEART = 6, T_COAL = 7, T_ICE = 8, T_COUNT = 9;
  var G_GOLD = 9, G_EMBER = 10, G_ICE = 11, G_BULB = 12; // glow sprites (G_BULB .. G_BULB + 3)
  var DEF = [
    { name: 'marshmallow', good: true, r: 11, w: 28, h: 26, slow: 1.0, wa: 12, wf: 2.4, spin: 0.22, rock: true, pts: 10 },
    { name: 'marshmallow', good: true, r: 14.5, w: 35, h: 31, slow: 1.06, wa: 14, wf: 2.0, spin: 0.2, rock: true, pts: 15 },
    { name: 'marshmallow', good: true, r: 18.5, w: 43, h: 38, slow: 1.14, wa: 16, wf: 1.6, spin: 0.16, rock: true, pts: 25 },
    { name: 'candy cane', good: true, r: 12, w: 34, h: 54, slow: 0.92, wa: 6, wf: 2.0, spin: 2.0, rock: false, pts: 75 },
    { name: 'star', good: true, r: 16, w: 44, h: 44, slow: 1.12, wa: 34, wf: 2.6, spin: 0.3, rock: true, pts: 30 },
    { name: 'peppermint', good: true, r: 14, w: 54, h: 32, slow: 0.9, wa: 5, wf: 2.0, spin: 2.8, rock: false, pts: 20 },
    { name: 'heart', good: true, r: 15, w: 38, h: 36, slow: 1.05, wa: 16, wf: 1.8, spin: 0.25, rock: true, pts: 100 },
    { name: 'coal', good: false, r: 15, w: 40, h: 40, slow: 0.94, wa: 0, wf: 0, spin: 1.1, rock: false, pts: 0 },
    { name: 'icicle', good: false, r: 8, w: 24, h: 58, slow: 0.62, wa: 0, wf: 0, spin: 0, rock: false, pts: 0 }
  ];
  var S_FALL = 0, S_HANG = 1, S_LAND = 2, S_FLY = 3;
  var IMAX = 40, items = [], i0;
  for (i0 = 0; i0 < IMAX; i0++) {
    items.push({
      on: false, type: 0, good: true, st: 0, x: 0, y: 0, x0: 0, vx: 0, vy: 0, ay: 0, r: 10, t: 0, ta: 0,
      wa: 0, wf: 0, wp: 0, rot: 0, vr: 0, hang: 0, life: 0, max: 1, ly: 10, em: 0
    });
  }
  var P_DROP = 0, P_DUST = 1, P_SPARK = 2, P_SHARD = 3;
  var PMAX = 180, parts = [], pNext = 0;
  for (i0 = 0; i0 < PMAX; i0++) parts.push({ on: false, k: 0, x: 0, y: 0, vx: 0, vy: 0, g: 0, life: 0, max: 1, s: 1, rot: 0, vr: 0, col: '#fff' });
  var POPMAX = 12, pops = [], popNext = 0;
  for (i0 = 0; i0 < POPMAX; i0++) pops.push({ on: false, text: '', x: 0, y: 0, life: 0, max: 1, col: '#fff', size: 1, num: false });
  var SNOW_N = 26, snow = [];
  for (i0 = 0; i0 < SNOW_N; i0++) snow.push({ x: Math.random(), y: Math.random(), s: rr(0.9, 2.1), v: rr(0.035, 0.09), p: rr(0, TAU), a: rr(0.25, 0.6) });
  var lights = [];
  for (i0 = 0; i0 < 40; i0++) lights.push({ x: 0, y: 0, c: 0, ph: 0, sp: 1 });
  var sprites = [];
  var PILE_X = [-9, 9, -26, 26, 0, -17.5, 17.5, -9, 9, 0];
  var PILE_Y = [-2.5, -2.5, -1.5, -1.5, -12, -11, -11, -20, -20, -28];
  var PILE_R = [0.18, -0.2, -0.3, 0.28, 0.06, -0.24, 0.22, 0.2, -0.16, 0.05];
  var pileAge = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], pileKind = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  var schedT = [0, 0, 0, 0, 0, 0], schedType = [0, 0, 0, 0, 0, 0], schedDone = [0, 0, 0, 0, 0, 0], schedN = 0;
  var WAVE_NAMES = ['Warm-Up', 'Simmer', 'Sugar Rush', 'Flurry', 'Squall', 'Whiteout', 'Avalanche', 'Midnight Feast', 'Blizzard', 'Cocoa Chaos', 'Lodge Legend'];
  var OVER_TITLES = ['Cocoa break!', 'Time for a refill!', 'Mug down!', 'Whoops-a-daisy!'];

  var M_IDLE = 0, M_HAPPY = 1, M_WORRY = 2, M_DIZZY = 3, M_SAD = 4, M_STAR = 5;
  var g = {
    state: 'title', score: 0, best: 0, lives: 3, wave: 0, phase: 0, phaseT: 0, waveT: 0, waveDur: 20,
    t: 0, spawnT: 0, spawnN: 0, mult: 1, streak: 0, caught: 0, pile: 0, fullT: 0,
    power: 0, powerMax: POWER_T, invuln: 0, dizzy: 0, happyT: 0, sadT: 0, shake: 0, ending: 0, freeze: 0,
    fallT: 3, gap: 1, haz: 0.1, aim: 0.15, iceP: 0, safeX: 96, safeT: 0.55, hazRun: 1, powerDur: POWER_T, consecHaz: 0, hazN: 0, hazMax: 99, lastX: 190, heartOk: false, heartDone: false,
    hits: 0, misses: 0, moved: 0, bannerT: 0, bannerDur: 1, bannerTitle: '', bannerSub: '', newBest: false
  };
  var mug = { x: 190, vx: 0, kv: 0, w: MUG_W, sq: 0, sqv: 0, tilt: 0, lx: 0, ly: -0.3, blink: 0, blinkT: 2.5, threat: false };
  var ptr = { id: -1, mode: 0, x: 0, off: 0, mx: NaN, kx: NaN };   // mode 0 none, 1 follows the finger, 2 trackpad style
  var keys = { l: false, r: false, last: 0 };
  var ctl = 0;                                    // 0 none, 1 pointer, 2 keyboard
  var hudC = { score: -1, lives: -1, mult: -1, wave: -1 };

  var bestRaw = parseInt(lsGet(KEY_BEST) || '0', 10);
  g.best = isFinite(bestRaw) && bestRaw > 0 ? bestRaw : 0;

  /* --------------------------------------------------------- drawing: helpers */
  function rrect(c, x, y, w, h, r) {
    if (r > w / 2) r = w / 2;
    if (r > h / 2) r = h / 2;
    c.beginPath();
    c.moveTo(x + r, y); c.lineTo(x + w - r, y); c.quadraticCurveTo(x + w, y, x + w, y + r);
    c.lineTo(x + w, y + h - r); c.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    c.lineTo(x + r, y + h); c.quadraticCurveTo(x, y + h, x, y + h - r);
    c.lineTo(x, y + r); c.quadraticCurveTo(x, y, x + r, y);
    c.closePath();
  }
  function starAt(c, cx, cy, R, r, rot) {
    var i, a, d;
    c.beginPath();
    for (i = 0; i < 10; i++) {
      a = rot + i * Math.PI / 5; d = i % 2 ? r : R;
      if (i) c.lineTo(cx + Math.cos(a) * d, cy + Math.sin(a) * d); else c.moveTo(cx + Math.cos(a) * d, cy + Math.sin(a) * d);
    }
    c.closePath();
  }
  function heartPath(c, s, oy) {
    c.beginPath();
    c.moveTo(0, oy + s * 0.95);
    c.bezierCurveTo(-s * 1.55, oy - s * 0.05, -s * 0.8, oy - s * 1.2, 0, oy - s * 0.42);
    c.bezierCurveTo(s * 0.8, oy - s * 1.2, s * 1.55, oy - s * 0.05, 0, oy + s * 0.95);
    c.closePath();
  }
  var seed = 1;
  function prng() { // small repeatable generator so the scenery is the same after every resize
    seed = (seed + 0x6D2B79F5) | 0;
    var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /* ----------------------------------------------------------- drawing: items */
  function drawMarsh(c, r, pink) {
    var w = r * 2, h = r * 1.7, x = -r, y = -h / 2, rad = r * 0.5, ex = r * 0.36, ey = h * 0.1, er = Math.max(1.1, r * 0.095);
    c.fillStyle = pink ? '#e79fb1' : '#c3d0e0';
    rrect(c, x, y + 1.6, w, h, rad); c.fill();
    c.fillStyle = pink ? '#ffdfe6' : '#fdfbf6';
    rrect(c, x, y, w, h - 2.4, rad); c.fill();
    c.fillStyle = pink ? '#fff1f4' : '#ffffff';
    c.beginPath(); c.ellipse(0, y + h * 0.2, r * 0.72, h * 0.12, 0, 0, TAU); c.fill();
    c.strokeStyle = pink ? '#d58a9d' : '#9fb1c7'; c.lineWidth = 1.2;
    rrect(c, x, y, w, h, rad); c.stroke();
    c.fillStyle = '#3b2a22';
    c.beginPath(); c.arc(-ex, ey, er, 0, TAU); c.moveTo(ex + er, ey); c.arc(ex, ey, er, 0, TAU); c.fill();
    c.strokeStyle = '#3b2a22'; c.lineWidth = Math.max(1, r * 0.085); c.lineCap = 'round';
    c.beginPath(); c.arc(0, ey + r * 0.05, r * 0.2, 0.15 * Math.PI, 0.85 * Math.PI); c.stroke();
    c.fillStyle = 'rgba(240,110,135,.42)';
    c.beginPath(); c.arc(-ex - r * 0.24, ey + r * 0.22, r * 0.12, 0, TAU);
    c.moveTo(ex + r * 0.36, ey + r * 0.22); c.arc(ex + r * 0.24, ey + r * 0.22, r * 0.12, 0, TAU); c.fill();
  }
  function canePath(c) { c.beginPath(); c.moveTo(5, 20); c.lineTo(5, -9); c.arc(-3, -9, 8, 0, Math.PI, true); c.lineTo(-11, -4); }
  function drawCane(c) {
    c.lineJoin = 'round'; c.lineCap = 'round';
    c.strokeStyle = '#9fb1c7'; c.lineWidth = 10.6; canePath(c); c.stroke();
    c.strokeStyle = '#fdfbf6'; c.lineWidth = 8.4; canePath(c); c.stroke();
    c.lineCap = 'butt'; c.strokeStyle = C.berry; c.lineWidth = 8.4;
    c.setLineDash([4.6, 6]); c.lineDashOffset = -3; canePath(c); c.stroke(); c.setLineDash([]); c.lineDashOffset = 0;
    c.lineCap = 'round'; c.strokeStyle = 'rgba(255,255,255,.6)'; c.lineWidth = 1.6;
    c.beginPath(); c.moveTo(2.6, 18); c.lineTo(2.6, -8); c.stroke();
  }
  function drawStar(c) {
    var gr = c.createRadialGradient(-3, -4, 1, 0, 0, 17);
    gr.addColorStop(0, '#fff7d2'); gr.addColorStop(0.55, '#f8d163'); gr.addColorStop(1, '#eeb63a');
    c.lineJoin = 'round';
    starAt(c, 0, 1, 16, 7.8, -Math.PI / 2);
    c.strokeStyle = C.goldD; c.lineWidth = 5.4; c.stroke();
    c.strokeStyle = '#f4c552'; c.lineWidth = 2.6; c.stroke();
    c.fillStyle = gr; c.fill();
    c.fillStyle = '#7a4a12';
    c.beginPath(); c.arc(-3.6, 0.4, 1.35, 0, TAU); c.moveTo(4.95, 0.4); c.arc(3.6, 0.4, 1.35, 0, TAU); c.fill();
    c.strokeStyle = '#7a4a12'; c.lineWidth = 1.3; c.lineCap = 'round';
    c.beginPath(); c.arc(0, 2.4, 3, 0.2 * Math.PI, 0.8 * Math.PI); c.stroke();
  }
  function drawMint(c) {
    var r = 13, s, i, a0, a1;
    c.lineJoin = 'round';
    c.fillStyle = 'rgba(248,245,238,.85)'; c.strokeStyle = '#9fb1c7'; c.lineWidth = 1;
    for (s = -1; s <= 1; s += 2) {
      c.beginPath(); c.moveTo(s * (r - 1), 0); c.lineTo(s * (r + 11), -8); c.lineTo(s * (r + 8), 0); c.lineTo(s * (r + 11), 8);
      c.closePath(); c.fill(); c.stroke();
    }
    c.fillStyle = '#fdfbf6'; c.beginPath(); c.arc(0, 0, r, 0, TAU); c.fill();
    c.fillStyle = C.berry;
    for (i = 0; i < 6; i++) {
      a0 = i * TAU / 6; a1 = a0 + TAU / 12;
      c.beginPath(); c.moveTo(0, 0);
      c.quadraticCurveTo(Math.cos(a0 - 0.55) * r * 0.6, Math.sin(a0 - 0.55) * r * 0.6, Math.cos(a0) * r, Math.sin(a0) * r);
      c.arc(0, 0, r, a0, a1);
      c.quadraticCurveTo(Math.cos(a1 - 0.55) * r * 0.6, Math.sin(a1 - 0.55) * r * 0.6, 0, 0);
      c.fill();
    }
    c.strokeStyle = '#9fb1c7'; c.lineWidth = 1.3; c.beginPath(); c.arc(0, 0, r, 0, TAU); c.stroke();
    c.strokeStyle = 'rgba(255,255,255,.75)'; c.lineWidth = 1.8; c.lineCap = 'round';
    c.beginPath(); c.arc(0, 0, r - 3.6, Math.PI * 1.1, Math.PI * 1.45); c.stroke();
  }
  function drawHeart(c) {
    c.lineJoin = 'round'; c.lineCap = 'round';
    heartPath(c, 14, 1); c.fillStyle = '#b8682f'; c.fill(); c.strokeStyle = '#7d421a'; c.lineWidth = 1.8; c.stroke();
    heartPath(c, 10, 1); c.strokeStyle = '#fdfbf6'; c.lineWidth = 1.5; c.setLineDash([2.6, 2.8]); c.stroke(); c.setLineDash([]);
    c.fillStyle = '#3b2415';
    c.beginPath(); c.arc(-3.4, -1.5, 1.3, 0, TAU); c.moveTo(4.7, -1.5); c.arc(3.4, -1.5, 1.3, 0, TAU); c.fill();
    c.strokeStyle = '#fdfbf6'; c.lineWidth = 1.4;
    c.beginPath(); c.arc(0, 1.6, 3, 0.2 * Math.PI, 0.8 * Math.PI); c.stroke();
  }
  var COAL_R = [1, 0.84, 0.97, 0.8, 1, 0.88, 0.95, 0.82];
  function drawCoal(c) {
    var i, a, d;
    c.lineJoin = 'round'; c.lineCap = 'round';
    c.beginPath();
    for (i = 0; i < 8; i++) {
      a = 0.2 + i * TAU / 8; d = 16 * COAL_R[i];
      if (i) c.lineTo(Math.cos(a) * d, Math.sin(a) * d); else c.moveTo(Math.cos(a) * d, Math.sin(a) * d);
    }
    c.closePath();
    c.fillStyle = '#20232b'; c.fill(); c.strokeStyle = '#6a7488'; c.lineWidth = 1.7; c.stroke();
    c.fillStyle = '#363c4a'; c.beginPath(); c.moveTo(-11, -8.5); c.lineTo(-2, -13); c.lineTo(4, -7); c.lineTo(-7, -3); c.closePath(); c.fill();
    c.fillStyle = '#14161b'; c.beginPath(); c.moveTo(3, 7); c.lineTo(13, 3); c.lineTo(9, 12); c.lineTo(1, 13.5); c.closePath(); c.fill();
    c.strokeStyle = C.ember; c.lineWidth = 1.5;
    c.beginPath(); c.moveTo(-12.5, 4); c.lineTo(-9, 7.5); c.lineTo(-10, 10.5); c.moveTo(9, -11); c.lineTo(11.5, -7); c.stroke();
    c.fillStyle = '#ffd98a';
    c.beginPath(); c.ellipse(-5.4, -0.4, 3.4, 2.9, 0, 0, TAU); c.moveTo(8.8, -0.4); c.ellipse(5.4, -0.4, 3.4, 2.9, 0, 0, TAU); c.fill();
    c.fillStyle = '#1a0f08';
    c.beginPath(); c.arc(-4.8, 0.2, 1.45, 0, TAU); c.moveTo(6.25, 0.2); c.arc(4.8, 0.2, 1.45, 0, TAU); c.fill();
    c.strokeStyle = '#0b0c0f'; c.lineWidth = 2.7;
    c.beginPath(); c.moveTo(-10.5, -5.8); c.lineTo(-1.8, -2.4); c.moveTo(10.5, -5.8); c.lineTo(1.8, -2.4); c.stroke();
    c.strokeStyle = C.ember; c.lineWidth = 1.6;
    c.beginPath(); c.arc(0, 10.5, 4.4, Math.PI * 1.22, Math.PI * 1.78); c.stroke();
  }
  function drawIce(c) {
    var gr = c.createLinearGradient(0, -26, 0, 26);
    gr.addColorStop(0, '#f4fbff'); gr.addColorStop(0.5, '#c2e5fb'); gr.addColorStop(1, '#7fc0ee');
    c.lineJoin = 'round'; c.lineCap = 'round';
    c.beginPath(); c.moveTo(-8.5, -22);
    c.quadraticCurveTo(-8.5, -26.5, -4.2, -25.5); c.quadraticCurveTo(0, -27.5, 4.2, -25.5); c.quadraticCurveTo(8.5, -26.5, 8.5, -22);
    c.quadraticCurveTo(6.4, 2, 0.7, 26); c.lineTo(-0.7, 26); c.quadraticCurveTo(-6.4, 2, -8.5, -22); c.closePath();
    c.fillStyle = gr; c.fill(); c.strokeStyle = '#4f9fd8'; c.lineWidth = 1.3; c.stroke();
    c.strokeStyle = 'rgba(255,255,255,.9)'; c.lineWidth = 1.6;
    c.beginPath(); c.moveTo(-5.2, -20.5); c.quadraticCurveTo(-4.2, -6, -1.6, 9); c.stroke();
    c.strokeStyle = '#1d4f7a'; c.lineWidth = 1.8;
    c.beginPath(); c.moveTo(-5.6, -16.5); c.lineTo(-1.4, -14.2); c.moveTo(5.6, -16.5); c.lineTo(1.4, -14.2); c.stroke();
    c.fillStyle = '#1d4f7a';
    c.beginPath(); c.arc(-3, -12.2, 1.15, 0, TAU); c.moveTo(4.15, -12.2); c.arc(3, -12.2, 1.15, 0, TAU); c.fill();
    c.lineWidth = 1.2;
    c.beginPath(); c.arc(0, -6.2, 2.4, Math.PI * 1.2, Math.PI * 1.8); c.stroke();
  }
  var DRAW = [
    function (c) { drawMarsh(c, 11, false); }, function (c) { drawMarsh(c, 14.5, false); }, function (c) { drawMarsh(c, 18.5, true); },
    drawCane, drawStar, drawMint, drawHeart, drawCoal, drawIce
  ];
  var ICO = { ms: T_MS, mm: T_MM, ml: T_ML, cane: T_CANE, star: T_STAR, mint: T_MINT, heart: T_HEART, coal: T_COAL, ice: T_ICE };

  function buildSprite(i, w, h, fn) {
    var sp = sprites[i] || (sprites[i] = { c: document.createElement('canvas'), w: 0, h: 0 });
    sp.w = w; sp.h = h;
    sp.c.width = Math.max(1, Math.ceil(w * L.k)); sp.c.height = Math.max(1, Math.ceil(h * L.k));
    var c = sp.c.getContext('2d');
    c.setTransform(L.k, 0, 0, L.k, sp.c.width / 2, sp.c.height / 2);
    fn(c);
  }
  var glowRgb = '255,255,255', glowR = 10, glowA = 1;
  function drawGlow(c) {
    var gr = c.createRadialGradient(0, 0, 0, 0, 0, glowR);
    gr.addColorStop(0, 'rgba(' + glowRgb + ',' + glowA + ')');
    gr.addColorStop(0.45, 'rgba(' + glowRgb + ',' + (glowA * 0.4) + ')');
    gr.addColorStop(1, 'rgba(' + glowRgb + ',0)');
    c.fillStyle = gr; c.beginPath(); c.arc(0, 0, glowR, 0, TAU); c.fill();
  }
  function buildGlow(i, r, rgb, a) { glowRgb = rgb; glowR = r; glowA = a; buildSprite(i, r * 2, r * 2, drawGlow); }
  function buildSprites() {
    var i;
    for (i = 0; i < T_COUNT; i++) buildSprite(i, DEF[i].w, DEF[i].h, DRAW[i]);
    buildGlow(G_GOLD, 36, '255,214,110', 0.75);
    buildGlow(G_EMBER, 30, '240,138,60', 0.6);
    buildGlow(G_ICE, 30, '150,210,255', 0.55);
    buildGlow(G_BULB, 13, '255,96,116', 0.95);
    buildGlow(G_BULB + 1, 13, '255,214,110', 0.95);
    buildGlow(G_BULB + 2, 13, '96,226,168', 0.95);
    buildGlow(G_BULB + 3, 13, '236,244,255', 0.95);
  }
  function drawLegend() {
    var list = document.querySelectorAll('canvas[data-ico]'), i, cv, t, c, d, px, s, dpr = Math.min(2, window.devicePixelRatio || 1);
    for (i = 0; i < list.length; i++) {
      cv = list[i]; t = ICO[cv.getAttribute('data-ico')];
      if (t === undefined) continue;
      try {
        px = Math.round(36 * dpr); cv.width = px; cv.height = px;
        c = cv.getContext('2d'); d = DEF[t];
        s = Math.min(34 / d.w, 34 / d.h, 1.15) * dpr;
        c.setTransform(s, 0, 0, s, px / 2, px / 2);
        if (t === T_CANE) c.rotate(0.3);
        DRAW[t](c);
      } catch (e) { /* decorative only */ }
    }
  }

  /* ------------------------------------------------------- drawing: the scene */
  function pine(c, x, base, h, body, snowCol) {
    var w = h * 0.56, th = h * 0.42, i, ty, tw;
    c.fillStyle = '#2c1a10'; c.fillRect(x - h * 0.04, base - h * 0.12, h * 0.08, h * 0.13);
    for (i = 0; i < 3; i++) {
      ty = base - h * 0.1 - i * h * 0.25; tw = w * (1 - i * 0.25);
      c.fillStyle = body;
      c.beginPath(); c.moveTo(x - tw / 2, ty); c.lineTo(x, ty - th); c.lineTo(x + tw / 2, ty); c.closePath(); c.fill();
      if (snowCol) {
        c.fillStyle = snowCol;
        c.beginPath(); c.moveTo(x, ty - th); c.lineTo(x - tw * 0.2, ty - th * 0.52); c.lineTo(x - tw * 0.03, ty - th * 0.62);
        c.lineTo(x + tw * 0.14, ty - th * 0.48); c.closePath(); c.fill();
      }
    }
  }
  function stocking(c, x, y, body, cuff, toe) {
    c.fillStyle = body;
    rrect(c, x - 8, y, 16, 30, 4); c.fill();
    c.beginPath(); c.ellipse(x + 6, y + 30, 14, 8.5, 0, 0, TAU); c.fill();
    c.fillStyle = toe; c.beginPath(); c.ellipse(x + 14, y + 31, 6.5, 7, 0, -Math.PI / 2, Math.PI / 2); c.fill();
    c.fillStyle = cuff; rrect(c, x - 10, y - 3, 20, 10, 4); c.fill();
    c.strokeStyle = 'rgba(0,0,0,.25)'; c.lineWidth = 1; c.beginPath(); c.moveTo(x, y - 12); c.lineTo(x, y - 3); c.stroke();
  }
  function sideDecor(c, cx, yShelf, left) {
    var i;
    // shelf
    c.fillStyle = 'rgba(0,0,0,.22)'; rrect(c, cx - 56, yShelf + 4, 112, 8, 3); c.fill();
    c.fillStyle = '#6b4226'; rrect(c, cx - 58, yShelf, 116, 8, 3); c.fill();
    c.fillStyle = '#8a5a36'; c.fillRect(cx - 56, yShelf + 0.8, 112, 1.6);
    c.fillStyle = '#4a2c1a';
    c.beginPath(); c.moveTo(cx - 42, yShelf + 8); c.lineTo(cx - 34, yShelf + 8); c.lineTo(cx - 42, yShelf + 20); c.closePath(); c.fill();
    c.beginPath(); c.moveTo(cx + 42, yShelf + 8); c.lineTo(cx + 34, yShelf + 8); c.lineTo(cx + 42, yShelf + 20); c.closePath(); c.fill();
    if (left) {
      // little tree in a pot, and a present
      c.fillStyle = C.berryD; rrect(c, cx - 34, yShelf - 15, 24, 15, 3); c.fill();
      c.fillStyle = C.berry; rrect(c, cx - 36, yShelf - 18, 28, 6, 2.5); c.fill();
      pine(c, cx - 22, yShelf - 12, 52, '#17694f', null);
      c.fillStyle = C.gold; starAt(c, cx - 22, yShelf - 62, 5.5, 2.4, -Math.PI / 2); c.fill();
      c.fillStyle = '#ffd98a';
      c.beginPath(); c.arc(cx - 28, yShelf - 26, 1.6, 0, TAU); c.moveTo(cx - 15, yShelf - 32); c.arc(cx - 16.6, yShelf - 32, 1.6, 0, TAU);
      c.moveTo(cx - 22, yShelf - 42); c.arc(cx - 23.6, yShelf - 42, 1.6, 0, TAU); c.fill();
      c.fillStyle = '#1f7a5c'; rrect(c, cx + 8, yShelf - 22, 30, 22, 3); c.fill();
      c.fillStyle = C.gold; c.fillRect(cx + 21, yShelf - 22, 4, 22); c.fillRect(cx + 8, yShelf - 13, 30, 3.5);
      c.beginPath(); c.ellipse(cx + 18.5, yShelf - 25, 5, 3.2, -0.4, 0, TAU); c.fill();
      c.beginPath(); c.ellipse(cx + 27.5, yShelf - 25, 5, 3.2, 0.4, 0, TAU); c.fill();
    } else {
      // sweet jar and a pair of stockings
      c.fillStyle = 'rgba(185,199,216,.16)'; rrect(c, cx - 30, yShelf - 40, 34, 40, 8); c.fill();
      c.strokeStyle = 'rgba(220,232,245,.5)'; c.lineWidth = 1.4; rrect(c, cx - 30, yShelf - 40, 34, 40, 8); c.stroke();
      c.fillStyle = C.goldD; rrect(c, cx - 26, yShelf - 46, 26, 7, 2.5); c.fill();
      for (i = 0; i < 9; i++) {
        c.fillStyle = i % 3 === 0 ? C.berry : i % 3 === 1 ? '#fdfbf6' : C.pineB;
        c.beginPath(); c.arc(cx - 23 + (i % 3) * 10 + (i > 5 ? 1 : 0), yShelf - 7 - Math.floor(i / 3) * 9, 4.2, 0, TAU); c.fill();
      }
      c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = 2; c.lineCap = 'round';
      c.beginPath(); c.moveTo(cx - 25, yShelf - 33); c.lineTo(cx - 25, yShelf - 16); c.stroke();
      c.fillStyle = '#b8682f'; rrect(c, cx + 14, yShelf - 20, 26, 20, 5); c.fill();
      c.fillStyle = '#fdfbf6'; rrect(c, cx + 14, yShelf - 20, 26, 5, 2.5); c.fill();
      stocking(c, cx - 24, yShelf + 22, C.berry, '#fdfbf6', C.berryD);
      stocking(c, cx + 14, yShelf + 22, '#17694f', C.gold, C.pine);
    }
  }

  function renderBackground() {
    var c = bgx, k = L.k, x0 = L.x0 - 2, x1 = L.x1 + 2, i, j, t, gr, yy, xx, row, px, py, ang, len;
    var wx = L.wx0, wy = L.wy0, ww = L.wx1 - L.wx0, wh = L.wy1 - L.wy0;
    var gx = L.gx, gy = L.gy, gw = L.gw, gh = L.gh, cy = L.counterY;
    seed = 20261224;
    c.setTransform(1, 0, 0, 1, 0, 0);
    gr = c.createLinearGradient(0, 0, 0, bg.height);
    gr.addColorStop(0, '#16305a'); gr.addColorStop(1, '#0e2038');
    c.fillStyle = gr; c.fillRect(0, 0, bg.width, bg.height);
    c.setTransform(k, 0, 0, k, L.ox, 0);

    // wallpaper: a quiet diamond print
    c.fillStyle = 'rgba(248,245,238,.05)';
    for (yy = 16, row = 0; yy < cy; yy += 26, row++) {
      for (xx = Math.floor(x0 / 26) * 26 + (row % 2) * 13; xx < x1 + 26; xx += 26) {
        c.beginPath(); c.moveTo(xx, yy - 3.4); c.lineTo(xx + 3.4, yy); c.lineTo(xx, yy + 3.4); c.lineTo(xx - 3.4, yy); c.closePath(); c.fill();
      }
    }

    // shelves either side when there is room (wide screens)
    if (-L.x0 >= 132) {
      sideDecor(c, L.x0 / 2, clamp(L.LH * 0.44, wy + 74, cy - 96), true);
      sideDecor(c, L.LW + (L.x1 - L.LW) / 2, clamp(L.LH * 0.44, wy + 74, cy - 96), false);
    }

    // window frame
    c.fillStyle = '#23140b'; rrect(c, wx - 3, wy - 3, ww + 6, wh + 6, 13); c.fill();
    c.fillStyle = '#5c3820'; rrect(c, wx, wy, ww, wh, 10); c.fill();
    c.fillStyle = '#7a4d2c'; rrect(c, wx + 3, wy + 2, ww - 6, 3, 1.5); c.fill();

    // the night outside
    c.save();
    rrect(c, gx, gy, gw, gh, 4); c.clip();
    gr = c.createLinearGradient(0, gy, 0, gy + gh);
    gr.addColorStop(0, '#060f22'); gr.addColorStop(0.5, '#0d2445'); gr.addColorStop(1, '#1e4672');
    c.fillStyle = gr; c.fillRect(gx, gy, gw, gh);
    var nStars = clamp(Math.round(gw * gh / 2600), 18, 70);
    for (i = 0; i < nStars; i++) {
      c.fillStyle = 'rgba(255,248,224,' + (0.35 + prng() * 0.55).toFixed(2) + ')';
      c.beginPath(); c.arc(gx + prng() * gw, gy + prng() * gh * 0.68, 0.6 + prng() * 0.9, 0, TAU); c.fill();
    }
    var mr = clamp(gw * 0.07, 17, 30), mx = gx + gw * 0.77, my = gy + Math.max(mr + 22, gh * 0.17);
    gr = c.createRadialGradient(mx, my, mr * 0.7, mx, my, mr * 3.4);
    gr.addColorStop(0, 'rgba(255,240,190,.3)'); gr.addColorStop(1, 'rgba(255,240,190,0)');
    c.fillStyle = gr; c.beginPath(); c.arc(mx, my, mr * 3.4, 0, TAU); c.fill();
    c.fillStyle = '#fdf2c8'; c.beginPath(); c.arc(mx, my, mr, 0, TAU); c.fill();
    c.fillStyle = 'rgba(201,150,42,.2)';
    c.beginPath(); c.arc(mx - mr * 0.3, my - mr * 0.2, mr * 0.2, 0, TAU); c.moveTo(mx + mr * 0.5, my + mr * 0.3);
    c.arc(mx + mr * 0.3, my + mr * 0.3, mr * 0.15, 0, TAU); c.moveTo(mx + mr * 0.2, my - mr * 0.5); c.arc(mx + mr * 0.1, my - mr * 0.5, mr * 0.1, 0, TAU); c.fill();

    // far hill, tiny cabin, far trees
    var hy = gy + gh * 0.76;
    c.fillStyle = '#1a395c';
    c.beginPath(); c.moveTo(gx, hy + 8); c.bezierCurveTo(gx + gw * 0.25, hy - 26, gx + gw * 0.5, hy + 14, gx + gw, hy - 12);
    c.lineTo(gx + gw, gy + gh); c.lineTo(gx, gy + gh); c.closePath(); c.fill();
    for (i = 0; i < 7; i++) {
      t = 0.5 + i * 0.075 + prng() * 0.02;
      pine(c, gx + gw * t, hy + 4 - (t - 0.5) * 22, 20 + prng() * 12, '#102c40', null);
    }
    var cbx = gx + gw * 0.2, cby = hy - 8;
    c.fillStyle = '#2c1a10'; c.fillRect(cbx - 13, cby - 13, 26, 14);
    c.fillStyle = '#2c1a10'; c.fillRect(cbx + 5, cby - 25, 5, 9);
    c.fillStyle = '#8fa9c6'; c.beginPath(); c.moveTo(cbx - 17, cby - 12); c.lineTo(cbx, cby - 25); c.lineTo(cbx + 17, cby - 12); c.closePath(); c.fill();
    gr = c.createRadialGradient(cbx - 4, cby - 6, 0, cbx - 4, cby - 6, 16);
    gr.addColorStop(0, 'rgba(242,193,78,.5)'); gr.addColorStop(1, 'rgba(242,193,78,0)');
    c.fillStyle = gr; c.beginPath(); c.arc(cbx - 4, cby - 6, 16, 0, TAU); c.fill();
    c.fillStyle = '#ffd98a'; c.fillRect(cbx - 7, cby - 9, 6, 6);
    c.fillStyle = 'rgba(200,214,232,.2)';
    c.beginPath(); c.arc(cbx + 9, cby - 31, 3.4, 0, TAU); c.arc(cbx + 13, cby - 39, 4.4, 0, TAU); c.arc(cbx + 19, cby - 48, 5.6, 0, TAU); c.fill();

    // near snowbank and trees
    gr = c.createLinearGradient(0, hy + 10, 0, gy + gh);
    gr.addColorStop(0, '#3c6390'); gr.addColorStop(1, '#27476e');
    c.fillStyle = gr;
    c.beginPath(); c.moveTo(gx, hy + 30); c.quadraticCurveTo(gx + gw * 0.3, hy + 6, gx + gw * 0.6, hy + 28);
    c.quadraticCurveTo(gx + gw * 0.84, hy + 44, gx + gw, hy + 22); c.lineTo(gx + gw, gy + gh); c.lineTo(gx, gy + gh); c.closePath(); c.fill();
    pine(c, gx + gw * 0.07, hy + 40, 70, '#0d3a32', '#7396ba');
    pine(c, gx + gw * 0.93, hy + 42, 84, '#0d3a32', '#7396ba');
    pine(c, gx + gw * 0.84, hy + 46, 50, '#11463a', '#7396ba');
    // frost creeping in at the corners
    for (i = 0; i < 4; i++) {
      px = i % 2 ? gx + gw : gx; py = i < 2 ? gy + gh : gy; len = i < 2 ? 78 : 46;
      gr = c.createRadialGradient(px, py, 0, px, py, len);
      gr.addColorStop(0, 'rgba(226,240,255,.26)'); gr.addColorStop(0.5, 'rgba(226,240,255,.09)'); gr.addColorStop(1, 'rgba(226,240,255,0)');
      c.fillStyle = gr; c.beginPath(); c.arc(px, py, len, 0, TAU); c.fill();
    }
    c.restore();

    // glazing bars
    c.fillStyle = '#5c3820'; c.fillRect(gx + gw / 2 - 3, gy, 6, gh); c.fillRect(gx, gy + gh * 0.42 - 3, gw, 6);
    c.fillStyle = '#7a4d2c'; c.fillRect(gx + gw / 2 - 3, gy, 1.4, gh); c.fillRect(gx, gy + gh * 0.42 - 3, gw, 1.4);
    c.strokeStyle = 'rgba(0,0,0,.4)'; c.lineWidth = 1.5; rrect(c, gx, gy, gw, gh, 4); c.stroke();
    // sill
    c.fillStyle = 'rgba(0,0,0,.25)'; rrect(c, wx - 8, L.wy1, ww + 16, 9, 4); c.fill();
    c.fillStyle = '#6b4226'; rrect(c, wx - 9, L.wy1 - 4, ww + 18, 10, 4); c.fill();
    c.fillStyle = '#8a5a36'; c.fillRect(wx - 6, L.wy1 - 3.2, ww + 12, 1.6);

    // pine garland with fairy lights along the top of the window
    var xa = wx - 2, xb = wx + ww + 2, gyy = wy + 2, n = Math.max(2, Math.round((xb - xa) / 128)), segw = (xb - xa) / n, li = 0, ax, bx2, mxq, sag = 30, lt;
    for (i = 0; i < n; i++) {
      ax = xa + segw * i; bx2 = ax + segw; mxq = ax + segw / 2;
      c.lineCap = 'round';
      c.strokeStyle = '#0a3628'; c.lineWidth = 11; c.beginPath(); c.moveTo(ax, gyy); c.quadraticCurveTo(mxq, gyy + sag, bx2, gyy); c.stroke();
      c.strokeStyle = '#14604a'; c.lineWidth = 6; c.beginPath(); c.moveTo(ax, gyy); c.quadraticCurveTo(mxq, gyy + sag, bx2, gyy); c.stroke();
      for (j = 0; j <= 26; j++) {
        t = j / 26;
        px = (1 - t) * (1 - t) * ax + 2 * (1 - t) * t * mxq + t * t * bx2;
        py = gyy + 2 * (1 - t) * t * sag;
        ang = prng() * TAU; len = 4 + prng() * 4.5;
        c.strokeStyle = j % 3 === 0 ? '#2a9d6f' : j % 3 === 1 ? '#0f4d3a' : '#1c7558'; c.lineWidth = 1.7;
        c.beginPath(); c.moveTo(px, py); c.lineTo(px + Math.cos(ang) * len, py + Math.sin(ang) * len); c.stroke();
      }
      for (j = 0; j < 4 && li < lights.length; j++) {
        t = 0.14 + j * 0.24;
        px = (1 - t) * (1 - t) * ax + 2 * (1 - t) * t * mxq + t * t * bx2;
        py = gyy + 2 * (1 - t) * t * sag + 6;
        lt = lights[li]; lt.x = px; lt.y = py; lt.c = li % 4; lt.ph = prng() * TAU; lt.sp = 1.4 + prng() * 1.6;
        c.fillStyle = '#23140b'; c.fillRect(px - 1.5, py - 5, 3, 3);
        c.fillStyle = lt.c === 0 ? '#ff6074' : lt.c === 1 ? '#ffd66e' : lt.c === 2 ? '#60e2a8' : '#ecf4ff';
        c.beginPath(); c.ellipse(px, py, 2.6, 3.6, 0, 0, TAU); c.fill();
        li++;
      }
    }
    L.lightN = li;
    for (i = 0; i <= n; i++) { // little bows where the garland is pinned up
      px = xa + segw * i; py = gyy + 1;
      c.fillStyle = C.berry;
      c.beginPath(); c.moveTo(px, py); c.lineTo(px - 9, py - 6); c.lineTo(px - 9, py + 6); c.closePath(); c.fill();
      c.beginPath(); c.moveTo(px, py); c.lineTo(px + 9, py - 6); c.lineTo(px + 9, py + 6); c.closePath(); c.fill();
      c.fillStyle = C.berryD; c.beginPath(); c.moveTo(px - 2, py + 2); c.lineTo(px - 6, py + 13); c.lineTo(px - 1, py + 10); c.closePath(); c.fill();
      c.beginPath(); c.moveTo(px + 2, py + 2); c.lineTo(px + 6, py + 13); c.lineTo(px + 1, py + 10); c.closePath(); c.fill();
      c.fillStyle = C.gold; c.beginPath(); c.arc(px, py, 2.8, 0, TAU); c.fill();
    }

    // the counter
    gr = c.createLinearGradient(0, cy, 0, cy + 36);
    gr.addColorStop(0, '#8a5a36'); gr.addColorStop(1, '#6b4226');
    c.fillStyle = gr; c.fillRect(x0, cy, x1 - x0, 36);
    c.fillStyle = '#a06c44'; c.fillRect(x0, cy, x1 - x0, 2.2);
    c.strokeStyle = 'rgba(58,34,18,.3)'; c.lineWidth = 1;
    for (i = 0; i < 5; i++) {
      yy = cy + 5 + i * 6.4; xx = x0 + prng() * 60;
      c.beginPath(); c.moveTo(xx, yy); c.lineTo(xx + 90 + prng() * (x1 - x0), yy + prng() * 2 - 1); c.stroke();
    }
    gr = c.createLinearGradient(0, cy + 36, 0, L.LH);
    gr.addColorStop(0, '#4a2c1a'); gr.addColorStop(1, '#341e11');
    c.fillStyle = gr; c.fillRect(x0, cy + 36, x1 - x0, L.LH - cy - 36 + 4);
    c.fillStyle = 'rgba(0,0,0,.32)'; c.fillRect(x0, cy + 36, x1 - x0, 3);
    // cupboard fronts under the counter (the thumb zone)
    var fh = L.LH - (cy + 46) - 10 - L.insetCss / L.u, dw = 172, sx0;
    if (fh >= 30) {
      sx0 = L.LW / 2 - Math.ceil((L.LW / 2 - x0) / dw) * dw;
      for (xx = sx0; xx < x1; xx += dw) {
        c.strokeStyle = 'rgba(0,0,0,.3)'; c.lineWidth = 2; rrect(c, xx + 8, cy + 47, dw - 16, fh, 8); c.stroke();
        c.strokeStyle = 'rgba(160,108,68,.35)'; c.lineWidth = 1; rrect(c, xx + 9.5, cy + 48.5, dw - 19, fh - 3, 7); c.stroke();
        c.fillStyle = C.goldD; c.beginPath(); c.arc(xx + dw / 2, cy + 47 + Math.min(16, fh * 0.3), 4, 0, TAU); c.fill();
        c.fillStyle = 'rgba(255,255,255,.35)'; c.beginPath(); c.arc(xx + dw / 2 - 1.2, cy + 45.8 + Math.min(16, fh * 0.3), 1.3, 0, TAU); c.fill();
      }
    }
    // a table runner marks where the mug slides
    c.fillStyle = 'rgba(0,0,0,.22)'; rrect(c, 5, cy + 6.5, L.LW - 10, 25, 6); c.fill();
    c.fillStyle = '#0f4d3a'; rrect(c, 5, cy + 5, L.LW - 10, 25, 6); c.fill();
    c.strokeStyle = C.goldD; c.lineWidth = 1.2;
    c.beginPath(); c.moveTo(11, cy + 9.5); c.lineTo(L.LW - 11, cy + 9.5); c.moveTo(11, cy + 25.5); c.lineTo(L.LW - 11, cy + 25.5); c.stroke();
    c.fillStyle = 'rgba(248,245,238,.5)';
    var nd = Math.round((L.LW - 40) / 18), ds = (L.LW - 40) / nd;
    for (i = 0; i <= nd; i++) {
      xx = 20 + i * ds; yy = cy + 17.5;
      c.beginPath(); c.moveTo(xx, yy - 2.6); c.lineTo(xx + 2.6, yy); c.lineTo(xx, yy + 2.6); c.lineTo(xx - 2.6, yy); c.closePath(); c.fill();
    }
  }

  /* --------------------------------------------------------- drawing: the mug */
  var gradBody = ctx.createLinearGradient(-50, 0, 54, 0);
  gradBody.addColorStop(0, '#e0405a'); gradBody.addColorStop(0.42, '#c41e3a'); gradBody.addColorStop(1, '#8f1329');

  function drawFace(c, mood, lx, ly, blink, t) {
    var ex = 14, ey = -41, my = -27, s, i, a, rad, R, open, ry, pr, px, py;
    c.lineCap = 'round'; c.lineJoin = 'round';
    if (mood === M_HAPPY) {
      c.strokeStyle = C.ink; c.lineWidth = 3.2;
      c.beginPath(); c.arc(-ex, ey + 3.5, 6.5, Math.PI * 1.14, Math.PI * 1.86); c.stroke();
      c.beginPath(); c.arc(ex, ey + 3.5, 6.5, Math.PI * 1.14, Math.PI * 1.86); c.stroke();
    } else if (mood === M_STAR) {
      for (s = -1; s <= 1; s += 2) {
        starAt(c, s * ex, ey, 9, 4.2, -Math.PI / 2 + Math.sin(t * 5) * 0.2);
        c.fillStyle = '#ffe08a'; c.fill(); c.strokeStyle = C.ink; c.lineWidth = 1.5; c.stroke();
      }
    } else if (mood === M_DIZZY) {
      for (s = -1; s <= 1; s += 2) {
        c.fillStyle = '#ffffff'; c.beginPath(); c.arc(s * ex, ey, 8.6, 0, TAU); c.fill();
        c.strokeStyle = C.ink; c.lineWidth = 1.7; c.beginPath();
        for (i = 0; i <= 16; i++) {
          a = t * 9 * s + i * 0.72; rad = i * 0.42;
          if (i) c.lineTo(s * ex + Math.cos(a) * rad, ey + Math.sin(a) * rad); else c.moveTo(s * ex, ey);
        }
        c.stroke();
      }
    } else {
      R = mood === M_WORRY ? 9.2 : 8.3; open = 1 - blink; ry = Math.max(1, R * open);
      c.fillStyle = '#ffffff';
      c.beginPath(); c.ellipse(-ex, ey, R, ry, 0, 0, TAU); c.moveTo(ex + R, ey); c.ellipse(ex, ey, R, ry, 0, 0, TAU); c.fill();
      if (open > 0.4) {
        pr = mood === M_WORRY ? 3.1 : 4.3; px = lx * (R - pr - 1.1); py = (mood === M_SAD ? 0.7 : ly) * (R - pr - 1.1);
        c.fillStyle = C.ink;
        c.beginPath(); c.arc(-ex + px, ey + py, pr, 0, TAU); c.moveTo(ex + px + pr, ey + py); c.arc(ex + px, ey + py, pr, 0, TAU); c.fill();
        c.fillStyle = '#ffffff';
        c.beginPath(); c.arc(-ex + px - 1.3, ey + py - 1.4, 1.25, 0, TAU); c.moveTo(ex + px - 0.05, ey + py - 1.4);
        c.arc(ex + px - 1.3, ey + py - 1.4, 1.25, 0, TAU); c.fill();
      }
      if (mood === M_WORRY || mood === M_SAD) {
        c.strokeStyle = '#5c0a18'; c.lineWidth = 2.4;
        c.beginPath(); c.moveTo(-ex - 8, ey - 9.5); c.lineTo(-ex + 4, ey - 13.5); c.moveTo(ex + 8, ey - 9.5); c.lineTo(ex - 4, ey - 13.5); c.stroke();
      }
      if (mood === M_WORRY) { // a bead of sweat
        c.fillStyle = '#bfe3fb';
        c.beginPath(); c.moveTo(-ex - 15, ey - 13); c.quadraticCurveTo(-ex - 19.5, ey - 5, -ex - 15, ey - 4); c.quadraticCurveTo(-ex - 10.5, ey - 5, -ex - 15, ey - 13); c.fill();
      }
    }
    c.fillStyle = 'rgba(255,176,186,.55)';
    c.beginPath(); c.ellipse(-ex - 11, ey + 12, 5.6, 3.6, 0, 0, TAU); c.moveTo(ex + 16.6, ey + 12); c.ellipse(ex + 11, ey + 12, 5.6, 3.6, 0, 0, TAU); c.fill();
    c.strokeStyle = C.ink; c.lineWidth = 2.6;
    if (mood === M_HAPPY || mood === M_STAR) {
      c.fillStyle = C.ink;
      c.beginPath(); c.moveTo(-8.5, my - 2); c.quadraticCurveTo(0, my + 13, 8.5, my - 2); c.closePath(); c.fill(); c.stroke();
      c.fillStyle = '#ff8fa0'; c.beginPath(); c.ellipse(0, my + 3.4, 3.4, 2, 0, 0, TAU); c.fill();
    } else if (mood === M_WORRY) {
      c.beginPath(); c.moveTo(-7, my + 2); c.quadraticCurveTo(-3.5, my - 2, 0, my + 2); c.quadraticCurveTo(3.5, my + 6, 7, my + 2); c.stroke();
    } else if (mood === M_DIZZY) {
      c.fillStyle = C.ink; c.beginPath(); c.ellipse(0, my + 2, 3.6, 4.6, 0, 0, TAU); c.fill();
    } else if (mood === M_SAD) {
      c.beginPath(); c.moveTo(-6, my + 4.5); c.quadraticCurveTo(0, my - 1.5, 6, my + 4.5); c.stroke();
    } else {
      c.beginPath(); c.moveTo(-6.5, my); c.quadraticCurveTo(0, my + 6.5, 6.5, my); c.stroke();
    }
  }

  function drawMug(c, w, mood, lx, ly, blink, t, pileN) {
    var a = w / 2, b = a * 0.85, topY = -MUG_H + RIM_RY, i, n, zx, step, sc, px, py, ps = w / MUG_W;
    c.lineCap = 'round'; c.lineJoin = 'round';
    // handle
    c.strokeStyle = '#6f0d1f'; c.lineWidth = 12.5;
    c.beginPath(); c.moveTo(a - 7, topY + 18); c.bezierCurveTo(a + 27, topY + 10, a + 27, -13, b - 5, -17); c.stroke();
    c.strokeStyle = '#b01a34'; c.lineWidth = 7.5; c.stroke();
    // body
    c.beginPath(); c.moveTo(-a, topY);
    c.quadraticCurveTo(-a + 0.5, -24, -b, -13); c.quadraticCurveTo(-b + 1, 0, -b + 13, 0);
    c.lineTo(b - 13, 0); c.quadraticCurveTo(b - 1, 0, b, -13); c.quadraticCurveTo(a - 0.5, -24, a, topY); c.closePath();
    c.fillStyle = gradBody; c.fill();
    c.strokeStyle = '#6f0d1f'; c.lineWidth = 1.6; c.stroke();
    // knitted trim
    c.strokeStyle = 'rgba(248,245,238,.92)'; c.lineWidth = 1.9;
    zx = -b + 8; n = Math.max(4, Math.round((2 * b - 16) / 7)); step = (2 * b - 16) / n;
    c.beginPath(); c.moveTo(zx, -8);
    for (i = 1; i <= n; i++) c.lineTo(zx + step * i, i % 2 ? -13.5 : -8);
    c.stroke();
    // shine
    c.strokeStyle = 'rgba(255,255,255,.22)'; c.lineWidth = 5;
    c.beginPath(); c.moveTo(-a + 8, topY + 16); c.quadraticCurveTo(-a + 7.5, -32, -b + 9, -23); c.stroke();
    drawFace(c, mood, lx, ly, blink, t);
    // rim and cocoa
    c.fillStyle = C.snow; c.beginPath(); c.ellipse(0, topY, a, RIM_RY, 0, 0, TAU); c.fill();
    c.strokeStyle = '#a9b9cc'; c.lineWidth = 1.2; c.stroke();
    c.fillStyle = '#5c3a22'; c.beginPath(); c.ellipse(0, topY + 0.8, a - 5.5, RIM_RY - 3.2, 0, 0, TAU); c.fill();
    c.strokeStyle = '#80563a'; c.lineWidth = 1.5;
    c.beginPath(); c.ellipse(-a * 0.18, topY + 0.8, a * 0.36, 2.2, 0, Math.PI * 1.05, Math.PI * 1.9); c.stroke();
    // marshmallow pile
    for (i = 0; i < pileN; i++) {
      sc = pileAge[i] < 0.24 ? Math.max(0, easeOutBack(pileAge[i] / 0.24)) : 1;
      px = PILE_X[i] * ps; py = topY + PILE_Y[i];
      c.fillStyle = pileKind[i] ? '#e79fb1' : '#c3d0e0';
      c.beginPath(); c.ellipse(px, py + 1.2, 9.6 * sc, 7.6 * sc, PILE_R[i], 0, TAU); c.fill();
      c.fillStyle = pileKind[i] ? '#ffdfe6' : '#fdfbf6';
      c.beginPath(); c.ellipse(px, py, 9.4 * sc, 7.2 * sc, PILE_R[i], 0, TAU); c.fill();
      c.strokeStyle = pileKind[i] ? '#d58a9d' : '#9fb1c7'; c.lineWidth = 1; c.stroke();
      c.fillStyle = '#ffffff';
      c.beginPath(); c.ellipse(px - 1.5 * sc, py - 2.6 * sc, 4.6 * sc, 2 * sc, PILE_R[i], 0, TAU); c.fill();
    }
    // front lip of the rim, over the pile
    c.strokeStyle = C.snow; c.lineWidth = 3.4;
    c.beginPath(); c.ellipse(0, topY, a - 1.7, RIM_RY - 1.7, 0, 0.05 * Math.PI, 0.95 * Math.PI); c.stroke();
  }

  /* --------------------------------------------------------- particles & pops */
  function emit(kind, x, y, vx, vy, grav, life, size, col) {
    var p = parts[pNext]; pNext = (pNext + 1) % PMAX;
    p.on = true; p.k = kind; p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.g = grav; p.life = p.max = life; p.s = size; p.col = col;
    p.rot = Math.random() * TAU; p.vr = (Math.random() - 0.5) * 12;
  }
  function count(n) { return reduce ? Math.ceil(n * 0.4) : n; }
  function splash(x, y, n) {
    var i, a, sp;
    for (i = count(n); i > 0; i--) {
      a = -Math.PI / 2 + rr(-1.05, 1.05); sp = rr(130, 300);
      emit(P_DROP, x + rr(-14, 14), y, Math.cos(a) * sp, Math.sin(a) * sp, 980, rr(0.34, 0.6), rr(2.2, 4.2), i % 3 ? '#7a4a2a' : '#9a6540');
    }
  }
  function sparkle(x, y, n, col) {
    var i, a, sp;
    for (i = count(n); i > 0; i--) {
      a = rr(0, TAU); sp = rr(40, 210);
      emit(P_SPARK, x, y, Math.cos(a) * sp, Math.sin(a) * sp - 40, 160, rr(0.4, 0.85), rr(3.5, 7), col);
    }
  }
  function dust(x, y, n) {
    var i;
    for (i = count(n); i > 0; i--) emit(P_DUST, x + rr(-8, 8), y + rr(-6, 4), rr(-70, 70), rr(-80, -10), 0, rr(0.45, 0.8), rr(4.5, 8), i % 2 ? '#4a5060' : '#2c303a');
  }
  function shards(x, y, n) {
    var i, a, sp;
    for (i = count(n); i > 0; i--) {
      a = -Math.PI / 2 + rr(-1.3, 1.3); sp = rr(120, 280);
      emit(P_SHARD, x, y, Math.cos(a) * sp, Math.sin(a) * sp, 900, rr(0.4, 0.75), rr(4, 7.5), i % 2 ? '#c2e5fb' : '#f4fbff');
    }
  }
  function crumbs(x, y, n, col) {
    var i, a, sp;
    for (i = count(n); i > 0; i--) {
      a = -Math.PI / 2 + rr(-1.2, 1.2); sp = rr(90, 240);
      emit(P_DROP, x + rr(-10, 10), y, Math.cos(a) * sp, Math.sin(a) * sp, 900, rr(0.4, 0.7), rr(2.6, 4.6), col);
    }
  }
  function updateParticles(dt) {
    var i, p;
    for (i = 0; i < PMAX; i++) {
      p = parts[i]; if (!p.on) continue;
      p.life -= dt; if (p.life <= 0) { p.on = false; continue; }
      p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
      if (p.k === P_DUST) { p.vx *= Math.exp(-3 * dt); p.vy *= Math.exp(-3 * dt); }
    }
  }
  function drawParticles() {
    var i, p, q, s, base = false;
    for (i = 0; i < PMAX; i++) {
      p = parts[i]; if (!p.on) continue;
      q = p.life / p.max;
      ctx.fillStyle = p.col;
      if (p.k === P_DROP) {
        if (!base) { setT(0, 0, 0, 1, 1); base = true; }
        ctx.globalAlpha = q < 0.3 ? q / 0.3 : 1;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.s * (0.5 + 0.5 * q), 0, TAU); ctx.fill();
      } else if (p.k === P_DUST) {
        if (!base) { setT(0, 0, 0, 1, 1); base = true; }
        ctx.globalAlpha = q * 0.6;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.s * (1.9 - q), 0, TAU); ctx.fill();
      } else if (p.k === P_SPARK) {
        base = false; setT(p.x, p.y, p.rot, 1, 1);
        ctx.globalAlpha = q < 0.5 ? q * 2 : 1; s = p.s * (0.45 + 0.55 * q);
        ctx.beginPath(); ctx.moveTo(0, -s); ctx.quadraticCurveTo(0, 0, s, 0); ctx.quadraticCurveTo(0, 0, 0, s);
        ctx.quadraticCurveTo(0, 0, -s, 0); ctx.quadraticCurveTo(0, 0, 0, -s); ctx.fill();
      } else {
        base = false; setT(p.x, p.y, p.rot, 1, 1);
        ctx.globalAlpha = q < 0.4 ? q / 0.4 : 1; s = p.s;
        ctx.beginPath(); ctx.moveTo(0, -s); ctx.lineTo(s * 0.55, s * 0.6); ctx.lineTo(-s * 0.55, s * 0.5); ctx.closePath(); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }
  function popup(text, x, y, col, size) {
    var p = pops[popNext], i, q, qy, pass, gapY = size >= 2 ? 30 : 24, num = /\d/.test(text), hw = 46;
    popNext = (popNext + 1) % POPMAX;
    try { // keep the whole label on the play field, however long it is
      ctx.font = num ? NFONTS[size] : FONTS[size];
      hw = Math.max(hw, ctx.measureText(text).width * 0.56 + 6);
    } catch (e) { /* keep the default */ }
    x = hw * 2 >= L.LW ? L.LW / 2 : clamp(x, hw, L.LW - hw);
    for (pass = 0; pass < 3; pass++) { // step above any pop-up that is still fresh, so they stack and do not overprint
      for (i = 0; i < POPMAX; i++) {
        q = pops[i];
        if (!q.on || q === p || q.max - q.life > 0.7 || Math.abs(q.x - x) > 110) continue;
        qy = q.y - popRise(q.life / q.max); // where that label is drawn right now
        if (Math.abs(qy - y) < gapY) y = qy - gapY;
      }
    }
    p.on = true; p.text = text; p.num = num; p.x = x; p.y = Math.max(y, L.wy0 + 30); p.col = col; p.size = size;
    p.life = p.max = size >= 2 ? 1.25 : 0.9;
  }
  function popRise(left) { return (reduce ? 14 : 38) * (1 - left * left); } // how far a label has floated up; left = share of its life remaining
  function updatePops(dt) {
    var i, p;
    for (i = 0; i < POPMAX; i++) { p = pops[i]; if (p.on) { p.life -= dt; if (p.life <= 0) p.on = false; } }
  }
  function drawPops() {
    var i, p, age, sc, yo;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    for (i = 0; i < POPMAX; i++) {
      p = pops[i]; if (!p.on) continue;
      age = 1 - p.life / p.max;
      yo = -popRise(p.life / p.max);
      sc = reduce ? 1 : age < 0.12 ? 0.5 + age / 0.12 * 0.7 : age < 0.24 ? 1.2 - (age - 0.12) / 0.12 * 0.2 : 1;
      setT(p.x, p.y + yo, 0, sc, sc);
      ctx.globalAlpha = p.life < 0.25 ? p.life / 0.25 : 1;
      ctx.font = p.num ? NFONTS[p.size] : FONTS[p.size];
      ctx.lineWidth = 4.5; ctx.strokeStyle = 'rgba(8,18,32,.9)'; ctx.strokeText(p.text, 0, 0);
      ctx.fillStyle = p.col; ctx.fillText(p.text, 0, 0);
    }
    ctx.globalAlpha = 1;
  }

  /* ------------------------------------------------------------------ banners */
  function banner(title, sub, dur) { g.bannerTitle = title; g.bannerSub = sub; g.bannerT = g.bannerDur = dur; }
  function drawBanner() {
    if (g.bannerT <= 0) return;
    var age = g.bannerDur - g.bannerT, a = 1, sc = 1, q, hw = Math.min(150, L.LW / 2 - 34), hh = g.bannerSub ? 34 : 26, s;
    if (age < 0.26) { q = age / 0.26; a = q; sc = reduce ? 1 : 0.55 + 0.45 * easeOutBack(q); }
    if (g.bannerT < 0.3) a = g.bannerT / 0.3;
    ctx.globalAlpha = a;
    setT(L.LW / 2, L.bannerY, 0, sc, sc);
    ctx.fillStyle = '#7a0f22';
    for (s = -1; s <= 1; s += 2) {
      ctx.beginPath(); ctx.moveTo(s * (hw - 8), -hh + 10); ctx.lineTo(s * (hw + 20), -hh + 10); ctx.lineTo(s * (hw + 10), 10);
      ctx.lineTo(s * (hw + 20), hh + 10); ctx.lineTo(s * (hw - 8), hh + 10); ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = 'rgba(0,0,0,.25)'; rrect(ctx, -hw, -hh + 3, hw * 2, hh * 2, 9); ctx.fill();
    ctx.fillStyle = C.berry; rrect(ctx, -hw, -hh, hw * 2, hh * 2, 9); ctx.fill();
    ctx.strokeStyle = C.gold; ctx.lineWidth = 1.6; rrect(ctx, -hw + 4.5, -hh + 4.5, hw * 2 - 9, hh * 2 - 9, 6); ctx.stroke();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = C.snow; ctx.font = FONTS[3];
    ctx.fillText(g.bannerTitle, 0, g.bannerSub ? -9 : 1, hw * 2 - 30);
    // The line under the name carries the wave number, so it uses the body font (the display face draws a tiny raised zero).
    if (g.bannerSub) { ctx.fillStyle = '#ffe08a'; ctx.font = NFONTS[1]; ctx.fillText(g.bannerSub, 0, 19); }
    ctx.globalAlpha = 1;
  }

  /* --------------------------------------------------------------------- game */
  function setState(s) {
    g.state = s;
    stage.setAttribute('data-state', s);
  }
  function showScreen(name) {
    var k, btn;
    for (k in screens) if (screens[k]) screens[k].hidden = k !== name;
    btn = name === 'title' ? btnPlay : name === 'pause' ? btnResume : name === 'over' ? btnAgain : null;
    if (btn) { try { btn.focus({ preventScroll: true }); } catch (e) { /* older browsers */ } }
    else if (document.activeElement && document.activeElement.blur && document.activeElement !== document.body) {
      try { document.activeElement.blur(); } catch (e2) { /* fine */ }
    }
  }
  function say(msg) { if (elLive) elLive.textContent = msg; }

  function syncHud() {
    var i;
    if (hudC.score !== g.score) {
      hudC.score = g.score;
      if (elScore) {
        elScore.textContent = fmt(g.score);
        elScore.classList.toggle('is-long', g.score >= 100000);
        if (!reduce && elScore.animate && g.score > 0) {
          try { elScore.animate([{ transform: 'scale(1.16)' }, { transform: 'scale(1)' }], { duration: 170, easing: 'ease-out' }); } catch (e) { /* no WAAPI */ }
        }
      }
    }
    if (hudC.lives !== g.lives) {
      hudC.lives = g.lives;
      for (i = 0; i < hearts.length; i++) hearts[i].classList.toggle('is-lost', i >= g.lives);
      if (elLives) elLives.setAttribute('aria-label', 'Lives: ' + g.lives);
    }
    if (hudC.mult !== g.mult) {
      hudC.mult = g.mult;
      if (elMult) {
        elMult.textContent = 'x' + g.mult; elMult.classList.toggle('is-on', g.mult > 1);
        if (!reduce && elMult.animate && g.mult > 1) {
          try { elMult.animate([{ transform: 'scale(1.5)' }, { transform: 'scale(1)' }], { duration: 260, easing: 'ease-out' }); } catch (e2) { /* no WAAPI */ }
        }
      }
    }
    if (hudC.wave !== g.wave) {
      hudC.wave = g.wave;
      if (elWave) elWave.textContent = 'Wave ' + Math.max(1, g.wave);
    }
  }

  function resetGame() {
    var i;
    g.score = 0; g.lives = 3; g.wave = 0; g.t = 0; g.mult = 1; g.streak = 0; g.caught = 0; g.pile = 0; g.fullT = 0;
    g.power = 0; g.invuln = 0; g.dizzy = 0; g.happyT = 0; g.sadT = 0; g.shake = 0; g.ending = 0; g.freeze = 0;
    g.consecHaz = 0; g.lastX = L.LW / 2; g.moved = 0; g.bannerT = 0; g.newBest = false;
    for (i = 0; i < IMAX; i++) items[i].on = false;
    for (i = 0; i < PMAX; i++) parts[i].on = false;
    for (i = 0; i < POPMAX; i++) pops[i].on = false;
    mug.x = L.LW / 2; mug.vx = 0; mug.kv = 0; mug.w = MUG_W; mug.sq = 0; mug.sqv = 0; mug.tilt = 0; mug.threat = false;
    ptr.id = -1; ptr.mode = 0; keys.l = keys.r = false; ctl = 0;
  }

  function startWave(n) {
    var d, late = Math.max(0, n - 3);
    g.wave = n; g.phase = 0; g.phaseT = n === 1 ? 1.5 : 1.9; g.waveT = 0; g.spawnN = 0; g.hits = 0; g.misses = 0;
    g.hazN = 0; g.hazMax = n === 1 ? 2 : 99; // nobody loses all three lives in the warm-up
    // The first three waves are the gentle ones. After that everything keeps tightening, wave after wave,
    // until even a sharp grown-up runs out of lives: faster falls, a busier sky, coal that is better aimed
    // and lands closer to the treats, and fewer gingerbread hearts to patch things up.
    g.fallT = Math.max(0.62, 3.1 * Math.pow(0.85, n - 1));
    g.gap = Math.max(0.24, Math.pow(0.865, n - 1));
    g.haz = Math.min(0.44, 0.07 + 0.065 * (n - 1));
    g.aim = n <= 3 ? 0.15 * n : Math.min(0.65, 0.45 + 0.04 * late);
    g.iceP = n < 2 ? 0 : Math.min(0.5, 0.24 + 0.05 * (n - 2));
    g.safeX = Math.max(64, 96 - 4 * late);
    g.safeT = Math.max(0.36, 0.55 - 0.025 * late);
    g.hazRun = n < 5 ? 1 : n < 9 ? 2 : 3;
    g.powerDur = n <= 4 ? POWER_T : Math.max(4.5, POWER_T - 0.5 * (n - 4)); // star power runs out sooner in the late waves
    g.waveDur = d = n === 1 ? 17 : 20;
    g.heartOk = n >= 2 && Math.random() < (n <= 3 ? 0.8 : n <= 6 ? 0.45 : 0.2); g.heartDone = false;
    schedN = 0;
    sched(T_MINT, n === 1 ? d * 0.26 : rr(0.12, 0.34) * d);
    sched(T_STAR, n === 1 ? d * 0.6 : rr(0.36, 0.62) * d);
    sched(T_CANE, n === 1 ? d * 0.8 : rr(0.66, 0.78) * d);
    if (n >= 3) sched(T_CANE, rr(0.84, 0.95) * d);
    if (n >= 5) sched(T_MINT, rr(0.5, 0.64) * d);
    banner(WAVE_NAMES[Math.min(n, WAVE_NAMES.length) - 1], 'Wave ' + n, g.phaseT + 0.35);
    say('Wave ' + n);
    if (n > 1) sfx.wave();
  }
  function sched(type, t) { if (schedN < schedT.length) { schedT[schedN] = t; schedType[schedN] = type; schedDone[schedN] = 0; schedN++; } }

  function conflict(x, ta, good) {
    var i, it;
    for (i = 0; i < IMAX; i++) {
      it = items[i];
      if (it.on && it.st <= S_HANG && it.good !== good && Math.abs(it.ta - ta) < g.safeT && Math.abs(it.x0 - x) < g.safeX) return true;
    }
    return false;
  }
  function walkX() {
    var hi = L.LW - EDGE_R, step = (hi - EDGE) * Math.min(0.56, 0.34 + 0.035 * g.wave), x = g.lastX + rr(-step, step);
    if (x < EDGE) x = EDGE + (EDGE - x) * 0.6;
    if (x > hi) x = hi - (x - hi) * 0.6;
    return clamp(x, EDGE, hi);
  }
  function place(type, fx) {
    var d = DEF[type], hang = type === T_ICE ? ICE_HANG : 0, D = g.fallT * d.slow, ta = g.t + hang + D, x = fx, tries = 0, i, it = null, dist;
    if (fx >= 0) {
      if (x < EDGE || x > L.LW - EDGE_R || conflict(x, ta, d.good)) return null;
    } else {
      for (;;) {
        if (d.good) x = tries === 0 ? walkX() : rr(EDGE, L.LW - EDGE_R);
        else x = tries < 2 ? clamp((Math.random() < g.aim ? mug.x : g.lastX) + rr(-64, 64), EDGE, L.LW - EDGE_R) : rr(EDGE, L.LW - EDGE_R);
        if (!conflict(x, ta, d.good)) break;
        if (++tries >= 6) return null;
      }
    }
    for (i = 0; i < IMAX; i++) if (!items[i].on) { it = items[i]; break; }
    if (!it) return null;
    it.on = true; it.type = type; it.good = d.good; it.r = d.r; it.st = S_FALL; it.t = 0; it.ta = ta; it.em = 0;
    it.x = it.x0 = x; it.y = L.wy0 + 8; it.vx = 0; it.life = it.max = 1; it.hang = 0; it.ly = rr(8, 24);
    it.wa = d.wa * rr(0.7, 1.3); it.wf = d.wf * rr(0.8, 1.2); it.wp = rr(0, TAU);
    it.rot = d.rock ? 0 : rr(0, TAU); it.vr = d.spin * (Math.random() < 0.5 ? -1 : 1);
    if (it.wa) it.x0 = clamp(it.x0, EDGE - 10 + it.wa, L.LW - EDGE_R + 10 - it.wa);
    if (type === T_ICE) {
      it.st = S_HANG; it.hang = ICE_HANG; it.y = L.hangY; it.rot = 0; it.vr = 0;
      dist = L.rimY - it.y; it.vy = 0.3 * dist / D; it.ay = 1.4 * dist / (D * D);
    } else {
      dist = L.rimY - it.y; it.vy = dist / D; it.ay = 0;
    }
    return it;
  }
  function spawnNext() {
    var n = g.wave, i, type = -1, si = -1, heart = false, it, r, x2;
    for (i = 0; i < schedN; i++) if (!schedDone[i] && g.waveT >= schedT[i]) { type = schedType[i]; si = i; break; }
    if (type < 0 && g.heartOk && !g.heartDone && g.lives < 3 && g.waveT > g.waveDur * 0.35) { type = T_HEART; heart = true; }
    if (type < 0) {
      if (n === 1 && g.spawnN === 6) type = T_COAL;
      else if (!(n === 1 && g.spawnN < 6) && g.hazN < g.hazMax && g.consecHaz < g.hazRun && Math.random() < g.haz) type = Math.random() < g.iceP ? T_ICE : T_COAL;
      else { r = Math.random(); type = r < 0.5 ? T_MS : r < 0.85 ? T_MM : T_ML; }
    }
    it = place(type, -1);
    if (!it) return false;
    if (si >= 0) schedDone[si] = 1;
    if (heart) g.heartDone = true;
    g.spawnN++;
    if (it.good) { g.consecHaz = 0; g.lastX = it.x0; } else { g.consecHaz++; g.hazN++; }
    if (type <= T_ML && n >= 3 && Math.random() < Math.min(0.26, 0.1 + 0.02 * n)) { // a matching pair
      x2 = it.x0 + (it.x0 > L.LW / 2 ? -1 : 1) * rr(50, 62);
      place(Math.random() < 0.6 ? T_MS : T_MM, x2);
    }
    return true;
  }

  function breakStreak() { g.mult = 1; g.streak = 0; }
  function multUp(y) {
    g.mult++;
    popup('x' + g.mult + '!', mug.x, y - 46, C.gold, 3);
    sfx.mult();
  }
  function addPile(kind) {
    if (g.fullT > 0 || g.pile >= 10) return;
    pileKind[g.pile] = kind; pileAge[g.pile] = 0; g.pile++;
    if (g.pile === 10) g.fullT = 0.45;
  }
  function mugFull() {
    var bonus = 100 * g.mult;
    g.score += bonus; g.pile = 0; g.happyT = 0.9; mug.sqv += 5; g.shake = Math.max(g.shake, 0.12);
    popup('Mug full! +' + bonus, mug.x, L.rimY - 58, C.gold, 2);
    sparkle(mug.x, L.rimY - 14, 18, '#ffe08a'); crumbs(mug.x, L.rimY - 8, 8, '#fdfbf6');
    sfx.full();
  }

  function onCatch(it) {
    var t = it.type, pts = 0, x = it.x, y = L.rimY - 10, col = C.snow, size = 1;
    it.on = false;
    if (t <= T_ML) {
      pts = DEF[t].pts * g.mult; g.streak++; g.caught++;
      addPile(t === T_ML ? 1 : 0);
      splash(mug.x + (x - mug.x) * 0.6, L.rimY - 2, t === T_ML ? 10 : t === T_MM ? 7 : 5);
      sfx.plop(t, g.streak);
      if (g.mult > 1) col = '#ffe08a';
      if (g.streak % 10 === 0 && g.mult < 5) multUp(y);
    } else if (t === T_CANE) {
      pts = 75 * g.mult; col = C.pink; size = 2;
      sparkle(x, y, 9, '#ff6b81'); sparkle(x, y, 6, '#ffffff'); sfx.cane();
    } else if (t === T_STAR) {
      pts = 30 * g.mult; col = '#ffe08a'; g.power = g.powerMax = g.powerDur; g.shake = Math.max(g.shake, 0.1);
      sparkle(x, y, 16, '#ffe08a'); sfx.star();
      popup('Star power!', mug.x, y - 50, C.gold, 2);
    } else if (t === T_MINT) {
      pts = 20 * g.mult; col = C.pink;
      sparkle(x, y, 8, '#ff6b81'); sparkle(x, y, 5, '#ffffff'); sfx.mint();
      if (g.mult < 5) multUp(y); else pts += 50;
    } else {
      sparkle(x, y, 12, C.pink);
      if (g.lives < 3) { g.lives++; popup('+1 life!', mug.x, y - 46, C.pink, 2); sfx.life(); }
      else { pts = 100 * g.mult; col = C.pink; size = 2; sfx.cane(); }
    }
    g.score += pts;
    if (pts) popup('+' + pts, x, y - 4, col, size);
    mug.sqv += t === T_ML ? 4.4 : 3.3;
    g.happyT = 0.5;
  }

  function onHit(it) {
    var lose;
    if (g.power > 0) { // star power: hazards bounce off
      it.st = S_FLY; it.vx = (it.x >= mug.x ? 1 : -1) * rr(150, 270); it.vy = -rr(380, 520); it.vr = rr(-9, 9); it.life = 1.4;
      g.score += 5; popup('+5', it.x, L.rimY - 18, '#ffe08a', 0);
      sparkle(it.x, L.rimY - 6, 6, '#ffe08a'); sfx.ting(); mug.sqv += 2;
      return true;
    }
    if (g.invuln > 0) return false;
    it.on = false;
    g.lives--; g.hits++; g.dizzy = 1.15; g.invuln = 1.8; g.shake = 0.36; g.fullT = 0;
    breakStreak();
    mug.sqv += 5.5;
    if (it.type === T_COAL) dust(it.x, L.rimY - 4, 12); else shards(it.x, L.rimY - 4, 10);
    lose = Math.min(2, g.pile);
    if (lose) { g.pile -= lose; crumbs(mug.x, L.rimY - 8, lose * 4, '#fdfbf6'); }
    popup(g.lives > 0 ? 'Ouch!' : 'Oh no!', mug.x, L.rimY - 46, C.pink, 2);
    sfx.hit(); buzz(40);
    if (g.lives <= 0) { g.ending = 1.15; g.dizzy = 3; g.power = 0; sfx.over(); }
    return true;
  }

  function onLand(it) {
    var t = it.type;
    it.y = L.counterY + it.ly;
    if (t === T_COAL) { it.on = false; dust(it.x, it.y - 4, 7); sfx.thud(); return; }
    if (t === T_ICE) { it.on = false; shards(it.x, it.y - 6, 8); sfx.tink(); return; }
    it.st = S_LAND; it.life = it.max = t <= T_ML ? 0.75 : 0.5;
    if (t <= T_ML && g.ending <= 0 && g.state === 'playing') {
      g.misses++;
      if (g.mult > 1) popup('Streak lost', it.x, it.y - 30, C.frost, 0);
      breakStreak(); g.sadT = 0.7; sfx.miss();
    }
  }

  function updateItems(dt) {
    var i, it, d, prevY, top, bot, dx, dy, dd, half = mug.w / 2, near = 1e9, tx = 0, ty = 0, threat = false, f;
    for (i = 0; i < IMAX; i++) {
      it = items[i]; if (!it.on) continue;
      it.t += dt;
      if (it.st === S_HANG) {
        it.hang -= dt;
        if (it.hang <= 0) it.st = S_FALL;
      } else if (it.st === S_FALL) {
        d = DEF[it.type]; prevY = it.y;
        it.y += (it.vy + 0.5 * it.ay * dt) * dt; it.vy += it.ay * dt;
        if (it.wa) it.x = clamp(it.x0 + Math.sin(it.t * it.wf + it.wp) * it.wa * (reduce ? 0.5 : 1), 14, L.LW - 14);
        if (d.rock) it.rot = Math.sin(it.t * it.wf * 0.9 + it.wp) * d.spin; else it.rot += it.vr * dt;
        if (it.type === T_STAR && !reduce) {
          it.em += dt;
          if (it.em > 0.075) { it.em = 0; emit(P_SPARK, it.x + rr(-8, 8), it.y + rr(-6, 6), rr(-20, 20), rr(-30, 10), 60, rr(0.35, 0.6), rr(2.5, 4.5), '#ffe08a'); }
        }
        if (g.ending <= 0 && g.state === 'playing') {
          top = L.rimY - it.r * 0.7; bot = L.rimY + (it.good ? 26 : 12); // treats can still be scooped a little late; hazards that have passed the rim are harmless
          if (it.y >= top && prevY <= bot) {
            dx = Math.abs(it.x - mug.x);
            if (it.good) { if (dx <= half + it.r * 0.5) { onCatch(it); continue; } }
            else if (dx <= half - it.r * 0.3) { if (onHit(it)) continue; }
          }
        }
        if (it.y >= L.counterY + it.ly) { onLand(it); continue; }
      } else if (it.st === S_LAND) {
        it.life -= dt; if (it.life <= 0) it.on = false;
        continue;
      } else {
        it.vy += 1500 * dt; it.x += it.vx * dt; it.y += it.vy * dt; it.rot += it.vr * dt; it.life -= dt;
        if (it.life <= 0 || it.y > L.LH + 60) it.on = false;
        continue;
      }
      if (it.y < L.rimY) { // what is the mug watching?
        dx = it.x - mug.x; dy = L.rimY - it.y; dd = dy + Math.abs(dx) * 0.6;
        if (dd < near) { near = dd; tx = dx; ty = dy; }
        if (!it.good && dy < 250 && Math.abs(dx) < half + 44 && g.power <= 0) threat = true;
      }
    }
    mug.threat = threat;
    f = 1 - Math.exp(-dt * 10);
    if (near < 1e8) { mug.lx += (clamp(tx / 110, -1, 1) - mug.lx) * f; mug.ly += (clamp(-ty / 170, -1, -0.1) - mug.ly) * f; }
    else { mug.lx += (0 - mug.lx) * f; mug.ly += (-0.25 - mug.ly) * f; }
  }
  function anyFalling() {
    var i;
    for (i = 0; i < IMAX; i++) if (items[i].on && items[i].st <= S_HANG) return true;
    return false;
  }

  function updateMug(dt, playing) {
    var targetW = g.power > 0 ? MUG_WIDE : MUG_W, half, minX, maxX, nx, raw, dir, vmax, n, h, i, v, tt;
    mug.w += (targetW - mug.w) * (1 - Math.exp(-dt * 12));
    half = mug.w / 2; minX = half + 6; maxX = L.LW - half - 34; nx = mug.x;
    if (playing) {
      if (ctl === 1 && ptr.mode) {
        if (ptr.mode === 1) ptr.off *= Math.exp(-dt * 30);          // glide under the finger, then stay there
        raw = ptr.x + ptr.off; nx = clamp(raw, minX, maxX);
        if (ptr.mode === 2 && nx !== raw) ptr.off += nx - raw;       // trackpad style: no dead travel at the edges
        mug.kv = 0;
      } else if (ctl === 2) {
        dir = keys.l && keys.r ? keys.last : keys.l ? -1 : keys.r ? 1 : 0;
        vmax = Math.max(580, L.LW * 1.5); v = mug.kv;
        if (dir) {
          if (dir * mug.kv < 0) mug.kv *= Math.exp(-dt * 26);
          mug.kv = clamp(mug.kv + dir * 5600 * dt, -vmax, vmax);
        } else mug.kv *= Math.exp(-dt * 13);
        nx = mug.x + (v + mug.kv) * 0.5 * dt; // average of old and new speed: the same travel at 30, 60 or 120 Hz
        if (nx < minX) { nx = minX; mug.kv = 0; } else if (nx > maxX) { nx = maxX; mug.kv = 0; }
      }
    } else if (g.state === 'title' && !reduce) {
      nx = L.LW / 2 + Math.sin(T * 0.9) * Math.min(46, L.LW * 0.1);
    }
    nx = clamp(nx, minX, maxX);
    v = dt > 0 ? (nx - mug.x) / dt : 0;
    if (playing) g.moved += Math.abs(nx - mug.x);
    mug.vx += (v - mug.vx) * (1 - Math.exp(-dt * 16));
    mug.x = nx;
    tt = reduce ? 0 : clamp(mug.vx / 1100, -1, 1) * 0.17 + (g.dizzy > 0 ? Math.sin(T * 13) * 0.075 * Math.min(1, g.dizzy) : 0);
    mug.tilt += (tt - mug.tilt) * (1 - Math.exp(-dt * 14));
    n = Math.max(1, Math.ceil(dt * 120)); h = dt / n;
    for (i = 0; i < n; i++) { mug.sqv += (-460 * mug.sq - 22 * mug.sqv) * h; mug.sq += mug.sqv * h; }
    mug.blinkT -= dt; if (mug.blinkT <= 0) mug.blinkT = rr(2.2, 5);
    mug.blink = mug.blinkT < 0.14 ? Math.sin(mug.blinkT / 0.14 * Math.PI) : 0;
    for (i = 0; i < g.pile; i++) pileAge[i] += dt;
  }

  function finishGame() {
    setState('over');
    g.newBest = g.score > g.best;
    if (g.newBest) { g.best = g.score; lsSet(KEY_BEST, String(g.best)); }
    g.dizzy = 0; g.sadT = 0; g.power = 0; g.invuln = 0;
    var t = $('overTitle'), line = $('overLine'), sc = $('overScore'), be = $('overBest'), nb = $('overNew'), bt = $('bestTitle');
    if (t) t.textContent = g.score === 0 ? 'Brrr! Try again?' : g.newBest ? 'Sweet victory!' : OVER_TITLES[Math.floor(Math.random() * OVER_TITLES.length)];
    if (line) line.textContent = 'You caught ' + g.caught + (g.caught === 1 ? ' marshmallow' : ' marshmallows') + ' and reached wave\u00a0' + g.wave + '.';
    if (sc) sc.textContent = fmt(g.score);
    if (be) be.textContent = fmt(g.best);
    if (nb) nb.hidden = !g.newBest;
    if (bt) bt.textContent = fmt(g.best);
    showScreen('over');
    say('Game over. Score ' + g.score + '. Best ' + g.best + '.');
    if (g.newBest) { sfx.best(); sparkle(mug.x, L.rimY - 30, 22, '#ffe08a'); }
  }

  function updatePlay(dt) {
    g.t += dt;
    if (g.power > 0) g.power -= dt;
    if (g.invuln > 0) g.invuln -= dt;
    if (g.dizzy > 0) g.dizzy -= dt;
    if (g.happyT > 0) g.happyT -= dt;
    if (g.sadT > 0) g.sadT -= dt;
    if (g.shake > 0) g.shake -= dt;
    if (g.bannerT > 0) g.bannerT -= dt;
    updateMug(dt, g.ending <= 0);
    if (g.ending > 0) {
      g.ending -= dt;
      if (g.ending <= 0) { updateItems(dt); finishGame(); syncHud(); return; }
    } else if (g.phase === 0) {
      g.phaseT -= dt;
      if (g.phaseT <= 0) { g.phase = 1; g.waveT = 0; g.spawnT = 0.1; }
    } else if (g.phase === 1) {
      g.waveT += dt; g.spawnT -= dt;
      if (g.waveT >= g.waveDur) { g.phase = 2; g.phaseT = 0.5; }
      else if (g.spawnT <= 0) g.spawnT = Math.max(0.02, g.spawnT + (spawnNext() ? g.gap * rr(0.82, 1.18) : 0.12));
    } else {
      g.phaseT -= dt;
      if (g.phaseT <= 0 && !anyFalling()) {
        var perfect = g.hits === 0 && g.misses === 0, bonus = 50 * g.wave * (perfect ? 2 : 1);
        g.score += bonus;
        popup((perfect ? 'Perfect wave! +' : 'Wave cleared! +') + bonus, L.LW / 2, L.bannerY + 104, perfect ? '#ffe08a' : C.snow, 1);
        startWave(g.wave + 1);
      }
    }
    if (g.fullT > 0) { g.fullT -= dt; if (g.fullT <= 0) mugFull(); }
    updateItems(dt);
    updateParticles(dt);
    updatePops(dt);
    syncHud();
  }

  function updateAmbient(dt) {
    var i, f;
    if (reduce) return;
    for (i = 0; i < SNOW_N; i++) {
      f = snow[i]; f.y += f.v * dt; f.x += Math.sin(T * 0.7 + f.p) * 0.006 * dt;
      if (f.y > 1.02) { f.y = -0.02; f.x = Math.random(); }
    }
  }

  function update(dt) {
    T += dt;
    updateAmbient(dt);
    if (g.state === 'playing') {
      if (g.freeze > 0) { // a breath after resuming: the mug can move, the world waits
        g.freeze -= dt; if (g.bannerT > 0) g.bannerT -= dt;
        updateMug(dt, true);
        return;
      }
      updatePlay(dt);
    } else {
      if (g.happyT > 0) g.happyT -= dt;
      updateMug(dt, false);
      if (g.state === 'over') updateItems(dt);
      updateParticles(dt);
      updatePops(dt);
      mug.lx += (Math.sin(T * 0.6) * 0.5 - mug.lx) * (1 - Math.exp(-dt * 4));
      mug.ly += (-0.15 - mug.ly) * (1 - Math.exp(-dt * 4));
    }
  }

  /* ------------------------------------------------------------------- render */
  function drawAmbient() {
    var i, f, lt, sp, mx = L.gx + L.gw / 2, my = L.gy + L.gh * 0.42, x, y;
    setT(0, 0, 0, 1, 1);
    ctx.fillStyle = '#dbe6f2';
    for (i = 0; i < SNOW_N; i++) {
      f = snow[i]; x = L.gx + 3 + f.x * (L.gw - 6); y = L.gy + 3 + f.y * (L.gh - 6);
      if (f.y < 0 || f.y > 1 || Math.abs(x - mx) < 5 || Math.abs(y - my) < 5) continue;
      ctx.globalAlpha = f.a;
      ctx.beginPath(); ctx.arc(x, y, f.s, 0, TAU); ctx.fill();
    }
    for (i = 0; i < L.lightN; i++) {
      lt = lights[i]; sp = sprites[G_BULB + lt.c];
      ctx.globalAlpha = reduce ? 0.55 : 0.42 + 0.32 * Math.sin(T * lt.sp + lt.ph);
      ctx.drawImage(sp.c, lt.x - sp.w / 2, lt.y - sp.h / 2, sp.w, sp.h);
    }
    ctx.globalAlpha = 1;
  }

  function drawItems() {
    var i, it, sp, sc, a, q, y, gl, sy;
    for (i = 0; i < IMAX; i++) {
      it = items[i]; if (!it.on) continue;
      sp = sprites[it.type]; sc = 1; sy = 1; a = 1; y = it.y;
      if (it.st === S_FALL && it.t < 0.2 && it.type !== T_ICE) { // pops out of the garland
        q = it.t / 0.2; sc = 0.45 + 0.55 * q; a = q;
      } else if (it.st === S_HANG) {
        q = 1 - it.hang / ICE_HANG;
        sc = q < 0.45 ? 0.25 + 0.75 * (q / 0.45) : 1;
        y = it.y - (1 - sc) * 27;
        if (!reduce && it.hang < 0.32) it.rot = Math.sin(it.t * 46) * 0.09; else it.rot = 0;
      } else if (it.st === S_LAND) {
        q = it.life / it.max; a = q < 0.5 ? q * 2 : 1;
        if (it.type <= T_ML) { sy = 1 - 0.28 * Math.sin(Math.min(1, (1 - q) * 3) * Math.PI); y = it.y - Math.sin(Math.min(1, (1 - q) * 2.2) * Math.PI) * 9 + (1 - sy) * it.r; }
      } else if (it.st === S_FLY) {
        a = it.life < 0.3 ? it.life / 0.3 : 1;
      }
      gl = it.type === T_STAR ? G_GOLD : it.type === T_COAL ? G_EMBER : it.type === T_ICE ? G_ICE : -1;
      if (gl >= 0 && it.st !== S_LAND) {
        setT(it.x, y, 0, sc, sc);
        ctx.globalAlpha = a * (it.type === T_STAR ? 0.6 + (reduce ? 0 : 0.2 * Math.sin(it.t * 7)) : 0.55);
        ctx.drawImage(sprites[gl].c, -sprites[gl].w / 2, -sprites[gl].h / 2, sprites[gl].w, sprites[gl].h);
      }
      ctx.globalAlpha = a;
      setT(it.x, y, it.rot, sc, sc * sy);
      ctx.drawImage(sp.c, -sp.w / 2, -sp.h / 2, sp.w, sp.h);
    }
    ctx.globalAlpha = 1;
  }

  function drawMugFull() {
    var bx = mug.x, by = L.baseY, sq = mug.sq * (reduce ? 0.4 : 1), sy = 1 - sq, sx = 1 + sq * 0.7, mood, al = 1, i, a, topY = -MUG_H + RIM_RY, sp, rise, ph;
    if (g.state === 'over') mood = g.newBest ? M_HAPPY : M_SAD;
    else if (g.dizzy > 0) mood = M_DIZZY;
    else if (g.power > 0) mood = M_STAR;
    else if (g.happyT > 0) mood = M_HAPPY;
    else if (mug.threat) mood = M_WORRY;
    else if (g.sadT > 0) mood = M_SAD;
    else mood = M_IDLE;
    // shadow on the runner
    setT(bx, by + 1.5, 0, 1, 1);
    ctx.fillStyle = 'rgba(0,0,0,.3)';
    ctx.beginPath(); ctx.ellipse(3, 0, mug.w * 0.5 + 2, 5.5, 0, 0, TAU); ctx.fill();
    if (g.power > 0) { // golden glow while star power lasts (it flickers when nearly over)
      sp = sprites[G_GOLD];
      ctx.globalAlpha = g.power < 1.6 ? (Math.sin(T * 24) > 0 ? 0.5 : 0.15) : 0.5 + (reduce ? 0 : 0.12 * Math.sin(T * 6));
      setT(bx, by - 40, 0, 2.9, 2.3);
      ctx.drawImage(sp.c, -sp.w / 2, -sp.h / 2, sp.w, sp.h);
      ctx.globalAlpha = 1;
    }
    if (g.invuln > 0 && g.state === 'playing' && g.ending <= 0) al = reduce ? 0.65 : (Math.sin(T * 30) > 0 ? 0.45 : 0.95);
    ctx.globalAlpha = al;
    setT(bx, by, mug.tilt, sx, sy);
    drawMug(ctx, mug.w, mood, mug.lx, mug.ly, mug.blink, T, g.pile);
    if (!reduce && g.pile < 5 && mood !== M_DIZZY) { // steam
      ctx.strokeStyle = C.snow; ctx.lineWidth = 4.2; ctx.lineCap = 'round';
      for (i = 0; i < 2; i++) {
        rise = (T * 0.5 + i * 0.5) % 1; ph = (i ? 13 : -12) + Math.sin(T * 1.3 + i * 2) * 2; a = topY - 11 - rise * 20;
        ctx.globalAlpha = al * 0.24 * Math.sin(rise * Math.PI);
        ctx.beginPath(); ctx.moveTo(ph, a); ctx.bezierCurveTo(ph - 8, a - 8, ph + 8, a - 15, ph, a - 23); ctx.stroke();
      }
      ctx.globalAlpha = al;
    }
    if (mood === M_DIZZY) { // seeing stars
      ctx.fillStyle = '#ffe08a';
      for (i = 0; i < 3; i++) {
        a = T * 6 + i * TAU / 3;
        starAt(ctx, Math.cos(a) * 26, topY - 22 + Math.sin(a) * 6, 5, 2.2, a); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    if (g.power > 0) { // time left
      setT(bx, by + 15, 0, 1, 1);
      ctx.fillStyle = 'rgba(8,18,32,.7)'; rrect(ctx, -34, 0, 68, 7, 3.5); ctx.fill();
      ctx.fillStyle = C.gold; rrect(ctx, -32.5, 1.5, Math.max(4, 65 * clamp(g.power / g.powerMax, 0, 1)), 4, 2); ctx.fill();
    }
  }

  function drawHints() {
    var a, d, s, x, y;
    if (g.state !== 'playing' || g.wave !== 1 || g.moved > 90 || g.ending > 0) return;
    a = clamp(1 - g.moved / 90, 0, 1) * clamp(g.t / 0.4, 0, 1);
    d = reduce ? 4 : 4 + Math.sin(T * 5) * 4; y = L.baseY - 30;
    setT(0, 0, 0, 1, 1);
    ctx.globalAlpha = a; ctx.strokeStyle = '#ffe08a'; ctx.lineWidth = 4.5; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (s = -1; s <= 1; s += 2) {
      x = mug.x + s * (mug.w / 2 + 34 + d) + (s > 0 ? 14 : 0);
      ctx.beginPath(); ctx.moveTo(x - s * 9, y - 12); ctx.lineTo(x + s * 3, y); ctx.lineTo(x - s * 9, y + 12); ctx.stroke();
      x += s * 16;
      ctx.globalAlpha = a * 0.5;
      ctx.beginPath(); ctx.moveTo(x - s * 9, y - 12); ctx.lineTo(x + s * 3, y); ctx.lineTo(x - s * 9, y + 12); ctx.stroke();
      ctx.globalAlpha = a;
    }
    ctx.globalAlpha = 1;
  }

  function render() {
    if (!L.ready) return;
    var k = L.k, m;
    SH.x = 0; SH.y = 0;
    if (g.shake > 0 && !reduce) { m = g.shake / 0.36; SH.x = Math.sin(T * 71) * 5 * m; SH.y = Math.cos(T * 57) * 3.5 * m; }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    if (SH.x || SH.y) { ctx.fillStyle = '#0e2038'; ctx.fillRect(0, 0, canvas.width, canvas.height); }
    ctx.drawImage(bg, Math.round(SH.x * k), Math.round(SH.y * k));
    drawAmbient();
    drawItems();
    drawMugFull();
    drawParticles();
    drawHints();
    drawPops();
    drawBanner();
  }

  /* --------------------------------------------------------------------- loop */
  var running = false, rafId = 0, lastTs = 0;
  function frame(ts) {
    if (!running) return;
    rafId = window.requestAnimationFrame(frame);
    var dt = lastTs ? (ts - lastTs) / 1000 : 1 / 60;
    lastTs = ts;
    if (dt > 0.05) dt = 0.05; else if (dt < 0) dt = 0;
    update(dt);
    render();
  }
  function startLoop() {
    if (running || document.hidden) return;
    running = true; lastTs = 0;
    rafId = window.requestAnimationFrame(frame);
  }
  function stopLoop() {
    running = false;
    if (rafId) window.cancelAnimationFrame(rafId);
    rafId = 0;
  }

  /* -------------------------------------------------------------- flow control */
  function startGame() {
    audioKick();
    if (!L.ready) layout();
    resetGame();
    setState('playing');
    showScreen(null);
    hudC.score = hudC.lives = hudC.mult = hudC.wave = -1;
    startWave(1);
    syncHud();
    sfx.click();
    startLoop();
  }
  function pauseGame() {
    if (g.state !== 'playing') return;
    setState('paused');
    keys.l = keys.r = false; ptr.id = -1; ptr.mode = 0; mug.kv = 0;
    showScreen('pause');
    render();
    stopLoop();
  }
  function resumeGame() {
    if (g.state !== 'paused') return;
    audioKick();
    setState('playing');
    g.freeze = 0.75;
    if (g.ending <= 0) banner('Ready?', '', 0.75);
    showScreen(null);
    startLoop();
  }

  /* -------------------------------------------------------------------- input */
  function toLX(clientX) { return (clientX - L.rectL - L.fx) / L.u; }

  function grab(e) { // this finger (or pen, or pressed mouse) now steers the mug
    var lx = toLX(e.clientX);
    ptr.id = e.pointerId; ptr.x = lx; ptr.off = mug.x - lx;
    ptr.mode = (e.pointerType === 'mouse' || (lx >= -12 && lx <= L.LW + 12)) ? 1 : 2;
    ctl = 1;
  }
  stage.addEventListener('pointerdown', function (e) {
    var t = e.target;
    if (t && t.closest && t.closest('button, a, .cc-card')) return;
    if (g.state !== 'playing') return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    grab(e);
    try { stage.setPointerCapture(e.pointerId); } catch (err) { /* not capturable */ }
    if (e.cancelable) e.preventDefault();
  });
  stage.addEventListener('pointermove', function (e) {
    var lx, t;
    if (e.pointerType === 'mouse') {
      ptr.mx = e.clientX;
      if (g.state !== 'playing') return;
      // While the keys are steering, a nudge of the mouse or a palm on the trackpad must not snatch the mug away.
      if (ctl === 2) {
        if (ptr.kx !== ptr.kx) ptr.kx = e.clientX; // first sign of the mouse since the keys took over
        if (Math.abs(e.clientX - ptr.kx) < 12) return;
      }
      lx = toLX(e.clientX);
      if (ctl !== 1 || ptr.mode !== 1) { ptr.off = mug.x - clamp(lx, 0, L.LW); ptr.mode = 1; ctl = 1; }
      ptr.x = lx;
    } else if (g.state !== 'playing') {
      return;
    } else if (e.pointerId === ptr.id) {
      ptr.x = toLX(e.clientX);
      ctl = 1;
    } else if (ptr.id === -1 && (e.pointerType === 'touch' || e.pressure > 0)) {
      // The steering finger lifted but another one is still down and moving: let it take over.
      t = e.target;
      if (!(t && t.closest && t.closest('button, a'))) grab(e);
    }
  });
  function ptrEnd(e) {
    if (e.pointerId !== ptr.id) return;
    ptr.id = -1;
    if (e.pointerType !== 'mouse') ptr.mode = 0;
  }
  stage.addEventListener('pointerup', ptrEnd);
  stage.addEventListener('pointercancel', ptrEnd);

  // Belt and braces against scrolling, zooming and the long-press menu during play.
  stage.addEventListener('touchmove', function (e) {
    var t = e.target;
    if (e.cancelable && !(t && t.closest && t.closest('.cc-card'))) e.preventDefault();
  }, { passive: false });
  stage.addEventListener('touchstart', function (e) {
    var t = e.target;
    if (e.cancelable && g.state === 'playing' && !(t && t.closest && t.closest('button, a'))) e.preventDefault();
  }, { passive: false });
  stage.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  stage.addEventListener('dblclick', function (e) { e.preventDefault(); });
  stage.addEventListener('selectstart', function (e) { e.preventDefault(); });
  document.addEventListener('gesturestart', function (e) { if (g.state === 'playing') e.preventDefault(); });

  function showKeysHint() {
    var hk = $('hintKeys'), ht = $('hintTouch');
    if (hk && hk.hidden) { hk.hidden = false; if (ht) ht.hidden = true; }
  }
  window.addEventListener('keydown', function (e) {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    var k = e.key, ae, onCtl;
    var left = k === 'ArrowLeft' || k === 'Left' || k === 'a' || k === 'A';
    var right = k === 'ArrowRight' || k === 'Right' || k === 'd' || k === 'D';
    if (left || right) {
      showKeysHint();
      if (g.state === 'playing') {
        if (left) { keys.l = true; keys.last = -1; } else { keys.r = true; keys.last = 1; }
        if (ctl !== 2) ptr.kx = ptr.mx;
        ctl = 2;
        e.preventDefault();
      }
      return;
    }
    if (k === 'p' || k === 'P' || k === 'Escape' || k === 'Esc') {
      if (g.state === 'playing') { pauseGame(); e.preventDefault(); }
      else if (g.state === 'paused') { resumeGame(); e.preventDefault(); }
      return;
    }
    if (k === 'm' || k === 'M') { setMuted(!audio.muted); return; }
    if (k === ' ' || k === 'Spacebar' || k === 'Enter') {
      ae = document.activeElement; onCtl = ae && (ae.tagName === 'BUTTON' || ae.tagName === 'A');
      if (onCtl) return; // the browser activates the focused control
      if (g.state === 'title' || g.state === 'over') { startGame(); e.preventDefault(); }
      else if (g.state === 'paused') { resumeGame(); e.preventDefault(); }
      else e.preventDefault();
    }
  });
  window.addEventListener('keyup', function (e) {
    var k = e.key;
    if (k === 'ArrowLeft' || k === 'Left' || k === 'a' || k === 'A') keys.l = false;
    else if (k === 'ArrowRight' || k === 'Right' || k === 'd' || k === 'D') keys.r = false;
  });

  function on(el, fn) { if (el) el.addEventListener('click', fn); }
  on(btnPlay, startGame);
  on(btnAgain, startGame);
  on(btnRestart, startGame);
  on(btnResume, resumeGame);
  on(btnPause, function () { audioKick(); pauseGame(); });
  on(btnSound, function () { audioKick(); setMuted(!audio.muted); });
  // Browsers only let sound start from a tap, click or key press.
  document.addEventListener('touchend', audioKick, { passive: true });
  document.addEventListener('click', audioKick);
  document.addEventListener('keydown', audioKick);

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      if (g.state === 'playing') pauseGame();
      stopLoop();
    } else if (g.state !== 'paused') startLoop();
    else render();
  });
  window.addEventListener('pagehide', function () { if (g.state === 'playing') pauseGame(); stopLoop(); });
  window.addEventListener('blur', function () { keys.l = keys.r = false; if (g.state === 'playing') pauseGame(); });
  window.addEventListener('pageshow', function () {
    audio.muted = lsGet(KEY_MUTE) === '1'; paintSound();
    if (!document.hidden && g.state !== 'paused') startLoop();
  });
  window.addEventListener('storage', function (e) {
    if (e && e.key === KEY_MUTE) { audio.muted = lsGet(KEY_MUTE) === '1'; paintSound(); }
  });

  /* ------------------------------------------------------------------- layout */
  function layout() {
    fixHeight();
    var rect = stage.getBoundingClientRect();
    var W = Math.round(rect.width), H = Math.round(rect.height);
    if (W < 60 || H < 60) return false;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    if (W * H * dpr * dpr > 4.2e6) dpr = Math.max(1, Math.sqrt(4.2e6 / (W * H)));
    var insetB = 0, hudH = 56;
    try { insetB = parseFloat(window.getComputedStyle(probe).paddingBottom) || 0; } catch (e) { /* 0 */ }
    try { hudH = Math.max(52, Math.round(hud.getBoundingClientRect().height)); } catch (e2) { /* 56 */ }
    L.rectL = rect.left; L.rectT = rect.top;
    if (L.ready && W === L.W && H === L.H && dpr === L.dpr && insetB === L.insetCss && hudH === L.hudCss) return false;

    var u = Math.min(W / 380, H / 440);
    u = Math.max(0.3, Math.min(u, Math.max(1.35, H / 720)));
    var LH = H / u, LW = Math.min(W / u, clamp(LH * 1.2, 380, 640));
    var oldLW = L.LW, oldRim = L.rimY, was = L.ready, sx, sy, i, it, p;

    L.W = W; L.H = H; L.dpr = dpr; L.u = u; L.k = dpr * u; L.LW = LW; L.LH = LH; L.insetCss = insetB; L.hudCss = hudH;
    L.fx = Math.round((W - LW * u) / 2); L.ox = L.fx * dpr;
    L.x0 = -L.fx / u; L.x1 = (W - L.fx) / u;
    L.counterH = clamp(LH * 0.14, 58, 112) + insetB / u;
    L.counterY = LH - L.counterH;
    L.baseY = L.counterY + 17;
    L.rimY = L.baseY - MUG_H + RIM_RY;
    L.wx0 = 8; L.wx1 = LW - 8; L.wy0 = (hudH + 3) / u; L.wy1 = L.counterY - 9;
    L.gx = L.wx0 + 11; L.gy = L.wy0 + 11; L.gw = L.wx1 - L.wx0 - 22; L.gh = L.wy1 - L.wy0 - 22;
    L.hangY = L.wy0 + 34;
    if (hudLeft) hudLeft.style.marginLeft = L.fx > 24 ? (L.fx - 6) + 'px' : '';
    L.bannerY = L.wy0 + (L.wy1 - L.wy0) * 0.3;

    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    bg.width = canvas.width; bg.height = canvas.height;
    buildSprites();
    renderBackground();

    if (was) { // keep everything where it was, proportionally
      sx = LW / oldLW; sy = L.rimY / oldRim;
      mug.x *= sx; ptr.x *= sx; ptr.off *= sx; g.lastX *= sx;
      for (i = 0; i < IMAX; i++) {
        it = items[i]; if (!it.on) continue;
        it.x *= sx; it.x0 *= sx; it.vx *= sx;
        if (it.st === S_HANG) { it.y = L.hangY; it.vy *= sy; it.ay *= sy; }
        else { it.y *= sy; it.vy *= sy; it.ay *= sy; }
      }
      for (i = 0; i < PMAX; i++) { p = parts[i]; if (p.on) { p.x *= sx; p.y *= sy; } }
      for (i = 0; i < POPMAX; i++) { p = pops[i]; if (p.on) { p.x *= sx; p.y *= sy; } }
    } else {
      mug.x = LW / 2; g.lastX = LW / 2;
    }
    L.ready = true;
    return true;
  }

  var layoutQueued = false;
  function queueLayout() {
    if (layoutQueued) return;
    layoutQueued = true;
    window.requestAnimationFrame(function () {
      layoutQueued = false;
      layout();
      if (!running) render();
    });
  }
  window.addEventListener('resize', queueLayout);
  window.addEventListener('orientationchange', function () { queueLayout(); window.setTimeout(queueLayout, 400); });
  if (window.visualViewport && window.visualViewport.addEventListener) window.visualViewport.addEventListener('resize', queueLayout);
  if (window.ResizeObserver) {
    try {
      var ro = new window.ResizeObserver(queueLayout);
      ro.observe(stage);
      var hdr = document.querySelector('[data-lodge-header]');
      if (hdr) ro.observe(hdr);
    } catch (e) { /* resize events will do */ }
  }

  /* --------------------------------------------------------------------- boot */
  window.__game = {
    state: function () { return g.state; },
    score: function () { return g.score; },
    lives: function () { return g.lives; },
    wave: function () { return g.wave; },
    multiplier: function () { return g.mult; },
    // Snapshot for automated playtests, in viewport pixels. Allocates; never called by the game itself.
    peek: function () {
      var out = {
        mugX: L.rectL + L.fx + mug.x * L.u, mugHalf: mug.w / 2 * L.u, rimY: L.rectT + L.rimY * L.u,
        fieldLeft: L.rectL + L.fx, fieldRight: L.rectL + L.fx + L.LW * L.u, power: Math.max(0, g.power), items: []
      }, i, it;
      for (i = 0; i < IMAX; i++) {
        it = items[i];
        if (it.on && it.st <= S_HANG) out.items.push({ kind: DEF[it.type].name, good: it.good, x: L.rectL + L.fx + it.x * L.u, y: L.rectT + it.y * L.u, eta: it.ta - g.t });
      }
      return out;
    }
  };

  paintSound();
  var bt0 = $('bestTitle'); if (bt0) bt0.textContent = fmt(g.best);
  try {
    if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) showKeysHint();
  } catch (e) { /* touch hint stays */ }
  setState('title');
  layout();
  drawLegend();
  syncHud();
  showScreen('title');
  render();
  startLoop();

  if (document.fonts && document.fonts.ready && document.fonts.ready.then) {
    try { if (document.fonts.load) document.fonts.load('700 20px "Lodge Display"').catch(function () { /* fallback font */ }); } catch (e) { /* ignore */ }
    document.fonts.ready.then(function () { readFonts(); queueLayout(); if (!running) render(); }).catch(function () { /* ignore */ });
  }
  window.addEventListener('load', function () { readFonts(); queueLayout(); });
})();
