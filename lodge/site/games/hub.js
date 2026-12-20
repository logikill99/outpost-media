/* North Pole Lodge - The Workshop (games hub)
   Loads games.json, lays the cards out, and handles filters, best scores and "Surprise me".
   Plain script, no dependencies. Works whether or not ../assets/lodge.js loaded. */
(function () {
  'use strict';

  var DATA_URL = 'games.json';
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var BEST_PREFIX = 'npl.best.';
  var LAST_PICK_KEY = 'npl.hub.lastPick';
  var MAX_ICON_LENGTH = 24000;
  var FONT_WAIT_MS = 1500;
  var NUMBER_WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];

  // Shown when a game has no icon, or its icon fails the safety check below.
  var DEFAULT_ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' +
    '<path d="M11 29h42v25a4 4 0 0 1-4 4H15a4 4 0 0 1-4-4z" fill="#c41e3a"/>' +
    '<rect x="7" y="20" width="50" height="11" rx="3" fill="#8f1329"/>' +
    '<path d="M28 20h8v38h-8z" fill="#f2c14e"/>' +
    '<path d="M32 20c-4-10-17-9-14-2 1.5 3.2 8 3 14 2zm0 0c4-10 17-9 14-2-1.5 3.2-8 3-14 2z" fill="#f2c14e"/>' +
    '<circle cx="32" cy="19" r="3.5" fill="#c9962a"/>' +
    '<path d="M52 6l1.2 3 3 1.2-3 1.2-1.2 3-1.2-3-3-1.2 3-1.2z" fill="#f8f5ee"/>' +
    '</svg>';

  var grid = document.getElementById('hub-grid');
  if (!grid) { return; }

  var els = {
    lede: document.getElementById('hub-lede'),
    surprise: document.getElementById('hub-surprise'),
    cta: document.querySelector('.hub-cta'),
    toolbar: document.getElementById('hub-toolbar'),
    status: document.getElementById('hub-status'),
    message: document.getElementById('hub-message'),
    messageTitle: document.getElementById('hub-message-title'),
    messageText: document.getElementById('hub-message-text'),
    messageAction: document.getElementById('hub-message-action'),
    messageHome: document.getElementById('hub-message-home'),
    tip: document.getElementById('hub-tip'),
    tipText: document.getElementById('hub-tip-text'),
    note: document.getElementById('hub-note')
  };
  var filterButtons = Array.prototype.slice.call(document.querySelectorAll('.hub-filter'));

  var skeleton = grid.innerHTML; // static placeholder markup from index.html, reused on retry
  var cards = [];            // [{ game, item, link, chips, best, bestLabel }]
  var currentFilter = 'all';
  var rolling = false;
  var timers = [];
  var messageHandler = null;
  var loadToken = 0;
  var refocusAfterLoad = false; // set by "Try again", so keyboard focus is not dropped on the floor

  /* ------------------------------------------------------------------ helpers */

  function prefersReducedMotion() {
    try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }
    catch (e) { return false; }
  }

  function readStore(store, key) {
    try { return window[store].getItem(key); } catch (e) { return null; }
  }

  function writeStore(store, key, value) {
    try { window[store].setItem(key, value); } catch (e) { /* private browsing: carry on */ }
  }

  function later(fn, ms) {
    var id = window.setTimeout(fn, ms);
    timers.push(id);
    return id;
  }

  function clearTimers() {
    while (timers.length) { window.clearTimeout(timers.pop()); }
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) { node.className = className; }
    if (text != null) { node.textContent = text; }
    return node;
  }

  function setText(node, text) {
    if (node && node.textContent !== text) { node.textContent = text; }
  }

  function cleanText(value, max) {
    if (typeof value !== 'string') { return ''; }
    var text = value.replace(/\s+/g, ' ').trim();
    return text.length > max ? text.slice(0, max - 1).trim() + '\u2026' : text;
  }

  function titleFromSlug(slug) {
    return slug.split('-').map(function (word) {
      return word.charAt(0).toUpperCase() + word.slice(1);
    }).join(' ');
  }

  function countWord(n) {
    return n >= 0 && n < NUMBER_WORDS.length ? NUMBER_WORDS[n] : String(n);
  }

  function listNames(names) {
    if (names.length <= 1) { return names.slice(); }
    var out = [];
    names.forEach(function (name, i) {
      if (i > 0) { out.push(i === names.length - 1 ? ' and ' : ', '); }
      out.push(name);
    });
    return out;
  }

  // The display font arrives separately from the page. Cards first set in the stand-in serif
  // would re-wrap, and jump, when it lands. So the loading shelf stays up a moment longer if
  // the font is nearly here, but never for more than FONT_WAIT_MS after this script started.
  function waitForDisplayFont() {
    return new Promise(function (resolve) {
      var timer = window.setTimeout(resolve, FONT_WAIT_MS);
      function done() { window.clearTimeout(timer); resolve(); }
      try {
        if (document.fonts && typeof document.fonts.load === 'function') {
          document.fonts.load('700 24px "Lodge Display"').then(done, done);
        } else {
          done();
        }
      } catch (e) { done(); }
    });
  }

  /* --------------------------------------------------------- icon safety check
     An icon is one inline SVG string. It is only used if it starts with "<svg" and has
     no script, no on-event attributes and nothing that points outside itself (href, src
     or url() may only name a #fragment inside the same icon). Anything else gets the
     default gift icon. */

  var BLOCKED_TAGS = {
    script: 1, foreignobject: 1, iframe: 1, object: 1, embed: 1, a: 1, audio: 1, video: 1,
    canvas: 1, link: 1, meta: 1, base: 1, form: 1, input: 1, button: 1, textarea: 1, select: 1
  };
  var DROPPED_TAGS = { title: 1, desc: 1, metadata: 1 };
  var REF_ATTRS = { href: 1, 'xlink:href': 1, src: 1, srcset: 1, action: 1, formaction: 1, poster: 1, data: 1, ping: 1 };
  var OUTSIDE_VALUE = /\/\/|\\|\b(?:javascript|vbscript|data|blob|file|filesystem|about)\s*:|@import|expression\s*\(|image-set\s*\(|\bsrc\s*\(|-moz-binding|behavior\s*:/i;

  function onlyLocalUrls(text) {
    var re = /url\s*\(\s*["']?\s*([^"')\s]*)/gi;
    var match;
    while ((match = re.exec(text))) {
      if (match[1].charAt(0) !== '#') { return false; }
    }
    return true;
  }

  function isLocalRef(value) {
    return /^\s*#[^\s#]+\s*$/.test(value);
  }

  function parseIcon(markup) {
    if (typeof markup !== 'string') { return null; }
    var text = markup.trim();
    if (text.length < 12 || text.length > MAX_ICON_LENGTH) { return null; }

    // Quick checks on the raw string.
    if (!/^<svg[\s>]/i.test(text)) { return null; }
    if (/<\s*\/?\s*script/i.test(text)) { return null; }
    if (/[\s"'\/]on[a-z]+\s*=/i.test(text)) { return null; }
    if (/\s(?:xlink:)?href\s*=\s*["']?\s*[^"'#\s>]/i.test(text)) { return null; }
    if (/\ssrc(?:set)?\s*=/i.test(text)) { return null; }
    if (!onlyLocalUrls(text)) { return null; }

    // Then the same again on the parsed tree. A <template> is inert: nothing in it runs or loads.
    var template = document.createElement('template');
    template.innerHTML = text;
    var holder = template.content;
    if (!holder) { return null; }
    var svg = holder.firstElementChild;
    if (!svg || holder.childElementCount !== 1) { return null; }
    if (svg.namespaceURI !== SVG_NS || svg.localName !== 'svg') { return null; }
    var i;
    for (i = 0; i < holder.childNodes.length; i++) {
      var top = holder.childNodes[i];
      // Besides the one <svg>, only blank text and comments may sit at the top level.
      if (top !== svg && top.nodeType !== 8 && (top.nodeType !== 3 || top.nodeValue.trim())) { return null; }
    }

    var nodes = [svg].concat(Array.prototype.slice.call(svg.querySelectorAll('*')));
    var dropped = [];
    for (i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      var name = node.localName.toLowerCase();
      if (DROPPED_TAGS[name]) { dropped.push(node); continue; }
      if (node.namespaceURI !== SVG_NS) {
        // Text inside <title>/<desc> may hold HTML nodes; those parents are removed below.
        if (node.closest && node.closest('title, desc, metadata')) { continue; }
        return null;
      }
      if (BLOCKED_TAGS[name]) { return null; }
      if (name === 'style') {
        var css = node.textContent || '';
        if (OUTSIDE_VALUE.test(css) || !onlyLocalUrls(css)) { return null; }
      }
      if (/^(?:animate|set|animatetransform|animatemotion)$/.test(name)) {
        var target = (node.getAttribute('attributeName') || '').toLowerCase();
        if (target.indexOf('on') === 0 || target.indexOf('href') !== -1) { return null; }
      }
      for (var a = 0; a < node.attributes.length; a++) {
        var attr = node.attributes[a];
        var attrName = attr.name.toLowerCase();
        var value = attr.value;
        if (attrName === 'xmlns' || attrName.indexOf('xmlns:') === 0) { continue; }
        if (attrName.indexOf('on') === 0) { return null; }
        if (REF_ATTRS[attrName]) {
          if (!isLocalRef(value)) { return null; }
          continue;
        }
        if (OUTSIDE_VALUE.test(value) || !onlyLocalUrls(value)) { return null; }
      }
    }
    dropped.forEach(function (node) {
      if (node.parentNode) { node.parentNode.removeChild(node); }
    });
    return svg;
  }

  // Ids are page-wide, so two icons that both call a gradient "g" would clash.
  // Give every id inside an icon a prefix of its own and rewrite the references.
  function scopeIds(svg, prefix) {
    var map = {};
    svg.removeAttribute('id');
    var withId = svg.querySelectorAll('[id]');
    if (!withId.length) { return map; }
    Array.prototype.forEach.call(withId, function (node) {
      var old = node.getAttribute('id');
      map[old] = prefix + old;
      node.setAttribute('id', prefix + old);
    });
    function rewriteUrls(value) {
      return value.replace(/url\(\s*(["']?)\s*#([^"')\s]+)\s*\1\s*\)/gi, function (all, quote, id) {
        return Object.prototype.hasOwnProperty.call(map, id) ? 'url(#' + map[id] + ')' : all;
      });
    }
    Array.prototype.forEach.call(svg.querySelectorAll('*'), function (node) {
      if (node.localName.toLowerCase() === 'style') {
        node.textContent = rewriteUrls(node.textContent || '');
      }
      for (var a = 0; a < node.attributes.length; a++) {
        var attr = node.attributes[a];
        var attrName = attr.name.toLowerCase();
        var value = attr.value;
        if (attrName === 'href' || attrName === 'xlink:href') {
          var id = value.trim().slice(1);
          if (Object.prototype.hasOwnProperty.call(map, id)) { attr.value = '#' + map[id]; }
        } else if (attrName !== 'id' && value.indexOf('url(') !== -1) {
          attr.value = rewriteUrls(value);
        }
      }
    });
    return map;
  }

  // A <style> inside inline SVG applies to the whole page, not only to its own icon. Fence
  // every plain rule inside this icon and drop every at-rule (@import, @font-face, @media,
  // @keyframes: their names are page-wide too), so one icon cannot restyle another icon or
  // the hub. Returns false if the styles cannot be read.
  function scopeStyles(svg, rootId, idMap) {
    var styles = svg.querySelectorAll('style');
    if (!styles.length) { return true; }
    var scratch = document.implementation.createHTMLDocument('');
    svg.setAttribute('id', rootId);
    for (var s = 0; s < styles.length; s++) {
      var probe = scratch.createElement('style');
      probe.textContent = styles[s].textContent || '';
      scratch.head.appendChild(probe);
      var rules = probe.sheet && probe.sheet.cssRules;
      if (!rules) { return false; }
      var out = [];
      for (var r = 0; r < rules.length; r++) {
        var rule = rules[r];
        if (rule.type === 1 && rule.selectorText) { // an ordinary style rule
          var fenced = rule.selectorText.split(',').map(function (selector) {
            var own = selector.trim().replace(/#([\w-]+)/g, function (all, id) {
              return Object.prototype.hasOwnProperty.call(idMap, id) ? '#' + idMap[id] : all;
            });
            return '#' + rootId + ' ' + own;
          });
          out.push(fenced.join(', ') + ' { ' + rule.style.cssText + ' }');
        }
      }
      styles[s].textContent = out.join('\n');
      scratch.head.removeChild(probe);
    }
    return true;
  }

  function dressIcon(svg) {
    if (!svg.getAttribute('viewBox')) {
      var w = parseFloat(svg.getAttribute('width'));
      var h = parseFloat(svg.getAttribute('height'));
      svg.setAttribute('viewBox', w > 0 && h > 0 ? '0 0 ' + w + ' ' + h : '0 0 64 64');
    }
    svg.removeAttribute('width');
    svg.removeAttribute('height');
    svg.setAttribute('class', 'game-card__icon');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    return svg;
  }

  function buildIcon(markup, slug) {
    var svg = null;
    try {
      svg = parseIcon(markup);
      if (svg) {
        var prefix = 'gi-' + slug + '-';
        var idMap = scopeIds(svg, prefix);
        if (!scopeStyles(svg, prefix + '-icon', idMap)) { svg = null; }
      }
    } catch (e) { svg = null; }
    var own = !!svg;
    if (!svg) {
      try { svg = parseIcon(DEFAULT_ICON); } catch (e2) { svg = null; }
    }
    if (!svg) { svg = document.createElementNS(SVG_NS, 'svg'); }
    svg.setAttribute('data-icon', own ? 'own' : 'default');
    return dressIcon(svg);
  }

  /* --------------------------------------------------------------- small glyphs */

  function glyph(paths) {
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    paths.forEach(function (d) {
      var path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('d', d);
      path.setAttribute('fill', 'currentColor');
      svg.appendChild(path);
    });
    return svg;
  }

  var HEAD_ONE = 'M8 8.2a3.1 3.1 0 1 0 0-6.2 3.1 3.1 0 0 0 0 6.2zM2.5 14.5c0-3 2.4-5 5.5-5s5.5 2 5.5 5z';
  var HEADS_TWO = [
    'M5.5 8a2.8 2.8 0 1 0 0-5.6A2.8 2.8 0 0 0 5.5 8zM.5 14.5c0-2.9 2.1-4.8 5-4.8s5 1.9 5 4.8z',
    'M11.2 8.2a2.5 2.5 0 1 0-1.3-4.6 4 4 0 0 1-.4 4 2.5 2.5 0 0 0 1.7.6zM11.8 14.5h3.7c0-2.7-1.8-4.5-4.3-4.5-.4 0-.7 0-1 .1 1 1 1.6 2.5 1.6 4.4z'
  ];
  var STAR = 'M8 1.2l2 4.3 4.7.6-3.5 3.2.9 4.7L8 11.7 3.9 14l.9-4.7L1.3 6.1 6 5.5z';

  /* ------------------------------------------------------------------- the data */

  function normalizeGames(data) {
    if (!Array.isArray(data)) { throw new Error('games.json is not a list'); }
    var seen = {};
    var games = [];
    data.forEach(function (raw) {
      if (!raw || typeof raw !== 'object') { return; }
      var slug = typeof raw.slug === 'string' ? raw.slug.trim() : '';
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 60 || seen[slug]) { return; }
      seen[slug] = true;
      games.push({
        slug: slug,
        title: cleanText(raw.title, 48) || titleFromSlug(slug),
        tagline: cleanText(raw.tagline, 140),
        players: /2/.test(String(raw.players)) ? '1-2' : '1', // "1-2", "2" or 2 all mean it can be shared
        controls: cleanText(raw.controls, 140),
        lowerIsBetter: raw.lowerIsBetter === true,
        icon: typeof raw.icon === 'string' ? raw.icon : ''
      });
    });
    if (!games.length) { throw new Error('games.json has no games'); }
    return games;
  }

  function readBest(slug) {
    var raw = readStore('localStorage', BEST_PREFIX + slug);
    if (raw == null || String(raw).trim() === '') { return null; }
    var n = Number(raw);
    if (!isFinite(n) || n <= 0) { return null; } // no record worth showing yet
    var rounded = Math.round(n * 100) / 100;
    try {
      // Seven digits or more would not fit on a phone-sized card: 1,234,567 becomes 1.2M.
      if (rounded >= 1e6) { return rounded.toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 1 }); }
      return rounded.toLocaleString('en-US', { maximumFractionDigits: 2 });
    } catch (e) { return String(rounded); }
  }

  /* ---------------------------------------------------------------- rendering */

  function buildCard(game) {
    var item = el('li', 'hub-grid__item');
    item.setAttribute('data-slug', game.slug);
    item.setAttribute('data-players', game.players);

    var link = el('a', 'game-card');
    link.href = game.slug + '/index.html';

    var art = el('div', 'game-card__art');
    art.appendChild(buildIcon(game.icon, game.slug));
    link.appendChild(art);

    var body = el('div', 'game-card__body');
    body.appendChild(el('h3', 'display game-card__title', game.title));
    if (game.tagline) { body.appendChild(el('p', 'game-card__tagline', game.tagline)); }

    var chips = el('div', 'game-card__chips');
    var two = game.players === '1-2';
    var playersChip = el('span', 'chip hub-chip hub-chip--players');
    playersChip.appendChild(glyph(two ? HEADS_TWO : [HEAD_ONE]));
    playersChip.appendChild(el('span', '', two ? '1-2 players' : '1 player'));
    chips.appendChild(playersChip);
    body.appendChild(chips);
    link.appendChild(body);
    item.appendChild(link);

    return { game: game, item: item, link: link, chips: chips, best: null, bestLabel: null };
  }

  function refreshBest() {
    cards.forEach(function (card) {
      var best = readBest(card.game.slug);
      if (best == null) {
        if (card.best && card.best.parentNode) { card.best.parentNode.removeChild(card.best); }
        card.best = null;
        card.bestLabel = null;
        return;
      }
      if (!card.best) {
        card.best = el('span', 'chip chip--gold hub-chip hub-chip--best');
        card.best.appendChild(glyph([STAR]));
        card.bestLabel = el('span', '');
        card.best.appendChild(card.bestLabel);
        card.chips.appendChild(card.best);
      }
      setText(card.bestLabel, 'Best: ' + best);
    });
  }

  function matchesFilter(game, filter) {
    if (filter === 'one') { return game.players === '1'; }
    if (filter === 'two') { return game.players === '1-2'; }
    return true;
  }

  function describe(count, filter) {
    var games = count === 1 ? '1 game' : count + ' games';
    if (filter === 'one') { return games + ' for one player'; }
    if (filter === 'two') { return games + ' for two. ' + (count === 1 ? 'It works' : 'They work') + ' solo too.'; }
    return (count === 1 ? '1 game' : 'All ' + count + ' games') + ', ready when you are';
  }

  function setStatus(text) { setText(els.status, text); }

  function showMessage(title, text, actionLabel, onAction, showHome) {
    setText(els.messageTitle, title);
    setText(els.messageText, text);
    setText(els.messageAction, actionLabel);
    messageHandler = onAction;
    els.messageHome.hidden = !showHome;
    els.message.hidden = false;
  }

  function hideMessage() {
    els.message.hidden = true;
    messageHandler = null;
  }

  function applyFilter(filter, animate) {
    currentFilter = filter;
    filterButtons.forEach(function (button) {
      button.setAttribute('aria-pressed', button.getAttribute('data-filter') === filter ? 'true' : 'false');
    });

    var shown = 0;
    var useMotion = animate && !prefersReducedMotion();
    cards.forEach(function (card) {
      var match = matchesFilter(card.game, filter);
      var wasHidden = card.item.hidden;
      card.item.hidden = !match;
      card.item.classList.remove('is-entering');
      if (match) {
        shown++;
        if (useMotion && wasHidden) {
          void card.item.offsetWidth; // restart the little pop-in
          card.item.classList.add('is-entering');
        }
      }
    });

    grid.hidden = shown === 0;
    els.surprise.disabled = shown === 0 || rolling;
    if (shown === 0) {
      setStatus('No games on this shelf');
      els.message.removeAttribute('role');
      showMessage(
        'Nothing on this shelf yet',
        'The elves have not built a game like that. Yet.',
        'Show all the games',
        function () { applyFilter('all', true); focusFilter('all'); },
        false
      );
    } else {
      hideMessage();
      setStatus(describe(shown, filter));
    }

    // The pass-the-phone tip only makes sense while two-player games are on show.
    var twoShown = cards.some(function (card) { return card.game.players === '1-2' && !card.item.hidden; });
    els.tip.hidden = !twoShown;
  }

  // True when the control that had focus has just been hidden, leaving focus on the page itself.
  function focusWasDropped() {
    var active = document.activeElement;
    return !active || active === document.body || active === document.documentElement;
  }

  function focusFilter(filter) {
    filterButtons.forEach(function (button) {
      if (button.getAttribute('data-filter') === filter) {
        try { button.focus({ preventScroll: true }); } catch (e) { button.focus(); }
      }
    });
  }

  function writeTip() {
    var shared = cards.filter(function (card) { return card.game.players === '1-2'; });
    if (!shared.length) { return; }
    var node = els.tipText;
    while (node.firstChild) { node.removeChild(node.firstChild); }
    var parts = listNames(shared);
    parts.forEach(function (part) {
      if (typeof part === 'string') {
        node.appendChild(document.createTextNode(part));
      } else {
        var link = el('a', '', part.game.title);
        link.href = part.link.getAttribute('href');
        node.appendChild(link);
      }
    });
    node.appendChild(document.createTextNode(
      (shared.length === 1 ? ' is' : ' are') + ' made for sharing: take your turn, then pass the phone along. Gloating is optional.'
    ));
  }

  function render(games) {
    var fresh = games.map(buildCard);
    var fragment = document.createDocumentFragment();
    fresh.forEach(function (card) { fragment.appendChild(card.item); });

    while (grid.firstChild) { grid.removeChild(grid.firstChild); }
    grid.appendChild(fragment);
    grid.removeAttribute('aria-busy');
    cards = fresh;

    var n = games.length;
    setText(els.lede, countWord(n) + ' little game' + (n === 1 ? '' : 's') + ' the elves made on their break.');

    els.toolbar.hidden = false;
    if (els.cta) { els.cta.hidden = false; }
    filterButtons.forEach(function (button) { button.disabled = false; });
    els.note.hidden = false;
    writeTip();
    refreshBest();
    applyFilter(currentFilter, false);
    if (refocusAfterLoad) {
      refocusAfterLoad = false;
      if (focusWasDropped()) { focusFilter(currentFilter); }
    }
  }

  function showLoadError() {
    cards = [];
    while (grid.firstChild) { grid.removeChild(grid.firstChild); }
    grid.removeAttribute('aria-busy');
    grid.hidden = true;
    els.toolbar.hidden = true;
    els.tip.hidden = true;
    els.note.hidden = true;
    els.surprise.disabled = true;
    if (els.cta) { els.cta.hidden = true; } // nothing to be surprised by
    setStatus('');
    els.message.setAttribute('role', 'alert');
    showMessage(
      'The elves have misplaced the game list',
      'It is probably under a pile of wrapping paper. Check you are still on the lodge Wi\u2011Fi, then give it another go.', // \u2011: a hyphen that never breaks the line
      'Try again',
      function () {
        refocusAfterLoad = true;
        hideMessage();
        grid.innerHTML = skeleton;
        grid.hidden = false;
        els.toolbar.hidden = false;
        load();
      },
      true
    );
    if (refocusAfterLoad) {
      // A second failure in a row: put focus back on "Try again" rather than nowhere.
      refocusAfterLoad = false;
      if (focusWasDropped()) {
        try { els.messageAction.focus({ preventScroll: true }); } catch (e) { els.messageAction.focus(); }
      }
    }
  }

  /* ------------------------------------------------------------------ loading */

  function load() {
    var token = ++loadToken;
    var controller = null;
    var timeout = 0;
    grid.setAttribute('aria-busy', 'true');
    els.message.removeAttribute('role');
    setStatus('Fetching the games from the shelf\u2026');
    filterButtons.forEach(function (button) { button.disabled = true; });

    function fail() {
      if (token === loadToken) { showLoadError(); }
    }

    try {
      if (typeof window.fetch !== 'function') { throw new Error('fetch is missing'); }
      if (typeof window.AbortController === 'function') {
        controller = new window.AbortController();
        timeout = window.setTimeout(function () { controller.abort(); }, 20000);
      }
      window.fetch(DATA_URL, { cache: 'no-cache', signal: controller ? controller.signal : undefined })
        .then(function (response) {
          if (!response.ok) { throw new Error('HTTP ' + response.status); }
          return response.json();
        })
        .then(function (data) {
          var games = normalizeGames(data);
          return fontReady.then(function () {
            if (token === loadToken) { render(games); }
          });
        })
        .catch(fail)
        .then(function () { window.clearTimeout(timeout); });
    } catch (e) {
      window.clearTimeout(timeout);
      fail();
    }
  }

  /* --------------------------------------------------------------- surprise me */

  function clearSpotlight() {
    cards.forEach(function (card) { card.link.classList.remove('is-spotlit'); });
  }

  function resetSurprise() {
    clearTimers();
    rolling = false;
    clearSpotlight();
    els.surprise.classList.remove('is-rolling');
    var visible = cards.filter(function (card) { return !card.item.hidden; });
    els.surprise.disabled = visible.length === 0;
    if (visible.length) { setStatus(describe(visible.length, currentFilter)); }
  }

  function surprise() {
    if (rolling) { return; }
    var pool = cards.filter(function (card) { return !card.item.hidden; });
    if (!pool.length) { return; }

    // Try not to serve the same surprise twice in a row.
    var last = readStore('sessionStorage', LAST_PICK_KEY);
    var choices = pool.length > 1 ? pool.filter(function (card) { return card.game.slug !== last; }) : pool;
    var pick = choices[Math.floor(Math.random() * choices.length)];
    writeStore('sessionStorage', LAST_PICK_KEY, pick.game.slug);

    rolling = true;
    els.surprise.disabled = true;
    els.surprise.classList.add('is-rolling');

    function land() {
      clearSpotlight();
      pick.link.classList.add('is-spotlit');
      setStatus('Off to ' + pick.game.title + '!');
      later(function () {
        later(resetSurprise, 8000); // safety net if the browser never leaves the page
        window.location.href = pick.link.href;
      }, 420);
    }

    if (prefersReducedMotion() || pool.length < 2) {
      land();
      return;
    }

    // Hop a spotlight around the shelf, slowing down, and land on the pick.
    setStatus('Picking one for you\u2026');
    var delays = [70, 80, 95, 115, 145, 185];
    var previous = null;
    var elapsed = 0;
    delays.forEach(function (delay) {
      var others = pool.filter(function (card) { return card !== previous && card !== pick; });
      var stop = others.length ? others[Math.floor(Math.random() * others.length)] : pick;
      previous = stop;
      later(function () {
        clearSpotlight();
        stop.link.classList.add('is-spotlit');
      }, elapsed);
      elapsed += delay;
    });
    later(land, elapsed);
  }

  /* ------------------------------------------------------------------- wiring */

  filterButtons.forEach(function (button) {
    button.addEventListener('click', function () {
      if (rolling || !cards.length) { return; }
      applyFilter(button.getAttribute('data-filter') || 'all', true);
    });
  });

  els.surprise.addEventListener('click', surprise);

  els.messageAction.addEventListener('click', function () {
    if (typeof messageHandler === 'function') { messageHandler(); }
  });

  // Coming back from a game (often straight out of the back/forward cache): show fresh scores.
  window.addEventListener('pageshow', function (event) {
    if (event.persisted) { resetSurprise(); }
    refreshBest();
  });
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) { refreshBest(); }
  });
  window.addEventListener('storage', function (event) {
    if (!event.key || event.key.indexOf(BEST_PREFIX) === 0) { refreshBest(); }
  });

  // Lets :active styles show on touch in iOS Safari.
  document.addEventListener('touchstart', function () {}, { passive: true });

  // If the shared theme did not arrive, switch on the local fallback styles in hub.css.
  try {
    if (!window.getComputedStyle(document.documentElement).getPropertyValue('--night').trim()) {
      document.documentElement.classList.add('no-theme');
    }
  } catch (e) { /* not worth breaking the page over */ }

  var fontReady = waitForDisplayFont();
  load();
})();
