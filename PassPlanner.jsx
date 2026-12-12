import { useMemo, useState } from 'react'
import { whenUTC, hhmm, hhmmss, untilText, durText } from './timefmt.js'
import { compass } from './passes.js'

// Every upcoming pass of the user's watched satellites over their ground station, in time order
export default function PassPlanner({ station, passesBySat = {}, names = {}, hours = 24, onHours, onClose, onSelect, loading = false }) {
  const [only, setOnly] = useState('all')
  const [minEl, setMinEl] = useState(0) // extra filter on top of the station's mask

  const rows = useMemo(() => {
    const out = []
    for (const [id, list] of Object.entries(passesBySat)) {
      for (const p of list) if (p.los > Date.now()) out.push({ ...p, id: Number(id), name: names[id] || id })
    }
    return out
      .filter(p => (only === 'all' || String(p.id) === only) && p.maxEl >= minEl)
      .sort((a, b) => a.aos - b.aos)
  }, [passesBySat, names, only, minEl])

  const csv = () => {
    const head = 'Satellite,NORAD ID,Rise (UTC),Peak (UTC),Set (UTC),Max elevation (deg),Duration (s),Rise azimuth (deg),Set azimuth (deg)'
    const iso = t => new Date(t).toISOString().replace('.000Z', 'Z')
    // Quote the name, and stop spreadsheets treating a name starting with = + - @ as a formula
    const cell = v => `"${(/^[=+\-@\t\r]/.test(v) ? "'" : '') + v.replace(/"/g, '""')}"`
    const body = rows.map(p => [cell(String(p.name)), p.id, iso(p.aos), iso(p.tca), iso(p.los), p.maxEl.toFixed(1), Math.round(p.duration),
      p.azAos?.toFixed(0) ?? '', p.azLos?.toFixed(0) ?? ''].join(','))
    const url = URL.createObjectURL(new Blob([[head, ...body].join('\n')], { type: 'text/csv' }))
    const a = Object.assign(document.createElement('a'), { href: url, download: `orbitos-passes-${new Date().toISOString().slice(0, 10)}.csv` })
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return (
    <section className="oa-planner" aria-label="Pass planner">
      <div className="oa-panel-hd">
        <span className="oa-mono oa-mut">Pass planner · {station.name}</span>
        <button className="oa-x" onClick={onClose} aria-label="Close pass planner">×</button>
      </div>
      <div className="oa-planner-bar">
        <div className="oa-th" role="group" aria-label="Time window">
          {[24, 48].map(h => <button key={h} className={hours === h ? 'on' : undefined} onClick={() => onHours(h)}>Next {h} h</button>)}
        </div>
        <select className="oa-select" value={only} onChange={e => setOnly(e.target.value)} aria-label="Satellite">
          <option value="all">All watched satellites</option>
          {Object.keys(passesBySat).map(id => <option key={id} value={id}>{names[id] || id}</option>)}
        </select>
        <select className="oa-select" value={minEl} onChange={e => setMinEl(Number(e.target.value))} aria-label="Minimum peak elevation">
          <option value={0}>Any peak height</option>
          <option value={20}>Peak above 20°</option>
          <option value={45}>Peak above 45°</option>
        </select>
        <button className="oa-btn sec" onClick={csv} disabled={!rows.length} style={{ marginLeft: 'auto' }}>Download CSV</button>
      </div>

      <div className="oa-planner-body">
        {loading && !rows.length ? <div className="oa-empty">Working out passes…</div>
          : !rows.length ? <div className="oa-empty">No passes above {Math.max(minEl, Number(station.min_elevation))}° in the next {hours} hours{only !== 'all' ? ' for this satellite' : ''}.</div>
          : (
            <table className="oa-table">
              <thead><tr><th>Satellite</th><th>Rises (UTC)</th><th>Peak</th><th>Sets</th><th>Length</th><th>Direction</th></tr></thead>
              <tbody>
                {rows.map((p, i) => (
                  <tr key={i} onClick={() => onSelect(p.id)} className={p.inProgress ? 'now' : undefined} title="Show on map">
                    <td>{p.name}</td>
                    <td>{p.continuous ? 'Visible all window' : p.inProgress ? <b>Overhead now</b> : <>{whenUTC(p.aos)}<span className="oa-dim"> · {untilText(p.aos)}</span></>}</td>
                    <td><span className={'oa-el' + (p.maxEl >= 45 ? ' hi' : p.maxEl >= 20 ? ' mid' : '')}>{Math.round(p.maxEl)}°</span> <span className="oa-dim">{hhmm(p.tca)}</span></td>
                    <td>{p.endsAfter ? <span className="oa-dim">after window</span> : hhmmss(p.los)}</td>
                    <td>{durText(p.duration)}</td>
                    <td>{compass(p.azAos)} → {compass(p.azLos)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
      </div>
      <div className="oa-planner-ft oa-mono oa-dim">
        Passes above {Number(station.min_elevation)}° · times in UTC · predicted from public orbital data, usually accurate to within a minute
      </div>
    </section>
  )
}
