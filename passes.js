// Ground-station pass prediction using satellite.js (loaded globally as window.satellite).
// A "pass" is the time a satellite spends above the station's minimum elevation.

const DEG = Math.PI / 180

// Elevation / azimuth (degrees) and range (km) of a satellite from a station at time t (ms)
export function lookAt(satrec, station, t) {
  const S = window.satellite
  const date = new Date(t)
  const pv = S.propagate(satrec, date)
  if (!pv || !pv.position) return null
  const gmst = S.gstime(date)
  const ecf = S.eciToEcf(pv.position, gmst)
  const obs = { latitude: station.latitude * DEG, longitude: station.longitude * DEG, height: (station.altitude_m || 0) / 1000 }
  const la = S.ecfToLookAngles(obs, ecf)
  return { el: la.elevation / DEG, az: ((la.azimuth / DEG) % 360 + 360) % 360, range: la.rangeSat }
}

// Find where elevation crosses `min` between t0 (below/above) and t1 (the opposite), to ~1 s
function crossing(satrec, station, min, t0, t1) {
  const up0 = (lookAt(satrec, station, t0)?.el ?? -90) >= min
  for (let i = 0; i < 24 && t1 - t0 > 1000; i++) {
    const tm = (t0 + t1) / 2
    if (((lookAt(satrec, station, tm)?.el ?? -90) >= min) === up0) t0 = tm
    else t1 = tm
  }
  return (t0 + t1) / 2
}

// Peak elevation between a and b (golden-section search), to ~1 s
function peak(satrec, station, a, b) {
  const g = (Math.sqrt(5) - 1) / 2
  let c = b - g * (b - a), d = a + g * (b - a)
  for (let i = 0; i < 40 && b - a > 1000; i++) {
    if ((lookAt(satrec, station, c)?.el ?? -90) > (lookAt(satrec, station, d)?.el ?? -90)) b = d
    else a = c
    c = b - g * (b - a); d = a + g * (b - a)
  }
  const t = (a + b) / 2
  return { t, el: lookAt(satrec, station, t)?.el ?? -90 }
}

/**
 * Passes of one satellite over a station between `from` and `from + hours`.
 * Returns [{ aos, los, tca, maxEl, azAos, azLos, duration, inProgress, endsAfter, continuous }], times in ms.
 */
export function findPasses(satrec, station, { from = Date.now(), hours = 24, stepS = 30 } = {}) {
  const min = Number(station.min_elevation ?? 10)
  const end = from + hours * 3600e3
  const step = stepS * 1000
  const out = []
  let prev = lookAt(satrec, station, from)
  if (!prev) return out
  let start = prev.el >= min ? from : null // already above the horizon mask
  let bestT = from, bestEl = prev.el

  for (let t = from + step; t <= end + step; t += step) {
    const tt = Math.min(t, end)
    const cur = lookAt(satrec, station, tt)
    if (!cur) break
    const wasUp = prev.el >= min, isUp = cur.el >= min
    if (!wasUp && isUp) {
      start = crossing(satrec, station, min, tt - step, tt)
      bestT = tt; bestEl = cur.el
    } else if (isUp && cur.el > bestEl) {
      bestT = tt; bestEl = cur.el
    }
    if (wasUp && !isUp && start != null) {
      const los = crossing(satrec, station, min, tt - step, tt)
      out.push(makePass(satrec, station, start, los, bestT, step, start === from, false))
      start = null; bestEl = -90
    }
    prev = cur
    if (tt === end) break
  }
  if (start != null) out.push(makePass(satrec, station, start, end, bestT, step, start === from, true))
  return out
}

function makePass(satrec, station, aos, los, nearPeak, step, inProgress, open) {
  const p = peak(satrec, station, Math.max(aos, nearPeak - step), Math.min(los, nearPeak + step))
  const a = lookAt(satrec, station, aos), b = lookAt(satrec, station, los)
  return {
    aos, los, tca: p.t, maxEl: p.el,
    azAos: a?.az ?? null, azLos: b?.az ?? null,
    duration: (los - aos) / 1000,
    inProgress,                       // already above the mask at the start of the window
    endsAfter: open,                  // still above the mask at the end of the window
    continuous: inProgress && open,   // above the mask for the whole window (e.g. geostationary)
  }
}

// Compass point for an azimuth in degrees
export const compass = az => az == null ? '—' : ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(az / 45) % 8]
