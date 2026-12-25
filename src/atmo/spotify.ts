import type { LyricLine, MusicPalette, MusicState, MusicTrack } from './types'

const TOKEN_KEY = 'atmo.spotify.token.v1'
const VERIFIER_KEY = 'atmo.spotify.verifier'
const API = 'https://api.spotify.com/v1'
const SCOPES = [
  'user-read-playback-state',
  'user-read-currently-playing',
  'user-modify-playback-state',
  'user-read-recently-played',
  'user-top-read',
  'user-library-read',
  'user-library-modify',
  'playlist-read-private',
]

/** Spotify only accepts loopback IPs (not `localhost`) as http redirect URIs. */
export function spotifyRedirectUri() {
  return `${location.origin.replace('//localhost', '//127.0.0.1')}/`
}

type Tokens = { access: string; refresh: string; expiresAt: number; clientId: string }

export type SpotifyDevice = { id: string; name: string; type: string; active: boolean; volume: number | null }
export type SpotifyPlaylist = { id: string; name: string; uri: string; artUrl: string | null; count: number | null }

export type SpotifyAction = 'toggle' | 'next' | 'previous' | 'shuffle' | 'repeat' | 'like' | 'seek' | 'volume'

const DEMO: MusicTrack[] = [
  { id: 'd1', title: 'Sunset Lover', artist: 'Petit Biscuit', album: 'Presence', durationMs: 237000, artUrl: null, hue: ['#ff9a5a', '#d0456b', '#3b2a6b'] },
  { id: 'd2', title: 'Weightless', artist: 'Marconi Union', album: 'Weightless', durationMs: 290000, artUrl: null, hue: ['#8fd3f4', '#5b7cfa', '#1d2b64'] },
  { id: 'd3', title: 'Intro', artist: 'The xx', album: 'xx', durationMs: 128000, artUrl: null, hue: ['#f5f5f5', '#9a9a9a', '#151515'] },
  { id: 'd4', title: 'Night Owl', artist: 'Galimatias', album: 'Renaissance', durationMs: 245000, artUrl: null, hue: ['#ffd27a', '#ff6f61', '#4b1d52'] },
  { id: 'd5', title: 'Gooey', artist: 'Glass Animals', album: 'ZABA', durationMs: 289000, artUrl: null, hue: ['#7ee8a2', '#2f9f8f', '#173a3f'] },
  { id: 'd6', title: 'Holocene', artist: 'Bon Iver', album: 'Bon Iver', durationMs: 337000, artUrl: null, hue: ['#e7d8b5', '#9e8a6b', '#3d3427'] },
]

/** Placeholder playlist that loops on wall-clock time until Spotify is connected. */
export function demoMusic(now: number): MusicState {
  const total = DEMO.reduce((a, t) => a + t.durationMs, 0)
  let pos = now % total
  let idx = 0
  while (pos >= DEMO[idx].durationMs) {
    pos -= DEMO[idx].durationMs
    idx++
  }
  const track = DEMO[idx]
  return {
    source: 'demo',
    isPlaying: true,
    track,
    progressMs: pos,
    sampledAt: now,
    device: null,
    shuffle: false,
    repeat: 'off',
    liked: false,
    context: 'Playlist · Late Night Focus',
    queue: [1, 2, 3, 4].map((k) => DEMO[(idx + k) % DEMO.length]),
    recent: [],
    topTracks: DEMO.slice(0, 4),
    palette: { vivid: track.hue![1], dark: track.hue![2], light: track.hue![0] },
    lyrics: null,
    lyricsPlain: null,
    version: idx,
  }
}

export function progressNow(m: MusicState, now = Date.now()) {
  const dur = m.track?.durationMs ?? 0
  const p = m.isPlaying ? m.progressMs + (now - m.sampledAt) : m.progressMs
  return Math.max(0, Math.min(dur, p))
}

/** Index of the lyric line being sung at `ms`, or -1 before the first line. */
export function lyricIndex(lines: LyricLine[], ms: number) {
  let lo = -1
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].timeMs <= ms) lo = i
    else break
  }
  return lo
}

const images = new Map<string, HTMLImageElement | 'loading' | 'failed'>()
let imageListener: (() => void) | null = null

/** CORS-clean cover art (safe to draw into WebGL canvases); null until loaded. */
export function coverImage(url: string | null): HTMLImageElement | null {
  if (!url) return null
  const hit = images.get(url)
  if (hit instanceof HTMLImageElement) return hit
  if (hit) return null
  images.set(url, 'loading')
  const img = new Image()
  img.crossOrigin = 'anonymous'
  img.onload = () => {
    images.set(url, img)
    imageListener?.()
  }
  img.onerror = () => images.set(url, 'failed')
  img.src = url
  return null
}

function hexOf(r: number, g: number, b: number) {
  return `#${[r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const k = (n: number) => (n + h * 12) % 12
  const a = s * Math.min(l, 1 - l)
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))
  return [f(0) * 255, f(8) * 255, f(4) * 255]
}

/** Dominant saturated hue of the artwork, plus deep and pale variants for gradients and light. */
function paletteOf(img: HTMLImageElement): MusicPalette | null {
  try {
    const c = document.createElement('canvas')
    c.width = c.height = 32
    const ctx = c.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null
    ctx.drawImage(img, 0, 0, 32, 32)
    const px = ctx.getImageData(0, 0, 32, 32).data
    const bins = Array.from({ length: 18 }, () => ({ w: 0, h: 0, s: 0, l: 0 }))
    let grey = 0
    for (let i = 0; i < px.length; i += 4) {
      const r = px[i] / 255
      const g = px[i + 1] / 255
      const b = px[i + 2] / 255
      const max = Math.max(r, g, b)
      const min = Math.min(r, g, b)
      const l = (max + min) / 2
      const d = max - min
      const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1))
      grey += l
      if (d < 0.08 || l < 0.12 || l > 0.92) continue
      let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
      h = ((h * 60 + 360) % 360) / 360
      const w = s * (1 - Math.abs(l - 0.5) * 1.4)
      const bin = bins[Math.min(17, Math.floor(h * 18))]
      bin.w += w
      bin.h += h * w
      bin.s += s * w
      bin.l += l * w
    }
    const best = bins.reduce((a, b) => (b.w > a.w ? b : a))
    if (best.w < 1.5) {
      const l = grey / (px.length / 4)
      const v = 60 + l * 80
      return { vivid: hexOf(v, v, v + 6), dark: '#1c1c1f', light: '#e9e9ee' }
    }
    const h = best.h / best.w
    const s = Math.min(0.85, Math.max(0.45, best.s / best.w))
    return {
      vivid: hexOf(...hslToRgb(h, s, 0.5)),
      dark: hexOf(...hslToRgb(h, s * 0.6, 0.16)),
      light: hexOf(...hslToRgb(h, s * 0.8, 0.82)),
    }
  } catch {
    return null
  }
}

function parseLrc(lrc: string): LyricLine[] {
  const out: LyricLine[] = []
  for (const raw of lrc.split('\n')) {
    const m = raw.match(/^\[(\d+):(\d+(?:\.\d+)?)\](.*)$/)
    if (!m) continue
    out.push({ timeMs: (Number(m[1]) * 60 + Number(m[2])) * 1000, text: m[3].trim() })
  }
  return out.sort((a, b) => a.timeMs - b.timeMs)
}

type LrcRecord = { syncedLyrics?: string | null; plainLyrics?: string | null; instrumental?: boolean }

/** Synced lyrics from LRCLIB (free, keyless, CORS-enabled). */
async function fetchLyrics(t: MusicTrack): Promise<{ synced: LyricLine[] | null; plain: string[] | null }> {
  const artist = t.artist.split(', ')[0]
  const q = new URLSearchParams({
    track_name: t.title,
    artist_name: artist,
    album_name: t.album,
    duration: String(Math.round(t.durationMs / 1000)),
  })
  let rec: LrcRecord | null = null
  try {
    const res = await fetch(`https://lrclib.net/api/get?${q}`)
    if (res.ok) rec = (await res.json()) as LrcRecord
    if (!rec) {
      const s = await fetch(`https://lrclib.net/api/search?${new URLSearchParams({ track_name: t.title, artist_name: artist })}`)
      if (s.ok) {
        const list = (await s.json()) as LrcRecord[]
        rec = list.find((r) => r.syncedLyrics) ?? list[0] ?? null
      }
    }
  } catch {
    return { synced: null, plain: null }
  }
  if (!rec) return { synced: null, plain: null }
  if (rec.instrumental) return { synced: null, plain: ['♪ Instrumental'] }
  const synced = rec.syncedLyrics ? parseLrc(rec.syncedLyrics).filter((l, i, a) => l.text || i === a.length - 1) : null
  const plain = rec.plainLyrics ? rec.plainLyrics.split('\n').filter((l) => l.trim()) : null
  return { synced: synced?.length ? synced : null, plain }
}

type SpotifyImage = { url: string; width: number | null }
type SpotifyItem = {
  id: string
  name: string
  duration_ms: number
  type: 'track' | 'episode'
  artists?: { name: string }[]
  album?: { name: string; images: SpotifyImage[] }
  show?: { name: string; images: SpotifyImage[] }
  images?: SpotifyImage[]
}

function pickImage(list: SpotifyImage[] | undefined, want: number) {
  if (!list?.length) return null
  const sorted = [...list].sort((a, b) => (a.width ?? 0) - (b.width ?? 0))
  return (sorted.find((i) => (i.width ?? 0) >= want) ?? sorted[sorted.length - 1]).url
}

function toTrack(item: SpotifyItem | null | undefined, artSize = 300): MusicTrack | null {
  if (!item?.id) return null
  if (item.type === 'episode') {
    return {
      id: item.id,
      title: item.name,
      artist: item.show?.name ?? 'Podcast',
      album: item.show?.name ?? '',
      durationMs: item.duration_ms,
      artUrl: pickImage(item.images ?? item.show?.images, artSize),
    }
  }
  return {
    id: item.id,
    title: item.name,
    artist: (item.artists ?? []).map((a) => a.name).join(', '),
    album: item.album?.name ?? '',
    durationMs: item.duration_ms,
    artUrl: pickImage(item.album?.images, artSize),
  }
}

async function sha256base64url(text: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

function randomVerifier() {
  const bytes = crypto.getRandomValues(new Uint8Array(48))
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

/**
 * Live link to the listener's Spotify account (Authorization Code + PKCE, no server).
 * Polls playback, follows track changes with queue, like status, artwork colour, and lyrics,
 * and exposes the player controls used by the desk monitor and keyboard shortcuts.
 */
export class SpotifyLink {
  state: MusicState = emptyState()
  onChange: (() => void) | null = null
  onNotice: ((message: string, error?: boolean) => void) | null = null
  private tokens: Tokens | null = null
  private timer = 0
  private pausedUntil = 0
  private contextNames = new Map<string, string>()
  private lastQueueAt = 0
  private lastRecentAt = 0
  private lastTopAt = 0
  private likeCheckedAt = 0
  private trackId = ''
  private lyricsFor = ''

  constructor() {
    imageListener = () => this.onImage()
    try {
      const raw = localStorage.getItem(TOKEN_KEY)
      if (raw) this.tokens = JSON.parse(raw) as Tokens
    } catch {
      this.tokens = null
    }
  }

  get connected() {
    return !!this.tokens
  }

  /** Completes the OAuth redirect if the URL carries `?code=`, then starts polling. */
  async init() {
    const params = new URLSearchParams(location.search)
    const code = params.get('code')
    const err = params.get('error')
    if (code || err) history.replaceState(null, '', location.pathname)
    if (err) this.onNotice?.(`Spotify sign-in cancelled (${err})`, true)
    if (code) {
      const pending = sessionStorage.getItem(VERIFIER_KEY)
      sessionStorage.removeItem(VERIFIER_KEY)
      if (pending) {
        const { verifier, clientId } = JSON.parse(pending) as { verifier: string; clientId: string }
        const ok = await this.tokenRequest(clientId, {
          grant_type: 'authorization_code',
          code,
          redirect_uri: spotifyRedirectUri(),
          code_verifier: verifier,
        })
        this.onNotice?.(ok ? 'Spotify connected' : 'Spotify sign-in failed', !ok)
      }
    }
    if (this.tokens) void this.poll()
  }

  async connect(clientId: string) {
    const verifier = randomVerifier()
    sessionStorage.setItem(VERIFIER_KEY, JSON.stringify({ verifier, clientId }))
    const q = new URLSearchParams({
      client_id: clientId,
      response_type: 'code',
      redirect_uri: spotifyRedirectUri(),
      code_challenge_method: 'S256',
      code_challenge: await sha256base64url(verifier),
      scope: SCOPES.join(' '),
    })
    location.assign(`https://accounts.spotify.com/authorize?${q}`)
  }

  disconnect() {
    window.clearTimeout(this.timer)
    this.tokens = null
    localStorage.removeItem(TOKEN_KEY)
    this.state = emptyState()
    this.trackId = ''
    this.changed()
  }

  /** Re-poll soon, e.g. when the tab becomes visible again. */
  nudge(delay = 250) {
    if (!this.tokens) return
    window.clearTimeout(this.timer)
    this.timer = window.setTimeout(() => void this.poll(), delay)
  }

  async action(kind: SpotifyAction, frac = 0) {
    const s = this.state
    if (!this.tokens || !s.track) return
    let res: Response | null = null
    if (kind === 'toggle') {
      s.progressMs = progressNow(s)
      s.sampledAt = Date.now()
      s.isPlaying = !s.isPlaying
      this.changed()
      res = await this.api(s.isPlaying ? '/me/player/play' : '/me/player/pause', 'PUT')
    } else if (kind === 'next' || kind === 'previous') {
      res = await this.api(`/me/player/${kind}`, 'POST')
    } else if (kind === 'shuffle') {
      s.shuffle = !s.shuffle
      this.changed()
      res = await this.api(`/me/player/shuffle?state=${s.shuffle}`, 'PUT')
    } else if (kind === 'repeat') {
      s.repeat = s.repeat === 'off' ? 'context' : s.repeat === 'context' ? 'track' : 'off'
      this.changed()
      res = await this.api(`/me/player/repeat?state=${s.repeat}`, 'PUT')
    } else if (kind === 'seek') {
      s.progressMs = Math.round(frac * s.track.durationMs)
      s.sampledAt = Date.now()
      this.changed()
      res = await this.api(`/me/player/seek?position_ms=${s.progressMs}`, 'PUT')
    } else if (kind === 'volume') {
      const pct = Math.round(Math.max(0, Math.min(1, frac)) * 100)
      if (s.device) s.device.volume = pct
      this.changed()
      res = await this.api(`/me/player/volume?volume_percent=${pct}`, 'PUT')
    } else if (kind === 'like') {
      const id = s.track.id
      const want = !s.liked
      s.liked = want
      this.likeCheckedAt = Date.now() + 4000
      this.changed()
      const ok = await this.setLiked(id, want)
      if (this.trackId !== id) return
      if (ok) {
        this.onNotice?.(want ? 'Added to Liked Songs' : 'Removed from Liked Songs')
      } else {
        s.liked = !want
        this.changed()
        this.onNotice?.('Couldn\u2019t update Liked Songs \u2014 disconnect and reconnect Spotify in Settings', true)
      }
      this.likeCheckedAt = Date.now()
      this.nudge(1200)
      return
    }
    if (res && !res.ok) {
      if (res.status === 403) this.onNotice?.('Spotify Premium is needed to control playback', true)
      else if (res.status === 404) this.onNotice?.('Open Spotify on a device first', true)
      else this.onNotice?.(`Spotify said no (${res.status})`, true)
    }
    if (kind === 'next' || kind === 'previous') this.lastQueueAt = 0
    this.nudge(450)
  }

  /** Devices that can play right now (phone, desktop app, speakers). */
  async devices(): Promise<SpotifyDevice[] | null> {
    const d = await this.json<{
      devices: { id: string | null; name: string; type: string; is_active: boolean; volume_percent: number | null; is_restricted: boolean }[]
    }>('/me/player/devices')
    if (!d) return null
    return d.devices
      .filter((x) => x.id && !x.is_restricted)
      .map((x) => ({ id: x.id!, name: x.name, type: x.type, active: x.is_active, volume: x.volume_percent }))
  }

  /** The listener's playlists, newest activity first as Spotify returns them. */
  async playlists(): Promise<SpotifyPlaylist[] | null> {
    const d = await this.json<{
      items: ({ id: string; name: string; uri: string; images: { url: string }[] | null; tracks?: { total: number } } | null)[]
    }>('/me/playlists?limit=40')
    if (!d) return null
    return d.items
      .filter((p): p is NonNullable<typeof p> => !!p)
      .map((p) => ({ id: p.id, name: p.name, uri: p.uri, artUrl: p.images?.[p.images.length - 1]?.url ?? p.images?.[0]?.url ?? null, count: p.tracks?.total ?? null }))
  }

  /** Moves playback to another device and keeps playing. */
  async transfer(deviceId: string) {
    const res = await this.api('/me/player', 'PUT', { device_ids: [deviceId], play: true })
    this.report(res, 'Couldn\u2019t switch device')
    this.nudge(700)
    return !!res?.ok
  }

  /** Starts a playlist or album, on the current device or the first one Spotify can find. */
  async play(what: { context?: string; uris?: string[] }) {
    let device = ''
    if (!this.state.device) {
      const list = await this.devices()
      const pick = list?.find((d) => d.active) ?? list?.[0]
      if (!pick) {
        this.onNotice?.('Open Spotify on a device first', true)
        return false
      }
      device = `?device_id=${pick.id}`
    }
    const body = what.context ? { context_uri: what.context } : { uris: what.uris }
    const res = await this.api(`/me/player/play${device}`, 'PUT', body)
    this.report(res, 'Couldn\u2019t start that')
    this.lastQueueAt = 0
    this.nudge(600)
    return !!res?.ok
  }

  /** Plays your saved songs (Spotify has no Liked Songs context to hand over, so queue the latest 50). */
  async playLiked() {
    const d =
      (await this.json<{ items: { track: { uri: string } }[] }>('/me/tracks?limit=50')) ??
      null
    const uris = d?.items.map((i) => i.track.uri) ?? []
    if (!uris.length) {
      this.onNotice?.('Couldn\u2019t load Liked Songs', true)
      return false
    }
    return this.play({ uris })
  }

  private report(res: Response | null, fallback: string) {
    if (res?.ok) return
    if (res?.status === 403) this.onNotice?.('Spotify Premium is needed to control playback', true)
    else if (res?.status === 404) this.onNotice?.('Open Spotify on a device first', true)
    else this.onNotice?.(`${fallback} (${res?.status ?? 'offline'})`, true)
  }

  /**
   * Saves or removes a track. Spotify moved library calls to `/me/library` (by URI) and is retiring
   * `/me/tracks`, so try the new endpoint first and fall back to the old one.
   */
  private async setLiked(id: string, want: boolean) {
    const method = want ? 'PUT' : 'DELETE'
    const a = await this.api(`/me/library?uris=${encodeURIComponent(`spotify:track:${id}`)}`, method)
    if (a?.ok) return true
    const b = await this.api(`/me/tracks?ids=${id}`, method)
    return !!b?.ok
  }

  /** Whether the track is in Liked Songs, or null when Spotify wouldn't say. */
  private async isLiked(id: string) {
    const a = await this.json<boolean[]>(`/me/library/contains?uris=${encodeURIComponent(`spotify:track:${id}`)}`)
    if (a) return !!a[0]
    const b = await this.json<boolean[]>(`/me/tracks/contains?ids=${id}`)
    return b ? !!b[0] : null
  }

  private changed() {
    this.state.version++
    this.onChange?.()
  }

  private onImage() {
    const url = this.state.track?.artUrl
    const img = url ? coverImage(url) : null
    if (img && !this.state.palette) this.state.palette = paletteOf(img)
    this.changed()
  }

  private saveTokens() {
    if (this.tokens) localStorage.setItem(TOKEN_KEY, JSON.stringify(this.tokens))
  }

  private async tokenRequest(clientId: string, body: Record<string, string>) {
    try {
      const res = await fetch('https://accounts.spotify.com/api/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: clientId, ...body }),
      })
      if (!res.ok) return false
      const json = (await res.json()) as { access_token: string; refresh_token?: string; expires_in: number }
      this.tokens = {
        access: json.access_token,
        refresh: json.refresh_token ?? this.tokens?.refresh ?? '',
        expiresAt: Date.now() + (json.expires_in - 60) * 1000,
        clientId,
      }
      this.saveTokens()
      return true
    } catch {
      return false
    }
  }

  private async accessToken() {
    if (!this.tokens) return null
    if (Date.now() > this.tokens.expiresAt) {
      const ok = await this.tokenRequest(this.tokens.clientId, {
        grant_type: 'refresh_token',
        refresh_token: this.tokens.refresh,
      })
      if (!ok) {
        this.onNotice?.('Spotify session expired — reconnect in Settings', true)
        this.disconnect()
        return null
      }
    }
    return this.tokens.access
  }

  private async api(path: string, method = 'GET', body?: unknown): Promise<Response | null> {
    if (Date.now() < this.pausedUntil) return null
    const token = await this.accessToken()
    if (!token) return null
    const send = (t: string) =>
      fetch(`${API}${path}`, {
        method,
        headers: body === undefined ? { Authorization: `Bearer ${t}` } : { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    try {
      let res = await send(token)
      if (res.status === 401 && this.tokens) {
        this.tokens.expiresAt = 0
        const fresh = await this.accessToken()
        if (!fresh) return null
        res = await send(fresh)
      }
      if (res.status === 429) {
        const wait = Number(res.headers.get('Retry-After') ?? '5')
        this.pausedUntil = Date.now() + Math.max(2, wait) * 1000
      }
      return res
    } catch {
      return null
    }
  }

  private async json<T>(path: string): Promise<T | null> {
    const res = await this.api(path)
    if (!res || !res.ok || res.status === 204) return null
    try {
      return (await res.json()) as T
    } catch {
      return null
    }
  }

  private async poll() {
    window.clearTimeout(this.timer)
    if (!this.tokens) return
    const s = this.state
    s.source = 'spotify'
    type Player = {
      is_playing: boolean
      progress_ms: number | null
      item: SpotifyItem | null
      shuffle_state: boolean
      repeat_state: 'off' | 'context' | 'track'
      device: { name: string; type: string; volume_percent: number | null } | null
      context: { type: string; uri: string } | null
    }
    const res = await this.api('/me/player?additional_types=track,episode')
    if (res && res.ok && res.status !== 204) {
      const p = (await res.json().catch(() => null)) as Player | null
      const track = toTrack(p?.item, 640)
      if (p && track) {
        const before = `${s.isPlaying}|${s.shuffle}|${s.repeat}|${s.device?.name}|${s.device?.volume}`
        const drift = Math.abs(progressNow(s) - (p.progress_ms ?? 0))
        s.isPlaying = p.is_playing
        s.progressMs = p.progress_ms ?? 0
        s.sampledAt = Date.now()
        s.shuffle = p.shuffle_state
        s.repeat = p.repeat_state
        s.device = p.device ? { name: p.device.name, type: p.device.type, volume: p.device.volume_percent } : null
        const after = `${s.isPlaying}|${s.shuffle}|${s.repeat}|${s.device?.name}|${s.device?.volume}`
        if (track.id !== this.trackId) {
          this.trackId = track.id
          s.track = track
          s.liked = false
          s.palette = null
          s.lyrics = null
          s.lyricsPlain = null
          const img = coverImage(track.artUrl)
          if (img) s.palette = paletteOf(img)
          this.lastQueueAt = 0
          void this.followTrack(track, p.context)
          this.changed()
        } else if (before !== after || drift > 2500) {
          this.changed()
        }
      }
    } else if (res && (res.status === 204 || res.ok)) {
      if (s.track || s.isPlaying) {
        s.track = null
        s.isPlaying = false
        this.trackId = ''
        this.changed()
      }
    }

    const now = Date.now()
    if (s.track && now - this.likeCheckedAt > 12000) {
      // Catches hearts toggled in the Spotify app itself.
      const id = s.track.id
      this.likeCheckedAt = now
      const liked = await this.isLiked(id)
      if (liked !== null && this.trackId === id && liked !== s.liked && Date.now() > this.likeCheckedAt) {
        s.liked = liked
        this.changed()
      }
    }
    if (s.track && now - this.lastQueueAt > 20000) {
      this.lastQueueAt = now
      const q = await this.json<{ queue: SpotifyItem[] }>('/me/player/queue')
      if (q) {
        s.queue = q.queue.map((i) => toTrack(i, 64)).filter((t): t is MusicTrack => !!t).slice(0, 5)
        this.changed()
      }
    }
    if (now - this.lastRecentAt > (s.track ? 120000 : 60000)) {
      this.lastRecentAt = now
      const r = await this.json<{ items: { track: SpotifyItem }[] }>('/me/player/recently-played?limit=6')
      if (r) {
        s.recent = r.items.map((i) => toTrack(i.track, 300)).filter((t): t is MusicTrack => !!t)
        this.changed()
      }
    }
    if (now - this.lastTopAt > 30 * 60000) {
      this.lastTopAt = now
      const t = await this.json<{ items: SpotifyItem[] }>('/me/top/tracks?time_range=short_term&limit=4')
      if (t) {
        s.topTracks = t.items.map((i) => toTrack({ ...i, type: 'track' }, 64)).filter((x): x is MusicTrack => !!x)
        this.changed()
      }
    }

    const visible = document.visibilityState === 'visible'
    const delay = !visible ? 15000 : s.isPlaying ? 3000 : 6000
    this.timer = window.setTimeout(() => void this.poll(), delay)
  }

  /** Per-track extras: like status, where it is playing from, and lyrics. */
  private async followTrack(track: MusicTrack, context: { type: string; uri: string } | null) {
    const s = this.state
    const liked = await this.isLiked(track.id)
    if (this.trackId !== track.id) return
    this.likeCheckedAt = Date.now()
    // Playing from Liked Songs means it is liked, even if the lookup was refused.
    s.liked = liked ?? !!context?.uri.endsWith(':collection')
    s.context = await this.contextName(context)
    this.changed()

    if (this.lyricsFor === track.id) return
    this.lyricsFor = track.id
    const lyr = await fetchLyrics(track)
    if (this.trackId !== track.id) return
    s.lyrics = lyr.synced
    s.lyricsPlain = lyr.plain
    this.changed()
  }

  private async contextName(context: { type: string; uri: string } | null) {
    if (!context) return null
    const cached = this.contextNames.get(context.uri)
    if (cached) return cached
    const id = context.uri.split(':').pop() ?? ''
    let label: string | null = null
    if (context.uri.endsWith(':collection')) label = 'Liked Songs'
    else if (context.type === 'playlist') {
      const p = await this.json<{ name: string }>(`/playlists/${id}?fields=name`)
      label = `Playlist · ${p?.name ?? 'Playlist'}`
    } else if (context.type === 'album') {
      label = `Album · ${this.state.track?.album ?? ''}`
    } else if (context.type === 'artist') {
      const a = await this.json<{ name: string }>(`/artists/${id}`)
      label = `Artist · ${a?.name ?? ''}`
    } else if (context.type === 'show') label = 'Podcast'
    if (label) this.contextNames.set(context.uri, label)
    return label
  }
}

function emptyState(): MusicState {
  return {
    source: 'spotify',
    isPlaying: false,
    track: null,
    progressMs: 0,
    sampledAt: Date.now(),
    device: null,
    shuffle: false,
    repeat: 'off',
    liked: false,
    context: null,
    queue: [],
    recent: [],
    topTracks: [],
    palette: null,
    lyrics: null,
    lyricsPlain: null,
    version: 0,
  }
}
