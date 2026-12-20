/*
 * Wrap Rush - a North Pole Lodge workshop game (games/wrap-rush/game.js)
 *
 * Gifts ride a conveyor belt toward a chute. Each gift carries a tag (colour and
 * symbol); send it to the sack with the same tag before it reaches the end.
 * Hand-written vanilla JavaScript: no libraries, no network, no build step.
 *
 * Test hooks: window.__game = { state(), score(), peek() }
 */
(function () {
  'use strict';

  var SLUG = 'wrap-rush';
  var KEY_BEST = 'npl.best.' + SLUG;
  var KEY_MUTED = 'npl.muted';
  var TAU = Math.PI * 2;
  var win = window;
  var doc = document;
  var root = doc.documentElement;

  function $(id) { return doc.getElementById(id); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function easeOut(t) { return 1 - (1 - t) * (1 - t); }
  function easeInOut(t) { return t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) * (2 - 2 * t) / 2; }
  function easeBack(t) { var k = t - 1; return 1 + 2.70158 * k * k * k + 1.70158 * k * k; }
  function lsGet(k) { try { return win.localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { win.localStorage.setItem(k, String(v)); } catch (e) { /* private browsing */ } }

  var stage = $('stage');
  var canvas = $('game');
  if (!stage || !canvas || !canvas.getContext) { return; }
  var ctx = canvas.getContext('2d', { alpha: false }) || canvas.getContext('2d');
  if (!ctx) { return; }

  var hud = $('hud');
  var probe = $('probe');
  var header = doc.querySelector('[data-lodge-header]');
  var elScore = $('score'), elWave = $('wave'), elStreak = $('streak'), elStrikes = $('strikes');
  var elLives = elStrikes ? elStrikes.querySelectorAll('.wr-life') : [];
  var btnMute = $('mute'), btnPause = $('pause'), btnPlay = $('play'), btnAgain = $('again');
  var btnResume = $('resume'), btnRestart = $('restart');
  var elBanner = $('banner'), elBannerT = $('banner-t'), elBannerS = $('banner-s');
  var ovTitle = $('ov-title'), ovPause = $('ov-pause'), ovOver = $('ov-over');
  var elBest = $('best'), elBestLine = $('best-line'), elKeysHint = $('keys-hint');
  var elOverScore = $('over-score'), elOverBest = $('over-best'), elOverNew = $('over-new');
  var elOverStats = $('over-stats'), elOverQuip = $('over-quip'), elOverH = $('over-h');
  var elLive = $('live');

  /* The shared theme is optional: without it, style.css supplies the basics. */
  try {
    if (!win.getComputedStyle(root).getPropertyValue('--night').trim()) { root.classList.add('no-theme'); }
  } catch (e) { root.classList.add('no-theme'); }

  function mq(q) { try { return win.matchMedia ? win.matchMedia(q) : null; } catch (e) { return null; } }
  function onMq(m, fn) {
    if (!m) { return; }
    try {
      if (m.addEventListener) { m.addEventListener('change', fn); } else if (m.addListener) { m.addListener(fn); }
    } catch (e) { /* ignore */ }
  }
  var mqMotion = mq('(prefers-reduced-motion: reduce)');
  var reduced = !!(mqMotion && mqMotion.matches);
  var mqKeys = mq('(hover: hover) and (pointer: fine)');
  var showKeys = !!(mqKeys && mqKeys.matches);

  /* ------------------------------------------------------------------ fonts */

  var FONT_DISPLAY = '"Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif';
  var FONT_BODY = 'system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif';
  var fontBig = '700 24px serif', fontSmall = '700 18px serif', fontNum = '800 18px sans-serif', fontNumBig = '800 22px sans-serif';
  var scratch = doc.createElement('canvas').getContext('2d');

  function usable(family, fallback) {
    try {
      scratch.font = '10px serif';
      scratch.font = '20px ' + family;
      return scratch.font.indexOf('20px') !== -1 ? family : fallback;
    } catch (e) { return fallback; }
  }

  function readFonts() {
    try {
      var cs = win.getComputedStyle(root);
      var d = cs.getPropertyValue('--font-display').trim();
      var b = cs.getPropertyValue('--font-body').trim();
      if (d) { FONT_DISPLAY = usable(d, FONT_DISPLAY); }
      if (b) { FONT_BODY = usable(b, FONT_BODY); }
    } catch (e) { /* keep defaults */ }
    FONT_DISPLAY = usable(FONT_DISPLAY, 'Georgia, serif');
    FONT_BODY = usable(FONT_BODY, 'sans-serif');
  }

  /* -------------------------------------------------------------- gift types */

  var TYPES = [
    { id: 'star', label: 'red star', wrap: '#c9233f', dark: '#8f1329', light: '#e9596f', ink: '#b81a35', ribbon: '#f2c14e', ribbonDark: '#c9962a', pc: 2 },
    { id: 'tree', label: 'green tree', wrap: '#2a9d6f', dark: '#136a4c', light: '#57c495', ink: '#0f5a41', ribbon: '#f8f5ee', ribbonDark: '#c9c3b4', pc: 3 },
    { id: 'bell', label: 'gold bell', wrap: '#f2c14e', dark: '#c9962a', light: '#ffe08f', ink: '#a8730f', ribbon: '#c41e3a', ribbonDark: '#8f1329', pc: 1 },
    { id: 'flake', label: 'blue snowflake', wrap: '#7cc8ee', dark: '#3f8fc4', light: '#b9e5f9', ink: '#1f6fa8', ribbon: '#f8f5ee', ribbonDark: '#c3d3df', pc: 4 }
  ];
  var MYSTERY = { wrap: '#b98a5a', dark: '#8a6038', light: '#d2a878', ink: '#6b4424', ribbon: '#4a2c1a', ribbonDark: '#2e1a0e' };
  var SHAPES = [{ w: 1.0, h: 0.86 }, { w: 0.84, h: 1.0 }, { w: 1.16, h: 0.74 }];
  var PCOL = ['#f8f5ee', '#f2c14e', '#e9596f', '#57c495', '#7cc8ee', '#f08a3c', '#ff7d8f'];
  var POPCOL = ['#f8f5ee', '#f2c14e', '#ff97a5', '#8fe3bd'];

  /* ------------------------------------------------------------------ waves */

  var WAVES = [
    null,
    { sacks: 2, n: 6, T: 7.6, gap: 2.2, fragile: 0, mystery: 0, swapStart: false, swapMid: false },
    { sacks: 3, n: 8, T: 7.0, gap: 2.0, fragile: 0, mystery: 0, swapStart: false, swapMid: false },
    { sacks: 3, n: 9, T: 6.4, gap: 1.8, fragile: 0.25, mystery: 0, swapStart: false, swapMid: false },
    { sacks: 4, n: 10, T: 6.0, gap: 1.65, fragile: 0.2, mystery: 0, swapStart: false, swapMid: false },
    { sacks: 4, n: 12, T: 5.5, gap: 1.5, fragile: 0.2, mystery: 0, swapStart: true, swapMid: true },
    { sacks: 4, n: 12, T: 5.1, gap: 1.38, fragile: 0.2, mystery: 0.16, swapStart: false, swapMid: false }
  ];
  var cfg = { sacks: 2, n: 6, T: 7.6, gap: 2.2, fragile: 0, mystery: 0, swapStart: false, swapMid: false };

  function loadWave(w) {
    var src = w < WAVES.length ? WAVES[w] : null;
    if (src) {
      cfg.sacks = src.sacks; cfg.n = src.n; cfg.T = src.T; cfg.gap = src.gap;
      cfg.fragile = src.fragile; cfg.mystery = src.mystery; cfg.swapStart = src.swapStart; cfg.swapMid = src.swapMid;
    } else {
      var k = w - 6;
      cfg.sacks = 4;
      cfg.n = Math.min(22, 12 + 2 * k);
      cfg.T = Math.max(3.1, 5.1 - 0.4 * k);
      cfg.gap = Math.max(0.78, 1.38 - 0.12 * k);
      cfg.fragile = 0.22; cfg.mystery = 0.15; cfg.swapStart = true; cfg.swapMid = true;
    }
  }

  /* ------------------------------------------------------------------ state */

  var ST_BELT = 1, ST_HELD = 2, ST_RETURN = 3, ST_FLY = 4, ST_REJECT = 5, ST_FALL = 6;
  var MAX_GIFTS = 16, MAX_PARTS = 170, MAX_POPS = 10, MAX_DRAGS = 5, MAX_BULBS = 40;
  var RUSH_GAP = 0.32;      /* an empty belt calls the next gift almost at once */
  var SWAP_TIME = 0.85;

  var state = 'title';      /* title | playing | paused | over */
  var score = 0, best = 0, strikes = 0, streak = 0, bestStreak = 0, sorted = 0;
  var wave = 0, phase = 'idle', phaseT = 0, spawnLeft = 0, spawnTimer = 0, waveSpawned = 0, waveClean = true;
  var beltT = 7.6, gapT = 2.2, beltHold = 0, beltMoving = false, beltVis = 0, beltOffset = 0;
  var ending = 0, overIdle = 0, time = 0, bannerT = 0, demoTimer = 0;
  var seenFragile = false, seenMystery = false, seenSwap = false;
  var forceType = -1, forceFragile = 0, forceMystery = 0, lastType = -1, sameRun = 0;
  var nSacks = 0, front = null, onBelt = 0, chuteFlash = 0, shakeT = 0, shaking = false;
  var hudScore = -1, hudStreak = -1, hudStrikes = -1, hudWave = -1;
  var muted = lsGet(KEY_MUTED) === '1';
  var giftSeq = 0;

  var i;
  var gifts = [];
  for (i = 0; i < MAX_GIFTS; i++) {
    gifts.push({
      on: false, id: 0, type: 0, shape: 0, p: 0, st: 0, x: 0, y: 0, hx: 0, hy: 0, fx: 0, fy: 0,
      t: 0, dur: 0, sack: null, ok: false, fragile: false, wrapped: false, mystery: false, revealed: true,
      sel: false, squash: 0, wob: 0, rot: 0, scale: 1, alpha: 1, vx: 0, vy: 0, quick: false, lucky: false,
      seed: 0, spin: 0
    });
  }
  var sacks = [];
  for (i = 0; i < 4; i++) {
    sacks.push({ on: false, type: i, slot: i, x: 0, y: 0, fx: 0, fy: 0, swapT: -1, arc: 0.28, bulge: 0, shake: 0, appear: 1, sentAt: -9 });
  }
  var slots = [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }];
  var parts = [];
  for (i = 0; i < MAX_PARTS; i++) {
    parts.push({ on: false, kind: 0, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 3, c: 0, rot: 0, vr: 0, grav: 0 });
  }
  var pops = [];
  for (i = 0; i < MAX_POPS; i++) {
    pops.push({ on: false, text: '', tail: '', x: 0, y: 0, t: 0, dur: 1, c: 0, big: false, w1: 0, w2: 0 });
  }
  var drags = [];
  for (i = 0; i < MAX_DRAGS; i++) {
    drags.push({ id: -1, gift: null, mode: 0, sx: 0, sy: 0, lx: 0, ly: 0, lt: 0, t0: 0, vx: 0, vy: 0, ox: 0, oy: 0, moved: 0, touch: false });
  }
  var bulbs = [];
  for (i = 0; i < MAX_BULBS; i++) { bulbs.push({ x: 0, y: 0, c: 0, ph: 0, sp: 1 }); }
  var nBulbs = 0;
  var partCursor = 0, popCursor = 0;
  var elf = { mood: 0, t: 0, blink: 2 };
  var order = [0, 1, 2, 3];

  /* ----------------------------------------------------------------- layout */

  var L = {
    W: 0, H: 0, dpr: 1, vertical: true, u: 56, hudH: 52,
    beltW: 84, innerW: 64, railW: 10, x0: 0, y0: 0, x1: 0, y1: 0, gx0: 0, gy0: 0, len: 300, dirx: 0, diry: 1,
    sw: 96, sh: 96, sm: 8, hoodW: 100, hoodLen: 70, hoodTail: 16, hoodBack: 36, chuteLen: 50, period: 28, chx: 0, chy: 0,
    elfX: 0, elfY: 0, elfH: 120, elfW: 108, elfCrop: 0, dropR: 56, hitR: 40
  };
  var stageX = 0, stageY = 0, lastTop = -1, layoutRaf = 0, fontsDirty = true;
  var bg = doc.createElement('canvas');
  var bgX = bg.getContext('2d');
  var SPR = { u: 0, dpr: 0, gs: 0, gift: [], mystery: [], tape: [], bubble: [], tap: null, sack: [], key: [], elf: [], glow: [], red: null, hood: null, strip: null, keyVertical: null };
  var VSLOT = [0, 1, 2, 3];   /* left, right, down, up -> slot (belt runs down the screen) */
  var HSLOT = [3, 2, 1, 0];   /* left, right, down, up -> slot (belt runs across) */
  var VARROW = [0, 1, 2, 3];  /* slot -> arrow drawn on its key cap: 0 left, 1 right, 2 down, 3 up */
  var HARROW = [3, 2, 1, 0];

  function measureTop() {
    var hb = 0;
    try {
      if (header) {
        var hr = header.getBoundingClientRect();
        if (hr.height > 0 && hr.bottom > 0) { hb = hr.bottom; }
      }
    } catch (e) { hb = 0; }
    hb = Math.round(Math.min(hb, (win.innerHeight || 600) * 0.3));
    if (hb !== lastTop) {
      lastTop = hb;
      stage.style.setProperty('--wr-top', hb + 'px');
    }
    /* Browsers without dvh units: size the stage to the visible window. */
    try {
      if (!(win.CSS && CSS.supports && CSS.supports('height', '100dvh'))) {
        stage.style.height = Math.max(200, (win.innerHeight || 600) - hb) + 'px';
      }
    } catch (e2) { /* keep the CSS height */ }
  }

  function doLayout() {
    measureTop();
    var r = stage.getBoundingClientRect();
    var W = Math.max(240, Math.round(r.width)), H = Math.max(200, Math.round(r.height));
    var moved = (r.left !== stageX || r.top !== stageY);
    stageX = r.left; stageY = r.top;
    var dpr = clamp(win.devicePixelRatio || 1, 1, 2);
    var sT = 0, sR = 0, sB = 0, sL = 0;
    try {
      var cs = win.getComputedStyle(probe);
      sT = parseFloat(cs.paddingTop) || 0; sR = parseFloat(cs.paddingRight) || 0;
      sB = parseFloat(cs.paddingBottom) || 0; sL = parseFloat(cs.paddingLeft) || 0;
    } catch (e) { /* no insets */ }
    stage.style.setProperty('--wr-safe-top', Math.max(0, sT - r.top) + 'px');
    var hudH = (hud && hud.offsetHeight) || 52;

    var sizeChanged = (W !== L.W || H !== L.H || dpr !== L.dpr);
    var hudChanged = (hudH !== L.hudH);
    L.W = W; L.H = H; L.dpr = dpr; L.hudH = hudH;
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
    }

    var left = sL + 6, right = W - sR - 6, bottom = H - sB - 8;
    var aw = right - left, u, top, ah, total, off;
    var vertical = H >= W;
    L.vertical = vertical;

    if (vertical) {
      top = hudH + 4;
      ah = bottom - top;
      u = clamp(Math.min(aw / 6.3, ah / 9.3), 34, 88);
      u = Math.round(u * 2) / 2;
      L.u = u;
      L.sw = u * 1.72; L.sh = u * 1.72;
      L.beltW = u * 1.5;
      L.chuteLen = u * 0.95;
      var cx = (left + right) / 2;
      var R = Math.min(aw / 2 - L.sw / 2, u * 3.1);
      total = Math.min(ah, u * 10.6 + L.chuteLen + u * 0.3 + L.sh);
      off = top + (ah - total) / 2;
      L.x0 = cx; L.y0 = off + u * 0.66;
      L.x1 = cx; L.y1 = off + total - L.sh - u * 0.3 - L.chuteLen;
      L.dirx = 0; L.diry = 1;
      slots[0].x = cx - R; slots[0].y = L.y1 - u * 0.3;
      slots[1].x = cx + R; slots[1].y = L.y1 - u * 0.3;
      slots[2].x = cx; slots[2].y = off + total - L.sh / 2;
      slots[3].x = cx + R; slots[3].y = slots[1].y - L.sh - u * 0.75;
      L.elfH = u * 2.3; L.elfCrop = 0;
      L.elfX = cx - R; L.elfY = slots[0].y - L.sh / 2 - u * 0.5;
    } else {
      top = (aw > 560 ? hudH * 0.45 : hudH) + 4;
      ah = bottom - top;
      u = clamp(Math.min(ah / 5.3, aw / 10.6), 34, 92);
      u = Math.round(u * 2) / 2;
      L.u = u;
      L.sw = u * 1.72; L.sh = u * 1.6;
      L.beltW = u * 1.5;
      L.chuteLen = u * 0.95;
      var cy = (top + bottom) / 2;
      total = Math.min(aw, u * 9.6 + L.chuteLen + u * 0.3 + L.sw);
      off = left + (aw - total) / 2;
      L.x0 = off + u * 0.66; L.y0 = cy;
      L.x1 = off + total - L.sw - u * 0.3 - L.chuteLen; L.y1 = cy;
      L.dirx = 1; L.diry = 0;
      var lat = L.beltW / 2 + u * 0.14 + L.sh / 2;
      slots[0].x = L.x1 - u * 0.35; slots[0].y = cy - lat;
      slots[1].x = L.x1 - u * 0.35; slots[1].y = cy + lat;
      slots[2].x = off + total - L.sw / 2; slots[2].y = cy;
      slots[3].x = slots[1].x - L.sw - u * 0.7; slots[3].y = cy + lat;
      /* The foreman stands behind the belt, so his boots are out of sight. */
      var room = (cy - L.beltW / 2) - (hudH + 2);
      L.elfCrop = 0.2;
      L.elfH = clamp(room / (1 - L.elfCrop), u * 1.4, u * 2.4);
      L.elfX = slots[3].x; L.elfY = cy - L.beltW / 2 + u * 0.06;
    }

    L.len = Math.sqrt((L.x1 - L.x0) * (L.x1 - L.x0) + (L.y1 - L.y0) * (L.y1 - L.y0));
    L.railW = u * 0.15;
    L.innerW = L.beltW - L.railW * 2;
    L.hoodW = L.beltW + u * 0.44; L.hoodLen = u * 1.26; L.hoodTail = u * 0.3; L.hoodBack = u * 0.64;
    L.gx0 = L.x0; L.gy0 = L.y0;
    L.chx = L.x1 + L.dirx * (u * 0.24 + L.chuteLen * 0.46); L.chy = L.y1 + L.diry * (u * 0.24 + L.chuteLen * 0.46);
    L.period = u * 0.5;
    L.sm = u * 0.16;
    L.elfW = L.elfH * 100 / 112;
    L.dropR = Math.max(L.sw * 0.6, 44);
    L.hitR = Math.max(u * 0.74, 30);

    /* The banner sits over the belt, clear of the sacks. */
    var bx = vertical ? L.x0 : L.x0 + L.len * 0.42;
    var by = vertical ? L.y0 + L.len * 0.36 : L.y0;
    stage.style.setProperty('--wr-bx', Math.round(bx) + 'px');
    stage.style.setProperty('--wr-by', Math.round(by) + 'px');

    var px = clamp(Math.round(u * 0.46), 20, 38);
    fontBig = '700 ' + px + 'px ' + FONT_DISPLAY;
    fontSmall = '700 ' + clamp(Math.round(u * 0.4), 18, 32) + 'px ' + FONT_DISPLAY;
    /* bare numbers ("+20") use the body face: the display face has old-style digits */
    fontNum = '800 ' + clamp(Math.round(u * 0.38), 18, 30) + 'px ' + FONT_BODY;
    fontNumBig = '800 ' + Math.round(px * 0.86) + 'px ' + FONT_BODY;

    if (SPR.u !== u || SPR.dpr !== dpr || SPR.vert !== vertical || fontsDirty) { buildSprites(); }
    if (sizeChanged || fontsDirty || SPR.keyVertical !== vertical) { buildKeys(); }
    buildBeltSprites();
    paintBackground();
    fontsDirty = false;

    /* A font swap or a repeated resize event with nothing moved leaves the game alone. */
    if (!sizeChanged && !moved && !hudChanged) { return; }
    for (var k = 0; k < 4; k++) {
      var s = sacks[k];
      s.swapT = -1;
      s.x = slots[s.slot].x; s.y = slots[s.slot].y;
    }
    cancelDrags();
    /* Gifts parked on the belt take their new place at once (also when paused). */
    for (k = 0; k < MAX_GIFTS; k++) {
      var g = gifts[k];
      if (g.on && (g.st === ST_BELT || g.st === ST_RETURN)) {
        g.st = ST_BELT;
        g.x = L.gx0 + (L.x1 - L.gx0) * g.p; g.y = L.gy0 + (L.y1 - L.gy0) * g.p;
      }
    }
  }

  function scheduleLayout() {
    if (layoutRaf) { return; }
    layoutRaf = win.requestAnimationFrame(function () {
      layoutRaf = 0;
      doLayout();
      if (!running) { render(); }
    });
  }

  /* ---------------------------------------------------------------- drawing */

  function mk(w, h) {
    var c = doc.createElement('canvas');
    c.width = Math.max(1, Math.ceil(w * L.dpr));
    c.height = Math.max(1, Math.ceil(h * L.dpr));
    var x = c.getContext('2d');
    x.setTransform(L.dpr, 0, 0, L.dpr, 0, 0);
    c.cx = x;
    return c;
  }

  function rr(c, x, y, w, h, r) {
    if (r > w / 2) { r = w / 2; }
    if (r > h / 2) { r = h / 2; }
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  function dot(c, x, y, r) { c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); }

  function tri(c, cx, top, half, base) {
    c.beginPath(); c.moveTo(cx, top); c.lineTo(cx + half, base); c.lineTo(cx - half, base); c.closePath();
    c.fill(); c.lineWidth = half * 0.22; c.stroke();
  }

  /* The four tag symbols: star, tree, bell, snowflake. */
  function paintSymbol(c, t, cx, cy, r, col) {
    var k, a;
    c.fillStyle = col; c.strokeStyle = col; c.lineJoin = 'round'; c.lineCap = 'round';
    if (t === 0) {
      var R = r * 0.9;
      c.beginPath();
      for (k = 0; k < 10; k++) {
        a = -Math.PI / 2 + k * Math.PI / 5;
        var q = (k % 2 === 0) ? R : R * 0.46;
        if (k === 0) { c.moveTo(cx + Math.cos(a) * q, cy + Math.sin(a) * q); } else { c.lineTo(cx + Math.cos(a) * q, cy + Math.sin(a) * q); }
      }
      c.closePath(); c.fill(); c.lineWidth = r * 0.17; c.stroke();
    } else if (t === 1) {
      tri(c, cx, cy - r * 0.98, r * 0.48, cy - r * 0.36);
      tri(c, cx, cy - r * 0.64, r * 0.66, cy + r * 0.12);
      tri(c, cx, cy - r * 0.26, r * 0.84, cy + r * 0.58);
      c.fillRect(cx - r * 0.15, cy + r * 0.58, r * 0.3, r * 0.4);
    } else if (t === 2) {
      c.beginPath();
      c.moveTo(cx - r * 0.86, cy + r * 0.44);
      c.quadraticCurveTo(cx - r * 0.5, cy + r * 0.26, cx - r * 0.5, cy - r * 0.16);
      c.bezierCurveTo(cx - r * 0.5, cy - r * 0.98, cx + r * 0.5, cy - r * 0.98, cx + r * 0.5, cy - r * 0.16);
      c.quadraticCurveTo(cx + r * 0.5, cy + r * 0.26, cx + r * 0.86, cy + r * 0.44);
      c.closePath(); c.fill(); c.lineWidth = r * 0.14; c.stroke();
      dot(c, cx, cy - r * 0.86, r * 0.15);
      dot(c, cx, cy + r * 0.72, r * 0.2);
    } else {
      c.lineWidth = r * 0.18;
      c.beginPath();
      for (k = 0; k < 6; k++) {
        a = -Math.PI / 2 + k * Math.PI / 3;
        var ca = Math.cos(a), sa = Math.sin(a);
        c.moveTo(cx, cy); c.lineTo(cx + ca * r, cy + sa * r);
        var bx = cx + ca * r * 0.56, by = cy + sa * r * 0.56;
        c.moveTo(bx, by); c.lineTo(bx + Math.cos(a + 0.9) * r * 0.34, by + Math.sin(a + 0.9) * r * 0.34);
        c.moveTo(bx, by); c.lineTo(bx + Math.cos(a - 0.9) * r * 0.34, by + Math.sin(a - 0.9) * r * 0.34);
      }
      c.stroke();
    }
  }

  function paintQuestion(c, cx, cy, r, col) {
    c.strokeStyle = col; c.fillStyle = col; c.lineCap = 'round'; c.lineJoin = 'round';
    c.lineWidth = r * 0.26;
    c.beginPath();
    c.arc(cx, cy - r * 0.3, r * 0.36, Math.PI, TAU + Math.PI * 0.42, false);
    c.lineTo(cx, cy + r * 0.24);
    c.stroke();
    dot(c, cx, cy + r * 0.66, r * 0.16);
  }

  /* The cream tag that gifts and sacks share: match these to sort. */
  function paintEmblem(c, t, cx, cy, r, stitched) {
    var T = t < 0 ? MYSTERY : TYPES[t];
    c.fillStyle = '#fbf8f1';
    dot(c, cx, cy, r);
    c.strokeStyle = T.dark; c.lineWidth = Math.max(1, r * 0.1);
    if (stitched) { c.setLineDash([r * 0.26, r * 0.2]); }
    c.beginPath(); c.arc(cx, cy, r * (stitched ? 0.86 : 0.95), 0, TAU); c.stroke();
    c.setLineDash([]);
    if (t < 0) { paintQuestion(c, cx, cy, r * 0.66, T.ink); } else { paintSymbol(c, t, cx, cy, r * (stitched ? 0.58 : 0.64), T.ink); }
  }

  function giftBox(u, S, shape) {
    var sh = SHAPES[shape], bw = u * sh.w, bh = u * sh.h;
    var base = S / 2 + bh / 2 + u * 0.08;
    return { bw: bw, bh: bh, cx: S / 2, base: base, x0: S / 2 - bw / 2, y0: base - bh, lid: u * 0.24 };
  }

  function paintGift(c, S, u, t, shape) {
    var T = t < 0 ? MYSTERY : TYPES[t];
    var b = giftBox(u, S, shape), k, x, y;
    var x0 = b.x0, y0 = b.y0, bw = b.bw, bh = b.bh, cx = b.cx, lid = b.lid, rw = u * 0.2;
    c.lineJoin = 'round'; c.lineCap = 'round';
    /* soft shadow on the belt */
    c.fillStyle = 'rgba(3,8,16,.34)';
    c.beginPath(); c.ellipse(cx, b.base + u * 0.01, bw * 0.6, u * 0.13, 0, 0, TAU); c.fill();
    /* box */
    c.save();
    rr(c, x0, y0 + lid * 0.4, bw, bh - lid * 0.4, u * 0.1);
    c.fillStyle = T.wrap; c.fill();
    c.clip();
    c.fillStyle = T.light; c.globalAlpha = 0.4;
    if (t < 0) {
      for (k = 0; k < 7; k++) { c.fillRect(x0, y0 + lid + k * u * 0.13, bw, u * 0.025); }
    } else if (t === 0 || t === 2) {
      for (y = 0; y < 6; y++) {
        for (x = 0; x < 7; x++) { dot(c, x0 + u * 0.1 + x * u * 0.22 + (y % 2) * u * 0.11, y0 + lid + u * 0.1 + y * u * 0.19, u * 0.036); }
      }
    } else {
      c.lineWidth = u * 0.06; c.strokeStyle = T.light;
      for (k = -6; k < 10; k++) {
        c.beginPath();
        if (t === 1) { c.moveTo(x0 + k * u * 0.24, y0 + bh); c.lineTo(x0 + k * u * 0.24 + bh, y0); }
        else { c.moveTo(x0 + k * u * 0.24, y0); c.lineTo(x0 + k * u * 0.24 + bh, y0 + bh); }
        c.stroke();
      }
    }
    c.globalAlpha = 1;
    c.fillStyle = 'rgba(0,0,0,.13)';
    c.fillRect(x0 + bw * 0.74, y0, bw * 0.26, bh);
    c.fillRect(x0, y0 + bh - u * 0.07, bw, u * 0.07);
    c.restore();
    /* ribbon */
    c.fillStyle = T.ribbon; c.fillRect(cx - rw / 2, y0 + lid * 0.5, rw, bh - lid * 0.5);
    c.fillStyle = T.ribbonDark; c.fillRect(cx + rw * 0.22, y0 + lid * 0.5, rw * 0.28, bh - lid * 0.5);
    /* lid */
    rr(c, x0 - u * 0.055, y0, bw + u * 0.11, lid, u * 0.07);
    c.fillStyle = T.light; c.fill();
    c.fillStyle = T.ribbon; c.fillRect(cx - rw / 2, y0, rw, lid);
    c.fillStyle = T.ribbonDark; c.fillRect(cx + rw * 0.22, y0, rw * 0.28, lid);
    c.fillStyle = 'rgba(0,0,0,.2)'; c.fillRect(x0, y0 + lid, bw, u * 0.035);
    /* crisp outline */
    c.strokeStyle = 'rgba(5,12,22,.6)'; c.lineWidth = Math.max(1, u * 0.028);
    rr(c, x0, y0 + lid, bw, bh - lid, u * 0.1); c.stroke();
    rr(c, x0 - u * 0.055, y0, bw + u * 0.11, lid, u * 0.07); c.stroke();
    /* bow */
    c.fillStyle = T.ribbon; c.strokeStyle = T.ribbonDark; c.lineWidth = Math.max(1, u * 0.03);
    for (k = -1; k <= 1; k += 2) {
      c.beginPath();
      c.moveTo(cx, y0 + u * 0.02);
      c.bezierCurveTo(cx + k * u * 0.1, y0 - u * 0.3, cx + k * u * 0.48, y0 - u * 0.27, cx + k * u * 0.37, y0 - u * 0.04);
      c.bezierCurveTo(cx + k * u * 0.3, y0 + u * 0.06, cx + k * u * 0.1, y0 + u * 0.04, cx, y0 + u * 0.02);
      c.closePath(); c.fill(); c.stroke();
    }
    rr(c, cx - u * 0.085, y0 - u * 0.1, u * 0.17, u * 0.16, u * 0.05); c.fill(); c.stroke();
    /* tag */
    var er = Math.min(u * 0.3, (bh - lid) * 0.5 + u * 0.03);
    paintEmblem(c, t, cx, y0 + lid + (bh - lid) * 0.52, er, false);
  }

  /* Red-and-cream tape for a fragile gift that still needs its bubble wrap. */
  function paintTape(c, S, u, shape) {
    var b = giftBox(u, S, shape), k;
    c.save();
    rr(c, b.x0, b.base - u * 0.2, b.bw, u * 0.2, u * 0.08); c.clip();
    c.fillStyle = '#fbf8f1'; c.fillRect(b.x0, b.base - u * 0.2, b.bw, u * 0.2);
    c.fillStyle = '#c41e3a';
    for (k = -2; k < 14; k++) {
      c.beginPath();
      c.moveTo(b.x0 + k * u * 0.2, b.base);
      c.lineTo(b.x0 + k * u * 0.2 + u * 0.1, b.base);
      c.lineTo(b.x0 + k * u * 0.2 + u * 0.3, b.base - u * 0.2);
      c.lineTo(b.x0 + k * u * 0.2 + u * 0.2, b.base - u * 0.2);
      c.closePath(); c.fill();
    }
    c.restore();
    c.strokeStyle = 'rgba(5,12,22,.6)'; c.lineWidth = Math.max(1, u * 0.028);
    rr(c, b.x0, b.base - u * 0.2, b.bw, u * 0.2, u * 0.08); c.stroke();
  }

  function paintBubble(c, S, u, shape) {
    var b = giftBox(u, S, shape), x, y;
    var x0 = b.x0 - u * 0.1, y0 = b.y0 - u * 0.06, w = b.bw + u * 0.2, h = b.bh + u * 0.12;
    var ecx = b.cx, ecy = b.y0 + b.lid + (b.bh - b.lid) * 0.52, er = Math.min(u * 0.3, (b.bh - b.lid) * 0.5 + u * 0.03) + u * 0.05;
    rr(c, x0, y0, w, h, u * 0.16);
    c.fillStyle = 'rgba(214,236,250,.36)'; c.fill();
    c.strokeStyle = 'rgba(255,255,255,.85)'; c.lineWidth = Math.max(1.2, u * 0.035); c.stroke();
    c.save(); rr(c, x0, y0, w, h, u * 0.16); c.clip();
    var step = u * 0.17, row = 0;
    for (y = y0 + step * 0.6; y < y0 + h; y += step, row++) {
      for (x = x0 + step * 0.6 + (row % 2) * step * 0.5; x < x0 + w; x += step) {
        var dx = x - ecx, dy = y - ecy;
        if (dx * dx + dy * dy < er * er) { continue; }
        c.fillStyle = 'rgba(255,255,255,.22)'; dot(c, x, y, u * 0.062);
        c.strokeStyle = 'rgba(255,255,255,.7)'; c.lineWidth = Math.max(0.8, u * 0.018);
        c.beginPath(); c.arc(x, y, u * 0.062, 0, TAU); c.stroke();
      }
    }
    c.restore();
    c.strokeStyle = 'rgba(255,255,255,.8)'; c.lineWidth = u * 0.045; c.lineCap = 'round';
    c.beginPath(); c.moveTo(x0 + u * 0.12, y0 + h * 0.5); c.quadraticCurveTo(x0 + u * 0.1, y0 + u * 0.12, x0 + w * 0.32, y0 + u * 0.1); c.stroke();
  }

  function paintSack(c, w, h, t) {
    var T = TYPES[t];
    c.lineJoin = 'round'; c.lineCap = 'round';
    c.fillStyle = 'rgba(3,8,16,.36)';
    c.beginPath(); c.ellipse(w / 2, h * 0.955, w * 0.47, h * 0.06, 0, 0, TAU); c.fill();
    /* inside of the mouth */
    c.fillStyle = '#0a1320';
    c.beginPath(); c.ellipse(w / 2, h * 0.2, w * 0.29, h * 0.105, 0, 0, TAU); c.fill();
    c.strokeStyle = T.dark; c.lineWidth = h * 0.04;
    c.beginPath(); c.ellipse(w / 2, h * 0.2, w * 0.29, h * 0.105, 0, Math.PI, TAU); c.stroke();
    /* body */
    var g = c.createLinearGradient(0, h * 0.2, 0, h);
    g.addColorStop(0, T.wrap); g.addColorStop(0.62, T.wrap); g.addColorStop(1, T.dark);
    c.beginPath();
    c.moveTo(w * 0.215, h * 0.215);
    c.bezierCurveTo(w * 0.2, h * 0.38, w * 0.0, h * 0.5, w * 0.035, h * 0.76);
    c.bezierCurveTo(w * 0.06, h * 0.95, w * 0.3, h * 0.965, w * 0.5, h * 0.965);
    c.bezierCurveTo(w * 0.7, h * 0.965, w * 0.94, h * 0.95, w * 0.965, h * 0.76);
    c.bezierCurveTo(w * 1.0, h * 0.5, w * 0.8, h * 0.38, w * 0.785, h * 0.215);
    c.bezierCurveTo(w * 0.68, h * 0.335, w * 0.32, h * 0.335, w * 0.215, h * 0.215);
    c.closePath();
    c.fillStyle = g; c.fill();
    c.strokeStyle = 'rgba(5,12,22,.6)'; c.lineWidth = Math.max(1, h * 0.018); c.stroke();
    /* side shade and a soft highlight */
    c.save(); c.clip();
    c.fillStyle = 'rgba(0,0,0,.13)';
    c.beginPath(); c.ellipse(w * 0.98, h * 0.66, w * 0.26, h * 0.42, 0, 0, TAU); c.fill();
    c.strokeStyle = 'rgba(255,255,255,.26)'; c.lineWidth = h * 0.045;
    c.beginPath(); c.moveTo(w * 0.17, h * 0.5); c.quadraticCurveTo(w * 0.1, h * 0.64, w * 0.14, h * 0.8); c.stroke();
    c.restore();
    /* front lip of the mouth */
    c.strokeStyle = T.light; c.lineWidth = h * 0.05;
    c.beginPath(); c.moveTo(w * 0.215, h * 0.215); c.bezierCurveTo(w * 0.32, h * 0.335, w * 0.68, h * 0.335, w * 0.785, h * 0.215); c.stroke();
    /* drawstring */
    c.strokeStyle = T.ribbon; c.lineWidth = h * 0.03;
    c.beginPath(); c.moveTo(w * 0.2, h * 0.36); c.quadraticCurveTo(w * 0.5, h * 0.46, w * 0.8, h * 0.36); c.stroke();
    c.beginPath(); c.moveTo(w * 0.8, h * 0.36); c.quadraticCurveTo(w * 0.93, h * 0.4, w * 0.9, h * 0.5); c.stroke();
    c.fillStyle = T.ribbon; dot(c, w * 0.9, h * 0.51, h * 0.03);
    /* stitched patch */
    paintEmblem(c, t, w * 0.5, h * 0.675, w * 0.245, true);
  }

  function paintElf(c, pose) {
    /* Design box: 100 wide, 112 tall, boots on y = 108. */
    var SK = '#f4cfa6', SKD = '#dfa878', GREEN = '#2a9d6f', RED = '#c41e3a', CREAM = '#f8f5ee', GOLD = '#f2c14e', BROWN = '#4a2c1a', INK = '#10202f';
    var k;
    c.lineJoin = 'round'; c.lineCap = 'round';
    c.fillStyle = 'rgba(3,8,16,.32)';
    c.beginPath(); c.ellipse(50, 108.5, 27, 3.4, 0, 0, TAU); c.fill();
    /* stockings and boots */
    c.strokeStyle = CREAM; c.lineWidth = 7;
    c.beginPath(); c.moveTo(42, 90); c.lineTo(42, 103); c.moveTo(58, 90); c.lineTo(58, 103); c.stroke();
    c.strokeStyle = RED; c.lineWidth = 2.2; c.lineCap = 'butt';
    c.beginPath();
    c.moveTo(38.5, 96.5); c.lineTo(45.5, 96.5); c.moveTo(38.5, 101); c.lineTo(45.5, 101);
    c.moveTo(54.5, 96.5); c.lineTo(61.5, 96.5); c.moveTo(54.5, 101); c.lineTo(61.5, 101);
    c.stroke();
    c.lineCap = 'round';
    c.fillStyle = BROWN;
    c.beginPath(); c.ellipse(39, 105.6, 9, 4.4, 0, 0, TAU); c.fill(); dot(c, 30.6, 103.2, 2.7);
    c.beginPath(); c.ellipse(61, 105.6, 9, 4.4, 0, 0, TAU); c.fill(); dot(c, 69.4, 103.2, 2.7);

    function arm(x1, y1, x2, y2, x3, y3) {
      c.strokeStyle = '#0f6a4c'; c.lineWidth = 9.4;
      c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); if (x3 !== undefined) { c.lineTo(x3, y3); } c.stroke();
      c.strokeStyle = GREEN; c.lineWidth = 7.4;
      c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); if (x3 !== undefined) { c.lineTo(x3, y3); } c.stroke();
    }
    function hand(x, y) {
      c.fillStyle = CREAM; dot(c, x, y, 5.2);
      c.fillStyle = SK; dot(c, x, y, 4.3);
    }
    if (pose === 2) { arm(36, 65, 21, 47); arm(64, 65, 79, 47); }
    if (pose === 0 || pose === 1) { arm(36, 65, 27, 79); }

    /* tunic */
    c.fillStyle = GREEN;
    c.beginPath();
    c.moveTo(36, 59); c.lineTo(64, 59); c.quadraticCurveTo(72, 77, 75, 93);
    c.lineTo(68.5, 88.5); c.lineTo(62.5, 95); c.lineTo(56, 88.5); c.lineTo(50, 95); c.lineTo(44, 88.5); c.lineTo(37.5, 95); c.lineTo(31.5, 88.5); c.lineTo(25, 93);
    c.quadraticCurveTo(28, 77, 36, 59);
    c.closePath(); c.fill();
    c.save(); c.clip();
    c.fillStyle = 'rgba(0,0,0,.14)'; c.fillRect(60, 55, 20, 45);
    c.fillStyle = BROWN; c.fillRect(20, 76, 60, 5.6);
    c.restore();
    c.fillStyle = GOLD; rr(c, 45.6, 74.6, 8.8, 8.4, 1.6); c.fill();
    c.fillStyle = BROWN; c.fillRect(48.2, 77, 3.6, 3.6);
    /* collar */
    c.fillStyle = RED;
    c.beginPath(); c.moveTo(34, 58); c.lineTo(66, 58); c.lineTo(63, 68); c.lineTo(56.5, 62); c.lineTo(50, 69.5); c.lineTo(43.5, 62); c.lineTo(37, 68); c.closePath(); c.fill();

    if (pose === 0 || pose === 1) {
      hand(26.4, 81.6);
      /* clipboard in the other hand */
      arm(64, 65, 71, 75);
      c.save(); c.translate(69, 80); c.rotate(0.16);
      c.fillStyle = '#8a5a34'; rr(c, -8.5, -10.5, 17, 21, 2); c.fill();
      c.fillStyle = CREAM; rr(c, -6.8, -8, 13.6, 17, 1.2); c.fill();
      c.strokeStyle = '#9aa7b6'; c.lineWidth = 1.1;
      c.beginPath(); for (k = 0; k < 4; k++) { c.moveTo(-4.4, -4 + k * 3.4); c.lineTo(4.4, -4 + k * 3.4); } c.stroke();
      c.fillStyle = GOLD; rr(c, -3.4, -12, 6.8, 3.6, 1); c.fill();
      c.restore();
      hand(73.4, 84.2);
    }
    if (pose === 2) { hand(20, 44.8); hand(80, 44.8); }

    /* ears */
    c.fillStyle = SK;
    c.beginPath(); c.moveTo(33, 35); c.lineTo(15.5, 29.5); c.lineTo(31, 48); c.closePath(); c.fill();
    c.beginPath(); c.moveTo(67, 35); c.lineTo(84.5, 29.5); c.lineTo(69, 48); c.closePath(); c.fill();
    c.strokeStyle = SKD; c.lineWidth = 1.5;
    c.beginPath(); c.moveTo(21.5, 33.2); c.lineTo(30, 41); c.moveTo(78.5, 33.2); c.lineTo(70, 41); c.stroke();
    /* head */
    c.fillStyle = SK; dot(c, 50, 41, 19.6);
    c.fillStyle = 'rgba(224,70,92,.36)'; dot(c, 38.2, 47.4, 4.5); dot(c, 61.8, 47.4, 4.5);
    c.fillStyle = SKD; dot(c, 50, 45.8, 2.4);
    /* face */
    c.strokeStyle = INK; c.fillStyle = INK; c.lineWidth = 1.9;
    if (pose === 0) {
      c.beginPath(); c.ellipse(43, 41.4, 2.5, 3.4, 0, 0, TAU); c.fill();
      c.beginPath(); c.ellipse(57, 41.4, 2.5, 3.4, 0, 0, TAU); c.fill();
      c.fillStyle = '#fff'; dot(c, 43.8, 40.2, 0.95); dot(c, 57.8, 40.2, 0.95);
      c.beginPath(); c.moveTo(44.4, 50.4); c.quadraticCurveTo(50, 55.4, 55.6, 50.4); c.stroke();
    } else if (pose === 1) {
      c.beginPath(); c.moveTo(40.4, 41.4); c.quadraticCurveTo(43, 43.8, 45.6, 41.4); c.moveTo(54.4, 41.4); c.quadraticCurveTo(57, 43.8, 59.6, 41.4); c.stroke();
      c.beginPath(); c.moveTo(44.4, 50.4); c.quadraticCurveTo(50, 55.4, 55.6, 50.4); c.stroke();
    } else if (pose === 2) {
      c.lineWidth = 2.1;
      c.beginPath(); c.moveTo(40, 43); c.quadraticCurveTo(43, 38, 46, 43); c.moveTo(54, 43); c.quadraticCurveTo(57, 38, 60, 43); c.stroke();
      c.fillStyle = '#7a1024';
      c.beginPath(); c.moveTo(43.4, 49.6); c.quadraticCurveTo(50, 61, 56.6, 49.6); c.closePath(); c.fill();
      c.fillStyle = '#f39aa6'; c.beginPath(); c.ellipse(50, 54.4, 3, 1.7, 0, 0, TAU); c.fill();
    } else {
      c.fillStyle = '#fff'; dot(c, 43, 41, 4.1); dot(c, 57, 41, 4.1);
      c.lineWidth = 1.2; c.beginPath(); c.arc(43, 41, 4.1, 0, TAU); c.moveTo(61.1, 41); c.arc(57, 41, 4.1, 0, TAU); c.stroke();
      c.fillStyle = INK; dot(c, 43.4, 41.6, 1.9); dot(c, 56.6, 41.6, 1.9);
      c.lineWidth = 1.9;
      c.beginPath(); c.moveTo(39, 34.6); c.lineTo(45.4, 33.2); c.moveTo(61, 34.6); c.lineTo(54.6, 33.2); c.stroke();
      c.fillStyle = '#7a1024'; c.beginPath(); c.ellipse(50, 53.2, 2.9, 3.5, 0, 0, TAU); c.fill();
    }
    /* hair peeking out, then the hat */
    c.fillStyle = '#8a5a34';
    c.beginPath(); c.moveTo(36, 31); c.quadraticCurveTo(41, 38.5, 46, 32.5); c.quadraticCurveTo(50, 38.5, 55, 32.5); c.quadraticCurveTo(60, 37.5, 64, 31); c.closePath(); c.fill();
    c.fillStyle = RED;
    c.beginPath(); c.moveTo(30.5, 29); c.bezierCurveTo(31, 6, 56, -3, 83, 13.5); c.bezierCurveTo(70, 12.5, 67.5, 21, 69.5, 29); c.closePath(); c.fill();
    c.save(); c.clip();
    c.fillStyle = 'rgba(0,0,0,.16)';
    c.beginPath(); c.moveTo(60, 0); c.lineTo(90, 0); c.lineTo(90, 30); c.lineTo(63, 30); c.quadraticCurveTo(58, 16, 72, 9); c.closePath(); c.fill();
    c.restore();
    c.fillStyle = CREAM; rr(c, 27.5, 25, 45, 9.4, 4.7); c.fill();
    c.fillStyle = 'rgba(16,32,47,.12)'; rr(c, 27.5, 30.6, 45, 3.8, 1.9); c.fill();
    c.fillStyle = GOLD; dot(c, 84, 14.5, 5.2);
    c.fillStyle = 'rgba(255,255,255,.6)'; dot(c, 82.4, 12.8, 1.7);

    if (pose === 3) {
      /* hands on cheeks */
      arm(36, 65, 28, 60, 33, 53);
      arm(64, 65, 72, 60, 67, 53);
      hand(33.6, 50.6); hand(66.4, 50.6);
    }
  }

  function buildSprites() {
    var u = L.u, t, s, c, k;
    SPR.u = u; SPR.dpr = L.dpr; SPR.vert = L.vertical;
    var gs = Math.ceil(u * 1.74);
    SPR.gs = gs;
    SPR.gift = []; SPR.mystery = []; SPR.tape = []; SPR.bubble = [];
    for (t = 0; t < 4; t++) {
      SPR.gift[t] = [];
      for (s = 0; s < 3; s++) { c = mk(gs, gs); paintGift(c.cx, gs, u, t, s); SPR.gift[t][s] = c; }
    }
    for (s = 0; s < 3; s++) {
      c = mk(gs, gs); paintGift(c.cx, gs, u, -1, s); SPR.mystery[s] = c;
      c = mk(gs, gs); paintTape(c.cx, gs, u, s); SPR.tape[s] = c;
      c = mk(gs, gs); paintBubble(c.cx, gs, u, s); SPR.bubble[s] = c;
    }
    /* sacks */
    SPR.sack = [];
    for (t = 0; t < 4; t++) {
      c = mk(L.sw + L.sm * 2, L.sh + L.sm * 2);
      c.cx.translate(L.sm, L.sm);
      paintSack(c.cx, L.sw, L.sh, t);
      SPR.sack[t] = c;
    }
    /* foreman: idle, blink, cheer, oops */
    SPR.elf = [];
    for (k = 0; k < 4; k++) {
      c = mk(L.elfW, L.elfH);
      c.cx.scale(L.elfH / 112, L.elfH / 112);
      paintElf(c.cx, k);
      SPR.elf[k] = c;
    }
    SPR.elfH = L.elfH;
    /* bulb glows and the red flash at the chute */
    var cols = ['242,193,78', '233,89,111', '87,196,149', '124,200,238'];
    SPR.glow = [];
    for (k = 0; k < 4; k++) {
      c = mk(u * 1.4, u * 1.4);
      var g = c.cx.createRadialGradient(u * 0.7, u * 0.7, 0, u * 0.7, u * 0.7, u * 0.7);
      g.addColorStop(0, 'rgba(' + cols[k] + ',.55)'); g.addColorStop(0.4, 'rgba(' + cols[k] + ',.16)'); g.addColorStop(1, 'rgba(' + cols[k] + ',0)');
      c.cx.fillStyle = g; c.cx.fillRect(0, 0, u * 1.4, u * 1.4);
      SPR.glow[k] = c;
    }
    c = mk(u * 3, u * 3);
    var rg = c.cx.createRadialGradient(u * 1.5, u * 1.5, 0, u * 1.5, u * 1.5, u * 1.5);
    rg.addColorStop(0, 'rgba(255,90,110,.6)'); rg.addColorStop(0.5, 'rgba(255,90,110,.2)'); rg.addColorStop(1, 'rgba(255,90,110,0)');
    c.cx.fillStyle = rg; c.cx.fillRect(0, 0, u * 3, u * 3);
    SPR.red = c;
    /* "TAP" bubble for fragile gifts */
    var tw = Math.max(46, u * 0.92), th = Math.max(24, u * 0.46);
    c = mk(tw, th + 7);
    var x = c.cx;
    x.fillStyle = '#fbf8f1';
    rr(x, 1, 1, tw - 2, th - 2, th * 0.45); x.fill();
    x.beginPath(); x.moveTo(tw / 2 - 6, th - 2); x.lineTo(tw / 2, th + 6); x.lineTo(tw / 2 + 6, th - 2); x.closePath(); x.fill();
    x.strokeStyle = '#c41e3a'; x.lineWidth = 1.6; rr(x, 1.8, 1.8, tw - 3.6, th - 3.6, th * 0.42); x.stroke();
    x.fillStyle = '#b81a35'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = '800 ' + Math.max(13, Math.round(th * 0.56)) + 'px ' + FONT_BODY;
    x.fillText('TAP', tw / 2, th / 2 + 0.5);
    c.w = tw; c.h = th + 7;
    SPR.tap = c;
  }

  function buildKeys() {
    var u = L.u, k, c, x;
    var kw = Math.max(40, u * 0.8), kh = Math.max(22, u * 0.42);
    SPR.key = []; SPR.keyVertical = L.vertical; SPR.kw = kw; SPR.kh = kh;
    for (k = 0; k < 4; k++) {
      c = mk(kw, kh); x = c.cx;
      rr(x, 1, 1, kw - 2, kh - 2, kh * 0.3);
      x.fillStyle = 'rgba(8,18,32,.92)'; x.fill();
      x.strokeStyle = 'rgba(248,245,238,.55)'; x.lineWidth = 1.4; x.stroke();
      x.fillStyle = '#f8f5ee'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.font = '700 ' + Math.max(13, Math.round(kh * 0.62)) + 'px ' + FONT_BODY;
      x.fillText(String(k + 1), kw * 0.3, kh / 2 + 0.5);
      /* arrow */
      var dir = (L.vertical ? VARROW : HARROW)[k];
      x.save(); x.translate(kw * 0.68, kh / 2);
      x.rotate(dir === 0 ? Math.PI : (dir === 1 ? 0 : (dir === 2 ? Math.PI / 2 : -Math.PI / 2)));
      var a = kh * 0.24;
      x.strokeStyle = '#f2c14e'; x.lineWidth = Math.max(1.8, kh * 0.1); x.lineCap = 'round'; x.lineJoin = 'round';
      x.beginPath(); x.moveTo(-a, 0); x.lineTo(a, 0); x.moveTo(a * 0.2, -a * 0.8); x.lineTo(a, 0); x.lineTo(a * 0.2, a * 0.8); x.stroke();
      x.restore();
      SPR.key[k] = c;
    }
  }

  /* Everything that depends on the belt's length and direction. */
  function buildBeltSprites() {
    var u = L.u, iw = L.innerW, total = L.len + L.period, c, x, y, g;
    /* moving surface */
    c = L.vertical ? mk(iw, total) : mk(total, iw);
    x = c.cx;
    if (!L.vertical) { x.translate(0, iw); x.rotate(-Math.PI / 2); }
    x.fillStyle = '#1d3353'; x.fillRect(0, 0, iw, total + 2);
    x.lineCap = 'round'; x.lineJoin = 'round';
    for (y = -L.period; y < total + L.period; y += L.period) {
      x.fillStyle = 'rgba(255,255,255,.035)'; x.fillRect(0, y, iw, L.period * 0.5);
      x.strokeStyle = 'rgba(185,199,216,.2)'; x.lineWidth = u * 0.06;
      x.beginPath(); x.moveTo(iw * 0.24, y + L.period * 0.18); x.lineTo(iw * 0.5, y + L.period * 0.52); x.lineTo(iw * 0.76, y + L.period * 0.18); x.stroke();
    }
    g = x.createLinearGradient(0, 0, iw, 0);
    g.addColorStop(0, 'rgba(0,0,0,.4)'); g.addColorStop(0.16, 'rgba(0,0,0,0)'); g.addColorStop(0.84, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.4)');
    x.fillStyle = g; x.fillRect(0, 0, iw, total + 2);
    SPR.strip = c;

    /* the machine the gifts roll out of */
    var hw = L.hoodW, hl = L.hoodLen, tail = L.hoodTail;
    c = L.vertical ? mk(hw, hl + tail) : mk(hl + tail, hw);
    x = c.cx;
    if (!L.vertical) { x.translate(0, hw); x.rotate(-Math.PI / 2); }
    g = x.createLinearGradient(0, hl - 1, 0, hl + tail);
    g.addColorStop(0, 'rgba(0,0,0,.5)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.fillRect(u * 0.3, hl - 1, hw - u * 0.6, tail + 1);
    g = x.createLinearGradient(0, 0, 0, hl);
    g.addColorStop(0, '#17694f'); g.addColorStop(1, '#0c4132');
    rr(x, 1, 1, hw - 2, hl - 2, u * 0.2); x.fillStyle = g; x.fill();
    x.strokeStyle = '#06261d'; x.lineWidth = Math.max(1.2, u * 0.035); x.stroke();
    rr(x, u * 0.1, u * 0.1, hw - u * 0.2, hl - u * 0.46, u * 0.12); x.fillStyle = 'rgba(255,255,255,.07)'; x.fill();
    /* bolts */
    x.fillStyle = 'rgba(6,38,29,.7)';
    dot(x, u * 0.2, u * 0.2, u * 0.035); dot(x, hw - u * 0.2, u * 0.2, u * 0.035);
    x.fillStyle = '#f2c14e'; x.fillRect(u * 0.1, hl - u * 0.3, hw - u * 0.2, u * 0.06);
    rr(x, u * 0.24, hl - u * 0.17, hw - u * 0.48, u * 0.17, u * 0.05); x.fillStyle = '#050b14'; x.fill();
    /* dial and lamps */
    x.fillStyle = '#f8f5ee'; dot(x, hw / 2, hl * 0.4, u * 0.19);
    x.strokeStyle = '#0c4132'; x.lineWidth = u * 0.035; x.beginPath(); x.arc(hw / 2, hl * 0.4, u * 0.19, 0, TAU); x.stroke();
    x.strokeStyle = '#c41e3a'; x.lineWidth = u * 0.05; x.lineCap = 'round';
    x.beginPath(); x.moveTo(hw / 2, hl * 0.4); x.lineTo(hw / 2 + u * 0.1, hl * 0.4 - u * 0.09); x.stroke();
    x.fillStyle = '#10202f'; dot(x, hw / 2, hl * 0.4, u * 0.035);
    x.fillStyle = '#e9596f'; dot(x, u * 0.34, hl * 0.4, u * 0.09);
    x.fillStyle = '#f2c14e'; dot(x, hw - u * 0.34, hl * 0.4, u * 0.09);
    x.fillStyle = 'rgba(255,255,255,.6)'; dot(x, u * 0.31, hl * 0.4 - u * 0.03, u * 0.03); dot(x, hw - u * 0.37, hl * 0.4 - u * 0.03, u * 0.03);
    SPR.hood = c;

    if (SPR.elfH !== L.elfH && SPR.elf.length) {
      SPR.elf = [];
      for (var k = 0; k < 4; k++) {
        c = mk(L.elfW, L.elfH);
        c.cx.scale(L.elfH / 112, L.elfH / 112);
        paintElf(c.cx, k);
        SPR.elf[k] = c;
      }
      SPR.elfH = L.elfH;
    }
  }

  var seed = 1;
  function srand() { seed = (seed * 16807) % 2147483647; return (seed & 0xffff) / 0x10000; }

  function beltFrame(c) {
    c.translate(L.x0, L.y0);
    if (!L.vertical) { c.rotate(-Math.PI / 2); }
  }

  function paintBeltBase(c) {
    var u = L.u, bw = L.beltW, iw = L.innerW, len = L.len, rw = L.railW, side, y, k;
    c.lineJoin = 'round'; c.lineCap = 'round';
    /* shadow on the floor */
    c.fillStyle = 'rgba(2,6,12,.38)';
    rr(c, -bw / 2 - u * 0.04, u * 0.1, bw + u * 0.2, len + L.chuteLen + u * 0.3, u * 0.14); c.fill();
    /* bed */
    c.fillStyle = '#0d192a'; c.fillRect(-iw / 2 - 1, 0, iw + 2, len + u * 0.1);
    /* roller at the end */
    var g = c.createLinearGradient(0, len, 0, len + u * 0.22);
    g.addColorStop(0, '#93a6bf'); g.addColorStop(0.5, '#62799a'); g.addColorStop(1, '#3a4d68');
    c.fillStyle = g; rr(c, -iw / 2 - u * 0.02, len - u * 0.02, iw + u * 0.04, u * 0.24, u * 0.11); c.fill();
    /* wooden rails with brass studs */
    for (side = -1; side <= 1; side += 2) {
      var x = side > 0 ? iw / 2 : -bw / 2;
      c.fillStyle = '#5b3a22'; rr(c, x, -u * 0.06, rw, len + u * 0.3, rw * 0.45); c.fill();
      c.fillStyle = 'rgba(255,214,160,.2)'; c.fillRect(x + rw * 0.2, u * 0.02, rw * 0.22, len + u * 0.14);
      c.strokeStyle = 'rgba(5,12,22,.55)'; c.lineWidth = Math.max(1, u * 0.02); rr(c, x, -u * 0.06, rw, len + u * 0.3, rw * 0.45); c.stroke();
      c.fillStyle = '#f2c14e';
      for (y = u * 1.1; y < len; y += u * 0.95) { dot(c, x + rw / 2, y, rw * 0.2); }
    }
    /* chute: where unsorted gifts are lost */
    var y0 = len + u * 0.3, ch = L.chuteLen - u * 0.14, tw = bw * 1.02, lw = bw * 0.8, f = u * 0.13;
    c.beginPath(); c.moveTo(-tw / 2, y0); c.lineTo(tw / 2, y0); c.lineTo(lw / 2, y0 + ch); c.lineTo(-lw / 2, y0 + ch); c.closePath();
    c.fillStyle = '#8f1329'; c.fill();
    c.save(); c.clip();
    c.fillStyle = '#f8f5ee';
    for (k = -8; k < 12; k++) {
      c.beginPath();
      c.moveTo(k * u * 0.3, y0 + ch); c.lineTo(k * u * 0.3 + u * 0.15, y0 + ch); c.lineTo(k * u * 0.3 + u * 0.15 + ch, y0); c.lineTo(k * u * 0.3 + ch, y0);
      c.closePath(); c.fill();
    }
    c.restore();
    c.strokeStyle = 'rgba(5,12,22,.6)'; c.lineWidth = Math.max(1, u * 0.025);
    c.beginPath(); c.moveTo(-tw / 2, y0); c.lineTo(tw / 2, y0); c.lineTo(lw / 2, y0 + ch); c.lineTo(-lw / 2, y0 + ch); c.closePath(); c.stroke();
    c.beginPath(); c.moveTo(-tw / 2 + f * 1.1, y0 + f); c.lineTo(tw / 2 - f * 1.1, y0 + f); c.lineTo(lw / 2 - f, y0 + ch - f); c.lineTo(-lw / 2 + f, y0 + ch - f); c.closePath();
    g = c.createLinearGradient(0, y0, 0, y0 + ch);
    g.addColorStop(0, '#0d1826'); g.addColorStop(1, '#02050a');
    c.fillStyle = g; c.fill(); c.stroke();
  }

  function paintBackground() {
    var W = L.W, H = L.H, u = L.u, c = bgX, d = L.dpr, y, x, row, k, g;
    if (bg.width !== canvas.width || bg.height !== canvas.height) { bg.width = canvas.width; bg.height = canvas.height; }
    c.setTransform(d, 0, 0, d, 0, 0);
    g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#10233d'); g.addColorStop(1, '#0a1626');
    c.fillStyle = g; c.fillRect(0, 0, W, H);

    /* floorboards */
    seed = 20261224;
    var ph = u * 1.08;
    row = 0;
    for (y = L.hudH - ph * 0.4; y < H; y += ph, row++) {
      c.fillStyle = (row % 2) ? 'rgba(255,255,255,.024)' : 'rgba(0,0,0,.06)';
      c.fillRect(0, y, W, ph);
      c.fillStyle = 'rgba(3,8,16,.42)'; c.fillRect(0, y, W, 1.5);
      x = srand() * u * 3;
      while (x < W) { c.fillRect(x, y, 1.5, ph); x += u * (2.6 + srand() * 3.4); }
    }
    /* a few scraps of ribbon and paper swept into corners */
    for (k = 0; k < 16; k++) {
      var sx = srand() * W, sy = L.hudH + srand() * (H - L.hudH);
      c.save(); c.translate(sx, sy); c.rotate(srand() * 6.2);
      c.globalAlpha = 0.16 + srand() * 0.1;
      c.fillStyle = PCOL[1 + ((srand() * 4) | 0)];
      if (k % 3 === 0) {
        c.lineWidth = u * 0.05; c.strokeStyle = c.fillStyle; c.lineCap = 'round';
        c.beginPath(); c.moveTo(-u * 0.22, 0); c.bezierCurveTo(-u * 0.08, -u * 0.16, u * 0.08, u * 0.16, u * 0.22, 0); c.stroke();
      } else {
        c.fillRect(-u * 0.07, -u * 0.045, u * 0.14, u * 0.09);
      }
      c.restore();
    }
    c.globalAlpha = 1;
    /* warm lamplight around the end of the belt */
    g = c.createRadialGradient(L.x1, L.y1, u * 0.4, L.x1, L.y1, u * 6.4);
    g.addColorStop(0, 'rgba(240,138,60,.22)'); g.addColorStop(0.5, 'rgba(240,138,60,.08)'); g.addColorStop(1, 'rgba(240,138,60,0)');
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    /* edge shade */
    g = c.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
    g.addColorStop(0, 'rgba(3,8,16,0)'); g.addColorStop(1, 'rgba(3,8,16,.5)');
    c.fillStyle = g; c.fillRect(0, 0, W, H);

    /* string of lights under the score bar */
    var spans = Math.max(2, Math.round(W / (u * 2.9))), span = W / spans, ly = L.hudH + u * 0.02, droop = u * 0.36;
    nBulbs = 0;
    c.strokeStyle = '#07101c'; c.lineWidth = Math.max(1.5, u * 0.035); c.lineCap = 'round';
    c.beginPath();
    for (k = 0; k < spans; k++) {
      c.moveTo(k * span, ly); c.quadraticCurveTo(k * span + span / 2, ly + droop * 2, (k + 1) * span, ly);
    }
    c.stroke();
    var ci = 0;
    for (k = 0; k < spans; k++) {
      for (var j = 0; j < 3; j++) {
        var t = 0.2 + j * 0.3, om = 1 - t;
        var bx = k * span + span * t, by = om * om * ly + 2 * om * t * (ly + droop * 2) + t * t * ly;
        c.fillStyle = '#07101c'; c.fillRect(bx - u * 0.04, by - u * 0.01, u * 0.08, u * 0.08);
        var col = ci % 4;
        g = c.createRadialGradient(bx, by + u * 0.16, 0, bx, by + u * 0.16, u * 0.6);
        var rgb = col === 0 ? '242,193,78' : (col === 1 ? '233,89,111' : (col === 2 ? '87,196,149' : '124,200,238'));
        g.addColorStop(0, 'rgba(' + rgb + ',.26)'); g.addColorStop(1, 'rgba(' + rgb + ',0)');
        c.fillStyle = g; c.fillRect(bx - u * 0.6, by - u * 0.44, u * 1.2, u * 1.2);
        c.fillStyle = PCOL[col + 1];
        c.beginPath(); c.ellipse(bx, by + u * 0.16, u * 0.085, u * 0.115, 0, 0, TAU); c.fill();
        c.fillStyle = 'rgba(255,255,255,.55)'; dot(c, bx - u * 0.025, by + u * 0.12, u * 0.025);
        if (nBulbs < MAX_BULBS) {
          var b = bulbs[nBulbs++];
          b.x = bx; b.y = by + u * 0.16; b.c = col; b.ph = srand() * 6.2; b.sp = 0.8 + srand() * 1.6;
        }
        ci++;
      }
    }

    c.save(); beltFrame(c); paintBeltBase(c); c.restore();
  }

  /* ------------------------------------------------------------------ audio */

  var AC = null, master = null, noiseBuf = null, audioDead = false;

  function audioInit() {
    if (AC || audioDead) { return; }
    try {
      var Ctor = win.AudioContext || win.webkitAudioContext;
      if (!Ctor) { audioDead = true; return; }
      AC = new Ctor();
      master = AC.createGain();
      master.gain.value = 0.5;
      master.connect(AC.destination);
      var n = Math.floor(AC.sampleRate * 0.6);
      noiseBuf = AC.createBuffer(1, n, AC.sampleRate);
      var data = noiseBuf.getChannelData(0);
      for (var k = 0; k < n; k++) { data[k] = Math.random() * 2 - 1; }
    } catch (e) { AC = null; audioDead = true; }
  }

  function quiet(pr) { if (pr && pr.catch) { pr.catch(function () { /* sound is optional */ }); } }

  function audioWake(e) {
    if (e && e.isTrusted === false) { return; }
    audioInit();
    try { if (AC && AC.state !== 'running' && AC.state !== 'closed') { quiet(AC.resume()); } } catch (err) { /* ignore */ }
  }

  function tone(type, f0, f1, dur, vol, delay) {
    if (muted || !AC) { return; }
    try {
      var t = AC.currentTime + (delay || 0);
      var o = AC.createOscillator(), g = AC.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f0, t);
      if (f1 && f1 !== f0) { o.frequency.exponentialRampToValueAtTime(f1, t + dur); }
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(master);
      o.start(t); o.stop(t + dur + 0.04);
    } catch (e) { /* sound is optional */ }
  }

  function hiss(dur, vol, f0, q, delay, f1) {
    if (muted || !AC || !noiseBuf) { return; }
    try {
      var t = AC.currentTime + (delay || 0);
      var src = AC.createBufferSource(), bp = AC.createBiquadFilter(), g = AC.createGain();
      src.buffer = noiseBuf;
      bp.type = 'bandpass'; bp.Q.value = q || 1;
      bp.frequency.setValueAtTime(f0, t);
      if (f1) { bp.frequency.exponentialRampToValueAtTime(f1, t + dur); }
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(bp); bp.connect(g); g.connect(master);
      src.start(t, Math.random() * 0.2); src.stop(t + dur + 0.04);
    } catch (e) { /* sound is optional */ }
  }

  var sfx = {
    click: function () { tone('sine', 660, 660, 0.05, 0.1); },
    grab: function () { tone('sine', 400, 560, 0.06, 0.1); },
    send: function () { hiss(0.13, 0.12, 700, 0.9, 0, 2600); },
    good: function (n) {
      var f = 494 * Math.pow(2, Math.min(n, 14) / 12);
      tone('triangle', f, f, 0.16, 0.17);
      tone('sine', f * 2, f * 2, 0.24, 0.07, 0.015);
      if (n > 0 && n % 5 === 0) { tone('sine', f * 3, f * 3, 0.3, 0.05, 0.07); hiss(0.25, 0.04, 6000, 2, 0.05); }
    },
    bad: function () { tone('square', 175, 82, 0.24, 0.1); hiss(0.14, 0.14, 320, 0.8); },
    fall: function () { tone('sine', 540, 140, 0.34, 0.15); hiss(0.12, 0.16, 220, 0.9, 0.3); },
    nope: function () { tone('triangle', 300, 270, 0.07, 0.11); tone('triangle', 300, 270, 0.07, 0.11, 0.1); },
    wrap: function () { for (var k = 0; k < 4; k++) { hiss(0.035, 0.24, 1300 + k * 260, 3.5, k * 0.045); } },
    swap: function () { hiss(0.34, 0.13, 380, 1, 0, 1700); hiss(0.34, 0.13, 1700, 1, 0.3, 380); },
    wave: function () { tone('sine', 660, 660, 0.4, 0.1); tone('sine', 990, 990, 0.5, 0.08, 0.13); },
    reveal: function () { tone('sine', 820, 1640, 0.18, 0.1); hiss(0.2, 0.05, 5000, 2, 0.04); },
    over: function () { tone('triangle', 420, 105, 0.8, 0.15); hiss(0.2, 0.1, 200, 0.8, 0.7); },
    best: function () { tone('sine', 620, 1860, 0.45, 0.1, 0.5); tone('triangle', 930, 2790, 0.45, 0.05, 0.62); hiss(0.4, 0.05, 6500, 2, 0.6); }
  };

  function applyMute() {
    if (!btnMute) { return; }
    btnMute.setAttribute('aria-pressed', muted ? 'true' : 'false');
    btnMute.setAttribute('aria-label', muted ? 'Sound is off. Turn sound on' : 'Sound is on. Turn sound off');
  }

  function toggleMute(e) {
    muted = !muted;
    lsSet(KEY_MUTED, muted ? '1' : '0');
    applyMute();
    if (!muted) { audioWake(e); sfx.click(); }
  }

  /* -------------------------------------------------------- small helpers */

  function say(text) { if (elLive) { elLive.textContent = text; } }

  function setState(s) {
    state = s;
    stage.setAttribute('data-state', s);
  }

  function showBanner(title, sub, secs) {
    if (!elBanner) { return; }
    elBannerT.textContent = title;
    elBannerS.textContent = sub || '';
    elBanner.classList.add('is-on');
    bannerT = secs;
    say(title + (sub ? '. ' + sub : ''));
  }

  function hideBanner() {
    bannerT = 0;
    if (elBanner) { elBanner.classList.remove('is-on'); }
  }

  function updateHud() {
    if (score !== hudScore) {
      var up = score > hudScore && hudScore >= 0;
      hudScore = score;
      elScore.textContent = String(score);
      if (up && !reduced && elScore.animate) {
        try { elScore.animate([{ transform: 'scale(1.15)' }, { transform: 'scale(1)' }], { duration: 170, easing: 'ease-out' }); } catch (e) { /* ignore */ }
      }
    }
    if (streak !== hudStreak) {
      hudStreak = streak;
      var m = 1 + Math.min(4, (streak / 5) | 0);
      elStreak.textContent = m > 1 ? '\u00d7' + m : '';
    }
    if (strikes !== hudStrikes) {
      hudStrikes = strikes;
      for (var k = 0; k < elLives.length; k++) {
        if (k < strikes) { elLives[k].classList.add('is-lost'); } else { elLives[k].classList.remove('is-lost'); }
      }
      elStrikes.setAttribute('aria-label', 'Slips: ' + strikes + ' of 3');
    }
    if (wave !== hudWave) {
      hudWave = wave;
      elWave.textContent = 'Wave ' + Math.max(1, wave);
    }
  }

  function burst(x, y, n, kind, c, speed, lift) {
    if (reduced) { n = Math.max(1, (n * 0.35) | 0); }
    for (var k = 0; k < n; k++) {
      var p = parts[partCursor];
      partCursor = (partCursor + 1) % MAX_PARTS;
      var a = Math.random() * TAU, v = speed * (0.35 + Math.random() * 0.65);
      p.on = true; p.kind = kind; p.x = x; p.y = y;
      p.vx = Math.cos(a) * v; p.vy = Math.sin(a) * v - lift;
      p.max = kind === 2 ? rnd(0.3, 0.5) : rnd(0.45, 0.85);
      p.life = p.max;
      p.size = kind === 0 ? rnd(4, 7) : (kind === 1 ? rnd(5, 9) : rnd(6, 11));
      p.c = c < 0 ? ((Math.random() * 5) | 0) : c;
      p.rot = Math.random() * TAU; p.vr = rnd(6, 14);
      p.grav = kind === 0 ? 900 : (kind === 1 ? 120 : -40);
    }
  }

  /* A pop-up is words in the display face plus, optionally, a figure in the body face
     (the display face has old-style digits: its "+80" reads like "+8o"). */
  function spawnPop(text, tail, x, y, c, big) {
    var q = pops[popCursor];
    popCursor = (popCursor + 1) % MAX_POPS;
    q.on = true; q.text = text; q.tail = tail; q.c = c; q.big = !!big; q.t = 0; q.dur = big ? 1.15 : 0.85;
    q.w1 = 0; q.w2 = 0;
    var half = 60;
    try {
      if (text) { ctx.font = big ? fontBig : fontSmall; q.w1 = ctx.measureText(text).width; }
      if (tail) { ctx.font = big ? fontNumBig : fontNum; q.w2 = ctx.measureText(tail).width + (text ? L.u * 0.14 : 0); }
      half = (q.w1 + q.w2) / 2 + 8;
    } catch (e) { half = 60; }
    q.x = half * 2 >= L.W ? L.W / 2 : clamp(x, half, L.W - half);
    q.y = clamp(y, L.hudH + 24, L.H - 20);
  }

  function setMood(m, secs) { elf.mood = m; elf.t = secs; }

  function sackAtSlot(slot) {
    for (var k = 0; k < 4; k++) { if (sacks[k].on && sacks[k].slot === slot) { return sacks[k]; } }
    return null;
  }

  /* For the keys: the sack that is at this spot right now. Mid-swap that is the one still
     closest to it on screen, not the one on its way there. */
  function sackNearSlot(slot) {
    var bestS = null, bestD = 1e12;
    for (var k = 0; k < 4; k++) {
      var s = sacks[k];
      if (!s.on) { continue; }
      if (s.swapT < 0) { if (s.slot === slot) { return s; } continue; }
      var dx = s.x - slots[slot].x, dy = s.y - slots[slot].y, dd = dx * dx + dy * dy;
      if (dd < bestD) { bestD = dd; bestS = s; }
    }
    return bestS && bestD < L.sw * L.sw ? bestS : sackAtSlot(slot);
  }

  function sackOfType(t) {
    for (var k = 0; k < 4; k++) { if (sacks[k].on && sacks[k].type === t) { return sacks[k]; } }
    return null;
  }

  function freeGift() {
    for (var k = 0; k < MAX_GIFTS; k++) { if (!gifts[k].on) { return gifts[k]; } }
    return null;
  }

  function clearSelection() {
    for (var k = 0; k < MAX_GIFTS; k++) { gifts[k].sel = false; }
  }

  function selectedGift() {
    for (var k = 0; k < MAX_GIFTS; k++) {
      var g = gifts[k];
      if (g.on && g.sel && (g.st === ST_BELT || g.st === ST_RETURN)) { return g; }
    }
    return null;
  }

  /* ------------------------------------------------------------- game flow */

  function pickType() {
    var t, tries = 0;
    if (forceType >= 0) {
      t = forceType; forceType = -1;
    } else {
      do { t = sacks[(Math.random() * nSacks) | 0].type; tries++; } while (t === lastType && sameRun >= 2 && tries < 8);
    }
    if (t === lastType) { sameRun++; } else { lastType = t; sameRun = 1; }
    return t;
  }

  function mysteryWaiting() {
    for (var k = 0; k < MAX_GIFTS; k++) { if (gifts[k].on && gifts[k].mystery && !gifts[k].revealed) { return true; } }
    return false;
  }

  function spawnGift(demo) {
    var g = freeGift();
    if (!g) { return null; }
    g.on = true; g.id = ++giftSeq;
    g.type = pickType();
    g.shape = (Math.random() * 3) | 0;
    g.p = 0; g.st = ST_BELT; g.t = 0; g.sack = null; g.ok = false;
    g.fragile = false; g.wrapped = false; g.mystery = false; g.revealed = true;
    g.sel = false; g.squash = 0; g.wob = 0; g.rot = 0; g.scale = 1; g.alpha = 1;
    g.quick = false; g.lucky = false; g.seed = Math.random() * 6; g.spin = 0;
    g.x = L.gx0; g.y = L.gy0;
    if (!demo) {
      waveSpawned++;
      var fr = false, my = false;
      if (forceFragile > 0 && --forceFragile === 0) { fr = true; }
      else if (forceMystery > 0 && --forceMystery === 0) { my = true; }
      else if (cfg.mystery > 0 && Math.random() < cfg.mystery && !mysteryWaiting()) { my = true; }
      else if (cfg.fragile > 0 && Math.random() < cfg.fragile) { fr = true; }
      g.fragile = fr; g.mystery = my; g.revealed = !my;
    }
    return g;
  }

  function doSwap() {
    if (nSacks < 2) { return; }
    var a = (Math.random() * nSacks) | 0;
    var b = (a + 1 + ((Math.random() * (nSacks - 1)) | 0)) % nSacks;
    var A = sacks[a], B = sacks[b], tmp = A.slot;
    A.fx = A.x; A.fy = A.y; B.fx = B.x; B.fy = B.y;
    A.slot = B.slot; B.slot = tmp;
    A.swapT = 0; B.swapT = 0;
    /* They pass each other on a curve. If one curve would leave the screen, that sack
       slides straight across and the other one swings wider. */
    var dx = slots[A.slot].x - A.fx, dy = slots[A.slot].y - A.fy;
    var ax = (A.fx + B.fx) / 2 - dy * 0.28, ay = (A.fy + B.fy) / 2 + dx * 0.28;
    var bx = (A.fx + B.fx) / 2 + dy * 0.28, by = (A.fy + B.fy) / 2 - dx * 0.28;
    var aOut = ax < L.sw * 0.5 || ax > L.W - L.sw * 0.5 || ay < L.hudH + L.sh * 0.3 || ay > L.H - L.sh * 0.5;
    var bOut = bx < L.sw * 0.5 || bx > L.W - L.sw * 0.5 || by < L.hudH + L.sh * 0.3 || by > L.H - L.sh * 0.5;
    A.arc = aOut ? 0 : (bOut ? 0.42 : 0.28);
    B.arc = bOut ? 0 : (aOut ? 0.42 : 0.28);
    sfx.swap();
  }

  function startWave(w) {
    wave = w;
    loadWave(w);
    waveClean = true; waveSpawned = 0; spawnLeft = cfg.n;
    beltT = cfg.T; gapT = cfg.gap;
    var title = 'Wave ' + w, sub = '', hold = 1.3, k;
    if (cfg.sacks > nSacks) {
      for (k = nSacks; k < cfg.sacks; k++) {
        var s = sacks[k];
        s.on = true; s.slot = k; s.appear = 0; s.swapT = -1; s.bulge = 0; s.shake = 0;
        s.x = slots[k].x; s.y = slots[k].y;
      }
      if (w > 1) {
        var nt = sacks[cfg.sacks - 1].type;
        forceType = nt;
        title = 'New sack!'; sub = 'A ' + TYPES[nt].label + ' sack joins the line'; hold = 1.9;
      }
      nSacks = cfg.sacks;
    }
    if (cfg.fragile > 0 && !seenFragile) {
      seenFragile = true; forceFragile = 2;
      title = 'Fragile!'; hold = 2.3;
      sub = showKeys ? 'Tap a taped gift (or press Space) to bubble-wrap it first' : 'Tap a taped gift to bubble-wrap it first';
    }
    if (cfg.mystery > 0 && !seenMystery) {
      seenMystery = true; forceMystery = 3;
      title = 'Mystery gift!'; sub = 'Its tag shows up halfway down the belt'; hold = 2.3;
    }
    if (cfg.swapStart) {
      doSwap();
      if (!seenSwap) { seenSwap = true; title = 'Swap!'; sub = 'Two sacks trade places. Watch the tags'; hold = 2.1; }
      else { sub = 'Swap! Two sacks trade places'; hold = 1.6; }
    }
    if (w === 1) { sub = 'Match each gift to the sack with the same tag'; hold = 1.7; }
    else if (!sub) { sub = 'The belt speeds up'; }
    showBanner(title, sub, hold);
    if (w > 1) { sfx.wave(); }
    phase = 'intro'; phaseT = hold;
    updateHud();
  }

  /* A round that is left half-way (Start over, or the Workshop link) still counts. */
  function bankBest() {
    if ((state === 'playing' || state === 'paused') && score > best) {
      best = score;
      lsSet(KEY_BEST, best);
      refreshBest();
    }
  }

  function startGame(e) {
    audioWake(e);
    bankBest();
    var k;
    for (k = 0; k < MAX_GIFTS; k++) { gifts[k].on = false; gifts[k].sel = false; }
    for (k = 0; k < MAX_PARTS; k++) { parts[k].on = false; }
    for (k = 0; k < MAX_POPS; k++) { pops[k].on = false; }
    cancelDrags();
    /* a new order of sacks every shift */
    for (k = 3; k > 0; k--) {
      var j = (Math.random() * (k + 1)) | 0, tmp = order[k];
      order[k] = order[j]; order[j] = tmp;
    }
    for (k = 0; k < 4; k++) {
      var s = sacks[k];
      s.on = false; s.type = order[k]; s.slot = k; s.swapT = -1; s.bulge = 0; s.shake = 0; s.appear = 1; s.sentAt = -9;
      s.x = slots[k].x; s.y = slots[k].y;
    }
    nSacks = 0;
    score = 0; strikes = 0; streak = 0; bestStreak = 0; sorted = 0;
    seenFragile = false; seenMystery = false; seenSwap = false;
    forceType = -1; forceFragile = 0; forceMystery = 0; lastType = -1; sameRun = 0;
    beltHold = 0; ending = 0; chuteFlash = 0; shakeT = 0; front = null;
    hudScore = -1; hudStreak = -1; hudStrikes = -1; hudWave = -1;
    setMood(0, 0);
    setState('playing');
    ovTitle.hidden = true; ovPause.hidden = true; ovOver.hidden = true;
    try { if (doc.activeElement && doc.activeElement.blur) { doc.activeElement.blur(); } } catch (err) { /* ignore */ }
    sfx.click();
    startWave(1);
    startLoop();
  }

  function finishGame() {
    ending = 0;
    setState('over');
    hideBanner();
    cancelDrags();
    var isBest = score > best;
    if (isBest) { best = score; lsSet(KEY_BEST, best); }
    elOverScore.textContent = String(score);
    elOverBest.textContent = String(best);
    elOverNew.hidden = !isBest;
    elOverH.textContent = isBest ? 'New record!' : "Shift's over!";
    var quip;
    if (score < 100) { quip = 'Every great wrapper starts in the stockroom.'; }
    else if (score < 400) { quip = 'Nice shift. The sleigh is filling up.'; }
    else if (score < 900) { quip = 'Tidy work. The foreman is impressed.'; }
    else { quip = 'Legendary wrapping. Take the rest of the night off.'; }
    elOverQuip.textContent = quip;
    elOverStats.textContent = sorted + (sorted === 1 ? ' gift' : ' gifts') + ' sorted \u00b7 best streak ' + bestStreak + ' \u00b7 wave ' + wave;
    refreshBest();
    ovOver.hidden = false;
    overIdle = 1.6;
    say('Shift over. Score ' + score + '. Best ' + best + '.');
    if (isBest && score > 0) { sfx.best(); }
    try { btnAgain.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
  }

  function refreshBest() {
    if (!elBestLine || !elBest) { return; }
    elBestLine.firstChild.nodeValue = best > 0 ? 'Best score: ' : 'No best score yet';
    elBest.textContent = best > 0 ? String(best) : '';
  }

  function pauseGame() {
    if (state !== 'playing' || ending > 0) { return; }
    setState('paused');
    cancelDrags();
    stopLoop();
    render();
    ovPause.hidden = false;
    say('Paused');
    try { btnResume.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
  }

  function resumeGame(e) {
    if (state !== 'paused') { return; }
    audioWake(e);
    ovPause.hidden = true;
    setState('playing');
    try { if (doc.activeElement && doc.activeElement.blur) { doc.activeElement.blur(); } } catch (err) { /* ignore */ }
    startLoop();
  }

  function strike(kind, x, y) {
    if (ending > 0 || strikes >= 3) { return; }
    strikes++; streak = 0; waveClean = false;
    if (beltHold < 0.95) { beltHold = 0.95; }
    if (!reduced) { shakeT = 0.3; }
    spawnPop(kind === 0 ? 'Too slow!' : 'Wrong sack!', '', x, y, 2, true);
    burst(x, y, 9, 2, 6, L.u * 2.2, 0);
    if (kind === 0) { chuteFlash = 1; sfx.fall(); } else { sfx.bad(); }
    setMood(2, 1.4);
    try {
      if (navigator.vibrate && navigator.userActivation && navigator.userActivation.hasBeenActive) { navigator.vibrate(40); }
    } catch (e) { /* ignore */ }
    updateHud();
    if (strikes >= 3) {
      ending = 1.25;
      phase = 'done';
      cancelDrags();
      clearSelection();
      hideBanner();
      sfx.over();
    } else {
      say('Slip ' + strikes + ' of 3.');
    }
  }

  function scoreSort(g, s) {
    sorted++; streak++;
    if (streak > bestStreak) { bestStreak = streak; }
    var mult = 1 + Math.min(4, (streak / 5) | 0);
    var pts = 10 * mult;
    if (g.quick) { pts += 5; }
    if (g.fragile) { pts += 5 * mult; }
    if (g.mystery) { pts += g.lucky ? 30 : 10; }
    score += pts;
    var mx = s.x, my = s.y - L.sh * 0.34;
    burst(mx, my, 9, 0, TYPES[s.type].pc, L.u * 4.2, L.u * 2.6);
    burst(mx, my, 4, 1, 0, L.u * 2.6, L.u * 1.2);
    spawnPop(g.lucky ? 'Lucky!' : '', '+' + pts, mx, my - L.u * 0.12, g.lucky || mult > 1 ? 1 : 0, g.lucky);
    sfx.good(streak);
    if (streak % 5 === 0 && streak <= 20) {
      spawnPop('Streak', '\u00d7' + mult, L.elfX, L.elfY - L.elfH * (1 - L.elfCrop) - L.u * 0.1, 1, true);
      setMood(1, 1.1);
      burst(L.elfX, L.elfY - L.elfH * 0.7, 12, 0, -1, L.u * 4.5, L.u * 3);
    }
    updateHud();
  }

  function arrive(g) {
    var s = g.sack;
    if (g.ok) {
      s.bulge = 1;
      if (state === 'playing') { scoreSort(g, s); }
      else { burst(s.x, s.y - L.sh * 0.34, 5, 0, TYPES[s.type].pc, L.u * 3.4, L.u * 2.2); }
      g.on = false;
    } else {
      s.shake = 1;
      g.st = ST_REJECT; g.t = 0; g.dur = 0.66;
      var dx = L.W / 2 - s.x, dy = L.H / 2 - s.y, m = Math.sqrt(dx * dx + dy * dy) || 1;
      g.vx = dx / m * L.u * 3 + rnd(-30, 30); g.vy = -L.u * 6.6;
      g.revealed = true; g.spin = (dx > 0 ? 1 : -1) * 7;
      if (state === 'playing') { strike(1, s.x, s.y - L.sh * 0.5); }
    }
  }

  function sendGift(g, s) {
    if (g.fragile && !g.wrapped) { refuse(g); return false; }
    g.st = ST_FLY; g.t = 0; g.fx = g.x; g.fy = g.y; g.sack = s; g.sel = false;
    g.ok = (s.type === g.type);
    g.quick = g.p < 0.42;
    g.lucky = g.mystery && !g.revealed && g.ok;
    var dx = s.x - g.x, dy = (s.y - L.sh * 0.3) - g.y;
    g.dur = clamp(Math.sqrt(dx * dx + dy * dy) / (L.u * 26), 0.17, 0.3);
    g.spin = dx >= 0 ? 1 : -1;
    g.squash = 0.6;
    s.sentAt = time;
    if (state === 'playing') { sfx.send(); }
    return true;
  }

  function refuse(g) {
    g.wob = 1;
    spawnPop('Wrap me first!', '', g.x, g.y - L.u * 0.9, 2, false);
    sfx.nope();
  }

  function wrapGift(g) {
    if (!g.fragile || g.wrapped) { return; }
    g.wrapped = true; g.squash = 1;
    burst(g.x, g.y, 10, 2, 0, L.u * 2.4, 0);
    burst(g.x, g.y, 4, 1, 0, L.u * 2.4, L.u);
    sfx.wrap();
  }

  function revealGift(g) {
    g.revealed = true; g.squash = 1;
    burst(g.x, g.y, 8, 1, 1, L.u * 3, L.u * 0.6);
    burst(g.x, g.y, 5, 2, 0, L.u * 1.6, 0);
    if (state === 'playing') { sfx.reveal(); }
  }

  function startFall(g) {
    g.st = ST_FALL; g.t = 0; g.dur = 0.4; g.fx = g.x; g.fy = g.y; g.sel = false;
    if (state === 'playing') { strike(0, L.chx, L.chy - L.u * 0.4); }
  }

  /* A tap on a sack, or its key: send the picked gift, or the one nearest the end. */
  function tapSack(s) {
    var g = selectedGift();
    /* the front gift counts once it has rolled out from under the machine: nobody should
       lose a slip to a gift they could not see yet */
    if (!g && front && front.p * L.len > L.u * 0.9) { g = front; }
    if (!g || (g.st !== ST_BELT && g.st !== ST_RETURN)) {
      s.bulge = Math.max(s.bulge, 0.35);
      return;
    }
    sendGift(g, s);
  }

  function keyWrap() {
    var pick = null;
    for (var k = 0; k < MAX_GIFTS; k++) {
      var g = gifts[k];
      if (g.on && g.fragile && !g.wrapped && g.st === ST_BELT && (!pick || g.p > pick.p)) { pick = g; }
    }
    if (pick) { wrapGift(pick); }
  }

  /* ---------------------------------------------------------------- update */

  function updatePlay(dt) {
    if (ending > 0) {
      beltMoving = false;
      ending -= dt;
      if (ending <= 0) { finishGame(); }
      return;
    }
    if (beltHold > 0) { beltHold -= dt; }
    beltMoving = beltHold <= 0;
    if (phase === 'intro') {
      phaseT -= dt;
      if (phaseT <= 0) { phase = 'run'; spawnTimer = 0.15; }
    } else if (phase === 'run') {
      if (beltMoving) {
        spawnTimer -= dt;
        if (onBelt === 0 && spawnTimer > RUSH_GAP) { spawnTimer = RUSH_GAP; }
        if (spawnTimer <= 0) {
          if (spawnGift(false)) {
            spawnLeft--;
            spawnTimer = gapT;
            if (cfg.swapMid && waveSpawned === (cfg.n >> 1) && spawnLeft > 0) {
              beltHold = 1.5;
              doSwap();
              showBanner('Swap!', 'Two sacks trade places', 1.4);
            }
          } else {
            spawnTimer = 0.2;
          }
          if (spawnLeft <= 0) { phase = 'drain'; }
        }
      }
    } else if (phase === 'drain') {
      var busy = false;
      for (var k = 0; k < MAX_GIFTS; k++) { if (gifts[k].on) { busy = true; break; } }
      if (!busy) {
        phase = 'beat'; phaseT = 0.9;
        if (waveClean) {
          var bonus = 20 + wave * 10;
          score += bonus;
          spawnPop('Clean wave!', '+' + bonus, L.vertical ? L.x0 : L.x0 + L.len * 0.5, L.vertical ? L.y0 + L.len * 0.5 : L.y0, 1, true);
          setMood(1, 1);
          updateHud();
        }
      }
    } else if (phase === 'beat') {
      phaseT -= dt;
      if (phaseT <= 0) { startWave(wave + 1); }
    }
  }

  /* Title screen: the belt runs by itself and shows how sorting looks. */
  function updateDemo(dt) {
    beltMoving = true; beltT = 9;
    demoTimer -= dt;
    if (demoTimer <= 0) { demoTimer = 2.6; spawnGift(true); }
    for (var k = 0; k < MAX_GIFTS; k++) {
      var g = gifts[k];
      if (g.on && g.st === ST_BELT && g.p > 0.6) {
        var s = sackOfType(g.type);
        if (s) { sendGift(g, s); }
      }
    }
  }

  function updateGifts(dt) {
    var dp = beltMoving ? dt / beltT : 0, k, g, e, s;
    front = null; onBelt = 0;
    for (k = 0; k < MAX_GIFTS; k++) {
      g = gifts[k];
      if (!g.on) { continue; }
      if (g.squash > 0) { g.squash -= dt * 5; if (g.squash < 0) { g.squash = 0; } }
      if (g.wob > 0) { g.wob -= dt * 2.2; if (g.wob < 0) { g.wob = 0; } }
      if (g.st === ST_BELT) {
        g.p += dp;
        if (g.mystery && !g.revealed && g.p >= 0.5) { revealGift(g); }
        g.x = L.gx0 + (L.x1 - L.gx0) * g.p; g.y = L.gy0 + (L.y1 - L.gy0) * g.p;
        g.scale = 1; g.rot = 0; g.alpha = 1;
        if (g.p >= 1) { g.p = 1; startFall(g); continue; }
        onBelt++;
        if (!front || g.p > front.p) { front = g; }
      } else if (g.st === ST_HELD) {
        g.p += dp; if (g.p > 1) { g.p = 1; }
        if (g.mystery && !g.revealed && g.p >= 0.5) { revealGift(g); }
        e = 1 - Math.exp(-dt * 38);
        g.rot = clamp((g.hx - g.x) * 0.012, -0.4, 0.4);
        g.x += (g.hx - g.x) * e; g.y += (g.hy - g.y) * e;
        if (g.squash < 0.3) { g.squash = 0.3; }
        g.scale = 1.1;
        onBelt++;
      } else if (g.st === ST_RETURN) {
        g.p += dp;
        g.t += dt;
        e = g.t >= g.dur ? 1 : easeOut(g.t / g.dur);
        var bx = L.gx0 + (L.x1 - L.gx0) * Math.min(g.p, 1), by = L.gy0 + (L.y1 - L.gy0) * Math.min(g.p, 1);
        g.x = g.fx + (bx - g.fx) * e; g.y = g.fy + (by - g.fy) * e;
        g.scale = 1.1 - 0.1 * e; g.rot *= 0.8;
        onBelt++;
        if (g.t >= g.dur) {
          g.st = ST_BELT;
          if (g.p >= 1) { g.p = 1; startFall(g); continue; }
        }
        if (!front || g.p > front.p) { front = g; }
      } else if (g.st === ST_FLY) {
        g.t += dt;
        e = g.t / g.dur; if (e > 1) { e = 1; }
        s = g.sack;
        var ex = s.x, ey = s.y - L.sh * 0.3;
        var mx = (g.fx + ex) / 2, my = Math.min(g.fy, ey) - Math.max(L.u * 0.8, Math.abs(ex - g.fx) * 0.3);
        var om = 1 - e;
        g.x = om * om * g.fx + 2 * om * e * mx + e * e * ex;
        g.y = om * om * g.fy + 2 * om * e * my + e * e * ey;
        g.scale = e < 0.5 ? 1.1 : 1.1 - (e - 0.5) * 1.1;
        g.rot = g.spin * e * 0.7;
        if (e >= 1) { arrive(g); }
      } else if (g.st === ST_REJECT) {
        g.t += dt;
        g.vy += L.u * 26 * dt;
        g.x += g.vx * dt; g.y += g.vy * dt;
        g.rot += g.spin * dt;
        g.scale = 0.8;
        e = g.t / g.dur;
        g.alpha = e > 0.55 ? Math.max(0, 1 - (e - 0.55) / 0.45) : 1;
        if (e >= 1) { g.on = false; }
      } else if (g.st === ST_FALL) {
        g.t += dt;
        e = g.t / g.dur; if (e > 1) { e = 1; }
        var q = easeOut(e);
        g.x = g.fx + (L.chx - g.fx) * q; g.y = g.fy + (L.chy - g.fy) * q;
        g.scale = 1 - 0.72 * e; g.rot = e * 1.6; g.alpha = e > 0.7 ? 1 - (e - 0.7) / 0.3 : 1;
        if (e >= 1) {
          g.on = false;
          burst(L.chx, L.chy, 6, 2, 0, L.u * 1.6, 0);
        }
      }
    }
  }

  function updateSacks(dt) {
    for (var k = 0; k < 4; k++) {
      var s = sacks[k];
      if (!s.on) { continue; }
      if (s.bulge > 0) { s.bulge -= dt * 2.9; if (s.bulge < 0) { s.bulge = 0; } }
      if (s.shake > 0) { s.shake -= dt * 2.3; if (s.shake < 0) { s.shake = 0; } }
      if (s.appear < 1) { s.appear += dt * 2.6; if (s.appear > 1) { s.appear = 1; } }
      var tx = slots[s.slot].x, ty = slots[s.slot].y;
      if (s.swapT >= 0) {
        s.swapT += dt / SWAP_TIME;
        if (s.swapT >= 1) {
          s.swapT = -1; s.x = tx; s.y = ty; s.bulge = 0.5;
        } else {
          var e = easeInOut(s.swapT), dx = tx - s.fx, dy = ty - s.fy;
          var arc = Math.sin(Math.PI * e) * s.arc;
          s.x = s.fx + dx * e - dy * arc;
          s.y = s.fy + dy * e + dx * arc;
        }
      } else {
        s.x = tx; s.y = ty;
      }
    }
  }

  function updateFx(dt) {
    var k, p, q;
    for (k = 0; k < MAX_PARTS; k++) {
      p = parts[k];
      if (!p.on) { continue; }
      p.life -= dt;
      if (p.life <= 0) { p.on = false; continue; }
      p.vy += p.grav * dt;
      p.vx *= (1 - 1.6 * dt);
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.rot += p.vr * dt;
    }
    for (k = 0; k < MAX_POPS; k++) {
      q = pops[k];
      if (!q.on) { continue; }
      q.t += dt;
      if (q.t >= q.dur) { q.on = false; }
    }
    if (elf.t > 0) { elf.t -= dt; if (elf.t <= 0) { elf.mood = 0; } }
    elf.blink -= dt;
    if (elf.blink < -0.14) { elf.blink = rnd(1.8, 4.6); }
    if (chuteFlash > 0) { chuteFlash -= dt * 2.2; if (chuteFlash < 0) { chuteFlash = 0; } }
    if (bannerT > 0) { bannerT -= dt; if (bannerT <= 0) { hideBanner(); } }
    if (shakeT > 0) {
      shakeT -= dt;
      var m = shakeT > 0 ? shakeT / 0.3 * 7 : 0;
      canvas.style.transform = shakeT > 0 ? 'translate3d(' + (Math.sin(time * 71) * m).toFixed(1) + 'px,' + (Math.cos(time * 57) * m * 0.7).toFixed(1) + 'px,0)' : '';
      shaking = shakeT > 0;
    } else if (shaking) {
      canvas.style.transform = ''; shaking = false;
    }
  }

  function update(dt) {
    time += dt;
    if (state === 'playing') { updatePlay(dt); }
    else if (state === 'title') { updateDemo(dt); }
    else { beltMoving = false; }
    if (state === 'over') { overIdle -= dt; }
    var target = beltMoving ? 1 : 0;
    beltVis += (target - beltVis) * (1 - Math.exp(-dt * 12));
    beltOffset = (beltOffset + beltVis * (L.len / beltT) * dt) % L.period;
    updateGifts(dt);
    updateSacks(dt);
    updateFx(dt);
  }

  /* ---------------------------------------------------------------- render */

  var DASH = [5, 6], NODASH = [];

  function drawGift(g) {
    var d = L.dpr, gs = SPR.gs, half = gs / 2;
    var spr = (g.mystery && !g.revealed) ? SPR.mystery[g.shape] : SPR.gift[g.type][g.shape];
    var sq = reduced ? g.squash * 0.4 : g.squash;
    var sx = g.scale * (1 + 0.17 * sq), sy = g.scale * (1 - 0.15 * sq);
    var rot = g.rot;
    if (g.wob > 0) { rot += Math.sin(time * 38) * 0.17 * g.wob; }
    if (g.fragile && !g.wrapped && g.st === ST_BELT && !reduced) { rot += Math.sin(time * 19 + g.seed) * 0.05; }
    var cs = Math.cos(rot), sn = Math.sin(rot);
    ctx.setTransform(d * sx * cs, d * sx * sn, -d * sy * sn, d * sy * cs, d * g.x, d * g.y);
    ctx.globalAlpha = g.alpha;
    ctx.drawImage(spr, -half, -half, gs, gs);
    if (g.fragile) { ctx.drawImage(g.wrapped ? SPR.bubble[g.shape] : SPR.tape[g.shape], -half, -half, gs, gs); }
  }

  function drawSack(s) {
    var b = s.bulge, m = L.sm;
    var osc = b > 0 ? b * Math.cos((1 - b) * 10) : 0;
    if (reduced) { osc *= 0.4; }
    var ap = s.appear < 1 ? Math.max(0.01, easeBack(s.appear)) : 1;
    var sx = (1 + 0.2 * osc) * ap, sy = (1 - 0.15 * osc) * ap;
    var dw = (L.sw + m * 2) * sx, dh = (L.sh + m * 2) * sy;
    var x = s.x + (s.shake > 0 ? Math.sin(time * 62) * L.u * 0.09 * s.shake : 0);
    ctx.drawImage(SPR.sack[s.type], x - dw / 2, s.y + L.sh / 2 + m * sy - dh, dw, dh);
  }

  function drawElf() {
    var pose = elf.mood === 1 ? 2 : (elf.mood === 2 ? 3 : (elf.blink < 0 ? 1 : 0));
    var spr = SPR.elf[pose];
    if (!spr) { return; }
    var w = L.elfW, h = L.elfH, bob = reduced ? 0 : Math.sin(time * 2.6) * 0.014, hop = 0, jit = 0;
    if (!reduced && elf.mood === 1) { hop = Math.abs(Math.sin(elf.t * 9)) * L.u * 0.2; }
    if (!reduced && elf.mood === 2 && elf.t > 1) { jit = Math.sin(time * 48) * L.u * 0.035; }
    if (L.elfCrop > 0) {
      var f = 1 - L.elfCrop, dh = h * f * (1 + bob * 2 + hop / (h * f) * 0.5);
      ctx.drawImage(spr, 0, 0, spr.width, spr.height * f, L.elfX - w / 2 + jit, L.elfY - dh, w, dh);
    } else {
      var hh = h * (1 + bob);
      ctx.drawImage(spr, L.elfX - w / 2 + jit, L.elfY - hh - hop, w, hh);
    }
  }

  function render() {
    var d = L.dpr, u = L.u, k, g, s, p, q;
    if (!SPR.strip) { return; }
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.globalAlpha = 1;
    ctx.drawImage(bg, 0, 0, L.W, L.H);

    /* moving belt */
    var off = beltOffset % L.period;
    if (L.vertical) {
      ctx.drawImage(SPR.strip, 0, (L.period - off) * d, SPR.strip.width, L.len * d, L.x0 - L.innerW / 2, L.y0, L.innerW, L.len);
    } else {
      ctx.drawImage(SPR.strip, (L.period - off) * d, 0, L.len * d, SPR.strip.height, L.x0, L.y0 - L.innerW / 2, L.len, L.innerW);
    }

    /* twinkling bulbs */
    if (!reduced) {
      var gw = u * 1.4;
      for (k = 0; k < nBulbs; k++) {
        var b = bulbs[k], a = 0.3 + 0.34 * Math.sin(time * b.sp + b.ph);
        if (a > 0.03) { ctx.globalAlpha = a; ctx.drawImage(SPR.glow[b.c], b.x - gw / 2, b.y - gw / 2, gw, gw); }
      }
      ctx.globalAlpha = 1;
    }
    if (chuteFlash > 0) {
      ctx.globalAlpha = chuteFlash;
      ctx.drawImage(SPR.red, L.chx - u * 1.5, L.chy - u * 1.5, u * 3, u * 3);
      ctx.globalAlpha = 1;
    }

    var playing = state === 'playing' || state === 'paused';

    /* marker under the gift that keys and sack taps will send */
    var picked = playing ? selectedGift() : null;
    if (playing && front && !picked && ending <= 0) {
      var urgent = front.p > 0.78;
      ctx.lineWidth = urgent ? 3.5 : 2.5;
      ctx.strokeStyle = urgent ? 'rgba(255,125,143,.95)' : 'rgba(242,193,78,.75)';
      ctx.beginPath();
      ctx.arc(front.x, front.y + u * 0.06, u * (0.66 + (reduced ? 0 : 0.035 * Math.sin(time * (urgent ? 15 : 6)))), 0, TAU);
      ctx.stroke();
    }
    /* where a held gift will drop back to */
    for (k = 0; k < MAX_GIFTS; k++) {
      g = gifts[k];
      if (g.on && g.st === ST_HELD) {
        ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(248,245,238,.4)';
        ctx.setLineDash(DASH);
        ctx.beginPath(); ctx.arc(L.gx0 + (L.x1 - L.gx0) * g.p, L.gy0 + (L.y1 - L.gy0) * g.p, u * 0.5, 0, TAU); ctx.stroke();
        ctx.setLineDash(NODASH);
      }
    }

    drawElf();

    for (k = 0; k < 4; k++) { s = sacks[k]; if (s.on && s.swapT < 0) { drawSack(s); } }
    for (k = 0; k < 4; k++) { s = sacks[k]; if (s.on && s.swapT >= 0) { drawSack(s); } }
    if (showKeys && playing && SPR.key.length) {
      for (k = 0; k < 4; k++) {
        if (sackAtSlot(k)) {
          ctx.drawImage(SPR.key[k], slots[k].x - SPR.kw / 2, slots[k].y + L.sh / 2 - SPR.kh * 0.62, SPR.kw, SPR.kh);
        }
      }
    }

    /* gifts on the belt, then the machine hood that they slide out from */
    for (k = 0; k < MAX_GIFTS; k++) {
      g = gifts[k];
      if (g.on && (g.st === ST_BELT || g.st === ST_RETURN || g.st === ST_FALL)) { drawGift(g); }
    }
    ctx.setTransform(d, 0, 0, d, 0, 0); ctx.globalAlpha = 1;
    if (L.vertical) {
      ctx.drawImage(SPR.hood, L.x0 - L.hoodW / 2, L.y0 - L.hoodBack, L.hoodW, L.hoodLen + L.hoodTail);
    } else {
      ctx.drawImage(SPR.hood, L.x0 - L.hoodBack, L.y0 - L.hoodW / 2, L.hoodLen + L.hoodTail, L.hoodW);
    }
    /* hints that ride with gifts */
    for (k = 0; k < MAX_GIFTS; k++) {
      g = gifts[k];
      if (!g.on || (g.st !== ST_BELT && g.st !== ST_RETURN)) { continue; }
      if (g.fragile && !g.wrapped && g.p * L.len > u * 1.05) {
        var ty = g.y - SPR.gs * 0.5 - SPR.tap.h * 0.55 + (reduced ? 0 : Math.sin(time * 6 + g.seed) * 2.5);
        ctx.drawImage(SPR.tap, g.x - SPR.tap.w / 2, ty, SPR.tap.w, SPR.tap.h);
      }
      if (g === picked) {
        ctx.lineWidth = 3.5; ctx.strokeStyle = '#f2c14e';
        ctx.setLineDash(DASH); ctx.lineDashOffset = reduced ? 0 : -time * 22;
        ctx.beginPath(); ctx.arc(g.x, g.y, u * 0.78, 0, TAU); ctx.stroke();
        ctx.setLineDash(NODASH); ctx.lineDashOffset = 0;
      }
    }
    for (k = 0; k < MAX_GIFTS; k++) {
      g = gifts[k];
      if (g.on && (g.st === ST_FLY || g.st === ST_REJECT)) { drawGift(g); }
    }
    for (k = 0; k < MAX_GIFTS; k++) {
      g = gifts[k];
      if (g.on && g.st === ST_HELD) { drawGift(g); }
    }
    ctx.setTransform(d, 0, 0, d, 0, 0);

    /* particles */
    for (k = 0; k < MAX_PARTS; k++) {
      p = parts[k];
      if (!p.on) { continue; }
      var life = p.life / p.max;
      ctx.fillStyle = PCOL[p.c];
      if (p.kind === 0) {
        ctx.globalAlpha = life < 0.4 ? life / 0.4 : 1;
        var pw = p.size * Math.abs(Math.cos(p.rot)) + 1.5;
        ctx.fillRect(p.x - pw / 2, p.y - p.size / 2, pw, p.size);
      } else if (p.kind === 1) {
        ctx.globalAlpha = life;
        var pr = p.size * (0.4 + life * 0.6);
        ctx.fillRect(p.x - pr, p.y - pr * 0.2, pr * 2, pr * 0.4);
        ctx.fillRect(p.x - pr * 0.2, p.y - pr, pr * 0.4, pr * 2);
      } else {
        ctx.globalAlpha = life * 0.5;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (1.7 - life * 0.9), 0, TAU); ctx.fill();
      }
    }

    /* score pop-ups */
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    for (k = 0; k < MAX_POPS; k++) {
      q = pops[k];
      if (!q.on) { continue; }
      var e = q.t / q.dur;
      ctx.globalAlpha = e < 0.1 ? e / 0.1 : (e > 0.7 ? (1 - e) / 0.3 : 1);
      var py = q.y - easeOut(e) * u * (reduced ? 0.4 : 1);
      /* stop under the score row instead of drifting behind it */
      if (py < L.hudH + 18) { py = L.hudH + 18; }
      ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(6,13,24,.88)';
      ctx.fillStyle = POPCOL[q.c];
      if (q.text) {
        ctx.font = q.big ? fontBig : fontSmall;
        ctx.strokeText(q.text, q.x - q.w2 / 2, py);
        ctx.fillText(q.text, q.x - q.w2 / 2, py);
      }
      if (q.tail) {
        ctx.font = q.big ? fontNumBig : fontNum;
        ctx.strokeText(q.tail, q.x + q.w1 / 2 + (q.text ? u * 0.07 : 0), py);
        ctx.fillText(q.tail, q.x + q.w1 / 2 + (q.text ? u * 0.07 : 0), py);
      }
    }
    ctx.globalAlpha = 1;
  }

  /* ------------------------------------------------------------------ loop */

  var running = false, rafId = 0, lastTs = 0;

  function frame(ts) {
    rafId = 0;
    if (!running) { return; }
    var dt = (ts - lastTs) / 1000;
    lastTs = ts;
    if (dt > 0.05) { dt = 0.05; }
    if (dt < 0) { dt = 0; }
    update(dt);
    render();
    if (state === 'over' && overIdle <= 0) { running = false; return; }
    if (running) { rafId = win.requestAnimationFrame(frame); }
  }

  function startLoop() {
    if (running || doc.hidden) { return; }
    running = true;
    lastTs = win.performance && performance.now ? performance.now() : 0;
    rafId = win.requestAnimationFrame(function (ts) { lastTs = ts; rafId = win.requestAnimationFrame(frame); });
  }

  function stopLoop() {
    running = false;
    if (rafId) { win.cancelAnimationFrame(rafId); rafId = 0; }
  }

  /* ----------------------------------------------------------------- input */

  function findDrag(id) {
    for (var k = 0; k < MAX_DRAGS; k++) { if (drags[k].id === id) { return drags[k]; } }
    return null;
  }

  function freeDrag(d) {
    d.id = -1; d.gift = null; d.mode = 0;
    var any = false;
    for (var k = 0; k < MAX_DRAGS; k++) { if (drags[k].id !== -1 && drags[k].mode === 1) { any = true; } }
    if (!any) { canvas.classList.remove('is-dragging'); }
  }

  function returnGift(g) {
    if (g.on && g.st === ST_HELD) {
      g.st = ST_RETURN; g.t = 0; g.dur = 0.16; g.fx = g.x; g.fy = g.y;
    }
  }

  function cancelDrags() {
    for (var k = 0; k < MAX_DRAGS; k++) {
      var d = drags[k];
      if (d.id === -1) { continue; }
      if (d.gift) { returnGift(d.gift); }
      try { canvas.releasePointerCapture(d.id); } catch (e) { /* ignore */ }
      d.id = -1; d.gift = null; d.mode = 0;
    }
    canvas.classList.remove('is-dragging');
  }

  function pickGift(x, y) {
    var bestG = null, bestD = L.hitR * L.hitR;
    for (var k = 0; k < MAX_GIFTS; k++) {
      var g = gifts[k];
      if (!g.on || (g.st !== ST_BELT && g.st !== ST_RETURN)) { continue; }
      var dx = g.x - x, dy = g.y - y, dd = dx * dx + dy * dy;
      if (dd < bestD) { bestD = dd; bestG = g; }
    }
    return bestG;
  }

  function pickSack(x, y, radius) {
    var bestS = null, bestD = radius * radius;
    for (var k = 0; k < 4; k++) {
      var s = sacks[k];
      if (!s.on) { continue; }
      var dx = s.x - x, dy = s.y - y, dd = dx * dx + dy * dy;
      if (dd < bestD) { bestD = dd; bestS = s; }
    }
    return bestS;
  }

  /* Which sack does a swipe that starts at (ox, oy) and heads along (dx, dy) mean?
     A swipe across the belt picks by side, so "flick it left" works from anywhere on the
     belt; a swipe along the belt has to point at its sack. Null when it is too close to
     call: the gift then just hops back onto the belt, which is kinder than a guess. */
  function sackForSwipe(ox, oy, dx, dy) {
    var m = Math.sqrt(dx * dx + dy * dy);
    if (m < 0.001) { return null; }
    dx /= m; dy /= m;
    var along = dx * L.dirx + dy * L.diry, lat = dx * L.diry - dy * L.dirx;
    var sideways = Math.abs(lat) > Math.abs(along) * 0.8;
    var bestS = null, bestA = 9, nextA = 9;
    for (var k = 0; k < 4; k++) {
      var s = sacks[k];
      if (!s.on) { continue; }
      var sx = s.x - ox, sy = s.y - oy, sm = Math.sqrt(sx * sx + sy * sy);
      if (sm < 1) { return s; }
      if (sideways) {
        /* only the sacks on that side of the belt */
        var slat = sx * L.diry - sy * L.dirx;
        if (slat * lat <= 0 || Math.abs(slat) < L.u * 0.6) { continue; }
      }
      var a = Math.acos(clamp((sx * dx + sy * dy) / sm, -1, 1));
      if (a < bestA) { nextA = bestA; bestA = a; bestS = s; } else if (a < nextA) { nextA = a; }
    }
    if (!bestS || bestA > (sideways ? 1.4 : 0.74)) { return null; }
    /* between two sacks the nearer one has to win by a clear 6 degrees. A slip costs far
       more than a second try, so a close call is never guessed. */
    if (nextA - bestA < 0.1) { return null; }
    return bestS;
  }

  function onDown(e) {
    if (state !== 'playing' || ending > 0) { return; }
    if (e.pointerType === 'mouse' && e.button !== 0) { return; }
    if (e.cancelable) { e.preventDefault(); }
    audioWake(e);
    var x = e.clientX - stageX, y = e.clientY - stageY;
    var g = pickGift(x, y);
    if (g) {
      var d = findDrag(-1);
      if (!d) { return; }
      d.id = e.pointerId; d.gift = g; d.sx = x; d.sy = y; d.lx = x; d.ly = y;
      d.lt = e.timeStamp; d.t0 = e.timeStamp; d.vx = 0; d.vy = 0; d.moved = 0;
      d.touch = e.pointerType === 'touch';
      if (g.fragile && !g.wrapped) {
        /* the touch itself wraps it, at once; it cannot be carried in the same move */
        d.mode = 2;
        d.ox = 0; d.oy = 0;
        wrapGift(g);
        clearSelection(); g.sel = true;
      } else {
        d.mode = 1;
        d.ox = g.x - x; d.oy = g.y - y;
        g.st = ST_HELD; g.hx = g.x; g.hy = g.y; g.squash = 1;
        canvas.classList.add('is-dragging');
        sfx.grab();
      }
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      return;
    }
    var s = pickSack(x, y, L.dropR);
    if (!s) { clearSelection(); return; }
    /* a second tap straight after a gift went in is almost always a slip of the finger */
    if (time - s.sentAt > 0.24) { tapSack(s); }
  }

  function onMove(e) {
    var d = findDrag(e.pointerId);
    if (!d) { return; }
    var x = e.clientX - stageX, y = e.clientY - stageY;
    var dt = e.timeStamp - d.lt;
    if (dt > 0) {
      var k = dt > 40 ? 1 : 0.55;
      d.vx += ((x - d.lx) / dt * 1000 - d.vx) * k;
      d.vy += ((y - d.ly) / dt * 1000 - d.vy) * k;
      d.lt = e.timeStamp;
    }
    d.lx = x; d.ly = y;
    var mx = x - d.sx, my = y - d.sy, m = Math.sqrt(mx * mx + my * my);
    if (m > d.moved) { d.moved = m; }
    if (d.mode === 1 && d.gift && d.gift.st === ST_HELD) {
      /* on a touch screen the gift lifts a little so the finger does not hide it */
      var lift = d.touch ? Math.min(d.moved, L.u * 0.4) : 0;
      d.gift.hx = clamp(x + d.ox, L.u * 0.4, L.W - L.u * 0.4);
      d.gift.hy = clamp(y + d.oy - lift, L.u * 0.4, L.H - L.u * 0.4);
    }
  }

  function onUp(e) {
    var d = findDrag(e.pointerId);
    if (!d) { return; }
    var g = d.gift, mode = d.mode;
    var x = e.clientX - stageX, y = e.clientY - stageY;
    var stale = e.timeStamp - d.lt > 90;
    var vx = stale ? 0 : d.vx, vy = stale ? 0 : d.vy;
    var moved = d.moved, quickTap = (e.timeStamp - d.t0) < 450 && moved < (d.touch ? 14 : 7);
    /* the swipe as the finger drew it, and where the gift sat when it was picked up */
    var mx = x - d.sx, my = y - d.sy, gx = d.sx + d.ox, gy = d.sy + d.oy;
    try { canvas.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    freeDrag(d);
    if (!g || !g.on || state !== 'playing' || ending > 0) { if (g) { returnGift(g); } return; }
    if (mode === 2 || g.st !== ST_HELD) { return; }

    /* 1. dropped on a sack */
    var s = pickSack(g.hx, g.hy, L.dropR) || pickSack(x, y, L.dropR);
    /* 2. flicked, or carried a good way and let go: read the direction of the swipe */
    if (!s) {
      var sp = Math.sqrt(vx * vx + vy * vy), far2 = mx * mx + my * my;
      var flick = sp > Math.max(240, L.u * 4.5) && far2 > Math.max(144, L.u * L.u * 0.05);
      var carried = !quickTap && far2 > L.u * L.u * 1.1;
      if (flick || carried) {
        s = sackForSwipe(gx, gy, mx, my);
        if (!s) { g.wob = 0.7; }      /* a little shrug: "which sack?" */
      }
    }
    if (s) {
      sendGift(g, s);
      return;
    }
    returnGift(g);
    if (quickTap) {
      var was = g.sel;
      clearSelection();
      g.sel = !was;
    }
  }

  function onCancel(e) {
    var d = findDrag(e.pointerId);
    if (!d) { return; }
    if (d.gift) { returnGift(d.gift); }
    freeDrag(d);
  }

  function arrowSlot(key) {
    var dir = -1;
    switch (key) {
      case 'ArrowLeft': case 'Left': case 'a': case 'A': dir = 0; break;
      case 'ArrowRight': case 'Right': case 'd': case 'D': dir = 1; break;
      case 'ArrowDown': case 'Down': case 's': case 'S': dir = 2; break;
      case 'ArrowUp': case 'Up': case 'w': case 'W': dir = 3; break;
      default: return -1;
    }
    return (L.vertical ? VSLOT : HSLOT)[dir];
  }

  function onKey(e) {
    if (e.altKey || e.ctrlKey || e.metaKey) { return; }
    var k = e.key, tag = e.target && e.target.tagName;
    var onControl = tag === 'BUTTON' || tag === 'A';
    if (k === 'm' || k === 'M') { if (!e.repeat) { toggleMute(e); } return; }
    if (state === 'playing') {
      if (k === 'p' || k === 'P' || k === 'Escape' || k === 'Esc') { e.preventDefault(); pauseGame(); return; }
      if (onControl && (k === ' ' || k === 'Enter' || k === 'Spacebar')) { return; }
      var slot = -1;
      if (k.length === 1 && k >= '1' && k <= '4') { slot = k.charCodeAt(0) - 49; } else { slot = arrowSlot(k); }
      if (slot >= 0) {
        e.preventDefault();
        if (e.repeat || ending > 0) { return; }
        audioWake(e);
        if (!showKeys) { showKeys = true; }
        var s = sackNearSlot(slot);
        if (s) { tapSack(s); }
        return;
      }
      if (k === ' ' || k === 'Spacebar') {
        e.preventDefault();
        if (!e.repeat && ending <= 0) { audioWake(e); keyWrap(); }
      }
    } else if (state === 'paused') {
      if (k === 'p' || k === 'P' || k === 'Escape' || k === 'Esc') { e.preventDefault(); resumeGame(e); }
    } else if ((k === 'Enter' || k === ' ' || k === 'Spacebar') && !onControl && !e.repeat) {
      /* title or game over, and the focus has wandered off the button */
      if (state === 'title' || (state === 'over' && overIdle <= 0.8)) { e.preventDefault(); startGame(e); }
    }
  }

  /* ------------------------------------------------------------------ boot */

  function swallow(e) { if (e.cancelable) { e.preventDefault(); } }

  function bind() {
    canvas.addEventListener('pointerdown', onDown);
    win.addEventListener('pointermove', onMove);
    win.addEventListener('pointerup', onUp);
    win.addEventListener('pointercancel', onCancel);
    /* A pointer that goes away without an "up" (capture lost, window switched) must not
       leave a gift hanging in the air: it would hold up the whole wave. */
    canvas.addEventListener('lostpointercapture', onCancel);
    win.addEventListener('blur', cancelDrags);
    /* No scrolling, pinching, long-press menus or text selection on the play surface. */
    canvas.addEventListener('touchstart', swallow, { passive: false });
    canvas.addEventListener('touchmove', swallow, { passive: false });
    canvas.addEventListener('contextmenu', swallow);
    canvas.addEventListener('dblclick', swallow);
    canvas.addEventListener('selectstart', swallow);
    doc.addEventListener('gesturestart', function (e) { if (state === 'playing') { swallow(e); } });
    win.addEventListener('keydown', onKey);

    btnPlay.addEventListener('click', startGame);
    btnAgain.addEventListener('click', startGame);
    btnRestart.addEventListener('click', startGame);
    btnResume.addEventListener('click', resumeGame);
    btnPause.addEventListener('click', function (e) {
      if (e.detail > 0) { btnPause.blur(); }
      pauseGame();
    });
    btnMute.addEventListener('click', function (e) {
      if (e.detail > 0) { btnMute.blur(); }
      toggleMute(e);
    });

    doc.addEventListener('visibilitychange', function () {
      if (doc.hidden) {
        if (state === 'playing') { pauseGame(); }
        stopLoop();
        try { if (AC && AC.state === 'running' && AC.suspend) { quiet(AC.suspend()); } } catch (e) { /* ignore */ }
      } else if (state === 'title' || state === 'playing' || (state === 'over' && overIdle > 0)) {
        startLoop();
      } else {
        render();
      }
    });
    win.addEventListener('pagehide', function () { bankBest(); if (state === 'playing') { pauseGame(); } stopLoop(); });
    win.addEventListener('pageshow', function () { if (state === 'title') { startLoop(); } });
    win.addEventListener('resize', scheduleLayout);
    win.addEventListener('orientationchange', scheduleLayout);
    if (win.visualViewport && win.visualViewport.addEventListener) { win.visualViewport.addEventListener('resize', scheduleLayout); }
    try {
      if (win.ResizeObserver) {
        var ro = new win.ResizeObserver(scheduleLayout);
        ro.observe(stage);
        if (header) { ro.observe(header); }
      }
    } catch (e) { /* resize events still work */ }
    win.addEventListener('storage', function (e) {
      if (e && e.key === KEY_MUTED) { muted = e.newValue === '1'; applyMute(); }
    });
    onMq(mqMotion, function () { reduced = !!mqMotion.matches; if (reduced) { canvas.style.transform = ''; shakeT = 0; } });
    onMq(mqKeys, function () { showKeys = !!mqKeys.matches; if (elKeysHint) { elKeysHint.hidden = !showKeys; } });
    try {
      if (doc.fonts && doc.fonts.ready && doc.fonts.ready.then) {
        doc.fonts.ready.then(function () { readFonts(); fontsDirty = true; scheduleLayout(); });
      }
    } catch (e2) { /* fallback fonts are fine */ }
  }

  function init() {
    best = parseInt(lsGet(KEY_BEST), 10);
    if (!(best > 0)) { best = 0; }
    readFonts();
    applyMute();
    refreshBest();
    if (elKeysHint) { elKeysHint.hidden = !showKeys; }
    doLayout();
    /* the title screen shows two sacks and a slow belt */
    for (var k = 0; k < 4; k++) {
      sacks[k].type = k; sacks[k].slot = k; sacks[k].on = k < 2; sacks[k].appear = 1;
      sacks[k].x = slots[k].x; sacks[k].y = slots[k].y;
    }
    nSacks = 2;
    demoTimer = 0.4;
    setState('title');
    bind();
    render();
    startLoop();
    try { btnPlay.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
  }

  win.__game = {
    state: function () { return state; },
    score: function () { return score; },
    /* A snapshot for automated playtests: positions are in page (client) pixels. */
    peek: function () {
      var out = { state: state, score: score, best: best, strikes: strikes, streak: streak, wave: wave, phase: phase, vertical: L.vertical, u: L.u, running: running, gifts: [], sacks: [] };
      var k;
      for (k = 0; k < MAX_GIFTS; k++) {
        var g = gifts[k];
        if (g.on) {
          out.gifts.push({ id: g.id, type: TYPES[g.type].id, p: g.p, st: g.st, x: g.x + stageX, y: g.y + stageY, fragile: g.fragile, wrapped: g.wrapped, mystery: g.mystery, revealed: g.revealed, sel: g.sel });
        }
      }
      for (k = 0; k < 4; k++) {
        var s = sacks[k];
        if (s.on) { out.sacks.push({ type: TYPES[s.type].id, slot: s.slot, x: s.x + stageX, y: s.y + stageY }); }
      }
      return out;
    }
  };

  try {
    init();
  } catch (err) {
    /* Leave the page usable: the title panel and its links are plain HTML. */
    if (win.console && console.warn) { console.warn('Wrap Rush could not start', err); }
  }
})();
