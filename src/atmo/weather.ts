import type { HourlyForecast, WeatherSnapshot } from './types'

const SYDNEY = { latitude: -33.8688, longitude: 151.2093, placeLabel: 'Sydney' }

const WMO_LABELS: Record<number, string> = {
  0: 'Clear',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Rime fog',
  51: 'Light drizzle',
  53: 'Drizzle',
  55: 'Heavy drizzle',
  61: 'Light rain',
  63: 'Rain',
  65: 'Heavy rain',
  71: 'Light snow',
  73: 'Snow',
  75: 'Heavy snow',
  80: 'Rain showers',
  81: 'Showers',
  82: 'Violent showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm',
  99: 'Thunderstorm',
}

export function weatherLabel(code: number): string {
  return WMO_LABELS[code] ?? 'Mixed sky'
}

export function uvLabel(uv: number | null): string {
  if (uv == null || Number.isNaN(uv)) return '—'
  if (uv < 3) return 'Low'
  if (uv < 6) return 'Moderate'
  if (uv < 8) return 'High'
  if (uv < 11) return 'Very high'
  return 'Extreme'
}

function hourLabel(d: Date): string {
  return d
    .toLocaleTimeString([], { hour: 'numeric' })
    .toLowerCase()
    .replace(/\s/g, '')
}

function sampleHourly(now: number): HourlyForecast[] {
  const start = new Date(now)
  start.setMinutes(0, 0, 0)
  const codes = [61, 63, 61, 53, 3, 2, 2, 1, 0, 0, 2, 3]
  return codes.map((code, i) => {
    const at = new Date(start.getTime() + i * 3600_000)
    return {
      at: at.getTime(),
      hourLabel: hourLabel(at),
      temperatureC: 14 + Math.round(Math.sin(i / 3) * 4 + i * 0.4),
      weatherCode: code,
      label: weatherLabel(code),
      precipChance: code >= 51 ? 60 + (i % 3) * 10 : 10 + i * 2,
      precipitation: code >= 61 ? 0.4 : code >= 51 ? 0.1 : 0,
    }
  })
}

export function sampleWeather(now = Date.now()): WeatherSnapshot {
  const hour = new Date(now).getHours()
  const isDay = hour >= 6 && hour < 19
  const uv = isDay ? 5.2 : 0.2
  return {
    temperatureC: isDay ? 22 : 14,
    feelsLikeC: isDay ? 21 : 12,
    weatherCode: 2,
    cloudCover: 45,
    precipitation: 0,
    windSpeed: 12,
    isDay,
    label: 'Partly cloudy',
    uvIndexMax: uv,
    uvLabel: uvLabel(uv),
    hourly: sampleHourly(now),
    fetchedAt: now,
    source: 'sample',
    placeLabel: 'Sample sky',
  }
}

type FetchOpts = {
  latitude: number
  longitude: number
  placeLabel: string
}

export async function fetchWeather(opts: FetchOpts): Promise<WeatherSnapshot> {
  const url = new URL('https://api.open-meteo.com/v1/forecast')
  url.searchParams.set('latitude', String(opts.latitude))
  url.searchParams.set('longitude', String(opts.longitude))
  url.searchParams.set(
    'current',
    'temperature_2m,apparent_temperature,is_day,precipitation,weather_code,cloud_cover,wind_speed_10m',
  )
  url.searchParams.set(
    'hourly',
    'temperature_2m,weather_code,precipitation_probability,precipitation',
  )
  url.searchParams.set('daily', 'uv_index_max')
  url.searchParams.set('forecast_days', '2')
  url.searchParams.set('timezone', 'auto')

  const res = await fetch(url.toString(), { cache: 'no-store' })
  if (!res.ok) throw new Error(`Weather HTTP ${res.status}`)
  const data = (await res.json()) as {
    current: {
      temperature_2m: number
      apparent_temperature: number
      is_day: number
      precipitation: number
      weather_code: number
      cloud_cover: number
      wind_speed_10m: number
      time?: string
    }
    hourly: {
      time: string[]
      temperature_2m: number[]
      weather_code: number[]
      precipitation_probability: (number | null)[]
      precipitation: number[]
    }
    daily: {
      time: string[]
      uv_index_max: (number | null)[]
    }
  }

  const c = data.current
  const code = c.weather_code
  const now = Date.now()

  // Next 12 hours from the current hour onward
  const hourly: HourlyForecast[] = []
  const times = data.hourly.time
  for (let i = 0; i < times.length && hourly.length < 12; i++) {
    const at = new Date(times[i]!).getTime()
    if (at + 3600_000 < now) continue
    const wcode = data.hourly.weather_code[i] ?? 0
    hourly.push({
      at,
      hourLabel: hourLabel(new Date(at)),
      temperatureC: data.hourly.temperature_2m[i] ?? c.temperature_2m,
      weatherCode: wcode,
      label: weatherLabel(wcode),
      precipChance: data.hourly.precipitation_probability[i] ?? 0,
      precipitation: data.hourly.precipitation[i] ?? 0,
    })
  }

  const uv = data.daily.uv_index_max?.[0] ?? null

  return {
    temperatureC: c.temperature_2m,
    feelsLikeC: c.apparent_temperature,
    weatherCode: code,
    cloudCover: c.cloud_cover,
    precipitation: c.precipitation,
    windSpeed: c.wind_speed_10m,
    isDay: c.is_day === 1,
    label: weatherLabel(code),
    uvIndexMax: uv,
    uvLabel: uvLabel(uv),
    hourly,
    fetchedAt: now,
    source: 'live',
    placeLabel: opts.placeLabel,
  }
}

export async function resolveLocation(
  mode: 'auto' | 'sydney' | 'manual',
  manual: { latitude: number; longitude: number },
): Promise<{ latitude: number; longitude: number; placeLabel: string }> {
  if (mode === 'sydney') return { ...SYDNEY }
  if (mode === 'manual') {
    return {
      latitude: manual.latitude,
      longitude: manual.longitude,
      placeLabel: `${manual.latitude.toFixed(2)}°, ${manual.longitude.toFixed(2)}°`,
    }
  }

  if (!('geolocation' in navigator)) return { ...SYDNEY }

  try {
    const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: false,
        timeout: 8000,
        maximumAge: 600_000,
      })
    })
    return {
      latitude: pos.coords.latitude,
      longitude: pos.coords.longitude,
      placeLabel: 'Near you',
    }
  } catch {
    return { ...SYDNEY }
  }
}
