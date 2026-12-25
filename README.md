# Atmo

A cozy 3D study for your spare monitor. Leave it on a second display and it keeps you company: a real-time room with a live view of the weather outside, your Spotify playing on the desk, and a quiet pomodoro and task list in the corner.

The room is modelled in Blender (`blender/build_room.py` generates `blender/room.blend`, exported to `public/models/room.glb`). Drag to look around a little; the window shows today's actual sky, moon and weather.

## Run locally

```bash
npm install
npm run dev
```

Open [http://127.0.0.1:4729](http://127.0.0.1:4729). Use `127.0.0.1`, not `localhost`, so Spotify sign-in works.

## What's in it

- **Live room.** Sun, moon (real phase and position), stars and weather from [Open-Meteo](https://open-meteo.com) (no API key) shape the light and the view outside. A desk lamp you can click, a phone, watch and two monitors.
- **Spotify.** Sign in once and the left monitor becomes a player with synced lyrics, your queue and controls. The same track shows on the phone and watch, on a now-playing card with **Up next**, as floating lyrics over the room, and as a soft album-coloured glow. Browse playlists, switch devices and see recent tracks from the card.
- **Focus.** A top-right **pomodoro, timer or stopwatch**, plus a **task list** you can also see on the right monitor. During a focus round the room goes quiet.
- **Desk.** The Stream Deck keys work (focus, camera view, lyrics, glow, lamp, previous / play / next).
- **Made to stay on.** Keeps the display awake, drifts the HUD a few pixels to avoid burn-in, dims at night, hides an idle cursor, recovers from sleep, network loss and GPU resets, and restarts itself once in the small hours.

### Keys

| Key | Action |
| --- | --- |
| `?` | All shortcuts |
| `S` | Settings |
| `F` | Fullscreen |
| `W` | Weather sheet (UV + next hours) |
| `T` / `R` / `K` | Timer start-pause / reset / skip phase |
| `M` | Switch the top-right widget |
| `A` | Add a task |
| `C` | Camera view: room, desk, window |
| `Space` / `N` / `B` / `L` | Play-pause / next / previous / like |
| `P` | Playlists and devices |
| `Y` | Floating lyrics |
| `V` | Ambient glow |
| `Esc` | Close panels |

## Spotify setup (2 minutes)

1. Create an app at [developer.spotify.com/dashboard](https://developer.spotify.com/dashboard).
2. Add the redirect URI `http://127.0.0.1:4729/` and tick **Web API**.
3. Open Settings (`S`), paste the **Client ID** and press Connect.

Sign-in uses PKCE in the browser, so there is no server and no secret. Playback controls (play, skip, seek, volume, playlists, devices) need Spotify Premium. Lyrics come from [LRCLIB](https://lrclib.net). Until you connect, a demo playlist plays so you can see everything.

## Rebuilding the room

Needs Blender 5.x. `blender/build_room.py` builds and exports the whole room, including the checks that nothing overlaps:

```bash
blender --background --python blender/build_room.py
```

## Build

```bash
npm run build
npm run preview
```
