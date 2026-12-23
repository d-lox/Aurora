/* Aurora — app.js
   State, view routing, Now Playing, gestures, sheets, import, ambient lighting. */
(function () {
  'use strict';

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function fmtTime(sec) {
    if (!isFinite(sec) || sec < 0) sec = 0;
    sec = Math.round(sec);
    var h = Math.floor(sec / 3600);
    var m = Math.floor((sec % 3600) / 60);
    var s = sec % 60;
    var ss = String(s).padStart(2, '0');
    if (h > 0) return h + ':' + String(m).padStart(2, '0') + ':' + ss;
    return m + ':' + ss;
  }

  function fmtSize(bytes) {
    if (!bytes) return '—';
    if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  }

  var ICONS = {
    heart: '<svg class="fav-heart" viewBox="0 0 24 24" fill="currentColor"><path d="M19.5 12.6 12 20l-7.5-7.4A5 5 0 1 1 12 6.2a5 5 0 1 1 7.5 6.4Z"/></svg>',
    note: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V6l10-2v12"/><circle cx="6" cy="18" r="3"/><circle cx="16" cy="16" r="3"/></svg>',
    more: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>',
    check: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>'
  };

  var VIZ_MODES_INFO = [
    { id: 'bars', name: 'Bars · Spectrum', desc: 'Mirrored Apple-style frequency bars with peak hold' },
    { id: 'wave', name: 'Wave · Ribbon', desc: 'Glowing flowing waveform ribbons' },
    { id: 'aurora', name: 'Aurora Mesh', desc: 'Northern-lights waves tinted by your artwork' },
    { id: 'orb', name: 'Orb · Pulse', desc: 'Minimal radial ring around the album art' },
    { id: 'off', name: 'Off · Pure Minimal', desc: 'Just artwork and ambient mesh lighting' }
  ];

  /* ---------------- State ---------------- */
  var state = {
    tracks: [],
    playlists: [],
    queueIds: [],
    currentId: null,
    isPlaying: false,
    shuffle: false,
    repeat: 'off', // off | all | one
    view: 'home',
    libraryTab: 'recent',
    libraryDetail: null, // { title, sub, trackIds }
    searchQuery: '',
    searchFormat: 'all',
    lyricsOpen: false,
    vizMode: 'bars',
    beatGlow: true,
    crossfade: false,
    gapless: true,
    scrubbing: false,
    scrubRatio: 0,
    trackSheetId: null,
    _loadedId: null,
    _objectUrl: null,
    _preloadUrl: null,
    _faded: false,
    _confirmCb: null,
    _lastSecond: -1
  };

  var prefs = {};
  try { prefs = JSON.parse(localStorage.getItem('aurora-prefs') || '{}'); } catch (e) { prefs = {}; }
  state.vizMode = prefs.vizMode || 'bars';
  state.beatGlow = prefs.beatGlow !== false;
  state.crossfade = !!prefs.crossfade;
  state.gapless = prefs.gapless !== false;
  state.shuffle = !!prefs.shuffle;
  state.repeat = prefs.repeat || 'off';

  function savePrefs() {
    try {
      localStorage.setItem('aurora-prefs', JSON.stringify({
        vizMode: state.vizMode, beatGlow: state.beatGlow,
        crossfade: state.crossfade, gapless: state.gapless,
        shuffle: state.shuffle, repeat: state.repeat
      }));
    } catch (e) {}
  }

  /* ---------------- DOM refs ---------------- */
  var audioEl = $('#audioEl');
  var preloadEl = $('#preloadEl');
  var engine = new window.AuroraAudioEngine(audioEl);
  var vizStrip = new window.AuroraVisualizer($('#vizCanvas'), engine);
  var vizOrb = new window.AuroraVisualizer($('#vizCanvasOrb'), engine);
  var lyricsView = new window.AuroraLyrics.LyricsView($('#lyricsScroll'), function (t) {
    if (isFinite(t)) { audioEl.currentTime = t; if (!state.isPlaying) togglePlay(); }
  });

  vizStrip.setPalette(state.tracks[0] && state.tracks[0].palette);
  vizOrb.setPalette(state.tracks[0] && state.tracks[0].palette);

  /* ---------------- Toast ---------------- */
  var toastTimer = null;
  function toast(msg, ms) {
    var el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, ms || 2400);
  }

  /* ---------------- Helpers ---------------- */
  function trackById(id) {
    for (var i = 0; i < state.tracks.length; i++) if (state.tracks[i].id === id) return state.tracks[i];
    return null;
  }
  function currentTrack() { return state.currentId ? trackById(state.currentId) : null; }
  function allIds() { return state.tracks.map(function (t) { return t.id; }); }

  function artFallbackStyle(track) {
    var p = (track && track.palette) || ['#7c5cff', '#00d4ff', '#ff5c8a'];
    return 'background: linear-gradient(140deg,' + p[0] + ',' + p[1] + ' 55%,' + p[2] + ');';
  }
  function artHTML(track, cls) {
    if (track && track.artDataUrl) return '<img src="' + track.artDataUrl + '" alt="">';
    return '<div class="art-fallback" style="' + artFallbackStyle(track) + '">' + ICONS.note + '</div>';
  }

  function isLossless(track) {
    if (!track) return false;
    if (track.format === 'FLAC' || track.format === 'ALAC' || track.format === 'WAV' || track.format === 'AIFF') return true;
    if (track.format === 'M4A' && track.bits >= 16) return true;
    return false;
  }

  function qualityBadgeText(track) {
    return window.AuroraLibrary.formatBadge(track);
  }

  function applyPalette(track) {
    var p = (track && track.palette && track.palette.length ? track.palette : ['#7c5cff', '#00d4ff', '#ff5c8a']);
    var root = document.documentElement.style;
    root.setProperty('--a1', p[0] || '#7c5cff');
    root.setProperty('--a2', p[1] || '#00d4ff');
    root.setProperty('--a3', p[2] || '#ff5c8a');
    vizStrip.setPalette(p);
    vizOrb.setPalette(p);
  }

  /* ---------------- Row / card builders ---------------- */
  function buildRow(track, queueIds) {
    var row = document.createElement('div');
    row.className = 'track-row' + (track.id === state.currentId ? ' playing' : '');
    row.dataset.trackId = track.id;
    var badge = qualityBadgeText(track);
    var fav = track.favorite ? ICONS.heart : '';
    row.innerHTML =
      '<div class="row-art">' + artHTML(track) +
        (track.id === state.currentId && state.isPlaying
          ? '<div class="row-playing-eq"><div class="eq-bars"><span></span><span></span><span></span></div></div>' : '') +
      '</div>' +
      '<div class="row-meta">' +
        '<div class="track-title">' + escapeHtml(track.title) + '</div>' +
        '<div class="track-sub">' + escapeHtml(track.artist) + (track.album && track.album !== 'Unknown Album' ? ' · ' + escapeHtml(track.album) : '') + '</div>' +
        '<div class="row-badges"><span class="fmt-badge' + (isLossless(track) ? ' lossless' : '') + '">' + escapeHtml(badge) + '</span></div>' +
      '</div>' + fav +
      (track.duration ? '<span class="row-dur">' + fmtTime(track.duration) + '</span>' : '') +
      '<button class="row-more" aria-label="More options">' + ICONS.more + '</button>';

    row.addEventListener('click', function () {
      playTrack(track.id, queueIds && queueIds.length ? queueIds : allIds());
      openNowPlaying();
    });
    var more = row.querySelector('.row-more');
    more.addEventListener('click', function (ev) {
      ev.stopPropagation();
      openTrackSheet(track.id);
    });
    return row;
  }

  function renderList(container, tracks, queueIds) {
    container.innerHTML = '';
    var q = queueIds || tracks.map(function (t) { return t.id; });
    tracks.forEach(function (t) { container.appendChild(buildRow(t, q)); });
  }

  function emptyStateHTML(title, sub) {
    return '<div class="empty-state"><div class="empty-icon">' + ICONS.note + '</div>' +
      '<h3>' + escapeHtml(title) + '</h3><p>' + escapeHtml(sub) + '</p></div>';
  }

  /* ---------------- Views ---------------- */
  function switchView(name) {
    state.view = name;
    $$('.view').forEach(function (v) { v.classList.toggle('active', v.dataset.view === name); });
    $$('.nav-btn').forEach(function (b) { b.classList.toggle('active', b.dataset.nav === name); });
    var el = $('#view-' + name);
    if (el) el.scrollTop = 0;
    if (name === 'library') renderLibrary();
    if (name === 'search') renderSearch();
    if (name === 'home') renderHome();
  }

  function renderHome() {
    var hour = new Date().getHours();
    $('#greeting').textContent = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
    $('#greetingSub').textContent = state.tracks.length
      ? state.tracks.length + ' song' + (state.tracks.length === 1 ? '' : 's') + ' in your library, in high fidelity.'
      : 'Your library, in high fidelity.';

    var played = state.tracks.filter(function (t) { return t.lastPlayedAt; })
      .sort(function (a, b) { return b.lastPlayedAt - a.lastPlayedAt; });
    var recent = (played.length ? played : state.tracks.slice().sort(function (a, b) { return (b.addedAt || 0) - (a.addedAt || 0); })).slice(0, 12);
    $('#recentCount').textContent = recent.length ? recent.length + '' : '';
    $('#recentSection').style.display = recent.length ? '' : 'none';
    var rail = $('#recentRail');
    rail.innerHTML = '';
    recent.forEach(function (t) {
      var card = document.createElement('button');
      card.className = 'rail-card';
      card.innerHTML = '<div class="rail-art">' + artHTML(t) + '</div>' +
        '<div class="rail-title">' + escapeHtml(t.title) + '</div>' +
        '<div class="rail-sub">' + escapeHtml(t.artist) + '</div>';
      card.addEventListener('click', function () { playTrack(t.id, recent.map(function (x) { return x.id; })); openNowPlaying(); });
      rail.appendChild(card);
    });

    var popular = state.tracks.slice().sort(function (a, b) { return (b.playCount || 0) - (a.playCount || 0); }).slice(0, 6);
    if (popular.length < 6) {
      state.tracks.forEach(function (t) { if (popular.indexOf(t) < 0 && popular.length < 6) popular.push(t); });
    }
    var grid = $('#quickGrid');
    grid.innerHTML = '';
    popular.forEach(function (t) {
      var card = document.createElement('button');
      card.className = 'quick-card glass';
      card.innerHTML = '<div class="quick-art">' + artHTML(t) + '</div><div style="min-width:0;"><div class="quick-title">' + escapeHtml(t.title) + '</div><div class="quick-sub">' + escapeHtml(t.artist) + '</div></div>';
      card.addEventListener('click', function () { playTrack(t.id, allIds()); openNowPlaying(); });
      grid.appendChild(card);
    });
    $('#quickSection').style.display = popular.length ? '' : 'none';

    $('#homeSongCount').textContent = state.tracks.length ? state.tracks.length + '' : '';
    var list = $('#homeTrackList');
    if (!state.tracks.length) {
      list.innerHTML = '';
      $('#homeEmpty').innerHTML = emptyStateHTML('No music yet', 'Import your MP3, FLAC, M4A, WAV or OGG files and they will live here — fully offline.');
    } else {
      $('#homeEmpty').innerHTML = '';
      renderList(list, state.tracks, allIds());
    }
  }

  function groupBy(tracks, keyFn) {
    var map = {};
    var order = [];
    tracks.forEach(function (t) {
      var k = keyFn(t);
      if (!map[k]) { map[k] = []; order.push(k); }
      map[k].push(t);
    });
    return { map: map, order: order };
  }

  function renderLibrary() {
    var content = $('#libraryContent');
    content.innerHTML = '';
    $$('#libraryTabs button').forEach(function (b) {
      b.classList.toggle('active', b.dataset.tab === state.libraryTab && !state.libraryDetail);
    });
    $('#librarySub').textContent = state.libraryDetail ? state.libraryDetail.title : 'Your collection';
    if (!state.tracks.length && state.libraryTab !== 'playlists') {
      content.innerHTML = emptyStateHTML('Library is empty', 'Import some music to get started.');
      return;
    }

    if (state.libraryDetail) {
      var back = document.createElement('button');
      back.className = 'btn-ghost';
      back.style.marginBottom = '14px';
      back.textContent = '← Back';
      back.addEventListener('click', function () { state.libraryDetail = null; renderLibrary(); });
      content.appendChild(back);
      var h = document.createElement('div');
      h.innerHTML = '<h2 class="section-title" style="margin-top:2px;">' + escapeHtml(state.libraryDetail.title) +
        ' <span class="count">' + state.libraryDetail.trackIds.length + ' songs</span></h2>';
      content.appendChild(h);
      var qids = state.libraryDetail.trackIds.slice();
      var listEl = document.createElement('div');
      listEl.className = 'track-list';
      qids.map(function (id) { return trackById(id); }).filter(Boolean)
        .forEach(function (t) { listEl.appendChild(buildRow(t, qids)); });
      content.appendChild(listEl);
      return;
    }

    var tab = state.libraryTab;

    if (tab === 'recent') {
      var played = state.tracks.filter(function (t) { return t.lastPlayedAt; })
        .sort(function (a, b) { return b.lastPlayedAt - a.lastPlayedAt; });
      var src = played.length ? played : state.tracks.slice().sort(function (a, b) { return (b.addedAt || 0) - (a.addedAt || 0); });
      if (!src.length) { content.innerHTML = emptyStateHTML('Nothing played yet', 'Songs you play will appear here, most recent first.'); return; }
      var l1 = document.createElement('div'); l1.className = 'track-list';
      renderList(l1, src, src.map(function (t) { return t.id; }));
      content.appendChild(l1);
    }

    else if (tab === 'songs') {
      var l2 = document.createElement('div'); l2.className = 'track-list';
      renderList(l2, state.tracks, allIds());
      content.appendChild(l2);
    }

    else if (tab === 'albums') {
      var g = groupBy(state.tracks, function (t) { return (t.album || 'Unknown Album') + '\n' + (t.artist || 'Unknown Artist'); });
      var grid = document.createElement('div'); grid.className = 'card-grid';
      g.order.forEach(function (k) {
        var albumTracks = g.map[k];
        var first = albumTracks[0];
        var card = document.createElement('button');
        card.className = 'grid-card';
        card.innerHTML = '<div class="grid-art">' + artHTML(first) + '</div>' +
          '<div class="grid-title">' + escapeHtml(first.album || 'Unknown Album') + '</div>' +
          '<div class="grid-sub">' + escapeHtml(first.artist) + ' · ' + albumTracks.length + ' song' + (albumTracks.length === 1 ? '' : 's') + '</div>';
        card.addEventListener('click', function () {
          playTrack(albumTracks[0].id, albumTracks.map(function (t) { return t.id; }));
          openNowPlaying();
        });
        grid.appendChild(card);
      });
      content.appendChild(grid);
    }

    else if (tab === 'artists') {
      var ga = groupBy(state.tracks, function (t) { return t.artist || 'Unknown Artist'; });
      var grid2 = document.createElement('div'); grid2.className = 'card-grid';
      ga.order.forEach(function (k) {
        var arr = ga.map[k];
        var card = document.createElement('button');
        card.className = 'grid-card';
        card.innerHTML = '<div class="grid-art round">' + artHTML(arr[0]) + '</div>' +
          '<div class="grid-title">' + escapeHtml(k) + '</div>' +
          '<div class="grid-sub">' + arr.length + ' song' + (arr.length === 1 ? '' : 's') + '</div>';
        card.addEventListener('click', function () {
          state.libraryDetail = { title: k, trackIds: arr.map(function (t) { return t.id; }) };
          renderLibrary();
        });
        grid2.appendChild(card);
      });
      content.appendChild(grid2);
    }

    else if (tab === 'playlists') {
      var createBtn = document.createElement('button');
      createBtn.className = 'btn-primary';
      createBtn.style.marginBottom = '16px';
      createBtn.textContent = '+ New Playlist';
      createBtn.addEventListener('click', createPlaylistFlow);
      content.appendChild(createBtn);
      if (!state.playlists.length) {
        content.insertAdjacentHTML('beforeend', emptyStateHTML('No playlists yet', 'Create one, then add songs from any track’s ••• menu.'));
        return;
      }
      state.playlists.forEach(function (pl) {
        var row = document.createElement('button');
        row.className = 'playlist-row';
        var cover = pl.trackIds.map(function (id) { return trackById(id); }).filter(Boolean)[0];
        row.innerHTML = '<div class="pl-art">' + (cover && cover.artDataUrl ? '<img src="' + cover.artDataUrl + '" style="width:100%;height:100%;object-fit:cover;" alt="">' : ICONS.note) + '</div>' +
          '<div style="flex:1;min-width:0;"><div class="track-title">' + escapeHtml(pl.name) + '</div><div class="track-sub">' +
          pl.trackIds.length + ' song' + (pl.trackIds.length === 1 ? '' : 's') + '</div></div>';
        row.addEventListener('click', function () {
          state.libraryDetail = { title: pl.name, trackIds: pl.trackIds.slice(), playlistId: pl.id };
          renderLibrary();
        });
        content.appendChild(row);
      });
    }

    else if (tab === 'folders') {
      var gf = groupBy(state.tracks, function (t) { return t.folder || 'Local Files'; });
      gf.order.forEach(function (k) {
        var arr = gf.map[k];
        var row = document.createElement('button');
        row.className = 'playlist-row folder-row';
        row.innerHTML = '<div class="pl-art"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"/></svg></div>' +
          '<div style="flex:1;min-width:0;"><div class="track-title">' + escapeHtml(k) + '</div><div class="track-sub">' +
          arr.length + ' song' + (arr.length === 1 ? '' : 's') + '</div></div>';
        row.addEventListener('click', function () {
          state.libraryDetail = { title: k, trackIds: arr.map(function (t) { return t.id; }) };
          renderLibrary();
        });
        content.appendChild(row);
      });
    }
  }

  async function createPlaylistFlow() {
    var name = null;
    try { name = window.prompt('Name your playlist:', 'My Playlist ' + (state.playlists.length + 1)); } catch (e) {}
    if (!name || !name.trim()) return;
    var pl = { id: 'pl_' + Date.now().toString(36), name: name.trim(), trackIds: [], createdAt: Date.now() };
    await window.AuroraLibrary.LocalProvider.savePlaylist(pl);
    state.playlists.push(pl);
    toast('Playlist “' + pl.name + '” created');
    renderLibrary();
  }

  function renderSearch() {
    var q = state.searchQuery.trim().toLowerCase();
    var fmt = state.searchFormat;
    var results = state.tracks.filter(function (t) {
      if (fmt === 'fav' && !t.favorite) return false;
      if (fmt !== 'all' && fmt !== 'fav') {
        var f = (t.format || '').toUpperCase();
        if (fmt === 'OGG' && !(f === 'OGG' || f === 'OPUS')) return false;
        else if (fmt !== 'OGG' && f !== fmt) return false;
      }
      if (!q) return true;
      var hay = ((t.title || '') + ' ' + (t.artist || '') + ' ' + (t.album || '') + ' ' + (t.format || '') + ' ' + (t.ext || '') + ' ' + (t.genre || '')).toLowerCase();
      return hay.indexOf(q) >= 0;
    });
    $('#searchResultsTitle').textContent = q || fmt !== 'all' ? 'Results' : 'All Songs';
    $('#searchCount').textContent = results.length ? results.length + '' : '';
    var box = $('#searchResults');
    if (!results.length) {
      box.innerHTML = '';
      $('#searchHint').innerHTML = emptyStateHTML(
        q ? 'No matches for “' + q + '”' : 'Nothing here',
        'Try a different spelling, or clear the format filter above.');
    } else {
      $('#searchHint').innerHTML = '';
      renderList(box, results, results.map(function (t) { return t.id; }));
    }
  }

  function renderAll() {
    renderHome();
    if (state.view === 'library') renderLibrary();
    if (state.view === 'search') renderSearch();
    renderLibraryStats();
  }

  function renderLibraryStats() {
    var el = $('#libraryStats');
    if (!el) return;
    var albums = {};
    state.tracks.forEach(function (t) { albums[(t.album || '') + '|' + (t.artist || '')] = 1; });
    var totalSec = state.tracks.reduce(function (s, t) { return s + (t.duration || 0); }, 0);
    var hrs = Math.floor(totalSec / 3600);
    var mins = Math.round((totalSec % 3600) / 60);
    var favs = state.tracks.filter(function (t) { return t.favorite; }).length;
    el.textContent = state.tracks.length + ' songs · ' + Object.keys(albums).length + ' albums · ' +
      (hrs ? hrs + 'h ' : '') + mins + 'm total · ' + favs + ' favorites · ' + state.playlists.length + ' playlists';
  }

  function refreshPlayingRows() {
    $$('.track-row').forEach(function (r) {
      var isCur = r.dataset.trackId === state.currentId;
      r.classList.toggle('playing', isCur);
      var eq = r.querySelector('.row-playing-eq');
      if (isCur && state.isPlaying && !eq) {
        var art = r.querySelector('.row-art');
        if (art) art.insertAdjacentHTML('beforeend', '<div class="row-playing-eq"><div class="eq-bars"><span></span><span></span><span></span></div></div>');
      } else if ((!state.isPlaying || !isCur) && eq) {
        eq.remove();
      }
    });
  }

  /* ---------------- Playback core ---------------- */
  function loadTrack(track, autoplay) {
    if (!track) return Promise.resolve(false);
    engine.ensureContext();
    state.currentId = track.id;
    state._loadedId = track.id;
    state._faded = false;
    state._lastSecond = -1;
    if (state._objectUrl) { try { URL.revokeObjectURL(state._objectUrl); } catch (e) {} state._objectUrl = null; }

    var url = null;
    if (track.streamUrl) url = track.streamUrl;
    else if (track.blob) url = URL.createObjectURL(track.blob);
    if (!url) { toast('No audio data for this track'); return Promise.resolve(false); }
    state._objectUrl = track.streamUrl ? null : url;
    audioEl.src = url;
    // Reset previous playback UI timers immediately
    audioEl.pause();
    updateNowPlayingUI(track);
    lyricsView.setLyrics(track);
    applyPalette(track);
    engine.updateMediaSession(track, track.artDataUrl || null, {
      onPlay: function () { togglePlay(true); },
      onPause: function () { togglePlay(false); },
      onNext: function () { nextTrack(true); },
      onPrev: function () { prevTrack(); }
    });
    engine.setPlaybackState(false);
    syncAudioInfo();
    refreshPlayingRows();
    if (state.gapless) preloadNext();

    if (autoplay) {
      var p = audioEl.play();
      if (p && p.catch) {
        return p.then(function () { return true; }).catch(function (err) {
          toast('Could not play — this format may not be supported in this browser/WebView');
          return false;
        });
      }
      return Promise.resolve(true);
    }
    return Promise.resolve(true);
  }

  function playTrack(id, queueIds) {
    var track = trackById(id);
    if (!track) return;
    if (queueIds && queueIds.length) state.queueIds = queueIds.slice();
    else if (state.queueIds.indexOf(id) < 0) state.queueIds = allIds();
    loadTrack(track, true).then(function (ok) {
      if (ok === false) return;
      track.playCount = (track.playCount || 0) + 1;
      track.lastPlayedAt = Date.now();
      window.AuroraLibrary.LocalProvider.upsert(track).catch(function () {});
    });
  }

  function togglePlay(forcePlay) {
    var track = currentTrack();
    if (!track) {
      if (state.tracks.length) { playTrack(state.tracks[0].id, allIds()); openNowPlaying(); }
      return;
    }
    if (state._loadedId !== track.id || !audioEl.src) {
      loadTrack(track, forcePlay !== false);
      return;
    }
    engine.ensureContext();
    if (forcePlay === true || (forcePlay !== false && audioEl.paused)) {
      var p = audioEl.play();
      if (p && p.catch) p.catch(function () { toast('Playback blocked — tap play again'); });
    } else {
      audioEl.pause();
    }
    syncAudioInfo();
  }

  function queueIndexOf(id) { return state.queueIds.indexOf(id); }

  function nextIndex(manual) {
    if (!state.queueIds.length) return -1;
    var cur = queueIndexOf(state.currentId);
    if (state.shuffle && state.queueIds.length > 1) {
      var pick;
      do { pick = Math.floor(Math.random() * state.queueIds.length); } while (pick === cur);
      return pick;
    }
    var nxt = cur + 1;
    if (nxt >= state.queueIds.length) {
      if (state.repeat === 'all' || manual) return 0;
      return -1;
    }
    return nxt;
  }

  function nextTrack(manual) {
    if (state.repeat === 'one' && !manual) {
      audioEl.currentTime = 0;
      var p = audioEl.play(); if (p && p.catch) p.catch(function () {});
      return;
    }
    var idx = nextIndex(!!manual);
    if (idx < 0) {
      audioEl.pause();
      audioEl.currentTime = 0;
      state.isPlaying = false;
      updatePlayIcons();
      toast('End of queue');
      return;
    }
    var id = state.queueIds[idx];
    var track = trackById(id);
    if (!track) return;
    state._faded = false;
    loadTrack(track, true);
    track.playCount = (track.playCount || 0) + 1;
    track.lastPlayedAt = Date.now();
    window.AuroraLibrary.LocalProvider.upsert(track).catch(function () {});
  }

  function prevTrack() {
    if (audioEl.currentTime > 3) { audioEl.currentTime = 0; return; }
    var cur = queueIndexOf(state.currentId);
    var idx = cur - 1;
    if (idx < 0) idx = state.queueIds.length - 1;
    if (idx < 0) return;
    var track = trackById(state.queueIds[idx]);
    if (track) loadTrack(track, true);
  }

  function preloadNext() {
    try {
      var idx = nextIndex(false);
      if (idx < 0) return;
      var t = trackById(state.queueIds[idx]);
      if (!t || !t.blob) return;
      if (state._preloadUrl) URL.revokeObjectURL(state._preloadUrl);
      state._preloadUrl = URL.createObjectURL(t.blob);
      preloadEl.src = state._preloadUrl;
    } catch (e) {}
  }

  function updatePlayIcons() {
    var playing = state.isPlaying;
    $('#npPlayIcon').classList.toggle('hidden', playing);
    $('#npPauseIcon').classList.toggle('hidden', !playing);
    $('#miniPlayIcon').classList.toggle('hidden', playing);
    $('#miniPauseIcon').classList.toggle('hidden', !playing);
    $('#nowPlaying').classList.toggle('playing', playing);
    vizStrip.setPlaying(playing);
    vizOrb.setPlaying(playing);
  }

  function updateNowPlayingUI(track) {
    if (!track) {
      $('#npTitle').textContent = 'Nothing playing';
      $('#npArtist').textContent = 'Pick a song to begin';
      $('#npAlbumLine').textContent = '';
      $('#npAlbumTop').textContent = '—';
      $('#npQualityText').textContent = '—';
      $('#npFormatBadge').textContent = '—';
      $('#npArt').innerHTML = '<div class="art-fallback" style="' + artFallbackStyle(null) + '">' + ICONS.note + '</div>';
      $('#miniPlayer').classList.remove('visible');
      return;
    }
    $('#npTitle').textContent = track.title || 'Unknown Title';
    $('#npArtist').textContent = track.artist || 'Unknown Artist';
    var albumLine = track.album || '';
    if (track.year) albumLine += (albumLine ? ' · ' : '') + track.year;
    if (track.genre) albumLine += (albumLine ? ' · ' : '') + track.genre;
    $('#npAlbumLine').textContent = albumLine;
    $('#npAlbumTop').textContent = track.album || 'Now Playing';
    $('#npQualityText').textContent = qualityBadgeText(track);
    var fb = $('#npFormatBadge');
    fb.textContent = (track.format || 'AUDIO') + (isLossless(track) ? ' · LOSSLESS' : '') + (track.isDemo ? ' · DEMO' : '');
    fb.className = 'fmt-badge' + (isLossless(track) ? ' lossless' : '');
    $('#npArt').innerHTML = artHTML(track);

    $('#miniTitle').textContent = track.title || 'Unknown Title';
    $('#miniSub').textContent = (track.artist || '') + (track.album ? ' · ' + track.album : '');
    $('#miniArt').innerHTML = artHTML(track);
    $('#miniPlayer').classList.add('visible');
    $('#npFavBtn').classList.toggle('faved', !!track.favorite);
    updateTimeLabels(0, track.duration || audioEl.duration || 0);
  }

  function updateTimeLabels(cur, dur) {
    $('#timeElapsed').textContent = fmtTime(cur);
    $('#timeRemaining').textContent = '-' + fmtTime(Math.max(0, (dur || 0) - (cur || 0)));
  }

  function updateScrubber(ratio) {
    var pct = Math.max(0, Math.min(100, ratio * 100));
    $('#scrubFill').style.width = pct + '%';
    $('#scrubThumb').style.left = pct + '%';
    $('#miniProgressFill').style.width = pct + '%';
  }

  /* ---------------- Now Playing open/close ---------------- */
  function openNowPlaying() {
    document.body.classList.add('np-open');
    $('#nowPlaying').classList.add('open');
    var track = currentTrack();
    if (track) updateNowPlayingUI(track);
    // Start visualisers after layout settles
    setTimeout(function () {
      if (state.vizMode === 'orb') vizOrb.start();
      else if (state.vizMode !== 'off') vizStrip.start();
      vizStrip.resize(); vizOrb.resize();
    }, 60);
  }

  function closeNowPlaying() {
    document.body.classList.remove('np-open');
    var np = $('#nowPlaying');
    np.classList.remove('open');
    np.style.transform = '';
    vizStrip.stop(); vizOrb.stop();
  }

  /* ---------------- Lyrics toggle ---------------- */
  function setLyricsOpen(open) {
    state.lyricsOpen = open;
    $('#lyricsWrap').classList.toggle('hidden', !open);
    $('#npArtZone').classList.toggle('hidden', open);
    $('#npArtWrap').classList.toggle('with-lyrics', false);
    $('#toggleLyricsBtn').classList.toggle('active', open);
    if (open) {
      var track = currentTrack();
      if (track) lyricsView.setLyrics(track);
      lyricsView.update(audioEl.currentTime || 0);
      setTimeout(function () { lyricsView.scrollToActive(true); }, 80);
    }
  }

  /* ---------------- Visualiser mode ---------------- */
  function setVizMode(mode, silent) {
    var valid = ['bars', 'wave', 'aurora', 'orb', 'off'];
    if (valid.indexOf(mode) < 0) mode = 'bars';
    state.vizMode = mode;
    savePrefs();
    var orbWrap = $('#npArtOrbWrap');
    var strip = $('#npVizStrip');
    var npOpen = $('#nowPlaying').classList.contains('open');
    if (mode === 'orb') {
      orbWrap.style.display = '';
      strip.style.display = 'none';
      vizStrip.stop();
      vizOrb.setMode('orb');
      if (npOpen) setTimeout(function () { vizOrb.resize(); vizOrb.start(); }, 30);
    } else if (mode === 'off') {
      orbWrap.style.display = 'none';
      strip.style.display = 'none';
      vizStrip.setMode('off'); vizOrb.setMode('off');
    } else {
      orbWrap.style.display = 'none';
      strip.style.display = '';
      vizOrb.stop();
      vizStrip.setMode(mode);
      if (npOpen) setTimeout(function () { vizStrip.resize(); vizStrip.start(); }, 30);
    }
    $('#toggleVizBtn').classList.toggle('active', mode !== 'off');
    var labels = { bars: 'Bars', wave: 'Wave', aurora: 'Aurora Mesh', orb: 'Orb', off: 'Off' };
    var db = $('#vizDefaultBtn');
    if (db) db.textContent = labels[mode];
    if (!silent) toast('Visualiser: ' + (labels[mode] || mode));
    renderVizSheet();
  }

  /* ---------------- Sheets ---------------- */
  var openSheetId = null;
  function openSheet(id) {
    closeSheets(true);
    openSheetId = id;
    $('#sheetBackdrop').classList.add('show');
    var el = document.getElementById(id);
    if (el) el.classList.add('open');
    if (id === 'queueSheet') renderQueue();
    if (id === 'vizSheet') renderVizSheet();
    if (id === 'eqSheet') renderEQControls();
  }
  function closeSheets(keepBackdrop) {
    openSheetId = null;
    if (!keepBackdrop) $('#sheetBackdrop').classList.remove('show');
    $$('.sheet').forEach(function (s) { s.classList.remove('open'); });
  }
  function closeAllSheets() { closeSheets(false); }

  function renderQueue() {
    $('#queueSub').textContent = state.queueIds.length
      ? state.queueIds.length + ' tracks · ' + (state.shuffle ? 'Shuffle on' : 'In order') + ' · Repeat ' + state.repeat
      : 'Queue is empty';
    var list = $('#queueList');
    list.innerHTML = '';
    var curIdx = queueIndexOf(state.currentId);
    state.queueIds.forEach(function (id, idx) {
      var t = trackById(id);
      if (!t) return;
      var row = buildRow(t, state.queueIds);
      row.classList.add('queue-row');
      if (id === state.currentId) row.classList.add('current');
      row.addEventListener('click', function () { closeAllSheets(); });
      if (id === state.currentId) {
        row.insertAdjacentHTML('beforeend', '<span class="queue-now-badge">PLAYING</span>');
      } else {
        var rm = document.createElement('button');
        rm.className = 'row-more';
        rm.setAttribute('aria-label', 'Remove from queue');
        rm.innerHTML = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
        rm.addEventListener('click', function (ev) {
          ev.stopPropagation();
          state.queueIds.splice(idx, 1);
          renderQueue();
          toast('Removed from queue');
        });
        row.appendChild(rm);
      }
      list.appendChild(row);
      void curIdx;
    });
    if (!state.queueIds.length) list.innerHTML = emptyStateHTML('Queue is empty', 'Play a song and it will show up here.');
  }

  function renderVizSheet() {
    var list = $('#vizModeList');
    if (!list) return;
    list.innerHTML = '';
    VIZ_MODES_INFO.forEach(function (m) {
      var btn = document.createElement('button');
      btn.className = 'viz-mode-row';
      btn.innerHTML = '<div><div class="viz-mode-name">' + escapeHtml(m.name) + '</div><div class="viz-mode-desc">' + escapeHtml(m.desc) + '</div></div>' +
        (state.vizMode === m.id ? '<span class="check">' + ICONS.check + '</span>' : '');
      btn.addEventListener('click', function () { setVizMode(m.id); });
      list.appendChild(btn);
    });
  }

  function sheetRow(label, iconSvg, danger, onClick) {
    var b = document.createElement('button');
    b.className = 'sheet-row' + (danger ? ' danger' : '');
    b.innerHTML = iconSvg + '<span>' + escapeHtml(label) + '</span>';
    b.addEventListener('click', function () { onClick && onClick(); });
    return b;
  }

  function openTrackSheet(id) {
    var track = trackById(id);
    if (!track) return;
    state.trackSheetId = id;
    $('#trackSheetTitle').textContent = track.title;
    $('#trackSheetSub').textContent = track.artist + (track.album ? ' · ' + track.album : '') + ' · ' + qualityBadgeText(track);
    var body = $('#trackSheetBody');
    body.innerHTML = '';

    body.appendChild(sheetRow('Play', '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8.5 5v14l11-7-11-7Z"/></svg>', false, function () {
      closeAllSheets(); playTrack(track.id, state.queueIds.length ? state.queueIds : allIds()); openNowPlaying();
    }));
    body.appendChild(sheetRow(state.shuffle ? 'Shuffle is on' : 'Play next', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 3h5v5"/><path d="M4 20 21 3"/><path d="M21 16v5h-5"/><path d="m15 15 6 6"/><path d="M4 4l5 5"/></svg>', false, function () {
      var cur = queueIndexOf(state.currentId);
      if (state.queueIds.indexOf(track.id) >= 0) state.queueIds.splice(state.queueIds.indexOf(track.id), 1);
      var insertAt = state.currentId ? Math.max(0, state.queueIds.indexOf(state.currentId) + 1) : 0;
      if (cur < 0) insertAt = 0;
      state.queueIds.splice(insertAt, 0, track.id);
      closeAllSheets(); toast('Will play next');
    }));
    body.appendChild(sheetRow('Add to queue', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>', false, function () {
      if (state.queueIds.indexOf(track.id) < 0) state.queueIds.push(track.id);
      closeAllSheets(); toast('Added to queue');
    }));
    body.appendChild(sheetRow(track.favorite ? 'Remove from Favorites' : 'Add to Favorites',
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M19.5 12.6 12 20l-7.5-7.4A5 5 0 1 1 12 6.2a5 5 0 1 1 7.5 6.4Z"/></svg>', false, function () {
      toggleFavorite(track.id); closeAllSheets();
    }));
    body.appendChild(sheetRow('Add to playlist…', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h12M4 12h12M4 18h7"/><circle cx="17.5" cy="17.5" r="3.5"/></svg>', false, function () {
      openPlaylistPicker(track.id);
    }));
    body.appendChild(sheetRow('Attach .lrc lyrics…', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M7 9h10M7 13h7"/></svg>', false, function () {
      closeAllSheets();
      pendingLrcTrackId = track.id;
      $('#lrcInput').click();
    }));
    body.appendChild(sheetRow('Track details', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>', false, function () {
      closeAllSheets();
      var details = qualityBadgeText(track) + ' · ' + fmtSize(track.size) +
        (track.sampleRate ? ' · ' + (track.sampleRate / 1000) + ' kHz' : '') +
        (track.bits ? ' · ' + track.bits + '-bit' : '') +
        (track.channels ? ' · ' + track.channels + ' ch' : '') +
        ' · ' + fmtTime(track.duration || 0);
      toast(details, 4200);
    }));
    if (!track.isDemo) {
      body.appendChild(sheetRow('Remove from library', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13M10 11v6M14 11v6"/></svg>', true, function () {
        confirmAction('Remove this track?', '“' + track.title + '” will be removed from your library. The original file on disk is untouched.', async function () {
          await window.AuroraLibrary.LocalProvider.deleteTrack(track.id);
          state.tracks = state.tracks.filter(function (t) { return t.id !== track.id; });
          state.queueIds = state.queueIds.filter(function (x) { return x !== track.id; });
          if (state.currentId === track.id) { state.currentId = null; state._loadedId = null; audioEl.pause(); audioEl.removeAttribute('src'); }
          closeAllSheets(); renderAll(); updateNowPlayingUI(currentTrack());
          toast('Removed from library');
        });
      }));
    }
    openSheet('trackSheet');
  }

  function openPlaylistPicker(trackId) {
    var track = trackById(trackId);
    $('#trackSheetTitle').textContent = 'Add to playlist';
    $('#trackSheetSub').textContent = track ? track.title : '';
    var body = $('#trackSheetBody');
    body.innerHTML = '';
    body.appendChild(sheetRow('+ New playlist', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>', false, async function () {
      var name = null;
      try { name = window.prompt('Playlist name:', 'My Playlist'); } catch (e) {}
      if (!name || !name.trim()) { openTrackSheet(trackId); return; }
      var pl = { id: 'pl_' + Date.now().toString(36), name: name.trim(), trackIds: [trackId], createdAt: Date.now() };
      await window.AuroraLibrary.LocalProvider.savePlaylist(pl);
      state.playlists.push(pl);
      closeAllSheets(); toast('Created “' + pl.name + '”');
      renderLibraryStats();
    }));
    state.playlists.forEach(function (pl) {
      var inPl = pl.trackIds.indexOf(trackId) >= 0;
      var row = sheetRow(pl.name + (inPl ? '  ✓' : ''), '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V6l10-2v12"/><circle cx="6" cy="18" r="3"/><circle cx="16" cy="16" r="3"/></svg>', false, async function () {
        if (inPl) {
          pl.trackIds = pl.trackIds.filter(function (x) { return x !== trackId; });
          toast('Removed from “' + pl.name + '”');
        } else {
          pl.trackIds.push(trackId);
          toast('Added to “' + pl.name + '”');
        }
        await window.AuroraLibrary.LocalProvider.savePlaylist(pl);
        closeAllSheets();
      });
      body.appendChild(row);
    });
  }

  var pendingLrcTrackId = null;

  function confirmAction(title, sub, cb) {
    $('#confirmTitle').textContent = title;
    $('#confirmSub').textContent = sub;
    state._confirmCb = cb;
    openSheet('confirmSheet');
  }

  async function toggleFavorite(id) {
    var track = trackById(id);
    if (!track) return;
    track.favorite = !track.favorite;
    await window.AuroraLibrary.LocalProvider.upsert(track).catch(function () {});
    if (id === state.currentId) $('#npFavBtn').classList.toggle('faved', track.favorite);
    renderAll();
    toast(track.favorite ? 'Added to Favorites' : 'Removed from Favorites');
  }

  /* ---------------- EQ UI ---------------- */
  function syncRangeFill(input) {
    if (!input) return;
    var min = parseFloat(input.min || -12);
    var max = parseFloat(input.max || 12);
    var val = parseFloat(input.value || 0);
    var pct = max === min ? 50 : ((val - min) / (max - min)) * 100;
    input.style.setProperty('--fill', pct + '%');
  }

  function buildEqBands(container) {
    if (!container || container.dataset.built) return;
    container.dataset.built = '1';
    var labels = window.AuroraAudioEngine.BAND_LABELS;
    labels.forEach(function (label, i) {
      var row = document.createElement('div');
      row.className = 'eq-band';
      row.innerHTML = '<span class="band-freq">' + escapeHtml(label) + (label.indexOf('k') < 0 ? ' Hz' : 'Hz') + '</span>' +
        '<input type="range" min="-12" max="12" step="0.5" value="0" data-band="' + i + '" aria-label="' + escapeHtml(label) + ' hertz band">' +
        '<span class="band-val mono" data-band-val="' + i + '">0.0 dB</span>';
      container.appendChild(row);
    });
    $$('input[data-band]', container).forEach(function (input) {
      syncRangeFill(input);
      input.addEventListener('input', function () {
        var idx = parseInt(input.dataset.band, 10);
        engine.setBand(idx, parseFloat(input.value));
        syncRangeFill(input);
        var lab = container.querySelector('[data-band-val="' + idx + '"]');
        if (lab) lab.textContent = parseFloat(input.value).toFixed(1) + ' dB';
        // mirror into the other EQ surface
        renderEQControls(true);
        updateEqLabels();
      });
    });
  }

  function buildPresetChips(container) {
    if (!container || container.dataset.built) return;
    container.dataset.built = '1';
    Object.keys(window.AuroraAudioEngine.PRESETS).forEach(function (name) {
      var b = document.createElement('button');
      b.className = 'eq-preset';
      b.textContent = name;
      b.dataset.preset = name;
      b.addEventListener('click', function () {
        engine.applyPreset(name);
        renderEQControls();
        toast('EQ preset: ' + name);
      });
      container.appendChild(b);
    });
  }

  function updateEqLabels() {
    var name = engine.presetName || 'Custom';
    var a = $('#eqPresetLabel'); if (a) a.textContent = name;
    var b = $('#eqSheetPresetLabel'); if (b) b.textContent = name;
  }

  function renderEQControls(skipActiveSlider) {
    buildEqBands($('#eqBands'));
    buildEqBands($('#eqBandsSheet'));
    buildPresetChips($('#eqPresets'));
    buildPresetChips($('#eqPresetsSheet'));

    ['#eqBands', '#eqBandsSheet'].forEach(function (sel) {
      var root = $(sel);
      if (!root) return;
      $$('input[data-band]', root).forEach(function (input) {
        var idx = parseInt(input.dataset.band, 10);
        var v = engine.gains[idx] || 0;
        if (!(skipActiveSlider && document.activeElement === input)) input.value = v;
        syncRangeFill(input);
        var lab = root.querySelector('[data-band-val="' + idx + '"]');
        if (lab) lab.textContent = parseFloat(input.value).toFixed(1) + ' dB';
      });
    });
    $$('.eq-preset').forEach(function (chip) {
      chip.classList.toggle('active', chip.dataset.preset === engine.presetName);
    });
    ['#preampSlider', '#preampSliderSheet'].forEach(function (sel) {
      var s = $(sel);
      if (s) { s.value = engine.preampDb; syncRangeFill(s); }
    });
    var pv = $('#preampValue'); if (pv) pv.textContent = engine.preampDb.toFixed(1) + ' dB';
    var pvs = $('#preampValueSheet'); if (pvs) pvs.textContent = engine.preampDb.toFixed(1) + ' dB';
    updateEqLabels();
    renderCustomProfiles();
  }

  function renderCustomProfiles() {
    var listEl = $('#customEqList');
    if (!listEl) return;
    var profiles = engine.getCustomProfiles();
    listEl.innerHTML = '';
    if (!profiles.length) return;
    var label = document.createElement('div');
    label.className = 'dim';
    label.style.cssText = 'font-size:12.5px;margin-bottom:8px;font-weight:700;';
    label.textContent = 'YOUR PROFILES';
    listEl.appendChild(label);
    var wrap = document.createElement('div');
    wrap.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;';
    profiles.forEach(function (p) {
      var chip = document.createElement('span');
      chip.className = 'custom-eq-chip';
      chip.innerHTML = '<button type="button" style="font-weight:700;">' + escapeHtml(p.name) + '</button>';
      var nameBtn = chip.querySelector('button');
      nameBtn.addEventListener('click', function () {
        engine.applyCustomProfile(p);
        renderEQControls();
        toast('EQ profile: ' + p.name);
      });
      var del = document.createElement('button');
      del.className = 'del';
      del.setAttribute('aria-label', 'Delete profile ' + p.name);
      del.textContent = '×';
      del.addEventListener('click', function () {
        engine.deleteCustomProfile(p.name);
        renderCustomProfiles();
        toast('Deleted profile “' + p.name + '”');
      });
      chip.appendChild(del);
      wrap.appendChild(chip);
    });
    listEl.appendChild(wrap);
  }

  function syncAudioInfo() {
    engine.renderAudioInfo();
    var sheet = $('#audioInfoSheet');
    var main = $('#audioInfo');
    if (sheet && main) sheet.textContent = main.textContent;
  }

  /* ---------------- Toggles / switches ---------------- */
  function syncSwitch(id, on) {
    var el = document.getElementById(id);
    if (!el) return;
    el.classList.toggle('on', !!on);
    el.setAttribute('aria-checked', on ? 'true' : 'false');
  }

  /* ---------------- Scrubber ---------------- */
  function scrubRatioFromEvent(ev) {
    var rect = $('#scrubTrack').getBoundingClientRect();
    if (!rect.width) return 0;
    return Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
  }

  function bindScrubber() {
    var track = $('#scrubTrack');
    var scrubber = $('#scrubber');
    function onDown(ev) {
      state.scrubbing = true;
      scrubber.classList.add('scrubbing');
      state.scrubRatio = scrubRatioFromEvent(ev);
      updateScrubber(state.scrubRatio);
      updatePreview(state.scrubRatio);
      track.setPointerCapture && ev.pointerId !== undefined && track.setPointerCapture(ev.pointerId);
    }
    function onMove(ev) {
      if (!state.scrubbing) return;
      state.scrubRatio = scrubRatioFromEvent(ev);
      updateScrubber(state.scrubRatio);
      updatePreview(state.scrubRatio);
    }
    function onUp(ev) {
      if (!state.scrubbing) return;
      state.scrubbing = false;
      scrubber.classList.remove('scrubbing');
      $('#scrubPreview').textContent = '';
      var dur = audioEl.duration || 0;
      if (dur > 0 && isFinite(dur)) audioEl.currentTime = state.scrubRatio * dur;
    }
    function updatePreview(ratio) {
      var dur = audioEl.duration || (currentTrack() && currentTrack().duration) || 0;
      $('#scrubPreview').textContent = dur ? fmtTime(ratio * dur) + '  /  ' + fmtTime(dur) : '';
      if (dur) updateTimeLabels(ratio * dur, dur);
    }
    track.addEventListener('pointerdown', onDown);
    track.addEventListener('pointermove', onMove);
    track.addEventListener('pointerup', onUp);
    track.addEventListener('pointercancel', onUp);
  }

  /* ---------------- Gestures ---------------- */
  function bindSwipeDownToClose() {
    var np = $('#nowPlaying');
    var handle = $('#npDragHandle');
    var topbar = $('.np-topbar');
    [handle, topbar].forEach(function (el) {
      if (!el) return;
      var startY = 0, startX = 0, dragging = false;
      el.addEventListener('touchstart', function (ev) {
        var t = ev.changedTouches[0];
        startY = t.clientY; startX = t.clientX; dragging = true;
        np.style.transition = 'none';
      }, { passive: true });
      el.addEventListener('touchmove', function (ev) {
        if (!dragging) return;
        var t = ev.changedTouches[0];
        var dy = t.clientY - startY;
        var dx = t.clientX - startX;
        if (dy > 0 && Math.abs(dx) < Math.abs(dy) * 1.4) {
          np.style.transform = 'translateY(' + dy + 'px)';
        }
      }, { passive: true });
      el.addEventListener('touchend', function (ev) {
        if (!dragging) return;
        dragging = false;
        np.style.transition = '';
        var t = ev.changedTouches[0];
        var dy = t.clientY - startY;
        if (dy > 110) {
          closeNowPlaying();
        } else {
          np.style.transform = '';
        }
      }, { passive: true });
    });
  }

  function bindHorizontalSwipe(el, onNext, onPrev) {
    if (!el) return;
    var sx = 0, sy = 0, tracking = false;
    el.addEventListener('touchstart', function (ev) {
      var t = ev.changedTouches[0];
      sx = t.clientX; sy = t.clientY; tracking = true;
    }, { passive: true });
    el.addEventListener('touchend', function (ev) {
      if (!tracking) return;
      tracking = false;
      var t = ev.changedTouches[0];
      var dx = t.clientX - sx;
      var dy = t.clientY - sy;
      if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.6) {
        if (dx < 0) onNext(); else onPrev();
      }
    }, { passive: true });
  }

  /* ---------------- Main RAF tick: beat, progress, lyrics, crossfade ---------------- */
  var beatSmooth = 0;
  function tick() {
    requestAnimationFrame(tick);
    // Beat-reactive ambient glow (20–120Hz from FFT)
    var target = 0;
    if (state.beatGlow && engine.ctx && state.isPlaying) {
      try { target = engine.getBassEnergy(); } catch (e) { target = 0; }
    }
    beatSmooth += (target - beatSmooth) * (target > beatSmooth ? 0.5 : 0.12);
    document.documentElement.style.setProperty('--beat', beatSmooth.toFixed(3));

    var dur = audioEl.duration || 0;
    var cur = audioEl.currentTime || 0;
    if (!state.scrubbing && dur > 0 && isFinite(dur)) {
      updateScrubber(cur / dur);
      var sec = Math.floor(cur);
      if (sec !== state._lastSecond) {
        state._lastSecond = sec;
        updateTimeLabels(cur, dur);
      }
    }
    if (state.lyricsOpen) lyricsView.update(cur);

    // Crossfade: fade last 2.2s then advance
    if (state.crossfade && state.isPlaying && dur > 4 && !state._faded && dur - cur <= 2.2 && dur - cur > 0) {
      state._faded = true;
      engine.fadeTo(0, 2, function () {
        nextTrack(false);
        setTimeout(function () { engine.setVolume(1); }, 350);
      });
    }
  }

  /* ---------------- Audio element events ---------------- */
  function bindAudioEvents() {
    audioEl.addEventListener('play', function () {
      state.isPlaying = true;
      state._faded = false;
      updatePlayIcons();
      engine.setPlaybackState(true);
      refreshPlayingRows();
      engine.ensureContext();
      syncAudioInfo();
    });
    audioEl.addEventListener('pause', function () {
      state.isPlaying = false;
      updatePlayIcons();
      engine.setPlaybackState(false);
      refreshPlayingRows();
      syncAudioInfo();
    });
    audioEl.addEventListener('ended', function () {
      if (state._faded && state.crossfade) return; // crossfade handles advance
      state.isPlaying = false;
      updatePlayIcons();
      nextTrack(false);
    });
    audioEl.addEventListener('loadedmetadata', function () {
      var t = currentTrack();
      if (t && (!t.duration || Math.abs((t.duration || 0) - audioEl.duration) > 1)) {
        t.duration = isFinite(audioEl.duration) ? audioEl.duration : t.duration;
        updateTimeLabels(audioEl.currentTime || 0, audioEl.duration || 0);
      }
      updateScrubber(0);
    });
    audioEl.addEventListener('timeupdate', function () {
      if (state.lyricsOpen) lyricsView.update(audioEl.currentTime || 0);
    });
    audioEl.addEventListener('error', function () {
      if (audioEl.src && state._loadedId) toast('Couldn’t play that file in this browser/WebView — try MP3, WAV or FLAC');
    }, true);
  }

  /* ---------------- Import ---------------- */
  async function importFiles(fileList) {
    var files = Array.prototype.slice.call(fileList || []);
    if (!files.length) return;
    var lrcFiles = files.filter(function (f) { return /\.lrc$/i.test(f.name) || /\.txt$/i.test(f.name); });
    var audioFiles = files.filter(function (f) { return lrcFiles.indexOf(f) < 0; });
    if (!audioFiles.length && lrcFiles.length) {
      await attachLyricsFiles(lrcFiles);
      return;
    }
    toast('Importing ' + audioFiles.length + ' file' + (audioFiles.length === 1 ? '' : 's') + '…', 4000);
    try {
      var imported = await window.AuroraLibrary.LocalProvider.importFiles(audioFiles, lrcFiles);
      state.tracks = await window.AuroraLibrary.LocalProvider.getAllTracks();
      if (!state.queueIds.length && state.tracks.length) state.queueIds = allIds();
      renderAll();
      if (state.view === 'library') renderLibrary();
      toast(imported.length ? 'Imported ' + imported.length + ' song' + (imported.length === 1 ? '' : 's') : 'No playable audio found in those files', 3200);
      if (imported.length && !state.currentId) {
        state.queueIds = allIds();
        loadTrack(imported[imported.length - 1], false);
      }
    } catch (err) {
      toast('Import failed — ' + (err && err.message ? err.message : 'unknown error'));
    }
  }

  async function attachLyricsFiles(lrcFiles) {
    var attached = 0;
    for (var i = 0; i < lrcFiles.length; i++) {
      var f = lrcFiles[i];
      var text = '';
      try { text = await f.text(); } catch (e) { continue; }
      var base = f.name.replace(/\.lrc$/i, '').toLowerCase().replace(/^\d+\s*[-._]\s*/, '');
      var match = null;
      for (var j = 0; j < state.tracks.length; j++) {
        var t = state.tracks[j];
        var candTitle = (t.title || '').toLowerCase();
        var candFull = (t.artist + ' - ' + t.title).toLowerCase();
        if (base === candTitle || base === candFull || base.indexOf(candTitle) >= 0) { match = t; break; }
      }
      if (!match && pendingLrcTrackId) match = trackById(pendingLrcTrackId);
      if (!match && lrcFiles.length === 1 && state.currentId) match = currentTrack();
      if (match) {
        match.lrcText = text;
        await window.AuroraLibrary.LocalProvider.upsert(match).catch(function () {});
        attached++;
        if (match.id === state.currentId) lyricsView.setLyrics(match);
      }
    }
    pendingLrcTrackId = null;
    toast(attached ? 'Lyrics attached to ' + attached + ' track' + (attached === 1 ? '' : 's') : 'No matching track found for that .lrc', 3400);
  }

  /* ---------------- Event bindings ---------------- */
  function bindUI() {
    // Brand logos
    var logoImg = '<img src="assets/logo.svg" alt="Aurora logo">';
    ['brandLogoHome', 'brandLogoLib', 'brandLogoSearch', 'brandLogoSettings', 'brandLogoAbout'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.innerHTML = logoImg;
    });

    // Nav
    $$('.nav-btn').forEach(function (btn) {
      btn.addEventListener('click', function () { switchView(btn.dataset.nav); });
    });
    $('#headerSettingsBtn').addEventListener('click', function () { switchView('settings'); });

    // Library tabs
    $$('#libraryTabs button').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.libraryTab = btn.dataset.tab;
        state.libraryDetail = null;
        renderLibrary();
      });
    });

    // Search
    var searchInput = $('#searchInput');
    searchInput.addEventListener('input', function () {
      state.searchQuery = searchInput.value;
      $('#searchClearBtn').classList.toggle('hidden', !searchInput.value);
      renderSearch();
    });
    $('#searchClearBtn').addEventListener('click', function () {
      searchInput.value = '';
      state.searchQuery = '';
      $('#searchClearBtn').classList.add('hidden');
      renderSearch();
      searchInput.focus();
    });
    $$('#formatChips .chip').forEach(function (chip) {
      chip.addEventListener('click', function () {
        state.searchFormat = chip.dataset.format;
        $$('#formatChips .chip').forEach(function (c) { c.classList.toggle('active', c === chip); });
        renderSearch();
      });
    });

    // Import triggers
    var fileInput = $('#fileInput');
    var folderInput = $('#folderInput');
    var lrcInput = $('#lrcInput');
    // Long-press / secondary import offers folder via settings (kept simple: importBtn opens files)
    ['importBtn', 'headerImportBtn', 'settingsImportBtn', 'libraryImportBtn'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.addEventListener('click', function () { fileInput.click(); });
    });
    var folderBtn = document.createElement('button');
    folderBtn.className = 'btn-ghost';
    folderBtn.textContent = 'Import Folder';
    var importRow = $('#settingsImportBtn') ? $('#settingsImportBtn').parentElement : null;
    if (importRow) importRow.appendChild(folderBtn);
    folderBtn.addEventListener('click', function () { folderInput.click(); });

    $('#importLrcBtn').addEventListener('click', function () { lrcInput.click(); });
    fileInput.addEventListener('change', function () { importFiles(fileInput.files); fileInput.value = ''; });
    folderInput.addEventListener('change', function () { importFiles(folderInput.files); folderInput.value = ''; });
    lrcInput.addEventListener('change', async function () {
      var files = Array.prototype.slice.call(lrcInput.files || []);
      lrcInput.value = '';
      if (files.length) await attachLyricsFiles(files);
    });

    $('#shuffleAllBtn').addEventListener('click', function () {
      if (!state.tracks.length) { toast('Import some music first'); return; }
      state.shuffle = true; savePrefs(); syncTransportButtons();
      var pick = state.tracks[Math.floor(Math.random() * state.tracks.length)];
      playTrack(pick.id, allIds());
      openNowPlaying();
    });

    // Mini player
    $('#miniPlayer').addEventListener('click', function (ev) {
      if (ev.target.closest('.mini-btn')) return;
      if (currentTrack()) openNowPlaying();
    });
    $('#miniPlayBtn').addEventListener('click', function (ev) { ev.stopPropagation(); togglePlay(); });
    $('#miniNextBtn').addEventListener('click', function (ev) { ev.stopPropagation(); nextTrack(true); });
    bindHorizontalSwipe($('#miniPlayer'), function () { nextTrack(true); }, function () { prevTrack(); });

    // Now Playing transport
    $('#npCloseBtn').addEventListener('click', closeNowPlaying);
    $('#npPlayBtn').addEventListener('click', function () { togglePlay(); });
    $('#npNextBtn').addEventListener('click', function () { nextTrack(true); });
    $('#npPrevBtn').addEventListener('click', function () { prevTrack(); });
    $('#npShuffleBtn').addEventListener('click', function () {
      state.shuffle = !state.shuffle;
      savePrefs(); syncTransportButtons();
      toast(state.shuffle ? 'Shuffle on' : 'Shuffle off');
    });
    $('#npRepeatBtn').addEventListener('click', function () {
      state.repeat = state.repeat === 'off' ? 'all' : state.repeat === 'all' ? 'one' : 'off';
      savePrefs(); syncTransportButtons();
      toast('Repeat ' + (state.repeat === 'off' ? 'off' : state.repeat === 'all' ? 'all' : 'one'));
    });
    $('#npFavBtn').addEventListener('click', function () {
      if (state.currentId) toggleFavorite(state.currentId);
    });
    $('#npMoreBtn').addEventListener('click', function () {
      if (state.currentId) openTrackSheet(state.currentId);
      else toast('Nothing is playing yet');
    });
    bindHorizontalSwipe($('#npArtWrap'), function () { nextTrack(true); }, function () { prevTrack(); });
    bindSwipeDownToClose();

    // NP toggles
    $('#toggleLyricsBtn').addEventListener('click', function () { setLyricsOpen(!state.lyricsOpen); });
    $('#toggleVizBtn').addEventListener('click', function () { openSheet('vizSheet'); });
    $('#toggleEqBtn').addEventListener('click', function () { openSheet('eqSheet'); });
    $('#toggleQueueBtn').addEventListener('click', function () { openSheet('queueSheet'); });
    $('#lyricsResumeChip').addEventListener('click', function () { lyricsView.resumeAutoScroll(); });

    // Sheets
    $('#sheetBackdrop').addEventListener('click', closeAllSheets);
    $('#confirmCancel').addEventListener('click', closeAllSheets);
    $('#confirmOk').addEventListener('click', async function () {
      var cb = state._confirmCb;
      state._confirmCb = null;
      closeAllSheets();
      if (cb) await cb();
    });
    $('#eqSheetFullBtn').addEventListener('click', function () {
      closeAllSheets(); closeNowPlaying(); switchView('settings');
      setTimeout(function () {
        var card = $('#eqCard');
        if (card) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 80);
    });

    // Settings switches
    $('#toggleBeatGlow').addEventListener('click', function () {
      state.beatGlow = !state.beatGlow; savePrefs(); syncSwitch('toggleBeatGlow', state.beatGlow);
      toast('Beat-reactive glow ' + (state.beatGlow ? 'on' : 'off'));
    });
    $('#toggleCrossfade').addEventListener('click', function () {
      state.crossfade = !state.crossfade; savePrefs(); syncSwitch('toggleCrossfade', state.crossfade);
      toast('Crossfade ' + (state.crossfade ? 'on (2s)' : 'off'));
    });
    $('#toggleGapless').addEventListener('click', function () {
      state.gapless = !state.gapless; savePrefs(); syncSwitch('toggleGapless', state.gapless);
      if (state.gapless) preloadNext();
      toast('Gapless prep ' + (state.gapless ? 'on' : 'off'));
    });
    $('#vizDefaultBtn').addEventListener('click', function () { openSheet('vizSheet'); });

    // Preamp (settings + sheet)
    $('#preampSlider').addEventListener('input', function (ev) {
      engine.setPreamp(parseFloat(ev.target.value));
      syncRangeFill(ev.target);
      renderEQControls(true);
    });
    $('#preampSliderSheet').addEventListener('input', function (ev) {
      engine.setPreamp(parseFloat(ev.target.value));
      syncRangeFill(ev.target);
      renderEQControls(true);
    });
    $('#saveEqProfileBtn').addEventListener('click', function () {
      var name = null;
      try { name = window.prompt('Name this EQ profile:', 'My Sound'); } catch (e) {}
      if (!name || !name.trim()) return;
      engine.saveCustomProfile(name.trim());
      renderEQControls();
      toast('Saved EQ profile “' + name.trim() + '”');
    });
    $('#clearLibraryBtn').addEventListener('click', function () {
      confirmAction('Clear your library?', 'All imported tracks and playlists stored in Aurora on this device will be removed. Demo tracks will be restored.', async function () {
        await window.AuroraLibrary.LocalProvider.clearAll();
        await window.AuroraLibrary.LocalProvider.seedDemoTracks();
        state.tracks = await window.AuroraLibrary.LocalProvider.getAllTracks();
        state.playlists = [];
        state.queueIds = allIds();
        audioEl.pause(); audioEl.removeAttribute('src');
        state.currentId = null; state._loadedId = null; state.isPlaying = false;
        if (state.tracks.length) loadTrack(state.tracks[0], false);
        else updateNowPlayingUI(null);
        state.libraryDetail = null;
        renderAll(); updatePlayIcons();
        toast('Library cleared');
      });
    });

    // Drag & drop import
    var dragDepth = 0;
    var overlay = $('#dropOverlay');
    window.addEventListener('dragenter', function (ev) {
      if (ev.dataTransfer && Array.prototype.indexOf.call(ev.dataTransfer.types || [], 'Files') >= 0) {
        dragDepth++; overlay.classList.add('show');
      }
    });
    window.addEventListener('dragover', function (ev) { ev.preventDefault(); });
    window.addEventListener('dragleave', function () {
      dragDepth = Math.max(0, dragDepth - 1);
      if (!dragDepth) overlay.classList.remove('show');
    });
    window.addEventListener('drop', function (ev) {
      ev.preventDefault();
      dragDepth = 0;
      overlay.classList.remove('show');
      if (ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files.length) importFiles(ev.dataTransfer.files);
    });

    // Keyboard
    document.addEventListener('keydown', function (ev) {
      var tag = (ev.target && ev.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea') {
        if (ev.key === 'Escape') ev.target.blur();
        return;
      }
      if (ev.key === ' ' || ev.code === 'Space') {
        ev.preventDefault();
        togglePlay();
      } else if (ev.key === 'ArrowRight') {
        nextTrack(true);
      } else if (ev.key === 'ArrowLeft') {
        prevTrack();
      } else if (ev.key === 'Escape') {
        if (openSheetId) closeAllSheets();
        else if ($('#nowPlaying').classList.contains('open')) closeNowPlaying();
      }
    });

    window.addEventListener('resize', function () {
      vizStrip.resize(); vizOrb.resize();
    });
  }

  function syncTransportButtons() {
    $('#npShuffleBtn').classList.toggle('active', state.shuffle);
    var rep = $('#npRepeatBtn');
    rep.classList.toggle('active', state.repeat !== 'off');
    $('#repeatOneBadge').classList.toggle('hidden', state.repeat !== 'one');
  }

  /* ---------------- Init ---------------- */
  async function init() {
    bindUI();
    bindScrubber();
    bindAudioEvents();
    syncSwitch('toggleBeatGlow', state.beatGlow);
    syncSwitch('toggleCrossfade', state.crossfade);
    syncSwitch('toggleGapless', state.gapless);
    syncTransportButtons();
    renderEQControls();
    applyPalette(null);

    // Service worker (http(s) only — harmless on file://)
    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
      try { navigator.serviceWorker.register('sw.js').catch(function () {}); } catch (e) {}
    }

    try {
      await window.AuroraLibrary.LocalProvider.init();
      state.tracks = await window.AuroraLibrary.LocalProvider.getAllTracks();
      state.playlists = await window.AuroraLibrary.LocalProvider.getPlaylists();
    } catch (err) {
      state.tracks = [];
      state.playlists = [];
    }
    state.queueIds = allIds();

    // Restore last-played (or first) track silently so the app is ready to play instantly
    var initial = null;
    var played = state.tracks.filter(function (t) { return t.lastPlayedAt; })
      .sort(function (a, b) { return b.lastPlayedAt - a.lastPlayedAt; })[0];
    initial = played || state.tracks[0] || null;
    if (initial) loadTrack(initial, false);
    else updateNowPlayingUI(null);

    renderAll();
    setVizMode(state.vizMode, true);
    updatePlayIcons();
    requestAnimationFrame(tick);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
