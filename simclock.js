// The tracker's clock. Normally it follows real time ("live"); the time machine can pause it,
// run it forwards or backwards at different speeds, or jump to another moment.
import { useState, useCallback, useMemo } from 'react'

export const SPEEDS = [
  { v: 1, label: '1×' },
  { v: 60, label: '1 min/s' },
  { v: 600, label: '10 min/s' },
  { v: 3600, label: '1 h/s' },
]
// Orbit data (TLEs) drifts away from reality the further you go from today
export const MAX_OFFSET = 30 * 864e5
export const ACCURATE_OFFSET = 3 * 864e5

const clamp = t => Math.min(Math.max(t, Date.now() - MAX_OFFSET), Date.now() + MAX_OFFSET)

export function useSimClock() {
  const [st, setSt] = useState(() => ({ live: true, anchorReal: Date.now(), anchorSim: Date.now(), dir: 1, speed: 1, paused: false }))
  const rate = st.paused ? 0 : st.dir * st.speed

  const now = useCallback(() => st.live ? Date.now() : clamp(st.anchorSim + (Date.now() - st.anchorReal) * rate), [st, rate])

  // Re-anchor at the current simulated moment, then apply a change
  const change = useCallback(fn => setSt(s => {
    const r = s.paused ? 0 : s.dir * s.speed
    const t = s.live ? Date.now() : clamp(s.anchorSim + (Date.now() - s.anchorReal) * r)
    return { ...s, live: false, anchorReal: Date.now(), anchorSim: t, ...fn(s, t) }
  }), [])

  const api = useMemo(() => ({
    play: () => change(() => ({ paused: false })),
    pause: () => change(() => ({ paused: true })),
    toggle: () => change(s => ({ paused: !s.paused })),
    // Going backwards at real speed is hard to see, so start reversing at 1 min/s unless a speed is already chosen
    reverse: () => change(s => ({ dir: -1, paused: false, speed: s.speed === 1 ? 60 : s.speed })),
    forward: () => change(() => ({ dir: 1, paused: false })),
    setSpeed: v => change(() => ({ speed: v, paused: false })),
    step: ms => change((s, t) => ({ anchorSim: clamp(t + ms) })),
    jump: t => change(() => ({ anchorSim: clamp(t) })),
    goLive: () => setSt(s => ({ ...s, live: true, anchorReal: Date.now(), anchorSim: Date.now(), dir: 1, speed: 1, paused: false })),
  }), [change])

  return { ...st, rate, now, ...api }
}
