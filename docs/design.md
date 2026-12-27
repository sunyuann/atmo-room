# Design and purpose

This is the case study for Atmo: the problem it solves, the decisions that shaped it, and the limits that remain. The running app is at [atmo-room.vercel.app](https://atmo-room.vercel.app). How it is built is in [architecture.md](architecture.md) and [build-process.md](build-process.md).

## The problem

A second monitor spends most of its life doing nothing useful. People park a terminal, a chat window or a half-read article on it and glance at it a few times an hour. The rest of the time it's a dark rectangle or a static wallpaper.

Ambient displays (a weather station, a desk clock, a "lo-fi girl" stream) show there's a better role for that screen: **something pleasant that quietly keeps you company and carries the small pieces of information you'd otherwise have to go and look for**. The time. Whether it's about to rain. What's playing. What you said you'd work on.

## The idea

Atmo is a single scene instead of a dashboard of widgets: a small, believable bedroom study with a big window and a desk. Everything useful is placed *in* the room rather than pasted over it.

| You'd normally open… | In Atmo it is… |
| --- | --- |
| A weather app | The view out of the window, and the light in the room |
| A clock | The time on the HUD, and the position of the sun and moon |
| Spotify | The left monitor, the phone, the watch and a floating card |
| A pomodoro timer and a to-do list | The top-right widget, and the right monitor |
| A "focus" playlist or scene | The room itself, which quiets down during a focus round |

The goal is that you could look at it for a second, get what you wanted and look away, or ignore it for an hour and still find it pleasant in your peripheral vision.

## Who it's for

- Anyone with a spare screen who wants it to feel like a place rather than a rectangle.
- People who work in focus blocks and want a lightweight, non-judgemental timer.
- People who leave a display on all day (hence the care taken over burn-in, sleep and recovery).

It is deliberately **not** a productivity system, a to-do manager or a Spotify replacement. It does a few small things well and stays out of your way.

## Design principles

1. **Calm over clever.** Motion is slow, the palette is warm and low-contrast, and controls disappear when the mouse is still. Nothing flashes, pings or demands attention. The one deliberate chime is the end of a timer.
2. **Real, not decorative.** The weather is your weather, the moon is in its real phase and position, and the sun is where it should be. A clear day looks different from an overcast one, and a Tuesday at 4 pm looks different from 4 am. That's what makes it feel alive, and it's why it's more than a screensaver.
3. **Place things in the world.** Information lives on objects in the room (monitors, phone, watch, window) before it appears as a HUD overlay. The HUD exists for what you need to read and click from across a desk.
4. **Learn it by using it.** There's no manual to read. Hover hints name their shortcuts, `?` lists everything, a first-run welcome shows the three ideas, and every control fades in when you reach for it.
5. **Built to be left on.** An ambient display's real test is the eighth hour. It keeps the display awake, shifts pixels, dims at night, refetches the forecast on the clock, and recovers from sleep, network loss and GPU resets without anyone touching it.
6. **No backend, no account, no tracking.** It's a static site. Anything personal stays in the browser. Spotify uses PKCE, so there is no secret to keep and nothing to host.
7. **Modelled, not mocked up.** The room is a real 3D model built to real-world dimensions, so reflections, shadows and parallax behave. That's most of what makes a scene feel like a place.

## Decisions and trade-offs

| Decision | Why | What it costs |
| --- | --- | --- |
| **A single glTF room built procedurally in Blender** | The whole model is code (`build_room.py`), so it's reviewable, diffable, parametric and re-exportable. Collision checks run on every export. | A large Python file instead of a visual scene file. No hand-sculpting. |
| **The outside is a shader, not a video or skybox** | It responds to real weather and time continuously, with no assets to load and no loops. | More GLSL to maintain, and the look is stylised rather than photographic. |
| **Monitors are canvas textures** | The screens can show live data (lyrics, tasks, the day's weather) and be clicked, like real UIs. | Repainting is gated so it only happens when something visible changes. |
| **The HUD is DOM, not 3D** | Crisp text at any size, accessible, easy to style, and it keeps working if WebGL has a bad moment. | It sits on top of the scene rather than inside it. |
| **No backend** | Zero hosting, zero privacy surface, and it works from any static host. | Spotify needs each user's own app Client ID, because there's no server to hold a shared one. |
| **Fluid `rem` scale** | The same layout reads on a 1366-wide laptop and a 1440p monitor. | HUD sizes are tied to viewport width within clamped bounds. |
| **A demo playlist before Spotify is connected** | The app is fully alive in the first second, and a visitor can judge it without an account. | A second code path (`demoMusic`) that mirrors the live state shape. |
| **Dev-only URL switches for state** | Screenshots and the demo video can be regenerated exactly. | Switches compile out of production builds. |

## What a visitor can try

- The [live demo](https://atmo-room.vercel.app), with no install and no account.
- The [demo video](https://atmo-room.vercel.app/demo.mp4), a short tour of the room, the day, the weather, focus mode and the interface.
- This repository, including the Blender script that builds the room and the notes on how each part works.

## What it's not (yet)

- No mobile layout. It's designed for a landscape monitor.
- One room. Other rooms or seasonal themes are natural next steps.
- Spotify is the only music source.
- The weather is a forecast, not a measurement. It's as good as Open-Meteo for your coordinates.
