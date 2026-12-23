/* Aurora — audio-engine.js
   Web Audio pipeline: <audio> -> preamp -> 10-band EQ -> limiter -> analyser -> destination.
   Native sample rate (no artificial resampling), MediaSession metadata, crossfade helpers. */
(function (window) {
  'use strict';

  var BAND_FREQUENCIES = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
  var BAND_LABELS = ['32', '64', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'];

  var PRESETS = {
    'Flat':       { gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], preamp: 0 },
    'Audiophile': { gains: [1.5, 1, 0.5, -0.5, -1, -1, -0.5, 0.5, 1, 1.5], preamp: 0 },
    'Bass Boost': { gains: [6, 5, 3.5, 1.5, 0, 0, 0, 0.5, 1, 1 ], preamp: -2 },
    'Vocal':      { gains: [-2, -1, 0, 2, 4, 4.5, 3, 1, 0, -1], preamp: 0 },
    'Electronic': { gains: [4, 3, 1, -0.5, -1, 0, 1, 2.5, 3.5, 4], preamp: -1 },
    'Late Night': { gains: [-3, -2, -1, 0, 1, 0.5, 0, -1, -2, -3], preamp: -4 }
  };

  function dbToGain(db) { return Math.pow(10, db / 20); }

  function AudioEngine(audioEl) {
    this.audio = audioEl;
    this.ctx = null;
    this.nodes = {};
    this.bands = [];
    this.gains = new Array(10).fill(0);
    this.preampDb = 0;
    this.presetName = 'Flat';
    this.ready = false;
    this._freqData = null;
    this._timeData = null;
    this._fadeTimer = null;
    this.loadSaved();
  }

  AudioEngine.prototype.loadSaved = function () {
    try {
      var raw = localStorage.getItem('aurora-eq');
      if (raw) {
        var saved = JSON.parse(raw);
        if (Array.isArray(saved.gains)) this.gains = saved.gains.slice(0, 10);
        this.preampDb = typeof saved.preampDb === 'number' ? saved.preampDb : 0;
        this.presetName = saved.presetName || 'Custom';
      }
    } catch (e) { /* defaults */ }
  };

  AudioEngine.prototype.save = function () {
    try {
      localStorage.setItem('aurora-eq', JSON.stringify({
        gains: this.gains, preampDb: this.preampDb, presetName: this.presetName
      }));
    } catch (e) { /* storage unavailable */ }
  };

  AudioEngine.prototype.ensureContext = function () {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(function () {});
      return this.ctx;
    }
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    var ctx = new AC({ latencyHint: 'playback' }); // native/highest available rate — no forced resampling
    this.ctx = ctx;

    var source;
    try {
      source = ctx.createMediaElementSource(this.audio);
    } catch (e) {
      // Already connected (should not happen) — fall back to direct output
      this.ready = true;
      return ctx;
    }

    var preamp = ctx.createGain();
    preamp.gain.value = dbToGain(this.preampDb);

    this.bands = BAND_FREQUENCIES.map(function (freq, i) {
      var f = ctx.createBiquadFilter();
      if (i === 0) f.type = 'lowshelf';
      else if (i === BAND_FREQUENCIES.length - 1) f.type = 'highshelf';
      else f.type = 'peaking';
      f.frequency.value = freq;
      f.Q.value = 1.1;
      f.gain.value = this.gains[i] || 0;
      return f;
    }, this);

    var limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -3;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.25;

    var analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.82;

    // Chain: preamp -> EQ bands -> limiter -> analyser -> destination
    var prev = preamp;
    this.bands.forEach(function (b) { prev.connect(b); prev = b; });
    prev.connect(limiter);
    limiter.connect(analyser);
    analyser.connect(ctx.destination);
    source.connect(preamp);

    this.nodes = { source: source, preamp: preamp, limiter: limiter, analyser: analyser };
    this._freqData = new Uint8Array(analyser.frequencyBinCount);
    this._timeData = new Uint8Array(analyser.fftSize);
    this.ready = true;
    this.applyGains(0);
    if (ctx.state === 'suspended') ctx.resume().catch(function () {});
    if (document.getElementById('audioInfo')) this.renderAudioInfo();
    return ctx;
  };

  AudioEngine.prototype.applyGains = function (rampSec) {
    var t = this.ctx ? this.ctx.currentTime : 0;
    var r = rampSec || 0;
    var self = this;
    this.bands.forEach(function (b, i) {
      var target = self.gains[i] || 0;
      if (r > 0) { b.gain.setTargetAtTime(target, t, r); }
      else { b.gain.value = target; }
    });
    if (this.nodes.preamp) {
      var g = dbToGain(this.preampDb);
      if (r > 0) this.nodes.preamp.gain.setTargetAtTime(g, t, r);
      else this.nodes.preamp.gain.value = g;
    }
  };

  AudioEngine.prototype.setBand = function (index, db) {
    this.gains[index] = Math.max(-12, Math.min(12, Number(db) || 0));
    this.presetName = 'Custom';
    this.applyGains(0.02);
    this.save();
  };

  AudioEngine.prototype.setPreamp = function (db) {
    this.preampDb = Math.max(-12, Math.min(12, Number(db) || 0));
    this.applyGains(0.02);
    this.save();
  };

  AudioEngine.prototype.applyPreset = function (name) {
    var p = PRESETS[name];
    if (!p) return;
    this.gains = p.gains.slice();
    this.preampDb = p.preamp;
    this.presetName = name;
    this.applyGains(0.12);
    this.save();
  };

  AudioEngine.prototype.getCustomProfiles = function () {
    try { return JSON.parse(localStorage.getItem('aurora-eq-custom') || '[]'); }
    catch (e) { return []; }
  };

  AudioEngine.prototype.saveCustomProfile = function (name) {
    var list = this.getCustomProfiles().filter(function (p) { return p.name !== name; });
    list.push({ name: name, gains: this.gains.slice(), preampDb: this.preampDb });
    try { localStorage.setItem('aurora-eq-custom', JSON.stringify(list)); } catch (e) {}
    return list;
  };

  AudioEngine.prototype.applyCustomProfile = function (profile) {
    if (!profile) return;
    this.gains = (profile.gains || []).slice(0, 10);
    while (this.gains.length < 10) this.gains.push(0);
    this.preampDb = profile.preampDb || 0;
    this.presetName = profile.name;
    this.applyGains(0.12);
    this.save();
  };

  AudioEngine.prototype.deleteCustomProfile = function (name) {
    var list = this.getCustomProfiles().filter(function (p) { return p.name !== name; });
    try { localStorage.setItem('aurora-eq-custom', JSON.stringify(list)); } catch (e) {}
    return list;
  };

  AudioEngine.prototype.getFrequencyData = function () {
    if (!this.nodes.analyser || !this._freqData) return null;
    this.nodes.analyser.getByteFrequencyData(this._freqData);
    return this._freqData;
  };

  AudioEngine.prototype.getTimeDomainData = function () {
    if (!this.nodes.analyser || !this._timeData) return null;
    this.nodes.analyser.getByteTimeDomainData(this._timeData);
    return this._timeData;
  };

  AudioEngine.prototype.getBassEnergy = function () {
    var data = this.getFrequencyData();
    if (!data || !this.ctx) return 0;
    var binHz = this.ctx.sampleRate / this.nodes.analyser.fftSize;
    var from = Math.max(1, Math.floor(20 / binHz));
    var to = Math.max(from + 1, Math.floor(120 / binHz));
    var sum = 0, n = 0;
    for (var i = from; i < to && i < data.length; i++) { sum += data[i]; n++; }
    return n ? (sum / n) / 255 : 0;
  };

  AudioEngine.prototype.fadeTo = function (targetVolume, seconds, done) {
    if (this._fadeTimer) { clearInterval(this._fadeTimer); this._fadeTimer = null; }
    var startVol = this.audio.volume;
    var steps = Math.max(1, Math.round((seconds || 1) * 20));
    var step = 0;
    var self = this;
    this._fadeTimer = setInterval(function () {
      step++;
      var k = step / steps;
      self.audio.volume = startVol + (targetVolume - startVol) * k;
      if (step >= steps) {
        clearInterval(self._fadeTimer); self._fadeTimer = null;
        if (done) done();
      }
    }, 50);
  };

  AudioEngine.prototype.setVolume = function (v) {
    if (this._fadeTimer) { clearInterval(this._fadeTimer); this._fadeTimer = null; }
    this.audio.volume = Math.max(0, Math.min(1, v));
  };

  AudioEngine.prototype.updateMediaSession = function (track, artworkUrl, handlers) {
    if (!('mediaSession' in navigator) || !track) return;
    try {
      var artwork = artworkUrl ? [{ src: artworkUrl, sizes: '512x512', type: 'image/png' }] : [];
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title || 'Unknown',
        artist: track.artist || 'Unknown Artist',
        album: track.album || '',
        artwork: artwork
      });
      var set = function (name, fn) {
        try { if (fn) navigator.mediaSession.setActionHandler(name, fn); } catch (e) {}
      };
      if (handlers) {
        set('play', handlers.onPlay);
        set('pause', handlers.onPause);
        set('previoustrack', handlers.onPrev);
        set('nexttrack', handlers.onNext);
        set('stop', handlers.onPause);
      }
    } catch (e) { /* MediaSession optional */ }
  };

  AudioEngine.prototype.setPlaybackState = function (playing) {
    if (!('mediaSession' in navigator)) return;
    try { navigator.mediaSession.playbackState = playing ? 'playing' : 'paused'; } catch (e) {}
  };

  AudioEngine.prototype.renderAudioInfo = function () {
    var el = document.getElementById('audioInfo');
    if (!el) return;
    if (!this.ctx) { el.textContent = 'Audio engine idle — press play to initialise the DAC path.'; return; }
    var sr = this.ctx.sampleRate;
    var state = this.ctx.state;
    var out = this.ctx.destination ? (this.ctx.destination.maxChannelCount || 2) : 2;
    el.textContent = 'Output: ' + (sr / 1000) + ' kHz • ' + out + ' ch • ' + state + (this.ready ? ' • EQ active' : '');
  };

  AudioEngine.prototype.getState = function () {
    return { gains: this.gains.slice(), preampDb: this.preampDb, presetName: this.presetName,
             ready: this.ready, sampleRate: this.ctx ? this.ctx.sampleRate : 0 };
  };

  AudioEngine.BAND_FREQUENCIES = BAND_FREQUENCIES;
  AudioEngine.BAND_LABELS = BAND_LABELS;
  AudioEngine.PRESETS = PRESETS;

  window.AuroraAudioEngine = AudioEngine;
})(window);
