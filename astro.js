// Small astronomy helpers for the tools: where the Sun is, whether a satellite is in sunlight,
// where a satellite appears in the sky from a place on the ground, and orbit facts from a TLE.
// Accuracy is "good enough to show on a map" (Sun to ~0.01°, look angles to ~0.2°), not for pointing a dish.

const DEG = Math.PI / 180
const RE = 6371          // mean Earth radius, km (shadow and look-angle maths)
const RE_EQ = 6378.137   // equatorial radius, km (orbit heights)
const MU = 398600.4418   // Earth's gravitational parameter, km³/s²

const jd = t => t / 864e5 + 2440587.5
const wrap180 = d => ((((d % 360) + 540) % 360) - 180)

// Sun's declination and the point on Earth where it is directly overhead (degrees)
export function sunPosition(t) {
  const n = jd(t) - 2451545.0
  const L = 280.46 + 0.9856474 * n
  const g = (357.528 + 0.9856003 * n) * DEG
  const lam = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * DEG
  const eps = (23.439 - 0.0000004 * n) * DEG
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam)) / DEG
  const dec = Math.asin(Math.sin(eps) * Math.sin(lam)) / DEG
  const gmst = 280.46061837 + 360.98564736629 * n
  return { dec, lat: dec, lon: wrap180(ra - gmst) }
}

// Unit vector, Earth-fixed, for a latitude/longitude
const unit = (lat, lon) => {
  const a = lat * DEG, b = lon * DEG
  return [Math.cos(a) * Math.cos(b), Math.cos(a) * Math.sin(b), Math.sin(a)]
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

// Is a satellite (lat, lon in degrees, alt in km) in sunlight? Earth's shadow treated as a cylinder.
export function isSunlit(pos, sun) {
  const u = unit(pos.lat, pos.lon), r = RE + pos.alt
  const s = unit(sun.lat, sun.lon)
  const along = r * dot(u, s)
  if (along > 0) return true
  const perp2 = r * r - along * along
  return perp2 > RE * RE
}

// How high the Sun is above the horizon at a place (degrees)
export const sunElevation = (lat, lon, sun) => Math.asin(dot(unit(lat, lon), unit(sun.lat, sun.lon))) / DEG

// Prepare an observer once, then call look() for many satellites
export function observer(lat, lon, altM = 0) {
  const up = unit(lat, lon), r0 = RE + altM / 1000
  const O = up.map(v => v * r0)
  const b = lon * DEG, a = lat * DEG
  const east = [-Math.sin(b), Math.cos(b), 0]
  const north = [-Math.sin(a) * Math.cos(b), -Math.sin(a) * Math.sin(b), Math.cos(a)]
  return {
    lat, lon,
    // elevation (°), azimuth (° from north) and range (km) of a satellite
    look(pos) {
      const u = unit(pos.lat, pos.lon), r = RE + pos.alt
      const d = [u[0] * r - O[0], u[1] * r - O[1], u[2] * r - O[2]]
      const range = Math.hypot(d[0], d[1], d[2])
      const el = Math.asin(dot(d, up) / range) / DEG
      const az = (Math.atan2(dot(d, east), dot(d, north)) / DEG + 360) % 360
      return { el, az, range }
    },
  }
}

// Orbit facts straight from the TLE
export function orbitInfo(tle1, tle2) {
  const inc = parseFloat(tle2.slice(8, 16))
  const ecc = parseFloat('0.' + tle2.slice(26, 33).trim())
  const n = parseFloat(tle2.slice(52, 63)) // revolutions per day
  if (!n) return null
  const nRad = n * 2 * Math.PI / 86400
  const a = Math.cbrt(MU / (nRad * nRad))
  const yy = parseInt(tle1.slice(18, 20), 10), doy = parseFloat(tle1.slice(20, 32))
  const epoch = Date.UTC(yy < 57 ? 2000 + yy : 1900 + yy, 0, 1) + (doy - 1) * 864e5
  return {
    inclination: inc, eccentricity: ecc, periodMin: 1440 / n, a,
    perigee: a * (1 - ecc) - RE_EQ, apogee: a * (1 + ecc) - RE_EQ, epoch,
  }
}

// Orbital speed (km/s) at the satellite's current height
export const speedAt = (info, alt) => info ? Math.sqrt(MU * (2 / (RE_EQ + alt) - 1 / info.a)) : null
