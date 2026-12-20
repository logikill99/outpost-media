/* North Pole Lodge - Home page
   Three small jobs: a couple of touches for the hero scene, the "sleeps until
   Christmas" counter and the "Now showing" strip. Each runs on its own, so a
   failure in one never breaks the others. */
(function () {
  'use strict';

  var doc = document;
  var ROOT = (doc.body && doc.body.getAttribute('data-root')) || './';

  function byId(id) { return doc.getElementById(id); }

  function readStore(key) {
    try { return window.localStorage.getItem(key); } catch (err) { return null; }
  }

  function writeStore(key, value) {
    try { window.localStorage.setItem(key, value); } catch (err) { /* private browsing: carry on */ }
  }

  function el(tag, className, text) {
    var node = doc.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  /* ---------------------------------------------- Sleeps until Christmas */

  var STAR = '<svg viewBox="0 0 24 24" focusable="false"><path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5-5.9-3.2-5.9 3.2 1.2-6.5L2.5 9.4l6.6-.9Z" fill="currentColor"/></svg>';
  var HEART = '<svg viewBox="0 0 24 24" focusable="false"><path d="M12 20.5C5.5 15.5 3 12.3 3 8.9 3 6.2 5.1 4.2 7.6 4.2c1.8 0 3.4 1 4.4 2.6 1-1.6 2.6-2.6 4.4-2.6C18.9 4.2 21 6.2 21 8.9c0 3.4-2.5 6.6-9 11.6Z" fill="currentColor"/></svg>';

  function sleepsFor(now) {
    var y = now.getFullYear();
    var m = now.getMonth();
    var d = now.getDate();
    if (isNaN(y)) return null;
    if (m === 11 && d === 25) return { kind: 'day' };
    if (m === 11 && d > 25) return { kind: 'after' };
    // Whole calendar days between today and December 25, immune to daylight saving.
    var nights = Math.round((Date.UTC(y, 11, 25) - Date.UTC(y, m, d)) / 86400000);
    return { kind: 'count', nights: nights };
  }

  function sleepsLine(n) {
    if (n === 1) return 'It is Christmas Eve. Early to bed, everyone.';
    if (n <= 3) return 'So close the reindeer are doing their stretches.';
    if (n <= 7) return 'The elves have switched to the big mugs of cocoa.';
    if (n <= 24) return 'The Workshop lights are on late these days.';
    if (n <= 60) return 'Near enough to start humming.';
    if (n <= 200) return 'A fair way off, but the elves like a head start.';
    return 'Plenty of time. The elves are pacing themselves.';
  }

  var lastSleepsKey = '';

  function renderSleeps() {
    var num = byId('sleeps-num');
    var title = byId('sleeps-title');
    var line = byId('sleeps-line');
    var note = byId('sleeps-note');
    if (!num || !title || !line) return;

    var info = sleepsFor(new Date());
    if (!info) return;
    var key = info.kind + ':' + (info.nights || 0);
    if (key === lastSleepsKey) return;
    lastSleepsKey = key;

    num.className = 'bauble__num';
    if (info.kind === 'day') {
      num.innerHTML = STAR;
      title.textContent = 'Merry Christmas!';
      line.textContent = 'It is here at last. Put the kettle on and pick a film.';
    } else if (info.kind === 'after') {
      num.innerHTML = HEART;
      title.textContent = 'Happy holidays!';
      line.textContent = 'The tree is still up, the cocoa is still warm, and the Lodge stays open.';
    } else {
      num.textContent = String(info.nights);
      if (info.nights > 99) num.className = 'bauble__num bauble__num--long';
      title.textContent = (info.nights === 1 ? 'sleep' : 'sleeps') + ' until Christmas';
      // The bauble is decoration, so the number is repeated inside the heading
      // for screen readers: "6 sleeps until Christmas".
      title.insertBefore(el('span', 'sr-only', info.nights + ' '), title.firstChild);
      line.textContent = sleepsLine(info.nights);
    }
    if (note) note.hidden = false;
  }

  function initSleeps() {
    renderSleeps();
    // Roll over quietly at midnight if the page is left open.
    window.setInterval(function () {
      try { renderSleeps(); } catch (err) { /* keep the last good text */ }
    }, 60000);
  }

  /* --------------------------------------------------------- Now showing */

  var MAX_POSTERS = 6;
  // How many posters the strip showed on this device last time ("0": none).
  // The small script in index.html reads it before the page is first drawn and
  // holds that much room with empty frames, so nothing below jumps when the
  // posters arrive.
  var REMEMBER_KEY = 'npl.home.strip';
  // Same idea of "grown-up" as the Cinema, for films that carry no shelf.
  var GROWNUP_RATINGS = /^(r|pg-13|tv-14|tv-ma|nc-17)$/i;
  var PLACEHOLDER_ART = '<svg viewBox="0 0 64 64" focusable="false">' +
    '<circle cx="32" cy="32" r="27" fill="none" stroke="#f2c14e" stroke-width="3"/>' +
    '<circle cx="32" cy="32" r="5" fill="#f2c14e"/>' +
    '<g fill="#f2c14e" opacity=".8"><circle cx="32" cy="15" r="6"/><circle cx="32" cy="49" r="6"/>' +
    '<circle cx="15" cy="32" r="6"/><circle cx="49" cy="32" r="6"/></g>' +
    '<path d="M51 52q7 5 11 3" fill="none" stroke="#f2c14e" stroke-width="3" stroke-linecap="round"/>' +
    '</svg>';

  var libraryMovies = null; // the last list that loaded, for quiet refreshes
  var shownKey = '';        // what the strip is showing right now

  function textOf(value) {
    return typeof value === 'string' ? value.trim() : (typeof value === 'number' && isFinite(value) ? String(value) : '');
  }

  /* Library paths are relative to the site root. */
  function mediaUrl(path) {
    return ROOT + path.replace(/^(?:\.?\/)+/, '');
  }

  function isGrownup(movie) {
    /* Library v2 marks each title itself, the same flag the Cinema's Family only uses. */
    if (typeof movie.grownups === 'boolean') return movie.grownups;
    var shelf = textOf(movie.shelf).toLowerCase();
    if (shelf === 'grownups') return true;
    if (shelf === 'family') return false;
    return GROWNUP_RATINGS.test(textOf(movie.rating));
  }

  function readPosition(id, movie) {
    var raw = readStore('npl.pos.' + id);
    if (!raw) return null;
    var pos;
    try { pos = JSON.parse(raw); } catch (err) { return null; }
    if (!pos || typeof pos !== 'object' || pos.done) return null;
    var t = Number(pos.t);
    if (!(t > 0)) return null;
    var d = Number(pos.d);
    if (!(d > 0)) d = Number(movie.runtime) > 0 ? Number(movie.runtime) : 0;
    return {
      t: t,
      d: d,
      u: Number(pos.u) || 0,
      frac: d > 0 ? Math.min(1, Math.max(0, t / d)) : 0
    };
  }

  function timeLeft(pos) {
    if (!(pos.d > 0)) return 'In progress';
    var left = pos.d - pos.t;
    if (left < 60) return 'Nearly finished';
    var mins = Math.round(left / 60);
    if (mins < 60) return mins + ' min left';
    var h = Math.floor(mins / 60);
    var m = mins % 60;
    return h + ' hr' + (m ? ' ' + m + ' min' : '') + ' left';
  }

  function metaLine(movie) {
    var bits = [];
    var year = Number(movie.year);
    if (year > 1800 && year < 3000) bits.push(String(Math.round(year)));
    if (typeof movie.rating === 'string' && movie.rating.trim()) bits.push(movie.rating.trim());
    return bits.join(' \u00b7 ');
  }

  function buildPoster(entry) {
    var movie = entry.movie;

    var item = el('li', 'poster');
    var link = el('a', 'poster__link');
    link.href = ROOT + 'cinema/watch.html?id=' + encodeURIComponent(entry.id);

    var frame = el('span', 'poster__frame');

    // The drawn stand-in sits underneath: it shows while the picture loads
    // over slow Wi-Fi and stays if the picture is missing or broken.
    var stand = el('span', 'poster__ph');
    stand.setAttribute('aria-hidden', 'true');
    stand.innerHTML = PLACEHOLDER_ART;
    stand.appendChild(el('span', 'poster__ph-title', entry.title));
    frame.appendChild(stand);

    var poster = textOf(movie.poster);
    if (poster) {
      var img = doc.createElement('img');
      img.className = 'poster__img';
      img.alt = '';
      img.decoding = 'async';
      img.setAttribute('loading', 'lazy');
      img.width = 400;
      img.height = 600;
      img.addEventListener('load', function () {
        // A decoded picture hides the stand-in so nothing peeks through.
        if (img.naturalWidth > 0) stand.style.visibility = 'hidden';
      });
      img.addEventListener('error', function () {
        if (img.parentNode) img.parentNode.removeChild(img);
        stand.style.visibility = '';
      });
      img.src = mediaUrl(poster);
      frame.appendChild(img);
    }

    if (entry.pos) {
      var bar = el('span', 'poster__bar');
      bar.setAttribute('aria-hidden', 'true');
      var fill = el('span');
      fill.style.width = Math.round(entry.pos.frac * 100) + '%';
      bar.appendChild(fill);
      frame.appendChild(bar);
    }

    var cap = el('span', 'poster__cap');
    cap.appendChild(el('span', 'poster__title', entry.title));
    var meta = entry.pos ? timeLeft(entry.pos) : metaLine(movie);
    if (meta) cap.appendChild(el('span', 'poster__meta', meta));

    link.appendChild(frame);
    link.appendChild(cap);
    item.appendChild(link);
    return item;
  }

  function buildGroup(entries, label, isKeep, labelledBy) {
    var group = el('div', 'strip__group');
    var row = el('ul', 'strip__row');
    row.setAttribute('role', 'list');
    if (label) {
      var heading = el('h3', 'strip__label' + (isKeep ? ' strip__label--keep' : ''), label);
      heading.id = 'strip-label-' + (isKeep ? 'keep' : 'more');
      group.appendChild(heading);
      row.setAttribute('aria-labelledby', heading.id);
    } else if (labelledBy) {
      row.setAttribute('aria-labelledby', labelledBy);
    }
    entries.forEach(function (entry) { row.appendChild(buildPoster(entry)); });
    group.appendChild(row);
    return group;
  }

  function hideShowing(section, strip) {
    section.hidden = true;
    strip.textContent = '';
    strip.removeAttribute('aria-busy');
    shownKey = '';
    writeStore(REMEMBER_KEY, '0');
  }

  function renderShowing(section, strip, movies) {
    if (!Array.isArray(movies)) return false;

    // The Cinema's "Family only" switch is honoured here too.
    var familyOnly = readStore('npl.cinema.familyOnly') === '1';
    var watching = [];
    var rest = [];
    var seen = {};
    movies.forEach(function (movie, index) {
      if (!movie || typeof movie !== 'object') return;
      var id = textOf(movie.id);
      var title = textOf(movie.title);
      if (!id || !title || !textOf(movie.video)) return;
      if (seen['id:' + id]) return;
      seen['id:' + id] = true;
      var grownup = isGrownup(movie);
      if (familyOnly && grownup) return;
      var entry = { id: id, title: title, movie: movie, index: index, grownup: grownup, pos: readPosition(id, movie) };
      if (entry.pos) watching.push(entry);
      else rest.push(entry);
    });
    if (!watching.length && !rest.length) return false;

    // Most recently watched first.
    watching.sort(function (a, b) { return (b.pos.u - a.pos.u) || (a.index - b.index); });
    // Then the family shelf ahead of the grown-ups shelf, in library order.
    rest.sort(function (a, b) {
      return ((a.grownup ? 1 : 0) - (b.grownup ? 1 : 0)) || (a.index - b.index);
    });

    watching = watching.slice(0, MAX_POSTERS);
    rest = rest.slice(0, MAX_POSTERS - watching.length);

    // Nothing new to show (a refresh after coming back to the page): leave it be.
    var key = watching.map(function (e) { return e.id + '@' + Math.round(e.pos.frac * 100) + '/' + Math.round((e.pos.d - e.pos.t) / 60); }).join(',') +
      '|' + rest.map(function (e) { return e.id; }).join(',');
    if (key === shownKey && !section.hidden) return true;

    var frag = doc.createDocumentFragment();
    if (watching.length) {
      frag.appendChild(buildGroup(watching, 'Keep watching', true));
      if (rest.length) frag.appendChild(buildGroup(rest, 'Also showing', false));
    } else {
      frag.appendChild(buildGroup(rest, '', false, 'showing-title'));
    }

    strip.textContent = '';
    strip.appendChild(frag);
    strip.removeAttribute('aria-busy');
    section.hidden = false;
    shownKey = key;
    writeStore(REMEMBER_KEY, String(watching.length + rest.length));
    return true;
  }

  /* Coming back from a film (often straight out of the browser's page cache):
     pick up the new "Keep watching" position without fetching anything. */
  function refreshShowing() {
    var section = byId('now-showing');
    var strip = byId('now-strip');
    if (!section || !strip || !libraryMovies) return;
    if (!renderShowing(section, strip, libraryMovies)) hideShowing(section, strip);
  }

  function initShowing() {
    var section = byId('now-showing');
    var strip = byId('now-strip');
    if (!section || !strip) return;

    // By now index.html has usually opened the strip with empty frames in it.
    var settled = false;
    var hide = function () { hideShowing(section, strip); };
    if (typeof window.fetch !== 'function') { hide(); return; }
    // A request that never answers must not leave those frames on the page.
    window.setTimeout(function () { if (!settled) hide(); }, 12000);

    window.fetch(ROOT + 'media/library.json', { cache: 'no-cache' })
      .then(function (res) {
        if (!res.ok) throw new Error('library ' + res.status);
        return res.json();
      })
      .then(function (library) {
        settled = true;
        var movies = library && library.movies;
        if (renderShowing(section, strip, movies)) libraryMovies = movies;
        else hide();
      })
      .catch(function () {
        settled = true;
        hide();
      });
  }

  /* ---------------------------------------------------------------- Hero */

  function initHero() {
    var home = doc.querySelector('.home');
    var hero = doc.querySelector('.hero');

    // The wordmark and the door names are sized for the narrow display face.
    // Until that face has really loaded (or if it never does) they keep a
    // smaller size that any fallback serif fits, inside the same line height,
    // so nothing moves when the face arrives.
    try {
      if (home && doc.fonts && typeof doc.fonts.load === 'function') {
        doc.fonts.load('700 1em "Lodge Display"').then(function (faces) {
          if (faces && faces.length) home.classList.add('home--display');
        }, function () { /* keep the safe size */ });
      }
    } catch (err) { /* keep the safe size */ }

    // Rest the twinkles, glow and smoke while the scene is out of view.
    try {
      if (hero && 'IntersectionObserver' in window) {
        new window.IntersectionObserver(function (entries) {
          var last = entries[entries.length - 1];
          if (last) hero.classList.toggle('hero--resting', !last.isIntersecting);
        }).observe(hero);
      }
    } catch (err) { /* the animations simply keep running */ }
  }

  /* ---------------------------------------------------------------- Boot */

  function refresh() {
    try { renderSleeps(); } catch (err) { /* keep the last good text */ }
    try { refreshShowing(); } catch (err) { /* keep what is there */ }
  }

  function boot() {
    try { initHero(); } catch (err) { /* the scene still draws */ }
    try { initSleeps(); } catch (err) { /* the static line stays */ }
    try { initShowing(); } catch (err) {
      // Whatever went wrong, do not leave the empty frames behind.
      try { byId('now-showing').hidden = true; } catch (err2) { /* nothing to hide */ }
    }

    doc.addEventListener('visibilitychange', function () { if (!doc.hidden) refresh(); });
    window.addEventListener('pageshow', function (event) { if (event && event.persisted) refresh(); });
  }

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
