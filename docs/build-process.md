# Build process

How Atmo was made, from an empty folder to the room you see. It covers the order things were built in, the Blender pipeline that generates the room, and how the result is checked.

## Timeline

Atmo was built in stages. Each one left a working app behind it.

| Stage | What was added | Why at this point |
| --- | --- | --- |
| **1. An atmosphere** | A full-screen generative scene driven by the time of day, the live weather and whether you're at the keyboard | Prove that "a screen that reflects the world outside" is pleasant before building anything heavy |
| **2. A room** | A procedural Blender model of a small study, exported to glTF and lit in Three.js | Abstract visuals got boring fast; a believable place held attention far longer |
| **3. The outside** | The window shader: sky, sun, the real moon, clouds, sea, rain, snow and fog | The window is the room's focal point and the most direct way to show the weather |
| **4. A real desk** | Dozens of desk objects rebuilt to their real-world dimensions, with automatic collision checks | Scale errors are what make 3D rooms look like toys |
| **5. Live devices** | Canvas-texture screens on the monitors, phone, watch and Stream Deck, all clickable | Put information *in* the room rather than over it |
| **6. Spotify** | PKCE sign-in, the player, synced lyrics, Up next, likes, playlists and devices, album-colour light | Music is what people actually have on while they work |
| **7. Focus** | Pomodoro, timer and stopwatch, tasks, focus mode, camera views, working Stream Deck keys | Turns the ambient display into something useful during the day |
| **8. Always on** | Wake lock, burn-in drift, night dimming, recovery from sleep and GPU resets | An ambient display's real test is the eighth hour |
| **9. Polish** | Fluid scale, idle-calm controls, hover hints, the shortcut sheet, the welcome, tabbed settings, a loading screen, motion | Make it obvious how to use without reading anything |
| **10. A room that stays current** | Forecast refetch on the wall clock, including after the tab has been in the background | A display left open all day should still show this afternoon's weather |

Along the way some ideas were tried and dropped. A microphone-reactive visualiser was built and removed because a second-monitor display has no business listening to the room; it became the slow album-colour glow.

## The room: a Blender scene written as code

![The room in Blender](media/blender-room.png)

The entire room is produced by **one Python script**, `blender/build_room.py` (about 3,600 lines). It starts from an empty Blender file and builds every wall, piece of furniture and object, then checks the result and exports it. Nothing is placed by hand.

```bash
blender --background --python blender/build_room.py
```

This writes two files:

- `public/models/room.glb`, the model the web app loads (about 3.7 MB)
- `blender/room.blend`, the same scene to open in Blender

### Why a script instead of a .blend file

- **Reviewable and diffable.** A change to the desk is a code diff, not an opaque binary.
- **Parametric.** Objects are built by functions with real dimensions as arguments (`make_monitor(wide=0.54, tall=0.316)`, `make_stand_base(span=1.18, depth=0.68, height=0.676)`). Moving or resizing something is a number change.
- **Reproducible.** The same script always gives the same room, and the export settings live alongside the model.
- **Checkable.** The script verifies its own output before exporting (see below).

### How objects are built

The script has a small library of geometry helpers on top of `bmesh`:

| Helper | Used for |
| --- | --- |
| `cube`, `cyl`, `sphere`, `lathe` | Simple primitives; `lathe` spins a profile into lamp shades, pots, mugs |
| `add_rounded_prism`, `add_superellipsoid`, `add_tapered_deck` | Soft-cornered product shapes: phones, chargers, keyboard cases, the mouse |
| `add_swept_tube`, `add_swept_braid` | Cables (including a coiled, braided keyboard cable) along splines |
| `add_cherry_keycap`, `ansi_60_rows` | A 60% keyboard with sculpted keycaps in the real row layout |
| `add_grid_shell`, `_bed_cloth`, `add_pillow` | Draped bedding and plump pillows |
| `ripple_drape`, `make_slat_panel` | Pleated curtains and the timber slat wall |

Each `make_*` function builds one product. Most document the real item they're based on and its dimensions, for example:

| Object | Modelled on | Size |
| --- | --- | --- |
| Stream Deck | Elgato Stream Deck MK.2 | 118 × 84 × 56 mm, 15 keys |
| Mouse | Logitech G Pro X Superlight 2 | 125.0 × 63.5 × 40.0 mm |
| Keyboard | 60% mechanical, 6.5° typing angle | 295 × 108 × 29 mm |
| Laptop | 13-inch MacBook Air (M3), closed | 304.1 × 215.0 × 11.3 mm |
| Watch | Apple Watch Series 10 | 45 × 38 × 9.7 mm, 248 mm band |
| Earbuds case | AirPods Pro 2 | 60.6 × 45.2 × 21.7 mm |
| Microphone | HyperX SoloCast | 158 mm tall |
| Mug | Ember Mug 2 (10 oz) | 82 mm wide, 96 mm tall |
| DAC / amp | Desktop headphone amp | 112 × 98 × 30 mm |
| Dock and SSD | Thunderbolt 4 dock and portable NVMe drive | 132 × 76 × 19 mm and 88 × 58 × 11 mm |
| Speakers | Compact bookshelf monitors | 100 × 124 × 146 mm |
| PC | Small-form-factor tower | 185 × 292 × 360 mm |

![The desk in Blender](media/blender-desk.png)

### Collision checks on every export

Before exporting, the script builds a BVH tree for each important object and tests every pair for intersecting triangles. Any hit prints a line like:

```
MESH_OVERLAP: Laptop <-> Headphones (12 tri pairs)
```

Pairs that are *meant* to touch (a pillow on a mattress, a lamp clamped to the desk) are listed explicitly as intended contacts. The rule for every change is **zero `MESH_OVERLAP` lines**. This catches the things that ruin realism: a mouse sunk into the mat, a cable through a speaker, a book inside a shelf.

### Real-scale textures

`world_uv_pass()` gives painted surfaces (wood, plaster, linen, rug, boucle) metric, box-projected UVs, so one texture tile is always the same real-world size. In the browser, `surfaces.ts` generates matching procedural textures (wood grain, floorboards, plaster, linen weave, knit, boucle, leaf veins) at load time, using that same tile size. Grain and weave stay at a believable scale on every object, and none of these textures need to be downloaded.

### Names are an interface

The web app finds objects by name, so some mesh names are part of the contract between Blender and TypeScript:

| Name | Used by the app for |
| --- | --- |
| `Lamp`, `Bulb` | The clickable desk lamp and its light |
| `StreamDeck_*` (materials `StreamDeckScreen`, `DeckKeyLens`) | Stream Deck key hit-testing and the key atlas |
| Monitor screen meshes | The Spotify and day-widget canvas textures |
| The window glass | The outside shader |
| Plant, cat | Hotspots with small reactions |

Renaming one of these in Blender means updating `scene.ts`.

### Shipping a new export

1. Run `build_room.py` and confirm there are no `MESH_OVERLAP` lines.
2. Bump the version in `scene.ts` (`'/models/room.glb?v=room80'`). The model is served with year-long cache headers, so the query string is how browsers learn there's a new one.
3. Reload the app and check the room from all three camera views.

## The web app

### Stack

- **Vite** for the dev server and production bundle. No framework: the HUD is small enough that plain DOM and keyed rendering are simpler and faster.
- **TypeScript** in strict, `erasableSyntaxOnly` mode, so the code is plain JavaScript plus types.
- **Three.js** for rendering, with `GLTFLoader`, `OrbitControls`, `RoomEnvironment` and a custom `ShaderMaterial` for the window.

### Building

```bash
npm run build      # tsc type-check, then vite build → dist/
npm run preview    # serve dist/ on http://127.0.0.1:4729
```

The output in `dist/` is a fully static site: `index.html`, one JS bundle, one CSS file, the GLB and the favicon.

## Verification

There's no unit-test suite yet. Correctness is checked at three levels:

1. **Types.** `tsc` must pass with no errors or unused symbols.
2. **The model.** Zero `MESH_OVERLAP` lines on every export, plus clay renders (`blender/render_previews.py`) to review shapes and placement.
3. **The running app.** A headless browser renders the real app in fixed states: pinned weather, a pinned clock and a chosen camera view. That gives screenshots to review layout, contrast and overlap at different screen sizes. The same tool, `scripts/capture-media.mjs`, produces every image and clip in these docs, so the docs always show the current build. See [development.md](development.md#regenerating-screenshots-and-clips).

Checks that need real hardware or accounts are done by hand: Spotify playback on a Premium account, sleep and wake, the wake lock, and running for a full day.
