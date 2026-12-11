// The signed-in user's ground station (one per user for now), stored in Supabase `ground_stations`.
import { supabase } from './supabaseClient.js'

export async function loadStation(userId) {
  if (!supabase || !userId) return null
  const { data, error } = await supabase.from('ground_stations')
    .select('name,latitude,longitude,altitude_m,min_elevation').eq('user_id', userId).maybeSingle()
  if (error) { console.warn('[station]', error.message); return null }
  return data || null
}

export async function saveStation(userId, st) {
  if (!supabase || !userId) return { error: 'Sign in first' }
  const row = {
    user_id: userId,
    name: (st.name || 'My ground station').slice(0, 60),
    latitude: Number(st.latitude), longitude: Number(st.longitude),
    altitude_m: Number(st.altitude_m) || 0, min_elevation: Number(st.min_elevation ?? 10),
    updated_at: new Date().toISOString(),
  }
  const { error } = await supabase.from('ground_stations').upsert(row, { onConflict: 'user_id' })
  return { error: error?.message }
}

export async function deleteStation(userId) {
  if (!supabase || !userId) return { error: 'Sign in first' }
  const { error } = await supabase.from('ground_stations').delete().eq('user_id', userId)
  return { error: error?.message }
}

// Check form values; returns an error message or null
export function validateStation(st) {
  const lat = Number(st.latitude), lon = Number(st.longitude), el = Number(st.min_elevation)
  if (st.latitude === '' || isNaN(lat) || lat < -90 || lat > 90) return 'Latitude must be between -90 and 90'
  if (st.longitude === '' || isNaN(lon) || lon < -180 || lon > 180) return 'Longitude must be between -180 and 180'
  if (isNaN(el) || el < 0 || el > 60) return 'Minimum elevation must be between 0° and 60°'
  return null
}
