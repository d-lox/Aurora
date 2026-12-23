/* Aurora — visualizer.js
   60fps Canvas visualizers driven by the engine FFT.
   Modes: bars | wave | aurora | orb | off. DPR-aware, pauses when hidden. */
(function (window) {
  'use strict';

  var MODES = ['bars', 'wave', 'aurora', 'orb', 'off'];

  function Visualizer(canvas, engine) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d') : null;
    this.engine = engine;
    this.mode = 'bars';
    this.palette = ['#7c5cff', '#00d4ff', '#ff5c8a'];
    this.playing = false;
    this.peaks = [];
    this.rafId = null;
    this.running = false;
    this.phase = 0;
    this._smooth = [];
    this.resize = this.resize.bind(this);
    if (canvas) {
      window.addEventListener('resize', this.resize);
      if (window.ResizeObserver) {
        this._ro = new ResizeObserver(this.resize);
        this._ro.observe(canvas.parentElement || canvas);
      }
      this.resize();
    }
    var self = this;
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) self.stop(true); // keep _wanted so we resume on return
      else if (self._wanted) self.start();
    });
  }

  Visualizer.prototype.setMode = function (mode) {
    if (MODES.indexOf(mode) < 0) mode = 'bars';
    this.mode = mode;
    if (this.canvas) this.canvas.style.display = mode === 'off' ? 'none' : '';
    if (mode === 'off') { this.clear(); this.stop(); return; }
    this.resize();
    if (!document.hidden) this.start();
  };

  Visualizer.prototype.getMode = function () { return this.mode; };
  Visualizer.prototype.setPalette = function (colors) {
    if (colors && colors.length) this.palette = colors.slice(0, 3);
  };
  Visualizer.prototype.setPlaying = function (p) { this.playing = !!p; };

  Visualizer.prototype.resize = function () {
    if (!this.canvas || !this.ctx) return;
    var parent = this.canvas.parentElement;
    var rect = parent && this.mode !== 'orb' ? parent.getBoundingClientRect() : this.canvas.getBoundingClientRect();
    var w = Math.max(50, Math.floor(rect.width));
    var h = Math.max(50, Math.floor(this.mode === 'orb' ? rect.width : rect.height));
    if (this.mode === 'orb') { w = h = Math.max(50, Math.floor(rect.width || 320)); }
    if (this.canvas.width === Math.round(w * this.dpr()) && this.canvas.height === Math.round(h * this.dpr())) return;
    var dpr = this.dpr();
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.w = w; this.h = h;
  };

  Visualizer.prototype.dpr = function () { return Math.min(window.devicePixelRatio || 1, 2); };

  Visualizer.prototype.start = function () {
    if (!this.canvas || this.running || this.mode === 'off') return;
    this._wanted = true;
    this.running = true;
    var self = this;
    var tick = function () {
      if (!self.running) return;
      self.draw();
      self.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  };

  Visualizer.prototype.stop = function (keepWanted) {
    if (!keepWanted) this._wanted = false;
    this.running = false;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = null;
  };

  Visualizer.prototype.clear = function () {
    if (!this.ctx || !this.w) return;
    this.ctx.clearRect(0, 0, this.w, this.h);
  };

  /* frequency buckets: log-spaced 48 values 0..1 */
  Visualizer.prototype.bands = function (count) {
    var data = this.engine ? this.engine.getFrequencyData() : null;
    var out = new Array(count).fill(0);
    if (!data || !this.engine || !this.engine.ctx) {
      // idle gentle wave when no audio context yet
      for (var i0 = 0; i0 < count; i0++) {
        out[i0] = this.playing ? 0.18 + 0.12 * Math.abs(Math.sin(this.phase * 0.7 + i0 * 0.45)) : 0.06 + 0.03 * Math.sin(this.phase + i0 * 0.3);
      }
      return out;
    }
    var sr = this.engine.ctx.sampleRate;
    var binHz = sr / (this.engine.nodes.analyser.fftSize || 2048);
    for (var i = 0; i < count; i++) {
      var f1 = 30 * Math.pow(16000 / 30, i / count);
      var f2 = 30 * Math.pow(16000 / 30, (i + 1) / count);
      var a = Math.max(1, Math.floor(f1 / binHz));
      var bnd = Math.max(a + 1, Math.floor(f2 / binHz));
      var sum = 0;
      for (var j = a; j < bnd && j < data.length; j++) sum += data[j];
      var n = Math.max(1, Math.min(bnd, data.length) - a);
      out[i] = Math.pow((sum / n) / 255, 1.25);
    }
    // temporal smoothing
    for (var k = 0; k < count; k++) {
      var prev = this._smooth[k] || 0;
      this._smooth[k] = prev + (out[k] - prev) * (out[k] > prev ? 0.55 : 0.18);
      out[k] = this._smooth[k];
    }
    return out;
  };

  Visualizer.prototype.waveform = function (count) {
    var data = this.engine ? this.engine.getTimeDomainData() : null;
    var out = new Array(count).fill(0.5);
    if (!data) return out;
    var step = Math.floor(data.length / count);
    for (var i = 0; i < count; i++) out[i] = data[i * step] / 255;
    return out;
  };

  Visualizer.prototype.draw = function () {
    if (!this.ctx || !this.w || this.mode === 'off') return;
    this.phase += 0.016;
    var ctx = this.ctx, w = this.w, h = this.h;
    ctx.clearRect(0, 0, w, h);
    if (this.mode === 'bars') this.drawBars(ctx, w, h);
    else if (this.mode === 'wave') this.drawWave(ctx, w, h);
    else if (this.mode === 'aurora') this.drawAurora(ctx, w, h);
    else if (this.mode === 'orb') this.drawOrb(ctx, w, h);
  };

  Visualizer.prototype.drawBars = function (ctx, w, h) {
    var COUNT = 48;
    var vals = this.bands(COUNT);
    var gap = 5;
    var bw = (w - gap * (COUNT - 1)) / COUNT;
    var bass = this.engine ? this.engine.getBassEnergy() : 0;
    for (var i = 0; i < COUNT; i++) {
      var v = Math.max(0.03, vals[i]);
      var bh = v * (h - 22);
      var x = i * (bw + gap);
      var grad = ctx.createLinearGradient(0, h - bh, 0, h);
      var color = this.palette[i % this.palette.length];
      grad.addColorStop(0, color);
      grad.addColorStop(1, color + '55');
      ctx.fillStyle = grad;
      var r = Math.min(bw / 2, 8);
      roundRect(ctx, x, h - bh, bw, bh, [r, r, 4, 4]);
      ctx.fill();
      // peak hold
      var peak = this.peaks[i] || 0;
      if (v > peak) peak = v;
      else peak = Math.max(v, peak - 0.004);
      this.peaks[i] = peak;
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      var py = h - peak * (h - 22) - 4;
      roundRect(ctx, x, py, bw, 3, 2); ctx.fill();
      // mirror ghost
      ctx.fillStyle = color + '22';
      roundRect(ctx, x, h + 2, bw, Math.min(10, bh * 0.18), 3); ctx.fill();
    }
    void bass;
  };

  Visualizer.prototype.drawWave = function (ctx, w, h) {
    var ribbons = [
      { amp: 1.0, color: this.palette[1] || '#00d4ff', alpha: 0.95, width: 3 },
      { amp: 0.65, color: this.palette[0] || '#7c5cff', alpha: 0.6, width: 2 },
      { amp: 1.3, color: this.palette[2] || '#ff5c8a', alpha: 0.35, width: 6 }
    ];
    var N = 96;
    var wave = this.waveform(N);
    var bands = this.bands(N);
    ribbons.forEach(function (rb, ri) {
      ctx.beginPath();
      for (var i = 0; i <= N; i++) {
        var x = (i / N) * w;
        var t = wave[Math.min(N - 1, i)] - 0.5;
        var idle = Math.sin(this.phase * 1.4 + i * 0.22 + ri * 1.7) * 0.10;
        var energy = bands[Math.min(N - 1, i)] * 0.8 + 0.08;
        var y = h / 2 + (t * 2.2 * rb.amp + idle) * h * 0.32 * Math.max(0.25, energy + 0.3) + Math.sin(this.phase + i * 0.08 + ri) * 4;
        if (i === 0) ctx.moveTo(x, y); else {
          var px = ((i - 1) / N) * w;
          ctx.quadraticCurveTo(px, y, x, y);
        }
      }
      ctx.strokeStyle = rb.color;
      ctx.globalAlpha = rb.alpha;
      ctx.lineWidth = rb.width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.shadowColor = rb.color;
      ctx.shadowBlur = ri === 0 ? 14 : 6;
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.globalAlpha = 1;
    }, this);
  };

  Visualizer.prototype.drawAurora = function (ctx, w, h) {
    var bands = this.bands(64);
    var layers = 3;
    for (var L = 0; L < layers; L++) {
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (var i = 0; i <= 64; i++) {
        var x = (i / 64) * w;
        var v = bands[Math.min(63, i)];
        var y = h * (0.72 - L * 0.16) - v * h * 0.42 - Math.sin(this.phase * (0.7 + L * 0.25) + i * 0.18 + L * 2.1) * 12;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      var grad = ctx.createLinearGradient(0, 0, 0, h);
      var col = this.palette[L % this.palette.length];
      grad.addColorStop(0, col + 'cc');
      grad.addColorStop(1, col + '08');
      ctx.fillStyle = grad;
      ctx.globalAlpha = L === 0 ? 0.75 : 0.45;
      ctx.fill();
      ctx.globalAlpha = 1;
      // crest glow line
      ctx.beginPath();
      for (var j = 0; j <= 64; j++) {
        var x2 = (j / 64) * w;
        var v2 = bands[Math.min(63, j)];
        var y2 = h * (0.72 - L * 0.16) - v2 * h * 0.42 - Math.sin(this.phase * (0.7 + L * 0.25) + j * 0.18 + L * 2.1) * 12;
        if (j === 0) ctx.moveTo(x2, y2); else ctx.lineTo(x2, y2);
      }
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.6;
      ctx.shadowColor = col; ctx.shadowBlur = 10;
      ctx.stroke();
      ctx.shadowBlur = 0;
    }
  };

  Visualizer.prototype.drawOrb = function (ctx, w, h) {
    var cx = w / 2, cy = h / 2;
    var radius = Math.min(w, h) * 0.38;
    var COUNT = 72;
    var vals = this.bands(COUNT);
    for (var i = 0; i < COUNT; i++) {
      var a = (i / COUNT) * Math.PI * 2 - Math.PI / 2;
      var v = Math.max(0.04, vals[i]);
      var len = 6 + v * radius * 0.55;
      var x1 = cx + Math.cos(a) * (radius + 6);
      var y1 = cy + Math.sin(a) * (radius + 6);
      var x2 = cx + Math.cos(a) * (radius + 6 + len);
      var y2 = cy + Math.sin(a) * (radius + 6 + len);
      ctx.beginPath();
      ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
      ctx.strokeStyle = this.palette[i % this.palette.length];
      ctx.lineWidth = 3.5;
      ctx.lineCap = 'round';
      ctx.globalAlpha = 0.35 + v * 0.65;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // inner pulsing ring
    var bass = this.engine ? this.engine.getBassEnergy() : 0.05;
    ctx.beginPath();
    ctx.arc(cx, cy, radius + 2 + bass * 5, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,' + (0.12 + bass * 0.25) + ')';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  };

  function roundRect(ctx, x, y, w, h, r) {
    var radii = Array.isArray(r) ? r : [r, r, r, r];
    ctx.beginPath();
    ctx.moveTo(x + radii[0], y);
    ctx.lineTo(x + w - radii[1], y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radii[1]);
    ctx.lineTo(x + w, y + h - radii[3]);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radii[2], y + h);
    ctx.lineTo(x + radii[2], y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radii[3]);
    ctx.lineTo(x, y + radii[3]);
    ctx.quadraticCurveTo(x, y, x + radii[0], y);
    ctx.closePath();
  }

  Visualizer.MODES = MODES;
  window.AuroraVisualizer = Visualizer;
})(window);
