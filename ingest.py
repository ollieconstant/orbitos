"""
OrbitOS satellite data refresh, run from GitHub Actions before screening.

Downloads CelesTrak GP data in CSV (OMM) form, turns each row into TLE lines (Alpha-5 for
catalogue numbers 100000+), and stores them in Supabase: satellites, tle_records (current),
tle_history. Older tle_records are retired only after the new ones are stored.

This replaces calling /api/ingest on Cloudflare: CelesTrak often refuses or times out
(HTTP 403 / 522) for requests coming from Cloudflare's shared servers.
CelesTrak's usage policy: download once per update (every 2 hours at most) and stop at the
first error, both of which this script follows.
"""

import csv
import io
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone

CELESTRAK = "https://celestrak.org/NORAD/elements/gp.php"
GROUPS = [("stations", "stations"), ("gps-ops", "nav"), ("weather", "weather"), ("science", "science"), ("active", None)]
NAME_RULES = [
    (r"^STARLINK", "starlink"),
    (r"^(NAVSTAR|GPS |GLONASS|COSMOS 2[45]\d\d|GSAT0|GALILEO|BEIDOU|QZS|IRNSS)", "nav"),
    (r"^(ONEWEB|IRIDIUM|ORBCOMM|GLOBALSTAR|INTELSAT|SES|EUTELSAT|ASTRA|INMARSAT|VIASAT|TELESAT|KUIPER|O3B|AMAZONAS|HISPASAT|ECHOSTAR|SIRIUS|TDRS)", "comms"),
    (r"^(NOAA|GOES|METEOSAT|METOP|FENGYUN|HIMAWARI|DMSP|JPSS|SUOMI)", "weather"),
    (r"^(ISS|CSS|TIANHE|WENTIAN|MENGTIAN|TIANGONG)", "stations"),
    (r"(DEB|R/B)", "debris"),
]
REQUIRED = ["OBJECT_NAME", "NORAD_CAT_ID", "EPOCH", "MEAN_MOTION", "ECCENTRICITY", "INCLINATION",
            "RA_OF_ASC_NODE", "ARG_OF_PERICENTER", "MEAN_ANOMALY", "BSTAR", "MEAN_MOTION_DOT"]
BATCH = 1000


def _clean_url(u):
    u = u.strip().strip('"').strip("'").strip().rstrip("/")
    if u.endswith("/rest/v1"):
        u = u[: -len("/rest/v1")]
    m = re.search(r"supabase\.com/dashboard/project/([a-z0-9]+)", u)
    if m:
        u = f"https://{m.group(1)}.supabase.co"
    if u and not u.startswith(("http://", "https://")):
        u = "https://" + u
    return u


SUPABASE_URL = _clean_url(os.environ.get("SUPABASE_URL", ""))
SUPABASE_KEY = os.environ.get("SUPABASE_SERVICE_KEY", "").strip().strip('"').strip("'").strip()


def categorise(name):
    for pattern, cat in NAME_RULES:
        if re.search(pattern, name):
            return cat
    return "unknown"


# ── OMM (CSV row) → TLE lines ────────────────────────────────────────────────

ALPHA5 = "ABCDEFGHJKLMNPQRSTUVWXYZ"  # I and O are skipped


def satnum(n):
    if n < 100000:
        return f"{n:05d}"
    lead = n // 10000
    if lead - 10 >= len(ALPHA5):
        raise ValueError(f"catalogue number {n} is beyond Alpha-5")
    return ALPHA5[lead - 10] + f"{n % 10000:04d}"


def exp_field(v):
    """TLE assumed-decimal exponent field, e.g. -0.000011606 -> '-11606-4'."""
    if not v:
        return " 00000-0"
    import math
    e = math.floor(math.log10(abs(v))) + 1
    m = round(abs(v) / 10 ** e * 1e5)
    if m >= 100000:
        m = round(m / 10)
        e += 1
    return ("-" if v < 0 else " ") + f"{m:05d}" + ("-" if e < 0 else "+") + str(min(abs(e), 9))


def ndot_field(v):
    return ("-" if v < 0 else " ") + f"{abs(v):.8f}"[1:]


def checksum(line):
    return str(sum(int(c) if c.isdigit() else (1 if c == "-" else 0) for c in line) % 10)


def omm_to_tle(o):
    n = int(o["NORAD_CAT_ID"])
    sid = satnum(n)
    m = re.match(r"^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)", o["EPOCH"])
    if not m:
        raise ValueError(f"bad EPOCH {o['EPOCH']!r}")
    year = int(m.group(1))
    day = (datetime(year, int(m.group(2)), int(m.group(3))) - datetime(year, 1, 1)).days + 1
    doy = day + (int(m.group(4)) * 3600 + int(m.group(5)) * 60 + float(m.group(6))) / 86400
    epoch = f"{year % 100:02d}{doy:012.8f}"
    im = re.match(r"^(\d{4})-(\d{3})([A-Z]{0,3})$", (o.get("OBJECT_ID") or "").strip())
    intl = (im.group(1)[2:] + im.group(2) + im.group(3) if im else "").ljust(8)
    elset = f"{(int(o.get('ELEMENT_SET_NO') or 999)) % 10000:4d}"
    cls = ((o.get("CLASSIFICATION_TYPE") or "U").strip() or "U")[0]
    f = lambda k: float(o.get(k) or 0)
    l1 = f"1 {sid}{cls} {intl} {epoch} {ndot_field(f('MEAN_MOTION_DOT'))} {exp_field(f('MEAN_MOTION_DDOT'))} {exp_field(f('BSTAR'))} 0 {elset}"
    ecc = f"{round(f('ECCENTRICITY') * 1e7):07d}"[-7:]
    rev = f"{int(float(o.get('REV_AT_EPOCH') or 0)) % 100000:5d}"
    l2 = (f"2 {sid} {f('INCLINATION'):8.4f} {f('RA_OF_ASC_NODE'):8.4f} {ecc} "
          f"{f('ARG_OF_PERICENTER'):8.4f} {f('MEAN_ANOMALY'):8.4f} {f('MEAN_MOTION'):11.8f}{rev}")
    if len(l1) != 68 or len(l2) != 68:
        raise ValueError(f"bad TLE length for {n}")
    return n, l1 + checksum(l1), l2 + checksum(l2)


def tle_epoch_iso(tle1):
    yy, doy = int(tle1[18:20]), float(tle1[20:32])
    year = 1900 + yy if yy >= 57 else 2000 + yy
    return datetime.fromtimestamp(datetime(year, 1, 1, tzinfo=timezone.utc).timestamp() + (doy - 1) * 86400, timezone.utc).isoformat()


# ── HTTP helpers ─────────────────────────────────────────────────────────────

def fetch_group(group):
    req = urllib.request.Request(f"{CELESTRAK}?GROUP={urllib.parse.quote(group)}&FORMAT=csv",
                                 headers={"User-Agent": "OrbitOS/1.0 (+https://orbitos-8n5.pages.dev)"})
    try:
        with urllib.request.urlopen(req, timeout=90) as res:
            text = res.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"CelesTrak HTTP {e.code}: {e.read()[:140].decode('utf-8', 'replace').strip()}")
    rows = list(csv.DictReader(io.StringIO(text)))
    if not rows or "NORAD_CAT_ID" not in rows[0]:
        raise RuntimeError(f"CelesTrak: {text[:120].strip() or 'empty response'}")
    missing = [k for k in REQUIRED if k not in rows[0]]
    if missing:
        raise RuntimeError(f"CelesTrak CSV is missing columns: {', '.join(missing)}")
    out, bad = [], 0
    for r in rows:
        try:
            n, l1, l2 = omm_to_tle(r)
            out.append({"norad_id": n, "name": (r.get("OBJECT_NAME") or str(n)).strip(), "tle1": l1, "tle2": l2})
        except Exception:
            bad += 1
    if bad:
        print(f"  {group}: skipped {bad} malformed rows")
    return out


def sb(path, method="GET", body=None, prefer="return=minimal"):
    headers = {"apikey": SUPABASE_KEY, "Content-Type": "application/json", "Prefer": prefer}
    if SUPABASE_KEY.startswith("eyJ"):
        headers["Authorization"] = f"Bearer {SUPABASE_KEY}"
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(f"{SUPABASE_URL}/rest/v1/{path}", data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=120) as res:
            raw = res.read()
            return json.loads(raw) if raw and "return=representation" in prefer else None
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"{method} {path.split('?')[0]} -> {e.code} {e.read()[:200].decode('utf-8', 'replace')}")


# ── Main ─────────────────────────────────────────────────────────────────────

def main():
    if not SUPABASE_URL or not SUPABASE_KEY:
        sys.exit("SUPABASE_URL and SUPABASE_SERVICE_KEY must be set")
    t0 = time.time()
    run_at = datetime.now(timezone.utc).isoformat()
    by_id, groups, errors = {}, {}, []

    for key, cat in GROUPS:
        try:
            rows = fetch_group(key)
        except Exception as e:
            groups[key] = 0
            errors.append(f"{key}: {e}")
            rest = [k for k, _ in GROUPS[GROUPS.index((key, cat)) + 1:]]
            if rest:
                errors.append(f"stopped early; skipped {', '.join(rest)}")
            break  # CelesTrak asks automated clients to stop at the first error
        added = 0
        for r in rows:
            if r["norad_id"] not in by_id:
                by_id[r["norad_id"]] = {**r, "category": cat or categorise(r["name"])}
                added += 1
        groups[key] = added
        print(f"  {key}: {added} objects")

    all_rows = list(by_id.values())
    stored = 0
    if all_rows:
        try:
            for i in range(0, len(all_rows), BATCH):
                batch = all_rows[i:i + BATCH]
                saved = sb("satellites?on_conflict=norad_id&select=id,norad_id", "POST",
                           [{"norad_id": r["norad_id"], "name": r["name"], "category": r["category"],
                             "is_active": True, "updated_at": run_at} for r in batch],
                           prefer="resolution=merge-duplicates,return=representation") or []
                ids = {s["norad_id"]: s["id"] for s in saved}
                recs = [{"satellite_id": ids.get(r["norad_id"]), "norad_id": r["norad_id"], "name": r["name"],
                         "tle1": r["tle1"], "tle2": r["tle2"], "epoch": tle_epoch_iso(r["tle1"]),
                         "source": "celestrak", "is_current": True, "ingested_at": run_at} for r in batch]
                sb("tle_records", "POST", recs)
                sb("tle_history", "POST", [{k: v for k, v in x.items() if k not in ("is_current", "satellite_id")} for x in recs])
                stored += len(batch)
            older = f"is_current=eq.true&ingested_at=lt.{urllib.parse.quote(run_at)}"
            if groups.get("active", 0) > 0:
                sb(f"tle_records?{older}", "PATCH", {"is_current": False})
            else:  # partial run: only retire what we refreshed, never wipe the rest
                ids = [r["norad_id"] for r in all_rows]
                for i in range(0, len(ids), 500):
                    sb(f"tle_records?{older}&norad_id=in.({','.join(map(str, ids[i:i + 500]))})", "PATCH", {"is_current": False})
        except Exception as e:
            errors.append(f"store: {e}")

    status = "failed" if stored == 0 else ("partial" if errors else "success")
    duration = int((time.time() - t0) * 1000)
    try:
        sb("ingest_logs", "POST", {"status": status, "source": "celestrak", "satellites_fetched": len(all_rows),
                                   "satellites_updated": stored, "errors": errors, "duration_ms": duration,
                                   "started_at": run_at, "completed_at": datetime.now(timezone.utc).isoformat()})
    except Exception:
        pass
    print(json.dumps({"status": status, "fetched": len(all_rows), "stored": stored, "groups": groups, "errors": errors}))
    if status == "failed":
        sys.exit(1)


if __name__ == "__main__":
    main()
