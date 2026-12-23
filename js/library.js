/* Aurora — library.js
   LocalProvider: IndexedDB store for tracks/playlists, lightweight pure-JS
   tag parsing (ID3v2 / FLAC Vorbis), album-art + palette extraction, demo tracks.
   StreamProvider: stub interface for future online streams in the same queue/UI. */
(function (window) {
  'use strict';

  var DB_NAME = 'aurora-db';
  var DB_VERSION = 1;

  function openDB() {
    return new Promise(function (resolve, reject) {
      var req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains('tracks')) db.createObjectStore('tracks', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('playlists')) db.createObjectStore('playlists', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }

  function tx(storeNames, mode, fn) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var t = db.transaction(storeNames, mode || 'readonly');
        var result;
        t.oncomplete = function () { resolve(result); };
        t.onerror = function () { reject(t.error); };
        t.onabort = function () { reject(t.error || new Error('transaction aborted')); };
        result = fn(t);
      });
    });
  }

  function reqToPromise(req) {
    return new Promise(function (resolve, reject) {
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }

  function uid(prefix) {
    return (prefix || 't') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 9);
  }

  function extOf(name) {
    var m = /\.([a-z0-9]+)$/i.exec(name || '');
    return m ? m[1].toLowerCase() : '';
  }

  var FORMAT_NAMES = {
    mp3: 'MP3', wav: 'WAV', flac: 'FLAC', m4a: 'M4A', mp4: 'M4A', aac: 'AAC',
    ogg: 'OGG', oga: 'OGG', opus: 'Opus', alac: 'ALAC', aiff: 'AIFF', webm: 'WebM'
  };

  function parseFilename(name) {
    var clean = (name || 'Unknown').replace(/\.[a-z0-9]+$/i, '').replace(/^\d+\s*[-._]\s*/, '');
    var parts = clean.split(/\s+-\s+/);
    if (parts.length >= 2) return { title: parts[1].trim(), artist: parts[0].trim() };
    return { title: clean.trim() || 'Unknown Title', artist: 'Unknown Artist' };
  }

  /* ---------- ID3v2 (minimal TIT2/TPE1/TALB/TCON/TYER/APIC) ---------- */
  function synchsafe(bytes, off) {
    return ((bytes[off] & 0x7f) << 21) | ((bytes[off + 1] & 0x7f) << 14) |
           ((bytes[off + 2] & 0x7f) << 7) | (bytes[off + 3] & 0x7f);
  }

  function decodeText(bytes, encoding) {
    try {
      if (encoding === 0) return new TextDecoder('iso-8859-1').decode(bytes);
      if (encoding === 1) {
        // UTF-16 with BOM
        var s = new TextDecoder('utf-16le').decode(bytes);
        return s.replace(/^\uFEFF/, '');
      }
      if (encoding === 2) return new TextDecoder('utf-16be').decode(bytes);
      return new TextDecoder('utf-8').decode(bytes);
    } catch (e) { return ''; }
  }

  function parseID3(buffer) {
    var out = {};
    var b = new Uint8Array(buffer);
    if (b.length < 10 || b[0] !== 0x49 || b[1] !== 0x44 || b[2] !== 0x33) return out;
    var version = b[3];
    var size = synchsafe(b, 6);
    var off = 10;
    // Extended header (v3 flag 0x40)
    if ((b[5] & 0x40) && version === 3 && b.length > 14) {
      off += 4 + ((b[10] << 24) | (b[11] << 16) | (b[12] << 8) | b[13]);
    }
    var end = Math.min(b.length, 10 + size);
    while (off + 10 <= end) {
      var id = String.fromCharCode(b[off], b[off + 1], b[off + 2], b[off + 3]);
      if (!id.trim()) break;
      var frameSize = version >= 4 ? synchsafe(b, off + 4)
        : ((b[off + 4] << 24) | (b[off + 5] << 16) | (b[off + 6] << 8) | b[off + 7]);
      var dataOff = off + 10;
      var dataEnd = Math.min(end, dataOff + frameSize);
      var data = b.subarray(dataOff, dataEnd);
      if (id === 'TIT2') out.title = decodeText(data.subarray(1), data[0]).split('\0')[0].trim();
      else if (id === 'TPE1' || id === 'TPE2') out.artist = decodeText(data.subarray(1), data[0]).split('\0')[0].trim();
      else if (id === 'TALB') out.album = decodeText(data.subarray(1), data[0]).split('\0')[0].trim();
      else if (id === 'TCON') out.genre = decodeText(data.subarray(1), data[0]).split('\0')[0].trim();
      else if (id === 'TYER' || id === 'TDRC') out.year = decodeText(data.subarray(1), data[0]).split('\0')[0].trim();
      else if (id === 'APIC' && data.length > 10) {
        var enc = data[0];
        var mimeEnd = -1;
        for (var i = 1; i < data.length - 1; i++) { if (data[i] === 0 && data[i + 1] === 0) { mimeEnd = i; break; } if (data[i] === 0 && enc !== 1 && enc !== 2) { mimeEnd = i; break; } }
        if (mimeEnd > 0) {
          var mime = new TextDecoder('ascii').decode(data.subarray(1, mimeEnd)).toLowerCase();
          var picStart = mimeEnd + 1 + ((enc === 1 || enc === 2) ? 1 : 1); // + picture type, then description nul
          // description is nul-terminated (1 byte for 8-bit enc, 2 for UTF-16)
          var descStart = mimeEnd + 2; // mime nul + picture type
          var descEnd = descStart;
          if (enc === 1 || enc === 2) { while (descEnd + 1 < data.length && !(data[descEnd] === 0 && data[descEnd + 1] === 0)) descEnd += 2; picStart = descEnd + 2; }
          else { while (descEnd < data.length && data[descEnd] !== 0) descEnd++; picStart = descEnd + 1; }
          if (picStart < data.length) {
            var imgBytes = data.subarray(picStart);
            var mimeOut = mime.indexOf('png') >= 0 ? 'image/png' : 'image/jpeg';
            out.artBlob = new Blob([imgBytes], { type: mimeOut });
          }
        }
      }
      if (frameSize <= 0) break;
      off = dataOff + frameSize;
    }
    return out;
  }

  /* ---------- FLAC STREAMINFO + Vorbis comment (minimal) ---------- */
  function parseFLAC(buffer) {
    var out = {};
    var b = new Uint8Array(buffer);
    if (b.length < 8 || b[0] !== 0x66 || b[1] !== 0x4c || b[2] !== 0x61 || b[3] !== 0x43) return out;
    var off = 4;
    while (off + 4 <= b.length) {
      var last = (b[off] & 0x80) !== 0;
      var type = b[off] & 0x7f;
      var len = (b[off + 1] << 16) | (b[off + 2] << 8) | b[off + 3];
      var start = off + 4;
      if (type === 0 && len >= 18) {
        // STREAMINFO: sampleRate 20 bits @10, bps 5 bits @... bps = ((byte12 &1)<<4)|(byte13>>4)+1
        out.sampleRate = (b[start + 10] << 12) | (b[start + 11] << 4) | (b[start + 12] >> 4);
        out.bits = (((b[start + 12] & 0x01) << 4) | (b[start + 13] >> 4)) + 1;
      } else if (type === 4) {
        var block = b.subarray(start, start + len);
        try {
          var p = 8; // vendor length + string
          var vendorLen = block[0] | (block[1] << 8) | (block[2] << 16) | (block[3] << 24);
          p = 4 + vendorLen + 4;
          var count = block[p - 4] | (block[p - 3] << 8) | (block[p - 2] << 16) | (block[p - 1] << 24);
          var dec = new TextDecoder('utf-8');
          for (var i = 0; i < count && p + 4 <= block.length; i++) {
            var sl = block[p] | (block[p + 1] << 8) | (block[p + 2] << 16) | (block[p + 3] << 24);
            p += 4;
            var str = dec.decode(block.subarray(p, p + sl));
            p += sl;
            var eq = str.indexOf('=');
            if (eq > 0) {
              var k = str.slice(0, eq).toUpperCase();
              var v = str.slice(eq + 1).trim();
              if (k === 'TITLE') out.title = v;
              else if (k === 'ARTIST' || k === 'ALBUMARTIST') out.artist = v;
              else if (k === 'ALBUM') out.album = v;
              else if (k === 'GENRE') out.genre = v;
              else if (k === 'DATE' || k === 'YEAR') out.year = v;
            }
          }
        } catch (e) { /* keep defaults */ }
      }
      off = start + len;
      if (last) break;
    }
    return out;
  }

  /* ---------- WAV header ---------- */
  function parseWAV(buffer) {
    var out = {};
    var b = new Uint8Array(buffer);
    if (b.length < 44) return out;
    var s = function (o, n) { var t = ''; for (var i = 0; i < n; i++) t += String.fromCharCode(b[o + i]); return t; };
    if (s(0, 4) !== 'RIFF') return out;
    out.sampleRate = b[24] | (b[25] << 8) | (b[26] << 16) | (b[27] << 24);
    out.bits = b[34] | (b[35] << 8);
    out.channels = b[22] | (b[23] << 8);
    return out;
  }

  function loadDuration(blob) {
    return new Promise(function (resolve) {
      var url = URL.createObjectURL(blob);
      var a = new Audio();
      a.preload = 'metadata';
      var done = function (d) { URL.revokeObjectURL(url); resolve(d || 0); };
      a.onloadedmetadata = function () { done(isFinite(a.duration) ? a.duration : 0); };
      a.onerror = function () { done(0); };
      a.src = url;
      setTimeout(function () { done(0); }, 6000);
    });
  }

  function downscaleArt(blob, max) {
    return new Promise(function (resolve) {
      var url = URL.createObjectURL(blob);
      var img = new Image();
      img.onload = function () {
        try {
          var size = Math.min(max || 400, Math.max(img.naturalWidth, img.naturalHeight) || 400);
          var scale = size / Math.max(img.naturalWidth, img.naturalHeight, 1);
          var w = Math.max(1, Math.round(img.naturalWidth * scale));
          var h = Math.max(1, Math.round(img.naturalHeight * scale));
          var c = document.createElement('canvas'); c.width = w; c.height = h;
          c.getContext('2d').drawImage(img, 0, 0, w, h);
          URL.revokeObjectURL(url);
          resolve(c.toDataURL('image/jpeg', 0.85));
        } catch (e) { URL.revokeObjectURL(url); resolve(null); }
      };
      img.onerror = function () { URL.revokeObjectURL(url); resolve(null); };
      img.src = url;
    });
  }

  function extractPalette(dataUrl, seedText) {
    var FALLBACKS = [
      ['#7c5cff', '#00d4ff', '#ff5c8a'],
      ['#ff5c8a', '#ffb35c', '#7c5cff'],
      ['#00d4ff', '#37ffb0', '#7c5cff'],
      ['#ffb35c', '#ff5c8a', '#00d4ff']
    ];
    function fallback() {
      var h = 0; var s = seedText || 'aurora';
      for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
      return FALLBACKS[h % FALLBACKS.length];
    }
    if (!dataUrl) return Promise.resolve(fallback());
    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () {
        try {
          var S = 48;
          var c = document.createElement('canvas'); c.width = S; c.height = S;
          var ctx = c.getContext('2d', { willReadFrequently: true });
          ctx.drawImage(img, 0, 0, S, S);
          var d = ctx.getImageData(0, 0, S, S).data;
          var buckets = {};
          for (var i = 0; i < d.length; i += 16) {
            var r = d[i], g = d[i + 1], bl = d[i + 2], a = d[i + 3];
            if (a < 200) continue;
            var mx = Math.max(r, g, bl), mn = Math.min(r, g, bl);
            if (mx < 28 || (mx - mn) < 14) continue; // skip near-black/grey
            var key = ((r >> 5) << 6) | ((g >> 5) << 3) | (bl >> 5);
            if (!buckets[key]) buckets[key] = { r: 0, g: 0, b: 0, n: 0 };
            buckets[key].r += r; buckets[key].g += g; buckets[key].b += bl; buckets[key].n++;
          }
          var entries = Object.keys(buckets).map(function (k) { return buckets[k]; })
            .sort(function (x, y) { return y.n - x.n; });
          var picked = [];
          for (var j = 0; j < entries.length && picked.length < 3; j++) {
            var e = entries[j];
            var hex = '#' + [e.r / e.n, e.g / e.n, e.b / e.n].map(function (v) {
              return Math.round(v).toString(16).padStart(2, '0');
            }).join('');
            var tooClose = picked.some(function (p) { return colorDist(p, hex) < 52; });
            if (!tooClose) picked.push(hex);
          }
          while (picked.length < 3) picked.push(fallback()[picked.length]);
          resolve(picked);
        } catch (e2) { resolve(fallback()); }
      };
      img.onerror = function () { resolve(fallback()); };
      img.src = dataUrl;
    });
  }

  function colorDist(h1, h2) {
    function rgb(h) { return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; }
    var a = rgb(h1), b2 = rgb(h2);
    return Math.sqrt((a[0] - b2[0]) ** 2 + (a[1] - b2[1]) ** 2 + (a[2] - b2[2]) ** 2);
  }

  /* ---------- Demo track synthesis (instant test playback, no files needed) ---------- */
  function encodeWAV(samples, sampleRate) {
    var len = samples.length;
    var buffer = new ArrayBuffer(44 + len * 2);
    var v = new DataView(buffer);
    function ws(off, s) { for (var i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i)); }
    ws(0, 'RIFF'); v.setUint32(4, 36 + len * 2, true); ws(8, 'WAVE'); ws(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * 2, true);
    v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    ws(36, 'data'); v.setUint32(40, len * 2, true);
    for (var i = 0; i < len; i++) {
      var s = Math.max(-1, Math.min(1, samples[i]));
      v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return new Blob([buffer], { type: 'audio/wav' });
  }

  function synthDemo(kind, seconds) {
    var sr = 44100;
    var n = Math.floor(sr * seconds);
    var out = new Float32Array(n);
    var chords = kind === 0
      ? [[220.0, 261.63, 329.63], [174.61, 220.0, 261.63], [196.0, 246.94, 293.66], [164.81, 196.0, 246.94]]
      : kind === 1
        ? [[196.0, 246.94, 293.66, 392.0], [220.0, 261.63, 329.63, 440.0], [174.61, 220.0, 261.63, 349.23], [146.83, 220.0, 293.66, 349.23]]
        : [[261.63, 329.63, 392.0], [220.0, 261.63, 329.63], [246.94, 293.66, 369.99], [196.0, 246.94, 293.66]];
    var pent = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
    var chordDur = kind === 1 ? 2 : 4;
    for (var i = 0; i < n; i++) {
      var t = i / sr;
      var ci = Math.floor(t / chordDur) % chords.length;
      var chord = chords[ci];
      var local = t % chordDur;
      var fadeIn = Math.min(1, local / 0.6);
      var fadeOut = Math.min(1, (chordDur - local) / 0.6);
      var env = Math.min(fadeIn, fadeOut);
      var val = 0;
      for (var c = 0; c < chord.length; c++) {
        var f = chord[c];
        val += (Math.sin(2 * Math.PI * f * t) * 0.16 + Math.sin(2 * Math.PI * f * 2 * t) * 0.05 + Math.sin(2 * Math.PI * f * 0.5 * t) * 0.10) * env;
      }
      // gentle arpeggio / melody
      var stepDur = kind === 1 ? 0.5 : 1.0;
      var step = Math.floor(t / stepDur);
      var st = t % stepDur;
      var mf = pent[(step * (kind === 1 ? 2 : 1) + ci) % pent.length];
      if (kind !== 2 || step % 2 === 0) {
        val += Math.sin(2 * Math.PI * mf * t) * 0.10 * Math.exp(-st * (kind === 1 ? 2.2 : 1.1));
      }
      if (kind === 1) val += Math.sin(2 * Math.PI * 55 * t) * 0.12 * (0.6 + 0.4 * Math.sin(2 * Math.PI * 2 * t)); // sub pulse
      out[i] = val * 0.7;
    }
    return encodeWAV(out, sr);
  }

  var DEMO_LYRICS = [
    '[00:02.00]Lights over the harbour, silver on the bay\n[00:06.00]Every colour leaning into day\n[00:10.00]Hold the moment, let it ribbon through\n[00:14.00]Aurora — everything turns new\n[00:18.00]Sing it softly, sing it through the blue\n[00:22.00]Every shadow underneath turns hue'
  ];

  /* ---------- LocalProvider ---------- */
  var LocalProvider = {
    name: 'local',

    async init() {
      await openDB();
      var count = await this.count();
      if (count === 0) await this.seedDemoTracks();
    },

    async count() {
      return tx(['tracks'], 'readonly', function (t) {
        return reqToPromise(t.objectStore('tracks').count());
      });
    },

    async getAllTracks() {
      var tracks = await tx(['tracks'], 'readonly', function (t) {
        return reqToPromise(t.objectStore('tracks').getAll());
      });
      tracks.sort(function (a, b) { return (a.addedAt || 0) - (b.addedAt || 0); });
      return tracks;
    },

    async getTrackBlob(track) {
      if (!track) return null;
      if (track.blob) return track.blob;
      var fresh = await tx(['tracks'], 'readonly', function (t) {
        return reqToPromise(t.objectStore('tracks').get(track.id));
      });
      return fresh ? fresh.blob : null;
    },

    async upsert(track) {
      await tx(['tracks'], 'readwrite', function (t) {
        t.objectStore('tracks').put(track);
      });
    },

    async putTracks(list) {
      var db = await openDB();
      await new Promise(function (resolve, reject) {
        var t = db.transaction('tracks', 'readwrite');
        var store = t.objectStore('tracks');
        list.forEach(function (tr) { store.put(tr); });
        t.oncomplete = resolve; t.onerror = function () { reject(t.error); };
      });
    },

    async deleteTrack(id) {
      await tx(['tracks'], 'readwrite', function (t) { t.objectStore('tracks').delete(id); });
    },

    async clearAll() {
      await tx(['tracks', 'playlists'], 'readwrite', function (t) {
        t.objectStore('tracks').clear();
        t.objectStore('playlists').clear();
      });
    },

    async getPlaylists() {
      var list = await tx(['playlists'], 'readonly', function (t) {
        return reqToPromise(t.objectStore('playlists').getAll());
      });
      list.sort(function (a, b) { return (a.createdAt || 0) - (b.createdAt || 0); });
      return list;
    },

    async savePlaylist(pl) {
      await tx(['playlists'], 'readwrite', function (t) { t.objectStore('playlists').put(pl); });
    },

    async deletePlaylist(id) {
      await tx(['playlists'], 'readwrite', function (t) { t.objectStore('playlists').delete(id); });
    },

    async seedDemoTracks() {
      var defs = [
        { title: 'Aurora Skies', artist: 'Neon Coast', album: 'Midnight Waves', kind: 0, seconds: 28, genre: 'Ambient' },
        { title: 'Glass Horizon', artist: 'Lumen Field', album: 'Refraction', kind: 1, seconds: 24, genre: 'Electronic' },
        { title: 'Slow Orbit', artist: 'Neon Coast', album: 'Midnight Waves', kind: 2, seconds: 26, genre: 'Downtempo' }
      ];
      var tracks = [];
      for (var i = 0; i < defs.length; i++) {
        var d = defs[i];
        var blob = synthDemo(d.kind, d.seconds);
        var palette = await extractPalette(null, d.title + d.artist);
        tracks.push({
          id: 'demo_' + d.kind,
          title: d.title, artist: d.artist, album: d.album, albumArtist: d.artist,
          genre: d.genre, year: '2026',
          format: 'WAV', ext: 'wav', duration: d.seconds, size: blob.size,
          bitrate: 1411, sampleRate: 44100, bits: 16, channels: 1,
          artDataUrl: null, palette: palette,
          blob: blob, isDemo: true,
          lrcText: d.kind === 0 ? DEMO_LYRICS[0] : '',
          folder: 'Demo Tracks',
          source: 'local',
          favorite: false, playCount: 0, lastPlayedAt: 0,
          addedAt: Date.now() + i
        });
      }
      await this.putTracks(tracks);
      return tracks;
    },

    async importFiles(files, lrcFiles) {
      var lrcMap = {};
      (lrcFiles || []).forEach(function (f) {
        lrcMap[f.name.replace(/\.lrc$/i, '').toLowerCase()] = f;
      });
      var imported = [];
      var audioFiles = Array.prototype.slice.call(files || []).filter(function (f) {
        return /^audio\//.test(f.type) || /\.(flac|alac|wav|m4a|mp3|ogg|opus|aac|aif|aiff|webm)$/i.test(f.name);
      });
      for (var i = 0; i < audioFiles.length; i++) {
        var file = audioFiles[i];
        var parsed = {};
        try {
          var head = await file.slice(0, Math.min(file.size, 1024 * 1024)).arrayBuffer();
          var ext = extOf(file.name);
          if (ext === 'flac') parsed = parseFLAC(head);
          else if (ext === 'wav') parsed = parseWAV(head);
          else parsed = parseID3(head);
          if (ext === 'flac' && !parsed.title) {
            var more = parseID3(head);
            Object.keys(more).forEach(function (k) { if (!parsed[k]) parsed[k] = more[k]; });
          }
        } catch (e) { parsed = {}; }

        var fromName = parseFilename(file.name);
        // match .lrc by base name
        var base = file.name.replace(/\.[a-z0-9]+$/i, '').toLowerCase();
        var lrcFile = lrcMap[base] || null;
        var lrcText = '';
        if (lrcFile) { try { lrcText = await lrcFile.text(); } catch (e) { lrcText = ''; } }

        var duration = await loadDuration(file);
        var artDataUrl = null;
        if (parsed.artBlob) artDataUrl = await downscaleArt(parsed.artBlob, 400);
        var palette = await extractPalette(artDataUrl, (parsed.title || fromName.title) + (parsed.artist || fromName.artist));

        var bitrate = parsed.bitrate || 0;
        if (!bitrate && duration > 0 && file.size > 0) bitrate = Math.round((file.size * 8) / duration / 1000);

        var folder = 'Local Files';
        if (file.webkitRelativePath) {
          var parts = file.webkitRelativePath.split('/');
          if (parts.length > 1) folder = parts.slice(0, -1).join('/');
        }

        imported.push({
          id: uid('t'),
          title: parsed.title || fromName.title,
          artist: parsed.artist || fromName.artist,
          album: parsed.album || 'Unknown Album',
          albumArtist: parsed.artist || fromName.artist,
          genre: parsed.genre || '',
          year: parsed.year || '',
          format: FORMAT_NAMES[ext] || ext.toUpperCase(),
          ext: ext,
          duration: duration, size: file.size,
          bitrate: bitrate,
          sampleRate: parsed.sampleRate || 0,
          bits: parsed.bits || 0,
          channels: parsed.channels || 0,
          artDataUrl: artDataUrl, palette: palette,
          blob: file, isDemo: false,
          lrcText: lrcText,
          folder: folder,
          source: 'local',
          favorite: false, playCount: 0, lastPlayedAt: 0,
          addedAt: Date.now()
        });
      }
      if (imported.length) await this.putTracks(imported);
      return imported;
    }
  };

  /* ---------- StreamProvider (stub for future online sources) ---------- */
  var StreamProvider = {
    name: 'stream',
    async search(/* query */) { return []; },
    async resolveStreamUrl(/* track */) { return null; },
    isAvailable() { return false; }
  };

  window.AuroraLibrary = {
    LocalProvider: LocalProvider,
    StreamProvider: StreamProvider,
    extractPalette: extractPalette,
    parseFilename: parseFilename,
    formatBadge: function (track) {
      if (!track) return '';
      var fmt = track.format || 'Audio';
      if ((track.ext === 'flac' || track.format === 'FLAC') && track.bits && track.sampleRate) {
        return 'FLAC • ' + track.bits + '-bit / ' + (track.sampleRate / 1000) + ' kHz';
      }
      if ((track.ext === 'alac' || track.format === 'ALAC') && track.bits && track.sampleRate) {
        return 'ALAC • ' + track.bits + '-bit / ' + (track.sampleRate / 1000) + ' kHz';
      }
      if ((track.ext === 'm4a' || track.format === 'M4A') && track.bits && track.sampleRate) {
        return 'M4A • Lossless • ' + track.bits + '-bit / ' + (track.sampleRate / 1000) + ' kHz';
      }
      if (track.format === 'M4A' || track.format === 'AAC') {
        return track.bitrate ? fmt + ' • ' + track.bitrate + ' kbps' : fmt + ' • Lossless';
      }
      if (track.sampleRate && track.bits && (track.format === 'WAV' || track.format === 'AIFF')) {
        return fmt + ' • ' + track.bits + '-bit / ' + (track.sampleRate / 1000) + ' kHz';
      }
      if (track.bitrate) return fmt + ' • ' + track.bitrate + ' kbps';
      if (track.sampleRate) return fmt + ' • ' + (track.sampleRate / 1000) + ' kHz';
      return fmt;
    }
  };
})(window);
