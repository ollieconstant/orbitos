"""
OrbitOS conjunction screening.

Runs in GitHub Actions every 6 hours (see screen.yml). It:
  1. loads every current element set from Supabase (tle_records, is_current = true)
  2. propagates all objects with SGP4 across the next HORIZON_HOURS, every STEP_S seconds
  3. at each step, finds pairs that are close using a k-d tree, then estimates the true
     closest approach between samples from the relative position and velocity
  4. writes every approach under THRESHOLD_KM to the `conjunctions` table and retires
     the previous run's results
  5. emails users whose watched satellites have an approach under their chosen distance
     (via Resend; each event is emailed once, tracked in `alerts_sent`)

Distances come from public TLEs/SGP4, which are typically good to ~1 km in LEO, so these
are screening results (who to look at), not precise collision probabilities.
"""

import html
import json
import re
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict
from datetime import datetime, timedelta, timezone

import numpy as np
from scipy.spatial import cKDTree
from sgp4.api import Satrec, SatrecArray, jday

def _clean_url(u):
    # Tolerate common paste mistakes: spaces/quotes, a missing https://, or a trailing /rest/v1
    u = u.strip().strip('"').strip("'").strip().rstrip("/")
    if u.endswith("/rest/v1"):
        u = u[: -len("/rest/v1")]
    # A dashboard link (supabase.com/dashboard/project/<ref>) instead of the API URL
    m = re.search(r"supabase\.com/dashboard/project/([a-z0-9]+)", u)
    if m:
        u = f"https://{m.group(1)}.supabase.co"
    if u and not u.startswith(("http://", "https://")):
        u = "https://" + u
    return u


SUPABASE_URL = _clean_url(os.environ.get("SUPABASE_URL", ""))
SUPABASE_KEY = os.environ.get("SUPABASE_SERVICE_KEY", "").strip().strip('"').strip("'").strip()

HORIZON_HOURS = float(os.environ.get("HORIZON_HOURS", "24"))
STEP_S = float(os.environ.get("STEP_S", "10"))
THRESHOLD_KM = float(os.environ.get("THRESHOLD_KM", "5"))
CRITICAL_KM = float(os.environ.get("CRITICAL_KM", "1"))
MIN_REL_SPEED = float(os.environ.get("MIN_REL_SPEED_KMS", "0.05"))  # below this = formation flying / docked
MAX_EPOCH_AGE_DAYS = float(os.environ.get("MAX_EPOCH_AGE_DAYS", "30"))
MAX_RESULTS = int(os.environ.get("MAX_RESULTS", "1000"))
MIN_OBJECTS = int(os.environ.get("MIN_OBJECTS", "1000"))  # fewer usable objects than this = something is wrong
CHUNK = int(os.environ.get("CHUNK_STEPS", "180"))

RESEND_API_KEY = os.environ.get("RESEND_API_KEY", "").strip()
ALERT_FROM = os.environ.get("ALERT_FROM", "").strip() or "OrbitOS Alerts <onboarding@resend.dev>"
APP_URL = (os.environ.get("APP_URL", "").strip() or "https://orbitos-8n5.pages.dev").rstrip("/")
WATCH_LIMIT = int(os.environ.get("WATCH_LIMIT", "3"))  # free plan; keep in step with WATCH_LIMITS in watchlist.js
PRO_WATCH_LIMIT = int(os.environ.get("PRO_WATCH_LIMIT", "25"))
MAX_EVENTS_PER_EMAIL = 10

V_REL_MAX = 15.8  # km/s, upper bound on LEO closing speed
SEARCH_R = THRESHOLD_KM + V_REL_MAX * STEP_S / 2  # anything that could get within THRESHOLD between samples


# ── Supabase REST helpers ─────────────────────────────────────────────────────

def _auth_headers():
    headers = {"apikey": SUPABASE_KEY, "Content-Type": "application/json"}
    if SUPABASE_KEY.startswith("eyJ"):  # legacy JWT keys also go in Authorization; new sb_ keys only in apikey
        headers["Authorization"] = f"Bearer {SUPABASE_KEY}"
    return headers


def sb(path, method="GET", body=None, prefer=None):
    headers = _auth_headers()
    if prefer:
        headers["Prefer"] = prefer
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(f"{SUPABASE_URL}/rest/v1/{path}", data=data, method=method, headers=headers)
    with urllib.request.urlopen(req, timeout=60) as res:
        raw = res.read()
        if not raw or method != "GET":
            return None
        try:
            return json.loads(raw)
        except json.JSONDecodeError:
            host = urllib.parse.urlparse(SUPABASE_URL).hostname or "?"
            sys.exit(
                "Supabase didn't return JSON, so SUPABASE_URL is probably not your project's API URL.\n"
                f"  It points at a host ending in: ...{host[-12:]}\n"
                "  It should look like https://<project-ref>.supabase.co (Supabase > Project Settings > API > Project URL).\n"
                f"  Response started with: {raw[:80]!r}"
            )


def load_catalogue():
    rows, page = [], 1000
    for offset in range(0, 100_000, page):
        batch = sb(f"tle_records?is_current=eq.true&select=norad_id,name,tle1,tle2&order=norad_id.asc&limit={page}&offset={offset}")
        rows += batch
        if len(batch) < page:
            break
    return rows


# ── Screening ────────────────────────────────────────────────────────────────

def build_satrecs(rows, now):
    sats, meta, seen = [], [], set()
    build_satrecs.stale = 0
    build_satrecs.bad = 0
    build_satrecs.newest = None
    for r in rows:
        if r["norad_id"] in seen:
            continue
        try:
            s = Satrec.twoline2rv(r["tle1"], r["tle2"])
        except Exception as e:
            build_satrecs.bad += 1
            if build_satrecs.bad <= 3:
                print(f"  could not read element set for {r['norad_id']}: {e}\n    {r['tle1']}\n    {r['tle2']}")
            continue
        epoch = datetime(2000 + s.epochyr if s.epochyr < 57 else 1900 + s.epochyr, 1, 1, tzinfo=timezone.utc) + timedelta(days=s.epochdays - 1)
        if build_satrecs.newest is None or epoch > build_satrecs.newest:
            build_satrecs.newest = epoch
        if (now - epoch).days > MAX_EPOCH_AGE_DAYS:
            build_satrecs.stale += 1
            continue  # stale element set: probably decayed or lost
        seen.add(r["norad_id"])
        sats.append(s)
        meta.append((r["norad_id"], r["name"].strip()))
    return sats, meta


def screen(sats, meta, start):
    n_steps = int(HORIZON_HOURS * 3600 / STEP_S) + 1
    arr = SatrecArray(sats)
    best = {}  # (i, j, tca bucket) -> (dist, tca_seconds, rel_speed)

    for c0 in range(0, n_steps, CHUNK):
        ks = np.arange(c0, min(c0 + CHUNK, n_steps))
        jd, fr = np.empty(len(ks)), np.empty(len(ks))
        for idx, k in enumerate(ks):
            t = start + timedelta(seconds=float(k * STEP_S))
            jd[idx], fr[idx] = jday(t.year, t.month, t.day, t.hour, t.minute, t.second + t.microsecond / 1e6)
        err, r, v = arr.sgp4(jd, fr)  # shapes: (n_sat, n_t), (n_sat, n_t, 3), (n_sat, n_t, 3)

        for idx, k in enumerate(ks):
            ok = err[:, idx] == 0
            pos = r[:, idx, :]
            good = np.nonzero(ok & np.isfinite(pos).all(axis=1))[0]
            if len(good) < 2:
                continue
            pairs = cKDTree(pos[good]).query_pairs(SEARCH_R, output_type="ndarray")
            if not len(pairs):
                continue
            i, j = good[pairs[:, 0]], good[pairs[:, 1]]
            dr = r[j, idx, :] - r[i, idx, :]
            dv = v[j, idx, :] - v[i, idx, :]
            vv = np.einsum("ij,ij->i", dv, dv)
            speed = np.sqrt(vv)
            # Straight-line relative motion is accurate over a few seconds: time of closest approach
            tau = np.where(vv > 0, -np.einsum("ij,ij->i", dr, dv) / np.where(vv > 0, vv, 1), 0.0)
            tau = np.clip(tau, -STEP_S / 2, STEP_S / 2)
            miss = np.linalg.norm(dr + dv * tau[:, None], axis=1)
            hit = (miss < THRESHOLD_KM) & (speed >= MIN_REL_SPEED)
            for a, b, d, t_off, s in zip(i[hit], j[hit], miss[hit], tau[hit], speed[hit]):
                tca = k * STEP_S + t_off
                key = (int(a), int(b), int(tca // 120))  # one encounter per pair per ~2 minutes
                if key not in best or d < best[key][0]:
                    best[key] = (float(d), float(tca), float(s))

    # Merge neighbouring buckets of the same encounter, keep the closest
    merged = {}
    for (a, b, _), (d, tca, s) in sorted(best.items(), key=lambda kv: kv[1][1]):
        prev = merged.get((a, b))
        if prev and abs(prev[-1][1] - tca) < 300:
            if d < prev[-1][0]:
                prev[-1] = (d, tca, s)
        else:
            merged.setdefault((a, b), []).append((d, tca, s))

    out = []
    for (a, b), events in merged.items():
        for d, tca, s in events:
            out.append({
                "sat1_norad_id": meta[a][0], "sat1_name": meta[a][1],
                "sat2_norad_id": meta[b][0], "sat2_name": meta[b][1],
                "distance_km": round(d, 3),
                "relative_speed_kms": round(s, 3),
                "tca": start + timedelta(seconds=tca),
            })
    out.sort(key=lambda c: c["distance_km"])
    return out[:MAX_RESULTS]


# ── Email alerts ─────────────────────────────────────────────────────────────

def get_user_email(user_id):
    req = urllib.request.Request(f"{SUPABASE_URL}/auth/v1/admin/users/{user_id}", headers=_auth_headers())
    try:
        with urllib.request.urlopen(req, timeout=30) as res:
            return json.loads(res.read()).get("email")
    except Exception as e:
        print(f"  could not look up user {user_id[:8]}…: {e}")
        return None


def send_email(to, subject, html_body, text_body):
    body = json.dumps({"from": ALERT_FROM, "to": [to], "subject": subject, "html": html_body, "text": text_body}).encode()
    req = urllib.request.Request("https://api.resend.com/emails", data=body, method="POST", headers={
        "Authorization": f"Bearer {RESEND_API_KEY}", "Content-Type": "application/json", "User-Agent": "OrbitOS-screening/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=30):
            return True
    except urllib.error.HTTPError as e:
        print(f"  Resend refused the email ({e.code}): {e.read()[:200]!r}")
    except Exception as e:
        print(f"  email failed: {e}")
    return False


def alert_key(user_id, c, shift=0):
    # One alert per encounter: pair + 10-minute window of the predicted closest approach
    a, b = sorted((c["sat1_norad_id"], c["sat2_norad_id"]))
    return f"{user_id}:{a}:{b}:{int(c['tca'].timestamp() // 600) + shift}"


def alert_keys(user_id, c):
    # The prediction can move a few minutes between runs, so neighbouring windows count as the same encounter
    return [alert_key(user_id, c, d) for d in (-1, 0, 1)]


def build_email(events):
    """events: list of (conjunction, my_satellite_name, other_object_name), closest first."""
    esc = html.escape
    first, mine, other = events[0]
    if len(events) == 1:
        subject = f"Close approach: {mine} – {first['distance_km']:.2f} km at {first['tca']:%H:%M} UTC"
    else:
        subject = f"{len(events)} close approaches for your watched satellites"
    rows_html, rows_text = [], []
    for c, m, o in events[:MAX_EVENTS_PER_EMAIL]:
        hot = c["distance_km"] < CRITICAL_KM
        rows_html.append(
            f'<tr><td style="padding:12px 0;border-top:1px solid #23262b">'
            f'<div style="font-size:15px;color:#ededea">{esc(m)} <span style="color:#5d6168">×</span> {esc(o)}</div>'
            f'<div style="font-family:Menlo,monospace;font-size:12px;color:{"#ff5a1f" if hot else "#9a9ea5"};margin-top:4px">'
            f'{c["distance_km"]:.2f} KM · {c["tca"]:%d %b %H:%M} UTC · {c["relative_speed_kms"]:.1f} KM/S</div></td></tr>')
        rows_text.append(f"- {m} x {o}: {c['distance_km']:.2f} km at {c['tca']:%d %b %H:%M} UTC ({c['relative_speed_kms']:.1f} km/s)")
    more = len(events) - MAX_EVENTS_PER_EMAIL
    html_body = f"""<div style="background:#050607;padding:32px 24px;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#ededea">
<div style="max-width:520px;margin:0 auto">
<div style="font-weight:600;letter-spacing:.32em;font-size:12px;margin-bottom:28px">ORBITOS</div>
<div style="font-size:24px;font-weight:500;letter-spacing:-.02em;margin-bottom:8px">{esc(subject)}</div>
<div style="font-size:14px;color:#9a9ea5;line-height:1.6;margin-bottom:18px">Predicted in the next 24 hours for satellites you're watching.</div>
<table style="width:100%;border-collapse:collapse">{''.join(rows_html)}</table>
{f'<div style="font-size:13px;color:#9a9ea5;margin-top:10px">…and {more} more in OrbitOS.</div>' if more > 0 else ''}
<a href="{APP_URL}/app" style="display:block;margin-top:24px;background:#ededea;color:#050607;text-align:center;padding:13px;font-family:Menlo,monospace;font-size:11px;letter-spacing:.14em;text-decoration:none">OPEN ORBITOS</a>
<div style="font-size:12px;color:#5d6168;line-height:1.6;margin-top:24px">Predicted from public orbital data (TLE/SGP4), typically accurate to about 1 km. Use this to decide what to check, not as a collision probability.<br>To stop these emails, open the satellite in OrbitOS and choose Stop watching.</div>
</div></div>"""
    text_body = (f"{subject}\n\nPredicted in the next 24 hours for satellites you're watching:\n\n" + "\n".join(rows_text)
                 + (f"\n...and {more} more." if more > 0 else "")
                 + f"\n\nOpen OrbitOS: {APP_URL}/app\n\nPredicted from public orbital data (TLE/SGP4), typically accurate to about 1 km."
                 + "\nTo stop these emails, open the satellite in OrbitOS and choose Stop watching.\n")
    return subject, html_body, text_body


def send_alerts(found):
    watch = sb("watchlist?alert_email=eq.true&select=user_id,satellite_id,satellite_name,threshold_km,created_at"
               "&order=created_at.asc&limit=20000") or []
    if not watch:
        print("Alerts: nobody is watching any satellites yet")
        return
    try:  # Pro users (profiles.plan = 'pro') can watch more satellites
        pro = {p["user_id"] for p in (sb("profiles?plan=eq.pro&select=user_id&limit=100000") or [])}
    except Exception:
        pro = set()  # profiles table not set up yet: everyone gets the free limit
    per_user = defaultdict(list)
    for w in watch:  # enforce the watch limit here too, oldest first
        if len(per_user[w["user_id"]]) < (PRO_WATCH_LIMIT if w["user_id"] in pro else WATCH_LIMIT):
            per_user[w["user_id"]].append(w)
    by_sat = defaultdict(list)
    for ws in per_user.values():
        for w in ws:
            by_sat[w["satellite_id"]].append(w)

    events = defaultdict(list)
    for c in found:
        for sid, other in ((c["sat1_norad_id"], c["sat2_name"]), (c["sat2_norad_id"], c["sat1_name"])):
            for w in by_sat.get(sid, []):
                if c["distance_km"] <= float(w.get("threshold_km") or THRESHOLD_KM):
                    events[w["user_id"]].append((c, w.get("satellite_name") or str(sid), other))
    if not events:
        print(f"Alerts: {len(per_user)} users watching {len(by_sat)} satellites, no approaches under their thresholds")
        return
    if not RESEND_API_KEY:
        print(f"Alerts: {len(events)} users have approaches to report, but RESEND_API_KEY isn't set, so no emails were sent")
        return

    # Skip encounters we've already emailed about in an earlier run
    keys = sorted({k for u, evs in events.items() for c, _, _ in evs for k in alert_keys(u, c)})
    already = set()
    for i in range(0, len(keys), 100):
        q = ",".join(f'"{k}"' for k in keys[i:i + 100])
        already |= {r["key"] for r in (sb(f"alerts_sent?select=key&key=in.({urllib.parse.quote(q)})") or [])}

    sent = 0
    for user_id, evs in events.items():
        fresh, seen = [], set()
        for c, mine, other in sorted(evs, key=lambda e: e[0]["distance_km"]):
            k = alert_key(user_id, c)
            if any(x in already or x in seen for x in alert_keys(user_id, c)):
                continue
            seen.add(k)
            fresh.append((c, mine, other, k))
        if not fresh:
            continue
        email = get_user_email(user_id)
        if not email:
            continue
        subject, html_body, text_body = build_email([(c, m, o) for c, m, o, _ in fresh])
        if send_email(email, subject, html_body, text_body):
            sent += 1
            sb("alerts_sent", "POST", [{
                "key": k, "user_id": user_id, "sat1_norad_id": c["sat1_norad_id"], "sat2_norad_id": c["sat2_norad_id"],
                "distance_km": c["distance_km"], "tca": c["tca"].isoformat(),
            } for c, _, _, k in fresh], prefer="return=minimal")
    print(f"Alerts: sent {sent} email{'s' if sent != 1 else ''}")


# ── Main ─────────────────────────────────────────────────────────────────────

def main():
    if not SUPABASE_URL or not SUPABASE_KEY:
        sys.exit("SUPABASE_URL and SUPABASE_SERVICE_KEY must be set")
    if SUPABASE_KEY.startswith("sb_publishable_"):
        sys.exit("SUPABASE_SERVICE_KEY is the publishable key. Use the secret key instead "
                 "(Supabase > Settings > API Keys > Secret keys, starts with sb_secret_).")
    t0 = time.time()
    start = datetime.now(timezone.utc).replace(microsecond=0)

    rows = load_catalogue()
    sats, meta = build_satrecs(rows, start)
    newest = build_satrecs.newest
    age_h = max(0.0, (start - newest).total_seconds() / 3600) if newest else None
    print(f"Loaded {len(rows)} element sets (newest is {age_h:.0f} h old), screening {len(sats)} objects "
          f"over {HORIZON_HOURS:g} h at {STEP_S:g} s steps (search radius {SEARCH_R:.0f} km)" if newest else
          f"Loaded {len(rows)} element sets, screening {len(sats)} objects")
    if build_satrecs.stale:
        print(f"Skipped {build_satrecs.stale} element sets older than {MAX_EPOCH_AGE_DAYS:g} days")
    if build_satrecs.bad:
        print(f"Skipped {build_satrecs.bad} element sets that couldn't be read")
    # Refuse to publish results from stale data: fail loudly (GitHub emails you) and keep the last good results
    if age_h is None or age_h > 48 or len(sats) < MIN_OBJECTS:
        sys.exit(f"Satellite data looks stale or missing ({len(sats)} usable objects, newest "
                 f"{'unknown' if age_h is None else f'{age_h:.0f} h'} old). The ingest probably isn't running: "
                 "check the 'Refresh satellite data' step and the INGEST_URL secret. Previous conjunctions were left in place.")

    found = screen(sats, meta, start)
    print(f"Found {len(found)} approaches under {THRESHOLD_KM:g} km in {time.time() - t0:.0f} s")

    run_at = start.isoformat()
    records = [{
        "sat1_norad_id": c["sat1_norad_id"], "sat1_name": c["sat1_name"],
        "sat2_norad_id": c["sat2_norad_id"], "sat2_name": c["sat2_name"],
        "distance_km": c["distance_km"],
        "severity": "CRITICAL" if c["distance_km"] < CRITICAL_KM else "WARNING",
        "tca_estimate": c["tca"].isoformat(),
        "detected_at": run_at,
        "is_active": True,
    } for c in found]

    for i in range(0, len(records), 500):
        sb("conjunctions", "POST", records[i:i + 500], prefer="return=minimal")
    # Retire the previous run only after the new results are in
    sb(f"conjunctions?is_active=eq.true&detected_at=lt.{urllib.parse.quote(run_at)}", "PATCH",
       {"is_active": False, "resolved_at": datetime.now(timezone.utc).isoformat()}, prefer="return=minimal")

    for c in found[:10]:
        print(f"  {c['distance_km']:7.3f} km  {c['tca']:%Y-%m-%d %H:%M} UTC  {c['sat1_name']} × {c['sat2_name']}  ({c['relative_speed_kms']:.2f} km/s)")

    # Alerts are best-effort: a problem here shouldn't fail the screening run
    try:
        send_alerts(found)
    except urllib.error.HTTPError as e:
        detail = e.read()[:200]
        hint = " (run the alerts SQL in Supabase to create the alerts_sent table)" if b"alerts_sent" in detail else ""
        print(f"Alerts failed: HTTP {e.code} {detail!r}{hint}")
    except Exception as e:
        print(f"Alerts failed: {e}")
    print(f"Done in {time.time() - t0:.0f} s")


if __name__ == "__main__":
    main()
