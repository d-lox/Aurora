Aurora

A cinematic, offline-first music player for Android with album-art-driven visuals, synchronised lyrics, beat-reactive gradients, optional beat haptics and extensive personalisation.

Aurora plays music stored on the device. It contains no advertising, analytics, account system or microphone access. Playback analysis is performed locally from decoded PCM audio supplied by Media3.

Project Status

Aurora is under active development.

The implementation is being built in stages so that the project remains compilable after each stage:

1. Android project and dependency setup
2. Local music library and Room cache
3. Media3 playback service and persistent queue
4. Core Compose interface
5. Album-art colour extraction and ambient background
6. PCM beat analysis and reactive visualiser
7. Lyrics, haptics, equaliser and advanced settings
8. Widgets, backup, metadata tools and final optimisation

The first development priority is a stable music player. Experimental visual and audio-processing features are added only after playback, permissions and foreground-service behaviour work correctly.

Core Features

Offline Music Library

• Scans local audio through Android MediaStore
• Supports MP3, AAC, M4A, ALAC, FLAC, WAV, OGG and Opus where supported by the device and Media3
• Browses songs, albums, artists and playlists
• Favorites collection
• Recently added collection
• Most-played collection
• Search and sorting
• Configurable minimum track duration
• Included and excluded folders
• Manual rescan and optional startup scan
• Room-backed library cache
• Filename fallback when title metadata is missing

Playback

• Media3 ExoPlayer
• MediaSessionService for background playback
• Notification and lock-screen controls
• Persistent queue
• Queue reordering and removal
• Play next and add to queue
• Shuffle and repeat modes
• Resume position
• Audio-focus handling
• Pause when headphones are disconnected
• Optional Bluetooth reconnection resume
• Playback speed
• Sleep timer
• Gapless playback where the source and device support it
• Optional crossfade
• Optional silence skipping
• ReplayGain and volume-normalisation extension points

Now Playing

• Large rounded album artwork
• Animated artwork transition
• Song title and artist
• Smooth playback progress
• Queue bottom sheet
• Lyrics view
• Swipe gestures
• Spring-based motion
• Persistent mini player
• Album-art-driven ambient background
• Music-reactive visualiser

Aurora Visual System

Aurora’s visualiser is designed around the current album cover rather than using unrelated colours.

For every track with artwork, Aurora will:

1. Load the cover image.
2. Extract dominant, vibrant and muted colours.
3. Reduce excessive saturation.
4. Build a soft palette suitable for a dark interface.
5. Crossfade from the previous song’s palette.
6. Feed decoded audio into the beat engine.
7. Map bass, midrange and treble energy to visual movement.
8. Apply beat strength to brightness, scale and gradient position.
9. Fall back to calm animation when no reliable beat is detected.

Planned visualiser styles:

• Aurora bars
• Flowing waveform
• Album-colour orbs
• Circular spectrum
• Halo around the album cover
• Particle constellation

The default style is Album Halo. It forms a soft spectrum around the cover, uses colours extracted from that cover and reacts gently to the music without hiding the interface.

Beat Engine

Aurora analyses decoded playback audio. It never records from the microphone.

The custom Media3 audio processor will:

• Receive PCM samples from the playback pipeline
• Support negotiated PCM 16-bit and float input
• Reuse preallocated buffers on the audio thread
• Convert samples into a mono analysis stream
• Apply a window function
• Run a lightweight FFT
• Calculate bass, midrange and treble levels
• Calculate spectral flux
• Compare flux against an adaptive threshold
• Emit beat strength from 0.0 to 1.0
• Expose smoothed energy for animations
• Fall back to slow ambient motion when beat confidence is low

Heavy calculations, object allocation and UI work must not occur directly on the real-time audio thread.

Safety: Visual reactions are capped at three strong pulses per second. Brightness changes are limited per frame. Reduce Motion disables pulsing and slows ambient movement.

Lyrics

Lyrics source priority:

1. Embedded synchronised lyrics
2. Matching local .lrc file
3. Embedded plain lyrics
4. Optional LRCLIB lookup

Lyrics features include:

• Standard LRC parsing
• Enhanced or word-timed LRC extension point
• Smooth active-line scrolling
• Active-line highlighting
• Faded surrounding lines
• Tap a line to seek
• Configurable text size
• Alignment controls
• Timing offset
• Room-backed online lyrics cache
• Wi-Fi-only online lookup by default

Online lyrics are optional and can be disabled completely.

Beat Haptics

Beat haptics are disabled by default.

When enabled, Aurora can:

• Vibrate on strong beats only
• Vibrate on every detected beat
• Scale amplitude using beat strength
• Operate only while the screen is on
• Operate only while headphones are connected
• Turn off automatically at low battery
• Apply a separate timing offset
• Fall back safely when amplitude control is unavailable

Timing offsets are stored separately for:

• Device speaker
• Wired headphones
• USB audio
• Individual Bluetooth devices, identified by the device information Android makes available

Android does not publicly expose the active Bluetooth codec reliably. Aurora will not claim to detect LDAC, Samsung Seamless Codec or another negotiated codec. It can instead provide a guide to the Bluetooth codec controls in Developer Options.

Equaliser

Where supported by the device, Aurora will provide:

• System Equalizer integration
• BassBoost
• Virtualizer
• Flat preset
• Bass preset
• Vocal preset
• Treble preset
• Custom band levels

Audio effects vary by manufacturer and output route. The interface must disable unavailable controls instead of crashing.

Design Direction

Aurora uses a dark, glassy and cinematic interface.

Design principles:

• Album artwork remains the visual focus
• Muted colours rather than harsh neon
• Rounded surfaces with restrained blur
• Large touch targets
• Minimal clutter
• Smooth transitions
• Edge-to-edge layouts
• AMOLED mode
• Accessible contrast
• Full Reduce Motion support

Primary navigation:

• Home
• Library
• Playlists
• Settings

The mini player remains visible above the navigation bar whenever a queue is active.

Supplied Image Assets

Two supplied files are used by the project:

File	Purpose	Planned Android destination
h.png	Main app icon source	Used to produce adaptive launcher icon foreground assets
nh.png	Transparent Aurora artwork	app/src/main/res/drawable-nodpi/nh.png

App Icon Handling

h.png is the source artwork for Aurora’s launcher icon. Android adaptive icons normally require separate foreground and background layers, so the source image will be converted into appropriately padded launcher resources.

Generated launcher resource groups will include:

• mipmap-anydpi-v26
• mipmap-hdpi
• mipmap-mdpi
• mipmap-xhdpi
• mipmap-xxhdpi
• mipmap-xxxhdpi

The icon must keep important artwork inside Android’s adaptive-icon safe zone so Samsung launchers do not crop it.

Transparent Artwork Handling

nh.png will be used inside the app where Aurora branding is useful, including:

• Splash screen branding
• Empty-library state
• About screen
• Optional fallback artwork treatment

It will not replace album covers during normal playback unless no embedded or MediaStore artwork is available.

Important: Android resource filenames must contain only lowercase letters, numbers and underscores. The existing names h.png and nh.png are valid.

Technology Stack

Area	Technology
Language	Kotlin
Interface	Jetpack Compose and Material 3
Playback	AndroidX Media3 ExoPlayer
Background playback	Media3 MediaSessionService
Local database	Room
Settings	Preferences DataStore
Images	Coil
Colour extraction	AndroidX Palette
Concurrency	Kotlin coroutines and Flow
Navigation	Navigation Compose
Local media discovery	Android MediaStore
Networking	Small HTTP client used only for optional lyrics
Build configuration	Gradle Kotlin DSL and version catalog

Aurora is a single-module Android application.

Android Support

• Minimum SDK: Android 8.0, API 26
• Primary test device: Samsung Galaxy S25
• Compile SDK: latest stable SDK installed for the selected Android Gradle Plugin
• Target SDK: latest stable target supported by the selected toolchain
• Orientation: phone-first, responsive layouts
• Theme: system, light, dark and AMOLED
• Navigation: predictive-back compatible
• Window layout: edge-to-edge

The exact compile SDK and dependency versions are pinned in the version catalog so every generated file uses the same compatible toolchain.

Permissions

Aurora requests only permissions required by enabled features.

Permission	Reason
READ_MEDIA_AUDIO	Read local music on Android 13 and newer
READ_EXTERNAL_STORAGE	Read local music on supported older Android versions
POST_NOTIFICATIONS	Show playback notification on Android 13 and newer
FOREGROUND_SERVICE	Run background playback
FOREGROUND_SERVICE_MEDIA_PLAYBACK	Declare media playback foreground-service use
VIBRATE	Optional beat-synchronised haptics
INTERNET	Optional LRCLIB lyrics lookup
ACCESS_NETWORK_STATE	Enforce Wi-Fi-only lyrics lookup

Aurora does not request microphone permission.

Storage permission is requested only when needed and includes a clear explanation. A denied permission must lead to a recoverable empty-library screen rather than a crash.

Project Structure

• app/src/main/java/.../aurora/
  • AuroraApplication.kt
  • MainActivity.kt
  • data/
    • Room database
    • entities
    • DAOs
    • repositories
    • MediaStore scanner
  • player/
    • playback service
    • media-session callback
    • queue manager
    • playback connection
  • audio/
    • beat audio processor
    • FFT
    • beat detector
    • audio-level state
    • equaliser controller
    • haptic controller
  • lyrics/
    • LRC parser
    • lyrics models
    • embedded lyrics reader
    • local LRC resolver
    • LRCLIB client
  • settings/
    • DataStore models
    • settings repository
    • presets
    • import and export
  • ui/
    • navigation
    • theme
    • reusable components
    • ambient background
    • visualisers
    • screens
  • widget/
    • home-screen widget
• app/src/main/res/
  • drawable/
  • drawable-nodpi/nh.png
  • mipmap-*/
  • values/
  • xml/
• gradle/libs.versions.toml
• build.gradle.kts
• settings.gradle.kts
• README.md

Settings

Aurora settings are grouped into:

• Library
• Playback
• Appearance
• Ambient
• Beat Sync
• Visualiser
• Vibration
• Lyrics
• Notification
• Storage
• About

Each section includes a Reset section action.

The settings interface provides:

• Basic view
• Advanced view
• Search
• Live ambient preview
• Live beat-reaction preview
• JSON settings backup
• JSON settings restore
• Full reset

Presets

Preset	Visual response	Visualiser	Haptics	Battery use
Chill	Slow and soft	Flowing waveform	Off	Low
Party	Stronger beat response	Album Halo	Optional strong beats	High
Focus	Minimal movement	Off or subtle bars	Off	Low
Battery Saver	Static or very slow	Off	Off	Lowest
Custom	User controlled	User controlled	User controlled	Depends on settings

Build Instructions

Requirements

• A computer running Windows, macOS or Linux
• Latest stable Android Studio
• JDK bundled with Android Studio
• Android SDK platform selected by the project
• Samsung Galaxy S25 or an Android emulator
• USB cable for physical-device testing
• At least one local audio file on the test device

No previous programming experience is required, but files must be placed at the exact paths shown in each implementation step.

Open the Project

1. Install and open Android Studio.
2. Select Open.
3. Choose the root Aurora folder.
4. Wait for Gradle synchronisation to finish.
5. If Android Studio asks to install an SDK, select Install.
6. Do not manually upgrade dependencies unless the project instructions explicitly request it.

Expected result: Android Studio finishes indexing without red Gradle errors.

Add the Supplied Images

1. Copy nh.png to app/src/main/res/drawable-nodpi/nh.png.
2. Keep h.png available in the project root temporarily.
3. Replace generated launcher assets with the icon files supplied during the icon implementation stage.
4. Confirm both filenames remain lowercase.

Expected result: nh.png appears in Android Studio under app > res > drawable-nodpi.

Run on the Galaxy S25

1. On the phone, open Settings > About phone > Software information.
2. Tap Build number seven times.
3. Return to Settings and open Developer options.
4. Enable USB debugging.
5. Connect the phone to the computer.
6. Approve the debugging prompt on the phone.
7. Select the Galaxy S25 in Android Studio’s device menu.
8. Click Run.

Expected result: Aurora installs and opens on the phone.

Grant Music Access

On first launch:

1. Tap Allow music access.
2. Approve the Android audio permission.
3. Tap Scan library if scanning does not start automatically.
4. Wait until the song count appears.

Notification permission is requested separately when playback notification support is first needed.

Samsung Battery Configuration

For reliable background playback on One UI:

1. Open the Aurora settings screen.
2. Select Playback > Battery usage help.
3. Open Android’s app battery settings.
4. Select Unrestricted.
5. Remove Aurora from sleeping and deep-sleeping app lists if Samsung has added it.

Aurora can guide the user to the relevant system screen, but it cannot silently change this setting.

Development Rules

All implementation stages follow these rules:

1. Every file is supplied with its full project path.
2. Existing files are replaced only when explicitly stated.
3. Code is provided as complete files rather than unexplained fragments.
4. Dependencies are defined centrally in libs.versions.toml.
5. The project should compile after every major stage.
6. Experimental features are isolated behind interfaces or settings.
7. Audio-thread code avoids avoidable allocation and blocking calls.
8. Database and MediaStore operations run outside the main thread.
9. Missing artwork, metadata and audio effects are handled safely.
10. Optional features remain disabled until their dependencies are ready.

Performance Targets

Area	Target
Playback	No interruption during navigation or screen locking
UI	Smooth interaction at the device refresh rate where practical
Beat analysis	No blocking calls or routine allocations in audio processing
Library scan	Background execution with visible progress
Artwork	Memory-aware loading and caching
Visual reaction	Maximum three strong pulses per second
Battery	Automatic reduction of visual quality in battery-saver mode
Startup	Show cached library immediately, then refresh in the background


Privacy

Aurora is designed to work offline.

• No analytics
• No advertisements
• No user account
• No music uploads
• No microphone access
• No background tracking
• No remote music streaming
