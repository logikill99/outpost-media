/* Chimney Run - North Pole Lodge
   An original little delivery game. Vanilla JS, no dependencies, no network.

   World model: everything is measured in "units". One unit is the same number of
   pixels in both directions; the scale is chosen so at least 500 units fit across
   and 400 units fit down. Vertical gameplay distances are fractions of "span"
   (release point to ground) and gravity is expressed per span, so a gift takes
   the same time to fall on a tall phone as on a wide laptop. */
(function () {
  'use strict';

  var SLUG = 'chimney-run';
  var K_BEST = 'npl.best.' + SLUG;
  var K_MUTED = 'npl.muted';
  var TAU = Math.PI * 2;

  var C = {
    night: '#0a1626', night2: '#11243c', night3: '#1a3352', pine: '#0f4d3a', pineB: '#2a9d6f',
    berry: '#c41e3a', berryD: '#8f1329', gold: '#f2c14e', goldD: '#c9962a', snow: '#f8f5ee',
    frost: '#b9c7d8', cocoa: '#4a2c1a', ember: '#f08a3c'
  };
  var SNOW_HI = '#f4f7fb', SNOW_LO = '#b3c5dc';

  // ---------------------------------------------------------------- tuning
  var VW_MIN = 500, VH_MIN = 400, SPAN_MAX = 540;
  var GN = 2.4;            // gravity, in spans per second squared
  var VY0 = -0.3;          // the little upward toss, spans per second
  var DRAG = 0.55;         // how quickly a falling gift takes on the speed of the air
  var GIFT_HALF = 7;       // centre of a gift to its bottom edge
  var COOLDOWN = 0.42;     // seconds to load the next gift
  var MAX_HEARTS = 3;
  var REL_DX = -44, REL_DY = -0.5;   // release point relative to the sleigh centre

  // one column per night (night 10 and later reuse the last column)
  var N_SPEED = [140, 165, 190, 212, 232, 250, 264, 276, 286, 294];
  var N_CW    = [56, 49, 44, 41, 38, 36, 34, 32, 31, 30];
  var N_FMIN  = [0.47, 0.42, 0.38, 0.34, 0.34, 0.34, 0.34, 0.34, 0.34, 0.34];
  var N_FMAX  = [0.55, 0.60, 0.65, 0.70, 0.70, 0.70, 0.70, 0.70, 0.70, 0.70];
  var N_GMIN  = [2.5, 2.3, 2.15, 2.0, 1.9, 1.8, 1.75, 1.7, 1.7, 1.7];
  var N_GMAX  = [3.1, 3.0, 2.9, 2.8, 2.6, 2.5, 2.45, 2.4, 2.4, 2.4];
  var N_COUNT = [15, 16, 17, 18, 19, 20, 20, 20, 20, 20];
  var N_WIND  = [0, 0, 180, 230, 270, 300, 320, 340, 350, 360];
  var N_LINE  = [
    'Tap when the ring turns gold',
    'No helper ring now. Trust your eye',
    'Gusty! Watch the snow streaks',
    'Faster skies, smaller chimneys',
    'Rooftops high and low',
    'The reindeer found another gear',
    'Even the wind is impressed',
    'Nobody is awake to see this. Shame',
    'Chimneys the size of teacups',
    'Still going? Legendary'
  ];
  var CHIME = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51, 1567.98, 1760];

  // ---------------------------------------------------------------- helpers
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function hash(n) { var x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
  function rand(a, b) { return a + Math.random() * (b - a); }
  function mulberry(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function lsGet(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { window.localStorage.setItem(k, v); } catch (e) { /* private mode */ } }
  function fmt(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function $(id) { return document.getElementById(id); }
  function rrect(g, x, y, w, h, r) {
    if (r > w / 2) r = w / 2;
    if (r > h / 2) r = h / 2;
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }
  function disc(g, x, y, r) { g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); }
  function oval(g, x, y, rx, ry, rot) { g.beginPath(); g.ellipse(x, y, rx, ry, rot || 0, 0, TAU); g.fill(); }

  // ---------------------------------------------------------------- DOM
  var stage = $('cr-stage'), canvas = $('cr-canvas');
  if (!stage || !canvas || !canvas.getContext) return;
  var ctx = canvas.getContext('2d', { alpha: false }) || canvas.getContext('2d');
  if (!ctx) return;
  var headerEl = document.querySelector('[data-lodge-header]');
  var el = {
    hud: $('cr-hud'), hearts: $('cr-hearts'), night: $('cr-night'), prog: $('cr-prog'),
    score: $('cr-score'), mult: $('cr-mult'), multx: $('cr-multx'),
    mute: $('cr-mute'), pause: $('cr-pause'),
    wind: $('cr-wind'), windA: $('cr-wind-a'), windT: $('cr-wind-t'),
    banner: $('cr-banner'), bannerT: $('cr-banner-t'), bannerS: $('cr-banner-s'),
    title: $('cr-title'), paused: $('cr-paused'), summary: $('cr-summary'), over: $('cr-over'),
    play: $('cr-play'), resume: $('cr-resume'), restart: $('cr-restart'), next: $('cr-next'), again: $('cr-again'),
    bestTitle: $('cr-best-title'), keys: $('cr-keys'), live: $('cr-live'),
    sumH: $('cr-sum-h'), sumDel: $('cr-sum-del'), sumStreak: $('cr-sum-streak'), sumBonus: $('cr-sum-bonus'),
    sumExtra: $('cr-sum-extra'), sumNext: $('cr-sum-next'), nextT: $('cr-next-t'),
    overH: $('cr-over-h'), overSub: $('cr-over-sub'), overScore: $('cr-over-score'), overBest: $('cr-over-best'),
    overNew: $('cr-over-new'), overStats: $('cr-over-stats')
  };
  var pips = el.mult ? el.mult.querySelectorAll('i') : [];

  var reduceMotion = false;
  try {
    var mqRM = window.matchMedia('(prefers-reduced-motion: reduce)');
    reduceMotion = mqRM.matches;
    var onRM = function () { reduceMotion = mqRM.matches; seedSnow(); syncLoop(); };
    if (mqRM.addEventListener) mqRM.addEventListener('change', onRM);
    else if (mqRM.addListener) mqRM.addListener(onRM);
  } catch (e) { /* old browser: keep motion on */ }

  // ---------------------------------------------------------------- sound
  var Sfx = (function () {
    var ac = null, master = null, noiseBuf = null, dead = false;
    var muted = lsGet(K_MUTED) === '1';

    function unlock() {
      if (dead) return;
      try {
        if (!ac) {
          var AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) { dead = true; return; }
          ac = new AC();
          master = ac.createGain();
          master.gain.value = 0.5;
          master.connect(ac.destination);
        }
        if (ac.state !== 'running' && ac.state !== 'closed') {      // "suspended", or "interrupted" on iOS
          var p = ac.resume();
          if (p && p.catch) p.catch(function () {});
        }
      } catch (e) { dead = true; ac = null; }
    }
    function tone(type, f0, f1, dur, vol, delay) {
      if (!ac || muted || dead) return;
      try {
        var t = ac.currentTime + (delay || 0);
        var o = ac.createOscillator(), g = ac.createGain();
        o.type = type;
        o.frequency.setValueAtTime(f0, t);
        if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(g); g.connect(master);
        o.start(t); o.stop(t + dur + 0.05);
      } catch (e) { /* never let sound break the game */ }
    }
    function bell(f, vol, delay, dur) {
      dur = dur || 0.55;
      tone('sine', f, f, dur, vol, delay);
      tone('sine', f * 2.76, f * 2.76, dur * 0.45, vol * 0.25, delay);
      tone('triangle', f * 2, f * 2, dur * 0.3, vol * 0.16, delay);
    }
    function noise(dur, vol, f0, f1, q, delay) {
      if (!ac || muted || dead) return;
      try {
        if (!noiseBuf) {
          var len = Math.floor(ac.sampleRate * 1.5);
          noiseBuf = ac.createBuffer(1, len, ac.sampleRate);
          var d = noiseBuf.getChannelData(0);
          for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        }
        var t = ac.currentTime + (delay || 0);
        var s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
        s.buffer = noiseBuf;
        f.type = 'bandpass'; f.Q.value = q;
        f.frequency.setValueAtTime(f0, t);
        f.frequency.exponentialRampToValueAtTime(f1, t + dur);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.3);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        s.connect(f); f.connect(g); g.connect(master);
        s.start(t); s.stop(t + dur + 0.05);
      } catch (e) { /* ignore */ }
    }
    return {
      unlock: unlock,
      isMuted: function () { return muted; },
      setMuted: function (m) { muted = !!m; lsSet(K_MUTED, muted ? '1' : '0'); },
      reread: function () { muted = lsGet(K_MUTED) === '1'; },
      click: function () { tone('triangle', 740, 980, 0.07, 0.12); },
      drop: function () { tone('triangle', 620, 300, 0.13, 0.11); },
      deliver: function (n, perfect) {
        var f = CHIME[clamp(n - 1, 0, CHIME.length - 1)];
        bell(f, 0.2, 0);
        if (perfect) { bell(f * 2, 0.1, 0.07, 0.4); bell(f * 3, 0.07, 0.14, 0.35); }
      },
      multUp: function () { tone('triangle', 880, 1760, 0.16, 0.08, 0.12); },
      thud: function () { tone('sine', 170, 60, 0.2, 0.22); noise(0.16, 0.12, 500, 180, 0.8); },
      clonk: function () { tone('square', 210, 150, 0.06, 0.07); tone('sine', 150, 70, 0.18, 0.2, 0.02); },
      lost: function () { tone('triangle', 392, 370, 0.16, 0.16); tone('triangle', 277, 233, 0.3, 0.16, 0.15); },
      gust: function () { noise(1.3, 0.1, 350, 1500, 1.4); },
      nightDone: function () { bell(659.25, 0.16, 0); bell(880, 0.16, 0.12); bell(1318.51, 0.16, 0.24, 0.8); },
      heart: function () { tone('sine', 660, 990, 0.14, 0.14, 0.5); tone('sine', 990, 1320, 0.2, 0.12, 0.62); },
      over: function () { bell(523.25, 0.16, 0, 0.7); bell(415.3, 0.15, 0.24, 0.7); bell(311.13, 0.16, 0.5, 1.1); }
    };
  })();

  // ---------------------------------------------------------------- layout
  var L = {
    W: 0, H: 0, dpr: 1, s: 1, ppu: 1, Vw: 500, Vh: 400, hudU: 60,
    sleighX: 170, sleighY: 100, relX: 126, relY: 100, span: 255, groundY: 357, gs: 43,
    nDeer: 2, moonX: 0, moonY: 0, moonR: 26
  };
  var needLayout = true, topInset = -1;

  // ---------------------------------------------------------------- state
  var state = 'title';          // title | playing | paused | over
  var phase = 'attract';        // attract | fadeout | run | outro | summary | ending | idle
  var phaseT = 0, time = 0, camX = 0, speed = N_SPEED[0], warp = 1;
  var night = 1, score = 0, best = 0, hearts = MAX_HEARTS, streak = 0, bestStreak = 0;
  var delivered = 0, wasted = 0, nightDelivered = 0, nightSkipped = 0, nightSpawned = 0, nightResolved = 0;
  var cooldown = 0, nextStyle = 0, recoil = 0, shelf = 0, readyPop = 1, teamBob = 0, happy = 0;
  var windCur = 0, windTarget = 0, windT = 5, windOn = false, windDir = 1;
  var fade = 0, fadeDir = 0, pendingNight = 0;
  var shakeT = 0, shakeMag = 0;
  var bannerT = 0, summaryT = 0, trailT = 0, tapHint = true;
  var nextSpawnX = 0, nextDecorX = 0, falling = 0;
  var shownScore = -1, shownHearts = -1, shownMult = -1, shownPips = -1, shownProg = -1;
  var cfg = { speed: 150, cw: 52, fmin: 0.47, fmax: 0.55, gmin: 2.5, gmax: 3.1, count: 14, wind: 0 };
  var lastKeyboard = false;
  var bestAtStart = 0, overAt = 0;

  best = parseInt(lsGet(K_BEST), 10) || 0;
  bestAtStart = best;

  function loadCfg(n) {
    var i = clamp(n, 1, 10) - 1;
    cfg.speed = N_SPEED[i]; cfg.cw = N_CW[i]; cfg.fmin = N_FMIN[i]; cfg.fmax = N_FMAX[i];
    cfg.gmin = N_GMIN[i]; cfg.gmax = N_GMAX[i]; cfg.count = N_COUNT[i]; cfg.wind = N_WIND[i];
    if (n > 10) { cfg.speed = Math.min(310, cfg.speed + (n - 10) * 3); }
  }

  // ---------------------------------------------------------------- pools
  var i0;
  var houses = [];
  for (i0 = 0; i0 < 10; i0++) {
    houses.push({
      on: false, cx: 0, w: 120, f: 0.5, cw: 50, cwOut: 60, cr: 10, type: 0, chimFrac: 0.5, roofK: 0.5,
      col: 0, seed: 1, doorSel: 0, scoring: false, inc: false, state: 0, lit: 0, gulp: 0, ring: 0, smokeT: 0, aimOff: 0,
      x0: 0, x1: 0, topY: 0, ridgeY: 0, wallY: 0, roofH: 0, minX: 0, maxX: 0, rn: 0, peakX: 0,
      rx: [0, 0, 0, 0, 0], ry: [0, 0, 0, 0, 0], win: new Float32Array(72), nWin: 0, doorX: 0, doorH: 0,
      c: null, pw: 0, ph: 0, ox: 0, oy: 0, sw: 0, sh: 0
    });
  }
  var gifts = [];
  for (i0 = 0; i0 < 6; i0++) gifts.push({ st: 0, x0: 0, v0: 0, w: 0, t: 0, x: 0, y: 0, rot: 0, vr: 0, style: 0, house: null, tgt: null, tt: 0, vx: 0, vy: 0, bob0: 0, ex: 0 });
  var decor = [];
  for (i0 = 0; i0 < 18; i0++) decor.push({ on: false, x: 0, type: 0, k: 1 });
  var decals = [];
  for (i0 = 0; i0 < 8; i0++) decals.push({ on: false, x: 0, style: 0, rot: 0 });
  var decalPtr = 0;
  var parts = [];
  for (i0 = 0; i0 < 220; i0++) parts.push({ on: false, type: 0, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 1, col: 0, grav: 0 });
  var partPtr = 0;
  var PCOL = [C.gold, C.snow, '#ffe9a8', '#ff8fa3', '#7fd6ad', '#c9d6e6'];
  var pops = [];
  for (i0 = 0; i0 < 10; i0++) pops.push({ on: false, x: 0, y: 0, t: 0, dur: 1, text: '', col: '', big: false, num: false, fixed: false, heart: false, w: 0 });
  var FLAKES = 72;
  var fx = new Float32Array(FLAKES), fy = new Float32Array(FLAKES), fz = new Float32Array(FLAKES), fp = new Float32Array(FLAKES);
  var flakeN = FLAKES;
  var STREAKS = 16;
  var sx_ = new Float32Array(STREAKS), sy_ = new Float32Array(STREAKS), sl_ = new Float32Array(STREAKS), sv_ = new Float32Array(STREAKS);
  var deerX = [0, 0, 0], deerY = [0, 0, 0];
  var hoofX = new Float32Array(8), hoofY = new Float32Array(8), hoofN = 0;
  var twX = new Float32Array(12), twY = new Float32Array(12), twP = new Float32Array(12);
  var star = { t: 6, life: 0, x: 0, y: 0 };
  var pred = { code: 0, x: 0, y: 0, dx: 0, t: 0, house: null };
  var aimH = null, aimT = 0;
  var hitHouse = null, hitDx = 0;

  // ---------------------------------------------------------------- sprites
  var sky = { c: document.createElement('canvas'), g: null };
  sky.g = sky.c.getContext('2d');
  var spr = { gifts: [null, null, null, null], sleigh: null, deer: [null, null], pine: null, pineMid: null, pineFar: null, pineFg: null, snowman: null, lamp: null, fence: null, glow: null };
  var grdFar = null, grdHill = null, grdGround = null, grdFgA = null, grdFgB = null;
  var displayFont = '"Lodge Display","Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif';
  var bodyFont = 'system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif';
  var fontPop = '', fontBig = '', fontNum = '';

  function makeSprite(old, wU, hU, ax, ay, paint) {
    var c = old ? old.c : document.createElement('canvas');
    var pw = Math.max(1, Math.ceil(wU * L.ppu)), ph = Math.max(1, Math.ceil(hU * L.ppu));
    c.width = pw; c.height = ph;
    var g = c.getContext('2d');
    g.setTransform(L.ppu, 0, 0, L.ppu, ax * L.ppu, ay * L.ppu);
    g.lineCap = 'round'; g.lineJoin = 'round';
    paint(g);
    var s = old || { c: c, w: 0, h: 0, ax: 0, ay: 0 };
    s.w = pw / L.ppu; s.h = ph / L.ppu; s.ax = ax; s.ay = ay;
    return s;
  }
  function blit(s, x, y) { ctx.drawImage(s.c, x - s.ax, y - s.ay, s.w, s.h); }
  function blitK(s, x, y, k) { ctx.drawImage(s.c, x - s.ax * k, y - s.ay * k, s.w * k, s.h * k); }

  // ----- art: gifts
  var GIFT_COL = [[C.berry, C.gold], [C.pineB, C.snow], [C.gold, C.berry], ['#6fa8dc', C.snow]];
  function paintGift(g, a, b) {
    g.fillStyle = a; rrect(g, -9, -6, 18, 13, 2.4); g.fill();
    g.fillStyle = 'rgba(0,0,0,.16)'; rrect(g, 2.6, -6, 6.4, 13, 2.4); g.fill();
    g.fillStyle = b; g.fillRect(-2.1, -6, 4.2, 13); g.fillRect(-9, -1.4, 18, 3.2);
    oval(g, -3.7, -8.2, 3.8, 2.4, -0.45); oval(g, 3.7, -8.2, 3.8, 2.4, 0.45);
    g.fillStyle = 'rgba(0,0,0,.22)'; disc(g, 0, -7.1, 1.8);
    g.fillStyle = b; disc(g, 0, -7.4, 1.5);
    g.fillStyle = 'rgba(255,255,255,.32)'; g.fillRect(-7.4, -4.6, 3.6, 1.3);
  }

  // ----- art: the sleigh, its driver and the sack
  function paintSleigh(g) {
    var grd;
    // gifts poking out of the sack
    g.save(); g.translate(-25, -24); g.rotate(-0.4); g.fillStyle = C.gold; rrect(g, -5, -5, 10, 10, 1.5); g.fill(); g.fillStyle = C.berry; g.fillRect(-1.2, -5, 2.4, 10); g.restore();
    g.save(); g.translate(-12, -25); g.rotate(0.3); g.fillStyle = '#6fa8dc'; rrect(g, -4.5, -4.5, 9, 9, 1.5); g.fill(); g.fillStyle = C.snow; g.fillRect(-1.1, -4.5, 2.2, 9); g.restore();
    // sack
    g.fillStyle = '#1d7a5a';
    g.beginPath(); g.moveTo(-33, -4); g.bezierCurveTo(-38, -20, -28, -27, -19, -26); g.bezierCurveTo(-8, -25, -3, -16, -7, -2); g.closePath(); g.fill();
    g.fillStyle = 'rgba(0,0,0,.2)';
    g.beginPath(); g.moveTo(-12, -24); g.bezierCurveTo(-5, -20, -3, -12, -7, -2); g.lineTo(-13, -2); g.bezierCurveTo(-9, -10, -9, -18, -12, -24); g.fill();
    g.fillStyle = '#b98a2f'; rrect(g, -25, -9, 7, 6, 1); g.fill();                      // a patch
    g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 0.6; g.strokeRect(-25, -9, 7, 6);
    // driver: coat
    g.fillStyle = C.berry; oval(g, 5, -8, 9.5, 11, 0);
    g.fillStyle = 'rgba(0,0,0,.14)'; oval(g, 1, -6, 5, 9, 0);
    // arm and mitten
    g.strokeStyle = '#d42a45'; g.lineWidth = 5.2; g.beginPath(); g.moveTo(6, -13); g.lineTo(17, -8.5); g.stroke();
    g.fillStyle = C.snow; disc(g, 17.5, -8.3, 2.9);
    g.fillStyle = C.pine; disc(g, 20.6, -7.6, 2.6);
    // belt
    g.fillStyle = '#16202e'; g.fillRect(-3.5, -6.5, 17, 3.2);
    g.fillStyle = C.gold; g.fillRect(4.5, -7.2, 4, 4.6);
    g.fillStyle = '#16202e'; g.fillRect(5.7, -6, 1.6, 2.2);
    // head
    g.fillStyle = '#f1c9a5'; disc(g, 8.5, -22, 5.3);
    // beard
    g.fillStyle = C.snow;
    g.beginPath(); g.moveTo(3.2, -21.5); g.quadraticCurveTo(2.4, -11, 9, -10.5); g.quadraticCurveTo(15.6, -11, 13.9, -21);
    g.quadraticCurveTo(11.2, -17.4, 8.6, -18.6); g.quadraticCurveTo(6, -17.4, 3.2, -21.5); g.fill();
    oval(g, 6.9, -19.3, 2.5, 1.25, 0.25); oval(g, 10.9, -19.3, 2.5, 1.25, -0.25);
    g.fillStyle = '#e58f7c'; disc(g, 9.3, -20.9, 1.35);
    g.fillStyle = '#1b1b24'; disc(g, 7.2, -23.2, 0.8); disc(g, 10.9, -23.2, 0.8);
    // hat
    g.fillStyle = C.berry;
    g.beginPath(); g.moveTo(2.6, -24.8); g.quadraticCurveTo(3.4, -32.6, 9, -32.2); g.quadraticCurveTo(13.2, -30.4, 13.9, -25); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(9.4, -32.2); g.quadraticCurveTo(-1, -35, -6.6, -28); g.quadraticCurveTo(-1, -30.2, 4.2, -27.4); g.closePath(); g.fill();
    g.fillStyle = C.snow; disc(g, -6.8, -27.4, 2.7);
    g.strokeStyle = C.snow; g.lineWidth = 3.4; g.beginPath(); g.moveTo(2.6, -25.4); g.lineTo(14, -25.4); g.stroke();
    // hull
    grd = g.createLinearGradient(0, -20, 0, 12);
    grd.addColorStop(0, '#e0344f'); grd.addColorStop(0.55, C.berry); grd.addColorStop(1, C.berryD);
    g.fillStyle = grd;
    g.beginPath();
    g.moveTo(-30, -20);
    g.quadraticCurveTo(-41, -22, -39.5, -12);
    g.quadraticCurveTo(-38, 5, -27, 11);
    g.lineTo(15, 11);
    g.quadraticCurveTo(30, 11, 33, -3);
    g.quadraticCurveTo(35.5, -13, 28, -13.5);
    g.quadraticCurveTo(23.6, -13.5, 24, -8);
    g.quadraticCurveTo(24, -2, 18, -2);
    g.lineTo(-22, -2);
    g.quadraticCurveTo(-27, -2, -27.5, -10);
    g.quadraticCurveTo(-28, -17, -30, -20);
    g.closePath(); g.fill();
    // gold trim
    g.strokeStyle = C.gold; g.lineWidth = 1.7;
    g.beginPath(); g.moveTo(-31, -19.6); g.quadraticCurveTo(-28, -17, -27.5, -10); g.quadraticCurveTo(-27, -2, -22, -2); g.lineTo(18, -2);
    g.quadraticCurveTo(24, -2, 24, -8); g.quadraticCurveTo(23.6, -13.5, 28.4, -13.4); g.stroke();
    g.strokeStyle = 'rgba(242,193,78,.75)'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(-25, 7.6); g.lineTo(15, 7.6); g.stroke();
    // a little star on the side
    g.fillStyle = C.gold;
    g.beginPath();
    for (var i = 0; i < 10; i++) {
      var r = i % 2 ? 1.5 : 3.6, a = -Math.PI / 2 + i * Math.PI / 5;
      g.lineTo(-4 + Math.cos(a) * r, 2.8 + Math.sin(a) * r);
    }
    g.closePath(); g.fill();
    // runners
    g.strokeStyle = C.goldD; g.lineWidth = 2.5;
    g.beginPath(); g.moveTo(-40.5, 16); g.quadraticCurveTo(-41, 20.4, -36, 20.4); g.lineTo(20, 20.4);
    g.quadraticCurveTo(33.5, 20.4, 35.4, 9); g.quadraticCurveTo(36, 3.6, 30.6, 4.6); g.stroke();
    g.lineWidth = 1.9;
    g.beginPath(); g.moveTo(-20, 11); g.lineTo(-21, 20); g.moveTo(8, 11); g.lineTo(9, 20); g.stroke();
  }

  // ----- art: reindeer (legs are drawn live)
  function paintDeer(g, scarf) {
    var fur = '#9a6b45', furD = '#7b5133', belly = '#d6ba92', antler = '#eedcae';
    // far antler
    g.strokeStyle = '#bfa878'; g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(19.5, -21); g.quadraticCurveTo(18.6, -27, 21.8, -31.6); g.moveTo(19.2, -26.6); g.lineTo(23.4, -28); g.stroke();
    // tail
    g.fillStyle = C.snow; oval(g, -16, -3.6, 3.2, 2.5, -0.5);
    // body
    g.fillStyle = fur;
    oval(g, 0, 0, 15, 8.6, 0); oval(g, -8.5, -1, 8.6, 8.2, 0); oval(g, 9, -0.2, 8.2, 9, 0);
    g.fillStyle = belly; oval(g, 0.5, 4.6, 9.5, 3.3, 0);
    // neck
    g.fillStyle = fur;
    g.beginPath(); g.moveTo(5, -5); g.lineTo(12.5, 2); g.lineTo(22.5, -12.5); g.lineTo(15, -19.5); g.closePath(); g.fill();
    g.fillStyle = belly;
    g.beginPath(); g.moveTo(12.5, 2.5); g.quadraticCurveTo(18, 0, 20.5, -9); g.quadraticCurveTo(15, -4, 11.4, -3.2); g.closePath(); g.fill();
    // ear
    g.fillStyle = furD;
    g.beginPath(); g.moveTo(16.6, -19.6); g.quadraticCurveTo(11.2, -26, 9.4, -22.4); g.quadraticCurveTo(11.6, -19, 15.4, -17.8); g.closePath(); g.fill();
    // head
    g.fillStyle = fur; oval(g, 21, -17, 7.6, 5.3, 0.26);
    g.fillStyle = belly; oval(g, 27.2, -14.4, 3.9, 3.2, 0.2);
    g.fillStyle = '#2a170d'; disc(g, 30.3, -15, 1.75);
    g.fillStyle = 'rgba(232,120,120,.45)'; disc(g, 23.8, -14.6, 1.5);
    g.fillStyle = '#1c120c'; disc(g, 22.2, -18.6, 1.25);
    g.fillStyle = '#fff'; disc(g, 22.6, -19, 0.45);
    g.strokeStyle = '#2a170d'; g.lineWidth = 0.6; g.beginPath(); g.moveTo(26.4, -12.4); g.quadraticCurveTo(28, -11.4, 29.6, -12.2); g.stroke();
    // near antler
    g.strokeStyle = antler; g.lineWidth = 1.8;
    g.beginPath(); g.moveTo(17, -21.4); g.quadraticCurveTo(12.6, -27.4, 15, -34.4);
    g.moveTo(14.4, -26.4); g.lineTo(19, -29.6); g.moveTo(14, -30.4); g.lineTo(18, -34); g.stroke();
    // blanket
    g.fillStyle = C.berry;
    g.beginPath(); g.moveTo(-7, -8.2); g.quadraticCurveTo(-1, -10, 5, -8.2); g.lineTo(5.6, -0.6); g.quadraticCurveTo(-1, 1, -7.6, -0.6); g.closePath(); g.fill();
    g.strokeStyle = C.gold; g.lineWidth = 1; g.beginPath(); g.moveTo(-7.4, -1.2); g.quadraticCurveTo(-1, 0.4, 5.4, -1.2); g.stroke();
    // collar or scarf
    if (scarf) {
      g.strokeStyle = C.pineB; g.lineWidth = 3.4; g.beginPath(); g.moveTo(8.4, -8.4); g.lineTo(15.6, -2); g.stroke();
      g.fillStyle = C.pineB;
      g.beginPath(); g.moveTo(9, -8.6); g.quadraticCurveTo(2, -13, -4.6, -12); g.lineTo(-3.4, -8.6); g.quadraticCurveTo(3, -9.4, 9.6, -5.6); g.closePath(); g.fill();
      g.strokeStyle = C.snow; g.lineWidth = 0.9; g.beginPath(); g.moveTo(-3.6, -11.8); g.lineTo(-2.6, -8.8); g.stroke();
    } else {
      g.strokeStyle = C.berry; g.lineWidth = 2.8; g.beginPath(); g.moveTo(8.6, -8.2); g.lineTo(15.4, -2.2); g.stroke();
      g.fillStyle = C.gold; disc(g, 13.6, -1.2, 1.9);
      g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(13, -0.9, 1.2, 1.1);
    }
  }

  // ----- art: trees and friends
  function paintPine(g, body, hi, snow, trunk) {
    var tiers = [[-88, -56, 13], [-72, -32, 20], [-52, -7, 27]];
    g.fillStyle = trunk; g.fillRect(-3, -10, 6, 10);
    for (var k = 2; k >= 0; k--) {
      var ap = tiers[k][0], ba = tiers[k][1], hw = tiers[k][2], mid = (ap + ba) / 2, d = ba - ap;
      g.fillStyle = body;
      g.beginPath(); g.moveTo(0, ap); g.quadraticCurveTo(hw * 0.32, mid, hw, ba); g.quadraticCurveTo(0, ba + 6, -hw, ba); g.quadraticCurveTo(-hw * 0.32, mid, 0, ap); g.fill();
      g.fillStyle = hi;
      g.beginPath(); g.moveTo(0, ap); g.quadraticCurveTo(-hw * 0.32, mid, -hw, ba); g.quadraticCurveTo(-hw * 0.4, ba + 3.4, 0, ba + 2.8); g.closePath(); g.fill();
      g.fillStyle = snow;
      g.beginPath(); g.moveTo(0, ap - 1.5);
      g.quadraticCurveTo(hw * 0.26, ap + d * 0.42, hw * 0.66, ap + d * 0.7);
      g.quadraticCurveTo(hw * 0.36, ap + d * 0.56, hw * 0.16, ap + d * 0.7);
      g.quadraticCurveTo(0, ap + d * 0.5, -hw * 0.2, ap + d * 0.72);
      g.quadraticCurveTo(-hw * 0.34, ap + d * 0.54, -hw * 0.62, ap + d * 0.66);
      g.quadraticCurveTo(-hw * 0.26, ap + d * 0.4, 0, ap - 1.5);
      g.fill();
    }
  }
  function paintSnowman(g) {
    // origin at the middle of the base
    g.strokeStyle = C.cocoa; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(-7, -31); g.lineTo(-17, -39); g.moveTo(-14, -36.6); g.lineTo(-17.4, -34.6);
    g.moveTo(7, -31); g.lineTo(16, -42); g.moveTo(13.4, -38.8); g.lineTo(17.4, -39.4); g.stroke();
    g.fillStyle = SNOW_HI; disc(g, 0, -13, 13.5); disc(g, 0, -31, 9.8); disc(g, 0, -45, 7.2);
    g.fillStyle = 'rgba(120,150,190,.32)';
    g.beginPath(); g.arc(0, -13, 13.5, -0.9, 1.7); g.quadraticCurveTo(7, -11, 8.4, -23.6); g.fill();
    g.beginPath(); g.arc(0, -31, 9.8, -0.9, 1.7); g.quadraticCurveTo(5, -29.6, 6.1, -38.7); g.fill();
    g.fillStyle = C.pineB;
    g.beginPath(); g.moveTo(-7, -40.6); g.quadraticCurveTo(0, -36.6, 7, -40.6); g.lineTo(6.4, -37); g.quadraticCurveTo(0, -33.4, -6.4, -37); g.closePath(); g.fill();
    g.fillRect(3, -38.4, 3.6, 10);
    g.fillStyle = C.berry;
    g.beginPath(); g.arc(0, -47.4, 7.4, Math.PI, 0); g.lineTo(7.4, -46.2); g.lineTo(-7.4, -46.2); g.closePath(); g.fill();
    g.fillStyle = C.snow; rrect(g, -8, -48, 16, 3, 1.5); g.fill();
    g.fillStyle = C.gold; disc(g, 0, -55.4, 2.6);
    g.fillStyle = '#16202e'; disc(g, -2.6, -44.4, 0.95); disc(g, 2.9, -44.4, 0.95); disc(g, 0, -33, 1); disc(g, 0, -27.6, 1);
    disc(g, -2.6, -40.8, 0.5); disc(g, -0.9, -40.1, 0.5); disc(g, 0.9, -40.1, 0.5); disc(g, 2.6, -40.8, 0.5);
    g.fillStyle = C.ember;
    g.beginPath(); g.moveTo(0, -43.6); g.lineTo(7.4, -42.2); g.lineTo(0, -41.2); g.closePath(); g.fill();
  }
  function paintLamp(g) {
    g.fillStyle = '#16233a'; g.fillRect(-1.5, -50, 3, 50); rrect(g, -4.5, -5, 9, 5, 1.5); g.fill();
    g.fillRect(-5.4, -52, 10.8, 2.4);
    g.fillStyle = '#ffe9a8'; rrect(g, -4.2, -63, 8.4, 11.4, 1.4); g.fill();
    g.fillStyle = C.gold; g.fillRect(-1.2, -60.4, 2.4, 6.4);
    g.strokeStyle = '#16233a'; g.lineWidth = 1.3; g.strokeRect(-4.2, -63, 8.4, 11.4);
    g.fillStyle = '#16233a';
    g.beginPath(); g.moveTo(-6.4, -62.6); g.lineTo(0, -68.6); g.lineTo(6.4, -62.6); g.closePath(); g.fill();
    g.fillStyle = SNOW_HI; oval(g, 0, -66.6, 4.6, 2.3, 0);
  }
  function paintFence(g) {
    g.strokeStyle = '#5a3a26'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, 7); g.lineTo(104, 7); g.moveTo(0, 13); g.lineTo(104, 13); g.stroke();
    for (var i = 0; i < 4; i++) {
      var x = 13 + i * 26;
      g.fillStyle = '#6b4630'; rrect(g, x - 2.6, 2, 5.2, 18, 1.6); g.fill();
      g.fillStyle = SNOW_HI; oval(g, x, 2.4, 3.8, 2.2, 0);
    }
  }

  // ----- art: houses
  var WALLS = [
    { wall: '#a32a3d', trim: '#f1e6d2', door: '#0f4d3a', style: 0 },
    { wall: '#7d4f30', trim: '#f1e6d2', door: '#b3243d', style: 0 },
    { wall: '#1f6b52', trim: '#f1e6d2', door: '#c9962a', style: 2 },
    { wall: '#375a86', trim: '#f1e6d2', door: '#b3243d', style: 0 },
    { wall: '#dccfae', trim: '#5a3a26', door: '#0f4d3a', style: 1 },
    { wall: '#c38f2c', trim: '#f8f1dd', door: '#8f1329', style: 2 }
  ];
  var BULBS = [C.berry, C.gold, C.pineB, '#7fb8ee'];

  function roofYAt(h, x) {
    var rx = h.rx, ry = h.ry, n = h.rn;
    for (var i = 1; i < n; i++) {
      if (x <= rx[i]) return ry[i - 1] + (ry[i] - ry[i - 1]) * ((x - rx[i - 1]) / (rx[i] - rx[i - 1])) - 3;
    }
    return ry[n - 1] - 3;
  }

  function buildHouse(h) {
    var gy = L.groundY, hc = h.f * L.span, ridgeH = hc - h.cr, roofH, e = 9, n, pk;
    if (h.type === 4) roofH = 9;
    else {
      roofH = h.w * (h.type === 3 ? 0.36 + 0.08 * h.roofK : 0.27 + 0.17 * h.roofK);
      if (roofH > ridgeH - 42) roofH = ridgeH - 42;
      if (roofH < 20) roofH = 20;
    }
    h.roofH = roofH; h.topY = gy - hc; h.ridgeY = gy - ridgeH; h.wallY = h.ridgeY + roofH;
    h.x0 = h.cx - h.chimFrac * h.w; h.x1 = h.x0 + h.w;
    var x0 = h.x0, x1 = h.x1, w = h.w, wy = h.wallY, ry = h.ridgeY;
    if (h.type === 4) {
      h.rx[0] = x0 - 5; h.ry[0] = ry; h.rx[1] = x1 + 5; h.ry[1] = ry; n = 2; h.peakX = x0 + w / 2;
    } else if (h.type === 3) {
      h.rx[0] = x0 - e; h.ry[0] = wy + 3; h.rx[1] = x0 + w * 0.17; h.ry[1] = wy - roofH * 0.6;
      h.rx[2] = x0 + w * 0.5; h.ry[2] = ry; h.rx[3] = x0 + w * 0.83; h.ry[3] = wy - roofH * 0.6;
      h.rx[4] = x1 + e; h.ry[4] = wy + 3; n = 5; h.peakX = x0 + w / 2;
    } else {
      pk = h.type === 1 ? 0.34 : (h.type === 2 ? 0.66 : 0.5);
      h.rx[0] = x0 - e; h.ry[0] = wy + 3; h.rx[1] = x0 + w * pk; h.ry[1] = ry; h.rx[2] = x1 + e; h.ry[2] = wy + 3; n = 3;
      h.peakX = x0 + w * pk;
    }
    h.rn = n; h.minX = h.rx[0]; h.maxX = h.rx[n - 1]; h.cwOut = h.cw + 10;

    // windows (stored relative to the left wall) and the door
    var wallH = gy - wy, cols = w < 124 ? 2 : 3, rows = wallH < 66 ? 1 : Math.min(5, Math.floor((wallH - 4) / 46));
    if (rows < 1) rows = 1;
    var rowH = (wallH - 4) / rows, ww = 16, wh = clamp(rowH - 24, 13, 21), nw = 0, r, c2;
    h.doorH = Math.min(30, wallH - 10);
    var dc = h.doorSel % cols;
    for (r = 0; r < rows; r++) {
      var cy = r === rows - 1 ? gy - h.doorH + 2 + wh / 2 : wy + 6 + rowH * (r + 0.5);
      for (c2 = 0; c2 < cols; c2++) {
        var cxw = 12 + (w - 24) * (c2 + 0.5) / cols;
        if (r === rows - 1 && c2 === dc) { h.doorX = cxw; continue; }
        h.win[nw * 4] = cxw - ww / 2; h.win[nw * 4 + 1] = cy - wh / 2; h.win[nw * 4 + 2] = ww; h.win[nw * 4 + 3] = wh;
        nw++;
      }
    }
    h.nWin = nw;

    // sprite: dark version on the left half, lit version on the right half
    var ppu = L.ppu;
    h.ox = Math.floor((h.minX - 12) * ppu) / ppu; h.oy = Math.floor((h.topY - 12) * ppu) / ppu;
    h.pw = Math.ceil((h.maxX + 12 - h.ox) * ppu); h.ph = Math.ceil((gy + 12 - h.oy) * ppu);
    h.sw = h.pw / ppu; h.sh = h.ph / ppu;
    if (!h.c) h.c = document.createElement('canvas');
    h.c.width = h.pw * 2; h.c.height = h.ph;
    var g = h.c.getContext('2d');
    for (var half = 0; half < 2; half++) {
      g.save();
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.beginPath(); g.rect(half * h.pw, 0, h.pw, h.ph); g.clip();
      g.setTransform(ppu, 0, 0, ppu, half * h.pw - h.ox * ppu, -h.oy * ppu);
      paintHouse(g, h, half === 1);
      g.restore();
    }
  }

  function paintHouse(g, h, lit) {
    var gy = L.groundY, x0 = h.x0, x1 = h.x1, w = h.w, wy = h.wallY, ry = h.ridgeY, ty = h.topY, cx = h.cx;
    var P = WALLS[h.col], rng = mulberry(h.seed), n = h.rn, rx = h.rx, ryy = h.ry, i, y, x, grd;
    g.lineJoin = 'round'; g.lineCap = 'round';

    if (lit) { g.fillStyle = 'rgba(242,193,78,.2)'; oval(g, (x0 + x1) / 2, gy + 4, w * 0.6, 6.5, 0); }

    // chimney stack (drawn first: the walls and roof hide its foot)
    var half = h.cwOut / 2, cb = Math.max(roofYAt(h, cx - half), roofYAt(h, cx + half), roofYAt(h, cx)) + 12;
    g.fillStyle = '#8a3626'; g.fillRect(cx - half, ty + 3, h.cwOut, cb - ty - 3);
    g.fillStyle = 'rgba(0,0,0,.2)'; g.fillRect(cx + half * 0.36, ty + 3, half * 0.64, cb - ty - 3);
    g.fillStyle = 'rgba(255,225,200,.2)';
    for (y = ty + 10, i = 0; y < cb; y += 5.2, i++) {
      g.fillRect(cx - half, y, h.cwOut, 0.7);
      for (x = cx - half + (i % 2 ? 4 : 9); x < cx + half - 1; x += 10) g.fillRect(x, y, 0.7, 5.2);
    }

    // walls (with the gable under the roof)
    g.beginPath(); g.moveTo(x0, gy + 3); g.lineTo(x0, wy);
    for (i = 1; i < n - 1; i++) g.lineTo(rx[i], ryy[i] + 3);
    g.lineTo(x1, wy); g.lineTo(x1, gy + 3); g.closePath();
    g.fillStyle = P.wall; g.fill();
    g.save(); g.clip();
    if (P.style === 0) {
      g.strokeStyle = 'rgba(0,0,0,.15)'; g.lineWidth = 0.8; g.beginPath();
      for (y = gy - 6; y > ry; y -= 8.5) { g.moveTo(x0, y); g.lineTo(x1, y); }
      g.stroke();
    } else if (P.style === 1) {
      g.strokeStyle = '#5a3a26'; g.lineWidth = 3; g.beginPath();
      g.moveTo(x0 + 1.5, gy); g.lineTo(x0 + 1.5, wy); g.moveTo(x1 - 1.5, gy); g.lineTo(x1 - 1.5, wy);
      g.moveTo(x0, wy + 1); g.lineTo(x1, wy + 1);
      g.moveTo(h.peakX, wy); g.lineTo(h.peakX, ry);
      g.moveTo(x0 + w * 0.5, wy + 1); g.lineTo(x0 + w * 0.5, wy + 14);
      g.moveTo(x0 + 2, wy + 22); g.lineTo(x0 + 22, wy + 2); g.moveTo(x1 - 2, wy + 22); g.lineTo(x1 - 22, wy + 2);
      g.stroke();
    } else {
      g.fillStyle = 'rgba(0,0,0,.14)';
      for (y = gy - 6, i = 0; y > ry; y -= 7, i++) {
        for (x = x0 + (i % 2 ? 4 : 12) + rng() * 4; x < x1 - 6; x += 15 + rng() * 9) g.fillRect(x, y, 6.5, 1.2);
      }
    }
    g.fillStyle = 'rgba(0,0,0,.2)'; g.fillRect(x0, wy, w, 5);
    g.fillStyle = 'rgba(0,0,0,.13)'; g.fillRect(x0 + w * 0.74, ry, w * 0.26, gy - ry + 4);
    g.fillStyle = 'rgba(255,255,255,.07)'; g.fillRect(x0, ry, w * 0.1, gy - ry + 4);
    g.restore();

    // window glow
    if (lit) {
      for (i = 0; i < h.nWin; i++) {
        var gx = x0 + h.win[i * 4] + h.win[i * 4 + 2] / 2, gyy = h.win[i * 4 + 1] + h.win[i * 4 + 3] / 2;
        grd = g.createRadialGradient(gx, gyy, 4, gx, gyy, 24);
        grd.addColorStop(0, 'rgba(255,214,120,.42)'); grd.addColorStop(1, 'rgba(255,214,120,0)');
        g.fillStyle = grd; g.fillRect(gx - 24, gyy - 24, 48, 48);
      }
    }
    // windows
    for (i = 0; i < h.nWin; i++) {
      var wx = x0 + h.win[i * 4], wyy = h.win[i * 4 + 1], ww = h.win[i * 4 + 2], wh = h.win[i * 4 + 3];
      g.fillStyle = P.trim; rrect(g, wx - 1.9, wyy - 1.9, ww + 3.8, wh + 3.8, 3.4); g.fill();
      if (lit) {
        grd = g.createLinearGradient(0, wyy, 0, wyy + wh);
        grd.addColorStop(0, '#fff3c4'); grd.addColorStop(1, '#f5b947');
        g.fillStyle = grd;
      } else g.fillStyle = '#0c1b2e';
      rrect(g, wx, wyy, ww, wh, 1.8); g.fill();
      if (lit && i === 0) {            // a tiny tree in one window
        g.fillStyle = '#1f6b52';
        g.beginPath(); g.moveTo(wx + ww / 2, wyy + 3.4); g.lineTo(wx + ww / 2 + 5, wyy + wh); g.lineTo(wx + ww / 2 - 5, wyy + wh); g.closePath(); g.fill();
        g.fillStyle = C.berry; disc(g, wx + ww / 2 - 1.4, wyy + wh - 5, 0.9); disc(g, wx + ww / 2 + 1.8, wyy + wh - 2.6, 0.9);
      }
      if (!lit) {
        g.fillStyle = 'rgba(185,199,216,.17)';
        g.beginPath(); g.moveTo(wx + 2, wyy + wh - 2); g.lineTo(wx + ww - 5, wyy + 2); g.lineTo(wx + ww - 2, wyy + 2); g.lineTo(wx + 5, wyy + wh - 2); g.closePath(); g.fill();
      }
      g.fillStyle = P.trim; g.fillRect(wx + ww / 2 - 0.7, wyy, 1.4, wh); g.fillRect(wx, wyy + wh * 0.46 - 0.7, ww, 1.4);
      g.fillStyle = SNOW_HI; rrect(g, wx - 3.2, wyy + wh + 1.2, ww + 6.4, 3.2, 1.6); g.fill();
    }
    // attic window
    if (h.type !== 4 && h.roofH >= 30) {
      var ax = h.peakX, ay = wy - h.roofH * 0.36;
      g.fillStyle = P.trim; disc(g, ax, ay, 6.6);
      g.fillStyle = lit ? '#ffe39a' : '#0c1b2e'; disc(g, ax, ay, 4.8);
      g.fillStyle = P.trim; g.fillRect(ax - 0.6, ay - 4.8, 1.2, 9.6); g.fillRect(ax - 4.8, ay - 0.6, 9.6, 1.2);
    }
    // door
    var dx = x0 + h.doorX, dh = h.doorH, dw = 17;
    g.fillStyle = P.trim; rrect(g, dx - dw / 2 - 1.8, gy - dh - 1.8, dw + 3.6, dh + 3, 4.6); g.fill();
    g.fillStyle = P.door; rrect(g, dx - dw / 2, gy - dh, dw, dh + 1.2, 3.4); g.fill();
    g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(dx - dw / 2 + 3, gy - dh * 0.44, dw - 6, dh * 0.34);
    g.fillStyle = C.gold; disc(g, dx + dw / 2 - 3.4, gy - dh * 0.42, 1.3);
    g.strokeStyle = C.pineB; g.lineWidth = 2.6; g.beginPath(); g.arc(dx, gy - dh + 8.6, 4, 0, TAU); g.stroke();
    g.fillStyle = C.berry; disc(g, dx, gy - dh + 12.6, 1.5);
    if (lit) { g.fillStyle = 'rgba(255,225,150,.9)'; disc(g, dx - 2.6, gy - dh + 6.2, 0.8); disc(g, dx + 3, gy - dh + 9.8, 0.8); disc(g, dx - 3.4, gy - dh + 10.4, 0.8); }

    // roof: dark edge, then a thick blanket of snow
    g.fillStyle = h.col % 2 ? '#2b1c14' : '#1c2c44';
    if (h.type === 4) {
      g.fillRect(x0 - 5, ry, w + 10, 9);
    } else {
      g.beginPath(); g.moveTo(rx[0], ryy[0]);
      for (i = 1; i < n; i++) g.lineTo(rx[i], ryy[i]);
      g.lineTo(rx[n - 1], ryy[n - 1] + 5);
      for (i = n - 2; i >= 1; i--) g.lineTo(rx[i], ryy[i] + 8);
      g.lineTo(rx[0], ryy[0] + 5); g.closePath(); g.fill();
    }
    g.strokeStyle = SNOW_LO; g.lineWidth = 8;
    g.beginPath(); g.moveTo(rx[0], ryy[0] - 1);
    for (i = 1; i < n; i++) g.lineTo(rx[i], ryy[i] - 1);
    g.stroke();
    g.strokeStyle = SNOW_HI; g.lineWidth = 6.4;
    g.beginPath(); g.moveTo(rx[0], ryy[0] - 2.8);
    for (i = 1; i < n; i++) g.lineTo(rx[i], ryy[i] - 2.8);
    g.stroke();
    // snow bumps along the roof and icicles at the eaves
    g.fillStyle = SNOW_HI;
    for (i = 0; i < 5; i++) {
      x = h.minX + 8 + rng() * (h.maxX - h.minX - 16);
      if (Math.abs(x - cx) < half + 7) continue;
      oval(g, x, roofYAt(h, x) - 0.6, 5 + rng() * 4, 2.6, 0);
    }
    for (i = 0; i < 2; i++) {
      var ex = i ? rx[n - 1] : rx[0], ey = (i ? ryy[n - 1] : ryy[0]) + (h.type === 4 ? 8.6 : 1), dir = i ? -1 : 1;
      g.beginPath(); g.moveTo(ex + dir * 1, ey); g.lineTo(ex + dir * 2.6, ey + 8); g.lineTo(ex + dir * 4.2, ey); g.closePath(); g.fill();
      g.beginPath(); g.moveTo(ex + dir * 5, ey); g.lineTo(ex + dir * 6.2, ey + 5); g.lineTo(ex + dir * 7.4, ey); g.closePath(); g.fill();
    }
    // chimney cap, opening and the ember glow inside
    g.fillStyle = '#d8c6a6'; rrect(g, cx - half - 2.6, ty - 0.6, h.cwOut + 5.2, 6.4, 2.2); g.fill();
    g.fillStyle = 'rgba(0,0,0,.2)'; g.fillRect(cx - half - 1.6, ty + 4.2, h.cwOut + 3.2, 1.4);
    g.fillStyle = '#070b12'; oval(g, cx, ty + 2.5, h.cw / 2 - 0.4, 2.7, 0);
    g.fillStyle = lit ? 'rgba(255,170,80,.95)' : 'rgba(240,138,60,.6)'; oval(g, cx, ty + 3.3, h.cw / 2 - 4.5, 1.3, 0);
    g.fillStyle = SNOW_HI;
    // snow on the chimney cap, clear of the opening
    oval(g, cx - half - 1.4, ty - 0.6, 3.4, 2.5, 0); oval(g, cx + half + 1.4, ty - 0.6, 3.4, 2.5, 0);
    // snow hugging the foot of the stack
    oval(g, cx - half - 1, roofYAt(h, cx - half) - 0.5, 5, 3, 0); oval(g, cx + half + 1, roofYAt(h, cx + half) - 0.5, 5, 3, 0);

    // string of lights under the eaves
    var nb = Math.round(w / 15), ly = wy + 6.5;
    g.strokeStyle = 'rgba(10,16,26,.7)'; g.lineWidth = 0.7;
    g.beginPath(); g.moveTo(x0 + 2, ly); g.quadraticCurveTo(x0 + w / 2, ly + 6, x1 - 2, ly); g.stroke();
    for (i = 0; i < nb; i++) {
      var t = (i + 0.5) / nb, bx = x0 + 2 + (w - 4) * t, by = ly + 6 * 2 * t * (1 - t) + 1.2;
      if (lit) {
        g.fillStyle = 'rgba(255,240,200,.3)'; disc(g, bx, by, 3.6);
        g.fillStyle = BULBS[i % 4]; disc(g, bx, by, 1.7);
        g.fillStyle = 'rgba(255,255,255,.7)'; disc(g, bx - 0.5, by - 0.5, 0.55);
      } else { g.fillStyle = '#42566f'; disc(g, bx, by, 1.4); }
    }
    // snow piled at the foot of the walls
    g.fillStyle = SNOW_HI;
    oval(g, x0 + 3, gy + 2, 13, 5.5, 0); oval(g, x1 - 5, gy + 2.4, 15, 6, 0); oval(g, x0 + w * 0.5, gy + 3.4, w * 0.3, 3.6, 0);
    if (lit) { g.fillStyle = 'rgba(255,214,120,.25)'; oval(g, dx, gy + 3, 13, 3, 0); }
  }

  // ----- static layers
  function buildStatic() {
    var g = sky.g, Vw = L.Vw, Vh = L.Vh, gy = L.groundY, i, grd, rng = mulberry(20261224);
    sky.c.width = canvas.width; sky.c.height = canvas.height;
    g.setTransform(L.ppu, 0, 0, L.ppu, 0, 0);
    grd = g.createLinearGradient(0, 0, 0, gy);
    grd.addColorStop(0, '#040a15'); grd.addColorStop(0.42, '#0a1626'); grd.addColorStop(0.78, '#11284a'); grd.addColorStop(1, '#214577');
    g.fillStyle = grd; g.fillRect(0, 0, Vw, Vh + 1);
    var mx = L.moonX, my = L.moonY, mr = L.moonR;
    grd = g.createRadialGradient(mx, my, mr * 0.7, mx, my, mr * 5);
    grd.addColorStop(0, 'rgba(176,206,255,.34)'); grd.addColorStop(0.35, 'rgba(150,186,245,.12)'); grd.addColorStop(1, 'rgba(150,186,245,0)');
    g.fillStyle = grd; g.fillRect(mx - mr * 5, my - mr * 5, mr * 10, mr * 10);
    var nStars = clamp(Math.round(Vw * gy / 2300), 50, 200), limit = gy - L.span * 0.12;
    for (i = 0; i < nStars; i++) {
      var sx = rng() * Vw, sy = rng() * limit, sr = 0.45 + rng() * rng() * 1.3, dd = Math.sqrt((sx - mx) * (sx - mx) + (sy - my) * (sy - my));
      if (dd < mr * 1.5) continue;
      g.globalAlpha = (0.35 + rng() * 0.6) * (1 - 0.6 * sy / limit);
      g.fillStyle = rng() < 0.16 ? '#ffe7ae' : (rng() < 0.3 ? '#b9d2ff' : C.snow);
      disc(g, sx, sy, sr);
      if (sr > 1.35) { g.fillRect(sx - sr * 2.4, sy - 0.22, sr * 4.8, 0.44); g.fillRect(sx - 0.22, sy - sr * 2.4, 0.44, sr * 4.8); }
      if (i < 12) { twX[i] = sx; twY[i] = sy * 0.8; twP[i] = rng() * TAU; }
    }
    g.globalAlpha = 1;
    grd = g.createRadialGradient(mx - mr * 0.3, my - mr * 0.3, mr * 0.2, mx, my, mr);
    grd.addColorStop(0, '#fffdf2'); grd.addColorStop(1, '#e9e2c6');
    g.fillStyle = grd; disc(g, mx, my, mr);
    g.fillStyle = 'rgba(160,170,160,.3)';
    disc(g, mx - mr * 0.34, my - mr * 0.1, mr * 0.2); disc(g, mx + mr * 0.3, my - mr * 0.42, mr * 0.13); disc(g, mx + mr * 0.2, my + mr * 0.38, mr * 0.24); disc(g, mx - mr * 0.24, my + mr * 0.5, mr * 0.1);

    // gradients used every frame
    grdFar = ctx.createLinearGradient(0, gy - L.span * 0.38, 0, gy);
    grdFar.addColorStop(0, '#3a5c90'); grdFar.addColorStop(0.5, '#213e69'); grdFar.addColorStop(1, '#172f52');
    grdHill = ctx.createLinearGradient(0, gy - L.span * 0.17, 0, gy);
    grdHill.addColorStop(0, '#6f91c0'); grdHill.addColorStop(1, '#2d4c78');
    grdGround = ctx.createLinearGradient(0, gy - 3, 0, Math.max(gy + 60, Vh));
    grdGround.addColorStop(0, '#f2f6fb'); grdGround.addColorStop(0.12, '#d3dfee'); grdGround.addColorStop(1, '#8aa2c2');
    grdFgA = ctx.createLinearGradient(0, gy + L.gs * 0.36, 0, Vh);
    grdFgA.addColorStop(0, '#c2d2e6'); grdFgA.addColorStop(1, '#7890b4');
    grdFgB = ctx.createLinearGradient(0, gy + L.gs * 0.64, 0, Vh);
    grdFgB.addColorStop(0, '#7f99be'); grdFgB.addColorStop(1, '#3c5682');

    // sprites
    for (i = 0; i < 4; i++) spr.gifts[i] = makeSprite(spr.gifts[i], 24, 24, 12, 13, giftPainter(i));
    spr.sleigh = makeSprite(spr.sleigh, 86, 62, 45, 38, paintSleigh);
    spr.deer[0] = makeSprite(spr.deer[0], 58, 50, 22, 38, function (g2) { paintDeer(g2, false); });
    spr.deer[1] = makeSprite(spr.deer[1], 58, 50, 22, 38, function (g2) { paintDeer(g2, true); });
    spr.pine = makeSprite(spr.pine, 60, 94, 30, 92, function (g2) { paintPine(g2, '#12553f', '#1c6e52', SNOW_HI, C.cocoa); });
    spr.pineMid = makeSprite(spr.pineMid, 60, 94, 30, 92, function (g2) { paintPine(g2, '#123f4a', '#184c57', '#93abc9', '#1a2c3c'); });
    spr.pineFar = makeSprite(spr.pineFar, 60, 94, 30, 92, function (g2) { paintPine(g2, '#1d3d63', '#22446c', '#5f80ad', '#1d3d63'); });
    spr.pineFg = makeSprite(spr.pineFg, 60, 94, 30, 92, function (g2) { paintPine(g2, '#0a2530', '#0d2c38', '#56729c', '#0a2530'); });
    spr.snowman = makeSprite(spr.snowman, 40, 62, 20, 60, paintSnowman);
    spr.lamp = makeSprite(spr.lamp, 16, 72, 8, 71, paintLamp);
    spr.fence = makeSprite(spr.fence, 104, 22, 0, 0, paintFence);
    spr.glow = makeSprite(spr.glow, 64, 64, 32, 32, function (g2) {
      var gr = g2.createRadialGradient(0, 0, 2, 0, 0, 32);
      gr.addColorStop(0, 'rgba(255,220,130,.6)'); gr.addColorStop(0.4, 'rgba(255,205,110,.2)'); gr.addColorStop(1, 'rgba(255,205,110,0)');
      g2.fillStyle = gr; g2.fillRect(-32, -32, 64, 64);
    });
    setFonts();
  }
  function giftPainter(i) { return function (g) { paintGift(g, GIFT_COL[i][0], GIFT_COL[i][1]); }; }
  function setFonts() {
    var f = '';
    try { f = window.getComputedStyle(document.documentElement).getPropertyValue('--font-display'); } catch (e) { f = ''; }
    f = (f || '').trim();
    if (f) displayFont = f;
    try { f = window.getComputedStyle(document.documentElement).getPropertyValue('--font-body'); } catch (e2) { f = ''; }
    f = (f || '').trim();
    if (f) bodyFont = f;
    fontPop = '700 ' + (22 / L.s).toFixed(2) + 'px ' + displayFont;
    fontBig = '700 ' + (27 / L.s).toFixed(2) + 'px ' + displayFont;
    fontNum = '800 ' + (19 / L.s).toFixed(2) + 'px ' + bodyFont;
  }

  function doLayout() {
    needLayout = false;
    var r = stage.getBoundingClientRect();
    var W = Math.max(240, Math.round(r.width)), H = Math.max(200, Math.round(r.height));
    // a fixed header that covers the top of the stage: keep the HUD clear of it
    var top = 0;
    if (headerEl) {
      var hr = headerEl.getBoundingClientRect();
      if (hr.height > 0 && hr.bottom > r.top + 1 && hr.top <= r.top + 1) top = Math.min(140, Math.round(hr.bottom - r.top));
    }
    if (top !== topInset) { topInset = top; stage.style.setProperty('--cr-top', top + 'px'); }
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (W * H * dpr * dpr > 3.6e6) dpr = Math.sqrt(3.6e6 / (W * H));
    var first = L.W === 0, oldRel = L.relX, oldVw = L.Vw, oldVh = L.Vh;
    L.W = W; L.H = H; L.dpr = dpr;
    L.s = Math.min(W / VW_MIN, H / VH_MIN);
    canvas.width = Math.max(1, Math.round(W * dpr)); canvas.height = Math.max(1, Math.round(H * dpr));
    L.Vw = W / L.s; L.Vh = H / L.s;
    L.ppu = canvas.width / L.Vw;
    // height of the HUD strip in CSS pixels; style.css makes it taller on big screens
    var hudPx = 53;
    try { if (window.matchMedia('(min-width: 700px) and (min-height: 620px)').matches) hudPx = 66; } catch (e) { /* keep the small one */ }
    L.hudU = (top + hudPx) / L.s;
    var topPad = L.hudU + 45, avail = L.Vh - topPad - REL_DY - 38;
    L.span = Math.min(avail, SPAN_MAX);
    var left = avail - L.span;
    L.sleighY = topPad + left * 0.35;
    L.relY = L.sleighY + REL_DY;
    L.groundY = L.relY + L.span;
    L.gs = L.Vh - L.groundY;
    L.sleighX = clamp(L.Vw * 0.38, 190, 300);
    L.relX = L.sleighX + REL_DX;
    L.nDeer = L.Vw >= 680 ? 3 : 2;
    L.moonR = clamp(L.span * 0.085, 22, 40);
    L.moonX = L.Vw * (L.Vw > 700 ? 0.8 : 0.72);
    L.moonY = Math.max(L.hudU + L.moonR + 26, L.sleighY * 0.55);
    if (!first) camX += oldRel - L.relX;      // the sleigh keeps its place in the world
    stage.style.setProperty('--cr-banner-top', Math.round((L.sleighY + 32) * L.s) + 'px');
    buildStatic();
    var i;
    for (i = 0; i < houses.length; i++) if (houses[i].on) buildHouse(houses[i]);
    for (i = 0; i < parts.length; i++) parts[i].on = false;
    for (i = 0; i < pops.length; i++) pops[i].on = false;
    if (first) seedSnow();
    else for (i = 0; i < FLAKES; i++) { fx[i] *= L.Vw / oldVw; fy[i] *= L.Vh / oldVh; }
    for (i = 0; i < STREAKS; i++) { sx_[i] = Math.random() * L.Vw; sy_[i] = L.hudU + Math.random() * (L.groundY - L.hudU); sl_[i] = rand(34, 80); sv_[i] = rand(0.75, 1.25); }
  }
  function seedSnow() {
    flakeN = reduceMotion ? 28 : FLAKES;
    for (var i = 0; i < FLAKES; i++) { fx[i] = Math.random() * L.Vw; fy[i] = Math.random() * L.Vh; fz[i] = 0.35 + Math.random() * 0.9; fp[i] = Math.random() * TAU; }
  }

  // ---------------------------------------------------------------- particles and pop-ups
  function emit(type, x, y, vx, vy, life, size, col, grav) {
    var p = parts[partPtr];
    partPtr = (partPtr + 1) % parts.length;
    p.on = true; p.type = type; p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.life = life; p.max = life; p.size = size; p.col = col; p.grav = grav;
  }
  function burstSparkle(x, y, n, power, spread) {
    if (reduceMotion) n = Math.ceil(n * 0.35);
    for (var i = 0; i < n; i++) {
      var a = -Math.PI / 2 + rand(-spread, spread), sp = rand(0.35, 1) * power;
      emit(0, x + rand(-6, 6), y, Math.cos(a) * sp, Math.sin(a) * sp, rand(0.45, 0.95), rand(2.4, 4.6), i % 3 === 0 ? 1 : (i % 3 === 1 ? 0 : 2), 150);
    }
  }
  function burstSnow(x, y, n, power) {
    if (reduceMotion) n = Math.ceil(n * 0.35);
    for (var i = 0; i < n; i++) {
      var a = -Math.PI / 2 + rand(-1.3, 1.3), sp = rand(0.3, 1) * power;
      emit(1, x + rand(-5, 5), y, Math.cos(a) * sp, Math.sin(a) * sp, rand(0.35, 0.7), rand(2.2, 5), 1, 320);
    }
  }
  // kind: 0 small word, 1 big word, 2 number, 3 big word with a lost heart after it.  fixed: x is a screen position (it does not scroll away)
  function popup(text, x, y, col, kind, fixed) {
    var p = pops[0], i;
    for (i = 0; i < pops.length; i++) { if (!pops[i].on) { p = pops[i]; break; } if (pops[i].t > p.t) p = pops[i]; }
    p.on = true; p.text = text; p.x = x; p.y = y; p.t = 0; p.dur = kind === 1 ? 1.25 : 1.0; p.col = col;
    p.big = kind === 1 || kind === 3; p.num = kind === 2; p.fixed = !!fixed; p.heart = kind === 3;
    ctx.font = p.num ? fontNum : (p.big ? fontBig : fontPop);
    p.w = ctx.measureText(text).width + (p.heart ? 30 / L.s : 0);
  }
  function nudge(mag) { if (reduceMotion) return; shakeT = 0.26; shakeMag = mag; }

  // ---------------------------------------------------------------- flight of a gift
  function giftXAt(x0, v0, w, t) { return x0 + w * t + (v0 - w) * (1 - Math.exp(-DRAG * t)) / DRAG; }
  function giftYAt(t) { return L.relY + (VY0 * t + 0.5 * GN * t * t) * L.span; }

  // What does the bottom of a gift meet between yPrev and y at column x?
  // 0 nothing, 1 into a chimney, 2 the rim of a chimney, 3 roof or wall, 4 the ground.
  function hitTest(x, yPrev, y) {
    for (var i = 0; i < houses.length; i++) {
      var h = houses[i];
      if (!h.on || x < h.minX || x > h.maxX) continue;
      var dx = x - h.cx, half = h.cwOut * 0.5;
      if (dx >= -half && dx <= half) {
        if (y < h.topY) continue;
        hitHouse = h; hitDx = dx;
        if (yPrev <= h.topY + 0.01) return (dx >= -h.cw * 0.5 && dx <= h.cw * 0.5) ? 1 : 2;
        return 3;
      }
      if (y >= roofYAt(h, x)) { hitHouse = h; hitDx = dx; return 3; }
    }
    if (y >= L.groundY) { hitHouse = null; return 4; }
    return 0;
  }
  // seconds until a gift dropped "now" in wind w would land dead centre in this chimney (negative: too late)
  function timeToCentre(h, w) {
    var yn = (h.topY - GIFT_HALF - L.relY) / L.span;
    var tf = (-VY0 + Math.sqrt(VY0 * VY0 + 2 * GN * yn)) / GN;
    return (h.cx - giftXAt(camX + L.relX, speed, w, tf)) / speed;
  }
  function findAim() {
    var i, h, t, bestT = 1e9;
    aimH = null;
    for (i = 0; i < houses.length; i++) {
      h = houses[i];
      if (!h.on || h.state !== 0 || h.inc) continue;
      t = timeToCentre(h, windCur);
      if (t > -(h.cw * 0.5 / speed) - 0.04 && t < bestT) { bestT = t; aimH = h; aimT = t; }
    }
  }
  function predict() {
    var x0 = camX + L.relX, py = giftYAt(0), step = 1 / 90, t, x, y, code;
    for (t = step; t < 1.7; t += step) {
      x = giftXAt(x0, speed, windCur, t); y = giftYAt(t);
      code = hitTest(x, py + GIFT_HALF, y + GIFT_HALF);
      if (code) { pred.code = code; pred.x = x; pred.y = y + GIFT_HALF; pred.dx = hitDx; pred.house = hitHouse; pred.t = t; return; }
      py = y;
    }
    pred.code = 0; pred.house = null;
  }

  function dropGift() {
    var g = null, i;
    for (i = 0; i < gifts.length; i++) if (gifts[i].st === 0) { g = gifts[i]; break; }
    if (!g) return;
    g.st = 1; g.x0 = camX + L.relX; g.v0 = speed; g.w = windCur; g.t = 0; g.x = g.x0; g.y = L.relY;
    g.rot = 0; g.vr = rand(-2.6, 2.6); g.style = nextStyle; g.house = null; g.tgt = null; g.bob0 = teamBob;
    nextStyle = (nextStyle + 1 + ((Math.random() * 2) | 0)) % 4;
    cooldown = COOLDOWN; recoil = 1; shelf = 1; readyPop = 0;
    if (phase !== 'attract') {
      // night one: remember which chimney this gift is heading for, so the helper ring stops asking for a tap
      if (night === 1) { predict(); if (pred.code === 1 && pred.house && pred.house.state === 0) { g.tgt = pred.house; g.tgt.inc = true; } }
      Sfx.drop();
      if (!reduceMotion) for (i = 0; i < 3; i++) emit(2, g.x0 + rand(-4, 4), L.relY + rand(-2, 6), speed * 0.4 + rand(-20, 20), rand(-30, 10), 0.4, 1.6, 0, 0);
    }
  }
  function tryDrop() {
    if (state !== 'playing' || phase !== 'run' || cooldown > 0) return;
    dropGift();
  }

  function addDecal(x, style) {
    var d = decals[decalPtr];
    decalPtr = (decalPtr + 1) % decals.length;
    d.on = true; d.x = x; d.style = style; d.rot = rand(-0.5, 0.5);
  }
  function wasteGift(x, y) {
    if (phase === 'attract') return;
    wasted++;
    if (streak >= 3) popup('Streak lost', x, y - 16, C.frost, 0, false);
    streak = 0;
  }
  function landOnGround(g, x) {
    burstSnow(x, L.groundY, 9, 110);
    addDecal(x, g.style);
    g.st = 0;
    if (phase !== 'attract') Sfx.thud();
  }

  function deliver(h, dx, g) {
    var quiet = phase === 'attract' || !h.scoring;
    if (h.state !== 0) {                       // already has one (or we were too late)
      burstSnow(h.cx, h.topY, 4, 60);
      if (!quiet && h.state === 1) popup('Already full!', h.cx, h.topY - 14, C.frost, 0, false);
      return;
    }
    h.state = 1; h.gulp = 1; h.ring = 1; h.smokeT = 0.5;
    if (quiet) { burstSparkle(h.cx, h.topY - 2, 7, 110, 1); return; }
    var perfect = Math.abs(dx) <= Math.max(4.5, h.cw * 0.14);
    var oldMult = multNow();
    var m = Math.min(5, 1 + Math.floor(streak / 3));
    var pts = (perfect ? 150 : 100) * m;
    streak++; if (streak > bestStreak) bestStreak = streak;
    score += pts; delivered++; nightDelivered++; nightResolved++;
    tapHint = false; happy = 1;
    burstSparkle(h.cx, h.topY - 2, perfect ? 20 : 11, perfect ? 190 : 140, perfect ? 1.3 : 1);
    if (perfect) popup('Perfect!', h.cx, h.topY - 16 - 25 / L.s, C.gold, 1, false);
    popup('+' + pts, h.cx, h.topY - 16, perfect ? '#ffe9a8' : C.snow, 2, false);
    Sfx.deliver(streak, perfect);
    if (multNow() > oldMult) { popup('\u00d7' + multNow() + ' streak!', L.sleighX + 16, L.sleighY + 56, C.gold, 1, true); Sfx.multUp(); }
    bump(el.score);
  }
  function multNow() { return Math.min(5, 1 + Math.floor(streak / 3)); }

  function skipHouse(h) {
    h.state = 2;
    if (phase === 'attract' || !h.scoring) return;
    nightResolved++; nightSkipped++;
    hearts--; streak = 0;
    popup('Missed!', h.cx, h.topY - 20, '#ffb3c0', 3, false);
    Sfx.lost(); nudge(4);
    var kids = el.hearts.children;
    if (kids[hearts]) { kids[hearts].classList.remove('is-pop'); void kids[hearts].getBoundingClientRect(); kids[hearts].classList.add('is-pop'); }
    if (hearts <= 0) { phase = 'ending'; phaseT = 0; }
  }

  // ---------------------------------------------------------------- spawning
  function spawnHouse(cx) {
    var h = null, i;
    for (i = 0; i < houses.length; i++) if (!houses[i].on) { h = houses[i]; break; }
    if (!h) return false;
    var attract = phase === 'attract', easy = !attract && night === 1 && nightSpawned < 3;
    h.on = true; h.cx = cx; h.seed = (Math.random() * 2147483647) | 0;
    h.w = rand(110, 152);
    h.type = [0, 0, 0, 1, 2, 3, 3, 4][(Math.random() * 8) | 0];
    h.chimFrac = h.type === 4 ? rand(0.32, 0.68) : [0.33, 0.5, 0.67][(Math.random() * 3) | 0] + rand(-0.02, 0.02);
    h.roofK = Math.random(); h.cr = h.type === 4 ? rand(20, 28) : rand(14, 21);
    h.col = (Math.random() * WALLS.length) | 0; h.doorSel = (Math.random() * 6) | 0;
    h.f = attract ? rand(0.42, 0.6) : (easy ? 0.5 : rand(cfg.fmin, cfg.fmax));
    h.cw = attract ? 50 : cfg.cw + (easy ? 8 : 0);
    h.scoring = !attract; h.inc = false; h.state = 0; h.lit = 0; h.gulp = 0; h.ring = 0; h.smokeT = 0; h.aimOff = rand(-9, 9);
    buildHouse(h);
    if (!attract) nightSpawned++;
    nextSpawnX = cx + Math.max(300, rand(cfg.gmin, cfg.gmax) * speed);
    return true;
  }
  function spawnDecor(x) {
    var i, h, d = null;
    for (i = 0; i < houses.length; i++) { h = houses[i]; if (h.on && x > h.minX - 34 && x < h.maxX + 34) return; }
    if ((phase === 'attract' || (phase === 'run' && nightSpawned < cfg.count)) && Math.abs(x - nextSpawnX) < 125) return;
    for (i = 0; i < decor.length; i++) if (!decor[i].on) { d = decor[i]; break; }
    if (!d) return;
    var r = Math.random();
    d.on = true; d.x = x; d.type = r < 0.5 ? 0 : (r < 0.68 ? 1 : (r < 0.84 ? 2 : 3)); d.k = rand(0.62, 1);
  }
  function spawnStuff() {
    var edge = camX + L.Vw + 190, guard = 0;
    while ((phase === 'attract' || (phase === 'run' && nightSpawned < cfg.count)) && nextSpawnX < edge && guard++ < 12) {
      if (!spawnHouse(nextSpawnX)) break;
    }
    guard = 0;
    while (nextDecorX < edge && guard++ < 40) { spawnDecor(nextDecorX); nextDecorX += rand(60, 250); }
  }
  function clearWorld() {
    var i;
    for (i = 0; i < houses.length; i++) houses[i].on = false;
    for (i = 0; i < gifts.length; i++) gifts[i].st = 0;
    for (i = 0; i < decor.length; i++) decor[i].on = false;
    for (i = 0; i < decals.length; i++) decals[i].on = false;
    for (i = 0; i < parts.length; i++) parts[i].on = false;
    for (i = 0; i < pops.length; i++) pops[i].on = false;
    falling = 0;
  }

  // ---------------------------------------------------------------- flow
  function beginAttract() {
    loadCfg(1);
    speed = cfg.speed; phase = 'attract'; phaseT = 0;
    windCur = 0; windTarget = 0; windOn = false;
    clearWorld();
    nextSpawnX = camX + L.relX + 190; nextDecorX = camX - 20;
    spawnStuff();
  }
  function startGame() {
    // a frantic tap that lands on "Play again" the instant it appears should not skip the score card
    if (state === 'over' && window.performance.now() - overAt < 800) return;
    Sfx.unlock(); Sfx.click();
    state = 'playing'; phase = 'fadeout'; phaseT = 0; pendingNight = 1; fadeDir = 1;
    score = 0; hearts = MAX_HEARTS; streak = 0; bestStreak = 0; delivered = 0; wasted = 0; night = 1;
    nightResolved = 0; loadCfg(1); tapHint = true;
    bestAtStart = best;
    // nothing left over from the last run may score in this one (a gift still in the
    // air when "Start over" is pressed would otherwise land during the fade)
    var i;
    for (i = 0; i < gifts.length; i++) gifts[i].st = 0;
    for (i = 0; i < houses.length; i++) houses[i].scoring = false;
    falling = 0;
    showScreens();
    hideWind();
    syncHud(true);
    blurActive();
    syncLoop();
  }
  function beginNight(n) {
    night = n; loadCfg(n);
    speed = cfg.speed; phase = 'run'; phaseT = 0;
    nightDelivered = 0; nightSkipped = 0; nightSpawned = 0; nightResolved = 0;
    windCur = 0; windTarget = 0; windOn = false; windT = rand(4.5, 6.5);
    cooldown = 0.35; readyPop = 0; shelf = 0; recoil = 0;
    clearWorld();
    // the first chimney: a little later on night one, so there is time to read the banner
    nextSpawnX = camX + L.relX + speed * (n === 1 ? 4.1 : 3.3); nextDecorX = camX - 20;
    spawnStuff();
    fade = 1; fadeDir = -1;
    el.bannerT.textContent = 'Night ' + n;
    el.bannerS.textContent = N_LINE[Math.min(n, N_LINE.length) - 1];
    el.banner.classList.add('is-on'); bannerT = 2.1;
    say('Night ' + n + '. ' + el.bannerS.textContent + '.');
    hideWind();
    syncHud(true);
  }
  function endNight() {
    var perfect = nightSkipped === 0, bonus = 250 * night + (perfect ? 500 : 0), back = false;
    score += bonus;
    if (hearts < MAX_HEARTS) { hearts++; back = true; }
    saveBest();
    el.sumH.textContent = 'Night ' + night + ' wrapped!';
    el.sumDel.textContent = nightDelivered + ' of ' + cfg.count;
    el.sumStreak.textContent = String(bestStreak);
    el.sumBonus.textContent = '+' + fmt(bonus);
    var extra = '';
    if (perfect) extra = 'Every single chimney! +500 is in that bonus.';
    if (back) extra += (extra ? ' ' : '') + 'A cocoa break wins back one heart.';
    el.sumExtra.textContent = extra; el.sumExtra.hidden = !extra;
    var nn = night + 1;
    el.sumNext.textContent = nn === 2 ? 'Next up: the helper ring is gone. Aim by eye.'
      : nn === 3 ? 'Next up: gusts of wind push falling gifts sideways. Watch the snow streaks.'
      : 'Next up: faster flying and narrower chimneys.';
    el.nextT.textContent = 'Start Night ' + nn;
    phase = 'summary'; summaryT = 0;
    showScreens();
    hideWind(); syncHud(true);
    if (back) {
      var kid = el.hearts.children[hearts - 1];
      if (kid) { kid.classList.remove('is-back'); void kid.getBoundingClientRect(); kid.classList.add('is-back'); }
      Sfx.heart();
    }
    Sfx.nightDone();
    say('Night ' + night + ' done. ' + nightDelivered + ' of ' + cfg.count + ' delivered.');
    if (lastKeyboard) focusSoon(el.next);
  }
  function nextNight() {
    if (state !== 'playing' || phase !== 'summary' || summaryT < 0.6) return;
    Sfx.click();
    phase = 'fadeout'; pendingNight = night + 1; fadeDir = 1;
    showScreens(); blurActive();
  }
  function gameOver() {
    state = 'over'; phase = 'idle'; overAt = window.performance.now();
    // compare with the best from before this run: saveBest() also runs between nights
    var isNew = score > bestAtStart && score > 0;
    saveBest();
    el.overScore.textContent = fmt(score);
    el.overBest.textContent = fmt(best);
    el.overNew.hidden = !isNew;
    el.overSub.textContent = delivered === 0 ? 'Not one chimney? The reindeer suggest a warm-up lap.'
      : (night >= 4 ? 'What a flight! Cocoa is on the reindeer tonight.'
      : 'Too many chimneys got away. The reindeer vote for cocoa.');
    el.overStats.textContent = delivered + (delivered === 1 ? ' gift' : ' gifts') + ' delivered \u00b7 reached Night ' + night + ' \u00b7 best streak ' + bestStreak;
    el.bestTitle.textContent = fmt(best);
    showScreens(); hideWind();
    Sfx.over();
    say('Run over. Score ' + score + '. Best ' + best + '.');
    if (lastKeyboard) focusSoon(el.again);
    syncLoop();
  }
  function saveBest() {
    if (score > best) { best = score; lsSet(K_BEST, String(best)); }
  }
  function pauseGame() {
    if (state !== 'playing') return;
    state = 'paused';
    stage.classList.add('is-paused');
    showScreens(); syncLoop(); drawSoon();
    if (lastKeyboard) focusSoon(el.resume);
  }
  function resumeGame() {
    if (state !== 'paused') return;
    Sfx.unlock(); Sfx.click();
    state = 'playing';
    stage.classList.remove('is-paused');
    showScreens(); blurActive(); syncLoop();
    if (phase === 'summary' && lastKeyboard) focusSoon(el.next);
  }
  function showScreens() {
    el.title.hidden = state !== 'title';
    el.paused.hidden = state !== 'paused';
    el.over.hidden = state !== 'over';
    el.summary.hidden = !(state === 'playing' && phase === 'summary');
    el.hud.hidden = state === 'title';
    el.pause.hidden = state !== 'playing';
    if (state !== 'playing') el.banner.classList.remove('is-on');
  }
  function blurActive() {
    try { var a = document.activeElement; if (a && a !== document.body && stage.contains(a) && a.blur) a.blur(); } catch (e) { /* ignore */ }
  }
  function focusSoon(node) { window.setTimeout(function () { try { if (node && !node.hidden && node.offsetParent !== null) node.focus(); } catch (e) { /* ignore */ } }, 60); }
  function say(text) { if (el.live) el.live.textContent = text; }
  function bump(node) {
    if (reduceMotion || !node) return;
    node.classList.remove('is-bump'); void node.getBoundingClientRect(); node.classList.add('is-bump');
  }
  function hideWind() { el.wind.hidden = true; }

  function syncHud(force) {
    var i, m, p, pr;
    if (force || score !== shownScore) { shownScore = score; el.score.textContent = fmt(score); }
    if (force || hearts !== shownHearts) {
      shownHearts = hearts;
      for (i = 0; i < el.hearts.children.length; i++) el.hearts.children[i].classList.toggle('is-lost', i >= hearts);
      el.hearts.setAttribute('aria-label', hearts + ' of ' + MAX_HEARTS + ' hearts left. Miss a house and you lose one.');
    }
    m = multNow(); p = m >= 5 ? 3 : streak % 3;
    if (force || m !== shownMult) {
      if (m > shownMult && !force) bump(el.mult);
      shownMult = m; el.multx.textContent = '\u00d7' + m; el.mult.classList.toggle('is-hot', m > 1);
    }
    if (force || p !== shownPips) { shownPips = p; for (i = 0; i < pips.length; i++) pips[i].classList.toggle('is-on', i < p); }
    pr = night * 10000 + nightResolved * 100 + cfg.count;
    if (force || pr !== shownProg) { shownProg = pr; el.prog.textContent = nightResolved + '/' + cfg.count; el.night.textContent = 'Night ' + night; }
  }

  // ---------------------------------------------------------------- update
  function update(dt) {
    var i, g, h, p, playing = state === 'playing';
    time += dt; phaseT += dt;
    camX += speed * dt;

    // fades between scenes
    if (fadeDir > 0) {
      fade += dt / 0.26;
      if (fade >= 1) { fade = 1; fadeDir = 0; if (phase === 'fadeout') beginNight(pendingNight); }
    } else if (fade > 0) { fade -= dt / 0.5; if (fade < 0) fade = 0; }

    if (bannerT > 0) { bannerT -= dt; if (bannerT <= 0) el.banner.classList.remove('is-on'); }
    if (cooldown > 0) { cooldown -= dt; if (cooldown <= 0) { cooldown = 0; readyPop = 0; } }
    else if (readyPop < 1) readyPop = Math.min(1, readyPop + dt / 0.16);
    if (recoil > 0) recoil = Math.max(0, recoil - dt / 0.22);
    if (shelf > 0 && cooldown <= 0.12) shelf = Math.max(0, shelf - dt / 0.12);
    if (happy > 0) happy = Math.max(0, happy - dt / 0.45);
    if (shakeT > 0) shakeT -= dt;
    teamBob = Math.sin(time * 2.3) * (reduceMotion ? 1 : 2.6);

    // wind
    if (playing && phase === 'run' && cfg.wind > 0) {
      windT -= dt;
      if (windT <= 0) {
        if (windOn) { windOn = false; windTarget = 0; windT = rand(3, 5.5); hideWind(); }
        else {
          windOn = true; windDir = Math.random() < 0.5 ? -1 : 1; windTarget = windDir * cfg.wind; windT = rand(3.6, 5.4);
          el.windA.textContent = windDir > 0 ? '\u203a\u203a\u203a' : '\u2039\u2039\u2039';
          el.wind.classList.toggle('is-left', windDir < 0);
          el.wind.hidden = false;
          Sfx.gust();
        }
      }
    } else if (windOn) { windOn = false; windTarget = 0; hideWind(); }
    var wr = 700 * dt;
    if (windCur < windTarget) windCur = Math.min(windTarget, windCur + wr);
    else if (windCur > windTarget) windCur = Math.max(windTarget, windCur - wr);

    spawnStuff();

    // gifts
    falling = 0;
    for (i = 0; i < gifts.length; i++) {
      g = gifts[i];
      if (g.st === 1) {
        var n = Math.max(1, Math.ceil(dt * 120)), step = dt / n, py = giftYAt(g.t), t = g.t, x = g.x, y = py, code = 0, k;
        for (k = 1; k <= n; k++) {
          t = g.t + step * k; x = giftXAt(g.x0, g.v0, g.w, t); y = giftYAt(t);
          code = hitTest(x, py + GIFT_HALF, y + GIFT_HALF);
          if (code) break;
          py = y;
        }
        g.t = t; g.x = x; g.y = y; g.rot += g.vr * dt;
        if (code !== 0 && g.tgt) { g.tgt.inc = false; g.tgt = null; }
        if (code === 1) {
          g.st = 2; g.tt = 0; g.house = hitHouse; g.ex = x; g.y = hitHouse.topY - GIFT_HALF;
          deliver(hitHouse, hitDx, g);
        } else if (code === 2 || code === 3) {
          g.st = 3; g.tt = 0;
          g.vx = code === 2 ? (hitDx > 0 ? 1 : -1) * rand(40, 90) + 30 : rand(10, 80);
          g.vy = -L.span * rand(0.4, 0.56); g.vr = (Math.random() < 0.5 ? -1 : 1) * rand(8, 13);
          burstSnow(x, y + GIFT_HALF, code === 2 ? 4 : 8, 90);
          wasteGift(x, y);
          if (phase !== 'attract') { if (code === 2) Sfx.clonk(); else Sfx.thud(); nudge(code === 2 ? 2.5 : 1.5); }
        } else if (code === 4) {
          wasteGift(x, L.groundY - 10);
          landOnGround(g, x);
        } else falling++;
      } else if (g.st === 2) {
        g.tt += dt / 0.2;
        if (g.tt >= 1) g.st = 0;
      } else if (g.st === 3) {
        g.tt += dt;
        g.vy += GN * L.span * dt; g.x += g.vx * dt; g.y += g.vy * dt; g.rot += g.vr * dt;
        if (g.y + GIFT_HALF >= L.groundY) landOnGround(g, g.x);
        else if (g.tt > 3) g.st = 0;
      }
    }

    // houses
    var goneX = camX + L.relX - 240;
    for (i = 0; i < houses.length; i++) {
      h = houses[i];
      if (!h.on) continue;
      if (h.state === 1 && h.lit < 1) h.lit = Math.min(1, h.lit + dt / 0.35);
      if (h.gulp > 0) h.gulp = Math.max(0, h.gulp - dt / 0.3);
      if (h.ring > 0) h.ring = Math.max(0, h.ring - dt / 0.5);
      // a house is missed once no gift is in the air and none dropped from here on could still
      // reach its chimney, even with the strongest gust blowing back towards it
      if (h.state === 0 && (phase === 'run' || phase === 'attract') && (h.cx < goneX || (falling === 0 && timeToCentre(h, Math.min(windCur, -cfg.wind)) < -(h.cw * 0.5 / speed) - 0.05))) skipHouse(h);
      if (h.state === 1 && !reduceMotion) {
        h.smokeT -= dt;
        if (h.smokeT <= 0 && h.cx > camX - 20) { h.smokeT = rand(0.5, 0.9); emit(4, h.cx + rand(-3, 3), h.topY - 2, rand(-14, -4), rand(-26, -16), 1.5, rand(3, 4.4), 5, 0); }
      }
      if (h.maxX + 40 < camX) h.on = false;
    }
    for (i = 0; i < decor.length; i++) if (decor[i].on && decor[i].x + 60 < camX) decor[i].on = false;
    for (i = 0; i < decals.length; i++) if (decals[i].on && decals[i].x + 30 < camX) decals[i].on = false;

    // phases
    if (phase === 'attract') {
      if (cooldown <= 0) {
        predict();
        if (pred.code === 1 && pred.house.state === 0 && pred.dx >= pred.house.aimOff) dropGift();
      }
    } else if (playing && phase === 'run') {
      if (night === 1) { predict(); findAim(); }
      if (nightSpawned >= cfg.count && nightResolved >= cfg.count && falling === 0) { phase = 'outro'; phaseT = 0; }
    } else if (playing && phase === 'outro') {
      if (phaseT > 1.2) endNight();
    } else if (playing && phase === 'summary') {
      // the card waits for the player: nobody loses hearts because they stopped to read
      if (summaryT < 1) summaryT += dt;
    } else if (playing && phase === 'ending') {
      if (phaseT > 1.15) gameOver();
    }

    // sleigh sparkle trail
    if (!reduceMotion) {
      trailT -= dt;
      if (trailT <= 0) {
        trailT = 0.07;
        emit(2, camX + L.sleighX - 40 + rand(-3, 3), L.sleighY + teamBob + 18 + rand(-2, 2), speed * rand(0.1, 0.3), rand(-6, 10), rand(0.5, 0.9), rand(1, 1.9), Math.random() < 0.6 ? 0 : 1, 0);
      }
    }

    // particles
    for (i = 0; i < parts.length; i++) {
      p = parts[i];
      if (!p.on) continue;
      p.life -= dt;
      if (p.life <= 0) { p.on = false; continue; }
      p.vy += p.grav * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.type === 4) p.size += 5 * dt;
    }
    for (i = 0; i < pops.length; i++) {
      p = pops[i];
      if (p.on) { p.t += dt; if (p.t >= p.dur) p.on = false; }
    }

    // ambient snow
    var drift = -speed * 0.3 + windCur * 0.55;
    for (i = 0; i < flakeN; i++) {
      fy[i] += (16 + 30 * fz[i]) * dt;
      fx[i] += (drift * fz[i] + Math.sin(time * 1.3 + fp[i]) * 7) * dt;
      if (fy[i] > L.Vh + 4) { fy[i] = -4; fx[i] = Math.random() * L.Vw; }
      if (fx[i] < -6) fx[i] += L.Vw + 12; else if (fx[i] > L.Vw + 6) fx[i] -= L.Vw + 12;
    }
    if (windCur !== 0) {
      var ws = windCur > 0 ? 1 : -1;
      for (i = 0; i < STREAKS; i++) {
        sx_[i] += ws * 620 * sv_[i] * dt; sy_[i] += 26 * dt;
        if (sx_[i] < -100) { sx_[i] = L.Vw + 20; sy_[i] = L.hudU + Math.random() * (L.groundY - L.hudU); }
        else if (sx_[i] > L.Vw + 100) { sx_[i] = -20; sy_[i] = L.hudU + Math.random() * (L.groundY - L.hudU); }
      }
    }
    // a shooting star now and then
    if (!reduceMotion) {
      if (star.life > 0) star.life -= dt;
      else { star.t -= dt; if (star.t <= 0) { star.t = rand(9, 20); star.life = 0.7; star.x = rand(0.15, 0.85) * L.Vw; star.y = rand(0.05, 0.3) * L.groundY; } }
    }

    if (playing) syncHud(false);
  }

  // ---------------------------------------------------------------- draw
  function hillY(wx) {
    return L.groundY - L.span * 0.07 - L.span * 0.055 * (Math.sin(wx * 0.0061 + 1.3) + 0.6 * Math.sin(wx * 0.0137 + 4.1));
  }
  function mtn(i) { return hash(i * 1.31 + 7) * 0.7 + hash(Math.floor(i / 3) * 2.17 + 3) * 0.3; }
  function groundEdge(x) { return L.groundY + 1.6 * Math.sin(x * 0.023) + 1.1 * Math.sin(x * 0.051 + 2); }

  function drawBackdrop() {
    var Vw = L.Vw, gy = L.groundY, sp = L.span, i, x, y, nx, ny, off, step, i0, wx, k, a;
    // twinkling stars
    ctx.fillStyle = C.snow;
    for (i = 0; i < 12; i++) {
      a = reduceMotion ? 0.5 : 0.5 + 0.5 * Math.sin(time * (1.2 + (i % 4) * 0.5) + twP[i]);
      if (a < 0.08) continue;
      ctx.globalAlpha = a * 0.85;
      ctx.fillRect(twX[i] - 2.6, twY[i] - 0.3, 5.2, 0.6); ctx.fillRect(twX[i] - 0.3, twY[i] - 2.6, 0.6, 5.2);
    }
    if (star.life > 0) {
      a = star.life / 0.7; x = star.x + (1 - a) * 130; y = star.y + (1 - a) * 44;
      ctx.globalAlpha = Math.sin(a * Math.PI) * 0.9; ctx.strokeStyle = C.snow; ctx.lineWidth = 1.1; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 34, y - 11.5); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // far mountains
    step = 64; off = camX * 0.05; i0 = Math.floor(off / step) - 1;
    var base = gy - sp * 0.1, amp = sp * 0.27;
    x = i0 * step - off; y = base - amp * mtn(i0);
    ctx.fillStyle = grdFar; ctx.beginPath(); ctx.moveTo(x, gy + 6); ctx.lineTo(x, y);
    for (i = i0 + 1; x < Vw + step; i++) {
      nx = i * step - off; ny = base - amp * mtn(i);
      ctx.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2);
      x = nx; y = ny;
    }
    ctx.lineTo(x, gy + 6); ctx.closePath(); ctx.fill();
    // rolling hills
    step = 16; off = camX * 0.14; x = -(off % step) - step;
    ctx.fillStyle = grdHill; ctx.beginPath(); ctx.moveTo(x, gy + 6);
    for (; x <= Vw + step; x += step) ctx.lineTo(x, hillY(x + off));
    ctx.lineTo(x, gy + 6); ctx.closePath(); ctx.fill();
    // little pines and far-away cottage lights on the hills
    step = 30; i0 = Math.floor(off / step) - 2;
    for (i = i0; (i - 1) * step - off < Vw + 30; i++) {
      wx = i * step + hash(i * 5.7) * 18;
      if (hash(Math.floor(i / 5) * 1.9 + 0.4) > 0.42 && hash(i * 9.1) > 0.3) {
        k = sp * (0.05 + 0.05 * hash(i * 3.3)) / 88;
        blitK(spr.pineFar, wx - off, hillY(wx) + 2, k);
      } else if (hash(i * 12.7) > 0.86) {
        ctx.fillStyle = '#ffd98a'; ctx.globalAlpha = 0.8;
        ctx.fillRect(wx - off, hillY(wx) - 3, 1.5, 1.5); ctx.fillRect(wx - off + 4.4, hillY(wx + 4) - 2.2, 1.3, 1.3);
        ctx.globalAlpha = 1;
      }
    }
    // nearer pines
    step = 52; off = camX * 0.5; i0 = Math.floor(off / step) - 2;
    var ks = 0.75 + sp / 900;
    for (i = i0; (i - 1) * step - off < Vw + 40; i++) {
      if (hash(i * 8.3) < 0.36) continue;
      wx = i * step + hash(i * 4.3) * 30;
      k = (40 + 34 * hash(i * 2.9)) * ks / 88;
      blitK(spr.pineMid, wx - off, gy + 5, k);
    }
  }

  function drawGround() {
    var step = 14, x = Math.floor((camX - 16) / step) * step, end = camX + L.Vw + 16 + step, i, i1, gx, a;
    ctx.fillStyle = grdGround; ctx.beginPath(); ctx.moveTo(x, L.Vh + 30);
    for (; x <= end; x += step) ctx.lineTo(x, groundEdge(x));
    ctx.lineTo(x, L.Vh + 30); ctx.closePath(); ctx.fill();
    // glints on the snow
    ctx.fillStyle = '#ffffff';
    i = Math.floor(camX / 41) - 1; i1 = i + Math.ceil(L.Vw / 41) + 2;
    for (; i <= i1; i++) {
      if (hash(i * 3.9) < 0.45) continue;
      gx = i * 41 + hash(i * 1.7) * 30;
      a = reduceMotion ? 0.5 : 0.35 + 0.45 * Math.sin(time * 2.2 + i * 1.9);
      if (a <= 0.05) continue;
      ctx.globalAlpha = a;
      ctx.fillRect(gx, L.groundY + 5 + hash(i * 6.1) * Math.min(26, L.gs * 0.5), 1.3, 1.3);
    }
    ctx.globalAlpha = 1;
  }

  function drawDecor() {
    var i, d, y = L.groundY + 3;
    for (i = 0; i < decor.length; i++) {
      d = decor[i];
      if (!d.on) continue;
      if (d.type === 0) blitK(spr.pine, d.x, y, d.k);
      else if (d.type === 1) blitK(spr.pine, d.x, y, d.k * 0.6);
      else if (d.type === 2) blit(spr.snowman, d.x, y);
      else {
        blit(spr.lamp, d.x, y);
        ctx.globalAlpha = reduceMotion ? 0.8 : 0.72 + 0.14 * Math.sin(time * 5 + d.x);
        blit(spr.glow, d.x, y - 57);
        ctx.globalAlpha = 1;
      }
    }
  }

  function drawGiftSprite(g, x, y, rot, k) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
    if (k !== 1) ctx.scale(k, k);
    blit(spr.gifts[g], 0, 0);
    ctx.restore();
  }

  function drawHouses() {
    var i, h, g, ppu = L.ppu, yk, dh;
    // gifts sliding down a chimney are drawn first, so the stack hides them
    for (i = 0; i < gifts.length; i++) {
      g = gifts[i];
      if (g.st !== 2 || !g.house) continue;
      drawGiftSprite(g.style, g.ex + (g.house.cx - g.ex) * Math.min(1, g.tt * 2), g.y + g.tt * 28, g.rot * (1 - g.tt), 1.2 - g.tt * 0.4);
    }
    for (i = 0; i < houses.length; i++) {
      h = houses[i];
      if (!h.on || h.ox > camX + L.Vw + 4 || h.ox + h.sw < camX - 4) continue;
      yk = (h.gulp > 0 && !reduceMotion) ? 1 - 0.045 * Math.sin(h.gulp * Math.PI) : 1;
      dh = h.sh * yk;
      if (h.lit < 1) ctx.drawImage(h.c, 0, 0, h.pw, h.ph, h.ox, h.oy + h.sh - dh, h.sw, dh);
      if (h.lit > 0) {
        ctx.globalAlpha = h.lit;
        ctx.drawImage(h.c, h.pw, 0, h.pw, h.ph, h.ox, h.oy + h.sh - dh, h.sw, dh);
        ctx.globalAlpha = 1;
      }
      if (h.ring > 0) {
        var t = 1 - h.ring;
        ctx.globalAlpha = h.ring * 0.9; ctx.strokeStyle = C.gold; ctx.lineWidth = 2.2 * h.ring + 0.6;
        ctx.beginPath(); ctx.ellipse(h.cx, h.topY + 1, h.cw / 2 + 4 + t * 26, 4 + t * 9, 0, 0, TAU); ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }
    // gifts stuck in the snow
    var d;
    for (i = 0; i < decals.length; i++) {
      d = decals[i];
      if (!d.on) continue;
      drawGiftSprite(d.style, d.x, L.groundY - 3, d.rot, 1);
      ctx.fillStyle = SNOW_HI; oval(ctx, d.x, L.groundY + 4.5, 13, 4.6, 0);
    }
  }

  // night one only: a faint mark where a gift dropped right now would land, and a
  // ring that closes in on the next chimney and turns gold at the moment to tap
  function drawAim() {
    if (state !== 'playing' || phase !== 'run' || night !== 1) return;
    var h = aimH, y, hw, late, a, grow;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    var on = pred.code === 1 && pred.house && pred.house.state === 0 && !pred.house.inc;
    if (pred.code !== 0 && !on) {
      y = pred.y - 2;
      ctx.globalAlpha = 0.45; ctx.strokeStyle = '#0a1626'; ctx.lineWidth = 4.2;
      ctx.beginPath(); ctx.moveTo(pred.x - 8, y); ctx.lineTo(pred.x + 8, y);
      ctx.moveTo(pred.x - 5, y - 10); ctx.lineTo(pred.x, y - 4); ctx.lineTo(pred.x + 5, y - 10); ctx.stroke();
      ctx.globalAlpha = 0.85; ctx.strokeStyle = C.gold; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(pred.x - 8, y); ctx.lineTo(pred.x + 8, y);
      ctx.moveTo(pred.x - 5, y - 10); ctx.lineTo(pred.x, y - 4); ctx.lineTo(pred.x + 5, y - 10); ctx.stroke();
    }
    if (on) h = pred.house;
    if (h && h.on && h.state === 0 && !h.inc) {
      hw = h.cw * 0.5 / speed;
      late = on ? 0 : aimT - hw;                 // seconds until the gold moment starts
      if (on || (late > 0 && late < 1.25)) {
        // the ring keeps closing while it is gold and sits tight on the chimney at the
        // dead-centre moment: tap on gold and you are in, tap as it closes and it is perfect
        grow = Math.max(0, timeToCentre(h, windCur)) * 62;
        a = on ? (reduceMotion ? 0.9 : 0.75 + 0.25 * Math.sin(time * 12)) : Math.min(0.85, (1.25 - late) * 1.5);
        ctx.globalAlpha = a * 0.5; ctx.strokeStyle = '#0a1626'; ctx.lineWidth = on ? 5.4 : 4.4;
        ctx.beginPath(); ctx.ellipse(h.cx, h.topY + 1.5, h.cw / 2 + 7 + grow, 7 + grow * 0.5, 0, 0, TAU); ctx.stroke();
        ctx.globalAlpha = a; ctx.strokeStyle = on ? C.gold : C.snow; ctx.lineWidth = on ? 3 : 2.2;
        ctx.beginPath(); ctx.ellipse(h.cx, h.topY + 1.5, h.cw / 2 + 7 + grow, 7 + grow * 0.5, 0, 0, TAU); ctx.stroke();
      }
      if (on) {
        y = h.topY - 19 + (reduceMotion ? 0 : Math.sin(time * 9) * 2.4);
        ctx.globalAlpha = 1; ctx.fillStyle = C.gold;
        ctx.beginPath(); ctx.moveTo(h.cx - 7.5, y - 8); ctx.lineTo(h.cx + 7.5, y - 8); ctx.lineTo(h.cx, y + 1); ctx.closePath(); ctx.fill();
        if (tapHint) {
          ctx.font = fontBig; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
          ctx.lineWidth = 5 / L.s; ctx.strokeStyle = 'rgba(6,13,24,.85)';
          ctx.strokeText('Tap!', h.cx, y - 14); ctx.fillText('Tap!', h.cx, y - 14);
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  function leg(hx, hy, th, front) {
    var s = Math.sin(th), a = 0.82 * s, fold = front ? Math.max(0, -s) : Math.max(0, s);
    var kx = hx + 6.6 * Math.sin(a), ky = hy + 6.6 * Math.cos(a), a2 = a - 1.15 * fold - 0.1;
    var ex = kx + 6.8 * Math.sin(a2), ey = ky + 6.8 * Math.cos(a2);
    ctx.moveTo(hx, hy); ctx.lineTo(kx, ky); ctx.lineTo(ex, ey);
    hoofX[hoofN] = ex; hoofY[hoofN] = ey; hoofN++;
  }
  function drawTeam() {
    var sx = L.sleighX, sy = L.sleighY + teamBob - recoil * 3.2, n = L.nDeer, i, th, px, py, k;
    var amp = reduceMotion ? 1 : 2.8, hop = happy > 0 && !reduceMotion ? Math.sin(happy * Math.PI) * 3.4 : 0;
    for (i = 0; i < n; i++) {
      deerX[i] = sx + 68 + i * 47;
      deerY[i] = L.sleighY - 3 + Math.sin(time * 2.3 + 0.9 + i * 0.9) * amp - hop * (i % 2 ? 0.7 : 1);
    }
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // traces and reins
    ctx.strokeStyle = C.goldD; ctx.lineWidth = 1.1; ctx.beginPath();
    for (i = 0; i < n; i++) {
      px = i ? deerX[i - 1] + 4 : sx + 31; py = i ? deerY[i - 1] - 1 : sy - 5;
      ctx.moveTo(px, py); ctx.quadraticCurveTo((px + deerX[i] - 8) / 2, Math.max(py, deerY[i]) + 5, deerX[i] - 8, deerY[i] - 1);
    }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(248,245,238,.55)'; ctx.lineWidth = 0.7; ctx.beginPath();
    ctx.moveTo(sx + 21, sy - 8); ctx.quadraticCurveTo(sx + 44, sy - 9, deerX[0] + 12, deerY[0] - 6);
    ctx.stroke();
    // far legs
    ctx.strokeStyle = '#5f3d26'; ctx.lineWidth = 2.7; ctx.beginPath(); hoofN = 0;
    for (i = 0; i < n; i++) {
      th = reduceMotion ? 0.5 + i : time * 10.5 + i * 1.4;
      leg(deerX[i] + 9.5, deerY[i] + 5.5, th + 0.55, true);
      leg(deerX[i] - 8.5, deerY[i] + 5, th + Math.PI + 0.75, false);
    }
    ctx.stroke();
    for (i = 0; i < n; i++) blit(spr.deer[i === n - 1 ? 1 : 0], deerX[i], deerY[i]);
    // near legs and hooves
    ctx.strokeStyle = '#8b5f3d'; ctx.lineWidth = 2.9; ctx.beginPath();
    for (i = 0; i < n; i++) {
      th = reduceMotion ? 0.5 + i : time * 10.5 + i * 1.4;
      leg(deerX[i] + 7.5, deerY[i] + 6, th, true);
      leg(deerX[i] - 10.5, deerY[i] + 5.5, th + Math.PI + 0.2, false);
    }
    ctx.stroke();
    ctx.fillStyle = '#24140b';
    for (i = 0; i < hoofN; i++) ctx.fillRect(hoofX[i] - 1.5, hoofY[i] - 1.3, 3, 2.6);
    // sleigh
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(reduceMotion ? 0 : Math.sin(time * 2.3 + 1.2) * 0.028 - recoil * 0.03);
    // drop shelf on the back
    var sa = shelf * 1.35;
    ctx.strokeStyle = C.goldD; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.moveTo(-36.5, 6.5); ctx.lineTo(-36.5 - 14 * Math.cos(sa), 6.5 + 14 * Math.sin(sa)); ctx.stroke();
    blit(spr.sleigh, 0, 0);
    if (cooldown <= 0 && phase !== 'idle') {
      k = readyPop < 1 ? (reduceMotion ? 1 : 0.4 + 0.6 * readyPop + 0.25 * Math.sin(readyPop * Math.PI)) : 1;
      ctx.translate(REL_DX, REL_DY);
      if (k !== 1) ctx.scale(k, k);
      blit(spr.gifts[nextStyle], 0, 0);
    }
    ctx.restore();
  }

  function drawFlying() {
    var i, g, p, a, s, by;
    for (i = 0; i < gifts.length; i++) {
      g = gifts[i];
      if (g.st === 1) {
        by = g.t < 0.25 ? g.bob0 * (1 - g.t / 0.25) : 0;
        s = 1.2 + (reduceMotion ? 0 : 0.14 * Math.sin(Math.min(1, g.t / 0.3) * Math.PI));
        drawGiftSprite(g.style, g.x, g.y + by, g.rot, s);
      } else if (g.st === 3) drawGiftSprite(g.style, g.x, g.y, g.rot, 1.2);
    }
    // particles
    var last = -1;
    for (i = 0; i < parts.length; i++) {
      p = parts[i];
      if (!p.on) continue;
      a = p.life / p.max;
      if (p.col !== last) { ctx.fillStyle = PCOL[p.col]; last = p.col; }
      if (p.type === 0) {
        s = p.size * (0.4 + 0.6 * a);
        ctx.globalAlpha = a > 0.6 ? 1 : a / 0.6;
        ctx.fillRect(p.x - s, p.y - s * 0.19, s * 2, s * 0.38); ctx.fillRect(p.x - s * 0.19, p.y - s, s * 0.38, s * 2);
        ctx.fillRect(p.x - s * 0.34, p.y - s * 0.34, s * 0.68, s * 0.68);
      } else if (p.type === 1) {
        ctx.globalAlpha = a * 0.9;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (1.4 - a * 0.5), 0, TAU); ctx.fill();
      } else if (p.type === 2) {
        ctx.globalAlpha = a * 0.85;
        ctx.fillRect(p.x - p.size * 0.5, p.y - p.size * 0.5, p.size, p.size);
      } else {
        ctx.globalAlpha = a * 0.3;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, TAU); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    // score pop-ups
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(6,13,24,.85)';
    for (i = 0; i < pops.length; i++) {
      p = pops[i];
      if (!p.on) continue;
      a = p.t / p.dur;
      var hw = p.w / 2 + 6 / L.s;
      var px = camX + clamp(p.fixed ? p.x : p.x - camX, hw, L.Vw - hw), py = Math.max(p.y - 30 * (1 - (1 - a) * (1 - a)), L.hudU + 20 / L.s);
      var k = (!reduceMotion && p.t < 0.16) ? 0.6 + 0.4 * (p.t / 0.16) + 0.3 * Math.sin((p.t / 0.16) * Math.PI) : 1;
      ctx.globalAlpha = a > 0.7 ? (1 - a) / 0.3 : 1;
      ctx.font = p.num ? fontNum : (p.big ? fontBig : fontPop);
      ctx.lineWidth = (p.big ? 5 : 4) / L.s;
      ctx.fillStyle = p.col;
      ctx.save(); ctx.translate(px, py); if (k !== 1) ctx.scale(k, k);
      if (p.heart) {
        var hs = 1 / L.s, hx = p.w / 2 - 13 * hs;
        ctx.textAlign = 'right';
        ctx.strokeText(p.text, hx - 15 * hs, 0); ctx.fillText(p.text, hx - 15 * hs, 0);
        ctx.textAlign = 'center';
        ctx.translate(hx, -9 * hs); ctx.scale(hs, hs);
        ctx.lineWidth = 5;
        ctx.beginPath(); ctx.moveTo(0, 10); ctx.bezierCurveTo(-16, -1, -12, -13, -5.5, -11.5); ctx.bezierCurveTo(-2.5, -11, -0.8, -9, 0, -7);
        ctx.bezierCurveTo(0.8, -9, 2.5, -11, 5.5, -11.5); ctx.bezierCurveTo(12, -13, 16, -1, 0, 10); ctx.closePath();
        ctx.stroke(); ctx.fillStyle = C.berry; ctx.fill();
        ctx.strokeStyle = '#ffe3e8'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(-1, -6); ctx.lineTo(2.5, -2); ctx.lineTo(-2, 1.5); ctx.lineTo(1, 6.5); ctx.stroke();   // the crack
        ctx.strokeStyle = 'rgba(6,13,24,.85)';
      } else { ctx.strokeText(p.text, 0, 0); ctx.fillText(p.text, 0, 0); }
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  function drawForeground() {
    var gs = L.gs, gy = L.groundY, Vw = L.Vw, off, step, x, i, i0, top, k;
    if (gs > 70) {
      off = camX * 1.12; i0 = Math.floor(off / 104) - 1; top = gy + gs * 0.17;
      for (i = i0; i * 104 - off < Vw; i++) if (hash(i * 3.7 + 1) > 0.38) blit(spr.fence, i * 104 - off, top);
      off = camX * 1.25; step = 18; top = gy + gs * 0.42; x = -(off % step) - step;
      ctx.fillStyle = grdFgA; ctx.beginPath(); ctx.moveTo(x, L.Vh + 2);
      for (; x <= Vw + step; x += step) ctx.lineTo(x, top + 6 * Math.sin((x + off) * 0.0105) + 3 * Math.sin((x + off) * 0.027 + 1));
      ctx.lineTo(x, L.Vh + 2); ctx.closePath(); ctx.fill();
    }
    if (gs > 130) {
      off = camX * 1.6; top = gy + gs * 0.7;
      i0 = Math.floor(off / 170) - 1; k = Math.min(1.5, gs * 0.5 / 88);
      for (i = i0; (i - 1) * 170 - off < Vw + 60; i++) {
        if (hash(i * 6.1 + 2) < 0.3) continue;
        blitK(spr.pineFg, i * 170 + hash(i * 2.3) * 90 - off, top + 16 + gs * 0.12, k * (0.8 + 0.4 * hash(i * 4.7)));
      }
      step = 20; x = -(off % step) - step;
      ctx.fillStyle = grdFgB; ctx.beginPath(); ctx.moveTo(x, L.Vh + 2);
      for (; x <= Vw + step; x += step) ctx.lineTo(x, top + 9 * Math.sin((x + off) * 0.0082 + 2) + 4 * Math.sin((x + off) * 0.021));
      ctx.lineTo(x, L.Vh + 2); ctx.closePath(); ctx.fill();
    }
  }

  function drawWeather() {
    var i, r, a;
    ctx.fillStyle = '#ffffff'; ctx.globalAlpha = 0.8; ctx.beginPath();
    for (i = 0; i < flakeN; i++) { r = 0.55 + fz[i] * 0.95; ctx.moveTo(fx[i] + r, fy[i]); ctx.arc(fx[i], fy[i], r, 0, TAU); }
    ctx.fill();
    a = Math.abs(windCur) / 360;
    if (a > 0.02) {
      var ws = windCur > 0 ? 1 : -1, n = reduceMotion ? 8 : STREAKS;
      ctx.globalAlpha = Math.min(0.7, 0.2 + a * 0.6); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.5; ctx.lineCap = 'round';
      ctx.beginPath();
      for (i = 0; i < n; i++) { ctx.moveTo(sx_[i], sy_[i]); ctx.lineTo(sx_[i] - ws * sl_[i], sy_[i] - sl_[i] * 0.045); }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function draw() {
    var ppu = L.ppu, shx = 0, shy = 0;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.drawImage(sky.c, 0, 0);
    ctx.setTransform(ppu, 0, 0, ppu, 0, 0);
    drawBackdrop();
    if (shakeT > 0) {
      var k = shakeMag * (shakeT / 0.26);
      shx = Math.sin(time * 95) * k; shy = Math.cos(time * 83) * k * 0.6;
    }
    var tx = Math.round((shx - camX) * ppu), ty = Math.round(shy * ppu);
    ctx.setTransform(ppu, 0, 0, ppu, tx, ty);
    drawGround(); drawDecor(); drawHouses(); drawAim();
    ctx.setTransform(ppu, 0, 0, ppu, Math.round(shx * ppu), ty);
    drawTeam();
    ctx.setTransform(ppu, 0, 0, ppu, tx, ty);
    drawFlying();
    ctx.setTransform(ppu, 0, 0, ppu, 0, 0);
    drawForeground(); drawWeather();
    if (fade > 0) { ctx.globalAlpha = fade; ctx.fillStyle = '#060d18'; ctx.fillRect(0, 0, L.Vw + 1, L.Vh + 1); ctx.globalAlpha = 1; }
  }

  // ---------------------------------------------------------------- loop
  var rafId = 0, lastT = 0, running = false, soon = 0;
  function frame(now) {
    rafId = 0;
    if (!running) return;
    var dt = (now - lastT) / 1000;
    lastT = now;
    if (dt > 0.05) dt = 0.05;
    if (dt < 0) dt = 0;
    if (needLayout) doLayout();
    if (warp !== 1) { for (var i = 0; i < warp; i++) update(dt); } else update(dt);
    draw();
    rafId = window.requestAnimationFrame(frame);
  }
  function startLoop() {
    if (running) return;
    running = true; lastT = window.performance.now();
    rafId = window.requestAnimationFrame(frame);
  }
  function stopLoop() {
    running = false;
    if (rafId) window.cancelAnimationFrame(rafId);
    rafId = 0;
  }
  function wantsLoop() {
    if (document.hidden || state === 'paused') return false;
    if (reduceMotion && state !== 'playing') return false;
    return true;
  }
  function syncLoop() { if (wantsLoop()) startLoop(); else { stopLoop(); drawSoon(); } }
  function drawSoon() {
    if (running || soon) return;
    soon = window.requestAnimationFrame(function () { soon = 0; if (running) return; if (needLayout) doLayout(); draw(); });
  }
  function relayout() { needLayout = true; if (!running) drawSoon(); }

  // ---------------------------------------------------------------- input
  function setMuteUi() {
    var m = Sfx.isMuted();
    el.mute.setAttribute('aria-pressed', m ? 'true' : 'false');
    el.mute.setAttribute('aria-label', m ? 'Sound is off. Turn sound on' : 'Sound is on. Turn sound off');
  }
  function toggleMute() {
    Sfx.unlock();
    Sfx.setMuted(!Sfx.isMuted());
    setMuteUi();
    if (!Sfx.isMuted()) Sfx.click();
  }
  function primaryAction() {
    if (state === 'title' || state === 'over') startGame();
    else if (state === 'paused') resumeGame();
    else if (state === 'playing' && phase === 'summary') nextNight();
  }
  function isControl(t) { return !!(t && t.closest && t.closest('a, button, input, select, textarea')); }

  stage.addEventListener('pointerdown', function (e) {
    lastKeyboard = false;
    // a finger going down is not yet a "user gesture" for sound; lifting it is (see pointerup below)
    if (e.pointerType === 'mouse') Sfx.unlock();
    if (isControl(e.target)) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (state === 'playing') {
      if (e.cancelable) e.preventDefault();
      tryDrop();
    }
  }, { passive: false });
  stage.addEventListener('pointerup', function () { Sfx.unlock(); });
  stage.addEventListener('touchend', function () { Sfx.unlock(); }, { passive: true });
  // nothing on this page scrolls except a card that is taller than a tiny screen,
  // so a dragging finger (on the header too) must not rubber-band the whole page
  document.addEventListener('touchmove', function (e) {
    if (e.cancelable && !(e.target && e.target.closest && e.target.closest('.cr-overlay'))) e.preventDefault();
  }, { passive: false });
  stage.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  stage.addEventListener('dblclick', function (e) { e.preventDefault(); });
  stage.addEventListener('selectstart', function (e) { e.preventDefault(); });
  document.addEventListener('gesturestart', function (e) { e.preventDefault(); });

  document.addEventListener('keydown', function (e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    var k = e.key, space = k === ' ' || k === 'Spacebar' || e.code === 'Space';
    lastKeyboard = true;
    if (el.keys && el.keys.hidden) el.keys.hidden = false;
    if (space || k === 'Enter' || k === 'ArrowDown') {
      if (state === 'playing' && phase !== 'summary') {
        if (k === 'Enter' && isControl(e.target)) return;
        e.preventDefault();
        if (!e.repeat) { Sfx.unlock(); tryDrop(); }
        return;
      }
      if (k === 'ArrowDown' || isControl(e.target)) return;
      e.preventDefault();
      if (!e.repeat) primaryAction();
    } else if (k === 'p' || k === 'P' || k === 'Escape') {
      if (state === 'playing') { e.preventDefault(); pauseGame(); }
      else if (state === 'paused') { e.preventDefault(); resumeGame(); }
    } else if (k === 'm' || k === 'M') {
      toggleMute();
    }
  });
  document.addEventListener('keyup', function (e) {
    // stop Space from "clicking" a focused HUD button in the middle of a run
    if ((e.key === ' ' || e.code === 'Space') && state === 'playing' && phase !== 'summary') e.preventDefault();
  });

  el.play.addEventListener('click', startGame);
  el.again.addEventListener('click', startGame);
  el.restart.addEventListener('click', function () { stage.classList.remove('is-paused'); startGame(); });
  el.resume.addEventListener('click', resumeGame);
  el.next.addEventListener('click', nextNight);
  el.pause.addEventListener('click', function (e) { Sfx.unlock(); Sfx.click(); pauseGame(); if (e.detail) el.pause.blur(); });
  el.mute.addEventListener('click', function (e) { toggleMute(); if (e.detail) el.mute.blur(); });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { if (state === 'playing') pauseGame(); saveBest(); stopLoop(); }
    else syncLoop();
  });
  window.addEventListener('pagehide', function () { if (state === 'playing') pauseGame(); saveBest(); });
  window.addEventListener('pageshow', function (e) {
    if (e.persisted) { Sfx.reread(); setMuteUi(); best = Math.max(best, parseInt(lsGet(K_BEST), 10) || 0); el.bestTitle.textContent = fmt(best); relayout(); syncLoop(); }
  });
  window.addEventListener('resize', relayout);
  window.addEventListener('orientationchange', relayout);
  if (window.ResizeObserver) {
    try { new window.ResizeObserver(relayout).observe(stage); if (headerEl) new window.ResizeObserver(relayout).observe(headerEl); } catch (e) { /* resize events will do */ }
  }

  // ---------------------------------------------------------------- start-up
  // Browsers without "dvh" (iOS 15.0 to 15.3) size the page with 100vh, which is taller than
  // what is visible while the toolbars show. Pin the page to the visible height instead.
  try {
    if (!(window.CSS && window.CSS.supports && window.CSS.supports('height', '100dvh'))) {
      var fitPage = function () { document.body.style.height = window.innerHeight + 'px'; };
      fitPage();
      window.addEventListener('resize', fitPage);
      window.addEventListener('orientationchange', function () { window.setTimeout(fitPage, 250); });
    }
  } catch (e) { /* the 100vh fallback in style.css still applies */ }
  try { if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) el.keys.hidden = false; } catch (e) { /* ignore */ }
  el.bestTitle.textContent = fmt(best);
  setMuteUi();
  doLayout();
  beginAttract();
  showScreens();
  syncLoop();
  if (document.fonts && document.fonts.ready && document.fonts.ready.then) {
    document.fonts.ready.then(function () { setFonts(); if (!running) drawSoon(); }).catch(function () {});
  }

  // hooks for automated play-tests
  window.__game = {
    state: function () { return state; },
    score: function () { return score; },
    // extra helpers, used only by tests
    _info: function () { return { phase: phase, night: night, hearts: hearts, streak: streak, delivered: delivered, wasted: wasted, resolved: nightResolved, count: cfg.count, wind: windCur, speed: speed, vw: L.Vw, vh: L.Vh, span: L.span, falling: falling }; },
    _aim: function () { if (state !== 'playing' || phase !== 'run' || cooldown > 0) return null; predict(); return (pred.code === 1 && pred.house && pred.house.state === 0) ? pred.dx : null; },
    _warp: function (k) { warp = clamp(Math.round(k) || 1, 1, 8); }
  };
})();
