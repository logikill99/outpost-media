/* Tinsel Twins - a memory pairs game for North Pole Lodge.
   Plain DOM and inline SVG cards, one small canvas for sparkles. */
(function () {
  'use strict';

  var SLUG = 'tinsel-twins';
  var KEY_BEST = 'npl.best.' + SLUG;     // shared: fewest moves on Classic
  var KEY_MUTED = 'npl.muted';           // shared: "1" when sound is off
  var PFX = 'npl.tinsel.';               // ours: best.SIZE, time.SIZE, mode, size

  var MISMATCH_MS = 950;                 // how long a wrong pair stays up
  var PEEK_MS = 420;                     // a wrong pair cannot be tapped away sooner than this
  var FINISH_MS = 900;                   // admire the last pair before the result
  var MAX_CARD = 164;                    // widest a card may grow, in CSS px

  var SIZES = {
    cozy: { name: 'Cozy', long: 4, short: 3 },
    classic: { name: 'Classic', long: 4, short: 4 },
    blizzard: { name: 'Blizzard', long: 6, short: 5 }
  };
  var SIZE_ORDER = ['cozy', 'classic', 'blizzard'];

  var FACES = [
    ['bauble', 'Bauble'], ['star', 'Star'], ['bell', 'Bell'], ['tree', 'Pine tree'],
    ['ginger', 'Gingerbread'], ['stocking', 'Stocking'], ['cane', 'Candy cane'], ['mitten', 'Mitten'],
    ['flake', 'Snowflake'], ['sleigh', 'Sleigh'], ['wreath', 'Wreath'], ['candle', 'Candle'],
    ['mug', 'Cocoa mug'], ['acorn', 'Acorn'], ['robin', 'Robin'], ['lantern', 'Lantern'],
    ['gift', 'Gift'], ['cone', 'Pinecone'], ['snowman', 'Snowman'], ['holly', 'Holly']
  ];
  var PLAYERS = ['Berry', 'Pine'];

  var QUIPS = {
    3: ['Sharp as an icicle!', 'The elves want your autograph.', 'Hardly a flip wasted. Show-off.'],
    2: ['Nicely done. The elves are taking notes.', 'Warm work on a cold night.', 'Tidy! Every twin tucked in.'],
    1: ['Every twin is home safe. Cocoa time?', 'All matched up. The scenic route counts too.', 'Done! The cards put up a good fight.']
  };
  var DUO_QUIPS = ['Loser refills the cocoa.', 'Winner gets the comfy chair.', 'Rematch? The cards are already itching to shuffle.'];

  function $(id) { return document.getElementById(id); }
  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function pick(list) { return list[Math.floor(Math.random() * list.length)]; }

  var stage = $('tt');
  if (!stage) return;

  var header = document.querySelector('[data-lodge-header]');
  var titleEl = $('tt-title'), playEl = $('tt-play'), pauseEl = $('tt-pause'), overEl = $('tt-over');
  var boardWrap = $('tt-boardwrap'), board = $('tt-board'), fx = $('tt-fx'), liveEl = $('tt-live');
  var soloHud = $('tt-solo-hud'), duoHud = $('tt-duo-hud');
  var movesEl = $('tt-moves'), pairsEl = $('tt-pairs'), timeEl = $('tt-time');
  var plateEls = [$('tt-plate-1'), $('tt-plate-2')];
  var scoreEls = [$('tt-score-1'), $('tt-score-2')];
  var bestEl = $('tt-best'), keysEl = $('tt-keys');
  var playBtn = $('tt-play-btn'), pauseBtn = $('tt-pause-btn');
  var resumeBtn = $('tt-resume-btn'), restartBtn = $('tt-restart-btn'), quitBtn = $('tt-quit-btn');
  var againBtn = $('tt-again-btn'), biggerBtn = $('tt-bigger-btn'), changeBtn = $('tt-change-btn');
  var overTitle = $('tt-over-h'), overChip = $('tt-over-chip'), overStars = $('tt-over-stars');
  var overDuel = $('tt-over-duel'), overResult = $('tt-over-result'), overBest = $('tt-over-best'), overQuip = $('tt-over-quip');
  var overScores = [$('tt-over-s1'), $('tt-over-s2')];
  var modeBtns = stage.querySelectorAll('[data-mode]');
  var sizeBtns = stage.querySelectorAll('[data-size]');
  var soundBtns = stage.querySelectorAll('[data-tt-sound]');
  var pops = stage.querySelectorAll('.tt-pop');

  /* ---------- storage (never throws) ---------- */

  function sget(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function sset(k, v) { try { window.localStorage.setItem(k, String(v)); } catch (e) { /* private mode */ } }
  function snum(k) { var v = parseInt(sget(k), 10); return (isFinite(v) && v > 0) ? v : 0; }

  function bestMoves(size) {
    var v = snum(PFX + 'best.' + size);
    if (size === 'classic') {
      var shared = snum(KEY_BEST);
      if (shared && (!v || shared < v)) v = shared;
    }
    return v;
  }
  function saveBest(size, m) {
    sset(PFX + 'best.' + size, m);
    if (size === 'classic') sset(KEY_BEST, m);
  }

  /* ---------- motion preference ---------- */

  var reduced = false;
  try {
    var rmq = window.matchMedia('(prefers-reduced-motion: reduce)');
    reduced = rmq.matches;
    var onRm = function () { reduced = rmq.matches; if (reduced) clearFx(); };
    if (rmq.addEventListener) rmq.addEventListener('change', onRm);
    else if (rmq.addListener) rmq.addListener(onRm);
  } catch (e) { /* keep motion on */ }

  /* ---------- sound: tiny synthesized blips and chimes ---------- */

  var Sound = (function () {
    var ctx = null, master = null, dead = false, armed = false;
    var losses = 0, queued = 0, idleTimer = 0;
    var muted = sget(KEY_MUTED) === '1';
    var SCALE = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51, 1567.98];

    function make() {
      if (ctx || dead) return;
      try {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) { dead = true; return; }
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = 0.5;
        master.connect(ctx.destination);
        try { ctx.onerror = lost; } catch (e2) { /* older browsers */ }
      } catch (e) { dead = true; ctx = null; }
    }
    // The audio device went away (headphones pulled, output changed): start fresh next time.
    function lost() {
      var old = ctx;
      ctx = null; master = null;
      if (++losses > 2) dead = true;
      try {
        if (old && old.close) { var p = old.close(); if (p && p.catch) p.catch(function () {}); }
      } catch (e) { /* stay quiet */ }
    }
    // Let the audio hardware sleep when nothing has played for a while.
    function rest() {
      if (idleTimer) { clearTimeout(idleTimer); idleTimer = 0; }
      try {
        if (ctx && ctx.state === 'running' && ctx.suspend) {
          var p = ctx.suspend();
          if (p && p.catch) p.catch(function () {});
        }
      } catch (e) { /* stay quiet */ }
    }
    function wake() {
      try {
        if (ctx && ctx.state !== 'running' && ctx.resume) {
          var p = ctx.resume();
          if (p && p.catch) p.catch(function () {});
        }
      } catch (e) { /* stay quiet */ }
    }
    // Called from real user gestures only: this is where the audio context is born.
    function arm() {
      armed = true;
      if (muted || dead) return;
      make();
      wake();
    }
    function ok() {
      if (muted || dead || !armed) return false;
      make();
      if (!ctx) return false;
      if (ctx.state !== 'running') {
        wake();
        if (++queued > 3) return false;      // never let a backlog of blips pile up
      } else {
        queued = 0;
      }
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(rest, 25000);
      return true;
    }
    function blip(type, f0, f1, at, dur, vol) {
      try {
        var t = ctx.currentTime + at;
        var o = ctx.createOscillator(), g = ctx.createGain();
        o.type = type;
        o.frequency.setValueAtTime(f0, t);
        if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(g);
        g.connect(master);
        o.start(t);
        o.stop(t + dur + 0.04);
      } catch (e) { /* stay quiet */ }
    }
    function bell(f, at, vol) {
      blip('sine', f, f, at, 0.55, vol);
      blip('sine', f * 2, f * 2, at, 0.28, vol * 0.3);
      blip('triangle', f * 3, f * 3, at, 0.1, vol * 0.12);
    }
    return {
      arm: arm,
      rest: rest,
      isMuted: function () { return muted; },
      setMuted: function (m, save) {
        muted = !!m;
        if (save) sset(KEY_MUTED, muted ? '1' : '0');
        if (!muted && armed) arm();
      },
      flip: function () { if (ok()) blip('triangle', 470 + Math.random() * 60, 740, 0, 0.07, 0.17); },
      back: function () { if (ok()) blip('triangle', 430, 290, 0, 0.09, 0.08); },
      ui: function () { if (ok()) blip('triangle', 620, 880, 0, 0.06, 0.1); },
      miss: function () { if (ok()) blip('sine', 240, 172, 0.3, 0.2, 0.16); },
      turn: function (p) { if (ok()) blip('triangle', p ? 392 : 330, p ? 392 : 330, 0.34, 0.1, 0.09); },
      deal: function (n) {
        if (!ok()) return;
        var k = Math.min(n, 8);
        for (var i = 0; i < k; i++) blip('triangle', 300 + i * 22, 380 + i * 22, i * 0.045, 0.04, 0.05);
      },
      match: function (streak) {
        if (!ok()) return;
        var f = 659.25 * Math.pow(2, Math.min(streak - 1, 5) * 2 / 12);
        bell(f, 0.24, 0.2);
        bell(f * 1.5, 0.33, 0.2);
      },
      win: function () {
        if (!ok()) return;
        var s = Math.floor(Math.random() * 3);
        for (var i = 0; i < 6; i++) {
          var idx = Math.min(SCALE.length - 1, s + i + (Math.random() < 0.5 ? 0 : 1));
          bell(SCALE[idx], 0.3 + i * 0.085, 0.14);
        }
      }
    };
  })();

  /* ---------- game state ---------- */

  var state = 'title';                   // 'title' | 'playing' | 'paused' | 'over'
  var mode = 'solo';                     // 'solo' | 'duo'
  var sizeKey = 'classic';
  var deck = [];                         // { el, face, name, up, matched, owner, held, owed, owedBy }
  var pairsTotal = 0, matches = 0, moves = 0;
  var elapsed = 0, shownSec = 0, clockOn = false;
  var first = -1;                        // index of the one card waiting for a partner
  var pendA = -1, pendB = -1, pendT = 0; // a wrong pair on show, and its countdown
  var finishing = false, finishT = 0;
  var turn = 0, starter = 0, streak = 0;
  var scores = [0, 0];
  var cols = 4, rows = 4, flowCol = false;
  var focusIdx = 0;
  var keysMode = false;
  var ptrCard = {};                      // pointerId -> index of the card that pointer is pressing
  var dealTimer = 0;

  /* ---------- sparkles and confetti (one pooled canvas) ---------- */

  var PMAX = 160;
  var PCOLORS = ['#f2c14e', '#f8f5ee', '#c41e3a', '#2a9d6f', '#f08a3c', '#b9c7d8'];
  var pOn = new Uint8Array(PMAX), pKind = new Uint8Array(PMAX), pCol = new Uint8Array(PMAX);
  var pX = new Float32Array(PMAX), pY = new Float32Array(PMAX);
  var pVX = new Float32Array(PMAX), pVY = new Float32Array(PMAX);
  var pLife = new Float32Array(PMAX), pMax = new Float32Array(PMAX), pDelay = new Float32Array(PMAX);
  var pSize = new Float32Array(PMAX), pRot = new Float32Array(PMAX), pVR = new Float32Array(PMAX);
  var pAlive = 0, pNext = 0;
  var fxCtx = null, fxW = 0, fxH = 0, fxD = 1, fxDirty = false;
  try { fxCtx = fx.getContext('2d'); } catch (e) { fxCtx = null; }

  function sizeFx() {
    if (!fxCtx) return;
    var w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return;
    var d = Math.min(window.devicePixelRatio || 1, 2);
    if (w === fxW && h === fxH && d === fxD) return;
    var moved = fxW !== 0;
    fxW = w; fxH = h; fxD = d;
    fx.width = Math.round(w * d);
    fx.height = Math.round(h * d);
    fxDirty = false;
    if (moved) {
      // Everything on the table just moved: sparkles and pop-ups aimed at the old spots go away.
      for (var i = 0; i < PMAX; i++) {
        if (pOn[i] && pKind[i] !== 1) { pOn[i] = 0; pAlive--; }
      }
      for (var k = 0; k < pops.length; k++) pops[k].classList.remove('is-on');
    }
  }

  function spawn(kind, x, y, vx, vy, life, size, col, delay) {
    if (reduced || !fxCtx) return;
    var i = -1;
    for (var k = 0; k < PMAX; k++) {
      var j = (pNext + k) % PMAX;
      if (!pOn[j]) { i = j; break; }
    }
    if (i < 0) return;
    pNext = (i + 1) % PMAX;
    pOn[i] = 1; pKind[i] = kind; pCol[i] = col;
    pX[i] = x; pY[i] = y; pVX[i] = vx; pVY[i] = vy;
    pLife[i] = life; pMax[i] = life; pDelay[i] = delay; pSize[i] = size;
    pRot[i] = Math.random() * 6.283; pVR[i] = (Math.random() - 0.5) * 9;
    pAlive++;
  }

  function clearFx() {
    for (var i = 0; i < PMAX; i++) pOn[i] = 0;
    pAlive = 0;
    if (fxCtx && fx.width) {
      fxCtx.setTransform(1, 0, 0, 1, 0, 0);
      fxCtx.clearRect(0, 0, fx.width, fx.height);
    }
    fxDirty = false;
  }

  function stepFx(dt) {
    if (!fxCtx) return;
    if (!pAlive && !fxDirty) return;
    var c = fxCtx, d = fxD, s = dt / 1000;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, fx.width, fx.height);
    fxDirty = false;
    if (!pAlive) return;
    for (var i = 0; i < PMAX; i++) {
      if (!pOn[i]) continue;
      if (pDelay[i] > 0) { pDelay[i] -= dt; continue; }
      pLife[i] -= dt;
      if (pLife[i] <= 0 || pY[i] > fxH + 24) { pOn[i] = 0; pAlive--; continue; }
      var kind = pKind[i];
      if (kind === 1) {
        pVY[i] += 130 * s; if (pVY[i] > 250) pVY[i] = 250;
        pVX[i] -= pVX[i] * 0.9 * s;
      } else {
        pVY[i] += 300 * s;
        pVX[i] -= pVX[i] * 1.6 * s;
      }
      pX[i] += pVX[i] * s; pY[i] += pVY[i] * s; pRot[i] += pVR[i] * s;
      var t = pLife[i] / pMax[i];
      var x = pX[i], y = pY[i], sz = pSize[i];
      c.globalAlpha = t < 0.3 ? t / 0.3 : 1;
      c.fillStyle = PCOLORS[pCol[i]];
      if (kind === 1) {
        var cs = Math.cos(pRot[i]), sn = Math.sin(pRot[i]);
        c.setTransform(d * cs, d * sn, -d * sn, d * cs, x * d, y * d);
        c.fillRect(-sz * 0.5, -sz * 0.28, sz, sz * 0.56);
      } else if (kind === 0) {
        var r = sz * (0.55 + 0.45 * t);
        c.setTransform(d, 0, 0, d, x * d, y * d);
        c.beginPath();
        c.moveTo(0, -r);
        c.quadraticCurveTo(0, 0, r, 0);
        c.quadraticCurveTo(0, 0, 0, r);
        c.quadraticCurveTo(0, 0, -r, 0);
        c.quadraticCurveTo(0, 0, 0, -r);
        c.fill();
      } else {
        c.setTransform(d, 0, 0, d, x * d, y * d);
        c.beginPath();
        c.arc(0, 0, sz * 0.5, 0, 6.2832);
        c.fill();
      }
      fxDirty = true;
    }
    c.globalAlpha = 1;
    if (pAlive) fxDirty = true;
  }

  function centerOf(el, out) {
    var r = el.getBoundingClientRect(), s = stage.getBoundingClientRect();
    out.x = r.left + r.width / 2 - s.left;
    out.y = r.top + r.height / 2 - s.top;
    out.r = Math.min(r.width, r.height) / 2;
    return out;
  }
  var ptA = { x: 0, y: 0, r: 0 };

  function burst(el, owner) {
    if (reduced) return;
    centerOf(el, ptA);
    var extra = owner === 1 ? 2 : owner === 2 ? 3 : 4;
    for (var i = 0; i < 10; i++) {
      var a = (i / 10) * 6.283 + Math.random() * 0.5;
      var sp = 70 + Math.random() * 150;
      var col = i % 3 === 0 ? extra : (i % 3 === 1 ? 0 : 1);
      spawn(i % 4 === 3 ? 2 : 0, ptA.x + Math.cos(a) * ptA.r * 0.5, ptA.y + Math.sin(a) * ptA.r * 0.5,
        Math.cos(a) * sp, Math.sin(a) * sp - 70, 520 + Math.random() * 420, 5 + Math.random() * 6, col, 250);
    }
  }

  function confetti() {
    if (reduced) return;
    for (var i = 0; i < 120; i++) {
      spawn(1, Math.random() * fxW, -12 - Math.random() * 50, (Math.random() - 0.5) * 150, 60 + Math.random() * 150,
        2600 + Math.random() * 1600, 8 + Math.random() * 7, i % 5, Math.random() * 1100);
    }
  }

  /* ---------- the loop: clock, timers and sparkles, delta-timed ---------- */

  var rafId = 0, lastT = 0;

  function needLoop() { return state === 'playing' || pAlive > 0 || fxDirty; }

  function startLoop() {
    if (rafId || document.hidden) return;
    lastT = 0;
    rafId = requestAnimationFrame(frame);
  }
  function stopLoop() {
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
  }
  function frame(now) {
    rafId = 0;
    var dt = lastT ? now - lastT : 16;
    lastT = now;
    if (dt > 50) dt = 50; else if (dt < 0) dt = 0;
    tick(dt);
    stepFx(dt);
    if (needLoop() && !document.hidden) rafId = requestAnimationFrame(frame);
  }

  function tick(dt) {
    if (state !== 'playing') return;
    if (finishing) {
      finishT -= dt;
      if (finishT <= 0) gameOver();
      return;
    }
    if (clockOn) {
      elapsed += dt;
      var s = Math.floor(elapsed / 1000);
      if (s !== shownSec) { shownSec = s; timeEl.textContent = clock(s); }
    }
    if (pendA >= 0) {
      pendT -= dt;
      if (pendT <= 0) settleMiss(false);
    }
  }

  function clock(s) {
    var m = Math.floor(s / 60), r = s % 60;
    return m + ':' + (r < 10 ? '0' : '') + r;
  }

  /* ---------- little helpers for the page ---------- */

  function say(text) {
    if (!liveEl) return;
    liveEl.textContent = liveEl.textContent === text ? text + ' ' : text;
  }
  function retrigger(el, cls) {
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
  }
  function focusOn(el) {
    if (!el) return;
    try { el.focus({ preventScroll: true }); } catch (e) { try { el.focus(); } catch (e2) { /* fine */ } }
  }
  function setKeys(on) {
    if (keysMode === on) return;
    keysMode = on;
    stage.classList.toggle('is-keys', on);
    if (on && keysEl) keysEl.hidden = false;
  }

  // A little label that pops over a card. It lives inside the table area and is
  // kept wholly within it, so it never covers the scoreboard or gets cut off.
  function pop(text, card) {
    var el = pops[0];
    for (var i = 0; i < pops.length; i++) {
      if (!pops[i].classList.contains('is-on')) { el = pops[i]; break; }
    }
    if (!el) return;
    var cr = card.getBoundingClientRect(), wr = boardWrap.getBoundingClientRect();
    var x = cr.left + cr.width / 2 - wr.left;
    var y = cr.top + cr.height / 2 - Math.min(cr.width, cr.height) * 0.3 - wr.top;
    el.classList.remove('is-on');
    el.textContent = text;
    var pw = el.offsetWidth || 120, ph = el.offsetHeight || 36;
    var half = Math.min(wr.width / 2, pw * 0.57 + 3);
    var top = Math.max(y, ph * 0.8 + 3);
    el.style.left = clamp(x, half, wr.width - half) + 'px';
    el.style.top = top + 'px';
    // Near the top edge it fades in place instead of floating up and out.
    el.style.setProperty('--tt-rise', -clamp((top - 3) / ph * 100, 80, 170) + '%');
    retrigger(el, 'is-on');
  }
  for (var pi = 0; pi < pops.length; pi++) {
    pops[pi].addEventListener('animationend', function () { this.classList.remove('is-on'); });
  }

  /* Keep the stage glued under the site header, however the header is laid out.
     Browsers without dynamic viewport units get the visible height from script. */
  var noDvh = true;
  try { noDvh = !(window.CSS && CSS.supports && CSS.supports('height', '100dvh')); } catch (e) { noDvh = true; }

  function syncTop() {
    var top = -1;
    try {
      if (header) {
        var r = header.getBoundingClientRect();
        var vh = window.innerHeight || document.documentElement.clientHeight || 0;
        if (r.height < 1) top = 0;
        else if (r.top <= 1 && r.bottom < vh * 0.4) top = Math.max(0, Math.round(r.bottom));
      }
    } catch (e) { top = -1; }
    if (top >= 0) stage.style.setProperty('--tt-top', top + 'px');
    else stage.style.removeProperty('--tt-top');
    if (noDvh) {
      var ih = window.innerHeight || 0;
      if (top >= 0 && ih > 200) stage.style.height = (ih - top) + 'px';
      else stage.style.height = '';
    }
  }

  /* ---------- layout: the whole grid always fits ---------- */

  var fitW = 0, fitH = 0;
  function fit(W, H, c, r, gap) {
    var frame = 2 * (gap + 2);
    var cw = (W - frame - gap * (c - 1)) / c;
    var ch = (H - frame - gap * (r - 1)) / r;
    var w = Math.min(cw, ch, MAX_CARD);
    fitW = Math.floor(w);
    fitH = Math.floor(Math.min(ch, w * 1.4));
  }

  function layout() {
    sizeFx();
    if (state === 'title' || !deck.length) return;
    var W = boardWrap.clientWidth, H = boardWrap.clientHeight;
    if (W < 40 || H < 40) return;
    var sz = SIZES[sizeKey], L = sz.long, S = sz.short;
    var gap = clamp(Math.round(Math.min(W, H) * 0.02), 5, 14);

    fit(W, H, L, S, gap);
    var lw = fitW, lh = fitH;
    var tall = false;
    if (L !== S) {
      fit(W, H, S, L, gap);
      tall = fitW > lw || (fitW === lw && (fitH > lh || (fitH === lh && H > W)));
      if (!tall) { fitW = lw; fitH = lh; }
    }
    var w = Math.max(fitW, 24), h = Math.max(fitH, 24);
    // Turned sideways the table is transposed, so neighbours stay neighbours.
    flowCol = tall;
    cols = tall ? S : L;
    rows = tall ? L : S;

    var st = board.style;
    st.setProperty('--tt-cw', w + 'px');
    st.setProperty('--tt-ch', h + 'px');
    st.setProperty('--tt-gap', gap + 'px');
    st.gridTemplateColumns = 'repeat(' + cols + ', ' + w + 'px)';
    st.gridTemplateRows = 'repeat(' + rows + ', ' + h + 'px)';
    st.gridAutoFlow = tall ? 'column' : 'row';
    boardWrap.style.setProperty('--tt-pop', clamp(Math.round(w * 0.3), 16, 30) + 'px');
    for (var i = 0; i < deck.length; i++) label(i);
    board.setAttribute('data-cols', cols);
  }

  var layoutQueued = false;
  function queueLayout() {
    if (layoutQueued) return;
    layoutQueued = true;
    var run = function () { layoutQueued = false; syncTop(); layout(); };
    if (document.hidden) setTimeout(run, 0); else requestAnimationFrame(run);
  }

  function rowOf(i) { return flowCol ? i % rows : Math.floor(i / cols); }
  function colOf(i) { return flowCol ? Math.floor(i / rows) : i % cols; }
  function indexAt(r, c) { return flowCol ? c * rows + r : r * cols + c; }

  function label(i) {
    var c = deck[i];
    var where = 'row ' + (rowOf(i) + 1) + ', column ' + (colOf(i) + 1);
    var text;
    if (c.matched) text = c.name + ', matched' + (c.owner ? ' by ' + PLAYERS[c.owner - 1] : '') + ', ' + where;
    else if (c.up) text = c.name + ', face up, ' + where;
    else text = 'Face-down card, ' + where;
    c.el.setAttribute('aria-label', text);
  }

  /* ---------- cards ---------- */

  var CARD_A = '<span class="tt-card__inner"><span class="tt-card__back"><svg class="tt-card__bow" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><use href="#tt-bow"/></svg></span><span class="tt-card__face"><svg class="tt-card__art" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><use href="#tt-f-';
  var CARD_B = '"/></svg><span class="tt-card__tag"></span></span></span>';

  function shuffle(a) {
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  function buildDeck() {
    var sz = SIZES[sizeKey];
    var n = sz.long * sz.short;
    var i;
    pairsTotal = n / 2;
    var ids = [];
    for (i = 0; i < FACES.length; i++) ids.push(i);
    shuffle(ids);
    var faces = [];
    for (i = 0; i < pairsTotal; i++) faces.push(ids[i], ids[i]);
    shuffle(faces);

    board.textContent = '';
    deck.length = 0;
    var frag = document.createDocumentFragment();
    for (i = 0; i < n; i++) {
      var f = FACES[faces[i]];
      var el = document.createElement('button');
      el.type = 'button';
      el.className = 'tt-card';
      el.setAttribute('data-i', i);
      el.style.setProperty('--i', i);
      el.tabIndex = i === 0 ? 0 : -1;
      el.innerHTML = CARD_A + f[0] + CARD_B;
      frag.appendChild(el);
      deck.push({ el: el, face: faces[i], name: f[1], up: false, matched: false, owner: 0, held: 0, owed: 0, owedBy: 0 });
    }
    board.appendChild(frag);
    ptrCard = {};
    focusIdx = 0;
    for (i = 0; i < n; i++) label(i);
  }

  function setUp(i, up) {
    var c = deck[i];
    c.up = up;
    c.el.classList.toggle('is-up', up);
    label(i);
  }

  function setRoving(i) {
    if (i === focusIdx || !deck[i]) return;
    if (deck[focusIdx]) deck[focusIdx].el.tabIndex = -1;
    focusIdx = i;
    deck[i].el.tabIndex = 0;
  }
  function focusCard(i) {
    if (!deck[i]) return;
    setRoving(i);
    focusOn(deck[i].el);
  }
  function moveFocus(dr, dc) {
    if (!deck.length) return;
    var active = document.activeElement;
    if (!active || !active.classList || !active.classList.contains('tt-card')) { focusCard(focusIdx); return; }
    var r = clamp(rowOf(focusIdx) + dr, 0, rows - 1);
    var c = clamp(colOf(focusIdx) + dc, 0, cols - 1);
    focusCard(indexAt(r, c));
  }

  /* ---------- playing ---------- */

  function flip(i) {
    if (state !== 'playing' || finishing) return;
    var c = deck[i];
    if (!c || c.matched) return;
    Sound.arm();

    if (pendA >= 0) {
      // A wrong pair is still on show: tuck it away now so play never waits.
      var dismiss = (i === pendA || i === pendB);
      // ...but a double tap on a card just turned must not whisk the pair away unseen.
      if (dismiss && pendT > MISMATCH_MS - PEEK_MS) return;
      settleMiss(true);
      if (dismiss) { Sound.back(); return; }
    }
    if (c.up) return;                       // the card already waiting for its twin

    if (board.classList.contains('is-dealing')) endDeal();
    setUp(i, true);
    Sound.flip();
    clockOn = true;

    if (first < 0) {
      first = i;
      say(c.name + '.');
      return;
    }
    var a = first;
    first = -1;
    moves++;
    movesEl.textContent = moves;
    if (deck[a].face === c.face) onMatch(a, i);
    else onMiss(a, i);
  }

  function onMatch(ai, bi) {
    var a = deck[ai], b = deck[bi];
    var owner = mode === 'duo' ? turn + 1 : 0;
    a.matched = b.matched = true;
    a.owner = b.owner = owner;
    matches++;
    streak++;
    a.el.classList.add('is-matched');
    b.el.classList.add('is-matched');
    a.el.setAttribute('aria-disabled', 'true');
    b.el.setAttribute('aria-disabled', 'true');
    if (owner) {
      a.el.setAttribute('data-owner', owner);
      b.el.setAttribute('data-owner', owner);
    }
    label(ai); label(bi);

    var text;
    if (mode === 'duo') {
      scores[turn]++;
      scoreEls[turn].textContent = scores[turn];
      retrigger(scoreEls[turn], 'is-tick');
      text = streak > 1 ? PLAYERS[turn] + ' again!' : '+1 ' + PLAYERS[turn];
      say('Twins! ' + b.name + '. ' + PLAYERS[turn] + ' has ' + scores[turn] + ' and goes again.');
    } else {
      text = streak === 1 ? 'Twins!' : streak === 2 ? 'Two in a row!' : streak === 3 ? 'Three in a row!' : streak + ' in a row!';
      say('Twins! ' + b.name + '. ' + matches + ' of ' + pairsTotal + ' found.');
    }
    pairsEl.textContent = matches + '/' + pairsTotal;
    retrigger(pairsEl, 'is-tick');

    Sound.match(streak);
    burst(a.el, owner);
    burst(b.el, owner);
    pop(text, b.el);
    board.classList.remove('is-shove');
    retrigger(board, 'is-bump');

    if (matches === pairsTotal) {
      finishing = true;
      finishT = FINISH_MS;
      a.el.classList.add('is-last');
      b.el.classList.add('is-last');
      board.classList.add('is-wave');
    }
  }

  function onMiss(ai, bi) {
    streak = 0;
    pendA = ai; pendB = bi; pendT = MISMATCH_MS;
    retrigger(deck[ai].el, 'is-nope');
    retrigger(deck[bi].el, 'is-nope');
    board.classList.remove('is-bump');
    retrigger(board, 'is-shove');
    Sound.miss();
    if (mode === 'duo') {
      setTurn(1 - turn);
      Sound.turn(turn);
      say(deck[bi].name + '. No match. ' + PLAYERS[turn] + "'s turn.");
    } else {
      say(deck[bi].name + '. No match.');
    }
  }

  function settleMiss(quiet) {
    if (pendA < 0) return;
    var a = pendA, b = pendB;
    pendA = pendB = -1;
    deck[a].el.classList.remove('is-nope');
    deck[b].el.classList.remove('is-nope');
    setUp(a, false);
    setUp(b, false);
    if (!quiet) Sound.back();
  }

  function setTurn(t) {
    turn = t;
    plateEls[0].classList.toggle('is-active', t === 0);
    plateEls[1].classList.toggle('is-active', t === 1);
    board.setAttribute('data-turn', t + 1);
  }

  function endDeal() {
    if (dealTimer) { clearTimeout(dealTimer); dealTimer = 0; }
    board.classList.remove('is-dealing');
  }

  function startGame() {
    Sound.arm();
    state = 'playing';
    moves = 0; matches = 0; streak = 0;
    elapsed = 0; shownSec = 0; clockOn = false;
    first = -1; pendA = pendB = -1; finishing = false;
    scores[0] = scores[1] = 0;
    clearFx();
    for (var i = 0; i < pops.length; i++) pops[i].classList.remove('is-on');
    board.classList.remove('is-bump', 'is-shove', 'is-wave');

    buildDeck();
    soloHud.hidden = mode !== 'solo';
    duoHud.hidden = mode !== 'duo';
    movesEl.textContent = '0';
    pairsEl.textContent = '0/' + pairsTotal;
    timeEl.textContent = '0:00';
    scoreEls[0].textContent = '0';
    scoreEls[1].textContent = '0';
    if (mode === 'duo') setTurn(starter);
    else board.removeAttribute('data-turn');

    syncScreens();
    syncTop();
    layout();

    endDeal();
    if (!reduced) {
      board.classList.add('is-dealing');
      dealTimer = setTimeout(endDeal, deck.length * 18 + 420);
    }
    Sound.deal(deck.length);
    startLoop();
    if (keysMode) focusCard(0);
    say('New game. ' + deck.length + ' cards on the table.' + (mode === 'duo' ? ' ' + PLAYERS[turn] + ' goes first.' : ''));
  }

  function pause() {
    if (state !== 'playing') return;
    if (finishing) { gameOver(); return; }
    settleMiss(true);
    state = 'paused';
    stopLoop();
    clearFx();
    syncScreens();
    focusOn(resumeBtn);
    say('Paused.');
  }

  function resume() {
    if (state !== 'paused') return;
    state = 'playing';
    syncScreens();
    queueLayout();
    startLoop();
    if (keysMode) focusCard(focusIdx);
    say('Back to the cards.');
  }

  function toTitle() {
    state = 'title';
    stopLoop();
    clearFx();
    endDeal();
    first = -1; pendA = pendB = -1; finishing = false;
    matches = 0; moves = 0;
    refreshTitle();
    syncScreens();
    focusOn(playBtn);
  }

  function rate(m, p) {
    return m <= Math.ceil(p * 1.7) ? 3 : m <= Math.ceil(p * 2.4) ? 2 : 1;
  }

  function gameOver() {
    finishing = false;
    state = 'over';
    var sizeName = SIZES[sizeKey].name;
    var starEls = overStars.querySelectorAll('svg');
    var i;

    if (mode === 'solo') {
      var secs = Math.max(1, Math.floor(elapsed / 1000));
      var prev = bestMoves(sizeKey);
      var isBest = !prev || moves < prev;
      if (isBest) saveBest(sizeKey, moves);
      var prevT = snum(PFX + 'time.' + sizeKey);
      if (!prevT || secs < prevT) sset(PFX + 'time.' + sizeKey, secs);
      var stars = rate(moves, pairsTotal);

      overTitle.textContent = 'All twins found!';
      overChip.hidden = !isBest;
      overStars.hidden = false;
      overStars.setAttribute('aria-label', stars + ' out of 3 stars');
      for (i = 0; i < starEls.length; i++) starEls[i].classList.toggle('is-on', i < stars);
      overDuel.hidden = true;
      overResult.innerHTML = '<b>' + moves + '</b> moves in <b>' + clock(secs) + '</b>';
      overBest.innerHTML = isBest
        ? (prev ? 'You beat your old ' + sizeName + ' best of ' + prev + '.' : 'That is the first ' + sizeName + ' best on the board.')
        : 'Best on ' + sizeName + ': <b>' + prev + ' moves</b>';
      overQuip.textContent = pick(QUIPS[stars]);
      say('All twins found in ' + moves + ' moves. ' + (isBest ? 'New best!' : 'Best is ' + prev + '.'));
    } else {
      var w = scores[0] === scores[1] ? -1 : (scores[0] > scores[1] ? 0 : 1);
      overTitle.textContent = w < 0 ? 'It is a tie!' : PLAYERS[w] + ' wins!';
      overChip.hidden = true;
      overStars.hidden = true;
      overDuel.hidden = false;
      overScores[0].textContent = scores[0];
      overScores[1].textContent = scores[1];
      overScores[0].parentNode.classList.toggle('is-dim', w === 1);
      overScores[1].parentNode.classList.toggle('is-dim', w === 0);
      overResult.textContent = w < 0 ? 'Twin winners. How fitting.' : PLAYERS[w] + ' found ' + scores[w] + ' of the ' + pairsTotal + ' pairs.';
      overBest.textContent = PLAYERS[1 - starter] + ' goes first next time.';
      overQuip.textContent = w < 0 ? 'Share the comfy chair.' : pick(DUO_QUIPS);
      say(overTitle.textContent + ' Berry ' + scores[0] + ', Pine ' + scores[1] + '.');
      starter = 1 - starter;
    }

    var next = SIZE_ORDER[SIZE_ORDER.indexOf(sizeKey) + 1];
    biggerBtn.hidden = !next;
    if (next) biggerBtn.textContent = 'Go bigger: ' + SIZES[next].name;

    syncScreens();
    confetti();
    Sound.win();
    startLoop();
    focusOn(againBtn);
  }

  function syncScreens() {
    titleEl.hidden = state !== 'title';
    playEl.hidden = state === 'title';
    pauseEl.hidden = state !== 'paused';
    overEl.hidden = state !== 'over';
    playEl.classList.toggle('is-veiled', state === 'paused');
    if (state === 'paused' || state === 'over') {
      playEl.setAttribute('inert', '');
      playEl.setAttribute('aria-hidden', 'true');
    } else {
      playEl.removeAttribute('inert');
      playEl.removeAttribute('aria-hidden');
    }
    stage.setAttribute('data-state', state);
  }

  /* ---------- title screen ---------- */

  function refreshTitle() {
    var i;
    for (i = 0; i < modeBtns.length; i++) {
      modeBtns[i].setAttribute('aria-pressed', modeBtns[i].getAttribute('data-mode') === mode ? 'true' : 'false');
    }
    for (i = 0; i < sizeBtns.length; i++) {
      sizeBtns[i].setAttribute('aria-pressed', sizeBtns[i].getAttribute('data-size') === sizeKey ? 'true' : 'false');
    }
    var name = SIZES[sizeKey].name;
    if (mode === 'duo') {
      bestEl.textContent = 'Pass and play. A match earns a point and another turn.';
    } else {
      var b = bestMoves(sizeKey), t = snum(PFX + 'time.' + sizeKey);
      if (b) bestEl.innerHTML = 'Best on ' + name + ': <b>' + b + ' moves</b>' + (t ? ' <span class="tt-nb">· fastest ' + clock(t) + '</span>' : '');
      else bestEl.textContent = 'No best on ' + name + ' yet. Fewest moves wins!';
    }
  }

  function refreshSound() {
    var m = Sound.isMuted();
    for (var i = 0; i < soundBtns.length; i++) {
      soundBtns[i].setAttribute('data-muted', m ? 'true' : 'false');
      soundBtns[i].setAttribute('aria-label', m ? 'Turn sound on' : 'Turn sound off');
    }
  }
  function toggleMute() {
    Sound.setMuted(!Sound.isMuted(), true);
    refreshSound();
    Sound.ui();
    say(Sound.isMuted() ? 'Sound off.' : 'Sound on.');
  }

  /* ---------- wiring ---------- */

  function cardIndex(target) {
    var el = target && target.closest ? target.closest('.tt-card') : null;
    if (!el || el.parentNode !== board) return -1;
    return parseInt(el.getAttribute('data-i'), 10);
  }

  // Pointer down flips at once (snappy on touch); the click that the same press
  // produces afterwards is swallowed. Each card keeps its own tally of presses,
  // so two fingers or two quick hands on different cards can never cross wires.
  function stamp() {
    try { return performance.now(); } catch (e) { return Date.now(); }
  }
  board.addEventListener('pointerdown', function (e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    var i = cardIndex(e.target);
    if (i < 0 || !deck[i]) return;
    setKeys(false);
    ptrCard[e.pointerId] = i;
    deck[i].held++;
    setRoving(i);
    flip(i);
  });
  board.addEventListener('click', function (e) {
    var i = cardIndex(e.target);
    var c = deck[i];
    if (i < 0 || !c) return;
    if (e.detail !== 0) {
      // A click made by a press that has already flipped this card.
      if (c.held > 0) { if (c.owed > 0) c.owed--; return; }
      if (c.owed > 0 && stamp() <= c.owedBy) { c.owed--; return; }
    }
    c.owed = 0;
    setRoving(i);
    flip(i);            // keyboard and assistive-tech activation
  });
  function dropPtr(e) {
    var i = ptrCard[e.pointerId];
    if (i === undefined) return;
    delete ptrCard[e.pointerId];
    var c = deck[i];
    if (!c) return;
    if (c.held > 0) c.held--;
    // Let go on the same card: its click is due any moment. Anywhere else: no click is coming.
    if (e.type === 'pointerup' && cardIndex(e.target) === i) { c.owed++; c.owedBy = stamp() + 700; }
  }
  document.addEventListener('pointerup', dropPtr, true);
  document.addEventListener('pointercancel', dropPtr, true);

  // Any real gesture may wake the audio.
  document.addEventListener('pointerup', function () { Sound.arm(); }, true);
  document.addEventListener('touchend', function () { Sound.arm(); }, true);
  document.addEventListener('pointerdown', function () { setKeys(false); }, true);

  playBtn.addEventListener('click', function () { Sound.arm(); Sound.ui(); startGame(); });
  pauseBtn.addEventListener('click', function () { Sound.ui(); pause(); });
  resumeBtn.addEventListener('click', function () { Sound.ui(); resume(); });
  restartBtn.addEventListener('click', function () { if (state === 'paused') startGame(); });
  quitBtn.addEventListener('click', function () { Sound.ui(); toTitle(); });
  againBtn.addEventListener('click', function () { if (state === 'over') startGame(); });
  changeBtn.addEventListener('click', function () { if (state === 'over') { Sound.ui(); toTitle(); } });
  biggerBtn.addEventListener('click', function () {
    if (state !== 'over') return;
    var next = SIZE_ORDER[SIZE_ORDER.indexOf(sizeKey) + 1];
    if (next) { sizeKey = next; sset(PFX + 'size', sizeKey); }
    startGame();
  });

  var bi;
  for (bi = 0; bi < modeBtns.length; bi++) {
    modeBtns[bi].addEventListener('click', function () {
      mode = this.getAttribute('data-mode') === 'duo' ? 'duo' : 'solo';
      sset(PFX + 'mode', mode);
      starter = 0;
      Sound.arm(); Sound.ui();
      refreshTitle();
    });
  }
  for (bi = 0; bi < sizeBtns.length; bi++) {
    sizeBtns[bi].addEventListener('click', function () {
      var k = this.getAttribute('data-size');
      if (!SIZES[k]) return;
      sizeKey = k;
      sset(PFX + 'size', sizeKey);
      Sound.arm(); Sound.ui();
      refreshTitle();
    });
  }
  for (bi = 0; bi < soundBtns.length; bi++) {
    soundBtns[bi].addEventListener('click', function () { Sound.arm(); toggleMute(); });
  }

  document.addEventListener('keydown', function (e) {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    var k = e.key;
    if (k === 'Tab' || k === 'Shift') { setKeys(true); return; }
    setKeys(true);
    Sound.arm();
    // A held key must not keep pressing whatever gains focus next.
    if (e.repeat && (k === 'Enter' || k === ' ' || k === 'Spacebar')) { e.preventDefault(); return; }
    if (k === 'm' || k === 'M') { if (!e.repeat) toggleMute(); return; }
    if (state === 'playing') {
      if (k === 'p' || k === 'P' || k === 'Escape' || k === 'Esc') { e.preventDefault(); pause(); return; }
      var dr = 0, dc = 0;
      if (k === 'ArrowLeft' || k === 'Left') dc = -1;
      else if (k === 'ArrowRight' || k === 'Right') dc = 1;
      else if (k === 'ArrowUp' || k === 'Up') dr = -1;
      else if (k === 'ArrowDown' || k === 'Down') dr = 1;
      if (dr || dc) { e.preventDefault(); moveFocus(dr, dc); return; }
      if (k === 'Home') { e.preventDefault(); focusCard(indexAt(rowOf(focusIdx), 0)); return; }
      if (k === 'End') { e.preventDefault(); focusCard(indexAt(rowOf(focusIdx), cols - 1)); return; }
      if (k === ' ' || k === 'Spacebar' || k === 'Enter') {
        // Nothing focused yet: Enter or Space still flips the current card.
        var act = document.activeElement;
        if (!act || act === document.body || act === stage) {
          e.preventDefault();
          focusCard(focusIdx);
          flip(focusIdx);
        }
      }
    } else if (state === 'paused') {
      if (k === 'p' || k === 'P' || k === 'Escape' || k === 'Esc') { e.preventDefault(); resume(); }
    }
  });

  // No scrolling, zooming, selecting or long-press menus while the cards are out.
  function inPlay() { return state === 'playing'; }
  playEl.addEventListener('touchmove', function (e) { if (inPlay() && e.cancelable) e.preventDefault(); }, { passive: false });
  playEl.addEventListener('dblclick', function (e) { e.preventDefault(); });
  playEl.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  playEl.addEventListener('selectstart', function (e) { e.preventDefault(); });
  document.addEventListener('gesturestart', function (e) { if (state !== 'title' && e.cancelable) e.preventDefault(); });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      if (state === 'playing') pause();
      stopLoop();
      Sound.rest();
    } else {
      queueLayout();
      if (needLoop()) startLoop();
    }
  });
  window.addEventListener('pagehide', function () { if (state === 'playing') pause(); });
  window.addEventListener('pageshow', function () { refreshTitle(); queueLayout(); });

  window.addEventListener('resize', queueLayout);
  window.addEventListener('orientationchange', queueLayout);
  try {
    if (window.visualViewport) window.visualViewport.addEventListener('resize', queueLayout);
  } catch (e) { /* fine */ }
  try {
    if (window.ResizeObserver) {
      var ro = new ResizeObserver(queueLayout);
      ro.observe(boardWrap);
      ro.observe(stage);
      if (header) ro.observe(header);
    }
  } catch (e) { /* resize events still cover us */ }
  try {
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(queueLayout, function () {});
  } catch (e) { /* fine */ }
  window.addEventListener('load', queueLayout);

  window.addEventListener('storage', function (e) {
    if (!e || e.key === KEY_MUTED) {
      Sound.setMuted(sget(KEY_MUTED) === '1', false);
      refreshSound();
    }
    if (state === 'title') refreshTitle();
  });

  /* ---------- start ---------- */

  var savedMode = sget(PFX + 'mode'), savedSize = sget(PFX + 'size');
  if (savedMode === 'duo' || savedMode === 'solo') mode = savedMode;
  if (savedSize && SIZES[savedSize]) sizeKey = savedSize;

  // Keep the shared hub score and our own Classic record in step.
  var classicBest = bestMoves('classic');
  if (classicBest && (snum(KEY_BEST) !== classicBest || snum(PFX + 'best.classic') !== classicBest)) saveBest('classic', classicBest);

  try {
    if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) keysEl.hidden = false;
  } catch (e) { /* hint appears on the first key press instead */ }

  // If the shared header never arrives, offer our own way back to the Workshop.
  var backEl = $('tt-back');
  function checkHeader() {
    if (!backEl) return;
    var ok = false;
    try { ok = !!(header && header.querySelector('a') && header.getBoundingClientRect().height > 8); } catch (e) { ok = false; }
    backEl.hidden = ok;
    queueLayout();
  }
  setTimeout(checkHeader, 1200);
  window.addEventListener('load', function () { setTimeout(checkHeader, 300); });

  refreshSound();
  refreshTitle();
  syncScreens();
  syncTop();
  sizeFx();

  // Hooks for automated playtests.
  window.__game = {
    state: function () { return state; },
    score: function () { return matches; },
    moves: function () { return moves; },
    mode: function () { return mode; },
    size: function () { return sizeKey; }
  };
})();
