// OrbitOS API worker — all /api/* endpoints in one file (Cloudflare Pages advanced mode).
var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// functions/api/_middleware.js
async function onRequest({ request, next, env }) {
  const url = new URL(request.url);
  const origin = request.headers.get("Origin") || "";
  const ALLOWED_ORIGINS = [
    "https://orbitos-8n5.pages.dev",
    "https://orbitos.space",
    "https://www.orbitos.space",
    "http://localhost:5173",
    "http://localhost:4173"
  ];
  const corsOrigin = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": corsOrigin,
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
        "Access-Control-Max-Age": "86400",
        "Vary": "Origin"
      }
    });
  }
  const response = await next();
  const headers = new Headers(response.headers);
  headers.set("Access-Control-Allow-Origin", corsOrigin);
  headers.set("Vary", "Origin");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains; preload");
  headers.delete("Server");
  headers.delete("X-Powered-By");
  return new Response(response.body, {
    status: response.status,
    headers
  });
}

// functions/api/satellites.js
var satellites_exports = {};
__export(satellites_exports, {
  onRequestGet: () => onRequestGet2
});
var PAGE = 1e3;
var MAX_PAGES = 40;
async function onRequestGet2({ request, env }) {
  const headers = { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json" };
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) {
    return new Response(JSON.stringify({ error: "Supabase not configured", rows: [] }), { status: 503, headers });
  }
  const auth = { apikey: env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}` };
  const base = `${env.SUPABASE_URL}/rest/v1/tle_records?is_current=eq.true&select=norad_id,name,tle1,tle2,satellites(category)&order=norad_id.asc&limit=${PAGE}`;
  try {
    const parts = [];
    for (let page = 0; page < MAX_PAGES; page++) {
      const res = await fetch(`${base}&offset=${page * PAGE}`, { headers: auth });
      if (!res.ok) throw new Error(`Supabase ${res.status}: ${(await res.text()).slice(0, 160)}`);
      const text = (await res.text()).trim();
      const inner = text.slice(1, -1).trim();
      if (!inner) break;
      parts.push(inner);
      let n = 0, at = -1;
      while ((at = inner.indexOf('"norad_id"', at + 1)) !== -1) n++;
      if (n < PAGE) break;
    }
    if (!parts.length) {
      return new Response(JSON.stringify({ error: "No data yet. Run /api/ingest first.", rows: [] }), { status: 404, headers });
    }
    return new Response(`{"rows":[${parts.join(",")}]}`, {
      headers: { ...headers, "Cache-Control": "public, max-age=300, stale-while-revalidate=600" }
    });
  } catch (err) {
    console.error("[satellites]", err);
    return new Response(JSON.stringify({ error: "Couldn't load satellite data. Please try again shortly.", rows: [] }), { status: 500, headers });
  }
}

// functions/api/_billing.js — shared helpers for checkout, billing portal and the Stripe webhook
function svcHeaders(env, extra = {}) {
  const h = { apikey: env.SUPABASE_SERVICE_KEY, "Content-Type": "application/json", ...extra };
  if ((env.SUPABASE_SERVICE_KEY || "").startsWith("eyJ")) h.Authorization = `Bearer ${env.SUPABASE_SERVICE_KEY}`;
  return h;
}
// Who is calling? Checks the Supabase session token sent as "Authorization: Bearer <token>".
async function verifyUser(request, env) {
  const auth = request.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ") || auth.length < 20 || !env.SUPABASE_URL) return null;
  const keys = [env.VITE_SUPABASE_ANON_KEY, env.SUPABASE_ANON_KEY, env.SUPABASE_SERVICE_KEY].filter(Boolean);
  for (const key of keys) {
    const res = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, { headers: { apikey: key, Authorization: auth } });
    if (res.ok) {
      const u = await res.json();
      if (u?.id) return u;
    }
  }
  return null;
}
async function getProfile(env, userId) {
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/profiles?user_id=eq.${encodeURIComponent(userId)}&select=*&limit=1`, { headers: svcHeaders(env) });
  if (!res.ok) throw new Error(`profiles ${res.status}: ${(await res.text()).slice(0, 120)}`);
  return (await res.json())[0] || null;
}
async function saveProfile(env, row) {
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/profiles?on_conflict=user_id`, {
    method: "POST",
    headers: svcHeaders(env, { Prefer: "resolution=merge-duplicates,return=minimal" }),
    body: JSON.stringify({ ...row, updated_at: (/* @__PURE__ */ new Date()).toISOString() })
  });
  if (!res.ok) throw new Error(`save profile ${res.status}: ${(await res.text()).slice(0, 160)}`);
}
async function stripeApi(env, path, params = null, method = "POST") {
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    method,
    headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: params ? new URLSearchParams(params) : void 0
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error?.message || `Stripe ${res.status}`);
  return data;
}
// Subscription status → OrbitOS plan. past_due keeps Pro while Stripe retries the card.
var PRO_STATUSES = /* @__PURE__ */ new Set(["active", "trialing", "past_due"]);
var planFor = (status) => PRO_STATUSES.has(status) ? "pro" : "free";
var jsonRes = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

// functions/api/stripe-checkout.js — POST { billing: "monthly" | "annual" }, signed-in users only
var stripe_checkout_exports = {};
__export(stripe_checkout_exports, {
  onRequestOptions: () => onRequestOptions4,
  onRequestPost: () => onRequestPost3
});
async function onRequestPost3({ request, env }) {
  if (!env.STRIPE_SECRET_KEY) return jsonRes({ error: "Payments aren't set up yet" }, 503);
  const user = await verifyUser(request, env);
  if (!user) return jsonRes({ error: "Sign in first" }, 401);
  let billing = "monthly";
  try {
    billing = (await request.json())?.billing === "annual" ? "annual" : "monthly";
  } catch {
  }
  const priceId = billing === "annual" ? env.STRIPE_PRO_ANNUAL_PRICE_ID : env.STRIPE_PRO_MONTHLY_PRICE_ID;
  if (!priceId) return jsonRes({ error: `No Stripe price set for ${billing} billing` }, 503);
  try {
    const profile = await getProfile(env, user.id);
    if (profile?.plan === "pro") return jsonRes({ error: "You're already on Pro" }, 409);
    const base = env.APP_URL || new URL(request.url).origin;
    const params = {
      mode: "subscription",
      "line_items[0][price]": priceId,
      "line_items[0][quantity]": "1",
      client_reference_id: user.id,
      "metadata[user_id]": user.id,
      "subscription_data[metadata][user_id]": user.id,
      allow_promotion_codes: "true",
      success_url: `${base}/app?upgraded=1`,
      cancel_url: `${base}/pricing`
    };
    if (profile?.stripe_customer_id) params.customer = profile.stripe_customer_id;
    else {
      params.customer_email = user.email;
      params["subscription_data[trial_period_days]"] = "14";
    }
    const session = await stripeApi(env, "checkout/sessions", params);
    return jsonRes({ url: session.url });
  } catch (err) {
    console.error("[checkout]", err);
    return jsonRes({ error: "Couldn't start checkout. Please try again, or email hello@orbitos.space." }, 500);
  }
}
async function onRequestOptions4() {
  return new Response(null, { headers: { "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Authorization" } });
}

// functions/api/billing-portal.js — POST, signed-in Pro users: link to Stripe's billing portal
var billing_portal_exports = {};
__export(billing_portal_exports, {
  onRequestPost: () => onRequestPostPortal
});
async function onRequestPostPortal({ request, env }) {
  if (!env.STRIPE_SECRET_KEY) return jsonRes({ error: "Payments aren't set up yet" }, 503);
  const user = await verifyUser(request, env);
  if (!user) return jsonRes({ error: "Sign in first" }, 401);
  try {
    const profile = await getProfile(env, user.id);
    if (!profile?.stripe_customer_id) return jsonRes({ error: "No subscription found for this account" }, 404);
    const base = env.APP_URL || new URL(request.url).origin;
    const portal = await stripeApi(env, "billing_portal/sessions", { customer: profile.stripe_customer_id, return_url: `${base}/app` });
    return jsonRes({ url: portal.url });
  } catch (err) {
    console.error("[billing-portal]", err);
    return jsonRes({ error: "Couldn't open billing. Please try again, or email hello@orbitos.space." }, 500);
  }
}

// functions/api/stripe-webhook.js — keeps profiles.plan in step with Stripe
var stripe_webhook_exports = {};
__export(stripe_webhook_exports, {
  onRequestPost: () => onRequestPost4
});
async function verifyStripeSignature(body, signature, secret) {
  try {
    const parts = signature.split(",");
    const timestamp = parts.find((p) => p.startsWith("t="))?.slice(2);
    const sigs = parts.filter((p) => p.startsWith("v1=")).map((p) => p.slice(3));
    if (!timestamp || !sigs.length) return false;
    if (Math.abs(Date.now() / 1e3 - parseInt(timestamp)) > 300) return false;
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${timestamp}.${body}`));
    const hex = Array.from(new Uint8Array(mac)).map((b) => b.toString(16).padStart(2, "0")).join("");
    // constant-time comparison against each v1 signature
    return sigs.some((s) => s.length === hex.length && [...s].reduce((d, c, i) => d | c.charCodeAt(0) ^ hex.charCodeAt(i), 0) === 0);
  } catch {
    return false;
  }
}
async function sendEmail(env, { to, subject, html }) {
  if (!env.RESEND_API_KEY || !to) return;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.RESEND_API_KEY}` },
    body: JSON.stringify({ from: env.EMAIL_FROM || "OrbitOS <onboarding@resend.dev>", to: [to], subject, html })
  });
  if (!res.ok) console.error("[Email] Failed:", await res.text());
}
var emailHtml = (title, body, cta, href) => `<div style="background:#050607;padding:32px 24px;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#ededea"><div style="max-width:520px;margin:0 auto"><div style="font-weight:600;letter-spacing:.32em;font-size:12px;margin-bottom:28px">ORBITOS</div><div style="font-size:24px;font-weight:500;letter-spacing:-.02em;margin-bottom:10px">${title}</div><div style="font-size:15px;color:#9a9ea5;line-height:1.6;margin-bottom:24px">${body}</div><a href="${href}" style="display:block;background:#ededea;color:#050607;text-align:center;padding:13px;font-family:Menlo,monospace;font-size:11px;letter-spacing:.14em;text-decoration:none">${cta}</a></div></div>`;
async function userIdForSubscription(env, sub) {
  if (sub.metadata?.user_id) return sub.metadata.user_id;
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/profiles?stripe_customer_id=eq.${encodeURIComponent(sub.customer)}&select=user_id&limit=1`, { headers: svcHeaders(env) });
  return res.ok ? (await res.json())[0]?.user_id || null : null;
}
var periodEnd = (sub) => {
  const t = sub.current_period_end ?? sub.items?.data?.[0]?.current_period_end;
  return t ? new Date(t * 1e3).toISOString() : null;
};
async function onRequestPost4({ request, env }) {
  const body = await request.text();
  const signature = request.headers.get("stripe-signature");
  if (!signature || !env.STRIPE_WEBHOOK_SECRET) return new Response("Missing signature", { status: 400 });
  if (!await verifyStripeSignature(body, signature, env.STRIPE_WEBHOOK_SECRET)) return new Response("Invalid signature", { status: 400 });
  let event;
  try {
    event = JSON.parse(body);
  } catch {
    return new Response("Invalid JSON", { status: 400 });
  }
  const appUrl = env.APP_URL || new URL(request.url).origin;
  const obj = event.data?.object || {};
  try {
    switch (event.type) {
      case "checkout.session.completed": {
        const userId = obj.client_reference_id || obj.metadata?.user_id;
        if (!userId || obj.mode !== "subscription") break;
        let status = "active", end = null;
        if (obj.subscription) {
          const sub = await stripeApi(env, `subscriptions/${obj.subscription}`, null, "GET");
          status = sub.status;
          end = periodEnd(sub);
        }
        await saveProfile(env, { user_id: userId, plan: planFor(status), plan_status: status, stripe_customer_id: obj.customer, stripe_subscription_id: obj.subscription, current_period_end: end });
        await sendEmail(env, {
          to: obj.customer_details?.email || obj.customer_email,
          subject: "Welcome to OrbitOS Pro",
          html: emailHtml("Welcome to Pro", status === "trialing" ? "Your 14-day free trial has started. You can now watch up to 25 satellites, each with email alerts for close approaches." : "You can now watch up to 25 satellites, each with email alerts for close approaches.", "OPEN ORBITOS", `${appUrl}/app`)
        });
        break;
      }
      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted": {
        // Stripe can deliver events out of order, so don't trust the status in this (possibly old) event:
        // ask Stripe for the subscription as it is right now.
        const sub = await stripeApi(env, `subscriptions/${encodeURIComponent(obj.id)}`, null, "GET");
        const userId = await userIdForSubscription(env, sub);
        if (!userId) break;
        const status = sub.status;
        await saveProfile(env, { user_id: userId, plan: planFor(status), plan_status: status, stripe_customer_id: sub.customer, stripe_subscription_id: sub.id, current_period_end: periodEnd(sub) });
        if (event.type === "customer.subscription.deleted" && status === "canceled") {
          const cust = await stripeApi(env, `customers/${obj.customer}`, null, "GET").catch(() => null);
          await sendEmail(env, { to: cust?.email, subject: "Your OrbitOS Pro subscription has ended", html: emailHtml("Subscription ended", "Your account is back on the free plan. Your watched satellites are kept; alerts continue for the first 3.", "RESUBSCRIBE", `${appUrl}/pricing`) });
        }
        break;
      }
      case "invoice.payment_failed": {
        await sendEmail(env, { to: obj.customer_email, subject: "Action needed: OrbitOS payment failed", html: emailHtml("Payment failed", "We couldn't take your latest payment. Update your card to keep Pro; Stripe will retry automatically.", "MANAGE BILLING", `${appUrl}/app`) });
        break;
      }
    }
  } catch (err) {
    // A non-2xx makes Stripe retry the event later
    console.error("[stripe-webhook]", event.type, err);
    return new Response("Webhook handling failed", { status: 500 });
  }
  return new Response(JSON.stringify({ received: true }), { headers: { "Content-Type": "application/json" } });
}

// functions/api/v1/satellites.js
var satellites_exports2 = {};
__export(satellites_exports2, {
  onRequestGet: () => onRequestGet4,
  onRequestOptions: () => onRequestOptions5
});
var PLAN_LIMITS = { free: 100, pro: 1e4, enterprise: Infinity };
async function validateKey(authHeader, supabaseUrl, supabaseKey) {
  if (!authHeader?.startsWith("Bearer ")) return null;
  const rawKey = authHeader.slice(7);
  if (!rawKey.startsWith("orb_")) return null;
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(rawKey));
  const hex = Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, "0")).join("");
  const res = await fetch(`${supabaseUrl}/rest/v1/api_keys?key_hash=eq.${hex}&is_active=eq.true&limit=1`, {
    headers: { "apikey": supabaseKey, "Authorization": `Bearer ${supabaseKey}` }
  });
  const data = await res.json();
  return data?.[0] || null;
}
async function checkRateLimit(key, supabaseUrl, supabaseKey) {
  const limit = PLAN_LIMITS[key.plan] || 100;
  const hourPast = Date.now() - new Date(key.hour_reset_at) > 36e5;
  if (hourPast) {
    await fetch(`${supabaseUrl}/rest/v1/api_keys?id=eq.${key.id}`, {
      method: "PATCH",
      headers: { "apikey": supabaseKey, "Authorization": `Bearer ${supabaseKey}`, "Content-Type": "application/json", "Prefer": "return=minimal" },
      body: JSON.stringify({ requests_this_hour: 1, hour_reset_at: (/* @__PURE__ */ new Date()).toISOString() })
    });
    return { ok: true, remaining: limit - 1, limit };
  }
  const remaining = limit - (key.requests_this_hour || 0);
  if (remaining <= 0) return { ok: false, remaining: 0, limit };
  await fetch(`${supabaseUrl}/rest/v1/api_keys?id=eq.${key.id}`, {
    method: "PATCH",
    headers: { "apikey": supabaseKey, "Authorization": `Bearer ${supabaseKey}`, "Content-Type": "application/json", "Prefer": "return=minimal" },
    body: JSON.stringify({ requests_this_hour: (key.requests_this_hour || 0) + 1, requests_total: (key.requests_total || 0) + 1, last_used_at: (/* @__PURE__ */ new Date()).toISOString() })
  });
  return { ok: true, remaining: remaining - 1, limit };
}
async function onRequestGet4({ request, env }) {
  const t0 = Date.now();
  const headers = { "Content-Type": "application/json" };
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) {
    return new Response(JSON.stringify({ error: "Service unavailable" }), { status: 503, headers });
  }
  const key = await validateKey(request.headers.get("Authorization"), env.SUPABASE_URL, env.SUPABASE_SERVICE_KEY);
  if (!key) {
    return new Response(JSON.stringify({ error: "Invalid or missing API key", docs: "https://orbitos-8n5.pages.dev/api" }), { status: 401, headers });
  }
  const { ok, remaining, limit } = await checkRateLimit(key, env.SUPABASE_URL, env.SUPABASE_SERVICE_KEY);
  headers["X-RateLimit-Limit"] = String(limit);
  headers["X-RateLimit-Remaining"] = String(remaining);
  headers["X-RateLimit-Reset"] = String(Math.floor(Date.now() / 1e3) + 3600);
  if (!ok) {
    return new Response(JSON.stringify({ error: "Rate limit exceeded. Upgrade your plan for more requests." }), { status: 429, headers });
  }
  const url = new URL(request.url);
  const category = url.searchParams.get("category");
  const maxLimit = key.plan === "enterprise" ? 5e4 : 5e3;
  const count = Math.min(Math.max(parseInt(url.searchParams.get("limit") || "500", 10) || 500, 1), maxLimit);
  let query = `${env.SUPABASE_URL}/rest/v1/tle_records?is_current=eq.true&select=norad_id,name,tle1,tle2,epoch,satellites!inner(category,country)&limit=${count}&order=ingested_at.desc`;
  if (category) {
    if (!/^[a-z-]{1,20}$/.test(category)) return new Response(JSON.stringify({ error: "Unknown category" }), { status: 400, headers });
    query += `&satellites.category=eq.${category}`;
  }
  const res = await fetch(query, { headers: { "apikey": env.SUPABASE_SERVICE_KEY, "Authorization": `Bearer ${env.SUPABASE_SERVICE_KEY}` } });
  const data = await res.json();
  fetch(`${env.SUPABASE_URL}/rest/v1/api_usage`, {
    method: "POST",
    headers: { "apikey": env.SUPABASE_SERVICE_KEY, "Authorization": `Bearer ${env.SUPABASE_SERVICE_KEY}`, "Content-Type": "application/json", "Prefer": "return=minimal" },
    body: JSON.stringify({ api_key_id: key.id, endpoint: "/v1/satellites", method: "GET", status_code: 200, response_ms: Date.now() - t0 })
  });
  headers["Cache-Control"] = "s-maxage=60";
  return new Response(JSON.stringify({
    count: data?.length || 0,
    plan: key.plan,
    satellites: (data || []).map((r) => ({ id: r.norad_id, name: r.name, category: r.satellites?.category, country: r.satellites?.country, tle1: r.tle1, tle2: r.tle2, epoch: r.epoch }))
  }), { headers });
}
async function onRequestOptions5() {
  return new Response(null, {
    headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "Authorization, Content-Type" }
  });
}

// functions/api/conjunctions.js
var conjunctions_exports = {};
__export(conjunctions_exports, {
  onRequestGet: () => onRequestGet5
});
async function onRequestGet5({ request, env }) {
  // Signed-in users get the full list; everyone else gets only how many there are.
  const headers = { "Content-Type": "application/json", "Cache-Control": "private, no-store" };
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) {
    return new Response(JSON.stringify({ error: "Supabase not configured", conjunctions: [] }), { status: 503, headers });
  }
  const svc = { apikey: env.SUPABASE_SERVICE_KEY };
  if (env.SUPABASE_SERVICE_KEY.startsWith("eyJ")) svc.Authorization = `Bearer ${env.SUPABASE_SERVICE_KEY}`;
  const url = new URL(request.url);
  const limit = Math.min(Math.max(parseInt(url.searchParams.get("limit") || "300", 10) || 300, 1), 1e3);
  const maxKm = parseFloat(url.searchParams.get("max_km") || "5") || 5;
  const filter = `is_active=eq.true&distance_km=lte.${maxKm}&tca_estimate=gte.${encodeURIComponent(new Date(Date.now() - 15 * 6e4).toISOString())}`;
  try {
    // Is the caller signed in? Check their Supabase session token.
    let signedIn = false, authStatus = null;
    const auth = request.headers.get("Authorization") || "";
    if (auth.startsWith("Bearer ") && auth.length > 20) {
      // Ask Supabase Auth who this token belongs to. Try the public (anon/publishable) key first,
      // which is what Auth expects alongside a user token, then the secret key as a fallback.
      const keys = [env.VITE_SUPABASE_ANON_KEY, env.SUPABASE_ANON_KEY, env.SUPABASE_SERVICE_KEY].filter(Boolean);
      for (const key of keys) {
        const who = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, { headers: { apikey: key, Authorization: auth } });
        authStatus = who.status;
        if (who.ok) { signedIn = !!(await who.json())?.id; if (signedIn) break; }
      }
    }
    if (!signedIn) {
      const res = await fetch(`${env.SUPABASE_URL}/rest/v1/conjunctions?${filter}&select=sat1_norad_id&limit=1`, { headers: { ...svc, Prefer: "count=exact" } });
      if (!res.ok) throw new Error(`Supabase ${res.status}`);
      const count = parseInt((res.headers.get("Content-Range") || "").split("/")[1], 10) || 0;
      return new Response(JSON.stringify({ signedIn: false, count, conjunctions: [] }), { headers });
    }
    const q = `${env.SUPABASE_URL}/rest/v1/conjunctions?${filter}&select=sat1_norad_id,sat1_name,sat2_norad_id,sat2_name,distance_km,severity,tca_estimate,detected_at&order=distance_km.asc&limit=${limit}`;
    const res = await fetch(q, { headers: svc });
    if (!res.ok) throw new Error(`Supabase ${res.status}`);
    const rows = await res.text();
    return new Response(`{"signedIn":true,"conjunctions":${rows}}`, { headers });
  } catch (err) {
    console.error("[conjunctions]", err);
    return new Response(JSON.stringify({ error: "Couldn't load conjunctions. Please try again shortly.", conjunctions: [] }), { status: 500, headers });
  }
}

// Security headers for the website's pages (same as _headers, set here too so they always apply)
var PAGE_HEADERS = {
  "X-Frame-Options": "SAMEORIGIN",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(self)",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains; preload",
  "Content-Security-Policy": "default-src 'self'; script-src 'self' https://cesium.com https://dev.virtualearth.net blob: 'unsafe-eval'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cesium.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https:; connect-src 'self' https: wss://*.supabase.co; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'self'; form-action 'self'"
};
function withPageHeaders(res) {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(PAGE_HEADERS)) headers.set(k, v);
  headers.delete("X-XSS-Protection");
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

// router.js
var ROUTES = {
  "/api/satellites": satellites_exports,
  // Removed for security: /api/contact (could send email to any address), /api/send-alert (same),
  // /api/ingest (now runs in GitHub Actions) and /api/tle (old fallback; CelesTrak blocks Cloudflare).
  "/api/stripe-checkout": stripe_checkout_exports,
  "/api/stripe-webhook": stripe_webhook_exports,
  "/api/billing-portal": billing_portal_exports,
  "/api/v1/satellites": satellites_exports2,
  "/api/conjunctions": conjunctions_exports
};
var METHOD_KEY = { GET: "onRequestGet", POST: "onRequestPost", OPTIONS: "onRequestOptions", PUT: "onRequestPut", DELETE: "onRequestDelete", PATCH: "onRequestPatch", HEAD: "onRequestHead" };
var router_default = {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "");
    if (!path.startsWith("/api/")) return withPageHeaders(await env.ASSETS.fetch(request));
    const mod = ROUTES[path];
    const context = { request, env, params: {}, waitUntil: ctx.waitUntil.bind(ctx), data: {} };
    const handler = mod && (mod[METHOD_KEY[request.method]] || mod.onRequest);
    const next = async () => {
      if (!mod) return new Response(JSON.stringify({ error: "Not found" }), { status: 404, headers: { "Content-Type": "application/json" } });
      if (!handler) return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405, headers: { "Content-Type": "application/json" } });
      return handler(context);
    };
    try {
      return await onRequest({ ...context, next });
    } catch (err) {
      return new Response(JSON.stringify({ error: "Internal error" }), { status: 500, headers: { "Content-Type": "application/json" } });
    }
  }
};
export {
  router_default as default
};
