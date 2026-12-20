/*
 * North Pole Lodge - shared page chrome (assets/lodge.js)
 *
 * Plain script, loaded with "defer" by every page. It does three things:
 *   1. Fills <header data-lodge-header> with the site header and keeps the CSS
 *      custom property --header-h equal to the header's real height.
 *   2. Adds the one-line site footer after <main> on full-header pages.
 *   3. Draws a gentle snowfall on a fixed canvas behind the page.
 *
 * It reads these attributes on <body> and follows them if they change later:
 *   data-header   full (default) | compact | none
 *   data-section  home | cinema | games | fireside
 *   data-snow     on (default) | off
 *   data-footer   off  (no footer line)
 *   data-root     only a fallback: the site root normally comes from this
 *                 script's own URL
 *
 * It exposes one global, window.Lodge, with one property: Lodge.root, the
 * absolute URL of the site root with a trailing slash.
 * Every step is wrapped so that a failure here can never break a page.
 */
(function () {
  'use strict';

  var win = window;
  var doc = document;
  var ownScript = doc.currentScript || null;

  var SECTIONS = [
    { id: 'home', label: 'Home', path: 'index.html' },
    { id: 'cinema', label: 'Cinema', path: 'cinema/index.html' },
    { id: 'games', label: 'Workshop', path: 'games/index.html' },
    { id: 'fireside', label: 'Fireside', path: 'fireside/index.html' }
  ];

  var SITE_NAME = 'North Pole Lodge';
  var FOOTER_TAIL = 'movies by the fire, games by the tree.';

  /* Logo mark: a snow-roofed lodge with a lit window under a gold star. */
  var MARK_SVG =
    '<svg class="lodge-mark" viewBox="0 0 32 32" width="30" height="30" aria-hidden="true" focusable="false">' +
    '<path fill="#f2c14e" stroke="#f2c14e" stroke-width=".9" stroke-linejoin="round" d="M16 2.6l1.12 3.06 3.25.12-2.56 2.01.89 3.13L16 9.1l-2.7 1.82.89-3.13-2.56-2.01 3.25-.12z"/>' +
    '<path fill="#c41e3a" d="M7.5 29V22.6L16 16.4l8.5 6.2V29z"/>' +
    '<rect fill="#f2c14e" x="13.2" y="22.2" width="5.6" height="5" rx=".9"/>' +
    '<path fill="none" stroke="#f8f5ee" stroke-width="3.3" stroke-linecap="round" stroke-linejoin="round" d="M4.8 23.4L16 15.1l11.2 8.3"/>' +
    '</svg>';

  var BACK_SVG =
    '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">' +
    '<path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" d="M14.5 5.5L8 12l6.5 6.5"/>' +
    '</svg>';

  function safely(fn) {
    try {
      return fn();
    } catch (err) {
      /* The page matters more than its decorations: carry on. */
    }
  }

  /* ---- Site root -------------------------------------------------------- */

  function findRoot() {
    var pattern = /^(.*\/)assets\/lodge\.js(?:[?#].*)?$/;
    var match = null;
    var i;

    try {
      if (ownScript && ownScript.src) {
        match = pattern.exec(ownScript.src);
      }
      if (!match) {
        var scripts = doc.getElementsByTagName('script');
        for (i = 0; i < scripts.length && !match; i++) {
          match = pattern.exec(scripts[i].src || '');
        }
      }
      if (match) {
        return match[1];
      }
    } catch (err) { /* fall through to data-root */ }

    try {
      var attr = doc.body ? doc.body.getAttribute('data-root') : null;
      var url = new URL(attr || './', doc.baseURI || win.location.href).href;
      url = url.replace(/[?#].*$/, '');
      return url.charAt(url.length - 1) === '/' ? url : url + '/';
    } catch (err) { /* fall through */ }

    return './';
  }

  var root = findRoot();

  safely(function () {
    if (!win.Lodge || typeof win.Lodge !== 'object') {
      win.Lodge = {};
    }
    win.Lodge.root = root;
  });

  /* ---- Header and footer ------------------------------------------------ */

  var header = null;
  var headerKey = '';
  var headerMode = 'full';
  var footer = null;
  var lastHeaderH = '';
  var resizeObserver = null;

  function readMode() {
    var mode = doc.body.getAttribute('data-header');
    return mode === 'compact' || mode === 'none' ? mode : 'full';
  }

  function samePage(href) {
    try {
      var a = new URL(href, win.location.href);
      var here = win.location;
      var strip = function (p) { return p.replace(/index\.html$/, ''); };
      return a.origin === here.origin && strip(a.pathname) === strip(here.pathname);
    } catch (err) {
      return false;
    }
  }

  function brandLink() {
    var a = doc.createElement('a');
    a.className = 'lodge-brand';
    a.href = root + 'index.html';
    a.innerHTML = MARK_SVG + '<span class="lodge-brand__name">' + SITE_NAME + '</span>';
    return a;
  }

  function fillHeader(mode, section) {
    var inner = doc.createElement('div');
    inner.className = 'lodge-header__inner';

    if (mode === 'compact') {
      var hub = SECTIONS[0];
      if (section === 'games') { hub = SECTIONS[2]; }
      if (section === 'cinema') { hub = SECTIONS[1]; }

      var back = doc.createElement('a');
      back.className = 'lodge-back';
      back.href = root + hub.path;
      back.setAttribute('aria-label', 'Back to ' + hub.label);
      back.innerHTML = BACK_SVG + '<span>' + hub.label + '</span>';

      inner.appendChild(back);
      inner.appendChild(brandLink());
    } else {
      var nav = doc.createElement('nav');
      nav.className = 'lodge-nav';
      nav.setAttribute('aria-label', 'Site sections');

      SECTIONS.forEach(function (item) {
        var a = doc.createElement('a');
        a.className = 'lodge-nav__link';
        a.href = root + item.path;
        a.textContent = item.label;
        if (item.id === section) {
          a.setAttribute('aria-current', samePage(a.href) ? 'page' : 'true');
        }
        nav.appendChild(a);
      });

      inner.appendChild(brandLink());
      inner.appendChild(nav);
    }

    while (header.firstChild) {
      header.removeChild(header.firstChild);
    }
    header.appendChild(inner);
  }

  function renderHeader() {
    var found = doc.querySelector('[data-lodge-header]');
    var mode = readMode();
    var section = doc.body.getAttribute('data-section') || '';
    var key = mode + '|' + section;

    if (found !== header) {
      header = found;
      headerKey = '';
      if (resizeObserver) {
        resizeObserver.disconnect();
        if (header) { resizeObserver.observe(header); }
      }
    }
    headerMode = mode;
    if (!header || key === headerKey) {
      return;
    }
    headerKey = key;

    header.classList.remove('lodge-header--full', 'lodge-header--compact');
    if (mode === 'none') {
      while (header.firstChild) {
        header.removeChild(header.firstChild);
      }
      header.hidden = true;
      return;
    }
    header.hidden = false;
    header.classList.add('lodge-header--' + mode);
    fillHeader(mode, section);
  }

  function measureHeader() {
    var h = 0;
    if (header && headerMode !== 'none') {
      h = header.getBoundingClientRect().height || 0;
    }
    var value = (Math.round(h * 100) / 100) + 'px';
    if (value === lastHeaderH) {
      return;
    }
    lastHeaderH = value;
    /* On <html> for anyone reading :root, and on <body> so it wins over the
       pre-script default that theme.css declares there. */
    doc.documentElement.style.setProperty('--header-h', value);
    doc.body.style.setProperty('--header-h', value);
  }

  /* True when nothing that takes up room comes after the footer, so it is safe
     to slide it down to the bottom of the window on a short page. */
  function footerIsLast() {
    var skip = { SCRIPT: 1, STYLE: 1, TEMPLATE: 1, LINK: 1, NOSCRIPT: 1 };
    var el = footer.nextElementSibling;
    while (el) {
      if (!skip[el.tagName]) {
        var cs = win.getComputedStyle(el);
        if (cs.display !== 'none' && cs.position !== 'fixed' && cs.position !== 'absolute') {
          return false;
        }
      }
      el = el.nextElementSibling;
    }
    return footer.parentNode === doc.body;
  }

  function renderFooter() {
    var body = doc.body;
    var want = headerMode === 'full' &&
      body.getAttribute('data-footer') !== 'off' &&
      (header || body.getAttribute('data-header') === 'full');

    if (!want) {
      if (footer && footer.parentNode) {
        footer.parentNode.removeChild(footer);
      }
      footer = null;
      return;
    }
    if (footer && footer.parentNode) {
      return;
    }

    footer = doc.createElement('footer');
    footer.className = 'lodge-footer';
    var line = doc.createElement('p');
    var name = doc.createElement('strong');
    name.textContent = SITE_NAME;
    var dot = doc.createElement('span');
    dot.className = 'lodge-footer__dot';
    dot.setAttribute('aria-hidden', 'true');
    dot.textContent = ' \u00b7 ';
    var tail = doc.createElement('span');
    tail.textContent = FOOTER_TAIL;
    line.appendChild(name);
    line.appendChild(doc.createTextNode(' '));
    line.appendChild(dot);
    line.appendChild(tail);
    footer.appendChild(line);

    var main = doc.querySelector('main');
    if (main && main.parentNode) {
      main.parentNode.insertBefore(footer, main.nextSibling);
    } else {
      body.appendChild(footer);
    }
    if (footerIsLast()) {
      footer.classList.add('lodge-footer--pinned');
    }
  }

  /* ---- Snowfall --------------------------------------------------------- */

  var snow = (function () {
    var TAU = Math.PI * 2;
    /* Three depths: far (small, slow, faint), middle, near (big, quick, bright). */
    var ALPHA = [0.42, 0.62, 0.82];
    var canvas = null;
    var ctx = null;
    var flakes = [];
    var w = 0;
    var h = 0;
    var raf = 0;
    var lastT = 0;
    var active = false;

    function rand(a, b) {
      return a + Math.random() * (b - a);
    }

    function newFlake(f, anywhere) {
      var roll = Math.random();
      var depth = roll < 0.5 ? 0 : (roll < 0.84 ? 1 : 2);
      f.depth = depth;
      f.r = depth === 0 ? rand(0.8, 1.3) : (depth === 1 ? rand(1.4, 2) : rand(2.2, 3));
      f.vy = depth === 0 ? rand(14, 22) : (depth === 1 ? rand(24, 36) : rand(40, 54));
      f.sway = rand(5, 14) * (1 + depth * 0.35);
      f.phase = rand(0, TAU);
      f.turn = rand(0.4, 1.1);
      f.x = rand(0, w);
      f.y = anywhere ? rand(0, h) : -4 - rand(0, 20);
      return f;
    }

    function fit() {
      if (!canvas) { return; }
      var cw = canvas.clientWidth || win.innerWidth || 0;
      var ch = canvas.clientHeight || win.innerHeight || 0;
      if (!cw || !ch || (cw === w && ch === h)) {
        return;
      }
      var dpr = Math.min(win.devicePixelRatio || 1, 1.5);
      if (cw * ch * dpr * dpr > 4e6) {
        dpr = 1; /* very large windows: keep the canvas cheap */
      }
      w = cw;
      h = ch;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#ffffff';

      /* About 40 flakes on a phone, up to 120 on a large screen. */
      var want = Math.max(40, Math.min(120, Math.round((w * h) / 11000)));
      while (flakes.length < want) {
        flakes.push(newFlake({}, true));
      }
      flakes.length = want;
      for (var i = 0; i < flakes.length; i++) {
        if (flakes[i].x > w) { flakes[i].x = rand(0, w); }
        if (flakes[i].y > h) { flakes[i].y = rand(0, h); }
      }
    }

    function frame(t) {
      raf = win.requestAnimationFrame(frame);
      var dt = t - lastT;
      if (dt < 30) {
        return; /* about 30 frames a second is plenty for drifting snow */
      }
      lastT = t;
      dt = Math.min(dt, 100) / 1000;

      ctx.clearRect(0, 0, w, h);
      for (var depth = 0; depth < 3; depth++) {
        ctx.globalAlpha = ALPHA[depth];
        ctx.beginPath();
        for (var i = 0; i < flakes.length; i++) {
          var f = flakes[i];
          if (f.depth !== depth) { continue; }
          f.phase += f.turn * dt;
          f.y += f.vy * dt;
          f.x += (Math.cos(f.phase) * f.sway + 3) * dt;
          if (f.y - f.r > h) {
            newFlake(f, false);
          } else if (f.x < -6) {
            f.x = w + 5;
          } else if (f.x > w + 6) {
            f.x = -5;
          }
          ctx.moveTo(f.x + f.r, f.y);
          ctx.arc(f.x, f.y, f.r, 0, TAU);
        }
        ctx.fill();
      }
    }

    function play() {
      if (active && !raf && !doc.hidden && ctx) {
        lastT = 0;
        raf = win.requestAnimationFrame(frame);
      }
    }

    function pause() {
      if (raf) {
        win.cancelAnimationFrame(raf);
        raf = 0;
      }
    }

    function start() {
      if (active) { return; }
      if (!canvas) {
        var c = doc.createElement('canvas');
        var context = c.getContext && c.getContext('2d');
        if (!context || !win.requestAnimationFrame) {
          return;
        }
        c.className = 'lodge-snow';
        c.setAttribute('aria-hidden', 'true');
        /* Styled inline so the canvas can never land in the page flow, even if
           theme.css did not load. 100vh / 100lvh keeps its size steady while a
           phone's address bar slides in and out. */
        c.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100vh;' +
          'z-index:-1;pointer-events:none;display:block;margin:0;padding:0;border:0;' +
          'background:none;opacity:1;';
        c.style.height = '100lvh';
        doc.body.appendChild(c);
        canvas = c;
        ctx = context;
      }
      active = true;
      fit();
      play();
    }

    function stop() {
      active = false;
      pause();
      if (canvas && canvas.parentNode) {
        canvas.parentNode.removeChild(canvas);
      }
      canvas = null;
      ctx = null;
      flakes = [];
      w = 0;
      h = 0;
    }

    return {
      start: start,
      stop: stop,
      fit: fit,
      play: play,
      pause: pause
    };
  })();

  var motionQuery = null;

  function syncSnow() {
    var off = doc.body.getAttribute('data-snow') === 'off';
    var calm = !!(motionQuery && motionQuery.matches);
    if (off || calm) {
      snow.stop();
    } else {
      snow.start();
    }
  }

  /* ---- Wiring ----------------------------------------------------------- */

  function render() {
    safely(renderHeader);
    safely(measureHeader);
    safely(renderFooter);
  }

  function init() {
    if (!doc.body) {
      return;
    }

    safely(function () {
      if (win.matchMedia) {
        motionQuery = win.matchMedia('(prefers-reduced-motion: reduce)');
        var onMotion = function () { safely(syncSnow); };
        if (motionQuery.addEventListener) {
          motionQuery.addEventListener('change', onMotion);
        } else if (motionQuery.addListener) {
          motionQuery.addListener(onMotion);
        }
      }
    });

    safely(function () {
      if (win.ResizeObserver) {
        resizeObserver = new win.ResizeObserver(function () { safely(measureHeader); });
      }
    });

    render();
    safely(syncSnow);

    var resizeTimer = 0;
    var onResize = function () {
      safely(measureHeader);
      win.clearTimeout(resizeTimer);
      resizeTimer = win.setTimeout(function () {
        safely(measureHeader);
        safely(snow.fit);
      }, 150);
    };
    win.addEventListener('resize', onResize);
    win.addEventListener('orientationchange', onResize);
    win.addEventListener('load', function () { safely(measureHeader); });
    win.addEventListener('pageshow', function () {
      safely(measureHeader);
      safely(snow.play);
    });

    doc.addEventListener('visibilitychange', function () {
      safely(doc.hidden ? snow.pause : snow.play);
    });

    safely(function () {
      if (doc.fonts && doc.fonts.ready && doc.fonts.ready.then) {
        doc.fonts.ready.then(function () { safely(measureHeader); });
      }
    });

    /* Follow later changes, for example a game that sets data-snow="off"
       while a round is being played. */
    safely(function () {
      if (!win.MutationObserver) { return; }
      new win.MutationObserver(function () {
        render();
        safely(syncSnow);
      }).observe(doc.body, {
        attributes: true,
        attributeFilter: ['data-header', 'data-section', 'data-snow', 'data-footer']
      });
    });
  }

  if (doc.readyState === 'loading') {
    doc.addEventListener('DOMContentLoaded', function () { safely(init); });
  } else {
    safely(init);
  }
})();
