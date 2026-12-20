/* North Pole Lodge - Cinema watch page (films and episodes of shows):
   native <video> player, resume, captions memory, keyboard shortcuts,
   slow-network kindness, "Up next" and "More from the Lodge". */
(function () {
  'use strict';

  var C = window.NPLCinema;
  function $(id) { return document.getElementById(id); }

  var stage = $('stage');
  var playerEl = $('player');
  var loadingEl = $('player-loading');
  var warmingEl = $('warming');
  var warmingText = $('warming-text');
  var warmingRetry = $('warming-retry');
  var toastEl = $('toast');
  var toastText = $('toast-text');
  var toastRestart = $('toast-restart');
  var errorEl = $('player-error');
  var retryBtn = $('player-retry');
  var liveEl = $('watch-live');
  var upnextEl = $('upnext');
  var infoEl = $('info');
  var moreEl = $('more');
  var statusEl = $('watch-status');
  var footEl = $('watch-foot');
  if (!stage || !playerEl || !infoEl || !statusEl) return;

  if (!C) {
    stage.hidden = true;
    infoEl.textContent = 'Part of this page did not load. Please refresh to try again.';
    return;
  }

  var el = C.el;
  var store = C.store;

  var SUBS_KEY = 'npl.cinema.subs';          /* "1" when the visitor wants captions on */
  var SUBS_LANG_KEY = 'npl.cinema.subsLang'; /* the caption language they last chose */
  var SAVE_EVERY_MS = 5000;
  var DONE_AT = 0.95;
  var WARMING_DELAY_MS = 700;
  var SLOW_AFTER_MS = 15000; /* a stall this long earns a "Try again" button */
  var WARMING_TEXT = 'Warming up the projector...';
  var TOAST_MS = 6000;       /* how long the resume toast stays once the film is playing */
  var SKIP_SECONDS = 10;
  var BACK_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path d="M14.5 5.5L8 12l6.5 6.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  var movie = null;       /* the film or the episode on this page */
  var movies = [];
  var shelfOrder = {};    /* shelf id -> its place in the library's shelf list */
  var errorText = errorEl ? errorEl.querySelector('.player__error-text') : null;
  var footHTML = footEl ? footEl.innerHTML : '';
  var video = null;
  var source = null;
  var ccButton = null;
  var warmTimer = 0;
  var slowTimer = 0;
  var toastTimer = 0;

  var st = {
    ready: false,        /* metadata is in and any resume has been applied */
    metaOnce: false,     /* metadata has loaded at least once */
    touched: false,      /* the visitor played or scrubbed, so the position is worth saving */
    playedOnce: false,
    firstPlayDone: false,
    resumeTarget: null,  /* where we are trying to return to */
    resumeTries: 0,
    internalSeek: 0,     /* seeks we started ourselves and are waiting to hear back about */
    internalTarget: 0,   /* where the last of those seeks was heading */
    lastTime: 0,
    lastSaveAt: 0,
    seen: false,         /* finished at least once */
    upNextShown: false,
    failed: false,
    recoverAt: null,     /* position to return to after "Try again" */
    resumePlay: false,
    subsWatch: false     /* true once caption changes should be remembered */
  };

  function announce(message) {
    if (liveEl) liveEl.textContent = message;
  }

  function prefersReducedMotion() {
    try {
      return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch (e) {
      return false;
    }
  }

  /* ---------- page states that are not "a film is showing" ---------- */

  function showStatus(node, title) {
    stage.hidden = true;
    infoEl.hidden = true;
    upnextEl.hidden = true;
    moreEl.hidden = true;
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
      title: 'We can\u2019t find that film',
      text: 'It may have been moved to another shelf, or the link got a little frostbitten on the way here.',
      actions: [el('a', { class: 'btn', href: 'index.html', text: 'Back to the Cinema' })]
    }), 'Film not found');
  }

  function showLoadError(keepFocus) {
    var retry = el('button', { type: 'button', class: 'btn', text: 'Try again' });
    retry.addEventListener('click', function () {
      statusEl.hidden = true;
      statusEl.textContent = '';
      stage.hidden = false;
      infoEl.hidden = false;
      init(true);
    });
    showStatus(C.statePanel({
      heading: 'h1',
      art: C.stateArt.snowedIn,
      title: 'The projector room is snowed in',
      text: 'We couldn\u2019t fetch the film list just now. The Wi-Fi may be catching its breath.',
      actions: [retry, el('a', { class: 'btn btn--ghost', href: 'index.html', text: 'Back to the Cinema' })]
    }), 'Cinema');
    if (keepFocus) retry.focus({ preventScroll: true });
  }

  /* ---------- saving and restoring the position ---------- */

  function duration() {
    var d = video ? video.duration : NaN;
    return isFinite(d) && d > 0 ? d : (movie && movie.runtime) || 0;
  }

  function save() {
    if (!video || !st.ready || !st.touched || st.failed) return;
    var d = duration();
    var t = video.ended ? d : video.currentTime;
    if (!(d > 0) || !isFinite(t) || t < 0) return;
    /* Still waiting to land on the saved spot: never write "back at the start" over it. */
    if (!st.firstPlayDone && st.resumeTarget !== null && t < st.resumeTarget - 1.5) return;
    var done = video.ended || t / d >= DONE_AT;
    if (done) st.seen = true;
    C.setPos(movie.id, { t: Math.min(t, d), d: d, done: done, seen: st.seen });
    st.lastSaveAt = Date.now();
  }

  function applyResume() {
    if (st.resumeTarget === null) return;
    if (Math.abs(video.currentTime - st.resumeTarget) <= 1.5) return;
    if (st.resumeTries >= 3) { st.resumeTarget = null; return; }
    st.resumeTries++;
    st.internalSeek++;
    st.internalTarget = st.resumeTarget;
    try {
      video.currentTime = st.resumeTarget;
    } catch (e) {
      st.internalSeek--;
    }
  }

  function onMeta() {
    var d = duration();
    var target = null;
    var fromStorage = false;

    st.failed = false;
    errorEl.hidden = true;

    if (st.recoverAt !== null) {
      target = st.recoverAt;
      st.recoverAt = null;
    } else if (!st.metaOnce) {
      var saved = C.getPos(movie.id);
      /* "More than a minute in", and anything "Keep watching" or a Continue button offers,
         even inside the first minute of a short film or an episode. */
      if (saved && !saved.done && d > 0 && saved.t / d < DONE_AT &&
          (saved.t > Math.min(60, d * 0.05) || C.progress(movie).active)) {
        target = saved.t;
        fromStorage = true;
      }
    }
    st.metaOnce = true;
    st.resumeTarget = null;
    st.resumeTries = 0;
    if (target !== null && target > 1) {
      st.resumeTarget = Math.min(target, Math.max(0, d - 3));
      applyResume();
      if (fromStorage) showToast('Resumed at ' + C.fmtClock(st.resumeTarget));
    }
    st.lastTime = st.resumeTarget !== null ? st.resumeTarget : 0;
    st.ready = true;
    if (video.paused) hideWarming();

    applySubsPref();
    setTimeout(function () { st.subsWatch = true; }, 800);
  }

  /* The visitor scrubbing somewhere else always beats our attempt to resume. */
  function onSeeking() {
    var t = video.currentTime;
    if (st.ready && !st.failed && isFinite(t)) st.lastTime = t; /* where we are heading, even if it never arrives */
    /* A seek to anywhere but our own target is the visitor's (ours may have been dropped without a word). */
    if (st.internalSeek > 0 && isFinite(t) && t > 1.5 && Math.abs(t - st.internalTarget) > 1.5) st.internalSeek = 0;
    if (st.resumeTarget === null) return;
    if (t > 1.5 && Math.abs(t - st.resumeTarget) > 1.5) {
      st.resumeTarget = null;
      st.internalSeek = 0;
    }
  }

  /* The spot to come back to after a failure or a long stall. */
  function whereWeWere() {
    if (!st.metaOnce) return null; /* never got going: the saved position (if any) still applies */
    var t = video.currentTime;
    return isFinite(t) && t > 0 ? t : st.lastTime;
  }

  function onCanPlay() {
    /* iOS sometimes drops a seek made right at loadedmetadata; quietly try again. */
    if (!st.firstPlayDone) applyResume();
  }

  function onPlay() {
    st.touched = true;
    st.playedOnce = true;
    setMediaSession();
  }

  function onPlaying() {
    hideWarming();
    if (!toastEl.hidden) armToast(TOAST_MS);
    if (!st.firstPlayDone) {
      st.firstPlayDone = true;
      if (st.resumeTarget !== null && st.resumeTarget > 1.5 && video.currentTime < 1.5) applyResume();
      st.resumeTarget = null;
    }
  }

  function onPause() {
    hideWarming();
    save();
  }

  function onSeeked() {
    if (st.internalSeek > 0) {
      st.internalSeek--;
      return;
    }
    /* the visitor scrubbed */
    st.resumeTarget = null;
    st.touched = true;
    hideToast();
    save();
    if (st.upNextShown && !video.ended) {
      var d = duration();
      /* back into the film (or a replay from the player's own button): put "Up next" away */
      if (d > 0 && video.currentTime / d < DONE_AT) hideUpNext();
    }
    checkDone();
  }

  function onTimeUpdate() {
    if (!st.ready || st.failed) return;
    var t = video.currentTime;
    if (isFinite(t)) st.lastTime = t;
    if (!warmingEl.hidden && !video.paused && video.readyState >= 3) hideWarming();
    if (!video.paused && !video.seeking && Date.now() - st.lastSaveAt >= SAVE_EVERY_MS) save();
    checkDone();
  }

  function checkDone() {
    if (st.upNextShown || !st.ready || st.failed || !st.touched) return;
    var d = duration();
    if (d > 0 && video.currentTime / d >= DONE_AT) {
      save();
      showUpNext(false);
    }
  }

  function onEnded() {
    st.touched = true;
    hideWarming();
    save();
    showUpNext(true);
  }

  /* ---------- slow network and errors ---------- */

  function onWaiting() {
    if (warmTimer || st.failed || !warmingEl.hidden) return;
    warmTimer = setTimeout(function () {
      warmTimer = 0;
      if (st.failed || video.paused || video.ended || video.readyState >= 3) return;
      showWarming(true);
    }, WARMING_DELAY_MS);
  }

  function showWarming(offerRetryLater) {
    clearTimeout(slowTimer);
    slowTimer = 0;
    warmingEl.classList.remove('warming--slow');
    if (warmingRetry) warmingRetry.hidden = true;
    if (warmingText) warmingText.textContent = WARMING_TEXT;
    warmingEl.hidden = false;
    announce(WARMING_TEXT);
    if (!offerRetryLater || !warmingRetry) return;
    slowTimer = setTimeout(function () {
      slowTimer = 0;
      if (warmingEl.hidden || st.failed) return;
      if (warmingText) warmingText.textContent = 'Still warming up...';
      warmingRetry.hidden = false;
      warmingEl.classList.add('warming--slow');
      announce('Still warming up. You can try again.');
    }, SLOW_AFTER_MS);
  }

  function hideWarming() {
    clearTimeout(warmTimer);
    clearTimeout(slowTimer);
    warmTimer = 0;
    slowTimer = 0;
    warmingEl.hidden = true;
  }

  /* A long stall without an error: start the stream afresh from the same spot. */
  function retryAfterStall() {
    st.recoverAt = whereWeWere();
    st.resumePlay = !video.paused && !video.ended; /* keep playing only if the visitor was playing */
    retryPlayback();
  }

  function onError() {
    if (st.failed) return;
    st.failed = true;
    st.resumePlay = st.playedOnce && !video.paused && !video.ended;
    st.recoverAt = whereWeWere();
    hideWarming();
    hideToast();
    errorEl.hidden = false;
    announce('The projector jammed. We couldn\u2019t play this ' + (movie.show ? 'episode' : 'film') + '.');
  }

  function retryPlayback() {
    var wantPlay = st.resumePlay;
    errorEl.hidden = true;
    st.failed = false;
    st.ready = false;
    st.internalSeek = 0;
    st.firstPlayDone = false;
    st.subsWatch = false;
    hideWarming();
    showWarming(true);
    announce('Trying again...');
    try { video.load(); } catch (e) { /* the error event will bring the message back */ }
    if (wantPlay) safePlay(); /* allowed: we are inside the visitor's tap on "Try again" */
  }

  function safePlay() {
    try {
      var p = video.play();
      if (p && typeof p.catch === 'function') p.catch(function () { /* the browser said no; controls still work */ });
    } catch (e) { /* ignore */ }
  }

  /* ---------- the resume toast ---------- */

  /* The toast stays while the film sits paused at the resume point (so "Start over" is still
     there when the visitor looks up), then leaves a few seconds after playback begins. */
  function showToast(message) {
    toastText.textContent = message;
    toastEl.hidden = false;
    announce(message);
    clearTimeout(toastTimer);
    if (video && !video.paused) armToast(TOAST_MS);
  }

  function armToast(ms) {
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, ms);
  }

  function hideToast() {
    clearTimeout(toastTimer);
    toastEl.hidden = true;
  }

  function startOver() {
    hideToast();
    if (!video) return;
    st.resumeTarget = null;
    st.internalSeek = 0;
    st.touched = true;
    try { video.currentTime = 0; } catch (e) { /* ignore */ }
    st.lastTime = 0;
    save();
    announce('Starting from the beginning');
  }

  /* ---------- captions ---------- */

  function subTracks() {
    var out = [];
    if (!video || !video.textTracks) return out;
    for (var i = 0; i < video.textTracks.length; i++) {
      var kind = video.textTracks[i].kind;
      if (kind === 'subtitles' || kind === 'captions') out.push(video.textTracks[i]);
    }
    return out;
  }

  function showingTrack() {
    var tracks = subTracks();
    for (var i = 0; i < tracks.length; i++) if (tracks[i].mode === 'showing') return tracks[i];
    return null;
  }

  function preferredTrack() {
    var tracks = subTracks();
    if (!tracks.length) return null;
    var wanted = [store.get(SUBS_LANG_KEY), navigator.language, 'en'];
    for (var w = 0; w < wanted.length; w++) {
      var lang = String(wanted[w] || '').toLowerCase();
      if (!lang) continue;
      for (var pass = 0; pass < 2; pass++) {
        for (var i = 0; i < tracks.length; i++) {
          var have = String(tracks[i].language || '').toLowerCase();
          if (pass === 0 ? have === lang : have.slice(0, 2) === lang.slice(0, 2)) return tracks[i];
        }
      }
    }
    return tracks[0];
  }

  function syncCaptionsButton() {
    if (ccButton) ccButton.setAttribute('aria-pressed', showingTrack() ? 'true' : 'false');
  }

  function setCaptions(on, remember) {
    var chosen = on ? preferredTrack() : null;
    subTracks().forEach(function (track) {
      var mode = track === chosen ? 'showing' : 'disabled';
      if (track.mode !== mode) track.mode = mode;
    });
    if (remember) rememberCaptions(chosen);
    syncCaptionsButton();
  }

  function rememberCaptions(track) {
    store.set(SUBS_KEY, track ? '1' : '0');
    if (track && track.language) store.set(SUBS_LANG_KEY, track.language);
  }

  function applySubsPref() {
    if (!movie.subtitles.length) return;
    setCaptions(store.get(SUBS_KEY) === '1', false);
  }

  function toggleCaptions() {
    if (!video || !movie.subtitles.length) return;
    var on = !showingTrack();
    setCaptions(on, true);
    announce(on ? 'Captions on' : 'Captions off');
  }

  /* The visitor may also use the player's own captions menu: remember that choice too. */
  function onTrackChange() {
    syncCaptionsButton();
    if (st.subsWatch) rememberCaptions(showingTrack());
  }

  /* ---------- fullscreen ---------- */

  function toggleFullscreen() {
    try {
      var current = document.fullscreenElement || document.webkitFullscreenElement;
      if (current) {
        if (document.exitFullscreen) {
          var gone = document.exitFullscreen();
          if (gone && typeof gone.catch === 'function') gone.catch(function () { /* already out */ });
        } else if (document.webkitExitFullscreen) {
          document.webkitExitFullscreen();
        }
        return;
      }
      if (video.webkitDisplayingFullscreen && video.webkitExitFullscreen) {
        video.webkitExitFullscreen();
        return;
      }
      if (video.requestFullscreen) {
        var p = video.requestFullscreen();
        if (p && typeof p.catch === 'function') p.catch(function () { /* not allowed right now */ });
      } else if (video.webkitRequestFullscreen) {
        video.webkitRequestFullscreen();
      } else if (video.webkitEnterFullscreen) {
        video.webkitEnterFullscreen();
      }
    } catch (e) { /* ignore */ }
  }

  function leaveFullscreen() {
    try {
      if (document.fullscreenElement && document.exitFullscreen) {
        var p = document.exitFullscreen();
        if (p && typeof p.catch === 'function') p.catch(function () { /* ignore */ });
      } else if (document.webkitFullscreenElement && document.webkitExitFullscreen) {
        document.webkitExitFullscreen();
      } else if (video.webkitDisplayingFullscreen && video.webkitExitFullscreen) {
        video.webkitExitFullscreen();
      }
    } catch (e) { /* ignore */ }
  }

  /* ---------- keyboard shortcuts (desktop) ---------- */

  function togglePlay() {
    if (video.paused || video.ended) safePlay();
    else video.pause();
  }

  function seekBy(delta) {
    if (!st.ready) return;
    var d = duration();
    var t = video.currentTime + delta;
    if (d > 0) t = Math.min(t, d);
    try { video.currentTime = Math.max(0, t); } catch (e) { /* ignore */ }
  }

  function onKeyDown(event) {
    if (!video || st.failed || event.defaultPrevented) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    var target = event.target;
    var inside = function (selector) {
      return !!(target && target.closest && target.closest(selector));
    };
    if (inside('input, textarea, select, [contenteditable]')) return;

    var key = event.key || '';
    if (target === video) {
      /* Focus is on the picture (the visitor clicked it): the player's own controls handle Space,
         Enter and the arrow keys there. Only the letter keys, which no browser's player uses, are ours. */
      if (!/^[kfmc]$/i.test(key)) return;
    }
    if (key === ' ' || key === 'Spacebar') {
      if (inside('button, a[href], summary, [role="button"]')) return; /* Space belongs to that control */
      event.preventDefault();
      if (!event.repeat) togglePlay();
      return;
    }
    switch (key.toLowerCase()) {
      case 'k': if (!event.repeat) togglePlay(); break;
      case 'arrowleft': event.preventDefault(); seekBy(-SKIP_SECONDS); break;
      case 'arrowright': event.preventDefault(); seekBy(SKIP_SECONDS); break;
      case 'f': if (!event.repeat) toggleFullscreen(); break;
      case 'm': if (!event.repeat) video.muted = !video.muted; break;
      case 'c': if (!event.repeat) toggleCaptions(); break;
      default: break;
    }
  }

  /* ---------- media session (lock screen, headphones, car displays) ---------- */

  function imageType(path) {
    var ext = (/\.([a-z0-9]+)$/i.exec(path) || [])[1];
    ext = ext ? ext.toLowerCase() : '';
    if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
    if (ext === 'png') return 'image/png';
    if (ext === 'webp') return 'image/webp';
    return '';
  }

  function setMediaSession() {
    try {
      if (!('mediaSession' in navigator) || typeof window.MediaMetadata !== 'function') return;
      var artwork = [];
      if (movie.poster) {
        var art = { src: C.mediaUrl(movie.poster), sizes: '400x600' };
        var type = imageType(movie.poster);
        if (type) art.type = type;
        artwork.push(art);
      }
      navigator.mediaSession.metadata = new window.MediaMetadata({
        title: movie.show ? C.episodeCode(movie) + ' \u00b7 ' + movie.title : movie.title,
        artist: movie.show ? movie.show.title : 'North Pole Lodge',
        album: movie.show ? 'North Pole Lodge' : movie.year ? String(movie.year) : '',
        artwork: artwork
      });
      [['seekbackward', -1], ['seekforward', 1]].forEach(function (pair) {
        try {
          navigator.mediaSession.setActionHandler(pair[0], function (details) {
            seekBy(pair[1] * ((details && details.seekOffset) || SKIP_SECONDS));
          });
        } catch (e) { /* this action is not supported here */ }
      });
    } catch (e) { /* media session is a nicety, never a requirement */ }
  }

  /* ---------- building the page ---------- */

  function buildPlayer() {
    video = document.createElement('video');
    video.setAttribute('controls', '');
    video.setAttribute('playsinline', '');
    video.setAttribute('webkit-playsinline', '');
    video.setAttribute('preload', 'metadata');
    video.setAttribute('aria-label', movie.show ? movie.show.title + ', ' + C.episodeCode(movie) + ', ' + movie.title : movie.title);
    /* The wide backdrop is the still shown before play; with none, the poster is better than a black box. */
    var still = movie.backdrop || movie.poster;
    if (still) video.setAttribute('poster', C.mediaUrl(still));

    source = document.createElement('source');
    source.setAttribute('src', C.mediaUrl(movie.video));
    source.setAttribute('type', 'video/mp4');
    video.appendChild(source);

    movie.subtitles.forEach(function (sub) {
      var track = document.createElement('track');
      track.setAttribute('kind', 'subtitles');
      track.setAttribute('label', sub.label);
      track.setAttribute('srclang', sub.lang || 'und');
      track.setAttribute('src', C.mediaUrl(sub.src));
      video.appendChild(track);
    });
    video.appendChild(document.createTextNode('Your browser cannot play this video.'));

    video.addEventListener('loadedmetadata', onMeta);
    video.addEventListener('canplay', onCanPlay);
    video.addEventListener('play', onPlay);
    video.addEventListener('playing', onPlaying);
    video.addEventListener('pause', onPause);
    video.addEventListener('seeking', onSeeking);
    video.addEventListener('seeked', onSeeked);
    video.addEventListener('timeupdate', onTimeUpdate);
    video.addEventListener('ended', onEnded);
    video.addEventListener('waiting', onWaiting);
    video.addEventListener('stalled', onWaiting);
    video.addEventListener('error', onError);
    source.addEventListener('error', onError);
    try {
      if (video.textTracks && video.textTracks.addEventListener) {
        video.textTracks.addEventListener('change', onTrackChange);
      }
    } catch (e) { /* captions still work from the player's own menu */ }

    if (loadingEl) loadingEl.hidden = true;
    playerEl.insertBefore(video, playerEl.firstChild);
    applySubsPref();
  }

  function renderInfo() {
    infoEl.textContent = '';
    if (movie.show) {
      /* An episode: the show's name leads back to its page, then "S1 E5 \u00b7 Episode title". */
      infoEl.appendChild(el('p', { class: 'info__show' }, [
        el('a', { class: 'info__show-link', href: C.showUrl(movie.show.id) }, [
          el('span', { class: 'btn__icon', html: BACK_ICON }),
          el('span', { class: 'sr-only', text: 'Back to ' }),
          movie.show.title
        ])
      ]));
      infoEl.appendChild(el('h1', { class: 'display info__title', text: C.episodeCode(movie) + ' \u00b7 ' + movie.title }));
    } else {
      infoEl.appendChild(el('h1', { class: 'display info__title', text: movie.title }));
    }

    var row = el('div', { class: 'info__row' });
    var meta = C.metaBits(movie, true);
    if (meta.length) row.appendChild(el('p', { class: 'info__meta' }, meta));
    if (movie.subtitles.length) {
      ccButton = el('button', { type: 'button', class: 'toggle-chip info__cc', 'aria-pressed': 'false' }, [
        el('span', { class: 'toggle-chip__switch', 'aria-hidden': 'true' }),
        el('span', { class: 'toggle-chip__label', text: 'Captions' })
      ]);
      ccButton.addEventListener('click', toggleCaptions);
      row.appendChild(ccButton);
    }
    if (row.childNodes.length) infoEl.appendChild(row);

    if (movie.tagline) infoEl.appendChild(el('p', { class: 'info__tagline', text: movie.tagline }));
    if (movie.summary) infoEl.appendChild(el('p', { class: 'info__summary', text: movie.summary }));

    infoEl.appendChild(el('p', {
      class: 'info__keys muted',
      html: '<span class="info__keys-label">Keyboard</span> ' +
        '<span><kbd>Space</kbd> play or pause</span> ' +
        '<span><kbd>\u2190</kbd> <kbd>\u2192</kbd> skip 10 seconds</span> ' +
        '<span><kbd>F</kbd> full screen</span> ' +
        '<span><kbd>M</kbd> mute</span>' +
        (movie.subtitles.length ? ' <span><kbd>C</kbd> captions</span>' : '')
    }));
    infoEl.hidden = false;
  }

  /* Every other film, minus the grown-up ones while Family only is on. */
  function others() {
    var famOnly = C.familyOnly();
    return movies.filter(function (m) {
      return m.id !== movie.id && (!famOnly || !m.grownups);
    });
  }

  function sameShelfFirst(a, b) {
    return (a.shelf === movie.shelf ? 0 : 1) - (b.shelf === movie.shelf ? 0 : 1);
  }

  /* Under something for everyone, the films for everyone come first. */
  function familyFirst(a, b) {
    return movie.grownups ? 0 : (a.grownups ? 1 : 0) - (b.grownups ? 1 : 0);
  }

  /* An episode sits on no film shelf, so the films under it keep the library's shelf order. */
  function shelfPlace(a, b) {
    return movie.show ? (shelfOrder[a.shelf] || 0) - (shelfOrder[b.shelf] || 0) : 0;
  }

  function renderMore() {
    var pool = others().sort(function (a, b) {
      return sameShelfFirst(a, b) || familyFirst(a, b) || shelfPlace(a, b) || C.byTitle(a, b);
    }).slice(0, 12);
    moreEl.textContent = '';
    if (!pool.length) { moreEl.hidden = true; return; }
    var grid = el('ul', { class: 'grid', role: 'list' });
    pool.forEach(function (m) { grid.appendChild(C.filmCard(m)); });
    moreEl.appendChild(el('div', { class: 'shelf__head' }, [
      el('h2', { class: 'display shelf__title', id: 'more-title', text: 'More from the Lodge' })
    ]));
    moreEl.appendChild(grid);
    moreEl.hidden = false;
  }

  /* ---------- up next ---------- */

  function upNextPicks() {
    var pool = others();
    /* After a family film, suggest family films (when there are any). */
    if (!movie.grownups) {
      var family = pool.filter(function (m) { return !m.grownups; });
      if (family.length) pool = family;
    }
    var watched = {};
    pool.forEach(function (m) { watched[m.id] = C.progress(m).finished ? 1 : 0; });
    return pool.sort(function (a, b) {
      return sameShelfFirst(a, b) || watched[a.id] - watched[b.id] || C.byTitle(a, b);
    }).slice(0, 3);
  }

  /* The episode after this one: the next in the season, or the first of the next season. */
  function nextEpisode() {
    var list = movie.show.episodes;
    for (var i = 0; i < list.length; i++) {
      if (list[i] === movie) return list[i + 1] || null;
    }
    return null;
  }

  function againButton() {
    var again = el('button', { type: 'button', class: 'btn btn--ghost upnext__again' }, [
      el('span', { class: 'btn__icon', html: C.icon.again }),
      'Watch again'
    ]);
    again.addEventListener('click', watchAgain);
    return again;
  }

  /* After an episode: the next one with a button of its own, or the way back after the last.
     It is a plain link: the next episode waits for the visitor to press play, like everything here. */
  function renderUpNextEpisode() {
    var next = nextEpisode();
    var show = movie.show;
    var panel = el('div', { class: 'upnext__panel' }, [
      el('h2', { class: 'display shelf__title', id: 'upnext-title', text: 'Up next' }),
      el('p', {
        class: 'muted upnext__note',
        text: next ? 'That\u2019s a wrap. Ready for ' + C.episodeCode(next) + '?' : 'That was the last episode on the shelf.'
      })
    ]);
    var actions = [];
    if (next) {
      panel.appendChild(el('ul', { class: 'episodes__list', role: 'list' }, [C.episodeRow(next)]));
      actions.push(el('a', { class: 'btn btn--lg upnext__play', href: C.watchUrl(next.id) }, [
        el('span', { class: 'btn__icon', html: C.icon.play }),
        'Play next episode'
      ]));
    }
    actions.push(againButton());
    actions.push(el('a', { class: 'btn btn--ghost', href: C.showUrl(show.id), text: next ? 'All episodes' : 'Back to ' + show.title }));
    if (!next) actions.push(el('a', { class: 'btn btn--ghost', href: 'index.html', text: 'Back to the Cinema' }));
    panel.appendChild(el('div', { class: 'upnext__actions' }, actions));
    upnextEl.textContent = '';
    upnextEl.appendChild(panel);
  }

  function renderUpNext() {
    if (movie.show) { renderUpNextEpisode(); return; }
    var picks = upNextPicks();
    var panel = el('div', { class: 'upnext__panel' }, [
      el('h2', { class: 'display shelf__title', id: 'upnext-title', text: 'Up next' }),
      el('p', { class: 'muted upnext__note', text: picks.length ? 'That\u2019s a wrap. Fancy another?' : 'That was the last reel on the shelf.' })
    ]);
    if (picks.length) {
      var list = el('ul', { class: 'tickets', role: 'list' });
      picks.forEach(function (m) {
        var sub = C.metaBits(m, false);
        list.appendChild(C.ticketCard(m, { sub: sub.length ? sub : null }));
      });
      panel.appendChild(list);
    }
    panel.appendChild(el('div', { class: 'upnext__actions' }, [
      againButton(),
      el('a', { class: 'btn btn--ghost', href: 'index.html', text: 'Back to the Cinema' })
    ]));
    upnextEl.textContent = '';
    upnextEl.appendChild(panel);
  }

  function showUpNext(filmEnded) {
    if (!st.upNextShown) {
      st.upNextShown = true;
      renderUpNext();
      upnextEl.hidden = false;
    }
    if (!filmEnded) return;
    leaveFullscreen();
    announce(movie.show ? 'The episode has ended. Up next is below the player.' : 'The film has ended. Up next picks are below the player.');
    setTimeout(function () {
      try {
        /* Bring the picks into view, but only for someone who was watching the picture
           (not for someone already browsing further down the page). */
        var rect = upnextEl.getBoundingClientRect();
        var viewH = window.innerHeight || document.documentElement.clientHeight;
        var watching = playerEl.getBoundingClientRect().bottom > 0;
        if (watching && rect.top >= 0 && rect.bottom > viewH) {
          upnextEl.scrollIntoView({ block: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
        }
      } catch (e) { /* ignore */ }
    }, 350);
  }

  function hideUpNext() {
    upnextEl.hidden = true;
    st.upNextShown = false;
  }

  function watchAgain() {
    hideUpNext();
    st.resumeTarget = null;
    st.internalSeek = 0;
    st.touched = true;
    try { video.currentTime = 0; } catch (e) { /* ignore */ }
    safePlay(); /* inside the visitor's tap */
    try {
      playerEl.scrollIntoView({ block: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    } catch (e) { /* ignore */ }
  }

  /* ---------- start ---------- */

  /* An episode gets a second way back at the foot of the page: to its show. */
  function renderFoot() {
    if (!footEl) return;
    if (movie.show) {
      footEl.innerHTML = footHTML;
      var toShow = el('a', { class: 'watch__back', href: C.showUrl(movie.show.id) }, [
        el('span', { class: 'btn__icon', html: BACK_ICON }),
        'Back to ' + movie.show.title
      ]);
      footEl.insertBefore(toShow, footEl.firstChild);
      footEl.classList.add('watch__foot--pair');
    }
    footEl.hidden = false;
  }

  function start() {
    var saved = C.getPos(movie.id);
    st.seen = !!(saved && saved.seen);
    document.title = (movie.show ? movie.show.title + ' \u00b7 ' + C.episodeCode(movie) : movie.title) + ' - North Pole Lodge';
    if (movie.show && errorText) errorText.textContent = 'We couldn\u2019t play this episode. The Wi-Fi may be catching its breath.';
    renderInfo();
    buildPlayer();
    renderMore();
    renderFoot();
    setMediaSession();
  }

  function init(viaRetry) {
    var id = '';
    try {
      id = new URLSearchParams(window.location.search).get('id') || '';
    } catch (e) {
      var m = /[?&]id=([^&#]*)/.exec(window.location.search);
      if (m) { try { id = decodeURIComponent(m[1]); } catch (e2) { id = m[1]; } }
    }
    if (!id) { showNotFound(); return; }

    C.loadLibrary().then(function (lib) {
      movies = lib.movies;
      shelfOrder = {};
      lib.shelves.forEach(function (shelf, i) { shelfOrder[shelf.id] = i; });
      movie = lib.find(id); /* a film, or an episode of a show */
      if (!movie) { showNotFound(); return; }
      /* Family only tidies the suggestions; a film or episode opened by its link always plays. */
      C.watchFamilyOnly(function () {
        renderMore();
        if (st.upNextShown && !movie.show) renderUpNext();
      });
      start();
    }).catch(function () {
      if (video) return; /* the film is already on screen; leave it be */
      showLoadError(viaRetry === true);
    });
  }

  /* ---------- page-level events ---------- */

  toastRestart.addEventListener('click', startOver);
  toastEl.addEventListener('mouseenter', function () { clearTimeout(toastTimer); });
  toastEl.addEventListener('mouseleave', function () { if (video && !video.paused) armToast(3000); });
  toastEl.addEventListener('focusin', function () { clearTimeout(toastTimer); });
  toastEl.addEventListener('focusout', function () { if (video && !video.paused) armToast(3000); });
  retryBtn.addEventListener('click', retryPlayback);
  if (warmingRetry) warmingRetry.addEventListener('click', retryAfterStall);
  document.addEventListener('keydown', onKeyDown);

  /* pagehide (not beforeunload) is the one iOS reliably fires. */
  window.addEventListener('pagehide', save);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') save();
  });

  init(false);
})();
