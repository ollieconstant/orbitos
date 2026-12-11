import { useState } from 'react'
import { THRESHOLDS } from './watchlist.js'
import { validateStation } from './stations.js'
import { whenUTC, untilText, durText } from './timefmt.js'
import { compass } from './passes.js'

// "Tracked" tab: the user's ground station and every satellite they watch
export default function MySatellites({
  user, onSignIn, watched = [], byId, risks = [], passesBySat = {}, passesLoading = false,
  station, onSaveStation, onRemoveStation, onOpenPlanner, onSelect, selectedId,
  onUnwatch, onThreshold, limit = 3, isPro = false, busy = false,
}) {
  const [editing, setEditing] = useState(false)

  if (!user) return (
    <div className="oa-list"><div className="oa-empty">
      Sign in to keep a list of your satellites, get email alerts for close approaches, and plan passes over your ground station.
      <button className="oa-btn sec" onClick={onSignIn}>Sign in</button>
    </div></div>
  )

  return (
    <div className="oa-list">
      {/* Ground station */}
      <div className="oa-gs">
        <div className="oa-gs-hd">
          <span className="oa-mono oa-mut">Ground station</span>
          {station && !editing && <button className="oa-link oa-mono" onClick={() => setEditing(true)}>Edit</button>}
        </div>
        {editing || !station ? (
          station || editing
            ? <StationForm station={station} onCancel={() => setEditing(false)} onRemove={station ? async () => { await onRemoveStation(); setEditing(false) } : null}
                onSave={async st => { const err = await onSaveStation(st); if (!err) setEditing(false); return err }} />
            : <>
                <div className="oa-note" style={{ marginTop: 6 }}>Add your ground station to see when your satellites pass overhead.</div>
                <button className="oa-btn sec" style={{ width: '100%', justifyContent: 'center', marginTop: 12 }} onClick={() => setEditing(true)}>Add ground station</button>
              </>
        ) : (
          <>
            <div className="oa-gs-name">{station.name}</div>
            <div className="oa-mono oa-dim" style={{ fontSize: 10, marginTop: 4 }}>
              {Math.abs(station.latitude).toFixed(3)}°{station.latitude >= 0 ? 'N' : 'S'} · {Math.abs(station.longitude).toFixed(3)}°{station.longitude >= 0 ? 'E' : 'W'} · above {Number(station.min_elevation)}°
            </div>
            {watched.length > 0 && <button className="oa-btn pri" style={{ width: '100%', justifyContent: 'center', marginTop: 14 }} onClick={onOpenPlanner}>Open pass planner</button>}
          </>
        )}
      </div>

      {/* Watched satellites */}
      <div className="oa-cj-bar">
        <span className="oa-mono oa-dim" style={{ fontSize: 10 }}>Watching {watched.length} of {limit}</span>
        {!isPro && watched.length >= limit && <a href="/pricing" className="oa-link oa-mono">Watch more</a>}
      </div>

      {watched.length === 0 && (
        <div className="oa-empty">
          You're not watching any satellites yet. Find one in <b style={{ color: '#ededea', fontWeight: 500 }}>Catalogue</b>, click it, then choose <b style={{ color: '#ededea', fontWeight: 500 }}>Watch</b>.
        </div>
      )}

      {watched.map(w => {
        const sat = byId.get(w.satellite_id)
        const mine = risks.filter(r => r.id1 === w.satellite_id || r.id2 === w.satellite_id).sort((a, b) => a.distanceKm - b.distanceKm)
        const next = (passesBySat[w.satellite_id] || []).find(p => p.los > Date.now())
        const isSel = selectedId === w.satellite_id
        return (
          <div key={w.satellite_id} className={'oa-my' + (isSel ? ' sel' : '')}>
            <div className="oa-my-top">
              <button className="oa-my-name" onClick={() => sat && onSelect(sat)} disabled={!sat}>{w.satellite_name}</button>
              <button className="oa-x" title="Stop watching" aria-label={`Stop watching ${w.satellite_name}`} disabled={busy} onClick={() => onUnwatch(w.satellite_id)}>×</button>
            </div>
            <div className="oa-mono oa-dim" style={{ fontSize: 10 }}>
              {w.satellite_id}{sat?.position ? ` · ${Math.round(sat.position.alt).toLocaleString()} km` : ''}
            </div>

            {station && (
              <div className="oa-my-row">
                <span className="oa-mono oa-dim">Next pass</span>
                <span>{passesLoading && !next ? 'Working out…'
                  : !next ? 'None in the next day'
                  : next.continuous ? 'Visible all day'
                  : next.inProgress ? <><b className="oa-live-t">Overhead now</b> · max {Math.round(next.maxEl)}°</>
                  : <>{whenUTC(next.aos)} UTC <span className="oa-dim">({untilText(next.aos)})</span> · max {Math.round(next.maxEl)}° · {durText(next.duration)} · {compass(next.azAos)}→{compass(next.azLos)}</>}</span>
              </div>
            )}

            <div className="oa-my-row">
              <span className="oa-mono oa-dim">Approaches</span>
              <span style={{ color: mine.length ? '#ff5a1f' : undefined }}>
                {mine.length ? `${mine[0].distanceKm} km with ${mine[0].id1 === w.satellite_id ? mine[0].sat2 : mine[0].sat1}, ${untilText(new Date(mine[0].tca).getTime())}` : 'None under 5 km in the next day'}
              </span>
            </div>

            <div className="oa-my-row" style={{ alignItems: 'center' }}>
              <span className="oa-mono oa-dim">Email under</span>
              <div className="oa-th" role="group" aria-label="Alert distance">
                {THRESHOLDS.map(km => (
                  <button key={km} className={Number(w.threshold_km) === km ? 'on' : undefined} disabled={busy} onClick={() => onThreshold(w.satellite_id, km)}>{km} km</button>
                ))}
              </div>
            </div>
          </div>
        )
      })}
    </div>
  )
}

function StationForm({ station, onSave, onCancel, onRemove }) {
  const [f, setF] = useState({
    name: station?.name || 'My ground station',
    latitude: station?.latitude ?? '', longitude: station?.longitude ?? '',
    altitude_m: station?.altitude_m ?? 0, min_elevation: station?.min_elevation ?? 10,
  })
  const [err, setErr] = useState(null), [saving, setSaving] = useState(false), [locating, setLocating] = useState(false)
  const set = k => e => setF({ ...f, [k]: e.target.value })

  const locate = () => {
    if (!navigator.geolocation) { setErr("Your browser can't share its location"); return }
    setLocating(true); setErr(null)
    navigator.geolocation.getCurrentPosition(
      p => { setF(v => ({ ...v, latitude: p.coords.latitude.toFixed(4), longitude: p.coords.longitude.toFixed(4), altitude_m: Math.round(p.coords.altitude || 0) })); setLocating(false) },
      () => { setErr("Couldn't get your location. Enter it by hand instead."); setLocating(false) },
      { timeout: 10000 })
  }
  const save = async () => {
    const v = validateStation(f)
    if (v) { setErr(v); return }
    setSaving(true); setErr(null)
    const e = await onSave(f)
    if (e) setErr(e)
    setSaving(false)
  }

  return (
    <div className="oa-form">
      <label><span>Name</span><input value={f.name} onChange={set('name')} maxLength={60} /></label>
      <div className="oa-form-2">
        <label><span>Latitude</span><input value={f.latitude} onChange={set('latitude')} inputMode="decimal" placeholder="50.75" /></label>
        <label><span>Longitude</span><input value={f.longitude} onChange={set('longitude')} inputMode="decimal" placeholder="-1.55" /></label>
      </div>
      <button className="oa-link oa-mono" onClick={locate} disabled={locating}>{locating ? 'Finding you…' : 'Use my location'}</button>
      <label><span>Count passes above (°)</span><input value={f.min_elevation} onChange={set('min_elevation')} inputMode="numeric" /></label>
      <div className="oa-note" style={{ marginTop: 0 }}>10° is typical: below that, hills and buildings usually block the signal. West and south are negative.</div>
      {err && <div className="oa-note" style={{ color: '#ff5a1f' }}>{err}</div>}
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <button className="oa-btn pri" style={{ flex: 1, justifyContent: 'center' }} onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
        <button className="oa-btn sec" onClick={onCancel}>Cancel</button>
      </div>
      {onRemove && <button className="oa-link oa-mono" style={{ marginTop: 12, color: '#9a9ea5' }} onClick={onRemove}>Remove station</button>}
    </div>
  )
}
