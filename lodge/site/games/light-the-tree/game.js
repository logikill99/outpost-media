/* Light the Tree - North Pole Lodge
   A wire-twisting logic puzzle. Hand-written vanilla JS, no dependencies.

   Every tile holds a piece of wire. Turning tiles until all of them connect to
   the battery lights every bulb. Puzzles are grown as random spanning trees,
   so each one is always solvable. */
(function () {
  'use strict';

  var win = window, doc = document;

  /* ---------------------------------------------------------------- config */

  var SLUG = 'light-the-tree';
  var KEY_BEST = 'npl.best.' + SLUG;
  var KEY_SAVE = 'npl.save.' + SLUG;
  var KEY_MUTED = 'npl.muted';

  var TURN_T = 0.15;          // seconds for a quarter turn
  var LONG_MS = 450;          // press and hold to turn the other way (long enough that a slow tap is still a tap)
  var HINTS = 3;
  var MIN_TILE = 44;
  var MAX_TILE = 80;
  var SIZES = [[4, 4], [5, 5], [5, 6], [6, 7], [7, 8]];   // cols x rows, by level

  // Directions: bit 1 = up, 2 = right, 4 = down, 8 = left.
  var DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];
  var T_END = 0, T_STRAIGHT = 1, T_CORNER = 2, T_TEE = 3;
  var BASE = [1, 5, 3, 11];   // end: up. straight: up+down. corner: up+right. tee: left+up+right.
  var HALF_PI = Math.PI / 2, TAU = Math.PI * 2;

  var COL_OUT = '#06141f';
  var COL_WIRE = '#2a9d6f';
  var COL_WIRE_HI = '#57c79a';
  var COL_GOLD = '#f6cc5c';
  var COL_GOLD_OUT = '#7a5410';
  var COL_SOCKET = '#c9962a';
  var COL_GLASS = '#1d2e48';
  var BULB = ['#ff4a66', '#f7c948', '#ff9240', '#45d49a', '#6cc3ff', '#fff1cf'];
  var BULB_RGB = ['255,74,102', '247,201,72', '255,146,64', '69,212,154', '108,195,255', '255,241,207'];
  var GOLD_RGB = '246,204,92';
  var SPARK = ['#ff8fa2', '#ffe08a', '#ffc08a', '#9af0cb', '#b5e0ff', '#ffffff', '#f6cc5c'];

  /* ----------------------------------------------------------------- utils */

  function $(id) { return doc.getElementById(id); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function rotMask(m, r) { r &= 3; return ((m << r) | (m >> (4 - r))) & 15; }
  function easeOutBack(t) { var u = t - 1; return 1 + 2.2 * u * u * u + 1.2 * u * u; }
  function easeOutCubic(t) { var u = 1 - t; return 1 - u * u * u; }
  function fmtTime(sec) {
    var s = Math.floor(sec), m = Math.floor(s / 60);
    s -= m * 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }
  function seeded(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function lsGet(k) { try { return win.localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { win.localStorage.setItem(k, String(v)); } catch (e) { /* private mode */ } }

  /* ------------------------------------------------------------------- DOM */

  var main = $('ltt'), stage = $('lttStage'), canvas = $('lttCanvas');
  if (!main || !stage || !canvas || !canvas.getContext) return;
  var ctx = canvas.getContext('2d');
  if (!ctx) return;

  var el = {
    level: $('hudLevel'), moves: $('hudMoves'), par: $('hudPar'), par2: $('hudPar2'), time: $('hudTime'),
    bulbs: $('hudBulbs'), meter: $('lttMeter'), coach: $('lttCoach'), coachTxt: $('lttCoachTxt'), live: $('lttLive'),
    btnPause: $('btnPause'), btnHint: $('btnHint'), hintCount: $('hintCount'),
    btnRestart: $('btnRestart'), restartLabel: $('restartLabel'),
    ovlTitle: $('ovlTitle'), ovlPause: $('ovlPause'), ovlWin: $('ovlWin'), winCard: main.querySelector('.ltt-card--win'),
    btnPlay: $('btnPlay'), playLabel: $('playLabel'), step: $('lttStep'), stepLabel: $('lttStepLabel'),
    btnLvDown: $('btnLvDown'), btnLvUp: $('btnLvUp'), titleBest: $('titleBest'),
    btnResume: $('btnResume'), btnPauseRestart: $('btnPauseRestart'), btnQuit: $('btnQuit'), pauseLine: $('pauseLine'),
    winStars: $('winStars'), winH: $('lttWinH'), winLine: $('winLine'), winScore: $('winScore'),
    winMoves: $('winMoves'), winPar: $('winPar'), winTime: $('winTime'), winBest: $('winBest'), winNew: $('winNew'), btnNext: $('btnNext'), btnAgain: $('btnAgain')
  };
  var soundBtns = main.querySelectorAll('.js-sound');

  function setText(node, txt) { if (node && node.textContent !== txt) node.textContent = txt; }
  function show(node, on) { if (node) node.hidden = !on; }
  function focusOn(node) { try { if (node) node.focus({ preventScroll: true }); } catch (e) { /* older browsers */ try { node.focus(); } catch (e2) { /* ignore */ } } }

  /* ----------------------------------------------------------------- state */

  var state = 'title';          // 'title' | 'playing' | 'paused' | 'over'
  var lv = null;                // the level on screen (a lit demo tree on the title screen)
  var best = 0;                 // highest level completed
  var save = { v: 1, reached: 1, stars: {}, cur: null };
  var selLevel = 1;
  var muted = false;
  var reduce = false;
  var clock = 0;
  var idle = 0;
  var firstTime = false;        // nobody has finished a level on this device yet
  var coachStep = -1;
  var restartArmed = 0;         // timer id while "Sure?" is showing
  var lastStars = 0;

  var view = {
    w: 0, h: 0, dpr: 1, s: 48, x0: 0, y0: 0, bw: 0, bh: 0, top: 50, bot: 20, cx: 0, glow: 90,
    starX: 0, starY: 0, starR: 16, wc: 6, ol: 1.5, wo: 9, nub: 4, bend: 15,
    glowSize: 0, font: '700 22px serif', fontBig: '700 30px serif'
  };
  var bg = doc.createElement('canvas'), bgCtx = bg.getContext('2d');
  // tiles that are sitting still are painted once into this layer
  var fg = doc.createElement('canvas'), fgCtx = fg.getContext('2d');
  var cacheDirty = true, dynCount = 0;
  var glowSprites = [], goldGlow = null;
  var fontDisplay = '"Lodge Display","Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif';

  // keyboard cursor, mouse hover, hint ring, coach nudge
  var cur = 0, kbd = false, hover = -1;
  var hintFx = { tile: -1, t: 0 };
  var nudgeTile = -1;

  // star on top of the tree, the battery's blink, screen nudge
  var star = { glow: 0, pop: 0, lit: false };
  var blink = { wait: 2.5, t: 0 };
  var shake = { t: 0, mag: 0, on: false };

  // celebration timeline after a solve
  var cel = { t: 0, next: 0, iv: 0.1, starAt: 0, sheetAt: 0, starDone: false, sheetDone: false };

  /* ----------------------------------------------------------------- audio */

  var audio = { ctx: null, master: null, dead: false, lastChime: -1, asked: 0 };

  function audioWake() {
    if (audio.dead) return;
    try {
      if (!audio.ctx) {
        var AC = win.AudioContext || win.webkitAudioContext;
        if (!AC) { audio.dead = true; return; }
        audio.ctx = new AC();
        audio.master = audio.ctx.createGain();
        audio.master.gain.value = 0.55;
        audio.master.connect(audio.ctx.destination);
      }
      if (audio.ctx.state !== 'running' && audio.ctx.resume) {
        audio.asked = Date.now();
        var p = audio.ctx.resume();
        if (p && p.catch) p.catch(function () { /* stays silent */ });
      }
    } catch (e) { audio.dead = true; audio.ctx = null; }
  }

  function tone(freq, dur, type, vol, delay, slideTo) {
    if (muted || !audio.ctx || audio.dead) return;
    try {
      var a = audio.ctx;
      // resume() settles a moment after the tap that asked for it; a sound
      // queued in that gap still plays as soon as the context starts.
      if (a.state !== 'running' && !(a.state === 'suspended' && Date.now() - audio.asked < 350)) return;
      var t0 = a.currentTime + (delay || 0);
      var o = a.createOscillator(), g = a.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, t0);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol, t0 + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g);
      g.connect(audio.master);
      o.start(t0);
      o.stop(t0 + dur + 0.03);
    } catch (e) { /* never let sound break the game */ }
  }

  // A rising run of bell pitches: feedback only, not a tune.
  var BELL = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51, 1567.98, 1760, 2093];
  function sfxTurn(dir) {
    if (dir > 0) tone(470, 0.07, 'triangle', 0.16, 0, 700);
    else tone(640, 0.08, 'triangle', 0.16, 0, 400);
  }
  function sfxLight(k, of) {
    var idx = of > 1 ? Math.round((k / of) * (BELL.length - 2)) : 3;
    var f = BELL[clamp(idx, 0, BELL.length - 1)];
    tone(f, 0.32, 'sine', 0.2, 0);
    tone(f * 2.005, 0.2, 'sine', 0.05, 0.005);
  }
  function sfxDim() { tone(300, 0.14, 'triangle', 0.1, 0, 200); }
  function sfxLocked() { tone(170, 0.09, 'square', 0.05, 0, 120); }
  function sfxHint() { tone(880, 0.14, 'sine', 0.15, 0); tone(1318.5, 0.24, 'sine', 0.13, 0.09); }
  function sfxUi() { tone(620, 0.05, 'triangle', 0.1, 0, 760); }
  function sfxDeal() { tone(360, 0.09, 'triangle', 0.08, 0, 560); }
  function sfxStar() {
    tone(1046.5, 1.0, 'sine', 0.15, 0);
    tone(1318.5, 1.0, 'sine', 0.12, 0.03);
    tone(1568, 1.1, 'sine', 0.11, 0.06);
    tone(2093, 1.3, 'sine', 0.07, 0.1);
    tone(3136, 0.5, 'triangle', 0.03, 0.14);
  }

  function setMuted(m, silent) {
    muted = !!m;
    lsSet(KEY_MUTED, muted ? '1' : '0');
    paintSound();
    if (!muted && !silent) { audioWake(); sfxUi(); }
  }
  function paintSound() {
    for (var i = 0; i < soundBtns.length; i++) {
      var b = soundBtns[i];
      b.setAttribute('aria-pressed', muted ? 'true' : 'false');
      if (b.classList.contains('js-sound--text')) b.textContent = muted ? 'Sound: off' : 'Sound: on';
      else b.setAttribute('aria-label', muted ? 'Sound is off. Turn sound on' : 'Sound is on. Turn sound off');
    }
  }

  /* --------------------------------------------------------------- storage */

  function loadAll() {
    var b = parseInt(lsGet(KEY_BEST), 10);
    best = b > 0 ? Math.min(b, 9999) : 0;
    muted = lsGet(KEY_MUTED) === '1';
    try {
      var raw = lsGet(KEY_SAVE);
      if (raw) {
        var o = JSON.parse(raw);
        if (o && typeof o === 'object') {
          if (o.reached > 0) save.reached = Math.min(9999, Math.floor(o.reached));
          if (o.stars && typeof o.stars === 'object') save.stars = o.stars;
          if (o.cur && typeof o.cur === 'object') save.cur = o.cur;
        }
      }
    } catch (e) { /* start fresh */ }
    if (save.reached < best + 1) save.reached = best + 1;
    firstTime = best < 1;
    selLevel = save.reached;
    // a half-finished puzzle is the natural place to pick up again
    if (save.cur && save.cur.level >= 1 && save.cur.level <= save.reached && (save.cur.moves | 0) > 0) selLevel = save.cur.level | 0;
  }
  function writeSave() { try { lsSet(KEY_SAVE, JSON.stringify(save)); } catch (e) { /* ignore */ } }
  function digits(arr) { var s = '', i; for (i = 0; i < arr.length; i++) s += arr[i]; return s; }
  function packCur() {
    var L = lv;
    if (!L || L.demo || state === 'over' || state === 'title') return;
    save.cur = {
      level: L.level, cols: L.cols, rows: L.rows, src: L.src,
      type: digits(L.type), sol: digits(L.sol), rot: digits(L.rot), init: digits(L.init),
      lock: digits(L.locked), col: digits(L.color),
      moves: L.moves, time: Math.round(L.time * 10) / 10, hints: L.hints
    };
  }
  function totalStars() {
    var t = 0, k;
    for (k in save.stars) if (Object.prototype.hasOwnProperty.call(save.stars, k)) t += (save.stars[k] | 0);
    return t;
  }

  /* -------------------------------------------------------------- puzzles */

  function createLevel(level, cols, rows) {
    var n = cols * rows;
    return {
      level: level, cols: cols, rows: rows, n: n, src: 0, demo: false, seed: (Math.random() * 2147483647) | 0,
      type: new Uint8Array(n), sol: new Uint8Array(n), solMask: new Uint8Array(n),
      rot: new Uint8Array(n), init: new Uint8Array(n), mask: new Uint8Array(n),
      locked: new Uint8Array(n), color: new Uint8Array(n), isBulb: new Uint8Array(n),
      lit: new Uint8Array(n), prev: new Uint8Array(n), on: new Uint8Array(n), held: new Uint8Array(n), dyn: new Uint8Array(n),
      depth: new Int16Array(n), queue: new Int16Array(n), order: new Int16Array(n), bulbSeq: null,
      turn: new Int32Array(n), ang: new Float32Array(n), from: new Float32Array(n), at: new Float32Array(n),
      glow: new Float32Array(n), delay: new Float32Array(n), pop: new Float32Array(n), press: new Float32Array(n),
      wig: new Float32Array(n), phase: new Float32Array(n), intro: new Float32Array(n),
      cs: new Float32Array(n), sn: new Float32Array(n), sc: new Float32Array(n),
      px: new Float32Array(n), py: new Float32Array(n),
      bulbs: 0, litCount: 0, litBulbs: 0, par: 0, moves: 0, time: 0, hints: HINTS, introT: 0, quiet: true,
      spin: 0, angle: screenAngle(), map: null, valid: false
    };
  }

  // Grow a random spanning tree from the source. No tile gets four wires (a
  // cross looks the same however you turn it, so it would be no puzzle at all).
  function growTree(cols, rows, src, pRandom, wStraight, wTee) {
    var n = cols * rows, mask = new Uint8Array(n), inTree = new Uint8Array(n), deg = new Uint8Array(n);
    var active = [src], count = 1, cand = [0, 0, 0, 0], cw = [0, 0, 0, 0];
    inTree[src] = 1;
    while (active.length) {
      var ai = active.length - 1, qi, tot = 0, r;
      if (Math.random() < pRandom) {
        // weighted pick: wTee favours cells that already carry two wires (they become junctions)
        for (qi = 0; qi < active.length; qi++) tot += deg[active[qi]] === 2 ? wTee : 1;
        r = Math.random() * tot;
        for (qi = 0; qi < active.length; qi++) { r -= deg[active[qi]] === 2 ? wTee : 1; if (r <= 0) { ai = qi; break; } }
      }
      var c = active[ai], cx = c % cols, cy = (c / cols) | 0, k = 0, total = 0, d;
      if (deg[c] < 3) {
        for (d = 0; d < 4; d++) {
          var nx = cx + DX[d], ny = cy + DY[d];
          if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
          if (inTree[ny * cols + nx]) continue;
          var w = (deg[c] === 1 && (mask[c] & (1 << ((d + 2) & 3)))) ? wStraight : 1;
          cand[k] = d; cw[k] = w; total += w; k++;
        }
      }
      if (!k) { active.splice(ai, 1); continue; }
      var pick = k - 1, j;
      r = Math.random() * total;
      for (j = 0; j < k; j++) { r -= cw[j]; if (r <= 0) { pick = j; break; } }
      d = cand[pick];
      var ni = (cy + DY[d]) * cols + cx + DX[d];
      mask[c] |= 1 << d;
      mask[ni] |= 1 << ((d + 2) & 3);
      deg[c]++; deg[ni]++;
      inTree[ni] = 1; count++;
      active.push(ni);
    }
    return count === n ? mask : null;
  }

  // How far a wiring is from the wanted mix of junctions and straight runs (0 is spot on).
  var DEG = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];
  function mixScore(mask, n, wantT, wantS) {
    var t = 0, st = 0, i, v;
    for (i = 0; i < n; i++) { v = mask[i]; if (v === 5 || v === 10) st++; else if (DEG[v] === 3) t++; }
    return -Math.abs(t - wantT) * 2 - Math.abs(st - wantS);
  }

  // Nudge a spanning tree toward the wanted mix: add one unused link, which
  // closes a loop, then cut a different link of that loop. Still a spanning
  // tree afterwards; the swap is kept only if the mix is no worse.
  function improveTree(mask, cols, rows, wantT, wantS, iters) {
    var n = cols * rows, par = new Int16Array(n), q = new Int16Array(n);
    var cur = mixScore(mask, n, wantT, wantS), it, e;
    for (it = 0; it < iters && cur < -0.01; it++) {
      var u = (Math.random() * n) | 0, d = (Math.random() * 4) | 0;
      var ux = u % cols, uy = (u / cols) | 0, vx = ux + DX[d], vy = uy + DY[d];
      if (vx < 0 || vy < 0 || vx >= cols || vy >= rows) continue;
      var v = vy * cols + vx;
      if ((mask[u] & (1 << d)) || DEG[mask[u]] >= 3 || DEG[mask[v]] >= 3) continue;
      par.fill(-1);
      var head = 0, tail = 0;
      q[tail++] = u; par[u] = u;
      while (head < tail && par[v] < 0) {
        var c = q[head++], cx = c % cols, cy = (c / cols) | 0;
        for (e = 0; e < 4; e++) {
          if (!(mask[c] & (1 << e))) continue;
          var ni = (cy + DY[e]) * cols + cx + DX[e];
          if (par[ni] >= 0) continue;
          par[ni] = c; q[tail++] = ni;
        }
      }
      if (par[v] < 0) continue;
      var a = -1, b = -1, k = 0, x;
      for (x = v; x !== u; x = par[x]) { k++; if (Math.random() * k < 1) { a = x; b = par[x]; } }
      if (a < 0) continue;
      var dab = b - a === 1 ? 1 : (b - a === -1 ? 3 : (b - a === cols ? 2 : 0));
      mask[u] |= 1 << d; mask[v] |= 1 << ((d + 2) & 3);
      mask[a] &= ~(1 << dab); mask[b] &= ~(1 << ((dab + 2) & 3));
      var sc = mixScore(mask, n, wantT, wantS);
      if (sc >= cur) cur = sc;
      else {
        mask[a] |= 1 << dab; mask[b] |= 1 << ((dab + 2) & 3);
        mask[u] &= ~(1 << d); mask[v] &= ~(1 << ((d + 2) & 3));
      }
    }
    return mask;
  }

  // Emergency fallback: one long snake through every tile. Always valid.
  function snakeTree(cols, rows) {
    var n = cols * rows, mask = new Uint8Array(n), x, y, a, b;
    for (y = 0; y < rows; y++) {
      for (x = 0; x < cols - 1; x++) { a = y * cols + x; mask[a] |= 2; mask[a + 1] |= 8; }
      if (y < rows - 1) {
        x = (y % 2 === 0) ? cols - 1 : 0;
        a = y * cols + x; b = a + cols;
        mask[a] |= 4; mask[b] |= 1;
      }
    }
    return mask;
  }

  function typeAndRot(mask) {
    for (var t = 0; t < 4; t++) for (var r = 0; r < 4; r++) if (rotMask(BASE[t], r) === mask) return t * 4 + r;
    return 0;
  }

  // How many quarter turns (signed, shortest way) take a tile from r to a
  // turn that looks like sol. 0, +1, -1 or 2.
  function shortest(type, r, sol) {
    var want = rotMask(BASE[type], sol), b = BASE[type];
    if (rotMask(b, r) === want) return 0;
    if (rotMask(b, r + 1) === want) return 1;
    if (rotMask(b, r + 3) === want) return -1;
    return 2;
  }

  function makeLevel(level, dims) {
    var cols = dims[0], rows = dims[1], n = cols * rows;
    var L = createLevel(level, cols, rows);
    var step = Math.min(level, 5) - 1, over = Math.max(0, level - 5);
    // Later levels: more junctions (and so more bulbs), fewer easy straight runs.
    var tFrac = Math.min(0.42, 0.20 + 0.02 * step + 0.025 * over);
    var sFrac = Math.max(0, 0.20 - 0.025 * step - 0.03 * over);
    var wantT = Math.max(1, Math.round(tFrac * n + (Math.random() - 0.5) * 1.5));
    var wantS = Math.max(0, Math.round(sFrac * n + (Math.random() - 0.5) * 1.5));
    var pRandom = Math.min(0.95, 0.55 + 0.06 * level);
    var wStraight = Math.max(0.04, 1 - 0.13 * level);
    var wTee = Math.min(4, 0.8 + 0.2 * level);
    var src = (rows - 1) * cols + (cols % 2 ? (cols - 1) / 2 : cols / 2 - (Math.random() < 0.5 ? 1 : 0));
    var bestMask = null, bestScore = -1e9, a, i;
    for (a = 0; a < 14; a++) {
      var m = growTree(cols, rows, src, pRandom, wStraight, wTee);
      if (!m) continue;
      var score = mixScore(m, n, wantT, wantS) + Math.random() * 0.6;
      if (score > bestScore) { bestScore = score; bestMask = m; }
    }
    if (bestMask) improveTree(bestMask, cols, rows, wantT, wantS, 700);
    var attempt, guard;
    for (attempt = 0; attempt < 2; attempt++) {
      if (!bestMask || attempt === 1) bestMask = snakeTree(cols, rows);   // cannot fail
      L.src = src;
      L.color.fill(0);
      for (i = 0; i < n; i++) {
        var tr = typeAndRot(bestMask[i]);
        L.type[i] = tr >> 2;
        L.sol[i] = tr & 3;
      }
      // assorted bulb colours, cycling through a shuffled palette
      var perm = [0, 1, 2, 3, 4, 5], q, tmp, cc = 0;
      for (i = perm.length - 1; i > 0; i--) { q = (Math.random() * (i + 1)) | 0; tmp = perm[i]; perm[i] = perm[q]; perm[q] = tmp; }
      for (i = 0; i < n; i++) if (L.type[i] === T_END && i !== src) L.color[i] = perm[(cc++) % 6];
      // scramble, and never hand out a board that already happens to be lit
      for (guard = 0; guard < 6; guard++) {
        scramble(L);
        L.rot.set(L.init);
        finishLevel(L);
        if (!L.valid || flood(L) < n) break;
      }
      if (L.valid) break;
    }
    return L;
  }

  function scramble(L) {
    var n = L.n, i, t, wrong = 0, tries = 0;
    var pWrong = L.level === 1 ? 0.5 : (L.level === 2 ? 0.62 : 1);
    var minWrong = Math.ceil(n * (L.level === 1 ? 0.4 : (L.level === 2 ? 0.55 : 0.6)));
    for (i = 0; i < n; i++) L.init[i] = L.sol[i];
    while (wrong < minWrong && tries++ < 400) {
      for (i = 0; i < n && wrong < n; i++) {
        t = L.type[i];
        if (shortest(t, L.init[i], L.sol[i]) !== 0) continue;
        if (L.level <= 2 && i === L.src) continue;   // early on, the battery starts out right, so some wire glows at once
        if (tries === 1) {
          if (L.level <= 2) {
            if (Math.random() >= pWrong) continue;
            // early levels: every wrong tile is one tap (or at most two) from right
            L.init[i] = (L.sol[i] + (L.level === 2 && t !== T_STRAIGHT && Math.random() < 0.2 ? 2 : 3)) & 3;
          } else {
            L.init[i] = (L.sol[i] + ((Math.random() * 4) | 0)) & 3;
          }
        } else if (Math.random() < 0.3) {
          L.init[i] = (L.sol[i] + (L.level <= 2 ? 3 : 1 + ((Math.random() * 3) | 0))) & 3;
        }
        if (shortest(t, L.init[i], L.sol[i]) !== 0) wrong++;
      }
    }
  }

  // Derive everything that follows from type / sol / init / rot.
  function finishLevel(L) {
    var n = L.n, cols = L.cols, rows = L.rows, i, d, par = 0, bulbs = 0;
    for (i = 0; i < n; i++) {
      L.solMask[i] = rotMask(BASE[L.type[i]], L.sol[i]);
      par += Math.abs(shortest(L.type[i], L.init[i], L.sol[i]));
      L.isBulb[i] = (L.type[i] === T_END && i !== L.src) ? 1 : 0;
      if (L.isBulb[i]) bulbs++;
      L.phase[i] = Math.random() * TAU;
    }
    L.par = Math.max(1, par);
    L.bulbs = bulbs;
    // breadth-first order through the solved wiring, starting at the battery
    var seen = new Uint8Array(n), head = 0, tail = 0, ord = L.order;
    ord[tail++] = L.src; seen[L.src] = 1;
    while (head < tail) {
      var c = ord[head++], cx = c % cols, cy = (c / cols) | 0;
      for (d = 0; d < 4; d++) {
        if (!(L.solMask[c] & (1 << d))) continue;
        var nx = cx + DX[d], ny = cy + DY[d];
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        var ni = ny * cols + nx;
        if (seen[ni] || !(L.solMask[ni] & (1 << ((d + 2) & 3)))) continue;
        seen[ni] = 1; ord[tail++] = ni;
      }
    }
    L.valid = tail === n;
    // bulbs from the foot of the tree to the top, snaking row by row
    var seq = [];
    for (var y = rows - 1; y >= 0; y--) {
      var ltr = ((rows - 1 - y) % 2) === 0;
      for (var k = 0; k < cols; k++) {
        i = y * cols + (ltr ? k : cols - 1 - k);
        if (L.isBulb[i]) seq.push(i);
      }
    }
    L.bulbSeq = seq;
    var sx = L.src % cols, sy = (L.src / cols) | 0;
    for (i = 0; i < n; i++) {
      L.intro[i] = (Math.abs((i % cols) - sx) + Math.abs(((i / cols) | 0) - sy)) * 0.022;
    }
    setRotations(L, L.rot, true);
  }

  function setRotations(L, src, snap) {
    cacheDirty = true;
    for (var i = 0; i < L.n; i++) {
      var r = src[i] & 3;
      L.rot[i] = r;
      L.mask[i] = rotMask(BASE[L.type[i]], r);
      if (snap) { L.turn[i] = r; L.ang[i] = r; L.from[i] = r; L.at[i] = 1; }
      else { L.from[i] = L.ang[i]; L.turn[i] = r; L.at[i] = (L.ang[i] === r) ? 1 : 0; }
    }
  }

  function restoreLevel(c) {
    try {
      var cols = c.cols | 0, rows = c.rows | 0, n = cols * rows, i;
      if (cols < 3 || rows < 3 || cols > 12 || rows > 12) return null;
      var keys = ['type', 'sol', 'rot', 'init', 'lock', 'col'];
      for (i = 0; i < keys.length; i++) if (typeof c[keys[i]] !== 'string' || c[keys[i]].length !== n) return null;
      if (!(c.src >= 0 && c.src < n) || !(c.level >= 1)) return null;
      var L = createLevel(c.level | 0, cols, rows);
      L.src = c.src | 0;
      for (i = 0; i < n; i++) {
        var t = c.type.charCodeAt(i) - 48, s = c.sol.charCodeAt(i) - 48, r = c.rot.charCodeAt(i) - 48;
        var ini = c.init.charCodeAt(i) - 48, lk = c.lock.charCodeAt(i) - 48, co = c.col.charCodeAt(i) - 48;
        if (t < 0 || t > 3 || s < 0 || s > 3 || r < 0 || r > 3 || ini < 0 || ini > 3 || lk < 0 || lk > 1 || co < 0 || co > 5) return null;
        L.type[i] = t; L.sol[i] = s; L.rot[i] = r; L.init[i] = ini; L.locked[i] = lk; L.color[i] = co;
      }
      finishLevel(L);
      if (!L.valid) return null;
      L.moves = Math.max(0, c.moves | 0);
      L.time = Math.max(0, +c.time || 0);
      L.hints = clamp(c.hints | 0, 0, HINTS);
      // already solved? then it is not worth resuming
      var solved = true;
      for (i = 0; i < n; i++) if (L.mask[i] !== L.solMask[i]) { solved = false; break; }
      return solved ? null : L;
    } catch (e) { return null; }
  }

  /* ---------------------------------------------------------------- layout */

  function sidePad(W) { return W < 480 ? 8 : 16; }
  function skyRoom(H) { return clamp(H * 0.13, 46, 96); }      // above the board, for the star
  function groundRoom(H) { return clamp(H * 0.05, 14, 40); }   // below it, for the snow
  var TIGHT_SKY = 30, TIGHT_GROUND = 8;

  // The tile size a grid gets on a stage of W x H. With squeeze, a board that
  // would drop under the comfortable tap size gives up sky and ground first.
  function tileFit(cols, rows, W, H, squeeze) {
    var byW = (W - 2 * sidePad(W)) / cols;
    var s = Math.floor(Math.min(byW, (H - skyRoom(H) - groundRoom(H)) / rows, MAX_TILE));
    if (squeeze && s < MIN_TILE) {
      s = Math.max(s, Math.floor(Math.min(byW, (H - TIGHT_SKY - TIGHT_GROUND) / rows, MIN_TILE)));
    }
    return s;
  }

  // Pick the grid for a level: turned sideways on wide, short screens, and
  // trimmed if the tiles would get too small to tap.
  function chooseDims(level) {
    var t = SIZES[Math.min(level, SIZES.length) - 1], a = t[0], b = t[1];
    measure();
    var W = view.w, H = view.h, cols = a, rows = b, guard = 0;
    if (tileFit(b, a, W, H) > tileFit(a, b, W, H) * 1.08) { cols = b; rows = a; }
    while (tileFit(cols, rows, W, H) < MIN_TILE && guard++ < 16) {
      var byW = (W - 2 * sidePad(W)) / cols;
      var byH = (H - skyRoom(H) - groundRoom(H)) / rows;
      if (byH <= byW && rows > 4) rows--;
      else if (cols > 4) cols--;
      else if (rows > 4) rows--;
      else break;
    }
    return [cols, rows];
  }

  function measure() {
    view.w = Math.max(160, stage.clientWidth || 0);
    view.h = Math.max(160, stage.clientHeight || 0);
    view.dpr = Math.min(2, Math.max(1, win.devicePixelRatio || 1));
  }

  // Which way the device is being held, in degrees (0 when the browser will not say).
  function screenAngle() {
    var a = 0;
    try {
      if (win.screen && win.screen.orientation && typeof win.screen.orientation.angle === 'number') a = win.screen.orientation.angle;
      else if (typeof win.orientation === 'number') a = win.orientation;
    } catch (e) { a = 0; }
    return ((Math.round(a) % 360) + 360) % 360;
  }

  // The same game, with the whole board turned a quarter turn (dir 1 is
  // clockwise, -1 the other way). Every tile keeps its wiring and its place in
  // the puzzle; only the grid it sits on is turned.
  function turnedLevel(L, dir) {
    var oc = L.cols, orr = L.rows, n = L.n, q = dir > 0 ? 1 : 3, i, j, x, y;
    var N = createLevel(L.level, orr, oc);
    var map = new Int16Array(n);
    for (i = 0; i < n; i++) {
      x = i % oc; y = (i / oc) | 0;
      j = dir > 0 ? x * orr + (orr - 1 - y) : (oc - 1 - x) * orr + y;
      map[i] = j;
      N.type[j] = L.type[i];
      N.sol[j] = (L.sol[i] + q) & 3;
      N.rot[j] = (L.rot[i] + q) & 3;
      N.init[j] = (L.init[i] + q) & 3;
      N.locked[j] = L.locked[i];
      N.color[j] = L.color[i];
    }
    N.src = map[L.src];
    N.seed = L.seed;
    finishLevel(N);
    if (!N.valid) return null;
    for (i = 0; i < n; i++) N.phase[map[i]] = L.phase[i];
    N.moves = L.moves; N.time = L.time; N.hints = L.hints;
    N.spin = (L.spin || 0) + (dir > 0 ? 1 : -1);
    N.introT = 5; N.quiet = false;
    N.map = map;
    return N;
  }

  // A level in progress follows the screen: when the phone is tipped on its
  // side (or the window changes shape) and the board would fit better turned,
  // turn it rather than shrink the tiles. Nothing about the game changes.
  function fitBoard() {
    var L = lv;
    if (!L || L.demo || L.cols === L.rows || (state !== 'playing' && state !== 'paused')) return;
    var W = view.w, H = view.h;
    if (tileFit(L.rows, L.cols, W, H, true) <= tileFit(L.cols, L.rows, W, H, true) * 1.08) return;
    // Turn the way the device turned, so tiles stay under the same thumbs;
    // failing that, undo the last turn, so there and back again changes nothing.
    var ang = screenAngle(), delta = (ang - (L.angle || 0) + 360) % 360;
    var dir = delta === 90 ? -1 : (delta === 270 ? 1 : (L.spin > 0 ? -1 : (L.spin < 0 ? 1 : -1)));
    var N = turnedLevel(L, dir), i;
    if (!N) return;
    N.angle = ang;
    cancelPointers();
    lv = N;
    cur = cur >= 0 && cur < N.n ? N.map[cur] : N.src;
    nudgeTile = nudgeTile >= 0 && nudgeTile < N.n ? N.map[nudgeTile] : -1;
    hintFx.tile = -1;
    hover = -1;
    relight(true);
    for (i = 0; i < N.n; i++) {
      if (N.lit[i]) { N.on[i] = 1; N.glow[i] = 1; N.delay[i] = 0; }
      // ready to draw at once: while paused there is no update() before the next paint
      N.cs[i] = Math.cos(N.ang[i] * HALF_PI); N.sn[i] = Math.sin(N.ang[i] * HALF_PI); N.sc[i] = 1;
    }
    N.map = null;
    if (N.moves > 0 || (save.cur && save.cur.level === N.level)) { packCur(); writeSave(); }
  }

  // Room the results card takes from the stage once a level is done (left,
  // right, bottom, in px). The tree moves over, and shrinks if it must, so the
  // whole lit tree stays in view beside or above the results. Eased from
  // (f*) to (t*) by t.
  var room = { l: 0, r: 0, b: 0, fl: 0, fr: 0, fb: 0, tl: 0, tr: 0, tb: 0, t: 1 };
  var spot = { s: 0, x0: 0, y0: 0 };

  // Tile size and top-left corner for a grid on a W x H stage with l, r and b taken.
  function place(cols, rows, W, H, l, r, b) {
    var rw = Math.max(120, W - l - r), rh = Math.max(110, H - b), taken = l + r + b > 0.5;
    var s = Math.max(taken ? 20 : 14, tileFit(cols, rows, rw, rh, true));
    var minTop = skyRoom(rh), minBot = groundRoom(rh);
    var spare = rh - rows * s;
    if (spare < minTop + minBot) {
      // squeezed: most of what is left goes above the board, where the star lives
      minBot = clamp(spare * 0.2, 2, minBot);
      minTop = Math.max(24, spare - minBot);
    }
    var extra = Math.max(0, spare - minTop - minBot);
    var top = minTop + extra * 0.56;
    var cap = s * 2.2 + 30;
    if (top > cap) top = cap + (top - cap) * 0.5;
    var x0 = l + (rw - cols * s) / 2;
    if (taken) x0 = Math.max(4, Math.min(x0, W - cols * s - 4));
    spot.s = s; spot.x0 = Math.round(x0); spot.y0 = Math.round(top);
    return spot;
  }

  function clearRoom() {
    room.l = room.r = room.b = room.fl = room.fr = room.fb = room.tl = room.tr = room.tb = 0;
    room.t = 1;
  }

  // Works out what the results card covers. Returns true if that changed.
  function makeRoom(snap) {
    var l = 0, r = 0, b = 0, L = lv, card = el.winCard;
    if (state === 'over' && cel.sheetDone && L && card && !el.ovlWin.hidden) {
      try {
        // layout boxes, not getBoundingClientRect: the card is still sliding in when this first runs
        var x1 = el.ovlWin.offsetLeft + card.offsetLeft - stage.offsetLeft, x2 = x1 + card.offsetWidth;
        var y1 = el.ovlWin.offsetTop + card.offsetTop - stage.offsetTop, y2 = y1 + card.offsetHeight;
        var W = view.w, H = view.h, cols = L.cols, rows = L.rows;
        var sp = place(cols, rows, W, H, 0, 0, 0), pad = sp.s * 0.45;
        var inWay = x1 < sp.x0 + cols * sp.s + pad && x2 > sp.x0 - pad && y1 < sp.y0 + rows * sp.s + pad && y2 > sp.y0 - pad * 2;
        if (inWay) {
          // Step aside whichever way keeps the tiles biggest: above a sheet
          // along the bottom, or to one side of a panel.
          var best = 0, sz;
          if (y1 > 0 && y1 >= 110) { sz = place(cols, rows, W, H, 0, 0, H - y1).s; if (sz > best) { best = sz; b = H - y1; l = 0; r = 0; } }
          if (x2 > 0 && W - x2 - 6 >= 150) { sz = place(cols, rows, W, H, x2 + 6, 0, 0).s; if (sz > best) { best = sz; l = x2 + 6; r = 0; b = 0; } }
          if (x1 < W && x1 - 6 >= 150) { sz = place(cols, rows, W, H, 0, W - x1 + 6, 0).s; if (sz > best) { best = sz; r = W - x1 + 6; l = 0; b = 0; } }
        }
      } catch (e) { l = 0; r = 0; b = 0; }
    }
    if (Math.abs(l - room.tl) < 1 && Math.abs(r - room.tr) < 1 && Math.abs(b - room.tb) < 1) return false;
    room.fl = room.l; room.fr = room.r; room.fb = room.b;
    room.tl = l; room.tr = r; room.tb = b;
    if (snap || reduce) { room.l = l; room.r = r; room.b = b; room.t = 1; }
    else room.t = 0;
    return true;
  }

  function layout() {
    measure();
    fitBoard();
    if (state !== 'over') { if (room.tl + room.tr + room.tb + room.l + room.r + room.b > 0) clearRoom(); }
    else if (cel.sheetDone && room.t >= 1) makeRoom(true);   // the window changed shape with the results up
    var W = view.w, H = view.h, dpr = view.dpr;
    var pw = Math.round(W * dpr), ph = Math.round(H * dpr);
    if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
    if (bg.width !== pw || bg.height !== ph) { bg.width = pw; bg.height = ph; }
    if (fg.width !== pw || fg.height !== ph) { fg.width = pw; fg.height = ph; }
    cacheDirty = true;
    var L = lv;
    if (!L) return;
    var cols = L.cols, rows = L.rows;
    var sp = place(cols, rows, W, H, room.l, room.r, room.b), s = sp.s;
    view.s = s; view.bw = cols * s; view.bh = rows * s;
    view.x0 = sp.x0;
    view.y0 = sp.y0;
    view.cx = view.x0 + view.bw / 2;
    view.top = view.y0;
    view.bot = Math.max(0, H - room.b - view.y0 - view.bh);
    view.starR = clamp(Math.min(s * 0.5, (view.top - 12) / 2), 12, 30);
    if (view.starR * 2 > view.top - 4) view.starR = Math.max(7, (view.top - 4) / 2);
    view.starX = view.cx;
    view.starY = Math.max(view.starR + 4, view.y0 - Math.max(view.starR + 7, view.top * 0.6));
    if (view.starY + view.starR > view.y0 - 1) view.starY = Math.max(view.starR + 1, view.y0 - view.starR - 2);
    view.wc = Math.max(s < 30 ? 2.5 : 4, Math.round(s * 0.135));
    view.ol = Math.max(s < 30 ? 1 : 1.5, s * 0.034);
    view.wo = view.wc + 2 * view.ol;
    view.nub = view.wc * 0.74;
    view.bend = s * 0.3;
    view.glow = s * 1.9 * dpr;
    view.font = '700 ' + Math.round(clamp(s * 0.62, 24, 44)) + 'px ' + fontDisplay;
    for (var i = 0; i < L.n; i++) {
      L.px[i] = view.x0 + (i % cols) * s + s / 2;
      L.py[i] = view.y0 + ((i / cols) | 0) * s + s / 2;
    }
    if (room.t >= 1 || !glowSprites.length) buildSprites();   // mid-move the old sprites are simply drawn at the new size
    paintBackground();
    placeCoach();
  }

  // The first-play coach bubble goes wherever it will not sit on the star or
  // the board: above the tree, on the snow below it, or beside it.
  function placeCoach() {
    var c = el.coach;
    if (!c) return;
    var clearAbove = view.starY - view.starR * 1.15 >= 46;
    var low = !clearAbove && view.bot >= 50;
    var side = !clearAbove && !low && view.x0 >= 110;
    c.classList.toggle('is-low', low);
    c.classList.toggle('is-side', side);
    c.style.maxWidth = side ? Math.floor(view.x0 - 14) + 'px' : '';
  }

  function makeGlow(rgb, size, strength) {
    var cv = doc.createElement('canvas');
    cv.width = cv.height = size;
    var g = cv.getContext('2d'), r = size / 2;
    var gr = g.createRadialGradient(r, r, 0, r, r, r);
    gr.addColorStop(0, 'rgba(' + rgb + ',' + (0.4 * strength) + ')');
    gr.addColorStop(0.2, 'rgba(' + rgb + ',' + (0.28 * strength) + ')');
    gr.addColorStop(0.55, 'rgba(' + rgb + ',' + (0.09 * strength) + ')');
    gr.addColorStop(1, 'rgba(' + rgb + ',0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, size, size);
    return cv;
  }

  function buildSprites() {
    var size = Math.max(16, Math.round(view.s * 1.9 * view.dpr));
    if (size === view.glowSize && glowSprites.length) return;
    view.glowSize = size;
    glowSprites.length = 0;
    for (var i = 0; i < BULB_RGB.length; i++) glowSprites.push(makeGlow(BULB_RGB[i], size, 1));
    goldGlow = makeGlow(GOLD_RGB, size, 0.9);
  }

  /* ------------------------------------------------------- background art */

  function rr(c, x, y, w, h, r) {
    if (r > w / 2) r = w / 2;
    if (r > h / 2) r = h / 2;
    c.beginPath();
    c.moveTo(x + r, y);
    c.lineTo(x + w - r, y);
    c.arcTo(x + w, y, x + w, y + r, r);
    c.lineTo(x + w, y + h - r);
    c.arcTo(x + w, y + h, x + w - r, y + h, r);
    c.lineTo(x + r, y + h);
    c.arcTo(x, y + h, x, y + h - r, r);
    c.lineTo(x, y + r);
    c.arcTo(x, y, x + r, y, r);
    c.closePath();
  }

  function tierPath(c, cx, yt, yb, w, k, sag) {
    var h = yb - yt, stepW = (2 * w) / k, j;
    c.beginPath();
    c.moveTo(cx, yt);
    c.bezierCurveTo(cx + w * 0.14, yt + h * 0.42, cx + w * 0.58, yt + h * 0.82, cx + w, yb);
    for (j = 0; j < k; j++) {
      var xa = cx + w - stepW * j, xb = xa - stepW;
      c.quadraticCurveTo((xa + xb) / 2, yb + sag * 2, xb, yb - (j < k - 1 ? sag * 0.3 : 0));
    }
    c.bezierCurveTo(cx - w * 0.58, yt + h * 0.82, cx - w * 0.14, yt + h * 0.42, cx, yt);
    c.closePath();
  }

  function littlePine(c, x, y, h, col) {
    c.fillStyle = col;
    c.beginPath();
    c.moveTo(x, y - h);
    c.lineTo(x + h * 0.3, y - h * 0.42);
    c.lineTo(x + h * 0.16, y - h * 0.42);
    c.lineTo(x + h * 0.4, y);
    c.lineTo(x - h * 0.4, y);
    c.lineTo(x - h * 0.16, y - h * 0.42);
    c.lineTo(x - h * 0.3, y - h * 0.42);
    c.closePath();
    c.fill();
  }

  function paintBackground() {
    var c = bgCtx, L = lv, W = view.w, H = view.h, s = view.s, dpr = view.dpr;
    if (!c || !L) return;
    var rnd = seeded(L.seed || 7), i, g;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.globalAlpha = 1;

    // night sky
    g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#050c19');
    g.addColorStop(0.4, '#0a1626');
    g.addColorStop(0.8, '#132a47');
    g.addColorStop(1, '#1c3859');
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);

    // stars
    var count = Math.round(clamp(W * H / 5200, 30, 150));
    for (i = 0; i < count; i++) {
      var sx = rnd() * W, sy = rnd() * H * 0.86, sr = 0.5 + rnd() * 1.1;
      c.globalAlpha = 0.25 + rnd() * 0.6;
      c.fillStyle = rnd() < 0.2 ? '#f2c14e' : '#dfe8f5';
      c.beginPath();
      c.arc(sx, sy, sr, 0, TAU);
      c.fill();
    }
    c.globalAlpha = 1;

    // a sliver of moon
    var mr = clamp(view.top * 0.2, 8, 24);
    var mx = W - Math.max(mr * 2.4, W * 0.11), my = Math.max(mr + 8, view.top * 0.36);
    g = c.createRadialGradient(mx, my, mr * 0.5, mx, my, mr * 3.4);
    g.addColorStop(0, 'rgba(210,226,248,0.22)');
    g.addColorStop(1, 'rgba(210,226,248,0)');
    c.fillStyle = g;
    c.beginPath(); c.arc(mx, my, mr * 3.4, 0, TAU); c.fill();
    c.fillStyle = '#f3efe2';
    c.beginPath(); c.arc(mx, my, mr, 0, TAU); c.fill();
    c.fillStyle = '#0a1628';
    c.beginPath(); c.arc(mx - mr * 0.46, my - mr * 0.2, mr * 0.92, 0, TAU); c.fill();

    // geometry of the big tree
    var cx = view.cx;
    var boardBottom = view.y0 + view.bh;
    var apexY = view.starY + view.starR * 0.55;
    var baseY = boardBottom + Math.min(s * 0.34, view.bot * 0.38);
    var groundTop = Math.min(H - 5, baseY + clamp(view.bot * 0.34, 4, s * 0.62));
    var halfBase = Math.max(s, Math.min(cx - 3, W - cx - 3, view.bw / 2 + s * 0.95));
    var Ht = baseY - apexY;

    // far hills and a few distant pines
    c.fillStyle = '#10243f';
    c.beginPath(); c.ellipse(W * 0.16, groundTop + H * 0.05, W * 0.5, H * 0.13, 0, 0, TAU); c.fill();
    c.fillStyle = '#0e2039';
    c.beginPath(); c.ellipse(W * 0.88, groundTop + H * 0.06, W * 0.46, H * 0.12, 0, 0, TAU); c.fill();
    var pines = Math.round(clamp(W / 70, 4, 16));
    for (i = 0; i < pines; i++) {
      var px = rnd() * W, ph = clamp(H * 0.05, 14, 34) * (0.7 + rnd() * 0.8);
      if (Math.abs(px - cx) < halfBase + ph * 0.5) continue;
      littlePine(c, px, groundTop - H * 0.012 + rnd() * 4, ph, rnd() < 0.5 ? '#0b2b33' : '#0a2530');
    }

    // trunk
    var tw = clamp(s * 0.34, 9, 26);
    g = c.createLinearGradient(cx - tw, 0, cx + tw, 0);
    g.addColorStop(0, '#3a2114');
    g.addColorStop(0.45, '#6a4226');
    g.addColorStop(1, '#3a2114');
    c.fillStyle = g;
    c.fillRect(cx - tw, baseY - Ht * 0.08, tw * 2, H - baseY + Ht * 0.08);

    // tiers, bottom first
    var nT = clamp(Math.round(L.rows * 0.62), 3, 5), t;
    for (t = nT - 1; t >= 0; t--) {
      var f1 = (t + 1) / nT;
      var yb = apexY + Ht * Math.pow(f1, 0.94);
      var yt = t === 0 ? apexY : apexY + Ht * Math.pow(t / nT, 0.94) - Ht * 0.17;
      var w = halfBase * Math.pow(f1, 0.78);
      var scal = Math.max(3, Math.round((2 * w) / (s * 1.05)));
      var sag = clamp((yb - yt) * 0.09, 3, 14);
      if (t < nT - 1) {
        // soft shadow under the tier above
        c.fillStyle = 'rgba(2,14,12,0.34)';
        tierPath(c, cx, yt + Ht * 0.035, yb + Ht * 0.035, w * 1.01, scal, sag);
        c.fill();
      }
      g = c.createLinearGradient(0, yt, 0, yb + sag);
      g.addColorStop(0, '#1f7a5a');
      g.addColorStop(0.55, '#115640');
      g.addColorStop(1, '#0a3d2e');
      c.fillStyle = g;
      tierPath(c, cx, yt, yb, w, scal, sag);
      c.fill();
      c.lineWidth = 1.5;
      c.strokeStyle = 'rgba(64,180,134,0.32)';
      c.stroke();
      // snow resting on the branch tips (only where it is clear of the board)
      var tip = clamp(w * 0.13, 5, 22);
      if (yb - tip * 0.3 > boardBottom + 1 || cx + w - tip * 1.7 > view.x0 + view.bw + 3) {
        c.fillStyle = 'rgba(240,246,252,0.92)';
        c.beginPath(); c.ellipse(cx + w - tip * 0.75, yb - tip * 0.28, tip, tip * 0.36, 0.5, 0, TAU); c.fill();
        c.beginPath(); c.ellipse(cx - w + tip * 0.75, yb - tip * 0.28, tip, tip * 0.36, -0.5, 0, TAU); c.fill();
      }
    }

    // snowy ground
    g = c.createLinearGradient(0, groundTop, 0, H);
    g.addColorStop(0, '#c4d3e6');
    g.addColorStop(1, '#7f97b8');
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(0, H);
    c.lineTo(0, groundTop + 3);
    c.quadraticCurveTo(W * 0.25, groundTop - 5, W * 0.5, groundTop + 1);
    c.quadraticCurveTo(W * 0.78, groundTop + 7, W, groundTop - 1);
    c.lineTo(W, H);
    c.closePath();
    c.fill();

    // the board: a soft backing, then one plate per tile
    c.fillStyle = 'rgba(4,10,20,0.3)';
    rr(c, view.x0 - 4, view.y0 - 4, view.bw + 8, view.bh + 8, s * 0.24);
    c.fill();
    var inset = Math.max(1, s * 0.03), rad = s * 0.17;
    for (i = 0; i < L.n; i++) {
      var x = view.x0 + (i % L.cols) * s, y = view.y0 + ((i / L.cols) | 0) * s;
      rr(c, x + inset, y + inset, s - 2 * inset, s - 2 * inset, rad);
      if (i === L.src) {
        c.fillStyle = 'rgba(66,38,20,0.86)';
        c.fill();
        c.lineWidth = 1.5;
        c.strokeStyle = 'rgba(242,193,78,0.6)';
        c.stroke();
      } else {
        c.fillStyle = 'rgba(6,15,29,0.62)';
        c.fill();
        c.lineWidth = 1;
        c.strokeStyle = 'rgba(185,199,216,0.13)';
        c.stroke();
      }
    }
  }

  /* -------------------------------------------------------------- particles */

  var MAXP = 170;
  var P = {
    x: new Float32Array(MAXP), y: new Float32Array(MAXP), vx: new Float32Array(MAXP), vy: new Float32Array(MAXP),
    life: new Float32Array(MAXP), max: new Float32Array(MAXP), size: new Float32Array(MAXP), col: new Uint8Array(MAXP), head: 0
  };
  function spark(x, y, vx, vy, life, size, col) {
    var i = P.head;
    P.head = (P.head + 1) % MAXP;
    P.x[i] = x; P.y[i] = y; P.vx[i] = vx; P.vy[i] = vy; P.life[i] = life; P.max[i] = life; P.size[i] = size; P.col[i] = col;
  }
  function burst(x, y, count, col, speed, size) {
    if (reduce) count = Math.min(2, count);
    for (var k = 0; k < count; k++) {
      var a = Math.random() * TAU, v = speed * (0.35 + Math.random() * 0.75);
      spark(x, y, Math.cos(a) * v, Math.sin(a) * v - speed * 0.25, 0.4 + Math.random() * 0.45, size * (0.6 + Math.random() * 0.8), col);
    }
  }

  var MAXF = 34;
  var F = { x: new Float32Array(MAXF), y: new Float32Array(MAXF), v: new Float32Array(MAXF), ph: new Float32Array(MAXF), r: new Float32Array(MAXF), ready: false };
  function seedFlakes() {
    for (var i = 0; i < MAXF; i++) {
      F.x[i] = Math.random(); F.y[i] = Math.random();
      F.v[i] = 0.025 + Math.random() * 0.04; F.ph[i] = Math.random() * TAU; F.r[i] = 0.8 + Math.random() * 1.5;
    }
    F.ready = true;
  }

  var MAXT = 5;
  var pops = [];
  (function () { for (var i = 0; i < MAXT; i++) pops.push({ txt: '', x: 0, y: 0, t: 0 }); })();
  var popHead = 0;
  function popText(txt, x, y) {
    var p = pops[popHead];
    popHead = (popHead + 1) % MAXT;
    p.txt = txt; p.x = clamp(x, 30, view.w - 30); p.y = Math.max(26, y); p.t = 1;
  }

  function nudge(mag) {
    if (reduce) return;
    shake.t = 1; shake.mag = mag;
  }

  /* ------------------------------------------------------------- game flow */

  function setState(s) {
    state = s;
    main.setAttribute('data-state', s);
    var playing = s === 'playing';
    el.btnPause.disabled = !playing;
    el.btnRestart.disabled = !playing;
    el.btnHint.disabled = !playing || !lv || lv.hints <= 0;
    var hb = main.querySelector('.ltt-hud .js-sound');
    if (hb) hb.disabled = !playing;
    canvas.tabIndex = playing ? 0 : -1;
  }

  function say(t) { if (el.live) el.live.textContent = t; }

  function hudAll() {
    var L = lv;
    if (!L || L.demo) return;
    setText(el.level, String(L.level));
    setText(el.moves, String(L.moves));
    setText(el.par, String(L.par));
    setText(el.par2, String(L.par));
    setText(el.time, fmtTime(L.time));
    hudBulbs(false);
    hudHints();
  }
  var shownSec = -1;
  function hudBulbs(bump) {
    var L = lv;
    setText(el.bulbs, L.litBulbs + ' / ' + L.bulbs);
    el.meter.classList.toggle('is-some', L.litBulbs > 0);
    el.meter.classList.toggle('is-all', L.litBulbs === L.bulbs);
    if (bump && !reduce) {
      el.meter.classList.remove('is-bump');
      void el.meter.offsetWidth;
      el.meter.classList.add('is-bump');
    }
  }
  function hudHints() {
    var L = lv;
    setText(el.hintCount, String(L.hints));
    el.btnHint.disabled = state !== 'playing' || L.hints <= 0;
    el.btnHint.setAttribute('aria-label', L.hints > 0 ? 'Hint. ' + L.hints + ' left' : 'No hints left');
  }

  function refreshTitle() {
    var canStep = save.reached > 1;
    show(el.step, canStep);
    selLevel = clamp(selLevel, 1, save.reached);
    setText(el.stepLabel, 'Level ' + selLevel);
    el.btnLvDown.disabled = selLevel <= 1;
    el.btnLvUp.disabled = selLevel >= save.reached;
    var resumable = save.cur && save.cur.level === selLevel && (save.cur.moves | 0) > 0;
    setText(el.playLabel, resumable ? 'Carry on' : 'Play');
    var ts = totalStars();
    setText(el.titleBest, best > 0
      ? 'Best: level ' + best + ' lit' + (ts > 0 ? '  ·  ' + ts + (ts === 1 ? ' star' : ' stars') : '')
      : 'Best: no trees lit yet');
  }

  function showTitle() {
    disarmRestart();
    cancelPointers();
    show(el.ovlPause, false);
    show(el.ovlWin, false);
    show(el.coach, false);
    var d = chooseDims(3);
    var L = makeLevel(3, d);
    L.demo = true;
    setRotations(L, L.sol, true);
    lv = L;
    setState('title');
    resetFx();
    star.lit = true;
    layout();
    relight(true);
    refreshTitle();
    show(el.ovlTitle, true);
    startLoop();
  }

  function resetFx() {
    var i;
    for (i = 0; i < MAXP; i++) P.life[i] = 0;
    for (i = 0; i < MAXT; i++) pops[i].t = 0;
    hintFx.tile = -1;
    nudgeTile = -1;
    hover = -1;
    star.lit = false; star.glow = 0; star.pop = 0;
    shake.t = 0;
    if (shake.on) { canvas.style.transform = ''; shake.on = false; }
    idle = 0;
    shownSec = -1;
  }

  function begin(L) {
    disarmRestart();
    cancelPointers();
    lv = L;
    show(el.ovlTitle, false);
    show(el.ovlPause, false);
    show(el.ovlWin, false);
    resetFx();
    setState('playing');
    layout();
    L = lv;                     // layout() turns a saved board that no longer suits the screen
    L.introT = 0;
    L.quiet = true;
    cur = L.src;
    relight(true);
    hudAll();
    if (save.reached < L.level) { save.reached = L.level; writeSave(); }
    coachStep = (firstTime && L.level === 1 && L.moves === 0) ? 0 : -1;
    paintCoach();
    refreshNudge();
    say('Level ' + L.level + '. ' + L.bulbs + ' bulbs to light. Par is ' + L.par + ' moves.');
    sfxDeal();
    startLoop();
    focusOn(canvas);
  }

  function play() {
    audioWake();
    var L = null;
    if (save.cur && save.cur.level === selLevel) L = restoreLevel(save.cur);
    if (!L) {
      main.setAttribute('data-state', 'playing');   // the stage takes its playing size before the grid is chosen
      L = makeLevel(selLevel, chooseDims(selLevel));
    }
    begin(L);
  }

  function paintCoach() {
    if (coachStep === 0) { setText(el.coachTxt, 'Tap a wire to turn it.'); show(el.coach, true); }
    else if (coachStep === 1) { setText(el.coachTxt, 'Gold means power. Light every bulb!'); show(el.coach, true); }
    else show(el.coach, false);
  }

  function firstWrong() {
    var L = lv, o = L.order, i, t;
    for (i = 0; i < L.n; i++) { t = o[i]; if (L.mask[t] !== L.solMask[t] && !L.locked[t]) return t; }
    return -1;
  }
  function refreshNudge() {
    var L = lv;
    nudgeTile = -1;
    if (state !== 'playing' || !L || L.demo) return;
    if ((firstTime && L.level === 1 && L.moves < 4) || (L.level <= 2 && best < 2 && idle > 7)) nudgeTile = firstWrong();
  }

  function pause() {
    if (state !== 'playing') return;
    cancelPointers();
    disarmRestart();
    setState('paused');
    packCur();
    writeSave();
    setText(el.pauseLine, PAUSE_LINES[(Math.random() * PAUSE_LINES.length) | 0]);
    show(el.ovlPause, true);
    stopLoop();
    draw();
    focusOn(el.btnResume);
  }
  var PAUSE_LINES = [
    'The lights will wait. So will the cocoa.',
    'The elves are on a biscuit break anyway.',
    'Take your time. The tree is not going anywhere.'
  ];

  function resume() {
    if (state !== 'paused') return;
    show(el.ovlPause, false);
    setState('playing');
    hudHints();
    idle = 0;
    startLoop();
    focusOn(canvas);
  }

  function restartLevel() {
    var L = lv;
    if (!L || L.demo) return;
    disarmRestart();
    cancelPointers();
    for (var i = 0; i < L.n; i++) { L.locked[i] = 0; L.wig[i] = 0; }
    setRotations(L, L.init, reduce);
    L.moves = 0; L.time = 0; L.hints = HINTS;
    shownSec = -1;
    hintFx.tile = -1;
    idle = 0;
    relight(false);
    hudAll();
    refreshNudge();
    packCur();
    writeSave();
    sfxDeal();
    say('Level restarted.');
  }

  function armRestart() {
    if (state !== 'playing') return;
    if (restartArmed) { restartLevel(); return; }
    if (lv.moves === 0) { restartLevel(); return; }
    el.btnRestart.classList.add('is-armed');
    setText(el.restartLabel, 'Sure?');
    el.btnRestart.setAttribute('aria-label', 'Tap again to restart the level');
    sfxUi();
    restartArmed = win.setTimeout(disarmRestart, 2600);
  }
  function disarmRestart() {
    if (restartArmed) { win.clearTimeout(restartArmed); restartArmed = 0; }
    el.btnRestart.classList.remove('is-armed');
    setText(el.restartLabel, 'Restart');
    el.btnRestart.setAttribute('aria-label', 'Restart level');
  }

  /* -------------------------------------------------------------- lighting */

  // Flood power out from the battery. Returns how many bulbs newly lit up
  // (negative when tiles only went dark).
  var lightInfo = { newBulbs: 0, lost: 0, where: -1 };

  // Marks every tile reachable from the battery through wires that meet.
  function flood(L) {
    var cols = L.cols, rows = L.rows, lit = L.lit, depth = L.depth, q = L.queue, mk = L.mask, head = 0, tail = 0, d;
    lit.fill(0);
    q[tail++] = L.src; lit[L.src] = 1; depth[L.src] = 0;
    while (head < tail) {
      var c = q[head++], m = mk[c], cx = c % cols, cy = (c / cols) | 0;
      for (d = 0; d < 4; d++) {
        if (!(m & (1 << d))) continue;
        var nx = cx + DX[d], ny = cy + DY[d];
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        var ni = ny * cols + nx;
        if (lit[ni] || !(mk[ni] & (1 << ((d + 2) & 3)))) continue;
        lit[ni] = 1; depth[ni] = depth[c] + 1; q[tail++] = ni;
      }
    }
    return tail;
  }

  function relight(initial) {
    var L = lv, n = L.n, lit = L.lit, prev = L.prev, depth = L.depth;
    var i, tail;
    if (initial) { cacheDirty = true; prev.fill(0); for (i = 0; i < n; i++) { L.on[i] = 0; L.glow[i] = 0; } }
    else prev.set(lit);
    tail = flood(L);
    L.litCount = tail;
    var minD = 32767, lost = 0, newBulbs = 0, bulbsLit = 0, far = -1, where = -1;
    for (i = 0; i < n; i++) {
      if (lit[i] && !prev[i]) { if (depth[i] < minD) minD = depth[i]; }
      else if (!lit[i] && prev[i]) lost++;
    }
    for (i = 0; i < n; i++) {
      if (lit[i] && L.isBulb[i]) bulbsLit++;
      if (lit[i] && !prev[i]) {
        if (reduce) L.delay[i] = initial ? 0 : 0.08;
        else L.delay[i] = initial ? 0.3 + depth[i] * 0.05 : 0.1 + (depth[i] - minD) * 0.034;
        if (L.isBulb[i]) { newBulbs++; if (depth[i] > far) { far = depth[i]; where = i; } }
      }
    }
    L.litBulbs = bulbsLit;
    lightInfo.newBulbs = newBulbs; lightInfo.lost = lost; lightInfo.where = where;
    return lightInfo;
  }

  function onLightUp(i) {
    var L = lv;
    if (!L.isBulb[i]) return;
    L.pop[i] = 1;
    var d = view.s * 0.13;
    burst(L.px[i] - L.sn[i] * d, L.py[i] + L.cs[i] * d, L.demo ? 2 : 5, L.color[i], view.s * 1.5, view.s * 0.09);
    if (!L.quiet && state === 'playing' && clock - audio.lastChime > 0.045) {
      audio.lastChime = clock;
      var k = 0;
      for (var j = 0; j < L.n; j++) if (L.isBulb[j] && L.on[j]) k++;
      sfxLight(k, L.bulbs);
    }
  }

  /* ----------------------------------------------------------------- moves */

  function turnTile(i, dir, viaKeys) {
    var L = lv;
    if (state !== 'playing' || !L || L.demo || i < 0 || i >= L.n) return false;
    idle = 0;
    if (L.locked[i]) {
      L.wig[i] = 1;
      sfxLocked();
      if (viaKeys) say('That wire is already right. It is pinned in place.');
      return false;
    }
    L.from[i] = L.ang[i];
    L.turn[i] += dir;
    L.at[i] = 0;
    L.rot[i] = ((L.turn[i] % 4) + 4) % 4;
    L.mask[i] = rotMask(BASE[L.type[i]], L.rot[i]);
    L.moves++;
    L.quiet = false;
    sfxTurn(dir);
    afterMove(viaKeys ? i : -1);
    return true;
  }

  function afterMove(describeTile) {
    var L = lv;
    var before = L.litBulbs;
    var info = relight(false);
    setText(el.moves, String(L.moves));
    if (L.litBulbs !== before) hudBulbs(L.litBulbs > before);
    if (info.newBulbs >= 2 && info.where >= 0) popText('+' + info.newBulbs, L.px[info.where], L.py[info.where] - view.s * 0.5);
    if (info.newBulbs > 0) nudge(1.5);
    else if (info.lost > 0 && L.litBulbs < before) sfxDim();
    if (coachStep === 0) { coachStep = 1; paintCoach(); }
    else if (coachStep === 1 && L.moves >= 4) { coachStep = -1; paintCoach(); }
    if (L.litCount === L.n) { solved(); return; }
    refreshNudge();
    packCur();
    writeSave();
    if (describeTile >= 0) say(describe(describeTile) + ' ' + L.litBulbs + ' of ' + L.bulbs + ' bulbs lit.');
  }

  function useHint() {
    var L = lv;
    if (state !== 'playing' || !L || L.hints <= 0) return;
    var i = firstWrong();
    if (i < 0) return;
    idle = 0;
    var d = shortest(L.type[i], L.rot[i], L.sol[i]);
    L.from[i] = L.ang[i];
    L.turn[i] += d;
    L.at[i] = 0;
    L.rot[i] = ((L.turn[i] % 4) + 4) % 4;
    L.mask[i] = rotMask(BASE[L.type[i]], L.rot[i]);
    L.locked[i] = 1;
    L.moves += Math.abs(d);
    L.hints--;
    L.quiet = false;
    hintFx.tile = i; hintFx.t = 1;
    cur = i;
    burst(L.px[i], L.py[i], 8, 6, view.s * 1.7, view.s * 0.1);
    sfxHint();
    hudHints();
    say('Hint: fixed the wire in row ' + (((i / L.cols) | 0) + 1) + ', column' + ' ' + ((i % L.cols) + 1) + '.');
    afterMove(-1);
  }

  var WIN_LINES = [
    ['All lit, by the scenic route.', 'Every bulb glowing. Twists were not rationed.'],
    ['Bright work. Just a few spare twists.', 'Glowing nicely. The elves counted the extras.'],
    ['Hardly a wasted twist. The elves took notes.', 'Spotless wiring. You have earned a cocoa.']
  ];

  function starsFor(moves, par) {
    if (moves <= par + Math.max(2, Math.ceil(par * 0.2))) return 3;
    if (moves <= par * 2 + 2) return 2;
    return 1;
  }

  function solved() {
    var L = lv;
    cancelPointers();
    disarmRestart();
    setState('over');
    show(el.coach, false);
    nudgeTile = -1;
    hover = -1;
    lastStars = starsFor(L.moves, L.par);
    var wasBest = best;
    if (L.level > best) { best = L.level; lsSet(KEY_BEST, best); }
    firstTime = false;
    if (save.reached < L.level + 1) save.reached = L.level + 1;
    if (!(save.stars[L.level] >= lastStars)) save.stars[L.level] = lastStars;
    save.cur = null;
    writeSave();
    selLevel = L.level + 1;
    // fill in the results sheet now; it slides in after the lights have danced
    var kids = el.winStars.children, i;
    for (i = 0; i < kids.length; i++) kids[i].classList.toggle('is-on', i < lastStars);
    el.winStars.setAttribute('aria-label', lastStars + ' of 3 stars');
    setText(el.winH, 'Level ' + L.level + ' is aglow!');
    var lines = WIN_LINES[lastStars - 1];
    var line = lines[(Math.random() * lines.length) | 0];
    if (lastStars < 3) line += ' Three stars at ' + (L.par + Math.max(2, Math.ceil(L.par * 0.2))) + ' moves or fewer.';
    setText(el.winLine, line);
    setText(el.winScore, 'level ' + L.level);
    setText(el.winBest, 'level ' + best);
    show(el.winNew, best > wasBest && wasBest > 0);
    setText(el.winMoves, String(L.moves));
    setText(el.winPar, String(L.par));
    setText(el.winTime, fmtTime(L.time));
    setText(el.time, fmtTime(L.time));
    cel.t = 0; cel.next = 0; cel.starDone = false; cel.sheetDone = false;
    var nb = L.bulbSeq.length;
    cel.iv = reduce ? 0 : clamp(1.25 / Math.max(1, nb), 0.045, 0.14);
    cel.starAt = (reduce ? 0.25 : 0.45) + nb * cel.iv + (reduce ? 0 : 0.22);
    cel.sheetAt = cel.starAt + (reduce ? 0.5 : 0.95);
    say('All ' + L.bulbs + ' bulbs lit! Level ' + L.level + ' complete in ' + L.moves + ' moves. ' + lastStars + ' of 3 stars.');
  }

  function runCelebration() {
    var L = lv;
    while (cel.next < L.bulbSeq.length && cel.t >= (reduce ? 0.25 : 0.45) + cel.next * cel.iv) {
      var i = L.bulbSeq[cel.next];
      L.pop[i] = 1;
      var d = view.s * 0.13;
      burst(L.px[i] - L.sn[i] * d, L.py[i] + L.cs[i] * d, 6, L.color[i], view.s * 2, view.s * 0.1);
      if (!reduce || cel.next % 4 === 0) sfxLight(cel.next + 1, L.bulbSeq.length);
      cel.next++;
    }
    if (!cel.starDone && cel.t >= cel.starAt) {
      cel.starDone = true;
      star.lit = true; star.pop = 1;
      burst(view.starX, view.starY, 26, 6, view.s * 3.4, view.s * 0.13);
      burst(view.starX, view.starY, 10, 5, view.s * 2, view.s * 0.09);
      nudge(4);
      sfxStar();
    }
    if (!cel.sheetDone && cel.t >= cel.sheetAt) {
      cel.sheetDone = true;
      show(el.ovlWin, true);
      if (makeRoom(false) && room.t >= 1) needLayout = true;
      focusOn(el.btnNext);
    }
  }

  function describe(i) {
    var L = lv, m = L.mask[i], names = ['up', 'right', 'down', 'left'], dirs = [], d;
    for (d = 0; d < 4; d++) if (m & (1 << d)) dirs.push(names[d]);
    var what = i === L.src ? 'Battery' : ['Bulb', 'Straight wire', 'Corner wire', 'Three-way wire'][L.type[i]];
    return 'Row ' + (((i / L.cols) | 0) + 1) + ', column ' + ((i % L.cols) + 1) + '. ' + what + ', wires ' + dirs.join(' and ') + '. ' +
      (L.lit[i] ? 'Lit.' : 'Dark.') + (L.locked[i] ? ' Pinned.' : '');
  }

  /* ----------------------------------------------------------------- input */

  var ptrs = [];   // {id, tile, x, y, timer, fired}
  function tileAt(x, y) {
    var L = lv, gx = Math.floor((x - view.x0) / view.s), gy = Math.floor((y - view.y0) / view.s);
    if (!L || gx < 0 || gy < 0 || gx >= L.cols || gy >= L.rows) return -1;
    return gy * L.cols + gx;
  }
  function findPtr(id) { for (var i = 0; i < ptrs.length; i++) if (ptrs[i].id === id) return i; return -1; }
  function dropPtr(k) {
    var p = ptrs[k];
    if (p.timer) win.clearTimeout(p.timer);
    if (lv && p.tile >= 0 && p.tile < lv.n && lv.held[p.tile] > 0) lv.held[p.tile]--;
    ptrs.splice(k, 1);
  }
  function cancelPointers() { while (ptrs.length) dropPtr(ptrs.length - 1); }

  function localXY(e, out) {
    var r = canvas.getBoundingClientRect();
    out.x = e.clientX - r.left; out.y = e.clientY - r.top;
  }
  var pt = { x: 0, y: 0 };

  function onDown(e) {
    audioWake();
    if (state !== 'playing') return;
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 2) return;
    localXY(e, pt);
    var i = tileAt(pt.x, pt.y);
    kbd = false;
    if (i < 0) return;
    e.preventDefault();
    cur = i;
    if (e.pointerType === 'mouse' && (e.button === 2 || e.ctrlKey)) { turnTile(i, -1, false); return; }
    if (ptrs.length >= 4 || findPtr(e.pointerId) >= 0) return;
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* fine */ }
    var p = { id: e.pointerId, tile: i, x: pt.x, y: pt.y, timer: 0, fired: false, shift: !!e.shiftKey };
    lv.held[i]++;
    p.timer = win.setTimeout(function () {
      p.timer = 0;
      if (state !== 'playing' || findPtr(p.id) < 0) return;
      p.fired = true;
      if (turnTile(p.tile, -1, false)) { try { if (navigator.vibrate) navigator.vibrate(12); } catch (err) { /* no haptics */ } }
    }, LONG_MS);
    ptrs.push(p);
  }
  function onMove(e) {
    if (e.pointerType === 'mouse') {
      localXY(e, pt);
      hover = state === 'playing' ? tileAt(pt.x, pt.y) : -1;
    }
    var k = findPtr(e.pointerId);
    if (k < 0) return;
    var p = ptrs[k];
    localXY(e, pt);
    var slop = Math.max(14, view.s * 0.45);
    if (Math.abs(pt.x - p.x) > slop || Math.abs(pt.y - p.y) > slop) dropPtr(k);   // slid away: no turn
  }
  function onUp(e) {
    var k = findPtr(e.pointerId);
    if (k < 0) return;
    var p = ptrs[k], tile = p.tile, fired = p.fired, shift = p.shift || !!e.shiftKey;
    dropPtr(k);
    if (!fired) turnTile(tile, shift ? -1 : 1, false);
  }
  function onCancel(e) {
    var k = findPtr(e.pointerId);
    if (k >= 0) dropPtr(k);
  }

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
    bindTouch('touchend', onUp); bindTouch('touchcancel', onCancel);
  }
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onCancel);
  canvas.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') hover = -1; });
  stage.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  // Belt and braces for browsers that ignore touch-action: no scroll, pinch,
  // double-tap zoom or text loupe on the play surface.
  function stopTouch(e) { if (e.cancelable) e.preventDefault(); }
  stage.addEventListener('touchstart', stopTouch, { passive: false });
  stage.addEventListener('touchmove', stopTouch, { passive: false });
  stage.addEventListener('touchend', stopTouch, { passive: false });
  main.addEventListener('gesturestart', stopTouch, { passive: false });
  main.addEventListener('dblclick', function (e) { e.preventDefault(); });
  main.addEventListener('selectstart', function (e) { e.preventDefault(); });

  function moveCursor(dx, dy) {
    var L = lv, x = cur % L.cols, y = (cur / L.cols) | 0;
    x = clamp(x + dx, 0, L.cols - 1); y = clamp(y + dy, 0, L.rows - 1);
    cur = y * L.cols + x;
    kbd = true;
    idle = 0;
    if (doc.activeElement !== canvas) focusOn(canvas);
    say(describe(cur));
  }

  doc.addEventListener('keydown', function (e) {
    audioWake();
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    var k = e.key, t = e.target, tag = t && t.tagName;
    var onControl = tag === 'BUTTON' || tag === 'A' || tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA';
    var lower = k && k.length === 1 ? k.toLowerCase() : k;
    if (e.repeat && (lower === 'm' || lower === 'p' || k === 'Escape')) return;
    if (lower === 'm') { setMuted(!muted); e.preventDefault(); return; }
    if (state === 'playing') {
      if (k === 'ArrowLeft' || lower === 'a') { moveCursor(-1, 0); e.preventDefault(); }
      else if (k === 'ArrowRight' || lower === 'd') { moveCursor(1, 0); e.preventDefault(); }
      else if (k === 'ArrowUp' || lower === 'w') { moveCursor(0, -1); e.preventDefault(); }
      else if (k === 'ArrowDown' || lower === 's') { moveCursor(0, 1); e.preventDefault(); }
      else if (k === ' ' || k === 'Spacebar' || k === 'Enter') {
        if (onControl) return;                      // let the focused button do its job
        e.preventDefault();
        if (e.repeat) return;
        kbd = true;
        turnTile(cur, e.shiftKey ? -1 : 1, true);
      }
      else if (lower === 'z' || k === 'Backspace') { e.preventDefault(); if (!e.repeat) { kbd = true; turnTile(cur, -1, true); } }
      else if (lower === 'x') { e.preventDefault(); if (!e.repeat) { kbd = true; turnTile(cur, 1, true); } }
      else if (lower === 'h') { if (!e.repeat) useHint(); }
      else if (lower === 'r') { if (!e.repeat) armRestart(); }
      else if (lower === 'p' || k === 'Escape') { e.preventDefault(); pause(); }
    } else if (state === 'paused') {
      if (lower === 'p' || k === 'Escape') { e.preventDefault(); resume(); }
    } else if (state === 'title') {
      if ((k === 'Enter' || k === ' ' || k === 'Spacebar') && !onControl) { e.preventDefault(); play(); }
      else if (k === 'ArrowLeft' && !el.step.hidden) { stepLevel(-1); e.preventDefault(); }
      else if (k === 'ArrowRight' && !el.step.hidden) { stepLevel(1); e.preventDefault(); }
    } else if (state === 'over') {
      if ((k === 'Enter' || lower === 'n') && !onControl && cel.sheetDone) { e.preventDefault(); nextLevel(); }
    }
  });

  function stepLevel(d) {
    var n = clamp(selLevel + d, 1, save.reached);
    if (n === selLevel) return;
    selLevel = n;
    sfxUi();
    refreshTitle();
  }
  function nextLevel() {
    if (state !== 'over' || !lv) return;
    var n = lv.level + 1;
    begin(makeLevel(n, chooseDims(n)));
  }
  function playAgain() {
    if (state !== 'over' || !lv) return;
    var n = lv.level;
    begin(makeLevel(n, chooseDims(n)));
  }

  function on(node, fn) { if (node) node.addEventListener('click', function (e) { audioWake(); fn(e); }); }
  on(el.btnPlay, function () { play(); });
  on(el.btnLvDown, function () { stepLevel(-1); });
  on(el.btnLvUp, function () { stepLevel(1); });
  on(el.btnPause, function () { sfxUi(); pause(); });
  on(el.btnResume, function () { sfxUi(); resume(); });
  on(el.btnPauseRestart, function () { if (state !== 'paused') return; resume(); restartLevel(); });
  on(el.btnQuit, function () { if (state !== 'paused') return; sfxUi(); packCur(); writeSave(); selLevel = lv.level; showTitle(); focusOn(el.btnPlay); });
  // A pointer press leaves focus on the button, where the next Space would press
  // it again (and burn a second hint). Hand the keyboard back to the board.
  // Keyboard and switch users (detail 0) keep their place.
  function backToBoard(e) { if (e && e.detail > 0 && state === 'playing') focusOn(canvas); }
  on(el.btnHint, function (e) { useHint(); backToBoard(e); });
  on(el.btnRestart, function (e) { armRestart(); backToBoard(e); });
  on(el.btnNext, function () { nextLevel(); });
  on(el.btnAgain, function () { playAgain(); });
  (function () {
    for (var i = 0; i < soundBtns.length; i++) on(soundBtns[i], function (e) { setMuted(!muted); backToBoard(e); });
  })();

  doc.addEventListener('pointerdown', audioWake, true);
  doc.addEventListener('touchend', audioWake, true);

  /* ------------------------------------------------------------------ loop */

  var rafId = 0, running = false, lastT = 0, needLayout = false;

  function startLoop() {
    if (running || doc.hidden || state === 'paused') return;
    running = true;
    lastT = 0;
    rafId = win.requestAnimationFrame(frame);
  }
  function stopLoop() {
    running = false;
    if (rafId) win.cancelAnimationFrame(rafId);
    rafId = 0;
  }
  function frame(t) {
    if (!running) return;
    rafId = win.requestAnimationFrame(frame);
    var raw = lastT ? (t - lastT) / 1000 : 0.016;
    lastT = t;
    if (raw < 0) raw = 0;
    var dt = raw > 0.05 ? 0.05 : raw;
    if (room.t < 1) {
      room.t = Math.min(1, room.t + dt / 0.36);
      var e = easeOutCubic(room.t);
      room.l = room.fl + (room.tl - room.fl) * e;
      room.r = room.fr + (room.tr - room.fr) * e;
      room.b = room.fb + (room.tb - room.fb) * e;
      needLayout = true;
    }
    if (needLayout) { needLayout = false; layout(); }
    update(dt, raw > 1 ? 1 : raw);
    draw();
  }

  function update(dt, real) {
    var L = lv;
    if (!L) return;
    clock += dt;
    var n = L.n, i, a, g, sc, u, w, moving = 0;
    var turnT = reduce ? 0.1 : TURN_T;

    if (state === 'playing') {
      L.time += real;
      idle += dt;
      var sec = L.time | 0;
      if (sec !== shownSec) { shownSec = sec; setText(el.time, fmtTime(L.time)); }
      if (nudgeTile < 0 && idle > 7 && L.level <= 2 && best < 2) refreshNudge();
    } else if (state === 'over') {
      cel.t += dt;
      runCelebration();
    }
    if (L.introT < 5) {
      L.introT += dt;
      if (L.introT > 1.6) L.quiet = false;
    }
    var introOn = !reduce && L.introT < 1.2 && !L.demo;

    for (i = 0; i < n; i++) {
      a = L.at[i];
      if (a < 1) {
        a += dt / turnT;
        if (a >= 0.999) { a = 1; L.turn[i] = L.rot[i]; L.ang[i] = L.rot[i]; }
        else L.ang[i] = L.from[i] + (L.turn[i] - L.from[i]) * (reduce ? easeOutCubic(a) : easeOutBack(a));
        L.at[i] = a;
      }
      g = (L.held[i] ? 1 : 0) - L.press[i];
      if (g !== 0) L.press[i] = Math.abs(g) < 0.02 ? (L.held[i] ? 1 : 0) : L.press[i] + g * Math.min(1, dt * 24);
      if (L.wig[i] > 0) { w = L.wig[i] - dt / 0.34; L.wig[i] = w < 0 ? 0 : w; }
      if (L.pop[i] > 0) { w = L.pop[i] - dt / 0.36; L.pop[i] = w < 0 ? 0 : w; }
      if (L.lit[i]) {
        if (L.delay[i] > 0) L.delay[i] -= dt;
        else {
          if (!L.on[i]) { L.on[i] = 1; onLightUp(i); }
          g = L.glow[i] + dt / 0.14; L.glow[i] = g > 1 ? 1 : g;
        }
      } else {
        L.on[i] = 0;
        g = L.glow[i] - dt / 0.1; L.glow[i] = g < 0 ? 0 : g;
      }
      u = L.ang[i];
      if (L.wig[i] > 0) u += Math.sin(L.wig[i] * 18.85) * 0.08 * L.wig[i];
      u *= HALF_PI;
      L.cs[i] = Math.cos(u); L.sn[i] = Math.sin(u);
      sc = 1 - 0.07 * L.press[i];
      if (a < 1 && !reduce) sc -= 0.08 * Math.sin(Math.PI * a);
      if (introOn) {
        u = (L.introT - L.intro[i]) / 0.24;
        if (u < 1) sc *= u <= 0 ? 0 : easeOutBack(u);
      }
      L.sc[i] = sc;
      // still, or moving? (still tiles are served from the cached layer)
      g = L.glow[i];
      u = (a < 1 || sc !== 1 || L.pop[i] > 0 || L.wig[i] > 0 || (g > 0 && g < 1)) ? 1 : 0;
      if (u !== L.dyn[i]) { L.dyn[i] = u; cacheDirty = true; }
      moving += u;
    }
    dynCount = moving;

    // the star on top
    g = star.lit ? 1 : 0;
    if (star.glow !== g) star.glow = clamp(star.glow + (g > star.glow ? dt / 0.35 : -dt / 0.2), 0, 1);
    if (star.pop > 0) star.pop = Math.max(0, star.pop - dt / 0.6);

    // the battery blinks now and then
    if (blink.t > 0) blink.t -= dt;
    else { blink.wait -= dt; if (blink.wait <= 0) { blink.t = 0.13; blink.wait = 2.4 + Math.random() * 3.2; } }

    if (hintFx.tile >= 0) { hintFx.t -= dt / 0.9; if (hintFx.t <= 0) hintFx.tile = -1; }

    for (i = 0; i < MAXP; i++) {
      if (P.life[i] <= 0) continue;
      P.life[i] -= dt;
      P.x[i] += P.vx[i] * dt; P.y[i] += P.vy[i] * dt;
      P.vy[i] += 70 * dt;
      P.vx[i] *= 1 - 1.6 * dt; P.vy[i] *= 1 - 1.6 * dt;
    }
    for (i = 0; i < MAXT; i++) if (pops[i].t > 0) pops[i].t -= dt / 1.0;

    if (!reduce) {
      if (!F.ready) seedFlakes();
      for (i = 0; i < MAXF; i++) {
        F.y[i] += F.v[i] * dt;
        if (F.y[i] > 1.03) { F.y[i] = -0.03; F.x[i] = Math.random(); }
      }
    }

    if (shake.t > 0) {
      shake.t -= dt / 0.28;
      if (shake.t <= 0) { shake.t = 0; canvas.style.transform = ''; shake.on = false; }
      else {
        var m = shake.mag * shake.t;
        canvas.style.transform = 'translate3d(' + (Math.sin(clock * 71) * m).toFixed(1) + 'px,' + (Math.cos(clock * 83) * m).toFixed(1) + 'px,0)';
        shake.on = true;
      }
    }
  }

  /* --------------------------------------------------------------- drawing */

  function wirePath(c, type, h, bend) {
    c.beginPath();
    if (type === T_END) { c.moveTo(0, -h); c.lineTo(0, -h * 0.5); }
    else if (type === T_STRAIGHT) { c.moveTo(0, -h); c.lineTo(0, h); }
    else if (type === T_CORNER) { c.moveTo(0, -h); c.arcTo(0, 0, h, 0, bend); c.lineTo(h, 0); }
    else { c.moveTo(-h, 0); c.lineTo(h, 0); c.moveTo(0, 0); c.lineTo(0, -h); }
  }
  function nubPath(c, type, h, r) {
    c.beginPath();
    c.moveTo(r, -h); c.arc(0, -h, r, 0, TAU);
    if (type === T_STRAIGHT) { c.moveTo(r, h); c.arc(0, h, r, 0, TAU); }
    else if (type === T_CORNER) { c.moveTo(h + r, 0); c.arc(h, 0, r, 0, TAU); }
    else if (type === T_TEE) {
      c.moveTo(h + r, 0); c.arc(h, 0, r, 0, TAU);
      c.moveTo(-h + r, 0); c.arc(-h, 0, r, 0, TAU);
      c.moveTo(r * 1.1, 0); c.arc(0, 0, r * 1.1, 0, TAU);
    }
  }
  function bulbPath(c) {
    c.beginPath();
    c.moveTo(-0.085, -0.13);
    c.bezierCurveTo(-0.275, 0, -0.175, 0.29, 0, 0.36);
    c.bezierCurveTo(0.175, 0.29, 0.275, 0, 0.085, -0.13);
    c.closePath();
  }

  var STAR_X = [], STAR_Y = [];
  (function () {
    for (var k = 0; k < 10; k++) {
      var r = k % 2 === 0 ? 1 : 0.5, a = -HALF_PI + k * Math.PI / 5;
      STAR_X.push(Math.cos(a) * r); STAR_Y.push(Math.sin(a) * r);
    }
  })();
  function starPath(c) {
    c.beginPath();
    c.moveTo(STAR_X[0], STAR_Y[0]);
    for (var k = 1; k < 10; k++) c.lineTo(STAR_X[k], STAR_Y[k]);
    c.closePath();
  }

  function tileT(c, i, L, dpr) {
    var k = L.sc[i] * dpr;
    c.setTransform(L.cs[i] * k, L.sn[i] * k, -L.sn[i] * k, L.cs[i] * k, L.px[i] * dpr, L.py[i] * dpr);
  }

  // Draws the wires and bulbs of every tile whose "moving" flag equals dyn.
  function drawTiles(c, dyn) {
    var L = lv, n = L.n, dpr = view.dpr, s = view.s, h = s / 2, i, g, t, k;
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';
    c.lineCap = 'butt';
    c.lineJoin = 'round';

    // 1: warm bloom under live wires (two soft layers)
    c.strokeStyle = COL_GOLD;
    for (i = 0; i < n; i++) {
      g = L.glow[i];
      if (L.dyn[i] !== dyn || g < 0.02 || L.sc[i] < 0.03) continue;
      tileT(c, i, L, dpr);
      wirePath(c, L.type[i], h, view.bend);
      c.globalAlpha = g * 0.07;
      c.lineWidth = view.wc * 3.3;
      c.stroke();
      c.globalAlpha = g * 0.1;
      c.lineWidth = view.wc * 2.2;
      c.stroke();
    }
    c.globalAlpha = 1;

    // 2: dark outlines, so wires read against tree and sky
    c.lineWidth = view.wo;
    for (i = 0; i < n; i++) {
      if (L.dyn[i] !== dyn || L.sc[i] < 0.03) continue;
      tileT(c, i, L, dpr);
      g = L.glow[i];
      t = L.type[i];
      c.strokeStyle = COL_OUT; c.fillStyle = COL_OUT;
      wirePath(c, t, h, view.bend);
      c.stroke();
      if (g > 0.02) { c.globalAlpha = g; c.strokeStyle = COL_GOLD_OUT; c.stroke(); c.globalAlpha = 1; }
      nubPath(c, t, h, view.nub + view.ol);
      c.fill();
      if (g > 0.02) { c.globalAlpha = g; c.fillStyle = COL_GOLD_OUT; c.fill(); c.globalAlpha = 1; }
    }

    // 3: the wire itself, green when dead, gold when live
    for (i = 0; i < n; i++) {
      if (L.dyn[i] !== dyn || L.sc[i] < 0.03) continue;
      tileT(c, i, L, dpr);
      g = L.glow[i];
      t = L.type[i];
      wirePath(c, t, h, view.bend);
      c.lineWidth = view.wc;
      if (g < 0.98) { c.strokeStyle = COL_WIRE; c.stroke(); }
      if (g > 0.02) { c.globalAlpha = g; c.strokeStyle = COL_GOLD; c.stroke(); c.globalAlpha = 1; }
      // a thin highlight along the wire
      c.lineWidth = Math.max(1, view.wc * 0.26);
      c.globalAlpha = 0.5;
      c.strokeStyle = g > 0.5 ? '#fff3c4' : COL_WIRE_HI;
      c.stroke();
      c.globalAlpha = 1;
      nubPath(c, t, h, view.nub);
      if (g < 0.98) { c.fillStyle = COL_WIRE; c.fill(); }
      if (g > 0.02) { c.globalAlpha = g; c.fillStyle = COL_GOLD; c.fill(); c.globalAlpha = 1; }
    }

    // 4: bulbs
    for (i = 0; i < n; i++) {
      if (L.dyn[i] !== dyn || !L.isBulb[i] || L.sc[i] < 0.03) continue;
      g = L.glow[i];
      k = L.sc[i] * dpr * s;
      var bump = L.pop[i] > 0 ? Math.sin((1 - L.pop[i]) * Math.PI) * (reduce ? 0.08 : 0.26) : 0;
      c.setTransform(L.cs[i] * k, L.sn[i] * k, -L.sn[i] * k, L.cs[i] * k, L.px[i] * dpr, L.py[i] * dpr);
      // socket
      c.fillStyle = COL_OUT;
      rr(c, -0.128, -0.33, 0.256, 0.23, 0.045); c.fill();
      c.fillStyle = COL_SOCKET;
      rr(c, -0.094, -0.3, 0.188, 0.17, 0.03); c.fill();
      c.fillStyle = 'rgba(74,44,26,0.55)';
      c.fillRect(-0.094, -0.235, 0.188, 0.03);
      // glass
      if (bump > 0) {
        var kb = k * (1 + bump);
        c.setTransform(L.cs[i] * kb, L.sn[i] * kb, -L.sn[i] * kb, L.cs[i] * kb, (L.px[i] + L.sn[i] * 0.13 * s * bump) * dpr, (L.py[i] - L.cs[i] * 0.13 * s * bump) * dpr);
      }
      bulbPath(c);
      c.lineWidth = 0.075;
      c.strokeStyle = COL_OUT;
      c.stroke();
      c.fillStyle = COL_GLASS;
      c.fill();
      c.globalAlpha = 0.24 + 0.76 * g;
      c.fillStyle = BULB[L.color[i]];
      c.fill();
      c.globalAlpha = 0.22 + 0.45 * g;
      c.fillStyle = '#ffffff';
      c.beginPath();
      c.ellipse(-0.075, 0.05, 0.034, 0.07, 0.5, 0, TAU);
      c.fill();
      c.globalAlpha = 1;
    }
  }

  function rebuildCache() {
    cacheDirty = false;
    if (!fgCtx || !lv) return;
    fgCtx.setTransform(1, 0, 0, 1, 0, 0);
    fgCtx.clearRect(0, 0, fg.width, fg.height);
    drawTiles(fgCtx, 0);
  }

  function draw() {
    var c = ctx, L = lv, dpr = view.dpr;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';
    if (!L) { c.fillStyle = '#0a1626'; c.fillRect(0, 0, canvas.width, canvas.height); return; }
    c.drawImage(bg, 0, 0);

    var n = L.n, s = view.s, h = s / 2, i, g, t, k;
    var festive = state === 'over' || state === 'title';

    // gentle snowfall behind the wiring
    if (!reduce && F.ready) {
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.fillStyle = 'rgba(240,246,252,0.5)';
      c.beginPath();
      for (i = 0; i < MAXF; i++) {
        var fx = F.x[i] * view.w + Math.sin(clock * 0.7 + F.ph[i]) * 9, fy = F.y[i] * view.h;
        c.moveTo(fx + F.r[i], fy);
        c.arc(fx, fy, F.r[i], 0, TAU);
      }
      c.fill();
    }

    drawStar(c, dpr);

    // hover and pressed plates (mouse)
    if (hover >= 0 && hover < n && state === 'playing' && !kbd) {
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.fillStyle = 'rgba(185,199,216,0.1)';
      rr(c, L.px[hover] - h + 2, L.py[hover] - h + 2, s - 4, s - 4, s * 0.17);
      c.fill();
    }
    // pinned tiles (set by a hint) wear a gold rim
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.lineWidth = 2;
    c.strokeStyle = 'rgba(242,193,78,0.75)';
    for (i = 0; i < n; i++) {
      if (!L.locked[i]) continue;
      rr(c, L.px[i] - h + 2.5, L.py[i] - h + 2.5, s - 5, s - 5, s * 0.16);
      c.stroke();
    }

    // wiring: tiles at rest come from a cached layer, moving ones are drawn live
    if (cacheDirty) rebuildCache();
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.drawImage(fg, 0, 0);
    if (dynCount > 0) drawTiles(c, 1);
    drawBattery(c, L, dpr, s);

    // 5: glows, added on top like light
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalCompositeOperation = 'lighter';
    var gs = view.glow, bd = s * 0.13;
    for (i = 0; i < n; i++) {
      g = L.glow[i];
      if (g < 0.02 || !L.isBulb[i]) continue;
      var tw = festive
        ? 0.62 + 0.38 * Math.sin(clock * 3.1 - ((i / L.cols) | 0) * 0.7 + (i % L.cols) * 0.45)
        : 0.84 + 0.16 * Math.sin(clock * 2.1 + L.phase[i]);
      if (reduce) tw = 0.9;
      var grow = 1 + (L.pop[i] > 0 ? Math.sin((1 - L.pop[i]) * Math.PI) * 0.5 : 0);
      var sz = gs * grow * L.sc[i];
      c.globalAlpha = g * tw;
      c.drawImage(glowSprites[L.color[i]], (L.px[i] - L.sn[i] * bd) * dpr - sz / 2, (L.py[i] + L.cs[i] * bd) * dpr - sz / 2, sz, sz);
    }
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';

    // rings: hint, coach nudge, keyboard cursor
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (hintFx.tile >= 0 && hintFx.tile < n) {
      var ht = 1 - hintFx.t;
      c.globalAlpha = hintFx.t;
      c.lineWidth = 3;
      c.strokeStyle = COL_GOLD;
      c.beginPath();
      c.arc(L.px[hintFx.tile], L.py[hintFx.tile], h * (0.7 + ht * 0.9), 0, TAU);
      c.stroke();
      c.globalAlpha = 1;
    }
    if (nudgeTile >= 0 && nudgeTile < n && state === 'playing') {
      var np = reduce ? 0.5 : (clock * 1.1) % 1;
      c.lineWidth = 3;
      c.strokeStyle = '#f8f5ee';
      c.globalAlpha = 0.9;
      rr(c, L.px[nudgeTile] - h + 2, L.py[nudgeTile] - h + 2, s - 4, s - 4, s * 0.17);
      c.stroke();
      c.globalAlpha = (1 - np) * 0.8;
      c.beginPath();
      c.arc(L.px[nudgeTile], L.py[nudgeTile], h * (0.35 + np * 0.75), 0, TAU);
      c.stroke();
      c.globalAlpha = 1;
    }
    if (kbd && state === 'playing' && cur >= 0 && cur < n) {
      var pulse = reduce ? 0 : Math.sin(clock * 5) * 1.2;
      c.lineWidth = 3;
      c.strokeStyle = COL_OUT;
      rr(c, L.px[cur] - h - 1.5 - pulse, L.py[cur] - h - 1.5 - pulse, s + 3 + 2 * pulse, s + 3 + 2 * pulse, s * 0.2);
      c.stroke();
      c.strokeStyle = '#ffffff';
      rr(c, L.px[cur] - h + 1 - pulse, L.py[cur] - h + 1 - pulse, s - 2 + 2 * pulse, s - 2 + 2 * pulse, s * 0.18);
      c.stroke();
    }

    // sparkles
    for (i = 0; i < MAXP; i++) {
      if (P.life[i] <= 0) continue;
      var f = P.life[i] / P.max[i], z = P.size[i] * (0.35 + 0.65 * f), x = P.x[i], y = P.y[i], zi = z * 0.3;
      c.globalAlpha = f < 0.5 ? f * 2 : 1;
      c.fillStyle = SPARK[P.col[i]];
      c.beginPath();
      c.moveTo(x, y - z);
      c.lineTo(x + zi, y - zi); c.lineTo(x + z, y);
      c.lineTo(x + zi, y + zi); c.lineTo(x, y + z);
      c.lineTo(x - zi, y + zi); c.lineTo(x - z, y);
      c.lineTo(x - zi, y - zi);
      c.closePath();
      c.fill();
    }
    c.globalAlpha = 1;

    // score pop-ups
    var any = false;
    for (i = 0; i < MAXT; i++) {
      var p = pops[i];
      if (p.t <= 0) continue;
      if (!any) { any = true; c.font = view.font; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round'; }
      var rise = (1 - p.t), py = p.y - rise * s * 0.7;
      c.globalAlpha = p.t < 0.3 ? p.t / 0.3 : 1;
      c.lineWidth = 5;
      c.strokeStyle = COL_OUT;
      c.strokeText(p.txt, p.x, py);
      c.fillStyle = '#ffe08a';
      c.fillText(p.txt, p.x, py);
    }
    c.globalAlpha = 1;
  }

  function drawStar(c, dpr) {
    var R = view.starR, x = view.starX, y = view.starY, g = star.glow;
    var pop = star.pop > 0 ? Math.sin((1 - star.pop) * Math.PI) * 0.35 : 0;
    var breathe = (g > 0 && !reduce) ? Math.sin(clock * 2.4) * 0.04 : 0;
    var k = R * dpr * (1 + pop + breathe);
    if (g > 0.01 && goldGlow) {
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalCompositeOperation = 'lighter';
      var sz = R * 6.5 * dpr * (1 + pop);
      c.globalAlpha = g * (reduce ? 0.85 : 0.75 + 0.25 * Math.sin(clock * 2.4));
      c.drawImage(goldGlow, x * dpr - sz / 2, y * dpr - sz / 2, sz, sz);
      c.globalCompositeOperation = 'source-over';
      // slow turning rays
      c.globalAlpha = g * 0.55;
      c.strokeStyle = '#ffe9a8';
      c.lineCap = 'round';
      var a0 = reduce ? 0.4 : clock * 0.35, q;
      c.setTransform(dpr, 0, 0, dpr, x * dpr, y * dpr);
      c.lineWidth = Math.max(1.5, R * 0.1);
      c.beginPath();
      for (q = 0; q < 8; q++) {
        var a = a0 + q * Math.PI / 4, r1 = R * 1.35, r2 = R * (q % 2 ? 1.75 : 2.15);
        c.moveTo(Math.cos(a) * r1, Math.sin(a) * r1);
        c.lineTo(Math.cos(a) * r2, Math.sin(a) * r2);
      }
      c.stroke();
      c.globalAlpha = 1;
    }
    c.setTransform(k, 0, 0, k, x * dpr, y * dpr);
    c.lineJoin = 'round';
    starPath(c);
    c.lineWidth = 0.42;
    c.strokeStyle = COL_OUT;
    c.stroke();
    c.lineWidth = 0.24;
    c.strokeStyle = '#55617c'; c.fillStyle = '#39445e';
    c.stroke(); c.fill();
    if (g > 0.01) {
      c.globalAlpha = g;
      c.strokeStyle = '#f6cc5c'; c.fillStyle = '#ffd96a';
      c.stroke(); c.fill();
      c.globalAlpha = 1;
    }
    // a sleepy face that wakes up when the tree is lit
    c.lineCap = 'round';
    c.lineWidth = 0.075;
    c.strokeStyle = g > 0.5 ? '#6b4208' : '#141c2c';
    c.fillStyle = c.strokeStyle;
    if (g > 0.5) {
      c.beginPath(); c.arc(-0.2, 0, 0.065, 0, TAU); c.fill();
      c.beginPath(); c.arc(0.2, 0, 0.065, 0, TAU); c.fill();
      c.beginPath(); c.arc(0, 0.1, 0.17, 0.12 * Math.PI, 0.88 * Math.PI); c.stroke();
    } else {
      c.beginPath(); c.arc(-0.2, -0.02, 0.075, 0.1 * Math.PI, 0.9 * Math.PI); c.stroke();
      c.beginPath(); c.arc(0.2, -0.02, 0.075, 0.1 * Math.PI, 0.9 * Math.PI); c.stroke();
      c.beginPath(); c.moveTo(-0.06, 0.24); c.lineTo(0.06, 0.24); c.stroke();
    }
    c.lineCap = 'butt';
  }

  function drawBattery(c, L, dpr, s) {
    var i = L.src;
    if (L.sc[i] < 0.03) return;
    var happy = state === 'over' || L.demo;
    var bob = (happy && !reduce) ? Math.abs(Math.sin(clock * 5)) * 0.05 : 0;
    var x = L.px[i] * dpr, y = (L.py[i] - bob * s) * dpr, k = s * dpr * L.sc[i];
    if (goldGlow) {
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalCompositeOperation = 'lighter';
      c.globalAlpha = reduce ? 0.5 : 0.45 + 0.12 * Math.sin(clock * 3);
      var sz = view.glow * 0.82;
      c.drawImage(goldGlow, x - sz / 2, y - sz / 2, sz, sz);
      c.globalCompositeOperation = 'source-over';
      c.globalAlpha = 1;
    }
    c.setTransform(k, 0, 0, k, x, y);
    // terminal
    c.fillStyle = '#3d0813';
    rr(c, -0.095, -0.335, 0.19, 0.12, 0.035); c.fill();
    c.fillStyle = '#c9962a';
    rr(c, -0.06, -0.305, 0.12, 0.08, 0.022); c.fill();
    // body
    c.fillStyle = '#3d0813';
    rr(c, -0.25, -0.255, 0.5, 0.555, 0.105); c.fill();
    c.fillStyle = '#d0233f';
    rr(c, -0.215, -0.22, 0.43, 0.485, 0.08); c.fill();
    // gold cap band
    c.fillStyle = '#f2c14e';
    c.beginPath();
    c.moveTo(-0.215, -0.085);
    c.lineTo(-0.215, -0.14);
    c.arcTo(-0.215, -0.22, -0.135, -0.22, 0.08);
    c.lineTo(0.135, -0.22);
    c.arcTo(0.215, -0.22, 0.215, -0.14, 0.08);
    c.lineTo(0.215, -0.085);
    c.closePath();
    c.fill();
    c.fillStyle = '#c9962a';
    c.fillRect(-0.215, -0.1, 0.43, 0.022);
    // shine
    c.fillStyle = 'rgba(255,255,255,0.24)';
    rr(c, -0.175, -0.04, 0.04, 0.22, 0.02); c.fill();
    // face
    c.fillStyle = '#3a0812';
    c.strokeStyle = '#3a0812';
    c.lineCap = 'round';
    c.lineWidth = 0.036;
    if (happy) {
      c.beginPath(); c.arc(-0.085, 0.065, 0.042, Math.PI * 1.1, Math.PI * 1.9); c.stroke();
      c.beginPath(); c.arc(0.085, 0.065, 0.042, Math.PI * 1.1, Math.PI * 1.9); c.stroke();
    } else if (blink.t > 0) {
      c.beginPath(); c.moveTo(-0.12, 0.05); c.lineTo(-0.05, 0.05); c.moveTo(0.05, 0.05); c.lineTo(0.12, 0.05); c.stroke();
    } else {
      c.beginPath(); c.arc(-0.085, 0.05, 0.036, 0, TAU); c.fill();
      c.beginPath(); c.arc(0.085, 0.05, 0.036, 0, TAU); c.fill();
    }
    c.beginPath(); c.arc(0, 0.1, 0.085, 0.14 * Math.PI, 0.86 * Math.PI); c.stroke();
    c.fillStyle = 'rgba(255,190,170,0.5)';
    c.beginPath(); c.arc(-0.15, 0.125, 0.03, 0, TAU); c.fill();
    c.beginPath(); c.arc(0.15, 0.125, 0.03, 0, TAU); c.fill();
    c.lineCap = 'butt';
  }

  /* ------------------------------------------------------ resize, lifecycle */

  function fitViewport() {
    try {
      if (!(win.CSS && CSS.supports && CSS.supports('height', '100dvh'))) doc.body.style.height = win.innerHeight + 'px';
      // If the site header ever floats over the page, step out from under it.
      var hd = doc.querySelector('header[data-lodge-header]');
      main.style.marginTop = '';
      if (hd) {
        var hr = hd.getBoundingClientRect(), mr = main.getBoundingClientRect();
        if (hr.height > 0 && mr.top < hr.bottom - 1) main.style.marginTop = Math.ceil(hr.bottom - mr.top) + 'px';
      }
    } catch (e) { /* layout still works without this */ }
  }

  function onResize() {
    fitViewport();
    cancelPointers();
    if (running) needLayout = true;
    else { layout(); draw(); }
  }
  win.addEventListener('resize', onResize);
  win.addEventListener('orientationchange', function () { win.setTimeout(onResize, 120); });
  if (win.visualViewport && win.visualViewport.addEventListener) win.visualViewport.addEventListener('resize', onResize);
  if (win.ResizeObserver) {
    try {
      new ResizeObserver(function () {
        if (Math.abs((stage.clientWidth || 0) - view.w) < 1 && Math.abs((stage.clientHeight || 0) - view.h) < 1) return;
        if (running) needLayout = true; else { layout(); draw(); }
      }).observe(stage);
    } catch (e) { /* window resize still covers it */ }
  }

  doc.addEventListener('visibilitychange', function () {
    if (doc.hidden) {
      if (state === 'playing') pause();
      stopLoop();
      cancelPointers();
    } else if (state !== 'paused') startLoop();
    else { layout(); draw(); }
  });
  win.addEventListener('pagehide', function () {
    if (state === 'playing' || state === 'paused') { packCur(); writeSave(); }
  });
  win.addEventListener('storage', function (e) {
    if (e && e.key === KEY_MUTED) { muted = e.newValue === '1'; paintSound(); }
  });

  function readFont() {
    try {
      var f = win.getComputedStyle(doc.documentElement).getPropertyValue('--font-display');
      if (f && f.trim()) fontDisplay = f.trim();
    } catch (e) { /* keep the fallback stack */ }
  }

  try {
    var mq = win.matchMedia('(prefers-reduced-motion: reduce)');
    reduce = mq.matches;
    var onMq = function () { reduce = mq.matches; };
    if (mq.addEventListener) mq.addEventListener('change', onMq);
    else if (mq.addListener) mq.addListener(onMq);
  } catch (e) { reduce = false; }

  /* ------------------------------------------------------------------ boot */

  loadAll();
  paintSound();
  readFont();
  fitViewport();
  showTitle();
  if (doc.fonts && doc.fonts.ready && doc.fonts.ready.then) {
    doc.fonts.ready.then(function () {
      readFont();
      fitViewport();
      if (running) needLayout = true; else { layout(); draw(); }
    }).catch(function () { /* fallback font is fine */ });
  }
  win.addEventListener('load', function () { fitViewport(); if (running) needLayout = true; else { layout(); draw(); } });

  /* ------------------------------------------------------------ test hooks */

  win.__game = {
    state: function () { return state; },
    score: function () { return lv && !lv.demo ? lv.level : selLevel; },
    level: function () { return lv && !lv.demo ? lv.level : selLevel; },
    best: function () { return best; },
    // Extra helpers for automated play-tests.
    peek: function () {
      var L = lv, r = canvas.getBoundingClientRect(), tiles = [], i;
      if (!L) return null;
      for (i = 0; i < L.n; i++) {
        tiles.push({
          i: i, x: r.left + L.px[i], y: r.top + L.py[i], type: L.type[i], rot: L.rot[i], lit: !!L.lit[i], locked: !!L.locked[i],
          need: shortest(L.type[i], L.rot[i], L.sol[i]), visual: L.ang[i]
        });
      }
      return { level: L.level, cols: L.cols, rows: L.rows, tile: view.s, moves: L.moves, par: L.par, time: L.time, hints: L.hints,
        bulbs: L.bulbs, litBulbs: L.litBulbs, src: L.src, cur: cur, demo: L.demo, stars: lastStars, sheet: cel.sheetDone, running: running, tiles: tiles };
    },
    solve: function () {
      var L = lv, i, d;
      if (state !== 'playing' || !L) return false;
      for (i = 0; i < L.n; i++) {
        d = shortest(L.type[i], L.rot[i], L.sol[i]);
        if (!d) continue;
        L.from[i] = L.ang[i]; L.turn[i] += d; L.at[i] = 0;
        L.rot[i] = ((L.turn[i] % 4) + 4) % 4;
        L.mask[i] = rotMask(BASE[L.type[i]], L.rot[i]);
        L.moves += Math.abs(d);
      }
      afterMove(-1);
      return state === 'over';
    }
  };
})();
