// Plans and payments: reads the signed-in user's plan, starts Stripe Checkout, opens the billing portal.
import { supabase } from './supabaseClient.js'

async function authHeader() {
  const token = supabase ? (await supabase.auth.getSession()).data?.session?.access_token : null
  return token ? { Authorization: `Bearer ${token}` } : {}
}

// { plan: 'free' | 'pro', plan_status, current_period_end } for the signed-in user
export async function loadPlan(userId) {
  if (!supabase || !userId) return { plan: 'free' }
  const { data, error } = await supabase.from('profiles').select('plan,plan_status,current_period_end').eq('user_id', userId).maybeSingle()
  if (error) { console.warn('[plan]', error.message); return { plan: 'free' } }
  return data || { plan: 'free' }
}

async function postForUrl(path, body) {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(await authHeader()) }, body: JSON.stringify(body || {}) })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data.url) throw new Error(data.error || `Something went wrong (${res.status})`)
  window.location.href = data.url
}

// Sends the signed-in user to Stripe Checkout for Pro
export const startCheckout = (billing = 'monthly') => postForUrl('/api/stripe-checkout', { billing })

// Sends a Pro user to Stripe's billing portal to change card, switch billing or cancel
export const openBillingPortal = () => postForUrl('/api/billing-portal')

export async function submitContactForm({ name, email, organisation, message, plan }) {
  const res = await fetch('/api/contact', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, email, organisation, message, plan }),
  })
  if (!res.ok) throw new Error('Failed to send message')
  return res.json()
}
