# Architecture

Atmo is a static single-page app: TypeScript, Three.js and a little DOM, bundled by Vite. There is no backend. This page walks through how the pieces fit, in the order a frame happens.

## The big picture

```mermaid
flowchart TB
    subgraph External["External services (all optional, all keyless or PKCE)"]
        OM[Open-Meteo<br/>forecast]
        SPA[Spotify Web API]
        LR[LRCLIB<br/>synced lyrics]
    end

    subgraph App["main.ts — the conductor"]
        ST[Settings<br/>localStorage]
        WX[weather.ts]
        SPL[spotify.ts<br/>SpotifyLink]
        TM[timer.ts]
        TK[tasks.ts]
        AMB[ambient.ts]
        LOOP((frame loop<br/>requestAnimationFrame))
    end

    subgraph Render["What you see"]
        SC[scene.ts<br/>AtmoScene]
        OUT[outside.ts<br/>WindowOutside shader]
        CT[canvas textures<br/>monitors · phone · watch · Stream Deck]
        HUD[DOM HUD<br/>clock · timer · tasks · now playing · settings]
    end

    OM --> WX --> LOOP
    SPA --> SPL --> LOOP
    LR --> SPL
    ST --> LOOP
    TM --> LOOP
    TK --> LOOP
    LOOP -->|signals| SC
    SC --> OUT
    SC --> CT
    LOOP --> HUD
    AMB -.->|wake, drift, recover| App
```

- **`main.ts`** owns the app state (settings, the current weather, music, tasks, timer) and runs the frame loop. It is the only module that knows about everything else.
- **`scene.ts`** (`AtmoScene`) owns everything 3D: the renderer, the loaded room, lights, camera views, hit-testing and the canvas textures on the devices.
- **`outside.ts`** (`WindowOutside`) is the view through the window, drawn by a single fragment shader.
- **The HUD** is plain DOM, styled by `style.css`, rendered by small functions in `main.ts` and a few widget classes (`TimerWidget`, `TaskPanel`, `LibraryPicker`, `Welcome`).

## Startup

1. The page paints a loading screen (`#boot` in `index.html`) before any script runs: a dark room, a lit window, and the name.
2. `mountShell()` (`settings.ts`) writes the page skeleton: the WebGL canvas, the HUD containers, and the settings panel.
3. `new AtmoScene(canvas)` creates the renderer (ACES tone mapping, soft shadows, a `RoomEnvironment` reflection map) and the lights. `start()` then loads `public/models/room.glb`, and the loading bar follows the download.
4. Settings load from `localStorage` and are applied to the engine (quality, motion, lamp).
5. Weather is requested (browser location if allowed, otherwise Sydney or manual coordinates). Until it arrives, a plausible sample sky is shown, so the room is never blank.
6. `SpotifyLink.init()` finishes an OAuth redirect if the URL carries `?code=`, then starts polling. Without Spotify, `demoMusic()` provides a demo playlist with the same shape as live state.
7. The frame loop starts. When the room is dressed, the loading screen fades out. On first run, the welcome appears 1.6 s after that.

When the model arrives, `loadRoom()` walks it once: it assigns materials and procedural surface detail (`surfaces.ts`), binds canvas textures to named screen meshes, registers hotspots (lamp, window, plant, cat), installs the window shader on the glass, computes the camera presets from the monitor and window bounds, and marks the scene ready.

## The frame loop

Every animation frame, `main.ts` gathers one **signals** object and hands it to the scene:

```ts
scene.render({ weather, hour, now, latitude, longitude, music, activity, showLyrics, albumGlow }, dt)
```

Then it updates the DOM: the now-playing card, floating lyrics, the top-right widget, the focus-mode attribute and the glow canvas. `dt` is capped at 50 ms, so a stalled tab never makes animation jump.

Weather is **not** timed from that capped `dt`. Open-Meteo updates current conditions every 15 minutes, and Atmo refetches on the wall clock: every 15 minutes while the tab is open, again when you come back to a stale tab, and after sleep or a lost connection. A failed fetch retries in 2 minutes.

Most DOM work is **keyed**: a function builds a short string from the values it displays and only rewrites the DOM when that key changes. The now-playing card, for example, re-renders on a track or state change, and otherwise only moves its progress bar.

## Light: turning weather and time into a room

`AtmoScene.render()` reduces the inputs to a handful of factors, each 0 to 1:

| Factor | From | Meaning |
| --- | --- | --- |
| `dayness` | hour, `isDay` | Full day 07:30–17:00, ramps at dawn and dusk |
| `gold` | hour | Low sun around 06:20 and 19:00 |
| `cloud` | cloud cover | How overcast it is |
| `wet` | weather code, precipitation | Drizzle, rain, showers, storms |
| `gloom` | cloud + wet | How much the sky's colour and the sun are muted |
| `night` | `1 - dayness` | |

Those drive seven lights: a hemisphere light (sky and ground colour), the **sun** (a directional light with a 4K soft shadow map, refreshed only when the sun actually moves), the **moon** (a spotlight scaled by the real phase and whether the moon is up), a cool **window light** that spills daylight in, a small ambient term, the **desk lamp** (a point light you can click), and a **music glow** tinted by the album art. Tone-mapping exposure and the background colour follow the same factors.

The moon is real: `moon.ts` computes its altitude, azimuth, illuminated fraction and bright-limb angle for the current time and place (after the SunCalc / Meeus formulas), and the scene places it in window space.

## The window: one shader

The glass carries a `ShaderMaterial` from `outside.ts`. Its fragment shader paints the whole vista per pixel: sky gradient, sun disc and glow, the moon with the correct phase and orientation, stars, layered clouds that drift with the wind speed, distant headlands and a sea with sun or moon glints. Rain adds streaks and drops running down the glass in a second pass; snow and fog change the air.

All of it is driven by uniforms the scene sets each frame (`uHour`, `uDayness`, `uGold`, `uGloom`, `uCloud`, `uWet`, `uWind`, `uMoonDir`, `uMoonFrac`, …), so it changes continuously. Palette values are converted from sRGB to linear inside the shader, so ACES tone mapping keeps deep, photographic contrast.

## Screens and devices: canvas textures

The two monitors, the phone, the watch and the Stream Deck are `CanvasTexture`s painted with the 2D canvas API:

| Surface | Shows | Repaints when |
| --- | --- | --- |
| Left monitor | Spotify: art, title, synced lyrics, queue, controls | the track, play state, current lyric line, or the progress second changes |
| Right monitor | Today: weather, calendar, top tracks, your tasks | the minute, the weather, top tracks or tasks change |
| Phone | Lock screen with time and now playing | the minute, the track or play state changes, or every 8 s of progress |
| Watch | Time and now playing | the minute or the track changes |
| Stream Deck | 15 labelled keys | once (static atlas) |

Repainting a 2K texture is the most expensive thing the app does after rendering, so each surface keeps a key and skips work when nothing visible changed.

The left monitor is clickable: a raycast against the screen mesh returns UV coordinates, which map to controls on the painted UI (`spotifyHitAt`). The Stream Deck works the same way: `floor(uv.y·3)·5 + floor(uv.x·5)` gives the key index, and `DECK_ACTIONS` in `main.ts` maps keys 0–7 to focus, view, lyrics, glow, lamp, previous, play and next.

## Camera

An `OrbitControls` camera stays at the doorway with tight limits (±0.1 rad of yaw, ±0.06 rad of pitch), so dragging gives a little parallax without losing the composition. `buildViews()` computes three presets from the model's bounding boxes: **room**, **desk** (framed to both monitors) and **window**. `setView()` glides between them over 1.4 s with an ease-in-out curve, releasing the orbit limits during the move.

## The HUD

The HUD is DOM layered over the canvas:

| Element | Role |
| --- | --- |
| `.hud` (bottom-left) | Clock, weather line; hover or `W` opens the forecast |
| `.corner` (top-right) | `#sky` (pomodoro / timer / stopwatch / moon) and `#tasks` |
| `.np` (bottom-right) | Now-playing card with controls and Up next |
| `.lyr` | Floating synced lyrics |
| `#viz` | The soft album-colour glow along the bottom edge |
| `.panel` | Settings: four tabs (Room, Music, Focus, Display) |
| `#keys`, `#welcome`, `#tip`, `#toast` | Shortcut sheet, welcome, hover hints, messages |

All sizes are in `rem`, and the root font size scales with the viewport width (`clamp(14px, 0.5vw + 8.5px, 24px)`), so the layout reads the same on a laptop and a 1440p monitor.

State on `<body>` drives whole-page modes in CSS:

- `data-idle` — set after 4 s without input. Controls fold away and the cursor hides. It is not set while a panel, overlay or text field is in use.
- `data-focus` — set during a pomodoro focus round with focus mode on. The now-playing card, lyrics and glow recede.
- `data-night` — set from 21:00 to 06:00. The HUD dims.

## Focus tools

- **`TimerWidget`** keeps one state per mode (pomodoro, timer, stopwatch) using wall-clock timestamps, so it stays exact across reloads and sleep. A pomodoro runs focus → break (auto-starts) → focus (waits for you), with a long break after every fourth round. A soft Web Audio chime plays when time is up, and the tab title shows the remaining time.
- **`TaskStore`** is a small persisted list. The first unfinished task is the one you're focusing on, shown under the timer and on the right monitor. Finished tasks from earlier days drop off.

## Spotify

`SpotifyLink` handles PKCE sign-in, token refresh, polling (every 3 s while playing, 6 s when paused, 15 s when the tab is hidden, and sooner right after you act), actions, Up next, like status, playlists and devices. On a track change it loads the artwork, extracts a palette from a 32×32 sample for the room glow and HUD tint, and fetches synced lyrics from LRCLIB. See [spotify.md](spotify.md).

## Always-on care (`ambient.ts`)

| Problem | What Atmo does |
| --- | --- |
| The screen sleeps | Holds a Screen Wake Lock, re-requested on visibility changes and every minute |
| Burn-in | Moves HUD elements along a 7-point path of ±7 px every 4 minutes |
| A bright screen at night | Dims the HUD from 21:00 to 06:00 |
| The cursor in the middle of the screen | Hides it after 4 s idle |
| Laptop sleep / network loss | Detects time gaps and the `online` event, then refreshes weather and Spotify |
| A tab left open for hours | Refetches the forecast every 15 minutes of real time, and when the tab becomes visible again if that forecast is stale |
| GPU reset | Reloads on `webglcontextlost` / `webglcontextrestored` |
| Slow leaks over days | Reloads once between 04:00 and 04:05 if it has been up for 4 hours and nothing is being typed |

## State and persistence

Everything lives in `localStorage` under versioned keys:

| Key | Contents |
| --- | --- |
| `atmo.settings.v1` | All settings |
| `atmo.spotify.token.v1` | Spotify access and refresh tokens |
| `atmo.timer.v1` | Timer state per mode |
| `atmo.focus.v1` | Today's focus-round log |
| `atmo.tasks.v1` | Tasks |
| `atmo.welcome.v1` | Whether the welcome has been seen |
| `atmo.tab` | The last settings tab |

## Performance notes

- **Render quality** sets the pixel ratio: Standard (≤1.25×), Crisp (1.5×, the default) or Ultra (2–2.25×).
- The sun's shadow map only updates when the sun moves.
- Canvas textures repaint only when their key changes.
- The glow canvas renders at a third of the screen's resolution and is blended with CSS.
- The room is a single 3.7 MB GLB, served with long-lived cache headers and a version query (`room.glb?v=…`) that changes on each export.

## Dev hooks

In development builds only, `window.__atmo` exposes the scene and a few helpers (`setOverride`, `setWeather`, `setMusic`), and URL switches put the app in a known state. See [development.md](development.md).
