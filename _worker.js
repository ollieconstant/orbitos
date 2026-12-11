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
  headers.set("X-XSS-Protection", "1; mode=block");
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

// functions/api/tle.js
var tle_exports = {};
__export(tle_exports, {
  onRequestGet: () => onRequestGet,
  onRequestOptions: () => onRequestOptions
});
async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const group = url.searchParams.get("group");
  const CELESTRAK2 = {
    stations: "https://celestrak.org/SATCAT/elements/?GROUP=stations&FORMAT=tle",
    starlink: "https://celestrak.org/SATCAT/elements/?GROUP=starlink&FORMAT=tle",
    weather: "https://celestrak.org/SATCAT/elements/?GROUP=weather&FORMAT=tle",
    science: "https://celestrak.org/SATCAT/elements/?GROUP=science&FORMAT=tle",
    "gps-ops": "https://celestrak.org/SATCAT/elements/?GROUP=gps-ops&FORMAT=tle",
    active: "https://celestrak.org/SATCAT/elements/?GROUP=active&FORMAT=tle",
    // Map frontend group names to valid Celestrak names
    nav: "https://celestrak.org/SATCAT/elements/?GROUP=gps-ops&FORMAT=tle",
    debris: "https://celestrak.org/SATCAT/elements/?GROUP=active&FORMAT=tle"
  };
  const SEARCH = {
    stations: "ISS",
    starlink: "STARLINK",
    weather: "NOAA",
    science: "HUBBLE",
    "gps-ops": "GPS",
    active: "COSMOS",
    nav: "GPS",
    debris: "DEB"
  };
  const headers = { "Access-Control-Allow-Origin": "*", "Content-Type": "text/plain" };
  if (!group || !CELESTRAK2[group]) {
    return new Response(
      JSON.stringify({ error: `Unknown group: ${group}. Valid: stations, starlink, weather, science, gps-ops, nav, debris, active` }),
      { status: 400, headers: { ...headers, "Content-Type": "application/json" } }
    );
  }
  try {
    const res = await fetch(CELESTRAK2[group], {
      headers: { "User-Agent": "OrbitOS/1.0" },
      cf: { cacheTtl: 7200, cacheEverything: true }
    });
    if (res.ok) {
      const text = await res.text();
      if (text && text.includes("1 ") && text.length > 100) {
        return new Response(text, { headers: { ...headers, "Cache-Control": "public, max-age=7200" } });
      }
    }
  } catch {
  }
  try {
    const term = SEARCH[group] || group.toUpperCase();
    const res = await fetch(`https://tle.ivanstanojevic.me/api/tle?search=${term}&page-size=500`, {
      headers: { "Accept": "application/json" }
    });
    if (res.ok) {
      const json2 = await res.json();
      const members = json2.member || json2["hydra:member"] || [];
      if (members.length > 0) {
        const text = members.filter((s) => s.line1 && s.line2).map((s) => `${(s.name || "UNKNOWN").padEnd(24).slice(0, 24)}
${s.line1}
${s.line2}`).join("\n");
        return new Response(text, { headers: { ...headers, "Cache-Control": "public, max-age=3600" } });
      }
    }
  } catch {
  }
  return new Response(
    JSON.stringify({ error: `All sources failed for group: ${group}` }),
    { status: 502, headers: { ...headers, "Content-Type": "application/json" } }
  );
}
async function onRequestOptions() {
  return new Response(null, {
    headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS" }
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
    return new Response(JSON.stringify({ error: err.message, rows: [] }), { status: 500, headers });
  }
}

// functions/api/ingest.js
var ingest_exports = {};
__export(ingest_exports, {
  onRequestGet: () => onRequestGet3
});
var CELESTRAK = "https://celestrak.org/NORAD/elements/gp.php";
var GROUPS = [
  { key: "stations", category: "stations" },
  { key: "gps-ops", category: "nav" },
  { key: "weather", category: "weather" },
  { key: "science", category: "science" },
  { key: "active", category: null }
  // categorised by name below
];
var NAME_RULES = [
  [/^STARLINK/, "starlink"],
  [/^(NAVSTAR|GPS |GLONASS|COSMOS 2[45]\d\d|GSAT0|GALILEO|BEIDOU|QZS|IRNSS)/, "nav"],
  [/^(ONEWEB|IRIDIUM|ORBCOMM|GLOBALSTAR|INTELSAT|SES|EUTELSAT|ASTRA|INMARSAT|VIASAT|TELESAT|KUIPER|O3B|AMAZONAS|HISPASAT|ECHOSTAR|SIRIUS|TDRS)/, "comms"],
  [/^(NOAA|GOES|METEOSAT|METOP|FENGYUN|HIMAWARI|DMSP|JPSS|SUOMI)/, "weather"],
  [/^(ISS|CSS|TIANHE|WENTIAN|MENGTIAN|TIANGONG)/, "stations"],
  [/(DEB|R\/B)/, "debris"]
];
var categorise = (name) => (NAME_RULES.find(([re]) => re.test(name)) || [, "unknown"])[1];
var json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
async function onRequestGet3({ request, env }) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) return json({ error: "Supabase not configured" }, 503);
  if (env.CRON_SECRET) {
    const url = new URL(request.url);
    const auth = request.headers.get("Authorization") || "";
    if (auth !== `Bearer ${env.CRON_SECRET}` && url.searchParams.get("key") !== env.CRON_SECRET) {
      return json({ error: "Unauthorised" }, 401);
    }
  }
  const started = Date.now();
  const runAt = new Date(started).toISOString();
  const errors = [];
  const groups = {};
  const byId = /* @__PURE__ */ new Map();
  for (const g of GROUPS) {
    try {
      const tles = await fetchGroup(g.key);
      let added = 0;
      for (const t of tles) {
        if (byId.has(t.noradId)) continue;
        byId.set(t.noradId, { ...t, category: g.category || categorise(t.name) });
        added++;
      }
      groups[g.key] = added;
    } catch (err) {
      groups[g.key] = 0;
      errors.push(`${g.key}: ${err.message}`);
      // CelesTrak asks automated clients to stop at the first error rather than keep requesting
      const rest = GROUPS.slice(GROUPS.indexOf(g) + 1).map((x) => x.key);
      if (rest.length) errors.push(`stopped early; skipped ${rest.join(", ")}`);
      break;
    }
  }
  const all = [...byId.values()];
  let stored = 0;
  if (all.length) {
    try {
      stored = await storeTLEs(all, runAt, env);
      const older = `is_current=eq.true&ingested_at=lt.${encodeURIComponent(runAt)}`;
      if (groups.active > 0) {
        await sb(env, `tle_records?${older}`, "PATCH", { is_current: false });
      } else {
        const ids = all.map((t) => t.noradId);
        for (let i = 0; i < ids.length; i += 500) {
          await sb(env, `tle_records?${older}&norad_id=in.(${ids.slice(i, i + 500).join(",")})`, "PATCH", { is_current: false });
        }
      }
    } catch (err) {
      errors.push(`store: ${err.message}`);
    }
  }
  const duration = Date.now() - started;
  const status = stored === 0 ? "failed" : errors.length ? "partial" : "success";
  try {
    await sb(env, "ingest_logs", "POST", {
      status,
      source: "celestrak",
      satellites_fetched: all.length,
      satellites_updated: stored,
      errors,
      duration_ms: duration,
      started_at: runAt,
      completed_at: (/* @__PURE__ */ new Date()).toISOString()
    });
  } catch {
  }
  return json({ status, duration_ms: duration, fetched: all.length, stored, groups, errors }, status === "failed" ? 502 : 200);
}
// CelesTrak CSV (OMM mean elements) → TLE lines, including Alpha-5 catalogue numbers.
// CelesTrak stopped publishing TLE text for objects numbered 100000+ (they don't fit the
// 5-digit field), but the same mean elements are in the CSV. We format them back into TLE
// lines ourselves, using Alpha-5 (A0000 = 100000) for the satellite number, so everything
// downstream (satellite.js in the tracker, sgp4 in screen.py) keeps working unchanged.

const OMM_ALPHA5 = "ABCDEFGHJKLMNPQRSTUVWXYZ"; // I and O are skipped

function ommSatnum(n) {
  if (n < 100000) return String(n).padStart(5, "0");
  const lead = Math.floor(n / 10000);
  if (lead - 10 >= OMM_ALPHA5.length) throw new Error(`catalogue number ${n} is beyond Alpha-5`);
  return OMM_ALPHA5[lead - 10] + String(n % 10000).padStart(4, "0");
}

// TLE "assumed decimal point" exponent field, e.g. -0.000011606 → "-11606-4"
function ommExp(v) {
  if (!v) return " 00000-0";
  let e = Math.floor(Math.log10(Math.abs(v))) + 1;
  let m = Math.round((Math.abs(v) / Math.pow(10, e)) * 1e5);
  if (m >= 100000) { m = Math.round(m / 10); e += 1; }
  return (v < 0 ? "-" : " ") + String(m).padStart(5, "0") + (e < 0 ? "-" : "+") + Math.min(Math.abs(e), 9);
}

function ommNdot(v) {
  const s = Math.abs(v).toFixed(8).replace(/^0/, ""); // ".00002182"
  return (v < 0 ? "-" : " ") + s;
}

function tleChecksum(line) {
  let sum = 0;
  for (const ch of line) {
    if (ch >= "0" && ch <= "9") sum += ch.charCodeAt(0) - 48;
    else if (ch === "-") sum += 1;
  }
  return String(sum % 10);
}

const ommFix = (v, w, d) => Number(v).toFixed(d).padStart(w, " ");

function ommToTle(o) {
  const n = parseInt(o.NORAD_CAT_ID, 10);
  const id = ommSatnum(n);
  // Parse the epoch by hand: CelesTrak gives microseconds, which Date would round away
  const em = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/.exec(o.EPOCH || "");
  if (!em) throw new Error(`bad EPOCH for ${n}`);
  const year = +em[1];
  const day = (Date.UTC(year, +em[2] - 1, +em[3]) - Date.UTC(year, 0, 1)) / 864e5 + 1;
  const doy = day + (+em[4] * 3600 + +em[5] * 60 + parseFloat(em[6])) / 86400;
  const epoch = String(year % 100).padStart(2, "0") + doy.toFixed(8).padStart(12, "0");
  const m = /^(\d{4})-(\d{3})([A-Z]{0,3})$/.exec((o.OBJECT_ID || "").trim());
  const intl = (m ? m[1].slice(2) + m[2] + m[3] : "").padEnd(8, " ");
  const elset = String(parseInt(o.ELEMENT_SET_NO, 10) || 999).slice(-4).padStart(4, " ");
  const cls = (o.CLASSIFICATION_TYPE || "U").trim()[0] || "U";

  const l1 = `1 ${id}${cls} ${intl} ${epoch} ${ommNdot(+o.MEAN_MOTION_DOT || 0)} ${ommExp(+o.MEAN_MOTION_DDOT || 0)} ${ommExp(+o.BSTAR || 0)} 0 ${elset}`;
  const ecc = String(Math.round(+o.ECCENTRICITY * 1e7)).padStart(7, "0").slice(-7);
  const rev = String((parseInt(o.REV_AT_EPOCH, 10) || 0) % 100000).padStart(5, " ");
  const l2 = `2 ${id} ${ommFix(o.INCLINATION, 8, 4)} ${ommFix(o.RA_OF_ASC_NODE, 8, 4)} ${ecc} ${ommFix(o.ARG_OF_PERICENTER, 8, 4)} ${ommFix(o.MEAN_ANOMALY, 8, 4)} ${ommFix(o.MEAN_MOTION, 11, 8)}${rev}`;
  if (l1.length !== 68 || l2.length !== 68) throw new Error(`bad TLE length for ${n}`);
  return { noradId: n, tle1: l1 + tleChecksum(l1), tle2: l2 + tleChecksum(l2) };
}

// Minimal CSV parser (handles quoted fields with commas and doubled quotes)
function parseCsv(text) {
  const rows = [];
  let row = [], field = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  if (!rows.length) return [];
  const head = rows[0].map(h => h.trim());
  return rows.slice(1).map(r => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? "").trim()])));
}

const OMM_REQUIRED = ["OBJECT_NAME", "NORAD_CAT_ID", "EPOCH", "MEAN_MOTION", "ECCENTRICITY", "INCLINATION",
  "RA_OF_ASC_NODE", "ARG_OF_PERICENTER", "MEAN_ANOMALY", "BSTAR", "MEAN_MOTION_DOT"];

async function fetchGroup(group) {
  // CSV (OMM) instead of TLE text: CelesTrak no longer publishes TLEs for catalogue numbers 100000+
  const res = await fetch(`${CELESTRAK}?GROUP=${encodeURIComponent(group)}&FORMAT=csv`, {
    headers: { "User-Agent": "OrbitOS/1.0 (+https://orbitos-8n5.pages.dev)" }
  });
  if (!res.ok) throw new Error(`Celestrak HTTP ${res.status}: ${(await res.text()).replace(/\s+/g, " ").slice(0, 140).trim()}`);
  const text = await res.text();
  const rows = parseCsv(text);
  if (!rows.length || !rows[0].NORAD_CAT_ID) throw new Error(`Celestrak: ${text.slice(0, 120).trim() || "empty response"}`);
  const missing = OMM_REQUIRED.filter((k) => !(k in rows[0]));
  if (missing.length) throw new Error(`Celestrak CSV is missing columns: ${missing.join(", ")}`);
  const out = [];
  for (const r of rows) {
    try {
      const t = ommToTle(r);
      out.push({ name: (r.OBJECT_NAME || String(t.noradId)).trim(), tle1: t.tle1, tle2: t.tle2, noradId: t.noradId });
    } catch {
      // skip a malformed row rather than failing the whole group
    }
  }
  return out;
}
function parseEpoch(tle1) {
  const yy = parseInt(tle1.slice(18, 20), 10);
  const doy = parseFloat(tle1.slice(20, 32));
  if (isNaN(yy) || isNaN(doy)) return null;
  const year = yy >= 57 ? 1900 + yy : 2e3 + yy;
  return new Date(Date.UTC(year, 0, 1) + (doy - 1) * 864e5).toISOString();
}
async function storeTLEs(tles, runAt, env) {
  const BATCH = 2e3;
  let n = 0;
  for (let i = 0; i < tles.length; i += BATCH) {
    const batch = tles.slice(i, i + BATCH);
    const saved = await sb(
      env,
      "satellites?on_conflict=norad_id&select=id,norad_id",
      "POST",
      batch.map((t) => ({ norad_id: t.noradId, name: t.name, category: t.category, is_active: true, updated_at: runAt })),
      "resolution=merge-duplicates,return=representation"
    );
    const idOf = new Map((saved || []).map((r) => [r.norad_id, r.id]));
    const rows = batch.map((t) => ({
      satellite_id: idOf.get(t.noradId) ?? null,
      norad_id: t.noradId,
      name: t.name,
      tle1: t.tle1,
      tle2: t.tle2,
      epoch: parseEpoch(t.tle1),
      source: "celestrak",
      is_current: true,
      ingested_at: runAt
    }));
    await sb(env, "tle_records", "POST", rows);
    await sb(env, "tle_history", "POST", rows.map(({ is_current, satellite_id, ...r }) => r));
    n += batch.length;
  }
  return n;
}
async function sb(env, path, method, body, prefer = "return=minimal") {
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: env.SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`,
      "Content-Type": "application/json",
      Prefer: prefer
    },
    body: JSON.stringify(body)
  });
  if (!res.ok) throw new Error(`${method} ${path.split("?")[0]} \u2192 ${res.status} ${(await res.text()).slice(0, 160)}`);
  return prefer.includes("return=representation") ? res.json() : null;
}

// functions/api/contact.js
var contact_exports = {};
__export(contact_exports, {
  onRequestOptions: () => onRequestOptions2,
  onRequestPost: () => onRequestPost
});
async function onRequestPost({ request, env }) {
  const headers = { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json" };
  const { name, email, organisation, message, plan } = await request.json();
  if (!name || !email || !message) return new Response(JSON.stringify({ error: "Missing fields" }), { status: 400, headers });
  await fetch("https://api.resend.com/emails", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.RESEND_API_KEY}` }, body: JSON.stringify({ from: "OrbitOS Contact <hello@orbitos.space>", to: ["hello@orbitos.space"], subject: `New enquiry from ${name}${plan ? ` (${plan})` : ""}`, html: `<h2>New OrbitOS enquiry</h2><p><b>Name:</b> ${name}</p><p><b>Email:</b> ${email}</p><p><b>Organisation:</b> ${organisation || "Not provided"}</p><p><b>Message:</b></p><p>${message.replace(/\n/g, "<br>")}</p>` }) });
  await fetch("https://api.resend.com/emails", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.RESEND_API_KEY}` }, body: JSON.stringify({ from: "OrbitOS <hello@orbitos.space>", to: [email], subject: "We got your message", html: `<div style="background:#0a1020;font-family:system-ui;padding:28px;color:#cbd5e1;max-width:480px;margin:0 auto"><div style="color:#38bdf8;font-weight:700;font-size:16px;margin-bottom:16px">\u25CE OrbitOS</div><h2 style="color:#f1f5f9">Thanks ${name} \u2014 we will be in touch</h2><p style="color:rgba(148,163,184,0.6);line-height:1.8">We have received your message and will get back to you within 24 hours.</p><a href="https://orbitos-8n5.pages.dev/app" style="display:block;text-align:center;background:#38bdf8;color:#0f172a;padding:12px;border-radius:8px;font-weight:700;font-size:14px;text-decoration:none;margin-top:16px">Try OrbitOS</a></div>` }) });
  return new Response(JSON.stringify({ sent: true }), { headers });
}
async function onRequestOptions2() {
  return new Response(null, { headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type" } });
}

// functions/api/send-alert.js
var send_alert_exports = {};
__export(send_alert_exports, {
  onRequestOptions: () => onRequestOptions3,
  onRequestPost: () => onRequestPost2
});
async function onRequestPost2({ request, env }) {
  const headers = { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json" };
  const { to, alert } = await request.json();
  if (!to || !alert) return new Response(JSON.stringify({ error: "Missing fields" }), { status: 400, headers });
  const { sat1, sat2, distanceKm, severity, tcaMinutes } = alert;
  const col = severity === "CRITICAL" ? "#f87171" : "#fb923c";
  const res = await fetch("https://api.resend.com/emails", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.RESEND_API_KEY}` }, body: JSON.stringify({ from: "OrbitOS Alerts <alerts@orbitos.space>", to: [to], subject: `${severity}: ${sat1} x ${sat2} \u2014 ${distanceKm} km`, html: `<div style="background:#0a1020;font-family:system-ui;padding:24px;color:#cbd5e1;max-width:480px;margin:0 auto;border:1px solid ${col}44;border-radius:12px"><div style="color:#38bdf8;font-weight:700;margin-bottom:14px">\u25CE OrbitOS</div><h2 style="color:${col}">Conjunction Alert \u2014 ${severity}</h2><div style="background:${col}18;border:1px solid ${col}44;border-radius:8px;padding:16px;text-align:center;margin:16px 0"><div style="font-size:16px;font-weight:700;color:#f1f5f9;margin-bottom:4px">${sat1} x ${sat2}</div><div style="font-size:24px;font-weight:700;color:${col}">${distanceKm} km</div><div style="font-size:12px;color:rgba(148,163,184,0.5);margin-top:4px">TCA: ${tcaMinutes} minutes</div></div><a href="https://orbitos-8n5.pages.dev/app" style="display:block;text-align:center;background:#38bdf8;color:#0f172a;padding:11px;border-radius:8px;font-weight:700;font-size:14px;text-decoration:none">View in OrbitOS</a></div>` }) });
  return new Response(JSON.stringify({ sent: res.ok }), { headers });
}
async function onRequestOptions3() {
  return new Response(null, { headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type" } });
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
    return jsonRes({ error: err.message }, 500);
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
    return jsonRes({ error: err.message }, 500);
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
        const userId = await userIdForSubscription(env, obj);
        if (!userId) break;
        const status = event.type === "customer.subscription.deleted" ? "canceled" : obj.status;
        await saveProfile(env, { user_id: userId, plan: planFor(status), plan_status: status, stripe_customer_id: obj.customer, stripe_subscription_id: obj.id, current_period_end: periodEnd(obj) });
        if (event.type === "customer.subscription.deleted") {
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
    return new Response(`Webhook handling failed: ${err.message}`, { status: 500 });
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
  const count = Math.min(parseInt(url.searchParams.get("limit") || "500"), maxLimit);
  let query = `${env.SUPABASE_URL}/rest/v1/tle_records?is_current=eq.true&select=norad_id,name,tle1,tle2,epoch,satellites!inner(category,country)&limit=${count}&order=ingested_at.desc`;
  if (category) query += `&satellites.category=eq.${category}`;
  const res = await fetch(query, { headers: { "apikey": env.SUPABASE_SERVICE_KEY, "Authorization": `Bearer ${env.SUPABASE_SERVICE_KEY}` } });
  const data = await res.json();
  fetch(`${env.SUPABASE_URL}/rest/v1/api_usage`, {
    method: "POST",
    headers: { "apikey": env.SUPABASE_SERVICE_KEY, "Authorization": `Bearer ${env.SUPABASE_SERVICE_KEY}`, "Content-Type": "application/json", "Prefer": "return=minimal" },
    body: JSON.stringify({ api_key_id: key.id, endpoint: "/v1/satellites", method: "GET", status_code: 200, response_ms: Date.now() - t0, ip_address: request.headers.get("CF-Connecting-IP") })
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
      return new Response(JSON.stringify({ signedIn: false, count, conjunctions: [], ...(authStatus ? { authError: authStatus } : {}) }), { headers });
    }
    const q = `${env.SUPABASE_URL}/rest/v1/conjunctions?${filter}&select=sat1_norad_id,sat1_name,sat2_norad_id,sat2_name,distance_km,severity,tca_estimate,detected_at&order=distance_km.asc&limit=${limit}`;
    const res = await fetch(q, { headers: svc });
    if (!res.ok) throw new Error(`Supabase ${res.status}`);
    const rows = await res.text();
    return new Response(`{"signedIn":true,"conjunctions":${rows}}`, { headers });
  } catch (err) {
    return new Response(JSON.stringify({ error: err.message, conjunctions: [] }), { status: 500, headers });
  }
}

// router.js
var ROUTES = {
  "/api/tle": tle_exports,
  "/api/satellites": satellites_exports,
  "/api/ingest": ingest_exports,
  "/api/contact": contact_exports,
  // "/api/send-alert" removed: it let anyone send email through your Resend account. Alerts now go out from screen.py.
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
    if (!path.startsWith("/api/")) return env.ASSETS.fetch(request);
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
