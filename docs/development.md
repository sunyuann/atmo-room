# Development

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server with hot reload on <http://127.0.0.1:4729> |
| `npm run build` | Type-check (`tsc`), then a production build into `dist/` |
| `npm run preview` | Serve `dist/` on <http://127.0.0.1:4729> |
| `blender --background --python blender/build_room.py` | Rebuild the room and export `public/models/room.glb` |
| `blender --background --python blender/render_previews.py` | Clay renders of the room for the docs |
| `node scripts/capture-media.mjs stills` | Regenerate every screenshot in `docs/media` |
| `node scripts/capture-media.mjs clips` | Regenerate every demo clip (MP4 and GIF) in `docs/media` |

**Requirements:** Node.js 20.19+, a WebGL 2 browser. To rebuild the room you also need Blender 5.x. To regenerate media you need Edge or Chrome, and `ffmpeg` on your `PATH`.

## Configuration

| Variable | Where | Purpose |
| --- | --- | --- |
| `VITE_SPOTIFY_CLIENT_ID` | `.env.local` or the host's environment | Pre-fills the Spotify Client ID ([spotify.md](spotify.md)) |

Everything else is a user setting, stored in the browser.

## Dev switches

In development builds only (`npm run dev`), URL parameters put the app into a known state. They exist so screenshots and the demo video can be reproduced, and they're handy for checking a look without waiting for the weather:

| Parameter | Values | Effect |
| --- | --- | --- |
| `wx` | `clear`, `cloud`, `rain`, `storm`, `snow`, `fog` | Pins the weather (and skips the network fetch) |
| `view` | `room`, `desk`, `window` | Starts in that camera view |
| `timer` | `run` | Starts a pomodoro focus round (focus mode on) |
| `tasks` | `demo` | Adds four sample tasks |
| `widget` | `pomodoro`, `timer`, `stopwatch`, `moon`, `off` | Sets the top-right widget |
| `show` | `keys`, `welcome`, `settings:room`, `settings:music`, `settings:focus`, `settings:display` | Opens an overlay |

Example: <http://127.0.0.1:4729/?wx=snow&view=window>

Any switch also marks the welcome as seen.

The console has a dev handle too:

```js
__atmo.setWeather('storm')               // pin the weather to a preset
__atmo.setOverride({ hour: 19 })         // force the scene's time of day (lighting only)
__atmo.setMusic(null)                    // back to live or demo music
__atmo.scene.setView('desk')             // camera view
__atmo.scene.debugShot()                 // the current frame as a JPEG data URL
```

None of this is included in production builds.

## Regenerating screenshots and clips

`scripts/capture-media.mjs` drives a headless Edge or Chrome over the DevTools protocol, with no npm dependencies:

```bash
npm run dev                                   # keep this running
node scripts/capture-media.mjs stills         # all screenshots (1920×1080, a few at 1280×720)
node scripts/capture-media.mjs clips          # tour, day, weather, focus, ui → MP4 + GIF
node scripts/capture-media.mjs stills hero    # just one
```

How it stays reproducible:

- **Virtual time.** The page's clock only moves when the script advances it, exactly 1/24 s per video frame, however slow the machine is, so the output is always smooth.
- **A pinned date and place.** The page believes it's an April evening in Sydney. A small injected `Date` shim adds an offset for time-lapses (`window.__skew`).
- **Dev switches** set the weather, view, tasks and overlays.

Each still lists its URL switches and time of day in the `STILLS` table. Each clip is a list of *beats*: a duration, an optional per-frame action (such as moving the clock) and an optional action at the start (such as pressing `C`). Add an entry to either table to make a new one.

It renders on your GPU, which takes about 0.15 s a frame: under two minutes for all stills and about four minutes for all clips. On a machine without a usable GPU, set `CAPTURE_GL=swiftshader` to render in software. That's about 100× slower, roughly 15 s a frame at 1280×720.

Other settings:
- `BROWSER_PATH` if your browser isn't in a standard location.
- `ATMO_URL` to capture from another address.
- `CAPTURE_PORT` to run two captures at once.

The README's demo video joins the five clips. Re-encode it so browsers play it, then copy it to `public/demo.mp4` so the hosted demo can serve it. GitHub cannot preview the repository MP4.

```bash
cd docs/media
printf "file '%s'\n" tour.mp4 day.mp4 weather.mp4 focus.mp4 ui.mp4 > list.txt
ffmpeg -f concat -i list.txt -vf "scale=in_range=full:out_range=tv,format=yuv420p" -c:v libx264 -profile:v main -level 4.0 -pix_fmt yuv420p -color_range tv -colorspace bt709 -color_primaries bt709 -color_trc bt709 -crf 21 -preset slow -movflags +faststart demo.mp4
rm list.txt
cp demo.mp4 ../../public/demo.mp4
```

## Rebuilding the room

```bash
blender --background --python blender/build_room.py
```

Then:

1. Check the output has **no** `MESH_OVERLAP:` lines.
2. Bump the model version in `src/atmo/scene.ts` (`room.glb?v=room80` → `room81`) so browsers fetch the new file.
3. Check all three camera views (<kbd>C</kbd>).

Keep the mesh names the app depends on (`Lamp`, `Bulb`, `StreamDeck_*`, the screens and the window glass). See [build-process.md](build-process.md#names-are-an-interface).

## Code conventions

- TypeScript with `erasableSyntaxOnly`: no enums, namespaces or constructor parameter properties. Declare fields explicitly.
- No UI framework. Widgets render HTML strings and rebuild only when a short key built from their inputs changes.
- Comments explain *why*, not *what*.
- All HUD sizes are in `rem`, so the layout scales with the screen.
- Animations use the shared easing tokens in `style.css` (`--ease-out`, `--ease-in-out`), and `prefers-reduced-motion` turns them off.
- Every `title="Label (Key)"` becomes a hover hint with a keycap, so new controls teach their shortcut automatically.

## Deploying

The production build is a static site, so any static host works.

### Vercel (used for the demo)

The repo includes `vercel.json` (Vite preset, `dist/` output, long-lived caching for the model and hashed assets, a few security headers) and `.vercelignore` (keeps docs, Blender files and scripts out of the upload).

```bash
npx vercel            # first time: links the folder to a project
npx vercel --prod     # deploy to production
```

Or import the GitHub repo at [vercel.com/new](https://vercel.com/new). The defaults are picked up from `vercel.json`, and every push to `main` then deploys automatically.

The live demo is at **<https://atmo-room.vercel.app>**.

### Anything else

```bash
npm run build
# upload dist/ to Netlify, Cloudflare Pages, GitHub Pages, S3, or any web server
```

Serve over **HTTPS**. Browser location and the screen wake lock need a secure context.

### Spotify on a deployment

Add your deployment's address (for example `https://atmo-room.vercel.app/`) as a redirect URI in your Spotify app. Optionally set `VITE_SPOTIFY_CLIENT_ID` in the host's environment so it's pre-filled. Without it, visitors can still paste their own Client ID.
