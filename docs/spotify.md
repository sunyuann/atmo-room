# Spotify

Atmo shows what you're playing on Spotify across the room and lets you control it. Connecting is optional: until you do, a demo playlist plays so everything still looks alive.

## Setup

1. Go to the [Spotify developer dashboard](https://developer.spotify.com/dashboard) and **Create app**.
   - Name and description: anything, e.g. "Atmo".
   - **Redirect URI:** the address you open Atmo at, with a trailing slash:
     - local: `http://127.0.0.1:4729/`
     - the hosted demo: `https://atmo-room.vercel.app/`
     - your own deployment: `https://your-domain/`
   - APIs used: tick **Web API**.
2. Open the app's settings and copy the **Client ID**. You don't need the client secret, and Atmo never asks for it.
3. In Atmo, press <kbd>S</kbd> → **Music** → *Use your own Spotify app*, paste the Client ID, and press **Connect Spotify**. Or click **Connect** on the now-playing card.
4. Approve the permissions. Spotify sends you back to Atmo, connected.

To have the Client ID filled in automatically, create `.env.local` in the project root (it's git-ignored):

```bash
VITE_SPOTIFY_CLIENT_ID=0123456789abcdef0123456789abcdef
```

For a deployment, set the same variable in the host's environment settings (for example, Vercel → Project → Settings → Environment Variables) and redeploy.

> **Development mode apps:** a new Spotify app only lets in accounts you add under **User Management** in the dashboard. Your own account works automatically. Add anyone else who will sign in.

## Why `127.0.0.1` and not `localhost`

Spotify no longer accepts `localhost` as an `http` redirect URI. It only allows loopback IP addresses. The dev server binds to `127.0.0.1`, and Atmo rewrites `localhost` to `127.0.0.1` when it builds the redirect URI. Open the app at `http://127.0.0.1:4729`.

## How sign-in works

Atmo uses the **Authorization Code flow with PKCE**, which is designed for apps with no server:

```mermaid
sequenceDiagram
    participant A as Atmo in the browser
    participant S as accounts.spotify.com
    A->>A: Create a random verifier and hash it
    A->>S: Redirect with client id, redirect URI, scopes, and code challenge
    S->>S: Sign in and approve
    S->>A: Redirect back with an authorization code
    A->>S: Exchange the code and verifier for tokens
    S->>A: Return an access token and a refresh token
    A->>A: Store tokens in localStorage and start polling
```

- There is no client secret, so there's nothing secret in the code or the deployment.
- Tokens are stored in your browser only (`atmo.spotify.token.v1`) and refreshed automatically. Each website keeps its own copy, so connecting on the hosted demo does not connect a local copy, and another visitor to the same URL does not see your account.
- **Settings → Music → Disconnect** deletes them.

## Permissions requested

| Scope | Used for |
| --- | --- |
| `user-read-playback-state`, `user-read-currently-playing` | What's playing, progress, device, shuffle and repeat |
| `user-modify-playback-state` | Play, pause, skip, seek, shuffle, repeat, switching devices, playing a playlist |
| `user-read-recently-played` | The "Recent" tab in the library picker |
| `user-top-read` | Your top tracks on the right monitor |
| `user-library-read`, `user-library-modify` | Showing and changing whether a song is in Liked Songs |
| `playlist-read-private` | Listing your playlists in the picker |

## What you get

- **Left monitor:** a full player with artwork, synced lyrics, Up next and controls you can click.
- **Now-playing card** (bottom right): art, progress, controls, like, and Up next. The library button (or <kbd>P</kbd>) opens playlists, devices and recent tracks.
- **Phone and watch:** the current track on their screens.
- **Floating lyrics** (<kbd>Y</kbd>) and the **ambient glow** (<kbd>V</kbd>), tinted with the album's colours.
- **Room light:** a soft light in the album's colour if *Album colour lights the room* is on.

Atmo polls every 3 seconds while music plays, every 6 s when paused, and every 15 s when the tab is hidden. It polls sooner right after you press a control. Lyrics come from [LRCLIB](https://lrclib.net), a free, open lyrics database. When a song has no synced lyrics, the lyric views stay quiet.

## Limits

- **Premium is needed to control playback** (play, pause, skip, seek, shuffle, repeat, devices, starting a playlist). This is a Spotify API rule. On a free account Atmo still shows what's playing, lyrics, likes and your library.
- Atmo controls a Spotify app that's already running somewhere (desktop, phone, web player). It doesn't play audio itself.
- If nothing is playing and no device is active, pick a device in the picker's **Devices** tab first.
- Liked Songs can't be played as a context through the API, so the Liked Songs row starts your 50 most recent saved tracks.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| `INVALID_CLIENT: Invalid redirect URI` | The redirect URI in the dashboard must match exactly, including `http`/`https`, port and the trailing slash. Locally, open `http://127.0.0.1:4729/`, not `localhost`. |
| `INVALID_CLIENT: Invalid client` | The Client ID is wrong. Copy it again from the dashboard. |
| "User not registered in the Developer Dashboard" | Add the account under User Management (development-mode apps only). |
| Controls show a message but nothing happens | Check you have Premium and that a Spotify app is open and active somewhere. |
| The like button doesn't stick | Disconnect and reconnect in Settings so the library permissions are granted. |
| "Spotify session expired" | The refresh token was revoked (for example, you removed the app's access). Connect again. |
