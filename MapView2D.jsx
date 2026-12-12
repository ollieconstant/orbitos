import { useEffect, useRef } from 'react'
import { LAND } from './landGeo.js'
import { C, catOf } from './theme.js'
import { sunPosition } from './astro.js'

const MONO = "'JetBrains Mono', ui-monospace, monospace"
// Map rectangle inside the canvas, kept at a true 2:1 so continents aren't stretched
const R = { x: 0, y: 0, w: 1, h: 1 }
const lx = lon => R.x + ((lon + 180) / 360) * R.w
const ly = lat => R.y + ((90 - lat) / 180) * R.h

export default function MapView2D({ satellites = [], selected, onSelect, track = null, station = null, time = null }) {
  const canvasRef = useRef(null)
  const stateRef  = useRef({ hovered: null })
  const animRef   = useRef(null)
  const satsRef   = useRef(satellites)
  const selRef    = useRef(selected)
  const trackRef  = useRef(track)
  const stationRef = useRef(station)
  const mapRef    = useRef(null) // cached static basemap
  const timeRef   = useRef(time)

  useEffect(() => { satsRef.current = satellites }, [satellites])
  useEffect(() => { selRef.current  = selected   }, [selected])
  useEffect(() => { trackRef.current = track     }, [track])
  useEffect(() => { stationRef.current = station }, [station])
  useEffect(() => { timeRef.current = time }, [time])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    let W = 0, H = 0, dpr = 1

    function drawBase() {
      const off = document.createElement('canvas')
      off.width = W * dpr; off.height = H * dpr
      const g = off.getContext('2d')
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
      g.fillStyle = C.bg; g.fillRect(0, 0, W, H)

      // Graticule
      g.strokeStyle = 'rgba(255,255,255,0.05)'; g.lineWidth = 1
      for (let lon = -180; lon <= 180; lon += 30) { g.beginPath(); g.moveTo(Math.round(lx(lon)) + .5, R.y); g.lineTo(Math.round(lx(lon)) + .5, R.y + R.h); g.stroke() }
      for (let lat = -90; lat <= 90; lat += 30) { g.beginPath(); g.moveTo(R.x, Math.round(ly(lat)) + .5); g.lineTo(R.x + R.w, Math.round(ly(lat)) + .5); g.stroke() }
      g.strokeStyle = 'rgba(255,255,255,0.14)'
      g.beginPath(); g.moveTo(R.x, Math.round(ly(0)) + .5); g.lineTo(R.x + R.w, Math.round(ly(0)) + .5); g.stroke()
      g.setLineDash([2, 4]); g.strokeStyle = 'rgba(255,255,255,0.06)'
      for (const lat of [23.44, -23.44, 66.56, -66.56]) { g.beginPath(); g.moveTo(R.x, ly(lat)); g.lineTo(R.x + R.w, ly(lat)); g.stroke() }
      g.setLineDash([])

      // Land
      LAND.forEach(ring => {
        g.beginPath()
        ring.forEach(([lon, lat], i) => { const x = lx(lon), y = ly(lat); i ? g.lineTo(x, y) : g.moveTo(x, y) })
        g.closePath()
        g.fillStyle = 'rgba(237,237,234,0.045)'; g.fill()
        g.strokeStyle = 'rgba(237,237,234,0.38)'; g.lineWidth = 0.8; g.stroke()
      })

      g.strokeStyle = 'rgba(255,255,255,0.12)'; g.strokeRect(R.x + .5, R.y + .5, R.w - 1, R.h - 1)

      // Axis labels
      g.font = `9.5px ${MONO}`; g.fillStyle = C.dim
      g.textAlign = 'center'
      for (let lon = -150; lon <= 150; lon += 30) g.fillText(`${Math.abs(lon)}°${lon < 0 ? 'W' : lon > 0 ? 'E' : ''}`, lx(lon), R.y + R.h - 8)
      g.textAlign = 'left'
      for (let lat = -60; lat <= 60; lat += 30) g.fillText(`${Math.abs(lat)}°${lat < 0 ? 'S' : lat > 0 ? 'N' : ''}`, R.x + 6, ly(lat) - 4)
      mapRef.current = off
    }

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2)
      W = canvas.parentElement.clientWidth; H = canvas.parentElement.clientHeight
      canvas.width = W * dpr; canvas.height = H * dpr
      canvas.style.width = W + 'px'; canvas.style.height = H + 'px'
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      const bottom = 0
      const avail = H - bottom
      if (W / avail > 2) { R.h = avail; R.w = avail * 2 } else { R.w = W; R.h = W / 2 }
      R.x = (W - R.w) / 2; R.y = Math.max(0, (avail - R.h) / 2)
      drawBase()
    }
    resize()
    window.addEventListener('resize', resize)
    // Also redraw when the map area changes size without the window resizing (e.g. the sidebar is hidden)
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => resize()) : null
    ro?.observe(canvas.parentElement)

    // Night side of the Earth: the line where the Sun is on the horizon, recomputed when the time moves
    let night = null
    function nightShade(t) {
      if (!night || Math.abs(night.t - t) > 30000 || night.w !== R.w || night.h !== R.h) {
        const sun = sunPosition(t), DEG = Math.PI / 180
        const tanD = Math.tan((Math.abs(sun.dec) < 0.05 ? 0.05 * Math.sign(sun.dec || 1) : sun.dec) * DEG)
        const pts = []
        for (let lon = -180; lon <= 180; lon += 2) pts.push([lon, Math.atan(-Math.cos((lon - sun.lon) * DEG) / tanD) / DEG])
        night = { t, w: R.w, h: R.h, pts, south: sun.dec >= 0, sun }
      }
      const { pts, south, sun } = night
      ctx.save()
      ctx.beginPath(); ctx.rect(R.x, R.y, R.w, R.h); ctx.clip()
      ctx.beginPath()
      pts.forEach(([lon, lat], i) => i ? ctx.lineTo(lx(lon), ly(lat)) : ctx.moveTo(lx(lon), ly(lat)))
      const edge = south ? -90 : 90
      ctx.lineTo(lx(180), ly(edge)); ctx.lineTo(lx(-180), ly(edge)); ctx.closePath()
      ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fill()
      ctx.beginPath()
      pts.forEach(([lon, lat], i) => i ? ctx.lineTo(lx(lon), ly(lat)) : ctx.moveTo(lx(lon), ly(lat)))
      ctx.setLineDash([3, 5]); ctx.strokeStyle = 'rgba(255,210,122,0.22)'; ctx.lineWidth = 1; ctx.stroke(); ctx.setLineDash([])
      // the point where the Sun is directly overhead
      const sx = lx(sun.lon), sy = ly(sun.lat)
      ctx.strokeStyle = 'rgba(255,210,122,0.55)'; ctx.beginPath(); ctx.arc(sx, sy, 5, 0, Math.PI * 2); ctx.stroke()
      ctx.fillStyle = 'rgba(255,210,122,0.55)'; ctx.beginPath(); ctx.arc(sx, sy, 1.5, 0, Math.PI * 2); ctx.fill()
      ctx.restore()
    }

    function bracket(x, y, r, col) {
      const L = r * 0.5
      ctx.strokeStyle = col; ctx.lineWidth = 1
      ctx.beginPath()
      ;[[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([a, b]) => {
        ctx.moveTo(x + a * r, y + b * (r - L)); ctx.lineTo(x + a * r, y + b * r); ctx.lineTo(x + a * (r - L), y + b * r)
      })
      ctx.stroke()
    }

    function frame() {
      const sats = satsRef.current, sel = selRef.current
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      if (mapRef.current) ctx.drawImage(mapRef.current, 0, 0)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      nightShade(timeRef.current ?? Date.now())

      // Ground track of the selected satellite (faint behind, bright ahead), split at the date line
      const tr = trackRef.current
      if (sel && tr && tr.length > 1) {
        ctx.lineWidth = 1.5
        for (let i = 1; i < tr.length; i++) {
          const a = tr[i - 1], b = tr[i]
          if (Math.abs(b.lon - a.lon) > 180) continue
          ctx.strokeStyle = b.past ? 'rgba(125,211,252,0.25)' : 'rgba(125,211,252,0.8)'
          ctx.beginPath(); ctx.moveTo(lx(a.lon), ly(a.lat)); ctx.lineTo(lx(b.lon), ly(b.lat)); ctx.stroke()
        }
      }

      // The user's ground station: an amber diamond
      const gs = stationRef.current
      if (gs) {
        const gx = lx(Number(gs.longitude)), gy = ly(Number(gs.latitude))
        ctx.fillStyle = C.station; ctx.strokeStyle = C.bg; ctx.lineWidth = 1.5
        ctx.beginPath(); ctx.moveTo(gx, gy - 6); ctx.lineTo(gx + 6, gy); ctx.lineTo(gx, gy + 6); ctx.lineTo(gx - 6, gy); ctx.closePath(); ctx.fill(); ctx.stroke()
        ctx.font = `500 10px ${MONO}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillStyle = C.station
        ctx.fillText(String(gs.name || '').toUpperCase(), gx + 10, gy)
      }

      const hov = stateRef.current.hovered
      let selPt = null, hovPt = null
      const labels = []

      sats.forEach(sat => {
        const p = sat.position
        if (!p || p.lat == null || p.lon == null) { sat._mapX = null; return }
        const sx = lx(p.lon), sy = ly(p.lat)
        sat._mapX = sx; sat._mapY = sy
        const isSel = sel?.id === sat.id, isHov = hov === sat.id, isStn = sat.cat === 'stations'
        const col = sat.watched ? C.watch : sat.risk ? C.sig : catOf(sat.cat).color
        const s = sat.watched ? 5 : isStn || sat.risk ? 4 : 2
        ctx.fillStyle = col
        ctx.fillRect(sx - s / 2, sy - s / 2, s, s)
        if (isSel) selPt = { sx, sy, sat }
        else if (isHov) hovPt = { sx, sy, sat }
        if (sat.risk && !isSel) bracket(sx, sy, 7, 'rgba(255,90,31,0.9)')
        if (isStn && !isSel && !isHov) labels.push({ sx, sy, sat, col: 'rgba(237,237,234,0.7)' })
      })

      ctx.font = `500 10px ${MONO}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'
      const label = (sx, sy, text, col) => {
        ctx.fillStyle = 'rgba(5,6,7,0.8)'
        const w = ctx.measureText(text).width
        ctx.fillRect(sx + 12, sy - 8, w + 10, 16)
        ctx.fillStyle = col; ctx.fillText(text, sx + 17, sy)
      }
      labels.forEach(l => label(l.sx, l.sy, l.sat.name.toUpperCase(), l.col))
      if (hovPt) { bracket(hovPt.sx, hovPt.sy, 8, 'rgba(237,237,234,0.8)'); label(hovPt.sx, hovPt.sy, hovPt.sat.name.toUpperCase(), C.fg) }
      if (selPt) {
        ctx.fillStyle = '#fff'; ctx.fillRect(selPt.sx - 2.5, selPt.sy - 2.5, 5, 5)
        bracket(selPt.sx, selPt.sy, 11, C.live)
        label(selPt.sx, selPt.sy, `${selPt.sat.name.toUpperCase()} · ${Math.round(selPt.sat.position.alt).toLocaleString()} KM`, C.live)
      }

      animRef.current = requestAnimationFrame(frame)
    }
    animRef.current = requestAnimationFrame(frame)

    const onMove = (e) => {
      const rect = canvas.getBoundingClientRect()
      const mx = e.clientX - rect.left, my = e.clientY - rect.top
      let closest = null, minD = 14
      satsRef.current.forEach(sat => {
        if (sat._mapX == null) return
        const d = Math.hypot(sat._mapX - mx, sat._mapY - my)
        if (d < minD) { minD = d; closest = sat }
      })
      stateRef.current.hovered = closest?.id ?? null
      canvas.style.cursor = closest ? 'pointer' : 'crosshair'
    }
    const onClick = () => {
      const id = stateRef.current.hovered
      onSelect?.(id ? satsRef.current.find(s => s.id === id) ?? null : null)
    }

    canvas.addEventListener('mousemove', onMove)
    canvas.addEventListener('click', onClick)
    return () => {
      cancelAnimationFrame(animRef.current)
      window.removeEventListener('resize', resize)
      ro?.disconnect()
      canvas.removeEventListener('mousemove', onMove)
      canvas.removeEventListener('click', onClick)
    }
  }, [onSelect])

  return <canvas ref={canvasRef} style={{ display: 'block', width: '100%', height: '100%', cursor: 'crosshair' }} />
}
