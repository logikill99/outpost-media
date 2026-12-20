/* North Pole Lodge - Cinema
   Shared helpers for the library page, the show page and the watch page:
   safe storage, library loading (films, shelves, shows and their episodes),
   formatting, and the cards. */
(function () {
  'use strict';

  var ROOT = (document.body && document.body.getAttribute('data-root')) || '../';
  var GROWNUP_RATINGS = /^(r|pg-13|tv-14|tv-ma|nc-17)$/i;
  /* An older library file has no shelf list: it gets these two, filled by rating. */
  var OLD_SHELVES = [
    { id: 'family', title: 'Family favorites', grownups: false },
    { id: 'grownups', title: 'After bedtime', grownups: true }
  ];

  /* ---------- storage that never throws ---------- */

  var memory = {}; /* what could not be written (storage blocked or full) */
  var store = {
    get: function (key) {
      /* A value that could not be written is newer than whatever is still stored. */
      if (Object.prototype.hasOwnProperty.call(memory, key)) return memory[key];
      var value = null;
      try { value = window.localStorage.getItem(key); } catch (e) { /* private browsing */ }
      return value;
    },
    set: function (key, value) {
      value = String(value);
      try {
        window.localStorage.setItem(key, value);
        delete memory[key];
      } catch (e) {
        memory[key] = value;
      }
    },
    remove: function (key) {
      delete memory[key];
      try { window.localStorage.removeItem(key); } catch (e) { /* nothing to do */ }
    }
  };
  /* Another tab wrote or cleared it since: the stored value is the newer one again. */
  window.addEventListener('storage', function (event) {
    if (!event.key) memory = {};
    else delete memory[event.key];
  });

  /* ---------- small utilities ---------- */

  function text(value) {
    return typeof value === 'string' ? value.trim() : '';
  }

  function clamp(n, lo, hi) {
    return Math.min(hi, Math.max(lo, n));
  }

  function hash(s) {
    var h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return h;
  }

  /* el('a', { class: 'x', href: '...', text: 'Hi' }, [child, 'string']) */
  function el(tag, attrs, kids) {
    var node = document.createElement(tag);
    var key, value;
    if (attrs) {
      for (key in attrs) {
        if (!Object.prototype.hasOwnProperty.call(attrs, key)) continue;
        value = attrs[key];
        if (value === null || value === undefined || value === false) continue;
        if (key === 'class') node.className = value;
        else if (key === 'text') node.textContent = value;
        else if (key === 'html') node.innerHTML = value; /* static markup only, never library data */
        else node.setAttribute(key, value === true ? '' : value);
      }
    }
    if (kids !== null && kids !== undefined) {
      (Array.isArray(kids) ? kids : [kids]).forEach(function (kid) {
        if (kid === null || kid === undefined || kid === false) return;
        node.appendChild(typeof kid === 'string' ? document.createTextNode(kid) : kid);
      });
    }
    return node;
  }

  function fmtRuntime(seconds) {
    seconds = Number(seconds);
    if (!isFinite(seconds) || seconds <= 0) return '';
    if (seconds < 60) return Math.max(1, Math.round(seconds)) + 's';
    var mins = Math.round(seconds / 60);
    var h = Math.floor(mins / 60);
    var m = mins % 60;
    if (!h) return m + 'm';
    return m ? h + 'h ' + m + 'm' : h + 'h';
  }

  function fmtClock(seconds) {
    seconds = Math.max(0, Math.floor(Number(seconds) || 0));
    var h = Math.floor(seconds / 3600);
    var m = Math.floor((seconds % 3600) / 60);
    var s = seconds % 60;
    var ss = (s < 10 ? '0' : '') + s;
    return h ? h + ':' + (m < 10 ? '0' : '') + m + ':' + ss : m + ':' + ss;
  }

  function dayOfYear(date) {
    var start = Date.UTC(date.getFullYear(), 0, 0);
    var today = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
    return Math.floor((today - start) / 86400000);
  }

  function byTitle(a, b) {
    try {
      return a.sortTitle.localeCompare(b.sortTitle, undefined, { numeric: true, sensitivity: 'base' }) || a.index - b.index;
    } catch (e) {
      return a.sortTitle < b.sortTitle ? -1 : a.sortTitle > b.sortTitle ? 1 : a.index - b.index;
    }
  }

  /* Library paths are relative to the site root. */
  function mediaUrl(path) {
    return ROOT + String(path).replace(/^(?:\.?\/)+/, '');
  }

  function watchUrl(id) {
    return 'watch.html?id=' + encodeURIComponent(id);
  }

  /* The show page; with an episode id it opens on that episode's season. */
  function showUrl(id, episodeId) {
    return 'show.html?id=' + encodeURIComponent(id) + (episodeId ? '&ep=' + encodeURIComponent(episodeId) : '');
  }

  /* "?id=..." (or any other parameter) of the page we are on. */
  function queryParam(name) {
    try {
      return new URLSearchParams(window.location.search).get(name) || '';
    } catch (e) {
      var m = new RegExp('[?&]' + name + '=([^&#]*)').exec(window.location.search);
      if (!m) return '';
      try { return decodeURIComponent(m[1].replace(/\+/g, ' ')); } catch (e2) { return m[1]; }
    }
  }

  function plural(n, one, many) {
    return n + ' ' + (n === 1 ? one : many);
  }

  /* ---------- the library ---------- */

  function cleanId(value) {
    return value === null || value === undefined ? '' : String(value).trim();
  }

  function normalizeSubtitles(list) {
    var subtitles = [];
    if (Array.isArray(list)) {
      list.forEach(function (sub) {
        if (!sub || !text(sub.src)) return;
        var lang = text(sub.lang);
        subtitles.push({ lang: lang, label: text(sub.label) || (lang ? lang.toUpperCase() : 'Subtitles'), src: text(sub.src) });
      });
    }
    return subtitles;
  }

  function cleanYear(value) {
    var year = Number(value);
    return isFinite(year) && year > 1800 ? Math.round(year) : null;
  }

  function cleanRuntime(value) {
    var runtime = Number(value);
    return isFinite(runtime) && runtime > 0 ? runtime : 0;
  }

  function cleanGenres(list) {
    return Array.isArray(list) ? list.map(text).filter(Boolean) : [];
  }

  /* A season or episode number; the fallback when the library gives none. */
  function cleanNumber(value, fallback) {
    var n = value === null || value === undefined || value === '' ? NaN : Number(value);
    return isFinite(n) && n >= 0 ? n : fallback;
  }

  /* shelfById is null for an older library file (no shelf list). */
  function normalizeMovie(raw, index, shelfById, moreId) {
    if (!raw || typeof raw !== 'object') return null;
    var id = cleanId(raw.id);
    var title = text(raw.title);
    var video = text(raw.video);
    if (!id || !title || !video) return null;

    var rating = text(raw.rating);
    var shelf = text(raw.shelf).toLowerCase();
    var grownups;
    if (!shelfById) {
      if (shelf !== 'family' && shelf !== 'grownups') {
        shelf = GROWNUP_RATINGS.test(rating) ? 'grownups' : 'family';
      }
      grownups = shelf === 'grownups';
    } else if (shelfById[shelf]) {
      grownups = shelfById[shelf].grownups || GROWNUP_RATINGS.test(rating);
    } else {
      shelf = moreId;
      grownups = GROWNUP_RATINGS.test(rating);
    }
    /* The library's own word on it always wins. */
    if (typeof raw.grownups === 'boolean') grownups = raw.grownups;

    return {
      id: id,
      index: index,
      title: title,
      sortTitle: text(raw.sortTitle) || title,
      year: cleanYear(raw.year),
      runtime: cleanRuntime(raw.runtime),
      rating: rating,
      shelf: shelf,
      holiday: raw.holiday === true,
      grownups: grownups,
      genres: cleanGenres(raw.genres),
      tagline: text(raw.tagline),
      summary: text(raw.summary),
      video: video,
      poster: text(raw.poster),
      backdrop: text(raw.backdrop),
      subtitles: normalizeSubtitles(raw.subtitles)
    };
  }

  /* An episode is shaped like a film (the player treats both alike) and also knows
     its show, its season and its number. Seasons with nothing playable are dropped. */
  function normalizeShow(raw, index, seen) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.seasons)) return null;
    var id = cleanId(raw.id);
    var title = text(raw.title);
    if (!id || !title || seen[id]) return null;

    var rating = text(raw.rating);
    var show = {
      id: id,
      index: index,
      title: title,
      sortTitle: text(raw.sortTitle) || title,
      year: cleanYear(raw.year),
      runtime: 0,
      rating: rating,
      grownups: typeof raw.grownups === 'boolean' ? raw.grownups : GROWNUP_RATINGS.test(rating),
      genres: cleanGenres(raw.genres),
      summary: text(raw.summary),
      poster: text(raw.poster),
      backdrop: text(raw.backdrop),
      seasons: [],
      episodes: [] /* every episode in watching order */
    };

    var bySeason = Object.create(null);
    raw.seasons.forEach(function (rawSeason, s) {
      if (!rawSeason || !Array.isArray(rawSeason.episodes)) return;
      var number = cleanNumber(rawSeason.season, s + 1);
      var season = bySeason[number];
      rawSeason.episodes.forEach(function (rawEp, e) {
        if (!rawEp || typeof rawEp !== 'object') return;
        var epId = cleanId(rawEp.id);
        var video = text(rawEp.video);
        if (!epId || !video || seen[epId] || epId === id) return;
        var episode = cleanNumber(rawEp.episode, e + 1);
        if (!season) {
          season = bySeason[number] = { season: number, order: s, episodes: [] };
          show.seasons.push(season);
        }
        seen[epId] = true;
        season.episodes.push({
          id: epId,
          index: e,
          show: show,
          season: number,
          episode: episode,
          title: text(rawEp.title) || 'Episode ' + episode,
          sortTitle: title,
          year: null,
          runtime: cleanRuntime(rawEp.runtime),
          rating: rating,
          shelf: '',
          holiday: false,
          grownups: show.grownups,
          genres: show.genres,
          tagline: '',
          summary: text(rawEp.summary),
          video: video,
          poster: show.poster,
          backdrop: text(rawEp.thumb) || show.backdrop,
          thumb: text(rawEp.thumb),
          subtitles: normalizeSubtitles(rawEp.subtitles)
        });
      });
    });
    if (!show.seasons.length) return null;

    show.seasons.sort(function (a, b) { return a.season - b.season || a.order - b.order; });
    show.seasons.forEach(function (season) {
      season.episodes.sort(function (a, b) { return a.episode - b.episode || a.index - b.index; });
      season.episodes.forEach(function (episode) { show.episodes.push(episode); });
    });
    seen[id] = true;
    return show;
  }

  /* Turns the parsed library file into what the pages use:
     { movies, shows, shelves: [{ id, title, grownups }], find(id) -> film or episode, findShow(id) }.
     Throws when there is no usable list at all. */
  function buildLibrary(data) {
    if (!data || !Array.isArray(data.movies)) throw new Error('No movie list in library.json');

    var shelves = [];
    var shelfById = Object.create(null);
    var listed = Array.isArray(data.shelves);
    if (listed) {
      data.shelves.forEach(function (raw) {
        if (!raw || typeof raw !== 'object') return;
        var id = cleanId(raw.id).toLowerCase();
        if (!id || shelfById[id]) return;
        shelfById[id] = { id: id, title: text(raw.title) || id, grownups: raw.grownups === true };
        shelves.push(shelfById[id]);
      });
    }
    if (!listed) shelves = OLD_SHELVES.slice();
    /* Reuse the standard final shelf, but never fold unknown IDs into a custom vault. */
    var moreId = 'vault';
    if (shelfById.vault && (shelfById.vault.title !== 'More movies' || shelfById.vault !== shelves[shelves.length - 1])) {
      while (shelfById[moreId]) moreId += '-more';
    }

    var seen = Object.create(null);
    var items = Object.create(null);
    var movies = [];
    data.movies.forEach(function (raw, i) {
      var movie = normalizeMovie(raw, i, listed ? shelfById : null, moreId);
      if (!movie || seen[movie.id]) return;
      seen[movie.id] = true;
      items[movie.id] = movie;
      movies.push(movie);
      if (listed && !shelfById[movie.shelf]) {
        shelfById[movie.shelf] = { id: moreId, title: 'More movies', grownups: false };
        shelves.push(shelfById[movie.shelf]);
      }
    });

    var shows = [];
    var showById = Object.create(null);
    if (Array.isArray(data.shows)) {
      data.shows.forEach(function (raw, i) {
        var show = normalizeShow(raw, i, seen);
        if (!show) return;
        showById[show.id] = show;
        shows.push(show);
        show.episodes.forEach(function (episode) { items[episode.id] = episode; });
      });
    }

    return {
      movies: movies,
      shows: shows,
      shelves: shelves,
      find: function (id) { return items[id] || null; },
      findShow: function (id) { return showById[id] || null; }
    };
  }

  /* Resolves with the library (see buildLibrary). Rejects when the list cannot be fetched or read. */
  function loadLibrary() {
    return new Promise(function (resolve, reject) {
      var timer = 0;
      var options = { cache: 'no-cache' };
      try {
        if (typeof AbortController === 'function') {
          var ctrl = new AbortController();
          options.signal = ctrl.signal;
          timer = setTimeout(function () { ctrl.abort(); }, 20000);
        }
        fetch(ROOT + 'media/library.json', options).then(function (res) {
          if (!res.ok) throw new Error('HTTP ' + res.status);
          return res.json();
        }).then(function (data) {
          clearTimeout(timer);
          resolve(buildLibrary(data));
        }).catch(function (err) {
          clearTimeout(timer);
          reject(err);
        });
      } catch (err) {
        clearTimeout(timer);
        reject(err);
      }
    });
  }

  /* ---------- playback positions (npl.pos.ID) ---------- */

  function getPos(id) {
    var raw = store.get('npl.pos.' + id);
    if (!raw) return null;
    try {
      var p = JSON.parse(raw);
      if (!p || typeof p !== 'object') return null;
      var t = Number(p.t);
      var d = Number(p.d);
      var u = Number(p.u);
      return {
        t: isFinite(t) && t > 0 ? t : 0,
        d: isFinite(d) && d > 0 ? d : 0,
        u: isFinite(u) ? u : 0,
        done: p.done === true,
        seen: p.seen === true || p.done === true
      };
    } catch (e) {
      return null;
    }
  }

  function setPos(id, pos) {
    var record = {
      t: Math.round(pos.t * 10) / 10,
      d: Math.round(pos.d * 10) / 10,
      u: Date.now(),
      done: !!pos.done
    };
    if (pos.seen || pos.done) record.seen = true; /* finished at least once: keeps the tick while rewatching */
    store.set('npl.pos.' + id, JSON.stringify(record));
  }

  function clearPos(id) {
    store.remove('npl.pos.' + id);
  }

  function leftText(seconds) {
    return seconds < 60 ? 'Under a minute left' : fmtRuntime(seconds) + ' left';
  }

  /* active: belongs in "Keep watching". finished: gets the tick. */
  function progress(movie) {
    var pos = getPos(movie.id);
    if (!pos) return { pos: null, frac: 0, left: 0, active: false, finished: false };
    var d = pos.d || movie.runtime || 0;
    var frac = d > 0 ? clamp(pos.t / d, 0, 1) : 0;
    return {
      pos: pos,
      frac: frac,
      left: d > 0 ? Math.max(0, d - pos.t) : 0,
      active: !pos.done && frac >= 0.01 && frac <= 0.95,
      finished: pos.done || pos.seen
    };
  }

  /* "S1 E5" */
  function episodeCode(episode) {
    return 'S' + episode.season + ' E' + episode.episode;
  }

  function seasonName(number) {
    return number === 0 ? 'Specials' : 'Season ' + number;
  }

  /* "2 seasons \u00b7 40 episodes" */
  function showFacts(show) {
    return plural(show.seasons.length, 'season', 'seasons') + ' \u00b7 ' + plural(show.episodes.length, 'episode', 'episodes');
  }

  /* The same words for a card: on a narrow card they break after the dot, never inside a half. */
  function showFactsNodes(show) {
    return [
      el('span', { class: 'nowrap', text: plural(show.seasons.length, 'season', 'seasons') + ' \u00b7' }),
      ' ',
      el('span', { class: 'nowrap', text: plural(show.episodes.length, 'episode', 'episodes') })
    ];
  }

  /* Where a show stands for this visitor:
       active   { episode, p }  the most recently watched unfinished episode, or null
       target   the episode the main button should open
       kind     'continue' (active) | 'next' (after the most recently finished one) | 'start'
       finished true when every episode has been watched to the end */
  function showProgress(show) {
    var active = null;
    var last = null;
    var watched = 0;
    show.episodes.forEach(function (episode, i) {
      var p = progress(episode);
      if (!p.pos) return;
      if (p.finished) watched++;
      if (p.active) {
        if (!active || p.pos.u > active.p.pos.u) active = { episode: episode, p: p };
      } else if (p.finished) {
        if (!last || p.pos.u >= last.p.pos.u) last = { index: i, p: p };
      }
    });
    var next = last ? show.episodes[last.index + 1] : null;
    return {
      active: active,
      target: active ? active.episode : next || show.episodes[0],
      kind: active ? 'continue' : next ? 'next' : 'start',
      finished: watched === show.episodes.length
    };
  }

  /* ---------- visitor preferences ---------- */

  function familyOnly() {
    return store.get('npl.cinema.familyOnly') === '1';
  }

  function setFamilyOnly(on) {
    store.set('npl.cinema.familyOnly', on ? '1' : '0');
  }

  /* A visitor may change the switch in another tab or while this page is cached. */
  function watchFamilyOnly(onChange) {
    var previous = familyOnly();
    function check() {
      var current = familyOnly();
      if (previous === current) return;
      previous = current;
      onChange();
    }
    window.addEventListener('storage', function (event) {
      if (!event.key || event.key === 'npl.cinema.familyOnly') check();
    });
    window.addEventListener('pageshow', check);
  }

  /* ---------- drawn artwork (placeholder when an image is missing or still loading) ---------- */

  var ICON = {
    play: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path fill="currentColor" d="M8 5.6v12.8a1 1 0 0 0 1.5.86l10.9-6.4a1 1 0 0 0 0-1.72L9.5 4.74A1 1 0 0 0 8 5.6z"/></svg>',
    check: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><path fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" d="M5 12.6l4.6 4.6L19 7.6"/></svg>',
    close: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>',
    again: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="M4.5 12a7.5 7.5 0 1 0 2.4-5.5M4.5 4.5v3.2h3.2"/></svg>'
  };

  var ART_SVG =
    '<svg viewBox="0 0 400 400" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">' +
      '<g fill="#f8f5ee">' +
        '<circle cx="100" cy="42" r="1.7" opacity=".8"/><circle cx="182" cy="92" r="1.3" opacity=".6"/>' +
        '<circle cx="292" cy="58" r="1.9" opacity=".75"/><circle cx="238" cy="132" r="1.2" opacity=".55"/>' +
        '<circle cx="122" cy="152" r="1.5" opacity=".7"/><circle cx="312" cy="124" r="1.3" opacity=".6"/>' +
        '<circle cx="82" cy="108" r="1.1" opacity=".5"/><circle cx="40" cy="204" r="1.7" opacity=".7"/>' +
        '<circle cx="112" cy="236" r="1.2" opacity=".6"/><circle cx="330" cy="192" r="1.6" opacity=".7"/>' +
        '<circle cx="372" cy="252" r="1.2" opacity=".55"/><circle cx="204" cy="186" r="1.4" opacity=".65"/>' +
        '<circle cx="18" cy="262" r="1.2" opacity=".5"/><circle cx="306" cy="272" r="1.1" opacity=".5"/>' +
      '</g>' +
      '<circle cx="264" cy="212" r="36" fill="#f2c14e" opacity=".12"/>' +
      '<circle cx="264" cy="212" r="19" fill="#f2c14e" opacity=".9"/>' +
      '<ellipse cx="90" cy="438" rx="300" ry="120" fill="#f8f5ee" opacity=".1"/>' +
      '<g fill="#040b15" opacity=".66">' +
        '<path d="M150 262l-18 34h36zM150 280l-26 42h52zM150 304l-34 48h68zM145 352h10v14h-10z"/>' +
        '<path d="M196 292l-12 24h24zM196 306l-18 30h36zM196 322l-22 36h44zM192 358h8v10h-8z"/>' +
      '</g>' +
      '<ellipse cx="320" cy="452" rx="330" ry="112" fill="#f8f5ee" opacity=".2"/>' +
    '</svg>';

  var PALETTES = [
    ['#132a47', '#0f4d3a'],
    ['#1a3352', '#7a1226'],
    ['#0c1b30', '#1f3d63'],
    ['#14273f', '#4a2c1a']
  ];

  /* Lazy pictures. Safari before 15.4 ignores loading="lazy", so there the picture's address
     waits in data-src until its frame comes near the screen. (A browser with neither way
     fetches the picture straight away.) */
  var NATIVE_LAZY = false;
  try { NATIVE_LAZY = 'loading' in window.HTMLImageElement.prototype; } catch (e) { /* stays false */ }
  var lazyWatcher = null;

  function lazyWatch() {
    if (lazyWatcher || typeof window.IntersectionObserver !== 'function') return lazyWatcher;
    try {
      lazyWatcher = new window.IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          lazyWatcher.unobserve(entry.target);
          var img = entry.target.querySelector('img[data-src]');
          if (!img) return;
          var src = img.getAttribute('data-src');
          img.removeAttribute('data-src');
          img.src = src;
          if (img.complete && img.naturalWidth > 0) entry.target.classList.add('has-image', 'no-fade');
        });
      }, { rootMargin: '600px 0px' });
    } catch (e) {
      lazyWatcher = null;
    }
    return lazyWatcher;
  }

  /* A frame with drawn art underneath and, when it loads, the real image on top.
     opts: { src, width, height, lazy, title, eager, className } */
  function artFrame(movie, opts) {
    opts = opts || {};
    var frame = el('span', { class: 'art-frame' + (opts.className ? ' ' + opts.className : '') });
    var palette = PALETTES[hash(movie.id) % PALETTES.length];
    var art = el('span', { class: 'art', 'aria-hidden': 'true', html: ART_SVG });
    art.style.backgroundImage = 'linear-gradient(170deg, ' + palette[0] + ' 0%, ' + palette[1] + ' 100%)';
    if (opts.title) art.appendChild(el('span', { class: 'art__title', text: movie.title }));
    frame.appendChild(art);

    if (opts.src) {
      var img = el('img', { alt: '', decoding: 'async', width: opts.width, height: opts.height });
      var watcher = opts.lazy && !NATIVE_LAZY ? lazyWatch() : null;
      if (opts.lazy && NATIVE_LAZY) img.setAttribute('loading', 'lazy');
      if (opts.eager) img.setAttribute('fetchpriority', 'high');
      img.addEventListener('load', function () { frame.classList.add('has-image'); });
      img.addEventListener('error', function () {
        if (img.parentNode) img.parentNode.removeChild(img);
      });
      if (watcher) {
        img.setAttribute('data-src', opts.src);
        watcher.observe(frame);
      } else {
        img.src = opts.src;
      }
      if (img.complete && img.naturalWidth > 0) frame.classList.add('has-image', 'no-fade');
      frame.appendChild(img);
    }
    return frame;
  }

  /* ---------- pieces of UI shared by both pages ---------- */

  function ratingChip(rating) {
    if (!rating) return null;
    var notRated = /^(not rated|unrated|nr)$/i.test(rating);
    return el('span', { class: 'rating', title: notRated ? 'Not rated' : 'Rated ' + rating }, [
      el('span', { class: 'sr-only', text: notRated ? 'Not rated' : 'Rated ' }),
      notRated ? el('span', { 'aria-hidden': 'true', text: 'NR' }) : rating
    ]);
  }

  /* Year, runtime, rating chip and (optionally) genres, as a list of nodes. */
  function metaBits(movie, withGenres) {
    var bits = [];
    var facts = [];
    if (movie.year) facts.push(String(movie.year));
    if (movie.runtime) facts.push(fmtRuntime(movie.runtime));
    if (facts.length) bits.push(el('span', { class: 'meta__facts', text: facts.join(' \u00b7 ') }));
    var chip = ratingChip(movie.rating);
    if (chip) bits.push(chip);
    if (withGenres && movie.genres.length) bits.push(el('span', { class: 'meta__genres', text: movie.genres.join(', ') }));
    return bits;
  }

  function progressBar(frac, className) {
    var pct = Math.round(clamp(frac, 0, 1) * 100);
    var fill = el('span', { class: 'bar__fill' });
    fill.style.width = Math.max(4, pct) + '%';
    return el('span', { class: 'bar' + (className ? ' ' + className : '') }, [
      fill,
      el('span', { class: 'sr-only', text: pct + '% watched' })
    ]);
  }

  /* Poster card for the shelves. Returns an <li>. */
  function filmCard(movie) {
    var p = progress(movie);
    var poster = artFrame(movie, {
      src: movie.poster ? mediaUrl(movie.poster) : '',
      width: 400, height: 600, lazy: true, title: true, className: 'poster'
    });
    if (p.finished) {
      poster.appendChild(el('span', { class: 'film__tick', html: ICON.check + '<span class="sr-only">Watched</span>' }));
    }
    if (p.active) poster.appendChild(progressBar(p.frac, 'film__bar'));

    return el('li', { class: 'film' }, [
      el('a', { class: 'film__link', href: watchUrl(movie.id) }, [
        poster,
        el('span', { class: 'film__title', text: movie.title }),
        el('span', { class: 'film__meta' }, metaBits(movie, false))
      ])
    ]);
  }

  /* Poster card for a show: opens the show page. Returns an <li>. */
  function showCard(show) {
    var poster = artFrame(show, {
      src: show.poster ? mediaUrl(show.poster) : '',
      width: 400, height: 600, lazy: true, title: true, className: 'poster'
    });
    if (showProgress(show).finished) {
      poster.appendChild(el('span', { class: 'film__tick', html: ICON.check + '<span class="sr-only">Watched</span>' }));
    }
    return el('li', { class: 'film film--show' }, [
      el('a', { class: 'film__link', href: showUrl(show.id) }, [
        poster,
        el('span', { class: 'film__title', text: show.title }),
        el('span', { class: 'film__meta film__meta--show' }, showFactsNodes(show))
      ])
    ]);
  }

  /* One episode in a list: still, "5. Title", runtime, a few lines of summary,
     a tick when finished or a bar when partly watched. Returns an <li>. */
  function episodeRow(episode) {
    var p = progress(episode);
    var still = artFrame(episode, {
      src: episode.thumb ? mediaUrl(episode.thumb) : '',
      width: 480, height: 270, lazy: true, className: 'still episode__still'
    });
    if (p.finished) {
      still.appendChild(el('span', { class: 'film__tick', html: ICON.check + '<span class="sr-only">Watched</span>' }));
    }
    if (p.active) still.appendChild(progressBar(p.frac, 'film__bar'));

    var facts = [];
    if (episode.runtime) facts.push(fmtRuntime(episode.runtime));
    if (p.active) facts.push(leftText(p.left));
    return el('li', { class: 'episode', 'data-episode': episode.id }, [
      el('a', { class: 'episode__link', href: watchUrl(episode.id) }, [
        still,
        el('span', { class: 'episode__head' }, [
          el('span', { class: 'episode__title', text: episode.episode + '. ' + episode.title }),
          facts.length ? el('span', { class: 'episode__meta', text: facts.join(' \u00b7 ') }) : null
        ]),
        episode.summary ? el('span', { class: 'episode__summary', text: episode.summary }) : null
      ])
    ]);
  }

  /* Compact row card (small poster, title, a line of detail). Returns an <li>.
     opts: { title: string (instead of the item's own), sub: string|nodes, frac: number|null, onRemove: fn|null } */
  function ticketCard(movie, opts) {
    opts = opts || {};
    var title = opts.title || movie.title;
    var bodyKids = [el('span', { class: 'ticket__title', text: title })];
    if (opts.sub) bodyKids.push(el('span', { class: 'ticket__sub' }, opts.sub));
    if (typeof opts.frac === 'number') bodyKids.push(progressBar(opts.frac, 'ticket__bar'));

    var li = el('li', { class: 'ticket' + (opts.onRemove ? ' ticket--removable' : '') }, [
      el('a', { class: 'ticket__link', href: watchUrl(movie.id) }, [
        artFrame(movie, {
          src: movie.poster ? mediaUrl(movie.poster) : '',
          width: 400, height: 600, lazy: true, className: 'poster ticket__thumb'
        }),
        el('span', { class: 'ticket__body' }, bodyKids)
      ])
    ]);
    if (opts.onRemove) {
      var remove = el('button', {
        type: 'button', class: 'ticket__remove', html: ICON.close,
        'aria-label': 'Remove ' + title + ' from Keep watching'
      });
      remove.addEventListener('click', function () { opts.onRemove(movie); });
      li.appendChild(remove);
    }
    return li;
  }

  /* A friendly centered message with optional actions (used for empty, error and not-found states). */
  function statePanel(opts) {
    var panel = el('div', { class: 'state' }, [
      el('div', { class: 'state__art', 'aria-hidden': 'true', html: opts.art || '' }),
      el(opts.heading || 'h2', { class: 'display state__title', text: opts.title }),
      el('p', { class: 'state__text', text: opts.text })
    ]);
    if (opts.actions && opts.actions.length) panel.appendChild(el('div', { class: 'state__actions' }, opts.actions));
    return panel;
  }

  var STATE_ART = {
    /* an empty film reel with a snow cap */
    reel:
      '<svg viewBox="0 0 120 120" width="112" height="112" focusable="false">' +
        '<circle cx="60" cy="64" r="42" fill="#11243c" stroke="#b9c7d8" stroke-width="3"/>' +
        '<g fill="#0a1626" stroke="#b9c7d8" stroke-width="2.5">' +
          '<circle cx="60" cy="40" r="9"/><circle cx="83" cy="57" r="9"/><circle cx="74" cy="84" r="9"/>' +
          '<circle cx="46" cy="84" r="9"/><circle cx="37" cy="57" r="9"/>' +
        '</g>' +
        '<circle cx="60" cy="64" r="5" fill="#f2c14e"/>' +
        '<path d="M22 46c6-16 20-26 38-26s32 10 38 26c-6-5-12-4-17 0-6-6-13-6-19 0-6-6-14-6-20 0-6-4-13-5-20 0z" fill="#f8f5ee"/>' +
        '<path d="M98 86c10 8 12 16 6 24" fill="none" stroke="#b9c7d8" stroke-width="3" stroke-linecap="round"/>' +
      '</svg>',
    /* a little projector under a snowdrift */
    snowedIn:
      '<svg viewBox="0 0 120 120" width="112" height="112" focusable="false">' +
        '<rect x="24" y="56" width="60" height="36" rx="7" fill="#11243c" stroke="#b9c7d8" stroke-width="3"/>' +
        '<path d="M84 66l16-8v32l-16-8z" fill="#1a3352" stroke="#b9c7d8" stroke-width="3" stroke-linejoin="round"/>' +
        '<circle cx="42" cy="42" r="13" fill="#11243c" stroke="#b9c7d8" stroke-width="3"/>' +
        '<circle cx="70" cy="40" r="10" fill="#11243c" stroke="#b9c7d8" stroke-width="3"/>' +
        '<circle cx="42" cy="42" r="3" fill="#f2c14e"/><circle cx="70" cy="40" r="2.6" fill="#f2c14e"/>' +
        '<path d="M36 92v12M72 92v12" stroke="#b9c7d8" stroke-width="3" stroke-linecap="round"/>' +
        '<path d="M8 108c10-12 22-14 32-8 8-8 22-9 32-2 10-7 24-6 40 10z" fill="#f8f5ee"/>' +
        '<g fill="#f8f5ee"><circle cx="100" cy="30" r="2.2"/><circle cx="18" cy="38" r="1.8"/><circle cx="90" cy="14" r="1.6"/><circle cx="30" cy="16" r="2"/></g>' +
      '</svg>',
    /* a lantern looking around in the dark */
    lantern:
      '<svg viewBox="0 0 120 120" width="112" height="112" focusable="false">' +
        '<circle cx="60" cy="66" r="40" fill="#f2c14e" opacity=".1"/>' +
        '<path d="M48 30a12 12 0 0 1 24 0" fill="none" stroke="#b9c7d8" stroke-width="3" stroke-linecap="round"/>' +
        '<rect x="44" y="34" width="32" height="8" rx="3" fill="#1a3352" stroke="#b9c7d8" stroke-width="3"/>' +
        '<path d="M42 44h36l6 44H36z" fill="#11243c" stroke="#b9c7d8" stroke-width="3" stroke-linejoin="round"/>' +
        '<path d="M60 56c7 8 9 13 9 18a9 9 0 0 1-18 0c0-5 2-10 9-18z" fill="#f2c14e"/>' +
        '<rect x="32" y="88" width="56" height="9" rx="3" fill="#1a3352" stroke="#b9c7d8" stroke-width="3"/>' +
        '<g fill="#f8f5ee"><circle cx="20" cy="30" r="2"/><circle cx="102" cy="44" r="1.8"/><circle cx="96" cy="18" r="1.6"/><circle cx="14" cy="72" r="1.6"/></g>' +
      '</svg>'
  };

  window.NPLCinema = {
    root: ROOT,
    store: store,
    el: el,
    clamp: clamp,
    fmtRuntime: fmtRuntime,
    fmtClock: fmtClock,
    dayOfYear: dayOfYear,
    byTitle: byTitle,
    mediaUrl: mediaUrl,
    watchUrl: watchUrl,
    showUrl: showUrl,
    queryParam: queryParam,
    plural: plural,
    buildLibrary: buildLibrary,
    loadLibrary: loadLibrary,
    getPos: getPos,
    setPos: setPos,
    clearPos: clearPos,
    progress: progress,
    leftText: leftText,
    episodeCode: episodeCode,
    seasonName: seasonName,
    showFacts: showFacts,
    showFactsNodes: showFactsNodes,
    showProgress: showProgress,
    familyOnly: familyOnly,
    setFamilyOnly: setFamilyOnly,
    watchFamilyOnly: watchFamilyOnly,
    icon: ICON,
    stateArt: STATE_ART,
    artFrame: artFrame,
    ratingChip: ratingChip,
    metaBits: metaBits,
    progressBar: progressBar,
    filmCard: filmCard,
    showCard: showCard,
    episodeRow: episodeRow,
    ticketCard: ticketCard,
    statePanel: statePanel
  };
})();
