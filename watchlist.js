// Watchlist: satellites a signed-in user wants conjunction alerts for.
// Rows live in Supabase `watchlist`; row-level security lets each user see and change only their own.
import { supabase } from './supabaseClient.js'

// How many satellites each plan can watch (keep in step with WATCH_LIMIT / PRO_WATCH_LIMIT in screen.py)
export const WATCH_LIMITS = { free: 3, pro: 25 }
export const watchLimit = plan => WATCH_LIMITS[plan] || WATCH_LIMITS.free
export const THRESHOLDS = [1, 2, 5] // km

export async function loadWatchlist(userId) {
  if (!supabase || !userId) return []
  const { data, error } = await supabase
    .from('watchlist')
    .select('satellite_id,satellite_name,threshold_km,alert_email,created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: true })
  if (error) { console.warn('[watchlist]', error.message); return [] }
  return data || []
}

export async function watch(userId, sat, thresholdKm = 5) {
  if (!supabase || !userId) return { error: 'Sign in first' }
  const { error } = await supabase.from('watchlist').upsert({
    user_id: userId, satellite_id: sat.id, satellite_name: sat.name, category: sat.cat,
    threshold_km: thresholdKm, alert_email: true,
  }, { onConflict: 'user_id,satellite_id' })
  return { error: error?.message }
}

export async function unwatch(userId, satId) {
  if (!supabase || !userId) return { error: 'Sign in first' }
  const { error } = await supabase.from('watchlist').delete().eq('user_id', userId).eq('satellite_id', satId)
  return { error: error?.message }
}

export async function setThreshold(userId, satId, thresholdKm) {
  if (!supabase || !userId) return { error: 'Sign in first' }
  const { error } = await supabase.from('watchlist').update({ threshold_km: thresholdKm }).eq('user_id', userId).eq('satellite_id', satId)
  return { error: error?.message }
}
