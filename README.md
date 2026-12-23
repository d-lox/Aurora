# Aurora Music

A flagship, Apple Music–inspired (and cleaner) lossless music player for Android — hardware-accelerated, OLED-friendly, and built as a zero-dependency web app ready to wrap as an APK with Capacitor.

![Aurora logo](assets/logo.svg)

## Features

- **Lossless-ready audio pipeline** — `<audio>` → preamp → 10-band EQ → soft limiter → FFT analyser → output, at the device's native sample rate. Formats: MP3, M4A/AAC/ALAC (where the WebView supports it), FLAC, WAV, OGG, Opus.
- **10-band EQ** (32 Hz – 16 kHz) with presets — Flat, Audiophile, Bass Boost, Vocal, Electronic, Late Night — plus saveable custom profiles and a clipping-safe limiter.
- **Audio quality badge** — e.g. `FLAC • 24-bit / 96 kHz`, read from ID3/FLAC/WAV headers and file metadata, with MediaSession lock-screen/headphone controls.
- **5 real-time visualisers** at 60 fps — Bars, Wave/Ribbon, Aurora Mesh, Orb/Pulse, Off — driven by a real FFT analyser, DPR-aware, and auto-paused when backgrounded.
- **Dynamic ambient lighting** — dominant colours are extracted from album art and rendered as slow GPU mesh gradients behind Now Playing, the mini-player and the home screen. Optional **beat-reactive glow** pulses with 20–120 Hz sub-bass.
- **Synced lyrics** — `.lrc` parsing, word-bright active line with soft blur on inactive lines, centred auto-scroll that pauses when you scroll manually, and click-any-line-to-seek.
- **Library** — Recently Played, Songs, Albums, Artists, Playlists, Folders, instant search across titles/artists/albums/formats, favourites, queue with play-next.
- **Gestures** — swipe down to close Now Playing; swipe left/right on artwork or the mini-player to skip.
- **Offline-first PWA** — `manifest.json` + service-worker app-shell cache; music files are stored on-device in IndexedDB. No CDNs, no tracking, no build step for the web version.

Three demo tracks (synthesised ambient/electronic loops with synced lyrics) are seeded on first launch so you can test playback, EQ, visualisers and lyrics instantly — no files needed.

## Project structure

```
index.html            App shell: Home / Library / Search / Settings, Now Playing, mini-player
css/styles.css        Design tokens, liquid glass, ambient mesh, spring motion
js/library.js         IndexedDB library, ID3/FLAC/WAV tag parsing, art + palette extraction
js/audio-engine.js    Web Audio pipeline: EQ, preamp, limiter, FFT, crossfade, MediaSession
js/visualizer.js      Canvas visualisers (Bars / Wave / Aurora / Orb / Off)
js/lyrics.js          .lrc parser, auto-scroll engine, click-to-seek
js/app.js             State, routing, gestures, sheets, import, ambient/beat engine
assets/logo.svg       Aurora logo (also used as favicon / PWA icon)
manifest.json, sw.js  PWA installability + offline shell
.github/workflows/    GitHub Actions workflow that builds a debug APK
```

## Run locally

No build step and no dependencies. Any static server works (a service worker needs http/https, not `file://`):

```bash
cd Aurora
python3 -m http.server 5173
# open http://localhost:5173
```

Then import music with **Import Music** (or drag & drop files anywhere), or just press play on a demo track.

> Note: ALAC/M4A and some Opus/AAC decoding depends on the browser/WebView codec support on the device — MP3, WAV and FLAC play everywhere.

## Build an Android APK

Aurora wraps with [Capacitor](https://capacitorjs.com/):

### Option A — GitHub Actions (push and download the APK)

1. Push this folder to a GitHub repository (keep `.github/workflows/build-android.yml`).
2. Open the **Actions** tab → **Build Android APK** → **Run workflow** (or just push to `main`).
3. When it finishes, download the `aurora-debug-apk` artefact and install `app-debug.apk` on your phone.

### Option B — Locally

```bash
npm install
npx cap add android   # once
npx cap sync android
npx cap open android  # then Run ▶ in Android Studio, or:
cd android && ./gradlew assembleDebug
# APK: android/app/build/outputs/apk/debug/app-debug.apk
```

`capacitor.config.json` uses app id `com.aurora.music` — change it before publishing to the Play Store, and add a signed release build in the workflow when you're ready.

## Future online streaming

`js/library.js` exposes a unified provider interface: `LocalProvider` (implemented, IndexedDB-backed) and a `StreamProvider` stub with `search()` / `resolveStreamUrl()`. Online tracks resolve to a `streamUrl` and flow through the same queue, EQ, visualiser and lyrics pipeline with no UI changes.

## Shortcuts

`Space` play/pause · `←`/`→` prev/next · `Esc` close sheets/Now Playing · tap a lyric line to seek.
