import type { WeatherSnapshot } from './types'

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

export function sampleWeather(now = Date.now()): WeatherSnapshot {
  const hour = new Date(now).getHours()
  const isDay = hour >= 6 && hour < 19
  return {
    temperatureC: isDay ? 22 : 14,
    weatherCode: 2,
    cloudCover: 45,
    precipitation: 0,
    windSpeed: 12,
    isDay,
    label: 'Partly cloudy',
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
    'temperature_2m,is_day,precipitation,weather_code,cloud_cover,wind_speed_10m',
  )
  url.searchParams.set('timezone', 'auto')

  const res = await fetch(url.toString())
  if (!res.ok) throw new Error(`Weather HTTP ${res.status}`)
  const data = (await res.json()) as {
    current: {
      temperature_2m: number
      is_day: number
      precipitation: number
      weather_code: number
      cloud_cover: number
      wind_speed_10m: number
    }
  }
  const c = data.current
  const code = c.weather_code
  return {
    temperatureC: c.temperature_2m,
    weatherCode: code,
    cloudCover: c.cloud_cover,
    precipitation: c.precipitation,
    windSpeed: c.wind_speed_10m,
    isDay: c.is_day === 1,
    label: weatherLabel(code),
    fetchedAt: Date.now(),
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
