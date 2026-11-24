# Atmo

Ambient second-monitor atmosphere. A generative sky that reacts to **outside weather**, **room sound** (mic — including music from speakers), and **how busy you are** on the page.

Open it fullscreen on monitor 2 and leave it alone.

## Run locally

```bash
npm install
npm run dev
```

Open [http://127.0.0.1:4729](http://127.0.0.1:4729).

| Key | Action |
| --- | --- |
| `S` | Settings |
| `F` | Fullscreen |
| `Esc` | Close settings |

## What it listens to

| Signal | Source | Effect |
| --- | --- | --- |
| Weather | [Open-Meteo](https://open-meteo.com) (no API key) | Light, cloud veil, rain, wind drift |
| Sound | Microphone bands | Energy, mote motion, bloom |
| Presence | Pointer / keys / focus / idle | Calm when idle, livelier when active |

Mic audio is analysed in real time in the browser. **Nothing is recorded or uploaded.** Weather uses your chosen location (browser geolocation, Sydney, or manual coordinates).

Browsers cannot tap Spotify/system audio directly. For music reactivity in v1, play through speakers so the mic can hear it — or use a virtual cable later.

## Build

```bash
npm run build
npm run preview
```

## Stack

Vite · TypeScript · Canvas 2D · Open-Meteo
