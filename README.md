<div align="center">

# Atmo

**A cozy 3D study for your spare monitor.**
A real-time room with the *actual* weather outside the window, your Spotify on the desk, and a quiet pomodoro and task list in the corner.

[**Live demo →**](https://atmo-room.vercel.app) &nbsp;·&nbsp; [Watch the demo video](https://atmo-room.vercel.app/demo.mp4) &nbsp;·&nbsp; [Case study](docs/design.md) &nbsp;·&nbsp; [Quick start](#quick-start)

![TypeScript](https://img.shields.io/badge/TypeScript-7-3178c6?logo=typescript&logoColor=white)
![Three.js](https://img.shields.io/badge/Three.js-r187-000000?logo=threedotjs&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-8-646cff?logo=vite&logoColor=white)
![Blender](https://img.shields.io/badge/Modelled%20in-Blender%205.3-e87d0d?logo=blender&logoColor=white)
![No backend](https://img.shields.io/badge/backend-none-2ea44f)

<a href="https://atmo-room.vercel.app"><img src="docs/media/tour.gif" alt="Atmo: a slow tour of the room, the desk and the window" width="860"></a>

</div>

---

## What is Atmo?

Most second monitors end up showing a dead terminal or a forgotten browser tab. Atmo gives that screen a job: **keep you company while you work**.

It's a small bedroom study, modelled in Blender and rendered live in the browser. Leave it fullscreen on a spare display and it quietly does three things:

- **Shows the real weather and time of day.** The sun, moon (with its true phase and position), stars, clouds, rain and snow outside the window follow your location. The room's light follows them.
- **Plays your music on the desk.** Connect Spotify and the left monitor becomes a player with synced lyrics. The phone, the watch, a floating now-playing card and a soft glow in the room all follow the song, and the album's colours tint the light.
- **Helps you focus.** A pomodoro (or timer, or stopwatch) sits top right with a short task list. During a focus round the room goes quiet.

It's built to be left on all day: it keeps the display awake, drifts a few pixels to avoid burn-in, dims at night, refetches the forecast while the tab stays open, and recovers from sleep, network loss and GPU resets.

The live demo is the same build as this repository. Open it fullscreen on a spare screen, or read the [case study](docs/design.md) for the problem, the decisions and the limits.

## A first look

1. Open the [live demo](https://atmo-room.vercel.app) and press <kbd>F</kbd> for fullscreen.
2. Press <kbd>C</kbd> to move between the room, the desk and the window.
3. Press <kbd>?</kbd> for every shortcut, and <kbd>T</kbd> to start a focus round.
4. Until Spotify is connected, a demo playlist keeps the desk alive. Connecting is optional.

## See it

<table>
  <tr>
    <td width="50%"><img src="docs/media/hero.png" alt="Golden hour in the room"><br><sub><b>Golden hour.</b> The room, the weather and the time of day are all live.</sub></td>
    <td width="50%"><img src="docs/media/desk.png" alt="Desk view with both monitors"><br><sub><b>The desk.</b> Press <kbd>C</kbd> to glide to a close view of both monitors.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/media/window-rain.png" alt="Rain on the window at dusk"><br><sub><b>Rain at dusk.</b> Drops run down the glass; the view outside is generated, not a video.</sub></td>
    <td><img src="docs/media/night.png" alt="The room at night"><br><sub><b>Night.</b> Moonlight, the desk lamp, and a dimmed, drifting HUD for always-on screens.</sub></td>
  </tr>
</table>

<p align="center"><img src="docs/media/day-strip.jpg" alt="The same room at dawn, noon, golden hour and night"><br><sub>Dawn, noon, golden hour, night: the light comes from the real time and sun position.</sub></p>

### The day, the weather, the focus

<table>
  <tr>
    <td width="50%"><img src="docs/media/day.gif" alt="Time-lapse from dawn to night"><br><sub><b>Dawn to dusk in seven seconds.</b> Sun path, shadows, colour and the lamp.</sub></td>
    <td width="50%"><img src="docs/media/weather.gif" alt="Rain, storm, snow and fog outside the window"><br><sub><b>Any weather.</b> Rain, thunderstorm, snow and fog, all from the forecast.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/media/focus.gif" alt="Starting a focus round quiets the room"><br><sub><b>Focus mode.</b> Press <kbd>T</kbd> and the room settles around your task.</sub></td>
    <td><img src="docs/media/ui.gif" alt="Shortcut sheet and tabbed settings"><br><sub><b>Easy to learn.</b> <kbd>?</kbd> shows every shortcut; settings are four short tabs.</sub></td>
  </tr>
</table>

## Features

| | |
| --- | --- |
| **A live outside** | Weather from [Open-Meteo](https://open-meteo.com) (no API key), the real sun and moon for your location, stars, clouds, wind, rain on the glass, snow and fog. |
| **Spotify** | Sign in once. Synced lyrics ([LRCLIB](https://lrclib.net)), Up next, like, shuffle, repeat, seek, playlists and device switching. Shows on the monitor, phone, watch and a floating card. |
| **Focus tools** | Pomodoro (with long breaks every fourth round), timer or stopwatch. A task list that remembers what you're working on and appears on the right monitor too. |
| **A desk that works** | Click the lamp, window, plant or cat. The Stream Deck's keys control the timer, camera, lyrics, glow and music. |
| **Camera views** | Whole room, desk, or window, with a gentle glide between them. Drag to look around a little. |
| **Made to stay on** | Keeps the screen awake, pixel-drift against burn-in, night dimming, idle cursor hiding, weather that refetches every 15 minutes, recovery from sleep / offline / GPU reset, and a restart in the small hours. |
| **Calm and learnable** | Controls fade away when the mouse is still. Hover hints show their key. `?` opens the shortcut sheet. A short welcome appears on first run. |
| **No backend** | Everything runs in the browser. Settings live in `localStorage`; Spotify uses PKCE, so there is no server and no secret. |

## Quick start

**Requirements:** [Node.js](https://nodejs.org) 20.19 or newer, and a browser with WebGL 2 (Chrome, Edge, Firefox or Safari, recent versions).

```bash
git clone https://github.com/sunyuann/atmo-room.git
cd atmo-room
npm install
npm run dev
```

Open **<http://127.0.0.1:4729>**. Use `127.0.0.1`, not `localhost`, so Spotify sign-in works.

Press <kbd>F</kbd> for fullscreen, <kbd>S</kbd> for settings and <kbd>?</kbd> for every shortcut. Until you connect Spotify, a demo playlist plays so you can see everything.

### Connect Spotify (2 minutes, optional)

1. Create an app at the [Spotify developer dashboard](https://developer.spotify.com/dashboard) and tick **Web API**.
2. Add the redirect URI `http://127.0.0.1:4729/`. For the hosted demo, also add `https://atmo-room.vercel.app/`.
3. Press <kbd>S</kbd> → **Music** → *Use your own Spotify app*, paste the **Client ID**, and press **Connect Spotify**.

Or put it in a `.env.local` file so it's always filled in (this file is git-ignored):

```bash
VITE_SPOTIFY_CLIENT_ID=your_client_id_here
```

Playback controls need Spotify Premium. Everything else works on a free account. Full details and troubleshooting: [docs/spotify.md](docs/spotify.md).

### Run it as a second-monitor display

```bash
npm run build && npm run preview     # a fast, production build on http://127.0.0.1:4729
```

Then open it in its own window on the spare screen and press <kbd>F</kbd>. On Windows with Edge or Chrome, a borderless app window is neater:

```bash
msedge --app=http://127.0.0.1:4729 --start-fullscreen
```

Or host it anywhere static (see [Deploying](docs/development.md#deploying)). The hosted demo at **<https://atmo-room.vercel.app>** is exactly this build.

## Keyboard shortcuts

| Key | Action | | Key | Action |
| --- | --- | --- | --- | --- |
| `?` | All shortcuts | | `T` / `R` / `K` | Timer start-pause / reset / skip |
| `S` | Settings | | `M` | Switch the top-right widget |
| `F` | Fullscreen | | `A` | Add a task |
| `W` | Weather forecast | | `C` | Camera: room, desk, window |
| `Space` | Play / pause | | `P` | Playlists and devices |
| `N` / `B` | Next / previous | | `Y` | Floating lyrics |
| `L` | Like the song | | `V` | Ambient glow |
| `Esc` | Close anything open | | | |

## How it works

```mermaid
flowchart LR
    subgraph Browser["Browser"]
        direction TB
        M["main.ts<br/>state, HUD, input"] --> S["scene.ts<br/>Three.js room"]
        M --> HUD["DOM HUD<br/>timer, tasks, now playing, settings"]
        S --> O["outside.ts<br/>GLSL sky, sea, weather"]
        S --> T["Canvas textures<br/>monitors, phone, watch, Stream Deck"]
    end
    GLB[("room.glb<br/>modelled in Blender")] --> S
    W["Open-Meteo<br/>weather"] --> M
    SP["Spotify Web API<br/>PKCE, no server"] --> M
    L["LRCLIB<br/>synced lyrics"] --> M
```

The room is a single glTF model authored procedurally in Blender. Everything else is generated in the browser: the view outside the window is one GLSL shader driven by the time, weather and the real position of the sun and moon; the monitors, phone and watch are canvas textures repainted only when something visible changes; materials get procedural texture detail at load. There is no server, and the only network calls are to the three services above.

→ Full walkthrough: [**docs/architecture.md**](docs/architecture.md)

## Project layout

```
atmo-room/
├─ src/
│  ├─ main.ts            app wiring: settings, input, HUD, the frame loop
│  ├─ style.css          the whole HUD (rem-based, scales with the screen)
│  └─ atmo/
│     ├─ scene.ts        Three.js room, lighting, camera views, canvas textures
│     ├─ outside.ts      the window view: sky, sun, moon, clouds, sea, rain (GLSL)
│     ├─ surfaces.ts     procedural material detail (wood, plaster, linen…)
│     ├─ spotify.ts      Spotify PKCE client, polling, lyrics, palette
│     ├─ weather.ts      Open-Meteo client and sample data
│     ├─ moon.ts         moon phase and position
│     ├─ timer.ts        pomodoro / timer / stopwatch
│     ├─ tasks.ts        task list
│     ├─ picker.ts       playlists and devices
│     ├─ visualiser.ts   the soft album glow
│     ├─ ambient.ts      keep-awake, burn-in drift, recovery
│     ├─ guide.ts        tooltips, shortcut sheet, welcome
│     └─ settings.ts     settings model and the settings panel markup
├─ blender/
│  ├─ build_room.py      builds the entire room and exports it
│  ├─ render_previews.py clay renders for the docs
│  └─ room.blend         the generated Blender file
├─ public/models/room.glb   the exported room (what the app loads)
├─ scripts/capture-media.mjs  regenerates every screenshot and clip in docs/media
└─ docs/                 design, architecture, build process, Spotify, development
```

## Documentation

| Doc | What's in it |
| --- | --- |
| [Design and purpose](docs/design.md) | The case study: the problem, who it's for, the design principles, the trade-offs and the limits. |
| [Architecture](docs/architecture.md) | Modules, the frame loop, lighting, the window shader, canvas textures, state and persistence. |
| [Build process](docs/build-process.md) | How it was made: the Blender pipeline, modelling to real dimensions, collision checks, export, verification. |
| [Spotify](docs/spotify.md) | Setup, how sign-in works, what's requested, limits and troubleshooting. |
| [Development](docs/development.md) | Scripts, dev switches, regenerating the room and the media, deploying. |
| [Troubleshooting](docs/troubleshooting.md) | Common problems and fixes. |

## Privacy

There is no Atmo server and no analytics. Your settings, tasks and Spotify tokens stay in your browser's `localStorage`, and each website keeps its own copy: a login on the hosted demo is separate from a login on `127.0.0.1`. The app talks to [Open-Meteo](https://open-meteo.com) (forecast for your coordinates), [LRCLIB](https://lrclib.net) (lyrics by track name) and, if you connect it, the [Spotify Web API](https://developer.spotify.com/documentation/web-api). Your browser location is only used if you choose "Near me", and it never leaves your device except as coordinates sent to Open-Meteo.

## Tech

TypeScript 7 · [Three.js](https://threejs.org) r187 · [Vite](https://vite.dev) 8 · Blender 5.3 (Python) · GLSL · Web Audio (timer chime) · Screen Wake Lock · [Open-Meteo](https://open-meteo.com) · [LRCLIB](https://lrclib.net) · Spotify Web API (PKCE)
