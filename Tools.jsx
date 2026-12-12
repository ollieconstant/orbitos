// Tracker tools: the Tools menu, the time machine bar, "Overhead now" and "Orbit insights".
import { useState, useEffect, useMemo, useRef } from 'react'
import { C, CAT, catOf } from './theme.js'
import { compass } from './passes.js'
import { sunPosition, isSunlit, sunElevation, observer, orbitInfo } from './astro.js'
import { SPEEDS, ACCURATE_OFFSET, MAX_OFFSET } from './simclock.js'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const fmtDay = t => { const d = new Date(t); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}` }
const fmtClock = t => new Date(t).toISOString().slice(11, 19)

// "2 h 14 min behind now", "3 d 4 h ahead"
function offsetText(ms) {
  const a = Math.abs(ms), m = Math.round(a / 60000)
  if (m < 1) return 'now'
  const txt = m < 60 ? `${m} min` : m < 2880 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${Math.floor(m / 1440)} d ${Math.floor((m % 1440) / 60)} h`
  return `${txt} ${ms < 0 ? 'behind' : 'ahead of'} now`
}

/* ── Tools menu ─────────────────────────────────────────────── */
export function ToolsMenu({ items }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return
    const off = e => { if (!ref.current?.contains(e.target)) setOpen(false) }
    const esc = e => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', off); document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', off); document.removeEventListener('keydown', esc) }
  }, [open])
  return (
    <div className="oa-tools" ref={ref}>
      <button className={'oa-btn sec' + (open ? ' act' : '')} onClick={() => setOpen(o => !o)} aria-expanded={open} aria-haspopup="menu">
        Tools <span aria-hidden style={{ fontSize: 8, marginLeft: -2 }}>{open ? '▲' : '▼'}</span>
      </button>
      {open && (
        <div className="oa-menu" role="menu">
          {items.map((it, i) => it === '-' ? <div key={i} className="oa-menu-sep" /> : (
            <button key={it.label} role="menuitem" className={'oa-menu-it' + (it.on ? ' on' : '') + (it.desktopOnly ? ' desk' : '')} disabled={it.disabled}
              onClick={() => { setOpen(false); it.onClick() }}>
              <span className="oa-menu-t">{it.label}{it.key && <kbd>{it.key}</kbd>}</span>
              <span className="oa-menu-d">{it.desc}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/* ── Time machine ───────────────────────────────────────────── */
export function TimeBar({ clock, simNow, onClose }) {
  const off = simNow - Date.now()
  const far = Math.abs(off) > ACCURATE_OFFSET
  const [input, setInput] = useState('')
  useEffect(() => { setInput(new Date(clock.now()).toISOString().slice(0, 16)) }, [clock.paused, clock.anchorSim, clock.live]) // refresh when the user changes something
  const go = v => { const t = Date.parse(v + ':00Z'); if (!isNaN(t)) clock.jump(t) }
  const mins = n => n * 60000
  const lo = new Date(Date.now() - MAX_OFFSET).toISOString().slice(0, 16), hi = new Date(Date.now() + MAX_OFFSET).toISOString().slice(0, 16)

  return (
    <section className="oa-time" aria-label="Time machine">
      <div className="oa-time-top">
        <div>
          <div className="oa-mono" style={{ color: clock.live ? C.live : C.station }}>
            {clock.live ? '● Live' : clock.paused ? '❚❚ Paused' : clock.dir < 0 ? '◀ Rewinding' : '▶ Simulating'}
            {!clock.live && !clock.paused && clock.speed > 1 ? ` · ${SPEEDS.find(s => s.v === clock.speed)?.label}` : ''}
          </div>
          <div className="oa-time-clock">{fmtClock(simNow)} <span>UTC</span></div>
          <div className="oa-mono oa-dim">{fmtDay(simNow)} · {clock.live ? 'real time' : offsetText(off)}</div>
        </div>
        <button className="oa-x" onClick={onClose} aria-label="Close time machine" style={{ alignSelf: 'flex-start' }}>×</button>
      </div>

      <div className="oa-time-row">
        <div className="oa-th" role="group" aria-label="Play controls">
          <button className={!clock.live && !clock.paused && clock.dir < 0 ? 'on' : undefined} onClick={clock.reverse} title="Run time backwards">◀ Reverse</button>
          <button className={!clock.live && clock.paused ? 'on' : undefined} onClick={clock.pause} title="Pause (space)">❚❚ Pause</button>
          <button className={!clock.live && !clock.paused && clock.dir > 0 ? 'on' : undefined} onClick={clock.forward} title="Run time forwards">▶ Play</button>
        </div>
        <div className="oa-th" role="group" aria-label="Speed">
          {SPEEDS.map(s => (
            <button key={s.v} className={!clock.live && clock.speed === s.v ? 'on' : undefined} onClick={() => clock.setSpeed(s.v)}>{s.label}</button>
          ))}
        </div>
      </div>

      <div className="oa-time-row">
        <div className="oa-th" role="group" aria-label="Step">
          <button onClick={() => clock.step(-mins(60))}>−1 h</button>
          <button onClick={() => clock.step(-mins(10))}>−10 min</button>
          <button onClick={() => clock.step(mins(10))}>+10 min</button>
          <button onClick={() => clock.step(mins(60))}>+1 h</button>
        </div>
        <form className="oa-time-go" onSubmit={e => { e.preventDefault(); go(input) }}>
          <input type="datetime-local" value={input} min={lo} max={hi} onChange={e => setInput(e.target.value)} aria-label="Go to date and time (UTC)" />
          <span className="oa-mono oa-dim" style={{ alignSelf: 'center' }}>UTC</span>
          <button className="oa-btn sec" type="submit">Go</button>
        </form>
        <button className={'oa-btn ' + (clock.live ? 'sec' : 'pri')} onClick={clock.goLive} disabled={clock.live} title="Back to real time (L)">Live</button>
      </div>
      {far && <div className="oa-note" style={{ marginTop: 10, color: C.station }}>Positions this far from today are approximate: orbit data is only accurate for a few days either side of when it was measured.</div>}
    </section>
  )
}

/* ── Overhead now ───────────────────────────────────────────── */
export function OverheadPanel({ sats, station, simNow, onSelect, onClose }) {
  const [here, setHere] = useState(null) // browser location, if the user shares it (not saved)
  const [err, setErr] = useState(null)
  const [visOnly, setVisOnly] = useState(false)
  const place = station ? { lat: +station.latitude, lon: +station.longitude, alt: +station.altitude_m || 0, name: station.name, minEl: +station.min_elevation || 10 }
    : here ? { ...here, name: 'Your location', minEl: 10 } : null

  const locate = () => {
    setErr(null)
    if (!navigator.geolocation) { setErr("Your browser can't share its location"); return }
    navigator.geolocation.getCurrentPosition(
      p => setHere({ lat: p.coords.latitude, lon: p.coords.longitude, alt: 0 }),
      () => setErr('Location permission was refused'), { timeout: 10000 })
  }

  const data = useMemo(() => {
    if (!place) return null
    const obs = observer(place.lat, place.lon, place.alt)
    const sun = sunPosition(simNow)
    const sunEl = sunElevation(place.lat, place.lon, sun)
    const dark = sunEl < -6
    const up = []
    for (const s of sats) {
      if (!s.position) continue
      const l = obs.look(s.position)
      if (l.el < place.minEl) continue
      const lit = isSunlit(s.position, sun)
      up.push({ s, ...l, lit, visible: lit && dark })
    }
    up.sort((a, b) => b.el - a.el)
    return { up, sunEl, dark, visible: up.filter(x => x.visible).length }
  }, [sats, simNow, place?.lat, place?.lon, place?.minEl])

  const rows = data ? (visOnly ? data.up.filter(x => x.visible) : data.up) : []
  return (
    <section className="oa-planner" aria-label="Overhead now">
      <div className="oa-panel-hd">
        <span className="oa-mono oa-mut">Overhead{place ? ` · ${place.name}` : ''}</span>
        <button className="oa-x" onClick={onClose} aria-label="Close">×</button>
      </div>
      {!place ? (
        <div className="oa-empty">
          See every satellite above the horizon from where you are, and which ones you might be able to see with your eyes.
          <button className="oa-btn pri" onClick={locate}>Use my location</button>
          {err && <div className="oa-note" style={{ color: C.sig }}>{err}</div>}
          <div className="oa-note">Your location stays in your browser. Signed in? Add a ground station in Tracked to use it here.</div>
        </div>
      ) : (
        <>
          <div className="oa-planner-bar" style={{ display: 'block' }}>
            <div style={{ fontSize: 14, lineHeight: 1.5 }}>
              <b style={{ fontWeight: 500 }}>{data.up.length.toLocaleString()}</b> satellites above {place.minEl}° at {fmtClock(simNow).slice(0, 5)} UTC
              {data.visible > 0 && <> · <b style={{ fontWeight: 500, color: C.watch }}>{data.visible}</b> may be visible to the eye</>}
            </div>
            <div className="oa-mono oa-dim" style={{ marginTop: 6 }}>
              Sun {Math.abs(Math.round(data.sunEl))}° {data.sunEl >= 0 ? 'above' : 'below'} the horizon · {data.dark ? 'dark enough to spot satellites' : data.sunEl > 0 ? 'daylight' : 'twilight'}
            </div>
            <label className="oa-check"><input type="checkbox" checked={visOnly} onChange={e => setVisOnly(e.target.checked)} /> Only ones you might see</label>
          </div>
          <div className="oa-planner-body">
            {!rows.length ? <div className="oa-empty">{visOnly ? (data.dark ? 'None sunlit overhead right now.' : 'Satellites are only visible to the eye when it is dark where you are and the satellite is still in sunlight, usually an hour or two after sunset or before sunrise.') : 'Nothing above the horizon right now.'}</div> : (
              <table className="oa-table">
                <thead><tr><th>Satellite</th><th>Height</th><th>Direction</th><th>Distance</th><th>Light</th></tr></thead>
                <tbody>
                  {rows.slice(0, 200).map(r => (
                    <tr key={r.s.id} onClick={() => onSelect(r.s)}>
                      <td style={{ whiteSpace: 'normal', minWidth: 140 }}><i className="oa-dot" style={{ background: r.s.watched ? C.watch : catOf(r.s.cat).color }} />{r.s.name}</td>
                      <td><span className={'oa-el' + (r.el >= 45 ? ' hi' : r.el >= 20 ? ' mid' : '')}>{Math.round(r.el)}°</span></td>
                      <td>{compass(r.az)} <span className="oa-dim">{Math.round(r.az)}°</span></td>
                      <td>{Math.round(r.range).toLocaleString()} km</td>
                      <td style={{ color: r.visible ? C.watch : r.lit ? C.mut : C.dim }}>{r.visible ? 'Visible' : r.lit ? 'Sunlit' : 'Shadow'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          <div className="oa-planner-ft oa-mono oa-dim">Height = degrees above the horizon (90° is straight up). Follows the time machine.{rows.length > 200 ? ` Showing the highest 200.` : ''}</div>
        </>
      )}
    </section>
  )
}

/* ── Orbit insights ─────────────────────────────────────────── */
const SHELLS = [[0, 400], [400, 500], [500, 600], [600, 800], [800, 1000], [1000, 1400], [1400, 2000]]
const regimeOf = alt => alt < 2000 ? 'LEO' : Math.abs(alt - 35786) < 600 ? 'GEO' : alt < 35286 ? 'MEO' : 'HEO'
const REGIMES = [
  ['LEO', 'Low Earth orbit', 'under 2,000 km'],
  ['MEO', 'Medium Earth orbit', 'navigation satellites live here'],
  ['GEO', 'Geostationary', 'fixed over one spot, 35,786 km up'],
  ['HEO', 'High / elliptical', 'everything further out'],
]

function Bars({ rows, max }) {
  return rows.map(r => (
    <div key={r.k} className="oa-bar-row">
      <span className="oa-bar-l">{r.label}</span>
      <span className="oa-bar-t"><i style={{ width: `${max ? (r.n / max) * 100 : 0}%`, background: r.color || C.mut }} /></span>
      <span className="oa-bar-n">{r.n.toLocaleString()}</span>
    </div>
  ))
}

export function InsightsPanel({ sats, simNow, onClose }) {
  const d = useMemo(() => {
    const sun = sunPosition(simNow)
    const reg = { LEO: 0, MEO: 0, GEO: 0, HEO: 0 }, shells = SHELLS.map(() => 0), cats = {}
    let n = 0, lit = 0
    const ages = []
    for (const s of sats) {
      cats[s.cat] = (cats[s.cat] || 0) + 1
      if (s.tle1) { const info = orbitInfo(s.tle1, s.tle2 || ''); if (info && Number.isFinite(info.epoch)) ages.push((Date.now() - info.epoch) / 864e5) }
      const p = s.position
      if (!p) continue
      n++
      reg[regimeOf(p.alt)]++
      if (isSunlit(p, sun)) lit++
      const i = SHELLS.findIndex(([a, b]) => p.alt >= a && p.alt < b)
      if (i >= 0) shells[i]++
    }
    ages.sort((a, b) => a - b)
    const busiest = shells.indexOf(Math.max(...shells))
    return { n, reg, shells, busiest, cats, lit, median: ages.length ? ages[Math.floor(ages.length / 2)] : null, stale: ages.filter(a => a > 7).length }
  }, [sats, Math.floor(simNow / 60000)])

  const catRows = Object.keys(CAT).filter(k => d.cats[k]).map(k => ({ k, label: CAT[k].label, n: d.cats[k], color: CAT[k].color })).sort((a, b) => b.n - a.n)
  const regRows = REGIMES.map(([k, label]) => ({ k, label, n: d.reg[k], color: C.live }))
  const shellRows = SHELLS.map(([a, b], i) => ({ k: a, label: `${a.toLocaleString()}–${b.toLocaleString()} km`, n: d.shells[i], color: i === d.busiest ? C.fg : C.mut }))
  const pct = v => d.n ? Math.round((v / d.n) * 100) : 0

  return (
    <section className="oa-planner" aria-label="Orbit insights">
      <div className="oa-panel-hd">
        <span className="oa-mono oa-mut">Orbit insights</span>
        <button className="oa-x" onClick={onClose} aria-label="Close">×</button>
      </div>
      <div className="oa-planner-body" style={{ padding: '4px 16px 8px' }}>
        <div className="oa-ins-big">
          <div><b>{d.n.toLocaleString()}</b><span className="oa-mono oa-dim">objects tracked</span></div>
          <div><b>{pct(d.reg.LEO)}%</b><span className="oa-mono oa-dim">in low orbit</span></div>
          <div><b>{pct(d.lit)}%</b><span className="oa-mono oa-dim">in sunlight now</span></div>
        </div>
        <h4 className="oa-mono oa-dim">By orbit</h4>
        <Bars rows={regRows} max={Math.max(...regRows.map(r => r.n))} />
        <h4 className="oa-mono oa-dim">Low orbit by height</h4>
        <Bars rows={shellRows} max={Math.max(...d.shells)} />
        <div className="oa-note">Busiest band: <b style={{ color: C.fg, fontWeight: 500 }}>{shellRows[d.busiest].label}</b>, with {d.shells[d.busiest].toLocaleString()} objects ({pct(d.shells[d.busiest])}% of everything tracked).</div>
        <h4 className="oa-mono oa-dim">By type</h4>
        <Bars rows={catRows} max={catRows[0]?.n || 0} />
        {d.median != null && <>
          <h4 className="oa-mono oa-dim">Data freshness</h4>
          <div className="oa-note" style={{ marginTop: 0 }}>Half of all orbits were measured in the last <b style={{ color: C.fg, fontWeight: 500 }}>{d.median < 1 ? `${Math.round(d.median * 24)} hours` : `${d.median.toFixed(1)} days`}</b>.
            {d.stale > 0 ? ` ${d.stale.toLocaleString()} are over a week old, so their positions are rougher.` : ''}</div>
        </>}
      </div>
      <div className="oa-planner-ft oa-mono oa-dim">Counts follow the time machine. Categories are worked out from satellite names.</div>
    </section>
  )
}
