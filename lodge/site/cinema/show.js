/* North Pole Lodge - Cinema show page:
   a show's backdrop and summary, one button that picks up where the visitor left off,
   season chips and the episode list for the chosen season. */
(function () {
  'use strict';

  var C = window.NPLCinema;
  function $(id) { return document.getElementById(id); }

  var topEl = $('show-top');
  var statusEl = $('show-status');
  var headEl = $('show-head');
  var episodesEl = $('episodes');
  var countEl = $('episodes-count');
  var seasonsEl = $('seasons');
  var listEl = $('episode-list');
  var liveEl = $('show-live');
  var footEl = $('show-foot');
  if (!statusEl || !headEl || !episodesEl || !seasonsEl || !listEl) return;

  if (!C) {
    statusEl.textContent = 'Part of this page did not load. Please refresh to try again.';
    return;
  }

  var el = C.el;
  var SEASON_KEY = 'npl.cinema.season.'; /* + show id: the season the visitor last chose there */

  var skeletonHTML = statusEl.innerHTML;
  var show = null;
  var season = null;   /* the season whose episodes are listed */
  var foundId = '';    /* an episode the visitor came looking for (from a search on the library page) */
  var playBtn = null;
  var playLabel = null;
  var playNote = null;
  var chips = [];      /* [{ season, button }] */

  function prefersReducedMotion() {
    try {
      return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch (e) {
      return false;
    }
  }

  /* ---------- coming back with the Back button: return to the same row ----------
     The episode list is drawn after the library arrives, which is too late for the
     browser's own scroll restoring. So, like the library page, this page remembers
     where the visitor was (per tab) and puts them back itself. Back also returns to the
     season they left; a reload picks the season the usual way. */

  var SCROLL_KEY = 'npl.cinema.showScroll';
  var pendingScroll = null; /* { back, show, season, y, id, top } waiting for the first full render */
  var lastTap = null;       /* the episode row the visitor opened: { id, top, y } */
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
      if (!saved || !saved.show) return;
      pendingScroll = {
        back: type === 'back_forward', show: String(saved.show), season: Number(saved.season),
        y: Number(saved.y) || 0, id: saved.id ? String(saved.id) : '', top: Number(saved.top) || 0
      };
      if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual';
      ['touchmove', 'wheel', 'keydown'].forEach(function (type) {
        window.addEventListener(type, noteEarlyMove, { passive: true });
      });
    } catch (e) { /* no session storage: the browser's own behaviour applies */ }
  }

  function rememberScroll() {
    if (!show || !season) return;
    try {
      var y = scrollTop();
      /* The opened row only counts if the page has not been scrolled since (it may have gone to a new tab). */
      var tap = lastTap && Math.abs(lastTap.y - y) < 4 ? lastTap : null;
      window.sessionStorage.setItem(SCROLL_KEY, JSON.stringify({
        show: show.id, season: season.season, y: y, id: tap ? tap.id : '', top: tap ? tap.top : 0
      }));
    } catch (e) { /* nothing to do */ }
  }

  function restoreScroll(saved) {
    if (movedAlready) return;
    try {
      var y = saved.y;
      if (saved.id) {
        /* Line the row they opened up exactly where it was. */
        var rows = listEl.children;
        for (var i = 0; i < rows.length; i++) {
          if (rows[i].getAttribute('data-episode') !== saved.id) continue;
          y = scrollTop() + rows[i].getBoundingClientRect().top - saved.top;
          break;
        }
      }
      window.scrollTo(0, Math.max(0, Math.round(y)));
    } catch (e) { /* stay at the top */ }
  }

  /* ---------- page states that are not "a show is showing" ---------- */

  function showStatus(node, title) {
    headEl.hidden = true;
    episodesEl.hidden = true;
    if (topEl) topEl.hidden = true;
    if (footEl) footEl.hidden = true;
    statusEl.textContent = '';
    statusEl.appendChild(node);
    statusEl.hidden = false;
    document.title = title + ' - North Pole Lodge';
  }

  function showNotFound() {
    showStatus(C.statePanel({
      heading: 'h1',
      art: C.stateArt.lantern,
      title: 'We can\u2019t find that show',
      text: 'It may have been moved to another shelf, or the link got a little frostbitten on the way here.',
      actions: [el('a', { class: 'btn', href: 'index.html', text: 'Back to the Cinema' })]
    }), 'Show not found');
  }

  function showLoadError(keepFocus) {
    var retry = el('button', { type: 'button', class: 'btn', text: 'Try again' });
    retry.addEventListener('click', function () { init(true); });
    showStatus(C.statePanel({
      heading: 'h1',
      art: C.stateArt.snowedIn,
      title: 'The projector room is snowed in',
      text: 'We couldn\u2019t fetch the film list just now. The Wi-Fi may be catching its breath.',
      actions: [retry, el('a', { class: 'btn btn--ghost', href: 'index.html', text: 'Back to the Cinema' })]
    }), 'Cinema');
    if (keepFocus) retry.focus({ preventScroll: true });
  }

  /* ---------- the header: backdrop, words and the one button ---------- */

  function renderHead() {
    headEl.textContent = '';
    var body = el('div', { class: 'hero__body' }, [
      el('p', { class: 'hero__eyebrow', text: C.showFacts(show) }),
      el('h1', { class: 'display hero__title', id: 'show-title', text: show.title })
    ]);
    var meta = C.metaBits(show, true);
    if (meta.length) body.appendChild(el('p', { class: 'hero__meta' }, meta));
    if (show.summary) body.appendChild(el('p', { class: 'hero__summary', text: show.summary }));

    playLabel = el('span');
    playBtn = el('a', { class: 'btn btn--lg hero__watch', id: 'show-play', href: 'index.html' }, [
      el('span', { class: 'hero__watch-icon', html: C.icon.play }),
      playLabel
    ]);
    playNote = el('p', { class: 'muted show-head__next' });
    body.appendChild(playBtn);
    body.appendChild(playNote);

    var picture = show.backdrop || show.poster;
    headEl.appendChild(el('div', { class: 'hero__card' }, [
      C.artFrame(show, {
        src: picture ? C.mediaUrl(picture) : '',
        width: 1280, height: 720, eager: true, className: 'hero__art'
      }),
      body
    ]));
    headEl.hidden = false;
  }

  /* "Continue S1 E5", "Play S1 E6" (the one after the last finished) or "Play S1 E1". */
  function renderPlay(state) {
    var episode = state.target;
    playBtn.setAttribute('href', C.watchUrl(episode.id));
    playLabel.textContent = (state.kind === 'continue' ? 'Continue ' : 'Play ') + C.episodeCode(episode);
    playNote.textContent = episode.title +
      (state.kind === 'continue' ? ' \u00b7 ' + C.leftText(state.active.p.left) : '');
  }

  /* ---------- seasons and episodes ---------- */

  function findSeason(number) {
    for (var i = 0; i < show.seasons.length; i++) {
      if (show.seasons[i].season === number) return show.seasons[i];
    }
    return null;
  }

  function renderSeasons() {
    seasonsEl.textContent = '';
    chips = [];
    seasonsEl.hidden = show.seasons.length < 2;
    if (seasonsEl.hidden) return;
    show.seasons.forEach(function (s) {
      var button = el('button', { type: 'button', class: 'season-chip', 'aria-pressed': 'false', text: C.seasonName(s.season) });
      button.addEventListener('click', function () { chooseSeason(s); });
      seasonsEl.appendChild(button);
      chips.push({ season: s, button: button });
    });
  }

  function chooseSeason(s) {
    C.store.set(SEASON_KEY + show.id, String(s.season));
    if (s === season) return;
    season = s;
    foundId = '';
    renderEpisodes();
    if (liveEl) liveEl.textContent = C.seasonName(s.season) + ', ' + C.plural(s.episodes.length, 'episode', 'episodes');
  }

  /* Only the chosen season is ever in the page. */
  function renderEpisodes() {
    chips.forEach(function (chip) {
      chip.button.setAttribute('aria-pressed', chip.season === season ? 'true' : 'false');
    });
    countEl.textContent = C.plural(season.episodes.length, 'episode', 'episodes');
    listEl.textContent = '';
    season.episodes.forEach(function (episode) {
      var row = C.episodeRow(episode);
      if (episode.id === foundId) row.classList.add('episode--found');
      listEl.appendChild(row);
    });
  }

  /* Ticks, bars and the button, after coming back from an episode. */
  function refresh() {
    if (!show) return;
    renderPlay(C.showProgress(show));
    renderEpisodes();
  }

  function scrollToFound() {
    var row = listEl.querySelector('.episode--found');
    if (!row) return;
    try {
      row.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    } catch (e) {
      try { row.scrollIntoView(); } catch (e2) { /* ignore */ }
    }
  }

  /* ---------- start ---------- */

  function start(found) {
    var state = C.showProgress(show);
    var remembered = C.store.get(SEASON_KEY + show.id);
    var back = pendingScroll && pendingScroll.show === show.id ? pendingScroll : null;
    pendingScroll = null;
    season = back && back.back ? findSeason(back.season) : null;
    foundId = '';
    if (found && found.show === show) {
      foundId = found.id;
      if (!season) season = findSeason(found.season);
    }
    if (!season && remembered !== null && remembered !== '') season = findSeason(Number(remembered));
    if (!season) season = findSeason(state.target.season) || show.seasons[0];
    if (back && back.season !== season.season) back = null; /* another list: its place means nothing here */

    document.title = show.title + ' - North Pole Lodge';
    statusEl.hidden = true;
    statusEl.textContent = '';
    renderHead();
    renderPlay(state);
    renderSeasons();
    renderEpisodes();
    episodesEl.hidden = false;
    if (topEl) topEl.hidden = false;
    if (footEl) footEl.hidden = false;
    if (back) restoreScroll(back);
    else if (foundId) setTimeout(scrollToFound, 60);
    stopWatchingForMoves();
  }

  function init(viaRetry) {
    var id = C.queryParam('id');
    var episodeId = C.queryParam('ep');
    show = null;
    if (!id) { showNotFound(); return; }

    headEl.hidden = true;
    episodesEl.hidden = true;
    if (footEl) footEl.hidden = true;
    if (topEl) topEl.hidden = false;
    statusEl.innerHTML = skeletonHTML;
    statusEl.hidden = false;

    C.loadLibrary().then(function (lib) {
      show = lib.findShow(id);
      if (!show) { showNotFound(); return; }
      start(episodeId ? lib.find(episodeId) : null);
    }).catch(function () {
      if (show) return; /* the show is already on screen; leave it be */
      showLoadError(viaRetry === true);
    });
  }

  /* Remember which row was opened, and where the page was, for the trip back. */
  listEl.addEventListener('click', function (event) {
    var row = event.target && event.target.closest ? event.target.closest('li.episode') : null;
    var id = row ? row.getAttribute('data-episode') : '';
    lastTap = id ? { id: id, top: Math.round(row.getBoundingClientRect().top), y: scrollTop() } : null;
  });
  window.addEventListener('pagehide', rememberScroll);
  /* Coming back from an episode (back button, another tab): refresh ticks and progress. */
  window.addEventListener('pageshow', function (event) {
    if (event.persisted) refresh();
  });
  window.addEventListener('storage', function (event) {
    if (!event.key || event.key.indexOf('npl.pos.') === 0) refresh();
  });

  planScrollRestore();
  init(false);
})();
