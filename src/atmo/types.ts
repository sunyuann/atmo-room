export type WeatherSnapshot = {
  temperatureC: number
  weatherCode: number
  cloudCover: number
  precipitation: number
  windSpeed: number
  isDay: boolean
  label: string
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

export type AtmoSettings = {
  locationMode: 'auto' | 'sydney' | 'manual'
  latitude: number
  longitude: number
  micEnabled: boolean
  sensitivity: number
  motion: number
  showHud: boolean
}

export type AtmoSignals = {
  weather: WeatherSnapshot
  audio: AudioBands
  activity: ActivitySnapshot
  now: number
  hour: number
}
