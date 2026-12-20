/* North Pole Lodge - Cinema library page:
   featured film, "Keep watching", the shelves (films and shows), search and the Family only switch. */
(function () {
  'use strict';

  var C = window.NPLCinema;
  function $(id) { return document.getElementById(id); }

  var statusEl = $('cinema-status');
  var heroEl = $('hero');
  var keepEl = $('keep');
  var keepList = $('keep-list');
  var searchEl = $('search');
  var searchInput = $('q');
  var searchLive = $('search-live');
  var shelvesEl = $('shelves');
  var tuckedEl = $('tucked');
  var toggle = $('family-toggle');
  if (!statusEl || !heroEl || !shelvesEl) return;

  if (!C) {
    statusEl.textContent = 'Part of this page did not load. Please refresh to try again.';
    return;
  }

  var el = C.el;
  /* The shelves and their order come from the library; these are the words under each title. */
  var SHELF_NOTES = {
    family: 'Cocoa-friendly picks for the whole lodge.',
    specials: 'Small helpings of holiday cheer.',
    grownups: 'For when the little elves are fast asleep.',
    vault: 'Good for any night of the year, snow or no snow.'
  };
  var SHOWS_SHELF = { title: 'Snow day shows', note: 'Whole seasons for when the snow keeps falling.' };
  var KEEP_LIMIT = 6;
  var SEARCH_MIN_FILMS = 8;  /* shows also have episode titles to search */

  var skeletonHTML = statusEl.innerHTML;
  var searchLabel = searchEl ? searchEl.querySelector('label') : null;
  var lib = null;         /* null until the library has loaded */
  var heroId = null;
  var shelfViews = [];    /* [{ section, count, one, many, items: [{ li, key, show, ... }] }] */
  var noResults = null;

  /* ---------- coming back with the Back button: return to the same spot ----------
     The shelves are drawn after the film list arrives, which is too late for the
     browser's own scroll restoring (it finds a short page and gives up near the top).
     So the page remembers where the visitor was, per tab, and puts them back itself. */

  var SCROLL_KEY = 'npl.cinema.scroll';
  var pendingScroll = null; /* { y, id, top } waiting for the first full render */
  var lastTap = null;       /* the shelf card the visitor opened: { id, top, y } */
  var movedAlready = false; /* the visitor started scrolling before we could restore: leave them be */

  function scrollTop() {
    return Math.round(window.pageYOffset || document.documentElement.scrollTop || 0);
  }

  function noteEarlyMove() {
    movedAlready = true;
  }

  function stopWatchingForMoves() {
    ['touchmove', 'wheel', 'keydown'].forEach(function (type) {
      window.removeEventListener(type, noteEarlyMove);
    });
  }

  function navigationType() {
    try {
      var entry = window.performance.getEntriesByType('navigation')[0];
      if (entry && entry.type) return entry.type;
    } catch (e) { /* older browser: try the old way */ }
    try {
      var type = window.performance.navigation.type;
      return type === 2 ? 'back_forward' : type === 1 ? 'reload' : 'navigate';
    } catch (e2) { /* unknown */ }
    return 'navigate';
  }

  function planScrollRestore() {
    try {
      var raw = window.sessionStorage.getItem(SCROLL_KEY);
      if (!raw) return;
      var type = navigationType();
      if (type !== 'back_forward' && type !== 'reload') {
        window.sessionStorage.removeItem(SCROLL_KEY); /* a fresh visit starts at the top */
        return;
      }
      var saved = JSON.parse(raw);
      if (!saved || !(Number(saved.y) > 0)) return;
      pendingScroll = { y: Number(saved.y), id: saved.id ? String(saved.id) : '', top: Number(saved.top) || 0 };
      if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual';
      ['touchmove', 'wheel', 'keydown'].forEach(function (type) {
        window.addEventListener(type, noteEarlyMove, { passive: true });
      });
    } catch (e) { /* no session storage: the browser's own behaviour applies */ }
  }

  function rememberScroll() {
    try {
      var y = scrollTop();
      /* The opened card only counts if the page has not been scrolled since (it may have gone to a new tab). */
      var tap = lastTap && Math.abs(lastTap.y - y) < 4 ? lastTap : null;
      window.sessionStorage.setItem(SCROLL_KEY, JSON.stringify({
        y: y, id: tap ? tap.id : '', top: tap ? tap.top : 0
      }));
    } catch (e) { /* nothing to do */ }
  }

  function restoreScroll() {
    var saved = pendingScroll;
    pendingScroll = null;
    stopWatchingForMoves();
    if (!saved || movedAlready) return;
    try {
      var y = saved.y;
      if (saved.id) {
        /* Line the card they opened up exactly where it was, even if "Keep watching" has grown above it. */
        var links = shelvesEl.querySelectorAll('a.film__link');
        var href = lib.findShow(saved.id) ? C.showUrl(saved.id) : C.watchUrl(saved.id);
        for (var i = 0; i < links.length; i++) {
          if (links[i].getAttribute('href') !== href) continue;
          var top = links[i].getBoundingClientRect().top;
          if (top || links[i].offsetParent) y = scrollTop() + top - saved.top;
          break;
        }
      }
      window.scrollTo(0, Math.max(0, Math.round(y)));
    } catch (e) { /* stay at the top */ }
  }

  /* ---------- loading and the three "nothing to show" states ---------- */

  function hideContent() {
    hideHero();
    keepEl.hidden = true;
    searchEl.hidden = true;
    shelvesEl.textContent = '';
    shelfViews = [];
    tuckedEl.hidden = true;
  }

  function hideHero() {
    heroEl.hidden = true;
    heroEl.textContent = '';
    heroId = null;
  }

  function showStatus(node) {
    statusEl.textContent = '';
    statusEl.appendChild(node);
    statusEl.hidden = false;
  }

  function load(viaRetry) {
    lib = null;
    hideContent();
    if (toggle) toggle.hidden = true;
    statusEl.innerHTML = skeletonHTML;
    statusEl.hidden = false;
    C.loadLibrary().then(function (library) {
      lib = library;
      render();
    }).catch(function () {
      showError(viaRetry === true);
    });
  }

  function showError(keepFocus) {
    lib = null;
    hideContent();
    var retry = el('button', { type: 'button', class: 'btn', text: 'Try again' });
    retry.addEventListener('click', function () { load(true); });
    showStatus(C.statePanel({
      art: C.stateArt.snowedIn,
      title: 'The projector room is snowed in',
      text: 'We couldn\u2019t fetch the film list just now. The Wi-Fi may be catching its breath.',
      actions: [retry]
    }));
    /* The button the visitor just pressed was replaced, so hand focus to the new one. */
    if (keepFocus) retry.focus({ preventScroll: true });
  }

  function showEmpty() {
    hideContent();
    showStatus(C.statePanel({
      art: C.stateArt.reel,
      title: 'The shelves are bare',
      text: 'No films have been loaded into the Lodge yet. Until the reels arrive, the Workshop has games and the Fireside is always lit.',
      actions: [
        el('a', { class: 'btn', href: C.root + 'games/index.html', text: 'Visit the Workshop' }),
        el('a', { class: 'btn btn--ghost', href: C.root + 'fireside/index.html', text: 'Sit by the Fireside' })
      ]
    }));
  }

  function showFamilyEmpty(hiddenFilms, hiddenShows) {
    hideContent();
    var showAll = el('button', { type: 'button', class: 'btn', text: hiddenShows.length ? 'Show everything' : 'Show every film' });
    showAll.addEventListener('click', function () {
      C.setFamilyOnly(false);
      render();
      if (toggle && !toggle.hidden) toggle.focus({ preventScroll: true });
    });
    showStatus(C.statePanel({
      art: C.stateArt.reel,
      title: 'Nothing on the family shelf yet',
      text: tuckedMessage(hiddenFilms, hiddenShows),
      actions: [showAll]
    }));
  }

  /* ---------- hero ---------- */

  /* Today's feature turns over once a day: holiday films first, any film when there are none. */
  function pickFeature(films) {
    var holiday = films.filter(function (m) { return m.holiday; });
    var pool = holiday.length ? holiday : films;
    return pool.length ? pool[C.dayOfYear(new Date()) % pool.length] : null;
  }

  function renderHero(movie) {
    if (!movie) { hideHero(); return; }
    if (heroId === movie.id && !heroEl.hidden) return; /* same film: leave it alone, no flicker */
    heroId = movie.id;
    heroEl.textContent = '';

    var body = el('div', { class: 'hero__body' }, [
      el('p', { class: 'hero__eyebrow', text: 'Today\u2019s feature' }),
      el('h2', { class: 'display hero__title', id: 'hero-title', text: movie.title })
    ]);
    var meta = C.metaBits(movie, false);
    if (meta.length) body.appendChild(el('p', { class: 'hero__meta' }, meta));
    if (movie.summary) body.appendChild(el('p', { class: 'hero__summary', text: movie.summary }));
    body.appendChild(el('a', { class: 'btn btn--lg hero__watch', href: C.watchUrl(movie.id) }, [
      el('span', { class: 'hero__watch-icon', html: C.icon.play }),
      'Watch',
      el('span', { class: 'sr-only', text: ' ' + movie.title })
    ]));

    heroEl.appendChild(el('div', { class: 'hero__card' }, [
      C.artFrame(movie, {
        src: movie.backdrop ? C.mediaUrl(movie.backdrop) : '',
        width: 1280, height: 720, eager: true, className: 'hero__art'
      }),
      body
    ]));
    heroEl.hidden = false;
  }

  /* ---------- keep watching ---------- */

  /* Films in progress, plus one card per show: its most recently watched unfinished episode. */
  function renderKeep(films, shows) {
    var rows = [];
    films.forEach(function (movie) {
      var p = C.progress(movie);
      if (p.active) rows.push({ item: movie, p: p, title: '' });
    });
    shows.forEach(function (show) {
      var active = C.showProgress(show).active;
      if (active) rows.push({ item: active.episode, p: active.p, title: show.title + ' \u00b7 ' + C.episodeCode(active.episode) });
    });
    rows.sort(function (a, b) { return b.p.pos.u - a.p.pos.u; });
    rows = rows.slice(0, KEEP_LIMIT);

    keepList.textContent = '';
    rows.forEach(function (row) {
      keepList.appendChild(C.ticketCard(row.item, {
        title: row.title,
        sub: C.leftText(row.p.left),
        frac: row.p.frac,
        onRemove: removeFromKeep
      }));
    });
    keepEl.hidden = rows.length === 0;
  }

  /* item: the film or the episode on the card. */
  function removeFromKeep(item) {
    C.clearPos(item.id);
    render();
    var next = keepList.querySelector('.ticket__link') || heroEl.querySelector('.hero__watch') || shelvesEl.querySelector('.film__link');
    if (next) next.focus({ preventScroll: true });
  }

  /* ---------- shelves and search ---------- */

  function norm(s) {
    s = String(s || '').toLowerCase();
    try { s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (e) { /* keep as typed */ }
    return s.replace(/\s+/g, ' ').trim();
  }

  function cssName(id) {
    return String(id).replace(/[^a-z0-9_-]/gi, '-');
  }

  /* "3 films", "1 show", "3 films and 1 show" */
  function countWords(films, shows) {
    var parts = [];
    if (films || !shows) parts.push(C.plural(films, 'film', 'films'));
    if (shows) parts.push(C.plural(shows, 'show', 'shows'));
    return parts.join(' and ');
  }

  /* opts: { key, labelId, title, note, cards: [{ li, key, show }], one, many } */
  function addShelf(opts) {
    var count = el('span', { class: 'shelf__count muted' });
    var grid = el('ul', { class: 'grid', role: 'list' });
    opts.cards.forEach(function (card) { grid.appendChild(card.li); });
    var section = el('section', { class: 'wrap shelf shelf--' + opts.key, 'aria-labelledby': opts.labelId }, [
      el('div', { class: 'shelf__head' }, [
        el('h2', { class: 'display shelf__title', id: opts.labelId, text: opts.title }),
        count
      ]),
      opts.note ? el('p', { class: 'muted shelf__note', text: opts.note }) : null,
      grid
    ]);
    shelvesEl.appendChild(section);
    shelfViews.push({ section: section, count: count, one: opts.one, many: opts.many, items: opts.cards });
  }

  function addFilmShelf(shelf, films) {
    var onShelf = films.filter(function (m) { return m.shelf === shelf.id; }).sort(C.byTitle);
    if (!onShelf.length) return;
    var key = cssName(shelf.id);
    addShelf({
      key: key,
      labelId: 'shelf-' + key,
      title: shelf.title,
      note: Object.prototype.hasOwnProperty.call(SHELF_NOTES, shelf.id) ? SHELF_NOTES[shelf.id] : '',
      cards: onShelf.map(function (movie) {
        return { li: C.filmCard(movie), key: norm(movie.title + ' ' + movie.sortTitle), show: null };
      }),
      one: 'film',
      many: 'films'
    });
  }

  function addShowShelf(shows) {
    if (!shows.length) return;
    addShelf({
      key: 'shows',
      labelId: 'shows-title',
      title: SHOWS_SHELF.title,
      note: SHOWS_SHELF.note,
      cards: shows.slice().sort(C.byTitle).map(function (show) {
        var li = C.showCard(show);
        return {
          li: li,
          key: norm(show.title + ' ' + show.sortTitle),
          show: show,
          link: li.querySelector('.film__link'),
          meta: li.querySelector('.film__meta'),
          episodeKeys: null, /* filled in the first time episode titles are searched */
          found: null
        };
      }),
      one: 'show',
      many: 'shows'
    });
  }

  /* The shows sit after the family and specials shelves and ahead of After bedtime and the rest of the films. */
  function showsSlot(shelves) {
    var slot = -1;
    var i;
    for (i = 0; i < shelves.length; i++) {
      if (shelves[i].id === 'family' || shelves[i].id === 'specials') slot = i + 1;
    }
    if (slot !== -1) return slot;
    for (i = 0; i < shelves.length; i++) {
      if (shelves[i].grownups || shelves[i].id === 'grownups' || shelves[i].id === 'vault') return i;
    }
    return shelves.length;
  }

  function renderShelves(films, shows) {
    shelvesEl.textContent = '';
    shelfViews = [];

    var slot = showsSlot(lib.shelves);
    lib.shelves.forEach(function (shelf, i) {
      if (i === slot) addShowShelf(shows);
      addFilmShelf(shelf, films);
    });
    if (slot >= lib.shelves.length) addShowShelf(shows);

    var clear = el('button', { type: 'button', class: 'btn btn--ghost', text: 'Clear search' });
    clear.addEventListener('click', function () {
      searchInput.value = '';
      applySearch();
      searchInput.focus();
    });
    noResults = el('div', { class: 'wrap', hidden: true }, [
      C.statePanel({
        art: C.stateArt.lantern,
        title: lib.shows.length ? 'Nothing by that name' : 'No films by that name',
        text: '',
        actions: [clear]
      })
    ]);
    shelvesEl.appendChild(noResults);

    applySearch();
  }

  /* The first episode of a show whose title matches, or null. */
  function findEpisode(item, q) {
    if (!item.episodeKeys) {
      item.episodeKeys = item.show.episodes.map(function (episode) { return norm(episode.title); });
    }
    for (var i = 0; i < item.episodeKeys.length; i++) {
      if (item.episodeKeys[i].indexOf(q) !== -1) return item.show.episodes[i];
    }
    return null;
  }

  /* A show found by one of its episodes says which one, and opens on that episode's season. */
  function pointShowCard(item, episode) {
    if (item.found === episode) return;
    item.found = episode;
    item.link.setAttribute('href', C.showUrl(item.show.id, episode ? episode.id : ''));
    item.meta.textContent = episode ? C.episodeCode(episode) + ' \u00b7 ' + episode.title : '';
    if (!episode) {
      C.showFactsNodes(item.show).forEach(function (node) {
        item.meta.appendChild(typeof node === 'string' ? document.createTextNode(node) : node);
      });
    }
  }

  function applySearch() {
    var q = searchEl.hidden ? '' : norm(searchInput.value);
    var films = 0;
    var shows = 0;
    shelfViews.forEach(function (view) {
      var shown = 0;
      view.items.forEach(function (item) {
        var hit = !q || item.key.indexOf(q) !== -1;
        if (item.show) {
          var episode = hit ? null : findEpisode(item, q);
          if (episode) hit = true;
          pointShowCard(item, episode);
        }
        item.li.hidden = !hit;
        if (!hit) return;
        shown++;
        if (item.show) shows++;
        else films++;
      });
      view.section.hidden = shown === 0;
      view.count.textContent = C.plural(shown, view.one, view.many);
    });
    var total = films + shows;
    if (noResults) {
      noResults.hidden = !(q && total === 0);
      var msg = noResults.querySelector('.state__text');
      if (msg) msg.textContent = 'Nothing on the shelves matches \u201c' + searchInput.value.trim() + '\u201d. Check the spelling, or clear the search to see everything.';
    }
    if (searchLive) {
      searchLive.textContent = !q ? '' : total === 0 ? (lib.shows.length ? 'Nothing found' : 'No films found') : countWords(films, shows) + ' found';
    }
  }

  /* ---------- the whole page ---------- */

  function isGrownup(item) { return item.grownups; }
  function isFamily(item) { return !item.grownups; }

  /* The title of the After bedtime shelf when every film tucked away sits on it (and no show is), else ''. */
  function bedtimeTitle(hiddenFilms, hiddenShows) {
    if (hiddenShows.length || !hiddenFilms.length) return '';
    for (var i = 0; i < hiddenFilms.length; i++) {
      if (hiddenFilms[i].shelf !== 'grownups') return '';
    }
    for (var s = 0; s < lib.shelves.length; s++) {
      if (lib.shelves[s].id === 'grownups') return lib.shelves[s].title;
    }
    return '';
  }

  function tuckedMessage(hiddenFilms, hiddenShows) {
    var tucked = hiddenFilms.length + hiddenShows.length;
    var bedtime = bedtimeTitle(hiddenFilms, hiddenShows);
    return (bedtime ?
      tucked + ' ' + bedtime + ' ' + (tucked === 1 ? 'film is' : 'films are') :
      countWords(hiddenFilms.length, hiddenShows.length) + ' for grown-ups ' + (tucked === 1 ? 'is' : 'are')) +
      ' tucked away while Family only is on.';
  }

  function render() {
    if (!lib) return;
    var movies = lib.movies;
    var allShows = lib.shows;
    if (!movies.length && !allShows.length) {
      if (toggle) toggle.hidden = true;
      showEmpty();
      return;
    }

    var hiddenFilms = movies.filter(isGrownup);
    var hiddenShows = allShows.filter(isGrownup);
    var tucked = hiddenFilms.length + hiddenShows.length;
    var famOnly = C.familyOnly();
    if (toggle) {
      toggle.hidden = tucked === 0;
      toggle.setAttribute('aria-pressed', famOnly ? 'true' : 'false');
    }

    var films = famOnly ? movies.filter(isFamily) : movies;
    var shows = famOnly ? allShows.filter(isFamily) : allShows;
    if (!films.length && !shows.length) {
      showFamilyEmpty(hiddenFilms, hiddenShows);
      return;
    }

    statusEl.hidden = true;
    statusEl.textContent = '';
    renderHero(pickFeature(films));
    renderKeep(films, shows);
    searchEl.hidden = !allShows.length && movies.length <= SEARCH_MIN_FILMS;
    if (searchLabel) searchLabel.textContent = allShows.length ? 'Search films and shows by title' : 'Search films by title';
    renderShelves(films, shows);

    if (famOnly && tucked > 0) {
      tuckedEl.textContent = tuckedMessage(hiddenFilms, hiddenShows);
      tuckedEl.hidden = false;
    } else {
      tuckedEl.hidden = true;
    }

    if (pendingScroll) restoreScroll();
  }

  /* ---------- events ---------- */

  if (toggle) {
    toggle.addEventListener('click', function () {
      C.setFamilyOnly(!C.familyOnly());
      render();
    });
  }
  if (searchInput) {
    searchInput.addEventListener('input', applySearch);
    searchInput.addEventListener('search', applySearch);
    /* The list filters as you type, so Enter only needs to put the phone keyboard away. */
    searchInput.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') searchInput.blur();
    });
  }
  /* Remember which shelf card was opened, and where the page was, for the trip back. */
  shelvesEl.addEventListener('click', function (event) {
    var link = event.target && event.target.closest ? event.target.closest('a.film__link') : null;
    if (!link) return;
    try {
      var id = /[?&]id=([^&#]*)/.exec(link.getAttribute('href') || '');
      lastTap = id ? { id: decodeURIComponent(id[1]), top: Math.round(link.getBoundingClientRect().top), y: scrollTop() } : null;
    } catch (e) {
      lastTap = null;
    }
  });
  window.addEventListener('pagehide', rememberScroll);
  /* Coming back from a film (back button, another tab): refresh ticks and progress. */
  window.addEventListener('pageshow', function (event) {
    if (event.persisted) render();
  });
  window.addEventListener('storage', function (event) {
    if (!event.key || event.key.indexOf('npl.') === 0) render();
  });

  planScrollRestore();
  load();
})();
