/*
 * North Pole Lodge - Fireside (fireside/fireside.js)
 *
 * A fireplace to leave running in the corner of the room. Everything on screen
 * is drawn here, in code. The picture is built from a few stacked layers so
 * that the browser's compositor does the heavy lifting:
 *
 *   #fs-ambient  the room by moonlight            painted once per resize
 *   #fs-lit      the same room by firelight       painted once per resize; its
 *                                                 opacity follows the flames
 *   #fs-bloom    a soft warm haze around the fire (a CSS gradient, opacity only)
 *   #fs-fire     the flames: a 128 x 112 heat simulation, palette-mapped at
 *                twice that size and stretched smooth by CSS
 *   #fs-logs     the front logs and andirons      painted once per resize
 *   #fs-fx       embers, twinkle lights, candle flames, coal glow, window snow
 *
 * The loop runs at about 30 frames a second, allocates nothing per frame and
 * stops whenever the page is hidden.
 *
 * Storage keys: npl.fireside.sound ("1"/"0"), npl.fireside.volume (0-100),
 * npl.fireside.size (embers|cozy|roaring). npl.muted is read, never written.
 *
 * For tests: window.__fireside = { running(), fps(), state(), sleepIn(), poke() }
 */
(function () {
  'use strict';

  var win = window;
  var doc = document;
  var TAU = Math.PI * 2;
  var OVERSCAN = 6;          /* matches the -6px inset of .fs-stage */
  var IDLE_MS = 4000;
  var SIZE_NAMES = ['embers', 'cozy', 'roaring'];
  var SIZE_LABELS = ['Embers', 'Cozy', 'Roaring'];

  /* ---- Small helpers ---------------------------------------------------- */

  function $(id) { return doc.getElementById(id); }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function smooth(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }
  function safely(fn) { try { return fn(); } catch (err) { return undefined; } }
  function loadPref(key) { try { return win.localStorage.getItem(key); } catch (err) { return null; } }
  function savePref(key, value) { try { win.localStorage.setItem(key, value); } catch (err) { /* private browsing */ } }

  /* A small seeded random number generator, so the stones and pine needles
     land in the same places every time the scene is repainted. */
  function mulberry(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function tint(col, f) {
    return 'rgb(' + (clamp(col[0] * f, 0, 255) | 0) + ',' + (clamp(col[1] * f, 0, 255) | 0) + ',' + (clamp(col[2] * f, 0, 255) | 0) + ')';
  }

  function rrect(c, x, y, w, h, r) {
    if (w < 0) { w = 0; }
    if (h < 0) { h = 0; }
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    c.beginPath();
    c.moveTo(x + r, y);
    c.lineTo(x + w - r, y);
    c.quadraticCurveTo(x + w, y, x + w, y + r);
    c.lineTo(x + w, y + h - r);
    c.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    c.lineTo(x + r, y + h);
    c.quadraticCurveTo(x, y + h, x, y + h - r);
    c.lineTo(x, y + r);
    c.quadraticCurveTo(x, y, x + r, y);
    c.closePath();
  }

  /* The firebox opening: straight sides under a low elliptical arch. The same
     shape is given to #fs-firebox as a CSS border-radius. */
  function archPath(c, x, y, w, h, rise) {
    c.beginPath();
    c.moveTo(x, y + h);
    c.lineTo(x, y + rise);
    c.ellipse(x + w / 2, y + rise, w / 2, rise, 0, Math.PI, TAU);
    c.lineTo(x + w, y + h);
    c.closePath();
  }

  /* ---- Elements --------------------------------------------------------- */

  var body = doc.body;
  var stage = $('fs-stage');
  var ambientCv = $('fs-ambient');
  var litCv = $('fs-lit');
  var bloomEl = $('fs-bloom');
  var fireboxEl = $('fs-firebox');
  var fireCv = $('fs-fire');
  var logsCv = $('fs-logs');
  var fxCv = $('fs-fx');
  var controlsEl = $('fs-controls');
  var gridEl = $('fs-grid');
  var statusEl = $('fs-status');
  var statusText = $('fs-status-text');
  var stokeBtn = $('fs-stoke');
  var soundBtn = $('fs-sound');
  var soundLabel = $('fs-sound-label');
  var volumeEl = $('fs-volume');
  var fullBtn = $('fs-full');
  var fullLabel = $('fs-full-label');
  var liveEl = $('fs-live');
  var headerEl = doc.querySelector('[data-lodge-header]');

  /* ---- State ------------------------------------------------------------ */

  var calm = false;            /* the visitor prefers reduced motion */
  var sizeIndex = 1;           /* 0 embers, 1 cozy, 2 roaring */
  var level = 2;               /* eased position in the presets below (1..3) */
  var sleepMinutes = 0;
  var sleepAt = 0;             /* epoch ms when the timer runs out, 0 = no timer */
  var sleepStart = 0;          /* epoch ms when the fade began */
  var sleepFadeMs = 75000;
  var sleeping = false;        /* fading down, or already down */
  var asleep = false;          /* fully down */
  var sleepMix = 0;            /* 0 awake .. 1 asleep */
  var soundOn = false;
  var volume = 0.6;

  var ambientCtx = null;
  var litCtx = null;
  var fireCtx = null;
  var logsCtx = null;
  var fxc = null;
  var lightCv = null;
  var lightCtx = null;
  var canDraw = false;

  /* Geometry of the scene, in CSS pixels of the stage. Filled by layout(). */
  var G = {
    ok: false, W: 0, H: 0, k: 0, cx: 0,
    floorH: 0, floorY: 0, FW: 0, SW: 0, sx: 0,
    hearthH: 0, surH: 0, surTop: 0, mantelT: 0, mantelY: 0, mantelX: 0,
    OW: 0, OH: 0, ox: 0, oy: 0, rise: 0, fbBottom: 0, ring: 0,
    fireH: 0, logsH: 0, stockH: 0, bulbR: 0,
    wreath: false, wreathX: 0, wreathY: 0, wreathR: 0,
    sides: false,
    winX: 0, winY: 0, winW: 0, winH: 0, winF: 0,
    treeX: 0, treeBase: 0, treeH: 0, treeW: 0,
    panes: [], candles: []
  };
  var sceneScale = 1;
  var fxScale = 1;

  /* ---- Layout ----------------------------------------------------------- */

  function layout() {
    var W = stage.clientWidth;
    var H = stage.clientHeight;
    if (W < 120 || H < 120) {
      return false;
    }

    /* Keep the hearth clear of the control panel: the floor is at least as
       deep as the panel is tall. */
    var zone = 0;
    safely(function () {
      var r = gridEl.getBoundingClientRect();
      if (r.height > 0) {
        zone = (win.innerHeight || (H - OVERSCAN * 2)) - r.top + 16;
      }
    });

    var k = clamp((H / W - 0.8) / 0.75, 0, 1);      /* 0 landscape .. 1 portrait */
    var floorH = Math.max(H * lerp(0.12, 0.19, k), zone + OVERSCAN);
    floorH = Math.min(floorH, H * 0.34);
    var floorY = H - floorH;

    var FW = Math.min((W - OVERSCAN * 2) * 0.94, floorY * 1.02);   /* mantel width */
    var SW = FW * 0.9;                                             /* stone surround */
    var surH = Math.min(FW * lerp(0.6, 0.86, k), floorY * 0.57);
    var hearthH = FW * 0.03;
    var mantelT = FW * 0.058;
    var cx = W / 2;
    var fbBottom = floorY - hearthH;
    var surTop = fbBottom - surH;
    var mantelY = surTop - mantelT;
    var OW = SW * lerp(0.54, 0.64, k);
    var OH = surH * lerp(0.72, 0.68, k);

    G.W = W; G.H = H; G.k = k; G.cx = cx;
    G.floorH = floorH; G.floorY = floorY;
    G.FW = FW; G.SW = SW; G.sx = cx - SW / 2;
    G.hearthH = hearthH; G.surH = surH; G.surTop = surTop;
    G.mantelT = mantelT; G.mantelY = mantelY; G.mantelX = cx - FW / 2;
    G.OW = OW; G.OH = OH; G.ox = cx - OW / 2; G.oy = fbBottom - OH;
    G.rise = Math.min(OH * 0.36, OW * 0.35);
    G.fbBottom = fbBottom;
    G.ring = SW * 0.06;
    G.fireH = OW * GH / GW;
    G.logsH = OW * 0.3;
    G.stockH = Math.min(FW * 0.2, (surH - OH) * 0.92);
    G.bulbR = Math.max(1.5, FW * 0.0078);

    /* Wreath on the chimney breast, if there is room above the mantel. */
    var gap = FW * 0.04;
    var topM = OVERSCAN + Math.max(14, H * 0.035) + (k > 0.5 ? 50 : 0);
    var d = Math.min(FW * lerp(0.42, 0.5, k), mantelY - gap - topM);
    G.wreath = d >= 46;
    G.wreathR = d / 2;
    G.wreathX = cx;
    G.wreathY = mantelY - gap - d / 2;

    /* Candles along the mantel shelf. */
    var cs = Math.min(FW, (mantelY - OVERSCAN - 10) / 0.2);
    var shelf = mantelY - mantelT * 0.1;
    G.candles.length = 0;
    addCandle(cx - FW * 0.375, shelf, cs * 0.13, cs * 0.036, 0);
    addCandle(cx - FW * 0.31, shelf, cs * 0.085, cs * 0.04, 1);
    addCandle(cx + FW * 0.335, shelf, cs * 0.105, cs * 0.038, 2);
    addCandle(cx + FW * 0.395, shelf, cs * 0.065, cs * 0.04, 0);

    /* A window to the left and a little tree to the right when the room is
       wide enough to have walls either side of the chimney. */
    var side = (W - FW) / 2;
    G.sides = side > 118 && k < 0.6;
    G.panes.length = 0;
    if (G.sides) {
      var off = Math.min(side * 0.5, H * 0.34);
      var ww = Math.min(side * 0.56, H * 0.27);
      var wh = ww * 1.32;
      G.winW = ww; G.winH = wh; G.winF = ww * 0.075;
      G.winX = cx - FW / 2 - off - ww / 2;
      G.winY = clamp(floorY * 0.5 - wh / 2, OVERSCAN + G.winF * 2 + 8, floorY - wh - G.winF * 4);
      var mw = G.winF * 0.55;
      var pw = (ww - mw) / 2;
      var ph = (wh - mw * 2) / 3;
      var px, py;
      for (py = 0; py < 3; py++) {
        for (px = 0; px < 2; px++) {
          G.panes.push(G.winX + px * (pw + mw), G.winY + py * (ph + mw), pw, ph);
        }
      }
      G.treeH = Math.min(floorY * 0.74, side * 1.72);
      G.treeW = G.treeH * 0.5;
      G.treeX = cx + FW / 2 + off;
      G.treeBase = floorY + floorH * 0.2;
    }

    /* Backing resolution. The painted room is capped at about 4 megapixels
       and the moving layer at about 1.3, however large the screen. */
    var dpr = Math.min(win.devicePixelRatio || 1, 2);
    sceneScale = dpr;
    if (W * H * sceneScale * sceneScale > 4.2e6) {
      sceneScale = Math.sqrt(4.2e6 / (W * H));
    }
    fxScale = Math.min(dpr, 1.5);
    if (W * H * fxScale * fxScale > 1.3e6) {
      fxScale = Math.sqrt(1.3e6 / (W * H));
    }

    /* Place the firebox and the bloom. */
    var fs = fireboxEl.style;
    var pct = (G.rise / OH * 100).toFixed(2) + '%';
    fs.left = G.ox.toFixed(2) + 'px';
    fs.top = G.oy.toFixed(2) + 'px';
    fs.width = OW.toFixed(2) + 'px';
    fs.height = OH.toFixed(2) + 'px';
    fs.borderRadius = '50% 50% 0 0 / ' + pct + ' ' + pct + ' 0 0';
    fireCv.style.height = G.fireH.toFixed(2) + 'px';
    logsCv.style.height = G.logsH.toFixed(2) + 'px';

    var bw = FW * 1.9;
    var bh = FW * 1.5;
    var bs = bloomEl.style;
    bs.left = (cx - bw / 2).toFixed(1) + 'px';
    bs.top = (fbBottom - OW * 0.2 - bh / 2).toFixed(1) + 'px';
    bs.width = bw.toFixed(1) + 'px';
    bs.height = bh.toFixed(1) + 'px';

    G.ok = true;
    return true;
  }

  function addCandle(x, baseY, h, w, kind) {
    G.candles.push({ x: x, base: baseY, h: h, w: w, kind: kind, fy: baseY - h - w * 0.3, s: Math.max(5, w * 1.3) });
  }

  /* ---- Painting the room (once per resize) ------------------------------ */

  var STONES = [[172, 162, 151], [154, 145, 136], [186, 176, 163], [144, 134, 126], [166, 152, 136], [176, 164, 154]];
  var BULBS = [[255, 226, 170], [240, 70, 60], [70, 200, 110], [250, 186, 60], [96, 156, 250]];
  var tmpLights = [];          /* [x, y, glowRadius, colour] quads, gathered while painting */

  function addLight(x, y, r, ci) {
    tmpLights.push(x, y, r, ci);
  }

  function paintWall(c, rnd) {
    var W = G.W;
    var ph = clamp(G.H / 12, 34, 120);
    var base = [152, 113, 78];
    var y, yy, i, n, x, seg;
    c.fillStyle = '#6a4a30';
    c.fillRect(0, 0, W, G.floorY);
    for (y = -ph * 0.35; y < G.floorY; y += ph) {
      c.fillStyle = tint(base, 0.84 + rnd() * 0.26);
      c.fillRect(0, y, W, ph);
      /* grain */
      c.strokeStyle = 'rgba(58,34,18,0.2)';
      c.lineWidth = Math.max(1, ph * 0.018);
      for (i = 0; i < 4; i++) {
        yy = y + ph * (0.14 + 0.72 * rnd());
        seg = W / 5;
        c.beginPath();
        c.moveTo(0, yy);
        for (x = 0; x < W; x += seg) {
          c.quadraticCurveTo(x + seg * 0.5, yy + ph * 0.09 * (rnd() - 0.5), x + seg, yy + ph * 0.03 * (rnd() - 0.5));
        }
        c.stroke();
      }
      /* a knot now and then */
      if (rnd() < 0.55) {
        x = W * rnd();
        yy = y + ph * (0.3 + 0.4 * rnd());
        c.fillStyle = 'rgba(52,30,16,0.42)';
        c.beginPath();
        c.ellipse(x, yy, ph * 0.13, ph * 0.07, 0, 0, TAU);
        c.fill();
        c.strokeStyle = 'rgba(52,30,16,0.26)';
        c.beginPath();
        c.ellipse(x, yy, ph * 0.24, ph * 0.13, 0, 0, TAU);
        c.stroke();
      }
      /* butt joints, then the seam between this board and the next */
      n = 1 + ((rnd() * 2) | 0);
      c.fillStyle = 'rgba(28,15,8,0.5)';
      for (i = 0; i < n; i++) {
        c.fillRect(W * rnd(), y, Math.max(1.5, ph * 0.03), ph);
      }
      c.fillStyle = 'rgba(255,232,196,0.12)';
      c.fillRect(0, y, W, Math.max(1, ph * 0.03));
      c.fillStyle = 'rgba(24,12,6,0.62)';
      c.fillRect(0, y + ph - Math.max(1.5, ph * 0.045), W, Math.max(1.5, ph * 0.045));
    }
  }

  function paintFloor(c, rnd) {
    var W = G.W, y0 = G.floorY, h = G.floorH;
    var i, n = 6, ya, yb, x, vx = G.cx, vy = y0 - h * 1.6, t;
    var g = c.createLinearGradient(0, y0, 0, y0 + h);
    g.addColorStop(0, '#7d583a');
    g.addColorStop(1, '#8e6644');
    c.fillStyle = g;
    c.fillRect(0, y0, W, h);
    for (i = 0; i < n; i++) {
      ya = y0 + h * Math.pow(i / n, 1.5);
      yb = y0 + h * Math.pow((i + 1) / n, 1.5);
      c.fillStyle = 'rgba(' + (rnd() < 0.5 ? '255,236,205,' : '30,16,8,') + (0.03 + rnd() * 0.07).toFixed(3) + ')';
      c.fillRect(0, ya, W, yb - ya);
      c.fillStyle = 'rgba(24,12,6,0.55)';
      c.fillRect(0, ya, W, Math.max(1.2, h * 0.012));
      /* board ends, leaning towards a vanishing point behind the fire */
      c.strokeStyle = 'rgba(24,12,6,0.45)';
      c.lineWidth = Math.max(1.2, h * 0.012);
      for (x = W * (rnd() * 0.3 - 0.1); x < W * 1.1; x += W * (0.22 + rnd() * 0.3)) {
        t = (ya - vy) / (yb - vy);
        c.beginPath();
        c.moveTo(vx + (x - vx) * t, ya);
        c.lineTo(x, yb);
        c.stroke();
      }
    }
    /* skirting board along the foot of the wall */
    var sb = Math.max(6, G.H * 0.02);
    c.fillStyle = '#5a3a22';
    c.fillRect(0, y0 - sb, W, sb);
    c.fillStyle = 'rgba(255,232,196,0.16)';
    c.fillRect(0, y0 - sb, W, Math.max(1, sb * 0.14));
    c.fillStyle = 'rgba(14,7,3,0.5)';
    c.fillRect(0, y0 - Math.max(1, sb * 0.12), W, Math.max(1, sb * 0.12));
  }

  function paintRug(c) {
    var rx = Math.min(G.FW * 0.47, (G.W - OVERSCAN * 2) * 0.46);
    var ry = Math.min(G.floorH * 0.34, G.FW * 0.1);
    var cy = G.floorY + ry + G.floorH * 0.09;
    var x = G.cx, i, a;
    c.fillStyle = 'rgba(12,6,3,0.35)';
    c.beginPath(); c.ellipse(x, cy + ry * 0.1, rx * 1.02, ry * 1.06, 0, 0, TAU); c.fill();
    c.fillStyle = '#8f1b30';
    c.beginPath(); c.ellipse(x, cy, rx, ry, 0, 0, TAU); c.fill();
    c.strokeStyle = '#e3bd6a';
    c.lineWidth = Math.max(1.5, ry * 0.07);
    c.beginPath(); c.ellipse(x, cy, rx * 0.9, ry * 0.86, 0, 0, TAU); c.stroke();
    c.fillStyle = '#a82339';
    c.beginPath(); c.ellipse(x, cy, rx * 0.8, ry * 0.74, 0, 0, TAU); c.fill();
    c.strokeStyle = '#f0e4cb';
    c.lineWidth = Math.max(1, ry * 0.04);
    c.beginPath(); c.ellipse(x, cy, rx * 0.56, ry * 0.5, 0, 0, TAU); c.stroke();
    /* a ring of cream dots */
    c.fillStyle = '#f0e4cb';
    for (i = 0; i < 28; i++) {
      a = i / 28 * TAU;
      c.beginPath();
      c.ellipse(x + Math.cos(a) * rx * 0.68, cy + Math.sin(a) * ry * 0.62, ry * 0.045, ry * 0.035, 0, 0, TAU);
      c.fill();
    }
    c.fillStyle = '#1e7350';
    c.beginPath(); c.ellipse(x, cy, rx * 0.4, ry * 0.34, 0, 0, TAU); c.fill();
    c.strokeStyle = '#e3bd6a';
    c.beginPath(); c.ellipse(x, cy, rx * 0.4, ry * 0.34, 0, 0, TAU); c.stroke();
  }

  function stone(c, x, y, w, h, m, rnd, lift) {
    if (w - 2 * m < 1 || h - 2 * m < 1) {
      return;
    }
    var col = STONES[(rnd() * STONES.length) | 0];
    var f = (0.88 + rnd() * 0.22) * lift;
    var r = Math.min(w, h) * 0.24;
    c.fillStyle = tint(col, f * 0.78);
    rrect(c, x + m, y + m, w - 2 * m, h - 2 * m, r);
    c.fill();
    c.fillStyle = tint(col, f);
    rrect(c, x + m, y + m, w - 2.8 * m, h - 3 * m, r);
    c.fill();
  }

  function stoneWall(c, x, y, w, h, rh, rnd, lift) {
    var m = Math.max(1, rh * 0.06);
    var yy = y - rnd() * rh * 0.4;
    var hh, xx, ww;
    c.save();
    c.beginPath();
    c.rect(x, y, w, h);
    c.clip();
    c.fillStyle = '#4b433d';
    c.fillRect(x, y, w, h);
    while (yy < y + h) {
      hh = rh * (0.8 + rnd() * 0.4);
      xx = x - rnd() * rh * 1.2;
      while (xx < x + w) {
        ww = rh * (1.1 + rnd() * 1.6);
        stone(c, xx, yy, ww, hh, m, rnd, lift);
        xx += ww;
      }
      yy += hh;
    }
    c.restore();
  }

  function paintChimney(c, rnd) {
    var inset = G.FW * 0.035;
    var x = G.sx + inset, w = G.SW - inset * 2, g;
    var sh = G.FW * 0.05;
    /* soft shadows the chimney breast throws on the wall either side */
    g = c.createLinearGradient(x - sh, 0, x, 0);
    g.addColorStop(0, 'rgba(10,5,2,0)');
    g.addColorStop(1, 'rgba(10,5,2,0.5)');
    c.fillStyle = g;
    c.fillRect(x - sh, 0, sh, G.floorY);
    g = c.createLinearGradient(x + w, 0, x + w + sh, 0);
    g.addColorStop(0, 'rgba(10,5,2,0.5)');
    g.addColorStop(1, 'rgba(10,5,2,0)');
    c.fillStyle = g;
    c.fillRect(x + w, 0, sh, G.floorY);

    stoneWall(c, x, -2, w, G.mantelY + 4, G.FW * 0.066, rnd, 0.94);
    /* round the edges of the breast a little */
    g = c.createLinearGradient(x, 0, x + w, 0);
    g.addColorStop(0, 'rgba(10,5,2,0.42)');
    g.addColorStop(0.06, 'rgba(10,5,2,0)');
    g.addColorStop(0.94, 'rgba(10,5,2,0)');
    g.addColorStop(1, 'rgba(10,5,2,0.42)');
    c.fillStyle = g;
    c.fillRect(x, 0, w, G.mantelY);
  }

  function paintSurround(c, rnd) {
    var x = G.sx, y = G.surTop, w = G.SW, h = G.surH, g;
    var hx = G.cx - (G.SW / 2 + G.FW * 0.045), hw = G.SW + G.FW * 0.09;
    var i, n, a0, a1, t, key, m, hh, yy;

    /* hearth slab */
    c.fillStyle = 'rgba(10,5,2,0.45)';
    c.fillRect(hx - 2, G.floorY, hw + 4, G.hearthH * 0.5);
    c.fillStyle = '#7d736b';
    rrect(c, hx, G.fbBottom, hw, G.hearthH, G.hearthH * 0.2);
    c.fill();
    c.fillStyle = '#a79d92';
    c.fillRect(hx, G.fbBottom, hw, Math.max(1.5, G.hearthH * 0.28));
    c.fillStyle = 'rgba(40,32,27,0.7)';
    n = 7;
    for (i = 1; i < n; i++) {
      c.fillRect(hx + hw * (i / n) + (rnd() - 0.5) * hw * 0.03, G.fbBottom, Math.max(1, G.hearthH * 0.08), G.hearthH);
    }

    /* wall shadow either side of the surround */
    g = c.createLinearGradient(x - G.FW * 0.03, 0, x, 0);
    g.addColorStop(0, 'rgba(10,5,2,0)');
    g.addColorStop(1, 'rgba(10,5,2,0.55)');
    c.fillStyle = g;
    c.fillRect(x - G.FW * 0.03, y, G.FW * 0.03, h);
    g = c.createLinearGradient(x + w, 0, x + w + G.FW * 0.03, 0);
    g.addColorStop(0, 'rgba(10,5,2,0.55)');
    g.addColorStop(1, 'rgba(10,5,2,0)');
    c.fillStyle = g;
    c.fillRect(x + w, y, G.FW * 0.03, h);

    stoneWall(c, x, y, w, h, G.FW * 0.074, rnd, 1.04);

    /* the ring of stones around the opening: jambs, wedges and a keystone */
    t = G.ring;
    m = Math.max(1, t * 0.09);
    var ox = G.ox, OW = G.OW, rx = OW / 2, ry = G.rise;
    var ax = ox + rx, ay = G.oy + ry;
    c.fillStyle = '#4b433d';
    c.fillRect(ox - t, ay, t, G.fbBottom - ay);
    c.fillRect(ox + OW, ay, t, G.fbBottom - ay);
    yy = G.fbBottom;
    while (yy > ay + 1) {
      hh = Math.min(t * (1.5 + rnd() * 0.9), yy - ay);
      if (yy - hh - ay < t * 0.9) { hh = yy - ay; }
      stone(c, ox - t, yy - hh, t, hh, m, rnd, 1.06);
      stone(c, ox + OW, yy - hh, t, hh, m, rnd, 1.06);
      yy -= hh;
    }
    n = Math.max(7, Math.round((Math.PI * (rx + ry) / 2) / (t * 1.2)));
    if (n % 2 === 0) { n++; }
    for (i = 0; i < n; i++) {
      a0 = Math.PI + (i / n) * Math.PI;
      a1 = Math.PI + ((i + 1) / n) * Math.PI;
      key = i === (n - 1) / 2;
      var to = key ? t * 1.4 : t;
      c.beginPath();
      c.moveTo(ax + rx * Math.cos(a0), ay + ry * Math.sin(a0));
      c.lineTo(ax + (rx + to) * Math.cos(a0), ay + (ry + to) * Math.sin(a0));
      c.lineTo(ax + (rx + to) * Math.cos(a1), ay + (ry + to) * Math.sin(a1));
      c.lineTo(ax + rx * Math.cos(a1), ay + ry * Math.sin(a1));
      c.closePath();
      c.fillStyle = tint(STONES[(rnd() * STONES.length) | 0], (key ? 1.12 : 0.98) + rnd() * 0.14);
      c.fill();
      c.strokeStyle = '#4b433d';
      c.lineWidth = m * 1.6;
      c.lineJoin = 'round';
      c.stroke();
    }

    /* edges of the surround, and the shadow the mantel throws down it */
    g = c.createLinearGradient(x, 0, x + w, 0);
    g.addColorStop(0, 'rgba(10,5,2,0.4)');
    g.addColorStop(0.035, 'rgba(10,5,2,0)');
    g.addColorStop(0.965, 'rgba(10,5,2,0)');
    g.addColorStop(1, 'rgba(10,5,2,0.4)');
    c.fillStyle = g;
    c.fillRect(x, y, w, h);
    g = c.createLinearGradient(0, y, 0, y + G.FW * 0.07);
    g.addColorStop(0, 'rgba(10,5,2,0.62)');
    g.addColorStop(1, 'rgba(10,5,2,0)');
    c.fillStyle = g;
    c.fillRect(x, y, w, G.FW * 0.07);
  }

  function paintMantel(c, rnd) {
    var x = G.mantelX, y = G.mantelY, w = G.FW, t = G.mantelT, i, yy, g, bx;
    /* two corbels under the shelf */
    for (i = 0; i < 2; i++) {
      bx = i === 0 ? G.sx + G.SW * 0.014 : G.sx + G.SW * 0.986 - t * 0.66;
      c.fillStyle = '#4a2c17';
      rrect(c, bx + t * 0.12, y + t * 1.5, t * 0.42, t * 0.5, t * 0.12);
      c.fill();
      c.fillStyle = '#5b381e';
      rrect(c, bx, y + t * 0.9, t * 0.66, t * 0.72, t * 0.14);
      c.fill();
    }
    g = c.createLinearGradient(0, y, 0, y + t);
    g.addColorStop(0, '#8c5c32');
    g.addColorStop(0.5, '#74482a');
    g.addColorStop(1, '#55331c');
    c.fillStyle = g;
    rrect(c, x, y, w, t, t * 0.16);
    c.fill();
    c.save();
    rrect(c, x, y, w, t, t * 0.16);
    c.clip();
    c.strokeStyle = 'rgba(40,22,10,0.35)';
    c.lineWidth = Math.max(1, t * 0.04);
    for (i = 0; i < 7; i++) {
      yy = y + t * (0.22 + 0.7 * rnd());
      c.beginPath();
      c.moveTo(x, yy);
      c.bezierCurveTo(x + w * 0.3, yy + t * 0.2 * (rnd() - 0.5), x + w * 0.7, yy + t * 0.2 * (rnd() - 0.5), x + w, yy + t * 0.1 * (rnd() - 0.5));
      c.stroke();
    }
    c.fillStyle = 'rgba(20,10,4,0.4)';
    c.fillRect(x, y + t * 0.86, w, t * 0.14);
    c.restore();
    /* the shelf lip */
    c.fillStyle = '#a06e3e';
    rrect(c, x - t * 0.12, y - t * 0.1, w + t * 0.24, t * 0.3, t * 0.1);
    c.fill();
    c.fillStyle = 'rgba(255,232,190,0.22)';
    c.fillRect(x - t * 0.06, y - t * 0.1, w + t * 0.12, Math.max(1, t * 0.06));
  }

  var STOCKINGS = [
    { main: '#b81d38', alt: '#f2e9d8', cuff: '#f4efe4', pat: 0 },
    { main: '#1e7350', alt: '#e9c25a', cuff: '#f4efe4', pat: 1 },
    { main: '#ece2cc', alt: '#c41e3a', cuff: '#b81d38', pat: 2 },
    { main: '#d6a23c', alt: '#1e7350', cuff: '#f4efe4', pat: 3 }
  ];

  function stockingBody(c, u) {
    c.beginPath();
    c.moveTo(-0.25 * u, 0.2 * u);
    c.lineTo(-0.25 * u, 0.7 * u);
    c.quadraticCurveTo(-0.27 * u, u, 0.02 * u, u);
    c.lineTo(0.22 * u, u);
    c.quadraticCurveTo(0.46 * u, u, 0.46 * u, 0.8 * u);
    c.quadraticCurveTo(0.46 * u, 0.6 * u, 0.24 * u, 0.6 * u);
    c.quadraticCurveTo(0.13 * u, 0.6 * u, 0.13 * u, 0.48 * u);
    c.lineTo(0.13 * u, 0.2 * u);
    c.closePath();
  }

  function paintStocking(c, x, y, u, flip, st) {
    var i, j, yy, g;
    c.save();
    c.translate(x, y);
    if (flip) { c.scale(-1, 1); }
    /* hanging loop */
    c.strokeStyle = '#d8c9a8';
    c.lineWidth = Math.max(1.2, u * 0.028);
    c.beginPath();
    c.moveTo(-0.06 * u, 0.18 * u);
    c.lineTo(-0.06 * u, -0.02 * u);
    c.stroke();
    /* soft shadow on the stone behind */
    c.save();
    c.translate(u * 0.05, u * 0.05);
    stockingBody(c, u);
    c.fillStyle = 'rgba(10,5,2,0.4)';
    c.fill();
    c.restore();

    stockingBody(c, u);
    c.fillStyle = st.main;
    c.fill();
    c.save();
    stockingBody(c, u);
    c.clip();
    c.fillStyle = st.alt;
    c.strokeStyle = st.alt;
    if (st.pat === 0) {                       /* stripes */
      for (yy = 0.4; yy < 1.0; yy += 0.2) {
        c.fillRect(-0.4 * u, yy * u, u, 0.075 * u);
      }
    } else if (st.pat === 1) {                /* dots */
      for (i = 0; i < 6; i++) {
        for (j = 0; j < 6; j++) {
          c.beginPath();
          c.arc((-0.2 + j * 0.15 + (i % 2) * 0.075) * u, (0.4 + i * 0.12) * u, 0.03 * u, 0, TAU);
          c.fill();
        }
      }
    } else if (st.pat === 2) {                /* zigzags */
      c.lineWidth = 0.045 * u;
      c.lineJoin = 'miter';
      for (i = 0; i < 2; i++) {
        yy = (0.42 + i * 0.16) * u;
        c.beginPath();
        c.moveTo(-0.3 * u, yy);
        for (j = 0; j < 8; j++) {
          c.lineTo((-0.3 + (j + 1) * 0.075) * u, yy + (j % 2 === 0 ? 0.07 : 0) * u);
        }
        c.stroke();
      }
      c.beginPath(); c.arc(0.34 * u, 0.82 * u, 0.15 * u, 0, TAU); c.fill();
      c.beginPath(); c.arc(-0.16 * u, 0.92 * u, 0.15 * u, 0, TAU); c.fill();
    } else {                                  /* candy slants */
      c.lineWidth = 0.06 * u;
      for (i = 0; i < 9; i++) {
        c.beginPath();
        c.moveTo((-0.6 + i * 0.17) * u, 1.05 * u);
        c.lineTo((-0.25 + i * 0.17) * u, 0.3 * u);
        c.stroke();
      }
    }
    g = c.createLinearGradient(-0.25 * u, 0, 0.46 * u, 0);
    g.addColorStop(0, 'rgba(255,255,255,0.1)');
    g.addColorStop(0.35, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.3)');
    c.fillStyle = g;
    c.fillRect(-0.4 * u, 0, u, u * 1.1);
    c.restore();

    /* cuff */
    c.fillStyle = st.cuff;
    rrect(c, -0.3 * u, 0.13 * u, 0.48 * u, 0.18 * u, 0.07 * u);
    c.fill();
    c.fillStyle = 'rgba(0,0,0,0.14)';
    rrect(c, -0.3 * u, 0.24 * u, 0.48 * u, 0.07 * u, 0.035 * u);
    c.fill();
    c.restore();
  }

  function paintStockings(c) {
    var u = G.stockH * 0.94;
    var xs = [-0.385, -0.14, 0.14, 0.385];
    var i;
    for (i = 0; i < 4; i++) {
      paintStocking(c, G.cx + G.SW * xs[i], G.surTop + G.stockH * 0.03, u, i >= 2, STOCKINGS[i]);
    }
  }

  /* A strand of pine: a dark core, then three passes of short needles that
     angle forward off the strand the way a real sprig grows. */
  var PINE = [['#0e3020', 1.2, 5], ['#1d6642', 1.05, 4], ['#3f9c6c', 0.9, 2]];

  function pineStrand(c, pts, r, rnd) {
    var n = pts.length, i, p, j, a, len, x, y, pass, tan, side, k;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.strokeStyle = '#133a28';
    c.lineWidth = r * 1.25;
    c.beginPath();
    c.moveTo(pts[0], pts[1]);
    for (i = 2; i < n; i += 2) {
      c.lineTo(pts[i], pts[i + 1]);
    }
    c.stroke();
    c.lineWidth = Math.max(0.8, r * 0.15);
    for (p = 0; p < PINE.length; p++) {
      pass = PINE[p];
      c.strokeStyle = pass[0];
      c.beginPath();
      for (i = 0; i < n; i += 2) {
        k = i + 2 < n ? i : i - 2;
        tan = Math.atan2(pts[k + 3] - pts[k + 1], pts[k + 2] - pts[k]);
        for (j = 0; j < pass[2]; j++) {
          side = rnd() < 0.5 ? -1 : 1;
          a = tan + side * (0.45 + rnd() * 0.85);
          len = r * pass[1] * (0.7 + 0.5 * rnd());
          x = pts[i] + (rnd() - 0.5) * r * 0.5;
          y = pts[i + 1] + (rnd() - 0.5) * r * 0.5;
          c.moveTo(x, y);
          c.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
        }
      }
      c.stroke();
    }
  }

  function paintBow(c, x, y, s) {
    c.save();
    c.translate(x, y);
    c.fillStyle = '#a3182f';
    c.beginPath(); c.moveTo(0, 0); c.lineTo(-s * 0.62, s * 1.15); c.lineTo(-s * 0.16, s * 0.95); c.closePath(); c.fill();
    c.beginPath(); c.moveTo(0, 0); c.lineTo(s * 0.62, s * 1.15); c.lineTo(s * 0.16, s * 0.95); c.closePath(); c.fill();
    c.fillStyle = '#c9233f';
    c.beginPath();
    c.moveTo(0, 0);
    c.bezierCurveTo(-s * 0.5, -s * 0.8, -s * 1.25, -s * 0.5, -s * 1.05, 0);
    c.bezierCurveTo(-s * 1.2, s * 0.45, -s * 0.45, s * 0.5, 0, 0);
    c.fill();
    c.beginPath();
    c.moveTo(0, 0);
    c.bezierCurveTo(s * 0.5, -s * 0.8, s * 1.25, -s * 0.5, s * 1.05, 0);
    c.bezierCurveTo(s * 1.2, s * 0.45, s * 0.45, s * 0.5, 0, 0);
    c.fill();
    c.fillStyle = '#e4566c';
    c.beginPath(); c.arc(0, 0, s * 0.22, 0, TAU); c.fill();
    c.restore();
  }

  function paintBulb(c, x, y, ci) {
    var r = G.bulbR;
    c.fillStyle = tint(BULBS[ci], 0.62);
    c.beginPath();
    c.arc(x, y, r, 0, TAU);
    c.fill();
    addLight(x, y, r * 5, ci);
  }

  function paintBerries(c, x, y, r) {
    c.fillStyle = '#c41e3a';
    c.beginPath(); c.arc(x - r * 0.9, y, r, 0, TAU); c.fill();
    c.beginPath(); c.arc(x + r * 0.9, y + r * 0.2, r, 0, TAU); c.fill();
    c.fillStyle = '#e03a52';
    c.beginPath(); c.arc(x, y - r * 0.9, r, 0, TAU); c.fill();
  }

  function paintGarland(c, rnd) {
    var r = G.mantelT * 0.34;
    var x0 = G.mantelX + G.FW * 0.012, x1 = G.mantelX + G.FW * 0.988;
    var y0 = G.mantelY + G.mantelT * 0.1;
    var sag = G.mantelT * 0.66;
    var swags = 4, step = Math.max(1.5, r * 0.3);
    var pts = [], i, s, t, n, x, y, ci = 0, k;

    /* tails hanging off either end of the mantel */
    var tail = Math.min(G.FW * 0.13, G.surH * 0.4);
    n = Math.ceil(tail / step);
    for (k = 0; k < 2; k++) {
      pts.length = 0;
      for (i = 0; i <= n; i++) {
        t = i / n;
        pts.push((k === 0 ? x0 : x1) + Math.sin(t * 3) * r * 0.35 * (k === 0 ? 1 : -1), y0 + t * tail);
      }
      pineStrand(c, pts, r * lerp(1, 0.6, 0.5), rnd);
      paintBulb(c, (k === 0 ? x0 : x1) + r * 0.3, y0 + tail * 0.45, (k * 2 + 1) % 5);
      paintBulb(c, (k === 0 ? x0 : x1) - r * 0.2, y0 + tail * 0.86, (k * 2 + 3) % 5);
    }

    /* swags along the shelf */
    pts.length = 0;
    for (s = 0; s < swags; s++) {
      var ax = lerp(x0, x1, s / swags), bx = lerp(x0, x1, (s + 1) / swags);
      n = Math.ceil((bx - ax) / step);
      for (i = 0; i < n; i++) {
        t = i / n;
        pts.push(lerp(ax, bx, t), y0 + sag * 4 * t * (1 - t));
      }
    }
    pts.push(x1, y0);
    pineStrand(c, pts, r, rnd);

    /* bulbs and berries along the swags */
    var perSwag = G.FW > 520 ? 5 : 4;
    for (s = 0; s < swags; s++) {
      for (i = 0; i < perSwag; i++) {
        t = (i + 0.5) / perSwag;
        x = lerp(lerp(x0, x1, s / swags), lerp(x0, x1, (s + 1) / swags), t);
        y = y0 + sag * 4 * t * (1 - t) + (i % 2 === 0 ? -r * 0.35 : r * 0.4);
        paintBulb(c, x, y, ci % 5);
        ci += 2;
      }
      if (s > 0) {
        paintBow(c, lerp(x0, x1, s / swags), y0 + r * 0.2, r * 1.25);
      }
    }
    for (s = 0; s < swags; s++) {
      t = 0.5;
      paintBerries(c, lerp(lerp(x0, x1, s / swags), lerp(x0, x1, (s + 1) / swags), t) + r * 1.6, y0 + sag - r * 0.2, Math.max(1.4, r * 0.3));
    }
  }

  function paintWreath(c, rnd) {
    if (!G.wreath) {
      return;
    }
    var R = G.wreathR, x = G.wreathX, y = G.wreathY;
    var rr = R * 0.72, th = R * 0.24;
    var pts = [], i, a, n = Math.ceil(TAU * rr / Math.max(1.5, th * 0.3));
    /* nail and shadow */
    c.fillStyle = 'rgba(10,5,2,0.3)';
    c.beginPath();
    c.arc(x + R * 0.03, y + R * 0.06, R * 0.95, 0, TAU);
    c.arc(x + R * 0.03, y + R * 0.06, R * 0.5, 0, TAU, true);
    c.fill();
    for (i = 0; i <= n; i++) {
      a = i / n * TAU;
      pts.push(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    pineStrand(c, pts, th, rnd);
    n = 10;
    for (i = 0; i < n; i++) {
      a = (i + 0.5) / n * TAU - Math.PI / 2;
      if (i === 4 || i === 5) {       /* leave room for the bow */
        continue;
      }
      paintBulb(c, x + Math.cos(a) * rr * (i % 2 ? 1.08 : 0.92), y + Math.sin(a) * rr * (i % 2 ? 1.08 : 0.92), (i * 3) % 5);
    }
    for (i = 0; i < 4; i++) {
      a = i / 4 * TAU + 0.5;
      paintBerries(c, x + Math.cos(a) * rr, y + Math.sin(a) * rr, Math.max(1.4, th * 0.26));
    }
    paintBow(c, x, y + rr, th * 1.25);
  }

  var CANDLE_COLS = [['#f2e8d2', '#cbbf9f'], ['#b3203a', '#7e1428'], ['#e9dcc0', '#bfae8a']];

  function paintCandles(c) {
    var i, cd, g, col, w, h, x, y;
    for (i = 0; i < G.candles.length; i++) {
      cd = G.candles[i];
      col = CANDLE_COLS[cd.kind];
      w = cd.w; h = cd.h; x = cd.x - w / 2; y = cd.base - h;
      /* brass dish */
      c.fillStyle = '#7c5a22';
      c.beginPath(); c.ellipse(cd.x, cd.base, w * 1.05, w * 0.26, 0, 0, TAU); c.fill();
      c.fillStyle = '#c79a3f';
      c.beginPath(); c.ellipse(cd.x, cd.base - w * 0.1, w * 1.05, w * 0.22, 0, 0, TAU); c.fill();
      /* wax */
      g = c.createLinearGradient(x, 0, x + w, 0);
      g.addColorStop(0, col[1]);
      g.addColorStop(0.35, col[0]);
      g.addColorStop(1, col[1]);
      c.fillStyle = g;
      rrect(c, x, y, w, h - w * 0.1, w * 0.18);
      c.fill();
      /* the top glows a little: light soaks through the wax */
      g = c.createLinearGradient(0, y, 0, y + Math.min(h * 0.5, w * 1.6));
      g.addColorStop(0, 'rgba(255,214,140,0.5)');
      g.addColorStop(1, 'rgba(255,214,140,0)');
      c.fillStyle = g;
      rrect(c, x, y, w, Math.min(h * 0.5, w * 1.6), w * 0.18);
      c.fill();
      /* a drip, and the wick */
      c.fillStyle = col[0];
      rrect(c, x + w * 0.62, y + w * 0.1, w * 0.2, h * 0.3, w * 0.1);
      c.fill();
      c.strokeStyle = '#2a1a10';
      c.lineWidth = Math.max(1, w * 0.09);
      c.beginPath();
      c.moveTo(cd.x, y);
      c.lineTo(cd.x, y - w * 0.3);
      c.stroke();
    }
  }

  function paintWindowFrame(c) {
    var x = G.winX, y = G.winY, w = G.winW, h = G.winH, f = G.winF, i, g;
    /* frame */
    c.fillStyle = 'rgba(10,5,2,0.4)';
    rrect(c, x - f * 1.2, y - f * 0.9, w + f * 2.6, h + f * 2.6, f * 0.4);
    c.fill();
    g = c.createLinearGradient(x - f, 0, x + w + f, 0);
    g.addColorStop(0, '#7a4f2b');
    g.addColorStop(1, '#5e3a1f');
    c.fillStyle = g;
    rrect(c, x - f, y - f, w + f * 2, h + f * 2, f * 0.3);
    c.fill();
    c.fillStyle = 'rgba(255,232,190,0.16)';
    c.fillRect(x - f, y - f, w + f * 2, Math.max(1, f * 0.14));
    /* glazing bars are whatever shows between the panes */
    c.fillStyle = '#6a4425';
    c.fillRect(x, y, w, h);
    c.fillStyle = '#050a14';
    for (i = 0; i < G.panes.length; i += 4) {
      c.fillRect(G.panes[i], G.panes[i + 1], G.panes[i + 2], G.panes[i + 3]);
    }
    /* sill */
    c.fillStyle = '#5a391e';
    rrect(c, x - f * 1.9, y + h + f * 0.7, w + f * 3.8, f * 1.05, f * 0.3);
    c.fill();
    c.fillStyle = '#8a5d33';
    rrect(c, x - f * 1.9, y + h + f * 0.7, w + f * 3.8, f * 0.42, f * 0.2);
    c.fill();
  }

  function pine(c, x, base, h) {
    var i, w;
    for (i = 0; i < 3; i++) {
      w = h * (0.34 - i * 0.07);
      c.beginPath();
      c.moveTo(x - w, base - h * i * 0.26);
      c.lineTo(x, base - h * (0.5 + i * 0.25));
      c.lineTo(x + w, base - h * i * 0.26);
      c.closePath();
      c.fill();
    }
  }

  /* The view through the glass gives off its own (moon)light, so it is painted
     after the room lighting has been applied. */
  function paintWindowView(c) {
    var x = G.winX, y = G.winY, w = G.winW, h = G.winH, i, g, px, py, pw, ph;
    var rnd = mulberry(4242);
    c.save();
    c.beginPath();
    for (i = 0; i < G.panes.length; i += 4) {
      c.rect(G.panes[i], G.panes[i + 1], G.panes[i + 2], G.panes[i + 3]);
    }
    c.clip();
    g = c.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, '#07101f');
    g.addColorStop(0.6, '#102443');
    g.addColorStop(1, '#1a3559');
    c.fillStyle = g;
    c.fillRect(x, y, w, h);
    /* moon */
    g = c.createRadialGradient(x + w * 0.73, y + h * 0.17, 0, x + w * 0.73, y + h * 0.17, w * 0.55);
    g.addColorStop(0, 'rgba(170,196,250,0.42)');
    g.addColorStop(0.14, 'rgba(140,172,240,0.2)');
    g.addColorStop(1, 'rgba(120,160,240,0)');
    c.fillStyle = g;
    c.fillRect(x, y, w, h);
    c.fillStyle = '#d9e2f6';
    c.beginPath();
    c.arc(x + w * 0.73, y + h * 0.17, w * 0.058, 0, TAU);
    c.fill();
    c.fillStyle = 'rgba(214,226,250,0.8)';
    for (i = 0; i < 16; i++) {
      c.fillRect(x + w * rnd(), y + h * 0.55 * rnd(), Math.max(1, w * 0.008), Math.max(1, w * 0.008));
    }
    /* far hill with pines, then the near snowbank */
    c.fillStyle = '#2a4670';
    c.beginPath();
    c.moveTo(x, y + h * 0.72);
    c.quadraticCurveTo(x + w * 0.3, y + h * 0.6, x + w * 0.62, y + h * 0.7);
    c.quadraticCurveTo(x + w * 0.85, y + h * 0.76, x + w, y + h * 0.66);
    c.lineTo(x + w, y + h);
    c.lineTo(x, y + h);
    c.fill();
    c.fillStyle = '#0b1c30';
    pine(c, x + w * 0.14, y + h * 0.71, h * 0.2);
    pine(c, x + w * 0.3, y + h * 0.67, h * 0.26);
    pine(c, x + w * 0.44, y + h * 0.69, h * 0.17);
    pine(c, x + w * 0.86, y + h * 0.73, h * 0.3);
    c.fillStyle = '#5f80ae';
    c.beginPath();
    c.moveTo(x, y + h * 0.87);
    c.quadraticCurveTo(x + w * 0.5, y + h * 0.78, x + w, y + h * 0.9);
    c.lineTo(x + w, y + h);
    c.lineTo(x, y + h);
    c.fill();
    /* snow resting in the corner of each pane */
    c.fillStyle = 'rgba(206,222,244,0.9)';
    for (i = 0; i < G.panes.length; i += 4) {
      px = G.panes[i]; py = G.panes[i + 1]; pw = G.panes[i + 2]; ph = G.panes[i + 3];
      c.beginPath();
      c.moveTo(px, py + ph - pw * 0.1);
      c.quadraticCurveTo(px + pw * 0.3, py + ph - pw * 0.08, px + pw * 0.6, py + ph - pw * 0.025);
      c.quadraticCurveTo(px + pw * 0.85, py + ph - pw * 0.04, px + pw, py + ph - pw * 0.06);
      c.lineTo(px + pw, py + ph);
      c.lineTo(px, py + ph);
      c.fill();
    }
    c.restore();
  }

  function paintTree(c, rnd) {
    var x = G.treeX, b = G.treeBase, h = G.treeH, w = G.treeW;
    var tiers = 5, i, f, yb, yt, hw, g, s, n, sx0, sx1, a, r, j;

    /* soft shadow on the floor */
    c.fillStyle = 'rgba(10,5,2,0.4)';
    c.beginPath(); c.ellipse(x + w * 0.06, b, w * 0.5, h * 0.035, 0, 0, TAU); c.fill();
    /* trunk and skirt */
    c.fillStyle = '#4a2c1a';
    c.fillRect(x - w * 0.05, b - h * 0.12, w * 0.1, h * 0.12);
    c.fillStyle = '#9c1b31';
    c.beginPath(); c.ellipse(x, b - h * 0.008, w * 0.34, h * 0.03, 0, 0, TAU); c.fill();
    c.strokeStyle = '#f0e4cb';
    c.lineWidth = Math.max(1, h * 0.006);
    c.beginPath(); c.ellipse(x, b - h * 0.008, w * 0.34, h * 0.03, 0, 0, TAU); c.stroke();

    for (i = 0; i < tiers; i++) {
      f = i / (tiers - 1);
      yb = b - h * 0.085 - f * h * 0.6;
      yt = yb - h * lerp(0.32, 0.26, f);
      hw = w * 0.5 * lerp(1, 0.4, f);
      n = 6 - i;
      for (s = 0; s < 2; s++) {
        c.beginPath();
        c.moveTo(x, yt);
        c.quadraticCurveTo(x + hw * 0.3, yt + (yb - yt) * 0.6, x + hw, yb);
        for (j = 0; j < n; j++) {
          sx0 = x + hw - (j / n) * hw * 2;
          sx1 = x + hw - ((j + 1) / n) * hw * 2;
          c.quadraticCurveTo((sx0 + sx1) / 2, yb + h * 0.035, sx1, yb - (j === n - 1 ? 0 : h * 0.006));
        }
        c.quadraticCurveTo(x - hw * 0.3, yt + (yb - yt) * 0.6, x, yt);
        c.closePath();
        if (s === 0) {
          c.save();
          c.translate(0, h * 0.016);
          c.fillStyle = 'rgba(4,14,9,0.5)';
          c.fill();
          c.restore();
        } else {
          g = c.createLinearGradient(0, yt, 0, yb + h * 0.03);
          g.addColorStop(0, '#11392a');
          g.addColorStop(0.55, '#1f6644');
          g.addColorStop(1, '#35905f');
          c.fillStyle = g;
          c.fill();
          g = c.createLinearGradient(x - hw, 0, x + hw, 0);
          g.addColorStop(0, 'rgba(255,240,200,0.07)');
          g.addColorStop(0.4, 'rgba(0,0,0,0)');
          g.addColorStop(1, 'rgba(0,0,0,0.34)');
          c.fillStyle = g;
          c.fill();
        }
      }
    }

    /* baubles, then bulbs */
    var cols = ['#e9c25a', '#c41e3a', '#f0e4cb', '#d9793a'];
    for (i = 0; i < 12; i++) {
      f = (i + 0.3 + rnd() * 0.5) / 12;
      yt = b - h * 0.12 - f * h * 0.68;
      hw = w * 0.5 * (1 - f * 0.82) * 0.8;
      sx0 = x + ((i % 2) * 2 - 1) * hw * (0.2 + rnd() * 0.75);
      r = Math.max(1.6, w * 0.03);
      c.fillStyle = cols[i % 4];
      c.beginPath(); c.arc(sx0, yt, r, 0, TAU); c.fill();
      c.fillStyle = 'rgba(255,255,255,0.55)';
      c.beginPath(); c.arc(sx0 - r * 0.3, yt - r * 0.3, r * 0.3, 0, TAU); c.fill();
    }
    for (i = 0; i < 20; i++) {
      f = (i + rnd()) / 20;
      yt = b - h * 0.1 - f * h * 0.72;
      hw = w * 0.5 * (1 - f * 0.84) * 0.86;
      paintBulb(c, x + (rnd() * 2 - 1) * hw, yt, (i * 2) % 5);
    }

    /* star */
    yt = b - h * 0.085 - h * 0.6 - h * 0.26;
    r = w * 0.085;
    c.fillStyle = '#f2c14e';
    c.beginPath();
    for (i = 0; i < 10; i++) {
      a = -Math.PI / 2 + i * Math.PI / 5;
      s = i % 2 === 0 ? r : r * 0.45;
      if (i === 0) { c.moveTo(x + Math.cos(a) * s, yt + Math.sin(a) * s); } else { c.lineTo(x + Math.cos(a) * s, yt + Math.sin(a) * s); }
    }
    c.closePath();
    c.fill();
    addLight(x, yt, r * 3.2, 3);

    /* two parcels under the tree */
    paintParcel(c, x - w * 0.5, b - h * 0.085, w * 0.27, h * 0.085, '#b81d38', '#e9c25a');
    paintParcel(c, x + w * 0.2, b - h * 0.06, w * 0.25, h * 0.06, '#1e7350', '#f0e4cb');
  }

  function paintParcel(c, x, y, w, h, col, ribbon) {
    c.fillStyle = 'rgba(10,5,2,0.35)';
    c.fillRect(x + w * 0.04, y + h * 0.9, w, h * 0.2);
    c.fillStyle = col;
    rrect(c, x, y, w, h, Math.min(w, h) * 0.08);
    c.fill();
    c.fillStyle = 'rgba(0,0,0,0.16)';
    c.fillRect(x + w * 0.6, y, w * 0.4, h);
    c.fillStyle = ribbon;
    c.fillRect(x + w * 0.42, y, w * 0.16, h);
    c.fillRect(x, y + h * 0.4, w, h * 0.2);
    paintRibbonBow(c, x + w * 0.5, y, Math.min(w, h) * 0.28, ribbon);
  }

  function paintRibbonBow(c, x, y, s, col) {
    c.fillStyle = col;
    c.beginPath(); c.ellipse(x - s * 0.6, y - s * 0.35, s * 0.62, s * 0.36, -0.5, 0, TAU); c.fill();
    c.beginPath(); c.ellipse(x + s * 0.6, y - s * 0.35, s * 0.62, s * 0.36, 0.5, 0, TAU); c.fill();
  }

  function paintAlbedo(c) {
    var rnd = mulberry(20261219);
    paintWall(c, rnd);
    if (G.sides) {
      paintWindowFrame(c);
    }
    paintChimney(c, mulberry(7));
    paintFloor(c, mulberry(11));
    paintRug(c);
    if (G.sides) {
      paintTree(c, mulberry(31));
    }
    paintSurround(c, mulberry(19));
    paintStockings(c);
    paintMantel(c, mulberry(23));
    paintWreath(c, mulberry(29));
    paintCandles(c);
    paintGarland(c, mulberry(37));
  }

  /* A quarter-size map of how much light falls where; the room is multiplied
     by it. One map for firelight, one for the moonlit room. */
  function paintLight(c, lit) {
    var W = G.W, H = G.H, g, i, cd, R;
    var fx = G.cx, fy = G.fbBottom - G.OW * 0.22;
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1;
    if (lit) {
      c.fillStyle = '#241812';
      c.fillRect(0, 0, W, H);
      c.globalCompositeOperation = 'lighter';
      R = Math.max(W, H) * 0.98;
      g = c.createRadialGradient(fx, fy, 0, fx, fy, R);
      g.addColorStop(0, 'rgb(255,226,184)');
      g.addColorStop(0.08, 'rgb(238,182,128)');
      g.addColorStop(0.2, 'rgb(170,112,72)');
      g.addColorStop(0.38, 'rgb(96,58,36)');
      g.addColorStop(0.62, 'rgb(40,23,14)');
      g.addColorStop(1, 'rgb(0,0,0)');
      c.fillStyle = g;
      c.fillRect(0, 0, W, H);
      /* candlelight on the shelf and the stone behind */
      for (i = 0; i < G.candles.length; i++) {
        cd = G.candles[i];
        R = G.FW * 0.2;
        g = c.createRadialGradient(cd.x, cd.fy, 0, cd.x, cd.fy, R);
        g.addColorStop(0, 'rgba(255,196,120,0.62)');
        g.addColorStop(0.4, 'rgba(255,170,90,0.2)');
        g.addColorStop(1, 'rgba(255,160,80,0)');
        c.fillStyle = g;
        c.fillRect(cd.x - R, cd.fy - R, R * 2, R * 2);
      }
      if (G.wreath) {
        R = G.wreathR * 1.7;
        g = c.createRadialGradient(G.wreathX, G.wreathY, G.wreathR * 0.4, G.wreathX, G.wreathY, R);
        g.addColorStop(0, 'rgba(255,200,130,0.2)');
        g.addColorStop(1, 'rgba(255,200,130,0)');
        c.fillStyle = g;
        c.fillRect(G.wreathX - R, G.wreathY - R, R * 2, R * 2);
      }
      if (G.sides) {
        R = G.treeH * 0.62;
        g = c.createRadialGradient(G.treeX, G.treeBase - G.treeH * 0.45, 0, G.treeX, G.treeBase - G.treeH * 0.45, R);
        g.addColorStop(0, 'rgba(255,214,150,0.32)');
        g.addColorStop(1, 'rgba(255,214,150,0)');
        c.fillStyle = g;
        c.fillRect(G.treeX - R, G.treeBase - G.treeH * 0.45 - R, R * 2, R * 2);
        R = G.winH * 1.1;
        g = c.createRadialGradient(G.winX + G.winW / 2, G.winY + G.winH / 2, 0, G.winX + G.winW / 2, G.winY + G.winH / 2, R);
        g.addColorStop(0, 'rgba(50,70,110,0.4)');
        g.addColorStop(1, 'rgba(50,70,110,0)');
        c.fillStyle = g;
        c.fillRect(G.winX + G.winW / 2 - R, G.winY + G.winH / 2 - R, R * 2, R * 2);
      }
      c.globalCompositeOperation = 'source-over';
      /* the mantel shades the stone just above it from the fire below */
      c.save();
      c.beginPath();
      c.rect(0, 0, W, G.mantelY);
      c.clip();
      c.translate(G.cx, G.mantelY);
      c.scale(1, 0.6);
      R = G.FW * 0.66;
      g = c.createRadialGradient(0, 0, R * 0.2, 0, 0, R);
      g.addColorStop(0, 'rgba(0,0,0,0.42)');
      g.addColorStop(0.6, 'rgba(0,0,0,0.26)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g;
      c.fillRect(-R, -R, R * 2, R);
      c.restore();
    } else {
      c.fillStyle = '#1a2238';
      c.fillRect(0, 0, W, H);
      c.globalCompositeOperation = 'lighter';
      if (G.sides) {
        var wx = G.winX + G.winW / 2, wy = G.winY + G.winH / 2;
        R = G.winH * 1.7;
        g = c.createRadialGradient(wx, wy, 0, wx, wy, R);
        g.addColorStop(0, 'rgba(70,96,150,0.6)');
        g.addColorStop(1, 'rgba(70,96,150,0)');
        c.fillStyle = g;
        c.fillRect(wx - R, wy - R, R * 2, R * 2);
        /* a slanting patch of moonlight on the floor */
        c.fillStyle = 'rgba(74,100,156,0.5)';
        c.beginPath();
        c.moveTo(G.winX + G.winW * 0.5, G.floorY + G.floorH * 0.16);
        c.lineTo(G.winX + G.winW * 1.6, G.floorY + G.floorH * 0.16);
        c.lineTo(G.winX + G.winW * 2.3, G.floorY + G.floorH * 0.9);
        c.lineTo(G.winX + G.winW * 0.9, G.floorY + G.floorH * 0.9);
        c.closePath();
        c.fill();
      } else {
        g = c.createLinearGradient(0, 0, 0, H);
        g.addColorStop(0, 'rgba(30,42,70,0.5)');
        g.addColorStop(1, 'rgba(30,42,70,0)');
        c.fillStyle = g;
        c.fillRect(0, 0, W, H);
      }
      c.globalCompositeOperation = 'source-over';
    }
  }

  function paintLog(c, x, y, len, th, ang, endSide, rnd) {
    var i, yy, x0, x1, g, ex;
    c.save();
    c.translate(x, y);
    c.rotate(ang);
    g = c.createLinearGradient(0, -th / 2, 0, th / 2);
    g.addColorStop(0, '#39231a');
    g.addColorStop(0.4, '#20130e');
    g.addColorStop(1, '#120a08');
    c.fillStyle = g;
    rrect(c, -len / 2, -th / 2, len, th, th * 0.42);
    c.fill();
    c.strokeStyle = 'rgba(0,0,0,0.5)';
    c.lineWidth = Math.max(1, th * 0.05);
    for (i = 0; i < 7; i++) {
      yy = -th / 2 + th * (0.12 + 0.76 * rnd());
      x0 = -len / 2 + len * rnd() * 0.62;
      x1 = x0 + len * (0.14 + 0.3 * rnd());
      c.beginPath();
      c.moveTo(x0, yy);
      c.quadraticCurveTo((x0 + x1) / 2, yy + th * 0.1 * (rnd() - 0.5), x1, yy);
      c.stroke();
    }
    /* cracks where the heart of the log has started to glow */
    c.strokeStyle = 'rgba(214,70,16,0.6)';
    c.lineWidth = Math.max(1, th * 0.05);
    for (i = 0; i < 6; i++) {
      x0 = -len * 0.4 + len * 0.8 * rnd();
      yy = th * (0.02 + 0.26 * rnd());
      c.beginPath();
      c.moveTo(x0, yy);
      c.lineTo(x0 + len * 0.03 * (rnd() - 0.5), yy + th * 0.1);
      c.lineTo(x0 + len * 0.06 * (rnd() - 0.5), yy + th * 0.2);
      c.stroke();
    }
    /* sawn end */
    ex = endSide * (len / 2 - th * 0.17);
    c.fillStyle = '#4c331f';
    c.beginPath(); c.ellipse(ex, 0, th * 0.3, th * 0.47, 0, 0, TAU); c.fill();
    c.strokeStyle = 'rgba(18,9,4,0.6)';
    c.lineWidth = Math.max(1, th * 0.04);
    c.beginPath(); c.ellipse(ex, 0, th * 0.19, th * 0.3, 0, 0, TAU); c.stroke();
    c.beginPath(); c.ellipse(ex, 0, th * 0.08, th * 0.13, 0, 0, TAU); c.stroke();
    c.restore();
  }

  /* Things that glow by themselves: the night outside, the inside of the
     firebox, and (by firelight only) the pool of light on the floor. */
  function paintEmissive(c, lit) {
    var ox = G.ox, oy = G.oy, OW = G.OW, OH = G.OH, g, y, x, row, bw, bh, R;
    var rnd = mulberry(53);
    if (G.sides) {
      paintWindowView(c);
    }

    c.save();
    archPath(c, ox, oy, OW, OH, G.rise);
    c.clip();
    c.fillStyle = lit ? '#140b08' : '#040406';
    c.fillRect(ox, oy, OW, OH);
    /* firebrick */
    bw = OW * 0.125; bh = OW * 0.055;
    c.strokeStyle = lit ? 'rgba(96,54,32,0.5)' : 'rgba(44,50,70,0.3)';
    c.lineWidth = Math.max(1, OW * 0.006);
    c.beginPath();
    row = 0;
    for (y = G.fbBottom; y > oy; y -= bh) {
      c.moveTo(ox, y);
      c.lineTo(ox + OW, y);
      for (x = ox + (row % 2) * bw * 0.5; x < ox + OW; x += bw) {
        c.moveTo(x, y);
        c.lineTo(x, y - bh);
      }
      row++;
    }
    c.stroke();
    if (lit) {
      R = OW * 0.95;
      g = c.createRadialGradient(G.cx, G.fbBottom - OW * 0.12, OW * 0.04, G.cx, G.fbBottom - OW * 0.12, R);
      g.addColorStop(0, 'rgba(255,150,58,0.72)');
      g.addColorStop(0.3, 'rgba(206,84,26,0.42)');
      g.addColorStop(0.65, 'rgba(110,34,10,0.18)');
      g.addColorStop(1, 'rgba(60,15,5,0)');
      c.fillStyle = g;
      c.fillRect(ox, oy, OW, OH);
    }
    /* soot gathers towards the top */
    g = c.createLinearGradient(0, oy, 0, oy + OH * 0.6);
    g.addColorStop(0, 'rgba(0,0,0,0.7)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g;
    c.fillRect(ox, oy, OW, OH * 0.6);
    /* the depth of the opening: a band of stone just inside the arch */
    c.lineWidth = OW * 0.07;
    c.strokeStyle = lit ? '#7c5236' : '#12141d';
    archPath(c, ox, oy, OW, OH + OW, G.rise);
    c.stroke();
    c.lineWidth = Math.max(1, OW * 0.008);
    c.strokeStyle = lit ? 'rgba(20,9,4,0.75)' : 'rgba(0,0,0,0.75)';
    archPath(c, ox + OW * 0.035, oy + OW * 0.035, OW * 0.93, OH + OW, G.rise * 0.93);
    c.stroke();
    /* ash, and the back log that the flames rise in front of */
    c.fillStyle = lit ? '#1b100b' : '#060608';
    c.fillRect(ox, G.fbBottom - OW * 0.03, OW, OW * 0.03);
    c.globalAlpha = lit ? 1 : 0.3;
    paintLog(c, G.cx + OW * 0.02, G.fbBottom - OW * 0.16, OW * 0.5, OW * 0.078, 0.16, 1, rnd);
    c.restore();

    if (lit) {
      c.save();
      c.globalCompositeOperation = 'lighter';
      /* light pooling on the hearth and the floor */
      c.translate(G.cx, G.fbBottom + G.hearthH * 0.4);
      c.scale(1, 0.36);
      R = G.FW * 0.62;
      g = c.createRadialGradient(0, 0, 0, 0, 0, R);
      g.addColorStop(0, 'rgba(255,150,60,0.4)');
      g.addColorStop(0.4, 'rgba(255,120,40,0.15)');
      g.addColorStop(1, 'rgba(255,110,30,0)');
      c.fillStyle = g;
      c.fillRect(-R, 0, R * 2, R);
      c.restore();
    }
  }

  function paintScene() {
    var s = sceneScale;
    var pw = Math.max(2, Math.round(G.W * s));
    var ph = Math.max(2, Math.round(G.H * s));
    var lw = Math.max(2, Math.ceil(G.W / 4));
    var lh = Math.max(2, Math.ceil(G.H / 4));
    var a = ambientCtx, l = litCtx, m = lightCtx;

    tmpLights.length = 0;
    ambientCv.width = pw; ambientCv.height = ph;
    litCv.width = pw; litCv.height = ph;
    lightCv.width = lw; lightCv.height = lh;

    /* 1. the room in flat, even light */
    a.setTransform(s, 0, 0, s, 0, 0);
    paintAlbedo(a);

    /* 2. a copy for the firelit layer */
    l.setTransform(1, 0, 0, 1, 0, 0);
    l.drawImage(ambientCv, 0, 0);

    /* 3. light each copy, then add whatever glows on its own */
    m.setTransform(lw / G.W, 0, 0, lh / G.H, 0, 0);
    paintLight(m, true);
    l.globalCompositeOperation = 'multiply';
    l.drawImage(lightCv, 0, 0, pw, ph);
    l.globalCompositeOperation = 'source-over';
    l.setTransform(s, 0, 0, s, 0, 0);
    paintEmissive(l, true);

    paintLight(m, false);
    a.setTransform(1, 0, 0, 1, 0, 0);
    a.globalCompositeOperation = 'multiply';
    a.drawImage(lightCv, 0, 0, pw, ph);
    a.globalCompositeOperation = 'source-over';
    a.setTransform(s, 0, 0, s, 0, 0);
    paintEmissive(a, false);
  }

  function paintLogs() {
    var u = G.OW, h = G.logsH, s = sceneScale, i, x, r;
    var rnd = mulberry(77);
    var c = logsCtx;
    logsCv.width = Math.max(2, Math.round(u * s));
    logsCv.height = Math.max(2, Math.round(h * s));
    c.setTransform(s, 0, 0, s, 0, 0);
    c.clearRect(0, 0, u, h);
    /* ash bed and a scatter of coals */
    c.fillStyle = '#0d0807';
    c.beginPath(); c.ellipse(u * 0.5, h, u * 0.37, u * 0.04, 0, Math.PI, TAU); c.fill();
    for (i = 0; i < 18; i++) {
      x = u * (0.2 + 0.6 * rnd());
      r = u * (0.012 + 0.016 * rnd());
      c.fillStyle = rnd() < 0.5 ? '#2c0e07' : '#190a06';
      c.beginPath(); c.arc(x, h - r * 0.6 - u * 0.012 * rnd(), r, 0, TAU); c.fill();
    }
    /* grate bar, two logs, then the andirons standing in front */
    c.fillStyle = '#0a0807';
    c.fillRect(u * 0.16, h - u * 0.05, u * 0.68, u * 0.014);
    paintLog(c, u * 0.37, h - u * 0.098, u * 0.47, u * 0.092, -0.1, -1, rnd);
    paintLog(c, u * 0.65, h - u * 0.09, u * 0.45, u * 0.084, 0.12, 1, rnd);
    for (i = 0; i < 2; i++) {
      x = u * (i === 0 ? 0.16 : 0.84);
      c.fillStyle = '#0a0807';
      c.fillRect(x - u * 0.009, h - u * 0.21, u * 0.018, u * 0.21);
      c.beginPath(); c.arc(x, h - u * 0.225, u * 0.023, 0, TAU); c.fill();
      rrect(c, x - u * 0.04, h - u * 0.016, u * 0.08, u * 0.016, u * 0.006);
      c.fill();
      c.strokeStyle = 'rgba(255,140,60,0.38)';
      c.lineWidth = Math.max(1, u * 0.005);
      c.beginPath();
      c.arc(x, h - u * 0.225, u * 0.02, i === 0 ? -0.9 : Math.PI - 0.6, i === 0 ? 0.6 : Math.PI + 0.9);
      c.stroke();
    }
  }

  /* ---- The moving layer -------------------------------------------------- */

  var sprGlow = [];
  var sprEmber = null, sprCoal = null, sprHalo = null, sprFlame = null;

  function glowSprite(size, stops) {
    var cv = doc.createElement('canvas');
    var h = size / 2, i, c, g;
    cv.width = cv.height = size;
    c = cv.getContext('2d');
    g = c.createRadialGradient(h, h, 0, h, h, h);
    for (i = 0; i < stops.length; i += 2) {
      g.addColorStop(stops[i], stops[i + 1]);
    }
    c.fillStyle = g;
    c.fillRect(0, 0, size, size);
    return cv;
  }

  function buildSprites() {
    var i, col, rgb, c, g;
    for (i = 0; i < BULBS.length; i++) {
      col = BULBS[i];
      rgb = 'rgba(' + col[0] + ',' + col[1] + ',' + col[2] + ',';
      sprGlow.push(glowSprite(64, [0, 'rgba(255,255,255,1)', 0.1, rgb + '0.96)', 0.28, rgb + '0.4)', 0.6, rgb + '0.11)', 1, rgb + '0)']));
    }
    sprEmber = glowSprite(32, [0, 'rgba(255,250,220,1)', 0.25, 'rgba(255,190,80,0.9)', 0.55, 'rgba(255,110,30,0.3)', 1, 'rgba(255,80,20,0)']);
    sprCoal = glowSprite(64, [0, 'rgba(255,170,70,0.95)', 0.25, 'rgba(255,96,24,0.6)', 0.6, 'rgba(210,40,10,0.2)', 1, 'rgba(160,20,5,0)']);
    sprHalo = glowSprite(96, [0, 'rgba(255,214,140,0.55)', 0.2, 'rgba(255,186,100,0.26)', 0.55, 'rgba(255,160,80,0.08)', 1, 'rgba(255,150,70,0)']);

    sprFlame = doc.createElement('canvas');
    sprFlame.width = 48; sprFlame.height = 96;
    c = sprFlame.getContext('2d');
    g = c.createLinearGradient(0, 96, 0, 0);
    g.addColorStop(0, 'rgba(255,170,60,0.85)');
    g.addColorStop(0.2, 'rgba(255,244,214,1)');
    g.addColorStop(0.55, 'rgba(255,214,120,1)');
    g.addColorStop(1, 'rgba(255,150,50,0.75)');
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(24, 2);
    c.bezierCurveTo(27, 30, 44, 48, 44, 70);
    c.bezierCurveTo(44, 86, 35, 95, 24, 95);
    c.bezierCurveTo(13, 95, 4, 86, 4, 70);
    c.bezierCurveTo(4, 48, 21, 30, 24, 2);
    c.fill();
  }

  /* twinkle lights */
  var nLights = 0;
  var lx = new Float32Array(0), ly = lx, lr = lx, lph = lx, lsp = lx;
  var lc = new Uint8Array(0);

  /* glowing coals */
  var MAX_COAL = 24;
  var nCoal = 0;
  var coX = new Float32Array(MAX_COAL), coY = new Float32Array(MAX_COAL), coR = new Float32Array(MAX_COAL);
  var coA = new Float32Array(MAX_COAL), coPh = new Float32Array(MAX_COAL), coSp = new Float32Array(MAX_COAL);

  /* embers, in units of the opening's width, measured from its bottom centre */
  var MAX_EMBER = 36;
  var emX = new Float32Array(MAX_EMBER), emY = new Float32Array(MAX_EMBER);
  var emVX = new Float32Array(MAX_EMBER), emVY = new Float32Array(MAX_EMBER);
  var emLife = new Float32Array(MAX_EMBER), emMax = new Float32Array(MAX_EMBER), emSize = new Float32Array(MAX_EMBER);
  var emberDebt = 0;

  /* snow beyond the window, as fractions of the window */
  var MAX_SNOW = 44;
  var snX = new Float32Array(MAX_SNOW), snY = new Float32Array(MAX_SNOW), snR = new Float32Array(MAX_SNOW);
  var snV = new Float32Array(MAX_SNOW), snPh = new Float32Array(MAX_SNOW);

  function buildFxLists() {
    var n = tmpLights.length / 4, i, rnd = mulberry(99), u = G.OW, by = G.fbBottom, x0 = G.ox;
    nLights = n;
    lx = new Float32Array(n); ly = new Float32Array(n); lr = new Float32Array(n);
    lph = new Float32Array(n); lsp = new Float32Array(n); lc = new Uint8Array(n);
    for (i = 0; i < n; i++) {
      lx[i] = tmpLights[i * 4];
      ly[i] = tmpLights[i * 4 + 1];
      lr[i] = tmpLights[i * 4 + 2];
      lc[i] = tmpLights[i * 4 + 3];
      lph[i] = rnd() * TAU;
      lsp[i] = 0.7 + rnd() * 1.5;
    }
    tmpLights.length = 0;

    nCoal = 0;
    /* a broad warm wash over the logs, then spots along their undersides and
       in the ash */
    addCoal(x0 + u * 0.5, by - u * 0.09, u * 0.36, 0.5, rnd);
    for (i = 0; i < 7; i++) {
      addCoal(x0 + u * (0.2 + i * 0.1 + rnd() * 0.04), by - u * (0.035 + rnd() * 0.03), u * (0.045 + rnd() * 0.03), 0.9, rnd);
    }
    for (i = 0; i < 9; i++) {
      addCoal(x0 + u * (0.24 + i * 0.065 + rnd() * 0.03), by - u * (0.012 + rnd() * 0.012), u * (0.022 + rnd() * 0.02), 1, rnd);
    }
    for (i = 0; i < 4; i++) {
      addCoal(x0 + u * (0.3 + i * 0.13 + rnd() * 0.05), by - u * (0.1 + rnd() * 0.04), u * (0.035 + rnd() * 0.02), 0.6, rnd);
    }
  }

  function addCoal(x, y, r, a, rnd) {
    if (nCoal >= MAX_COAL) {
      return;
    }
    coX[nCoal] = x; coY[nCoal] = y; coR[nCoal] = r; coA[nCoal] = a;
    coPh[nCoal] = rnd() * TAU;
    coSp[nCoal] = 0.5 + rnd() * 1.6;
    nCoal++;
  }

  function seedSnow() {
    var rnd = mulberry(321), i;
    for (i = 0; i < MAX_SNOW; i++) {
      snX[i] = rnd();
      snY[i] = rnd();
      snR[i] = 0.006 + rnd() * 0.012;
      snV[i] = 0.05 + rnd() * 0.09;
      snPh[i] = rnd() * TAU;
    }
  }

  function spawnEmber() {
    var i;
    for (i = 0; i < MAX_EMBER; i++) {
      if (emLife[i] <= 0) {
        emX[i] = (Math.random() - 0.5) * 2 * pWidth * 0.8;
        emY[i] = 0.12 + Math.random() * 0.1;
        emVX[i] = (Math.random() - 0.5) * 0.12;
        emVY[i] = 0.22 + Math.random() * 0.4 + pVy * 0.06;
        emMax[i] = emLife[i] = 0.9 + Math.random() * 1.9;
        emSize[i] = 0.011 + Math.random() * 0.014;
        return;
      }
    }
  }

  var tSec = 0;
  var lightsDim = 1, candleDim = 1;

  function drawFx(dt) {
    var c = fxc, i, r, a, b, x, y, cd, fl, hh, u, life;
    c.clearRect(0, 0, G.W, G.H);

    /* snow drifting past the window */
    if (G.sides) {
      c.save();
      c.beginPath();
      for (i = 0; i < G.panes.length; i += 4) {
        c.rect(G.panes[i], G.panes[i + 1], G.panes[i + 2], G.panes[i + 3]);
      }
      c.clip();
      c.globalAlpha = 0.8;
      c.fillStyle = '#dfe9fa';
      c.beginPath();
      for (i = 0; i < MAX_SNOW; i++) {
        if (!calm) {
          snY[i] += snV[i] * dt;
          snX[i] += Math.sin(tSec * 0.8 + snPh[i]) * 0.012 * dt + 0.006 * dt;
          if (snY[i] > 1.03) { snY[i] = -0.03; snX[i] = Math.random(); }
          if (snX[i] > 1.03) { snX[i] = -0.03; }
        }
        x = G.winX + snX[i] * G.winW;
        y = G.winY + snY[i] * G.winH;
        r = Math.max(0.8, snR[i] * G.winW);
        c.moveTo(x + r, y);
        c.arc(x, y, r, 0, TAU);
      }
      c.fill();
      c.restore();
    }

    /* twinkle lights: each breathes at its own pace and never goes fully out */
    for (i = 0; i < nLights; i++) {
      if (calm) {
        b = 0.8;
      } else {
        b = 0.5 + 0.5 * Math.sin(lph[i] + tSec * lsp[i]);
        b = 0.3 + 0.7 * b * b * (3 - 2 * b);
      }
      c.globalAlpha = b * lightsDim;
      r = lr[i] * (0.8 + 0.3 * b);
      c.drawImage(sprGlow[lc[i]], lx[i] - r, ly[i] - r, r * 2, r * 2);
    }

    /* candle flames */
    for (i = 0; i < G.candles.length; i++) {
      cd = G.candles[i];
      fl = calm ? 0 : 0.5 * Math.sin(tSec * 9.1 + i * 2.1) + 0.5 * Math.sin(tSec * 5.3 + i * 4.7);
      hh = cd.s * (1 + fl * 0.1);
      r = cd.s * 2.8;
      c.globalAlpha = candleDim * (0.55 + fl * 0.07);
      c.drawImage(sprHalo, cd.x - r, cd.fy - cd.s * 0.45 - r, r * 2, r * 2);
      c.globalAlpha = candleDim;
      x = calm ? 0 : cd.s * 0.045 * Math.sin(tSec * 3.3 + i * 1.3);
      c.drawImage(sprFlame, cd.x - cd.s * 0.23 + x, cd.fy - hh, cd.s * 0.46, hh);
    }

    /* coals pulsing under and between the logs */
    for (i = 0; i < nCoal; i++) {
      a = 0.6 + 0.4 * Math.sin(coPh[i] + tSec * coSp[i]);
      c.globalAlpha = clamp(a * pCoal * coA[i], 0, 1);
      r = coR[i];
      c.drawImage(sprCoal, coX[i] - r, coY[i] - r * 0.62, r * 2, r * 1.24);
    }

    /* embers riding the draught up the chimney */
    if (!calm) {
      emberDebt += pEmber;
      while (emberDebt >= 1) {
        emberDebt -= 1;
        spawnEmber();
      }
      u = G.OW;
      c.save();
      archPath(c, G.ox, G.oy, G.OW, G.OH, G.rise);
      c.clip();
      for (i = 0; i < MAX_EMBER; i++) {
        life = emLife[i];
        if (life <= 0) {
          continue;
        }
        life -= dt;
        emLife[i] = life;
        emVX[i] += (Math.random() - 0.5) * 0.9 * dt;
        emX[i] += emVX[i] * dt;
        emY[i] += emVY[i] * dt;
        a = life / emMax[i];
        a = (a > 0.7 ? (1 - a) / 0.3 : a / 0.7) * (0.65 + 0.35 * Math.random());
        if (a <= 0) {
          continue;
        }
        c.globalAlpha = a > 1 ? 1 : a;
        r = emSize[i] * u;
        c.drawImage(sprEmber, G.cx + emX[i] * u - r, G.fbBottom - emY[i] * u - r, r * 2, r * 2);
      }
      c.restore();
    }
    c.globalAlpha = 1;
  }

  /* ---- The fire ---------------------------------------------------------- */

  var GW = 128, GH = 112, GN = GW * GH;
  var BASE = GH - 14;            /* the row the flames spring from */
  var NW = 128, NH = 64;         /* noise tiles: 128 wide, 64 tall */
  var DECAY = 0.986;
  var heat = new Float32Array(GN + GW + 2);      /* padded so edge reads stay in bounds */
  var heat2 = new Float32Array(GN + GW + 2);
  var fuel = new Float32Array(GW);
  var edge = new Float32Array(GW);
  var nzA = null, nzB = null;
  var fireImg = null, pix = null;
  var palette = new Uint32Array(256);
  var tick = 0;
  var energy = 0, eFast = 0, eSlow = 0;

  /* Presets, indexed 0 asleep, 1 embers, 2 cozy, 3 roaring. The live values
     are eased between neighbours. */
  var P_INTENSITY = [0.1, 0.62, 1.05, 1.22];
  var P_COOL = [0.14, 0.085, 0.032, 0.021];
  var P_VY = [1.1, 1.5, 2.0, 2.5];
  var P_WIDTH = [0.2, 0.27, 0.33, 0.37];
  var P_TURB = [0.5, 0.8, 1.0, 1.25];
  var P_CONV = [0.004, 0.007, 0.011, 0.011];
  var P_BED = [0.2, 0.6, 0.75, 0.9];
  var P_LIGHT = [0.11, 0.48, 0.87, 0.98];
  var P_BLOOM = [0.04, 0.3, 0.62, 0.9];
  var P_COAL = [0.5, 0.95, 0.8, 0.95];
  var P_EMBER = [0, 0.012, 0.07, 0.24];
  var P_ROAR = [0, 0.14, 0.4, 0.72];
  var P_HISS = [0, 0.008, 0.024, 0.05];
  var P_POP = [0.15, 1.3, 4.2, 8.5];

  var pIntensity = 1, pCool = 0.036, pVy = 2, pWidth = 0.31, pTurb = 1, pConv = 0.011, pBed = 0.75;
  var pLight = 0.87, pBloom = 0.62, pCoal = 0.8, pEmber = 0.07, pRoar = 0.3, pHiss = 0.02, pPop = 4.2;

  function preset(arr, pos) {
    var i = pos | 0;
    if (i > 2) { i = 2; }
    return arr[i] + (arr[i + 1] - arr[i]) * (pos - i);
  }

  function applyPresets(pos) {
    pos = clamp(pos, 0, 3);
    pIntensity = preset(P_INTENSITY, pos);
    pCool = preset(P_COOL, pos);
    pVy = preset(P_VY, pos);
    pWidth = preset(P_WIDTH, pos);
    pTurb = preset(P_TURB, pos);
    pConv = preset(P_CONV, pos);
    pBed = preset(P_BED, pos);
    pLight = preset(P_LIGHT, pos);
    pBloom = preset(P_BLOOM, pos);
    pCoal = preset(P_COAL, pos);
    pEmber = preset(P_EMBER, pos);
    pRoar = preset(P_ROAR, pos);
    pHiss = preset(P_HISS, pos);
    pPop = preset(P_POP, pos);
  }

  /* Smooth, tileable value noise in two octaves, as bytes. */
  function buildNoise(cellsX, cellsY, seed) {
    var rnd = mulberry(seed);
    var tmp = new Float32Array(NW * NH);
    var out = new Uint8Array(NW * NH);
    var amp = 1, oct, gx, gy, lat, x, y, u, v, x0, x1, y0, y1, fx, fy, a, b, i, lo = 1e9, hi = -1e9;
    for (oct = 0; oct < 2; oct++) {
      gx = cellsX << oct;
      gy = cellsY << oct;
      lat = new Float32Array(gx * gy);
      for (i = 0; i < lat.length; i++) {
        lat[i] = rnd();
      }
      for (y = 0; y < NH; y++) {
        v = y * gy / NH; y0 = v | 0; fy = v - y0; y1 = (y0 + 1) % gy;
        fy = fy * fy * (3 - 2 * fy);
        for (x = 0; x < NW; x++) {
          u = x * gx / NW; x0 = u | 0; fx = u - x0; x1 = (x0 + 1) % gx;
          fx = fx * fx * (3 - 2 * fx);
          a = lat[y0 * gx + x0] + (lat[y0 * gx + x1] - lat[y0 * gx + x0]) * fx;
          b = lat[y1 * gx + x0] + (lat[y1 * gx + x1] - lat[y1 * gx + x0]) * fx;
          tmp[y * NW + x] += (a + (b - a) * fy) * amp;
        }
      }
      amp *= 0.5;
    }
    for (i = 0; i < tmp.length; i++) {
      if (tmp[i] < lo) { lo = tmp[i]; }
      if (tmp[i] > hi) { hi = tmp[i]; }
    }
    for (i = 0; i < tmp.length; i++) {
      out[i] = ((tmp[i] - lo) / (hi - lo) * 255) | 0;
    }
    return out;
  }

  /* heat 0..1 -> colour: clear, ember red, orange, amber, straw, near white */
  function buildPalette() {
    var stops = [
      [0.00, 0, 0, 0, 0.00],
      [0.06, 80, 8, 0, 0.00],
      [0.15, 160, 26, 2, 0.46],
      [0.26, 222, 62, 6, 0.82],
      [0.38, 248, 108, 14, 0.95],
      [0.52, 255, 158, 32, 1],
      [0.68, 255, 204, 78, 1],
      [0.86, 255, 234, 150, 1],
      [1.00, 255, 246, 206, 1]
    ];
    var little = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
    var i, s, t, a, b, r, g, bl, al, h;
    for (i = 0; i < 256; i++) {
      h = i / 255;
      s = 0;
      while (s < stops.length - 2 && h > stops[s + 1][0]) {
        s++;
      }
      a = stops[s]; b = stops[s + 1];
      t = clamp((h - a[0]) / (b[0] - a[0]), 0, 1);
      r = (a[1] + (b[1] - a[1]) * t) | 0;
      g = (a[2] + (b[2] - a[2]) * t) | 0;
      bl = (a[3] + (b[3] - a[3]) * t) | 0;
      al = ((a[4] + (b[4] - a[4]) * t) * 255) | 0;
      palette[i] = little ? ((al << 24) | (bl << 16) | (g << 8) | r) >>> 0 : ((r << 24) | (g << 16) | (bl << 8) | al) >>> 0;
    }
  }

  /* One step of the fire. Each cell takes the heat from a point a little
     below it (hot air rises), nudged sideways by drifting noise (the flames
     lick and waver) and pulled towards the middle (they taper); then it cools,
     more in some drifting pockets than others (they tear into tongues). */
  function stepFire() {
    var src = heat, dst = heat2;
    var x, y, i, j, d, q, n, m, f, t, sx, x0, fxr, a, b, v, sum = 0;
    var cxg = (GW - 1) * 0.5;
    var halfW = pWidth * GW;
    tick++;

    var sway = (nzA[(tick >> 2) & 127] * (1 / 255) - 0.5) * pTurb * 1.5;
    var breath = 0.84 + 0.32 * (nzA[((tick >> 1) & 127) + (20 << 7)] * (1 / 255));
    var inten = pIntensity * breath;
    var rowA = (((tick * 3) >> 2) & 63) << 7;
    var rowB = ((tick * 2) & 63) << 7;

    /* feed the bottom of the fire */
    for (x = 0; x < GW; x++) {
      d = (x - cxg) / halfW;
      q = 1 - d * d;
      f = 0;
      if (q > 0) {
        n = nzA[((x + 9) & 127) + rowA] * (1 / 255);
        m = nzB[((x * 2 + 40) & 127) + rowB] * (1 / 255);
        f = q * (0.2 + 1.15 * n) * (0.65 + 0.7 * m) * inten;
        if (f > 1.3) { f = 1.3; }
        fuel[x] = q * (2 - q);
      } else {
        fuel[x] = 0;
      }
      d = d < 0 ? -d : d;
      edge[x] = d > 0.95 ? (d - 0.95) * 0.22 : 0;
      i = BASE * GW + x;
      if (src[i] < f) { src[i] = f; }
      if (src[i + GW] < f) { src[i + GW] = f; }
      if (src[i + GW * 2] < f) { src[i + GW * 2] = f; }
    }

    var oyT = (tick * pVy * 0.5) | 0;
    var oxT = tick >> 1;
    var oyC = (tick * pVy * 0.9) | 0;
    var oyV = (tick * 3) | 0;
    var syf, y0, fy;
    for (y = 0; y < BASE; y++) {
      var hgt = (BASE - y) * (1 / BASE);
      var amp = pTurb * (0.3 + 1.5 * hgt) * (1 / 128);
      var lean = sway * hgt;
      var tr = ((y + oyT) & 63) << 7;
      var cr = ((y + oyC) & 63) << 7;
      var vr = ((y * 2 + oyV) & 63) << 7;
      var lid = y < 14 ? (14 - y) * 0.012 : 0;
      i = y * GW;
      for (x = 0; x < GW; x++, i++) {
        t = nzA[((x + oxT) & 127) + tr] - 128;
        sx = x + (x - cxg) * pConv + t * amp + lean;
        if (sx < 0) { sx = 0; } else if (sx > GW - 1.001) { sx = GW - 1.001; }
        x0 = sx | 0;
        fxr = sx - x0;
        /* the draught is quicker in some streams than others */
        syf = y + pVy * (0.7 + nzB[((x + 77) & 127) + vr] * (0.6 / 255));
        y0 = syf | 0;
        fy = syf - y0;
        j = y0 * GW + x0;
        a = src[j] + (src[j + 1] - src[j]) * fxr;
        b = src[j + GW] + (src[j + GW + 1] - src[j + GW]) * fxr;
        v = (a + (b - a) * fy) * DECAY - pCool * (0.3 + nzB[((x + 31) & 127) + cr] * (1.5 / 255)) - edge[x] - lid;
        if (v < 0) { v = 0; }
        dst[i] = v;
        sum += v;
      }
    }

    /* the bed of coals under the flames, seen between the logs */
    for (y = BASE; y < GH; y++) {
      i = y * GW;
      var br = ((y * 3 + (tick >> 3)) & 63) << 7;
      for (x = 0; x < GW; x++, i++) {
        dst[i] = fuel[x] * pBed * (0.45 + 0.55 * nzB[((x * 3) & 127) + br] * (1 / 255));
      }
    }

    heat = dst;
    heat2 = src;
    energy = sum / (BASE * GW);
  }

  /* Heat to colour, at twice the simulation's resolution: the heat is averaged
     between cells first and only then looked up in the palette, which keeps
     the edges of the flames smooth however far the canvas is stretched. */
  function renderFire() {
    var h = heat, p = pix, pal = palette, x, y, i, o, a, b, c, d, v;
    var OW2 = GW * 2;
    for (y = 0; y < GH; y++) {
      i = y * GW;
      o = y * 2 * OW2;
      for (x = 0; x < GW; x++, i++, o += 2) {
        a = h[i]; b = h[i + 1]; c = h[i + GW]; d = h[i + GW + 1];
        v = a * 255;
        p[o] = pal[v > 255 ? 255 : v | 0];
        v = (a + b) * 127.5;
        p[o + 1] = pal[v > 255 ? 255 : v | 0];
        v = (a + c) * 127.5;
        p[o + OW2] = pal[v > 255 ? 255 : v | 0];
        v = (a + b + c + d) * 63.75;
        p[o + OW2 + 1] = pal[v > 255 ? 255 : v | 0];
      }
    }
    fireCtx.putImageData(fireImg, 0, 0);
  }

  /* ---- The loop ---------------------------------------------------------- */

  var rafId = 0;
  var loopOn = false;
  var lastT = 0;
  var frames = 0, fpsT = 0, fpsVal = 0;
  var lastUi = 0;
  var orbitStep = -1;
  var OPACITY = [];
  var qLit = -1, qBloom = -1, qAmb = -1, qLogs = -1;
  var lightNow = 0;
  var costMs = 0;

  (function () {
    var i;
    for (i = 0; i <= 250; i++) {
      OPACITY.push((i / 250).toFixed(3));
    }
  })();

  function frame(now) {
    rafId = win.requestAnimationFrame(frame);
    var el = now - lastT;
    /* About 30 frames a second (every other frame of a 60 Hz screen, with a
       little slack for jitter), and half that once the fire is asleep. */
    if (el < (asleep ? 60 : 29)) {
      return;
    }
    if (!lastT) {
      fpsT = now;       /* the first frame starts the clock */
      frames = -1;
    }
    lastT = now;
    var dt = el > 120 ? 0.12 : el / 1000;
    frames++;
    if (now - fpsT >= 1000) {
      fpsVal = frames * 1000 / (now - fpsT);
      frames = 0;
      fpsT = now;
    }
    tSec += dt;
    var t0 = win.performance.now();
    tickScene(dt);
    costMs += (win.performance.now() - t0 - costMs) * 0.05;
  }

  function tickScene(dt) {
    var nowMs = Date.now();
    var sm, target, flick, L, q;

    if (sleepAt && !sleeping && nowMs >= sleepAt) {
      beginSleep(nowMs, sleepAt);
    }
    if (sleeping) {
      sleepMix = clamp((nowMs - sleepStart) / sleepFadeMs, 0, 1);
      if (sleepMix >= 1 && !asleep) {
        fallAsleep();
      }
    } else if (sleepMix > 0) {
      sleepMix = Math.max(0, sleepMix - dt / 2.5);
    }
    sm = sleepMix * sleepMix * (3 - 2 * sleepMix);

    target = sizeIndex + 1;
    level += (target - level) * Math.min(1, dt * 1.2);
    applyPresets(level * (1 - sm));
    lightsDim = 1 - 0.78 * sm;
    candleDim = 1 - 0.6 * sm;

    stepFire();
    renderFire();

    /* The room brightens and dims with the flames themselves, plus a very slow
       swell so nothing on screen ever sits at one fixed brightness. */
    eFast += (energy - eFast) * 0.4;
    eSlow += (energy - eSlow) * 0.03;
    flick = eSlow > 1e-4 ? clamp(eFast / eSlow - 1, -0.35, 0.35) : 0;
    L = pLight * (1 + flick * 0.42) * (0.965 + 0.035 * Math.sin(tSec * 0.118));
    L = clamp(L, 0, 1);
    lightNow = L;
    q = (L * 250 + 0.5) | 0;
    if (q !== qLit) {
      qLit = q;
      litCv.style.opacity = OPACITY[q];
    }
    q = (clamp(pBloom * (1 + flick * 1.1), 0, 1) * 250 + 0.5) | 0;
    if (q !== qBloom) {
      qBloom = q;
      bloomEl.style.opacity = OPACITY[q];
    }
    q = ((1 - 0.28 * sm) * 250 + 0.5) | 0;
    if (q !== qAmb) {
      qAmb = q;
      ambientCv.style.opacity = OPACITY[q];
    }
    /* the logs sink into the dark as the fire dies down */
    q = (clamp(0.3 + 0.75 * pLight, 0, 1) * 250 + 0.5) | 0;
    if (q !== qLogs) {
      qLogs = q;
      logsCv.style.opacity = OPACITY[q];
    }

    drawFx(dt);

    if (nowMs - lastUi > 1000) {
      lastUi = nowMs;
      refreshStatus(nowMs);
      /* Drift the whole picture round a 3px circle, one small step every
         40 seconds, so no pixel shows the same thing all night. */
      if (!calm) {
        q = ((nowMs / 40000) | 0) % 16;
        if (q !== orbitStep) {
          orbitStep = q;
          stage.style.transform = 'translate3d(' + Math.round(3 * Math.cos(q / 16 * TAU)) + 'px,' + Math.round(3 * Math.sin(q / 16 * TAU)) + 'px,0)';
        }
      }
    }
  }

  function startLoop() {
    if (loopOn || !canDraw || doc.hidden) {
      return;
    }
    loopOn = true;
    lastT = 0;
    frames = 0;
    fpsT = win.performance && win.performance.now ? win.performance.now() : 0;
    rafId = win.requestAnimationFrame(frame);
  }

  function stopLoop() {
    loopOn = false;
    fpsVal = 0;
    if (rafId) {
      win.cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  /* ---- Sleep timer ------------------------------------------------------- */

  var statusShown = '';

  function announce(text) {
    if (liveEl) {
      liveEl.textContent = text;
    }
  }

  function setStatus(text, showStoke) {
    var key = text + (showStoke ? '|1' : '|0');
    if (key === statusShown || !statusEl) {
      return;
    }
    statusShown = key;
    statusText.textContent = text;
    statusEl.hidden = !text;
    if (stokeBtn) {
      stokeBtn.hidden = !showStoke;
    }
  }

  function refreshStatus(nowMs) {
    var left;
    if (asleep) {
      setStatus('Shh. The fire is resting.', true);
    } else if (sleeping) {
      setStatus('Settling down for the night...', true);
    } else if (sleepAt) {
      left = Math.ceil((sleepAt - nowMs) / 60000);
      setStatus(left <= 1 ? 'Fading to embers in under a minute.' : 'Fading to embers in ' + left + ' min.', false);
    } else {
      setStatus('', false);
    }
  }

  function markPressed(selector, attr, value) {
    var list = controlsEl ? controlsEl.querySelectorAll(selector) : [];
    var i;
    for (i = 0; i < list.length; i++) {
      list[i].setAttribute('aria-pressed', list[i].getAttribute(attr) === String(value) ? 'true' : 'false');
    }
  }

  function setSleep(minutes, quiet) {
    sleepMinutes = minutes;
    if (sleeping) {
      wakeFire(true);
    }
    sleepAt = minutes > 0 ? Date.now() + minutes * 60000 : 0;
    markPressed('[data-min]', 'data-min', minutes);
    refreshStatus(Date.now());
    if (!quiet) {
      announce(minutes > 0 ? 'Sleep timer set. The fire fades to embers in ' + minutes + ' minutes.' : 'Sleep timer off.');
    }
  }

  function beginSleep(nowMs, dueMs) {
    sleeping = true;
    asleep = false;
    sleepStart = Math.min(nowMs - sleepMix * sleepFadeMs, dueMs);
    sleepAt = 0;
    sleepMinutes = 0;
    markPressed('[data-min]', 'data-min', 0);
    refreshStatus(nowMs);
    announce('The fire is settling down for the night.');
  }

  function fallAsleep() {
    asleep = true;
    releaseWakeLock();
    audioSync();
    refreshStatus(Date.now());
    announce('The fire is resting.');
  }

  function wakeFire(quiet) {
    if (!sleeping && sleepMix <= 0) {
      return;
    }
    sleeping = false;
    asleep = false;
    requestWakeLock();
    audioSync();
    refreshStatus(Date.now());
    if (!quiet) {
      announce('The fire is stoked.');
    }
  }

  /* ---- Fire size --------------------------------------------------------- */

  function setSize(index, quiet) {
    sizeIndex = clamp(index | 0, 0, 2);
    markPressed('[data-size]', 'data-size', sizeIndex);
    savePref('npl.fireside.size', SIZE_NAMES[sizeIndex]);
    if (sleeping) {
      wakeFire(true);
    }
    if (!quiet) {
      announce('Fire set to ' + SIZE_LABELS[sizeIndex] + '.');
    }
  }

  /* ---- Sound: a low roar, a little hiss and random crackles --------------- */

  var au = { ctx: null, master: null, roar: null, hiss: null, voices: [], next: 0, timer: 0, failed: false, level: -1 };

  function audioBuild() {
    var AC = win.AudioContext || win.webkitAudioContext;
    if (!AC) {
      return false;
    }
    var ac = new AC();
    var sr = ac.sampleRate || 44100;
    var len = Math.floor(sr * 4);
    var pre = Math.floor(sr * 0.25);
    var whiteBuf = ac.createBuffer(1, len, sr);
    var brownBuf = ac.createBuffer(1, len, sr);
    var w = whiteBuf.getChannelData(0);
    var b = brownBuf.getChannelData(0);
    var head = new Float32Array(pre);
    var last = 0, i, t, f, g;

    /* Brown noise is a random walk. A lead-in is kept so the end of the loop
       can be blended back into its start without a click. */
    for (i = 0; i < pre; i++) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      head[i] = last * 3.5;
    }
    for (i = 0; i < len; i++) {
      w[i] = Math.random() * 2 - 1;
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      b[i] = last * 3.5;
    }
    for (i = 0; i < pre; i++) {
      t = i / pre;
      b[len - pre + i] = b[len - pre + i] * (1 - t) + head[i] * t;
    }

    var master = ac.createGain();
    master.gain.value = 0;
    /* A limiter after the volume control, so a loud pop on top of the roar
       can never clip. */
    var out = ac.destination;
    safely(function () {
      var comp = ac.createDynamicsCompressor();
      comp.threshold.value = -12;
      comp.knee.value = 10;
      comp.ratio.value = 12;
      comp.attack.value = 0.002;
      comp.release.value = 0.2;
      comp.connect(ac.destination);
      out = comp;
    });
    master.connect(out);

    var brown = ac.createBufferSource();
    brown.buffer = brownBuf;
    brown.loop = true;
    var white = ac.createBufferSource();
    white.buffer = whiteBuf;
    white.loop = true;

    var lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 520;
    lp.Q.value = 0.4;
    var hp = ac.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 70;
    var roar = ac.createGain();
    roar.gain.value = 0;
    brown.connect(lp);
    lp.connect(hp);
    hp.connect(roar);
    roar.connect(master);

    var bp = ac.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2600;
    bp.Q.value = 0.45;
    var hiss = ac.createGain();
    hiss.gain.value = 0;
    white.connect(bp);
    bp.connect(hiss);
    hiss.connect(master);

    /* A handful of crackle voices, reused in turn: noise through a band-pass
       filter, with a gain that snaps open and dies away. */
    for (i = 0; i < 6; i++) {
      f = ac.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 3000;
      g = ac.createGain();
      g.gain.value = 0;
      white.connect(f);
      f.connect(g);
      g.connect(master);
      au.voices.push({ f: f, g: g });
    }

    brown.start(0);
    white.start(0);
    au.ctx = ac;
    au.master = master;
    au.roar = roar;
    au.hiss = hiss;
    return true;
  }

  function crackle(when, freq, q, peak, decay) {
    var v = au.voices[au.next];
    au.next = (au.next + 1) % au.voices.length;
    v.f.frequency.setValueAtTime(freq, when);
    v.f.Q.setValueAtTime(q, when);
    v.g.gain.cancelScheduledValues(when);
    v.g.gain.setValueAtTime(0.0001, when);
    v.g.gain.exponentialRampToValueAtTime(peak, when + 0.002);
    v.g.gain.exponentialRampToValueAtTime(0.0001, when + 0.002 + decay);
    v.g.gain.setValueAtTime(0, when + 0.004 + decay);
  }

  function audioTick() {
    var ac = au.ctx;
    if (!ac || ac.state !== 'running') {
      return;
    }
    var now = ac.currentTime + 0.02;
    var span = 0.12;
    var e = pPop * span;
    var roll, when, k;
    var want = soundOn ? Math.pow(volume, 1.5) * (1 - smooth(sleepMix)) : 0;
    if (Math.abs(want - au.level) > 0.002) {
      au.level = want;
      au.master.gain.setTargetAtTime(want, now, 0.1);
    }
    au.roar.gain.setTargetAtTime(pRoar * (0.78 + 0.44 * Math.random()), now, 0.3);
    au.hiss.gain.setTargetAtTime(pHiss * (0.7 + 0.6 * Math.random()), now, 0.2);
    while (e > 0) {
      if (Math.random() < e) {
        roll = Math.random();
        when = now + Math.random() * span;
        if (roll < 0.8) {            /* tick */
          crackle(when, 1800 + Math.random() * 4200, 0.8 + Math.random() * 2.4, 0.2 + Math.random() * 0.8, 0.004 + Math.random() * 0.026);
        } else if (roll < 0.965) {   /* snap */
          crackle(when, 700 + Math.random() * 1100, 1 + Math.random(), 0.9 + Math.random() * 1.1, 0.03 + Math.random() * 0.05);
        } else {                     /* pop, with a few ticks tumbling after it */
          crackle(when, 240 + Math.random() * 360, 1.2, 1.8 + Math.random() * 1.4, 0.08 + Math.random() * 0.08);
          for (k = 0; k < 3; k++) {
            crackle(when + 0.03 + Math.random() * 0.16, 2200 + Math.random() * 3000, 1.5, 0.3 + Math.random() * 0.5, 0.006 + Math.random() * 0.02);
          }
        }
      }
      e -= 1;
    }
  }

  /* Bring the audio in line with what is wanted right now. */
  function audioSync() {
    var want = soundOn && !doc.hidden && !asleep;
    var ac = au.ctx;
    if (!ac) {
      return;
    }
    safely(function () {
      var p;
      if (want) {
        if (ac.state !== 'running') {
          p = ac.resume();
          if (p && p.catch) { p.catch(function () {}); }
        }
        if (!au.timer) {
          au.timer = win.setInterval(function () { safely(audioTick); }, 120);
        }
      } else {
        if (au.timer) {
          win.clearInterval(au.timer);
          au.timer = 0;
        }
        au.level = -1;
        au.master.gain.setTargetAtTime(0, ac.currentTime, 0.06);
        win.setTimeout(function () {
          safely(function () {
            var stillOff = !(soundOn && !doc.hidden && !asleep);
            var p2;
            if (stillOff && ac.state === 'running') {
              p2 = ac.suspend();
              if (p2 && p2.catch) { p2.catch(function () {}); }
            }
          });
        }, 450);
      }
    });
  }

  function showSound() {
    if (!soundBtn) {
      return;
    }
    var text = au.failed ? 'No sound here' : (soundOn ? 'Sound on' : 'Sound off');
    soundBtn.setAttribute('aria-pressed', soundOn ? 'true' : 'false');
    soundBtn.setAttribute('aria-label', text);
    soundBtn.classList.remove('is-armed');
    if (soundLabel) {
      soundLabel.textContent = text;
    }
  }

  /* Only ever called from a tap or key press on the Sound button, which is
     what browsers require before a page may make a noise. */
  function setSound(on) {
    if (on && !au.ctx && !au.failed) {
      if (!safely(audioBuild)) {
        au.failed = true;
      }
    }
    soundOn = !!on && !au.failed;
    savePref('npl.fireside.sound', soundOn ? '1' : '0');
    showSound();
    audioSync();
    announce(au.failed ? 'Sound is not available in this browser.' : (soundOn ? 'Sound on.' : 'Sound off.'));
  }

  /* ---- Keeping the screen awake ------------------------------------------ */

  var wakeLock = null;
  var wakePending = false;

  function requestWakeLock() {
    if (wakeLock || wakePending || doc.hidden || asleep) {
      return;
    }
    safely(function () {
      if (!win.navigator.wakeLock || !win.navigator.wakeLock.request) {
        return;
      }
      wakePending = true;
      win.navigator.wakeLock.request('screen').then(function (lock) {
        wakePending = false;
        if (doc.hidden || asleep) {
          safely(function () { lock.release().catch(function () {}); });
          return;
        }
        wakeLock = lock;
        lock.addEventListener('release', function () {
          if (wakeLock === lock) {
            wakeLock = null;
          }
        });
      }).catch(function () {
        wakePending = false;
      });
    });
  }

  function releaseWakeLock() {
    var lock = wakeLock;
    wakeLock = null;
    if (lock) {
      safely(function () { lock.release().catch(function () {}); });
    }
  }

  /* ---- Full screen ------------------------------------------------------- */

  var root = doc.documentElement;

  function fullElement() {
    return doc.fullscreenElement || doc.webkitFullscreenElement || null;
  }

  function canFullscreen() {
    return !!(doc.fullscreenEnabled || doc.webkitFullscreenEnabled) && !!(root.requestFullscreen || root.webkitRequestFullscreen);
  }

  function toggleFullscreen() {
    safely(function () {
      var p;
      if (fullElement()) {
        p = (doc.exitFullscreen || doc.webkitExitFullscreen).call(doc);
      } else {
        p = (root.requestFullscreen || root.webkitRequestFullscreen).call(root);
      }
      if (p && p.catch) { p.catch(function () {}); }
    });
  }

  function showFullscreen() {
    var on = !!fullElement();
    if (!fullBtn) {
      return;
    }
    fullBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    fullBtn.setAttribute('aria-label', on ? 'Leave full screen' : 'Full screen');
    if (fullLabel) {
      fullLabel.textContent = on ? 'Exit full screen' : 'Full screen';
    }
  }

  /* ---- Chrome that fades away -------------------------------------------- */

  var idle = false;
  var idleTimer = 0;
  var pressing = false;
  var lastPX = -999, lastPY = -999;
  var lastFocus = null;
  var guardUntil = 0;

  function isChrome(node) {
    return !!node && node !== body && ((controlsEl && controlsEl.contains(node)) || (headerEl && headerEl.contains(node)));
  }

  function goIdle() {
    idleTimer = 0;
    if (pressing) {
      idleTimer = win.setTimeout(goIdle, 1000);
      return;
    }
    var active = doc.activeElement;
    if (isChrome(active)) {
      lastFocus = active;
      safely(function () { active.blur(); });
    }
    idle = true;
    body.classList.add('fs-idle');
  }

  /* Any sign of life: show the header and controls, restart the countdown. */
  function poke() {
    if (idle) {
      idle = false;
      body.classList.remove('fs-idle');
    }
    if (idleTimer) {
      win.clearTimeout(idleTimer);
    }
    idleTimer = win.setTimeout(goIdle, IDLE_MS);
  }

  function wireIdle() {
    var opts = { passive: true };

    doc.addEventListener('pointerdown', function (e) {
      /* The tap that wakes the controls must not also press one of them. */
      if (idle) {
        guardUntil = Date.now() + 450;
      }
      pressing = true;
      lastFocus = null;
      lastPX = e.clientX; lastPY = e.clientY;
      poke();
      if (soundOn) { audioSync(); }
    }, opts);
    doc.addEventListener('pointerup', function () { pressing = false; poke(); }, opts);
    doc.addEventListener('pointercancel', function () { pressing = false; }, opts);
    win.addEventListener('blur', function () { pressing = false; });
    doc.addEventListener('pointermove', function (e) {
      /* Browsers send a move when the cursor is hidden or the page changes
         under it; only a real movement counts. */
      var dx = e.clientX - lastPX, dy = e.clientY - lastPY;
      if (dx * dx + dy * dy < 9) {
        return;
      }
      lastPX = e.clientX; lastPY = e.clientY;
      poke();
    }, opts);
    doc.addEventListener('touchstart', function () {
      if (idle) {
        guardUntil = Date.now() + 450;
      }
      poke();
    }, opts);
    doc.addEventListener('wheel', poke, opts);

    doc.addEventListener('keydown', function (e) {
      var wasIdle = idle;
      poke();
      if (e.altKey || e.ctrlKey || e.metaKey) {
        return;
      }
      if (lastFocus && e.key === 'Tab' && !e.shiftKey && (!doc.activeElement || doc.activeElement === body) && doc.contains(lastFocus)) {
        /* Pick up where the keyboard left off before the controls faded. */
        e.preventDefault();
        safely(function () { lastFocus.focus(); });
        lastFocus = null;
        return;
      }
      if (wasIdle && !lastFocus && (e.key === 'Enter' || e.key === ' ')) {
        return;
      }
      if (!e.repeat && (e.key === 'f' || e.key === 'F') && canFullscreen()) {
        toggleFullscreen();
      }
    });
    doc.addEventListener('focusin', function (e) {
      if (isChrome(e.target)) {
        poke();
      }
    });

    /* Swallow the click that belongs to a waking tap. */
    var guard = function (e) {
      if (Date.now() < guardUntil) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    if (controlsEl) {
      controlsEl.addEventListener('click', guard, true);
    }
    if (headerEl) {
      headerEl.addEventListener('click', guard, true);
    }
    poke();
  }

  /* ---- Controls ---------------------------------------------------------- */

  function wireControls() {
    if (!controlsEl) {
      return;
    }
    controlsEl.addEventListener('click', function (e) {
      var t = e.target;
      var btn = t && t.closest ? t.closest('button') : null;
      if (!btn || !controlsEl.contains(btn)) {
        return;
      }
      if (btn === soundBtn) {
        setSound(!soundOn);
      } else if (btn === fullBtn) {
        toggleFullscreen();
      } else if (btn === stokeBtn) {
        wakeFire(false);
      } else if (btn.hasAttribute('data-size')) {
        setSize(parseInt(btn.getAttribute('data-size'), 10) || 0, false);
      } else if (btn.hasAttribute('data-min')) {
        setSleep(parseInt(btn.getAttribute('data-min'), 10) || 0, false);
      }
      poke();
    });

    if (volumeEl) {
      volumeEl.addEventListener('input', function () {
        volume = clamp((parseFloat(volumeEl.value) || 0) / 100, 0, 1);
        savePref('npl.fireside.volume', String(Math.round(volume * 100)));
        if (au.ctx && soundOn) {
          safely(function () {
            au.level = Math.pow(volume, 1.5) * (1 - smooth(sleepMix));
            au.master.gain.setTargetAtTime(au.level, au.ctx.currentTime, 0.05);
          });
        }
        poke();
      });
    }

    if (fullBtn && canFullscreen()) {
      fullBtn.hidden = false;
      doc.addEventListener('fullscreenchange', showFullscreen);
      doc.addEventListener('webkitfullscreenchange', showFullscreen);
      showFullscreen();
    }
  }

  function readPrefs() {
    var v = loadPref('npl.fireside.volume');
    var s = loadPref('npl.fireside.size');
    var n = v === null || v === '' ? NaN : parseFloat(v);
    var i = SIZE_NAMES.indexOf(s);
    if (isFinite(n)) {
      volume = clamp(n / 100, 0, 1);
    }
    if (volumeEl) {
      volumeEl.value = String(Math.round(volume * 100));
    }
    if (i >= 0) {
      sizeIndex = i;
    }
    level = sizeIndex + 1;
    markPressed('[data-size]', 'data-size', sizeIndex);
    markPressed('[data-min]', 'data-min', 0);

    /* Sound always starts off (the browser insists on a tap first). If it was
       on last time, and sound effects are not muted across the Lodge, the
       button invites the visitor to turn it back on. */
    showSound();
    if (soundBtn && loadPref('npl.fireside.sound') === '1' && loadPref('npl.muted') !== '1') {
      soundBtn.classList.add('is-armed');
      soundBtn.setAttribute('aria-label', 'Tap for sound');
      if (soundLabel) {
        soundLabel.textContent = 'Tap for sound';
      }
    }
  }

  /* ---- Start up ---------------------------------------------------------- */

  var resizeTimer = 0;

  function repaint() {
    if (!canDraw || !layout()) {
      return;
    }
    paintScene();
    paintLogs();
    buildFxLists();
    fxCv.width = Math.max(2, Math.round(G.W * fxScale));
    fxCv.height = Math.max(2, Math.round(G.H * fxScale));
    fxc.setTransform(fxScale, 0, 0, fxScale, 0, 0);
    fxc.globalCompositeOperation = 'lighter';
    stage.classList.add('fs-ready');
  }

  function onResize() {
    win.clearTimeout(resizeTimer);
    resizeTimer = win.setTimeout(function () { safely(repaint); }, 160);
  }

  function setUpDrawing() {
    if (!stage || !ambientCv || !litCv || !fireCv || !logsCv || !fxCv || !ambientCv.getContext) {
      return false;
    }
    ambientCtx = ambientCv.getContext('2d', { alpha: false });
    litCtx = litCv.getContext('2d', { alpha: false });
    fireCtx = fireCv.getContext('2d');
    logsCtx = logsCv.getContext('2d');
    fxc = fxCv.getContext('2d');
    lightCv = doc.createElement('canvas');
    lightCtx = lightCv.getContext('2d');
    if (!ambientCtx || !litCtx || !fireCtx || !logsCtx || !fxc || !lightCtx) {
      return false;
    }
    fireCv.width = GW * 2;
    fireCv.height = GH * 2;
    fireImg = fireCtx.createImageData(GW * 2, GH * 2);
    pix = new Uint32Array(fireImg.data.buffer);
    nzA = buildNoise(8, 4, 1234);
    nzB = buildNoise(16, 8, 987);
    buildPalette();
    buildSprites();
    seedSnow();
    return true;
  }

  function init() {
    var i;

    safely(function () {
      var mq = win.matchMedia ? win.matchMedia('(prefers-reduced-motion: reduce)') : null;
      var onChange = function () {
        calm = !!mq.matches;
        if (calm) {
          stage.style.transform = '';
          orbitStep = -1;
          for (i = 0; i < MAX_EMBER; i++) { emLife[i] = 0; }
        }
      };
      if (mq) {
        calm = !!mq.matches;
        if (mq.addEventListener) { mq.addEventListener('change', onChange); } else if (mq.addListener) { mq.addListener(onChange); }
      }
    });

    safely(readPrefs);
    canDraw = !!safely(setUpDrawing);
    if (canDraw) {
      applyPresets(level);
      safely(repaint);
      /* Let the fire catch before the first frame is shown. */
      safely(function () {
        for (i = 0; i < 70; i++) { stepFire(); }
        eFast = eSlow = energy;
        renderFire();
      });
      win.addEventListener('resize', onResize);
      win.addEventListener('orientationchange', onResize);
      safely(function () {
        if (doc.fonts && doc.fonts.ready && doc.fonts.ready.then) {
          /* the panel can change height once the fonts are in */
          doc.fonts.ready.then(function () {
            safely(function () {
              var r = gridEl.getBoundingClientRect();
              var zone = (win.innerHeight || 0) - r.top + 16 + OVERSCAN;
              if (zone > G.floorH + 2 && G.floorH < G.H * 0.34 - 2) { onResize(); }
            });
          });
        }
      });
    }

    safely(wireControls);
    safely(wireIdle);

    doc.addEventListener('visibilitychange', function () {
      if (doc.hidden) {
        stopLoop();
      } else {
        startLoop();
        requestWakeLock();
      }
      audioSync();
    });
    win.addEventListener('pagehide', function () { stopLoop(); });
    win.addEventListener('pageshow', function () { startLoop(); });

    startLoop();
    requestWakeLock();
  }

  /* ---- Test hooks -------------------------------------------------------- */

  win.__fireside = {
    running: function () { return loopOn && !doc.hidden; },
    fps: function () {
      var now;
      if (!loopOn) {
        return 0;
      }
      if (fpsVal) {
        return Math.round(fpsVal * 10) / 10;
      }
      now = win.performance && win.performance.now ? win.performance.now() : 0;
      return now - fpsT > 250 && frames > 0 ? Math.round(frames * 10000 / (now - fpsT)) / 10 : 0;
    },
    state: function () {
      return {
        size: SIZE_NAMES[sizeIndex],
        level: level,
        sleepMinutes: sleepMinutes,
        sleeping: sleeping,
        asleep: asleep,
        sleepMix: sleepMix,
        sound: soundOn,
        audio: au.ctx ? au.ctx.state : 'none',
        volume: volume,
        light: lightNow,
        cost: Math.round(costMs * 100) / 100,
        energy: energy,
        calm: calm,
        idle: idle,
        lights: nLights,
        wakeLock: !!wakeLock,
        sceneScale: sceneScale,
        fxScale: fxScale
      };
    },
    /* Start the sleep fade after `seconds`, taking `fadeSeconds` to fade. */
    sleepIn: function (seconds, fadeSeconds) {
      if (fadeSeconds > 0) {
        sleepFadeMs = fadeSeconds * 1000;
      }
      if (sleeping) {
        wakeFire(true);
      }
      sleepAt = Date.now() + Math.max(0, seconds) * 1000;
    },
    poke: poke
  };

  if (doc.readyState === 'loading') {
    doc.addEventListener('DOMContentLoaded', function () { safely(init); });
  } else {
    safely(init);
  }
})();
