// Moon position and phase for a date and place, after the formulas used by SunCalc
// (Astronomy Answers / Meeus approximations, accurate to well under a degree).

const RAD = Math.PI / 180
const DAY_MS = 86400000
const J1970 = 2440588
const J2000 = 2451545
const OBLIQUITY = RAD * 23.4397

function toDays(date: Date) {
  return date.getTime() / DAY_MS - 0.5 + J1970 - J2000
}

function rightAscension(l: number, b: number) {
  return Math.atan2(Math.sin(l) * Math.cos(OBLIQUITY) - Math.tan(b) * Math.sin(OBLIQUITY), Math.cos(l))
}

function declination(l: number, b: number) {
  return Math.asin(Math.sin(b) * Math.cos(OBLIQUITY) + Math.cos(b) * Math.sin(OBLIQUITY) * Math.sin(l))
}

function sunCoords(d: number) {
  const m = RAD * (357.5291 + 0.98560028 * d)
  const c = RAD * (1.9148 * Math.sin(m) + 0.02 * Math.sin(2 * m) + 0.0003 * Math.sin(3 * m))
  const l = m + c + RAD * 102.9372 + Math.PI
  return { dec: declination(l, 0), ra: rightAscension(l, 0) }
}

function moonCoords(d: number) {
  const l0 = RAD * (218.316 + 13.176396 * d)
  const m = RAD * (134.963 + 13.064993 * d)
  const f = RAD * (93.272 + 13.22935 * d)
  const l = l0 + RAD * 6.289 * Math.sin(m)
  const b = RAD * 5.128 * Math.sin(f)
  return { ra: rightAscension(l, b), dec: declination(l, b), dist: 385001 - 20905 * Math.cos(m) }
}

export type MoonState = {
  /** Compass bearing in radians, 0 = north, clockwise (east = +π/2). */
  bearing: number
  /** Altitude above the horizon in radians. */
  altitude: number
  /** Illuminated fraction of the disc, 0 (new) to 1 (full). */
  fraction: number
  /** Phase angle in radians: 0 when full, π when new. */
  phaseAngle: number
  /** Direction of the bright limb on the sky, measured anticlockwise from straight up. */
  limbAngle: number
}

export function moonState(date: Date, latitude: number, longitude: number): MoonState {
  const d = toDays(date)
  const phi = RAD * latitude
  const lw = RAD * -longitude
  const moon = moonCoords(d)
  const sun = sunCoords(d)

  const hourAngle = RAD * (280.16 + 360.9856235 * d) - lw - moon.ra
  const altitude = Math.asin(
    Math.sin(phi) * Math.sin(moon.dec) + Math.cos(phi) * Math.cos(moon.dec) * Math.cos(hourAngle),
  )
  // SunCalc azimuth runs from south toward west; turn it into a compass bearing.
  const azimuth = Math.atan2(
    Math.sin(hourAngle),
    Math.cos(hourAngle) * Math.sin(phi) - Math.tan(moon.dec) * Math.cos(phi),
  )
  const parallactic = Math.atan2(
    Math.sin(hourAngle),
    Math.tan(phi) * Math.cos(moon.dec) - Math.sin(moon.dec) * Math.cos(hourAngle),
  )

  const sunDist = 149598000
  const elong = Math.acos(
    Math.sin(sun.dec) * Math.sin(moon.dec) + Math.cos(sun.dec) * Math.cos(moon.dec) * Math.cos(sun.ra - moon.ra),
  )
  const phaseAngle = Math.atan2(sunDist * Math.sin(elong), moon.dist - sunDist * Math.cos(elong))
  const angle = Math.atan2(
    Math.cos(sun.dec) * Math.sin(sun.ra - moon.ra),
    Math.sin(sun.dec) * Math.cos(moon.dec) - Math.cos(sun.dec) * Math.sin(moon.dec) * Math.cos(sun.ra - moon.ra),
  )

  return {
    bearing: azimuth + Math.PI,
    altitude,
    fraction: (1 + Math.cos(phaseAngle)) / 2,
    phaseAngle,
    limbAngle: angle - parallactic,
  }
}

const PHASE_NAMES = [
  'New moon',
  'Waxing crescent',
  'First quarter',
  'Waxing gibbous',
  'Full moon',
  'Waning gibbous',
  'Last quarter',
  'Waning crescent',
]

/** Human-readable phase name, from the age of the moon in its 29.53-day cycle. */
export function moonPhaseName(date: Date) {
  const knownNew = Date.UTC(2000, 0, 6, 18, 14)
  const age = (((date.getTime() - knownNew) / DAY_MS) % 29.530588853 + 29.530588853) % 29.530588853
  return PHASE_NAMES[Math.round((age / 29.530588853) * 8) % 8]
}
