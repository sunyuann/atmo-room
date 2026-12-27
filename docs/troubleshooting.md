# Troubleshooting

| Problem | Likely cause | Fix |
| --- | --- | --- |
| Black or blank screen | WebGL is off or blocked | Check `chrome://gpu` (or `edge://gpu`) shows WebGL 2 as available. Enable hardware acceleration in browser settings. |
| The room looks blurry | Low render quality | Settings → Display → Picture → **Crisp** or **Ultra**. |
| The fan spins up / the laptop gets warm | Rendering at a high pixel ratio | Choose **Standard** in Settings → Display → Picture. |
| The weather says "Using sample sky" | Open-Meteo couldn't be reached | It retries automatically every few minutes. Check your connection, or press **Refresh weather** in Settings → Room. |
| The weather looks stuck | The forecast only changes when a new one arrives | Leave the tab open: Atmo fetches again every 15 minutes, and when you return to the tab if the last fetch is older than that. You do not need to refresh the page. |
| The loading screen stays up | The room model didn't arrive | Check the network, then refresh. If it says the room could not load, `public/models/room.glb` is missing or blocked. |
| The weather is for the wrong place | Location permission denied, so it fell back to Sydney | Allow location for the site, or choose **Custom** in Settings → Room and enter coordinates. |
| The display still goes to sleep | The wake lock isn't supported, or the tab is hidden | Keep the tab visible and fullscreen. Make sure **Keep the display awake** is on. Firefox has limited wake-lock support, so use Chrome or Edge. |
| Spotify won't connect | Redirect URI mismatch | See [spotify.md → Troubleshooting](spotify.md#troubleshooting). Locally, open `http://127.0.0.1:4729/`, not `localhost`. |
| Controls say Premium is needed | A Spotify API rule | Playback control needs Premium. Display, lyrics and likes work on any account. |
| No lyrics | The song isn't on LRCLIB with timings | Nothing to fix; the lyric views stay quiet for that song. |
| The timer chime is silent | The browser blocks audio until you interact with the page | Click anywhere in Atmo once after loading. |
| Port 4729 is already in use | Another dev server is running | Stop it, or change `port` in `vite.config.ts`. Spotify's redirect URI must match the new port. |
| I changed the room in Blender but nothing changed | The browser cached the old model | Bump `room.glb?v=…` in `src/atmo/scene.ts`. |
| I want to see the welcome again | It shows once | Settings → Display → **Replay the welcome**. |
| I want a clean slate | Saved settings and state | In the browser's DevTools console: `Object.keys(localStorage).filter(k => k.startsWith('atmo.')).forEach(k => localStorage.removeItem(k))`, then reload. |
