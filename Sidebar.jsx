import { useState, useMemo } from 'react'
import UpgradePrompt from './UpgradePrompt.jsx'
import { CAT, catOf } from './theme.js'

const LIMIT = 150

export default function Sidebar({
  tab = 'cat', onTab, mine = null, mineCount = 0, authProblem = null, screened = false,
  conjCount = 0, signedIn = false, onSignIn, satellites = [], risks = [], watchedIds = new Set(),
  fmtTca = x => x, selected, onSelect, isPro = false, hidden = new Set(), onToggleCat, open = false, collapsed = false,
}) {
  const [query, setQuery] = useState('')
  const [order, setOrder] = useState('closest')
  const riskIds = useMemo(() => new Set(risks.flatMap(r => [r.id1, r.id2])), [risks])
  const byId = useMemo(() => new Map(satellites.map(s => [s.id, s])), [satellites])

  const counts = useMemo(() => {
    const c = {}
    satellites.forEach(s => { c[s.cat] = (c[s.cat] || 0) + 1 })
    return c
  }, [satellites])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return satellites.filter(s =>
      !hidden.has(s.cat) &&
      (!q || s.name.toLowerCase().includes(q) || String(s.id).includes(q)))
  }, [satellites, query, hidden])

  // Watched satellites first, then ones with a predicted approach, then the rest
  const ordered = useMemo(() => {
    if (!riskIds.size && !watchedIds.size) return filtered
    const rank = s => (watchedIds.has(s.id) ? 2 : 0) + (riskIds.has(s.id) ? 1 : 0)
    return [...filtered].sort((a, b) => rank(b) - rank(a))
  }, [filtered, riskIds, watchedIds])

  const conj = useMemo(() => order === 'soonest'
    ? [...risks].sort((a, b) => new Date(a.tca) - new Date(b.tca))
    : [...risks].sort((a, b) => a.distanceKm - b.distanceKm), [risks, order])

  const cats = Object.keys(CAT).filter(k => counts[k])
  const shownCount = signedIn && !authProblem ? risks.length : conjCount

  const nameBtn = (id, name) => (
    <button disabled={!byId.has(id)} onClick={() => byId.has(id) && onSelect(byId.get(id))}>{name}</button>
  )

  return (
    <aside className={'oa-side' + (open ? ' open' : '') + (collapsed ? ' collapsed' : '')} aria-label="Satellites and conjunctions" aria-hidden={collapsed && !open ? true : undefined} inert={collapsed && !open ? '' : undefined}>
      <div className="oa-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'cat'} className={tab === 'cat' ? 'on' : undefined} onClick={() => onTab?.('cat')}>
          Catalogue <span className="n">{satellites.length.toLocaleString()}</span>
        </button>
        <button role="tab" aria-selected={tab === 'conj'} className={tab === 'conj' ? 'on' : undefined} onClick={() => onTab?.('conj')}>
          Conjunctions <span className={'n' + (shownCount ? ' hot' : '')}>{shownCount}</span>
        </button>
        <button role="tab" aria-selected={tab === 'mine'} className={tab === 'mine' ? 'on' : undefined} onClick={() => onTab?.('mine')}>
          Tracked <span className="n" style={mineCount ? { color: '#4ade80' } : undefined}>{mineCount}</span>
        </button>
      </div>

      {tab === 'mine' ? mine : tab === 'cat' ? (
        <>
          <div className="oa-side-hd">
            <div className="oa-search" style={{ marginTop: 0 }}>
              <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><circle cx="7" cy="7" r="5" /><path d="m11 11 4 4" /></svg>
              <input placeholder="SEARCH NAME OR NORAD ID" value={query} onChange={e => setQuery(e.target.value)} aria-label="Search satellites" />
            </div>
            <div className="oa-mono oa-dim" style={{ marginTop: 8, fontSize: 10 }}>
              {filtered.length.toLocaleString()} of {satellites.length.toLocaleString()} shown
            </div>
          </div>

          {cats.length > 1 && (
            <div className="oa-cats">
              {cats.map(k => (
                <button key={k} className={'oa-chip' + (hidden.has(k) ? ' off' : '')} onClick={() => onToggleCat?.(k)} aria-pressed={!hidden.has(k)} title={hidden.has(k) ? 'Show' : 'Hide'}>
                  <i style={{ background: CAT[k].color }} />{CAT[k].label}<span>{counts[k].toLocaleString()}</span>
                </button>
              ))}
            </div>
          )}

          <div className="oa-list">
            {ordered.length === 0 && <div className="oa-more oa-mono oa-dim">No objects match</div>}
            {ordered.slice(0, LIMIT).map(sat => {
              const isRisk = riskIds.has(sat.id), isSel = selected?.id === sat.id
              const alt = sat.position?.alt
              return (
                <div key={sat.id} className={'oa-row' + (isSel ? ' sel' : isRisk ? ' risk' : '')} onClick={() => onSelect(isSel ? null : sat)}>
                  <i style={{ background: watchedIds.has(sat.id) ? '#4ade80' : isRisk ? '#ff5a1f' : catOf(sat.cat).color }} />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="nm">{sat.name}</div>
                    <div className="sub oa-mono oa-dim">{sat.id} · {alt != null ? Math.round(alt).toLocaleString() + ' km' : '—'}</div>
                  </div>
                  {isRisk && <span className="oa-tag oa-mono">Risk</span>}
                  {!isRisk && watchedIds.has(sat.id) && <span className="oa-tag oa-mono" style={{ color: '#4ade80', borderColor: 'rgba(74,222,128,.4)' }}>Watching</span>}
                </div>
              )
            })}
            {ordered.length > LIMIT && <div className="oa-more oa-mono oa-dim">Showing {LIMIT} of {ordered.length.toLocaleString()} · search to narrow</div>}
          </div>
        </>
      ) : (
        <>
          {signedIn && !authProblem && conj.length > 0 && (
            <div className="oa-cj-bar">
              <span className="oa-mono oa-dim" style={{ fontSize: 10 }}>Next 24 h</span>
              <div className="oa-th" role="group" aria-label="Sort conjunctions">
                <button className={order === 'closest' ? 'on' : undefined} onClick={() => setOrder('closest')}>Closest</button>
                <button className={order === 'soonest' ? 'on' : undefined} onClick={() => setOrder('soonest')}>Soonest</button>
              </div>
            </div>
          )}
          <div className="oa-list">
            {!signedIn ? (
              <div className="oa-empty">
                {conjCount > 0
                  ? <><b style={{ color: '#ededea', fontWeight: 500 }}>{conjCount} close approach{conjCount > 1 ? 'es' : ''}</b> predicted in the next 24 hours.</>
                  : 'Close approaches predicted in the next 24 hours appear here.'}
                <button className="oa-btn sec" onClick={onSignIn}>Sign in to see them</button>
              </div>
            ) : authProblem ? (
              <div className="oa-empty">
                Couldn't confirm your sign-in with the server, so the list can't be shown.
                Try signing out and back in.
                <div className="oa-mono oa-dim" style={{ marginTop: 10, fontSize: 10 }}>Code: {String(authProblem)}</div>
              </div>
            ) : conj.length === 0 ? (
              <div className="oa-empty">
                {screened ? 'No close approaches under 5 km predicted in the next 24 hours.' : 'Loading conjunctions…'}
              </div>
            ) : conj.map((r, i) => {
              const isSel = selected && (selected.id === r.id1 || selected.id === r.id2)
              const crit = r.severity === 'CRITICAL'
              return (
                <div key={i} className={'oa-cj' + (isSel ? ' sel' : crit ? ' crit' : '')}>
                  <div className="oa-cj-top">
                    <span className={'oa-cj-d' + (crit ? ' crit' : '')}>{r.distanceKm} km</span>
                    <span className="oa-mono oa-dim" style={{ fontSize: 10 }}>{crit ? 'Critical' : 'Warning'}</span>
                  </div>
                  <div className="oa-cj-names">{nameBtn(r.id1, r.sat1)}<span className="x">×</span>{nameBtn(r.id2, r.sat2)}</div>
                  <div className="oa-cj-sub oa-mono oa-dim">{fmtTca(r.tca)}</div>
                </div>
              )
            })}
            {signedIn && !authProblem && conj.length > 0 && (
              <div className="oa-more oa-mono oa-dim" style={{ textAlign: 'left', lineHeight: 1.6 }}>
                Predicted from public orbital data, typically accurate to about 1 km.
              </div>
            )}
          </div>
        </>
      )}

      {!isPro && <UpgradePrompt />}
    </aside>
  )
}
