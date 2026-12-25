export type HourlyForecast = {
  /** Epoch ms for the hour start */
  at: number
  hourLabel: string
  temperatureC: number
  weatherCode: number
  label: string
  precipChance: number
  precipitation: number
}

export type WeatherSnapshot = {
  temperatureC: number
  feelsLikeC: number
  weatherCode: number
  cloudCover: number
  precipitation: number
  windSpeed: number
  isDay: boolean
  label: string
  uvIndexMax: number | null
  uvLabel: string
  hourly: HourlyForecast[]
  fetchedAt: number
  source: 'live' | 'sample'
  placeLabel: string
}

export type AudioBands = {
  level: number
  bass: number
  mid: number
  treble: number
  active: boolean
}

export type ActivitySnapshot = {
  busy: number
  idleSeconds: number
  focused: boolean
  visible: boolean
}

export type MusicTrack = {
  id: string
  title: string
  artist: string
  album: string
  durationMs: number
  artUrl: string | null
  /** Gradient colours for generated cover art when there is no real artwork. */
  hue?: [string, string, string]
}

export type LyricLine = { timeMs: number; text: string }

export type MusicPalette = { vivid: string; dark: string; light: string }

export type MusicState = {
  source: 'demo' | 'spotify'
  isPlaying: boolean
  track: MusicTrack | null
  /** Playback position at `sampledAt` (epoch ms); extrapolate while playing. */
  progressMs: number
  sampledAt: number
  device: { name: string; type: string; volume: number | null } | null
  shuffle: boolean
  repeat: 'off' | 'context' | 'track'
  liked: boolean
  context: string | null
  queue: MusicTrack[]
  recent: MusicTrack[]
  topTracks: MusicTrack[]
  palette: MusicPalette | null
  lyrics: LyricLine[] | null
  lyricsPlain: string[] | null
  /** Bumps whenever anything that is painted changes. */
  version: number
}

export type QualityMode = 'standard' | 'hd' | 'ultra'

export type AtmoSettings = {
  locationMode: 'auto' | 'sydney' | 'manual'
  latitude: number
  longitude: number
  motion: number
  quality: QualityMode
  showHud: boolean
  lampOn: boolean
  spotifyClientId: string
  showLyrics: boolean
  albumGlow: boolean
  showNowPlaying: boolean
  lyricHud: boolean
  topWidget: TopWidgetMode
  focusMin: number
  breakMin: number
  timerMin: number
  visualiser: VisualiserStyle
  showQueue: boolean
  focusMode: boolean
  keepAwake: boolean
}

export type ViewName = 'room' | 'desk' | 'window'

export type TaskItem = { id: string; text: string; done: boolean; doneAt?: number }

export type VisualiserStyle = 'off' | 'aurora'

export type TopWidgetMode = 'pomodoro' | 'timer' | 'stopwatch' | 'moon' | 'off'

export type AtmoSignals = {
  weather: WeatherSnapshot
  audio: AudioBands
  activity: ActivitySnapshot
  now: number
  hour: number
  latitude: number
  longitude: number
  music: MusicState
  showLyrics: boolean
  albumGlow: boolean
}
