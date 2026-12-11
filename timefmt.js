// Small time helpers shared by the tracker, My satellites and the pass planner (all times UTC)
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export const hhmm = t => new Date(t).toISOString().slice(11, 16)
export const hhmmss = t => new Date(t).toISOString().slice(11, 19)

// "14:32" today, "Sat 13 Dec 14:32" otherwise
export function whenUTC(t) {
  const d = new Date(t), now = new Date()
  const sameDay = d.toISOString().slice(0, 10) === now.toISOString().slice(0, 10)
  return sameDay ? hhmm(t) : `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${hhmm(t)}`
}

// "now", "in 7 min", "in 2 h 13 min", "in 1 d 4 h"
export function untilText(t) {
  const mins = Math.round((t - Date.now()) / 60000)
  if (mins <= 0) return 'now'
  if (mins < 60) return `in ${mins} min`
  if (mins < 48 * 60) return `in ${Math.floor(mins / 60)} h ${mins % 60} min`
  return `in ${Math.floor(mins / 1440)} d ${Math.floor((mins % 1440) / 60)} h`
}

// 372 s → "6 min 12 s"
export function durText(s) {
  if (s >= 3600) return `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`
  const m = Math.floor(s / 60), r = Math.round(s % 60)
  return m ? `${m} min${r ? ` ${r} s` : ''}` : `${r} s`
}
