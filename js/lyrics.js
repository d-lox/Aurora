/* Aurora — lyrics.js
   Synced .lrc parser, plain-text fallback, auto-scroll, click-to-seek. */
(function (window) {
  'use strict';

  function parseTimeTag(tag) {
    // [mm:ss.xx] or [mm:ss]
    var m = /(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?/.exec(tag);
    if (!m) return null;
    var mm = parseInt(m[1], 10);
    var ss = parseInt(m[2], 10);
    var frac = 0;
    if (m[3]) {
      var f = m[3];
      frac = parseInt(f, 10) / Math.pow(10, f.length);
    }
    return mm * 60 + ss + frac;
  }

  function parseLRC(text) {
    if (!text) return [];
    var lines = text.split(/\r?\n/);
    var out = [];
    lines.forEach(function (line) {
      var tags = [];
      var rest = line;
      var m;
      var re = /\[(\d{1,2}:\d{2}(?:[.:]\d{1,3})?)\]/g;
      var lastIndex = 0;
      while ((m = re.exec(line)) !== null) {
        var t = parseTimeTag(m[1]);
        if (t !== null) tags.push(t);
        lastIndex = re.lastIndex;
      }
      rest = line.slice(lastIndex);
      if (tags.length && rest !== undefined) {
        tags.forEach(function (t) { out.push({ time: t, text: rest.trim() }); });
      } else if (tags.length === 0 && line.trim() && !/^\[(ti|ar|al|by|offset|length|re|ve):/i.test(line.trim())) {
        // plain line without timestamp — appended with NaN time, handled as plain
      }
    });
    out.sort(function (a, b) { return a.time - b.time; });
    return out.filter(function (l) { return l.text !== undefined; });
  }

  function parsePlain(text) {
    if (!text) return [];
    return text.split(/\r?\n/).map(function (line, i) {
      return { time: i * 4, text: line.trim() };
    }).filter(function (l) { return l.text; });
  }

  function isSynced(text) {
    if (!text) return false;
    return /\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]/.test(text);
  }

  function LyricsView(container, onSeek) {
    this.container = container;
    this.onSeek = onSeek || function () {};
    this.lines = [];
    this.activeIndex = -1;
    this.synced = false;
    this.autoScrollUntil = 0;
    this._userScrolled = false;
    this._scrollTimer = null;
    if (container) {
      var self = this;
      container.addEventListener('scroll', function () {
        self._userScrolled = true;
        self.autoScrollUntil = Date.now() + 4000;
        var chip = document.getElementById('lyricsResumeChip');
        if (chip) chip.classList.add('show');
        clearTimeout(self._scrollTimer);
        self._scrollTimer = setTimeout(function () {
          self._userScrolled = false;
          self.autoScrollUntil = 0;
          if (chip) chip.classList.remove('show');
          self.scrollToActive(true);
        }, 4500);
      }, { passive: true });
    }
  }

  LyricsView.prototype.setLyrics = function (track) {
    this.lines = [];
    this.activeIndex = -1;
    this.synced = false;
    this._userScrolled = false;
    if (!this.container) return;
    this.container.innerHTML = '';
    var raw = track && track.lrcText ? track.lrcText : '';
    if (raw && isSynced(raw)) {
      this.synced = true;
      this.lines = parseLRC(raw);
    } else if (raw && raw.trim()) {
      this.synced = false;
      this.lines = parsePlain(raw);
    } else {
      this.container.innerHTML =
        '<div class="lyrics-empty"><div class="lyrics-empty-icon">♪</div>' +
        '<p>No lyrics for this track yet.</p>' +
        '<p class="dim">Import a matching .lrc file alongside your audio, or drop one in Settings → Lyrics.</p></div>';
      return;
    }
    if (!this.lines.length) {
      this.container.innerHTML = '<div class="lyrics-empty"><p>No lyrics found.</p></div>';
      return;
    }
    var frag = document.createDocumentFragment();
    var self = this;
    this.lines.forEach(function (line, idx) {
      var el = document.createElement('button');
      el.type = 'button';
      el.className = 'lyric-line' + (self.synced ? '' : ' plain');
      el.textContent = line.text || '♪';
      el.dataset.index = idx;
      el.dataset.time = line.time;
      el.addEventListener('click', function () {
        if (self.synced) self.onSeek(line.time);
      });
      frag.appendChild(el);
    });
    this.container.appendChild(frag);
  };

  LyricsView.prototype.activeForTime = function (t) {
    if (!this.synced || !this.lines.length) return -1;
    var idx = -1;
    for (var i = 0; i < this.lines.length; i++) {
      if (this.lines[i].time <= t + 0.05) idx = i; else break;
    }
    return idx;
  };

  LyricsView.prototype.update = function (currentTime) {
    if (!this.container || !this.synced || !this.lines.length) return;
    var idx = this.activeForTime(currentTime);
    if (idx === this.activeIndex) return;
    var prev = this.container.querySelector('.lyric-line.active');
    if (prev) prev.classList.remove('active');
    this.activeIndex = idx;
    if (idx < 0) return;
    var el = this.container.children[idx];
    if (!el) return;
    el.classList.add('active');
    // neighbours get 'near' for gentler dim
    Array.prototype.forEach.call(this.container.children, function (child, i) {
      child.classList.toggle('near', Math.abs(i - idx) === 1);
    });
    if (!this._userScrolled && Date.now() > this.autoScrollUntil) this.scrollToActive(false);
  };

  LyricsView.prototype.scrollToActive = function (instant) {
    if (!this.container || this.activeIndex < 0) return;
    var el = this.container.children[this.activeIndex];
    if (!el) return;
    var top = el.offsetTop - this.container.clientHeight / 2 + el.clientHeight / 2;
    this.container.scrollTo({ top: Math.max(0, top), behavior: instant ? 'auto' : 'smooth' });
  };

  LyricsView.prototype.resumeAutoScroll = function () {
    this._userScrolled = false;
    this.autoScrollUntil = 0;
    var chip = document.getElementById('lyricsResumeChip');
    if (chip) chip.classList.remove('show');
    this.scrollToActive(true);
  };

  window.AuroraLyrics = {
    parseLRC: parseLRC,
    parsePlain: parsePlain,
    isSynced: isSynced,
    LyricsView: LyricsView
  };
})(window);
