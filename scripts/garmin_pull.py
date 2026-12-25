"""Pull recent Garmin Connect activities into Supabase.

Uses the Garmin Connect Personal API (https://developer.garmin.com/gc-developer-program/personal/):
  1. POST the personal API key to the token endpoint to get an access token.
  2. GET /activitylist-service/activities/search/activities for a date range.
  3. Upsert each activity into the Supabase `activities` table.

Environment variables (set as GitHub Actions secrets):
  GARMIN_API_KEY        personal API key from Garmin Connect settings
  SUPABASE_URL          e.g. https://abcd1234.supabase.co
  SUPABASE_SERVICE_KEY  the project's service_role key (server-side only, never in the website)
  OWNER_ID              your Supabase user id (Authentication > Users)

Usage:
  python scripts/garmin_pull.py              # last 14 days
  python scripts/garmin_pull.py --days 365   # backfill a year

This script calls only Garmin and Supabase. It makes no CBBD API calls.
"""

import argparse
import datetime as dt
import json
import os
import re
import sys
import time

import requests

GARMIN_BASE = "https://personal.connectapi.garmin.com"
TOKEN_URL = GARMIN_BASE + "/personalapitoken-service/personal-api/personal-api-key/token"
SEARCH_URL = GARMIN_BASE + "/activitylist-service/activities/search/activities"
PAGE_SIZE = 99  # API default and documented page size
RETRY_STATUSES = {429, 500, 502, 503, 504}
RETRY_WAITS = (10, 30, 60, 90)  # seconds between attempts


def env(name: str) -> str:
    value = os.environ.get(name, "").strip()
    if not value:
        sys.exit(f"Missing environment variable {name}. See README.md > Setup.")
    return value


def garmin_request(method: str, url: str, what: str, **kwargs) -> requests.Response:
    """Call Garmin, retrying temporary failures (timeouts, dropped connections, 429s, 5xx)."""
    for wait in (*RETRY_WAITS, None):
        try:
            resp = requests.request(method, url, **kwargs)
        except (requests.ConnectionError, requests.Timeout) as exc:
            problem = type(exc).__name__
        else:
            if resp.status_code == 200:
                return resp
            problem = f"HTTP {resp.status_code}"
            if resp.status_code not in RETRY_STATUSES:
                sys.exit(f"{what} failed: {problem} {resp.text[:300]}")
        if wait is None:
            sys.exit(
                f"{what} failed: {problem} after {len(RETRY_WAITS) + 1} attempts. "
                "Garmin looks temporarily unavailable; try again later."
            )
        print(f"{what}: {problem}, retrying in {wait}s", flush=True)
        time.sleep(wait)


def get_access_token(api_key: str) -> str:
    resp = garmin_request(
        "POST", TOKEN_URL, "Garmin token exchange",
        headers={"Authorization": f"ApiKey {api_key}"}, timeout=30,
    )
    try:
        data = resp.json()
    except ValueError:
        token = resp.text.strip()
        if token:
            return token
        sys.exit("Garmin token exchange returned an empty response.")
    # The response shape isn't documented; accept the common spellings.
    for key in ("access_token", "accessToken", "token"):
        if isinstance(data, dict) and data.get(key):
            return data[key]
    sys.exit(f"Could not find an access token in Garmin's response keys: {list(data)[:10]}")


def fetch_activities(token: str, start: dt.date, end: dt.date) -> list:
    headers = {"Authorization": f"Bearer {token}", "Accept": "application/json"}
    out, offset = [], 0
    while True:
        params = {
            "start": offset,
            "limit": PAGE_SIZE,
            "startDate": start.isoformat(),
            "endDate": end.isoformat(),
            "sortOrder": "asc",
        }
        resp = garmin_request(
            "GET", SEARCH_URL, "Garmin activity search",
            headers=headers, params=params, timeout=60,
        )
        page = resp.json() or []
        out.extend(page)
        if len(page) < PAGE_SIZE:
            return out
        offset += PAGE_SIZE


def to_row(a: dict, owner: str) -> dict:
    zones = [a.get(f"hrTimeInZone_{i}") for i in range(1, 6)]
    return {
        "garmin_id": a["activityId"],
        "owner": owner,
        "name": a.get("activityName"),
        "type_key": (a.get("activityType") or {}).get("typeKey"),
        "start_local": a.get("startTimeLocal"),
        "start_gmt": (a["startTimeGMT"] + "Z") if a.get("startTimeGMT") else None,
        "duration_s": a.get("duration"),
        "moving_s": a.get("movingDuration"),
        "distance_m": a.get("distance"),
        "elevation_gain_m": a.get("elevationGain"),
        "avg_speed_mps": a.get("averageSpeed"),
        "avg_hr": a.get("averageHR"),
        "max_hr": a.get("maxHR"),
        "calories": a.get("calories"),
        "training_load": a.get("activityTrainingLoad"),
        "aerobic_te": a.get("aerobicTrainingEffect"),
        "anaerobic_te": a.get("anaerobicTrainingEffect"),
        "avg_cadence": a.get("averageRunningCadenceInStepsPerMinute"),
        "hr_zone_s": zones if any(z is not None for z in zones) else None,
        "total_sets": a.get("totalSets"),
        "total_reps": a.get("totalReps"),
        "raw": a,
        "pulled_at": dt.datetime.now(dt.timezone.utc).isoformat(),
    }


def normalize_supabase_url(url: str) -> str:
    """Accept common copy-paste variants and return https://<ref>.supabase.co"""
    url = url.strip().rstrip("/")
    m = re.search(r"supabase\.com/dashboard/project/([a-z0-9]+)", url)
    if m:  # a dashboard link was pasted instead of the API URL
        return f"https://{m.group(1)}.supabase.co"
    url = re.sub(r"/(rest|auth)/v1.*$", "", url)
    if url.startswith("http://"):
        url = "https://" + url[len("http://"):]
    if not url.startswith("https://"):
        url = "https://" + url
    return url


def upsert(rows: list, url: str, service_key: str) -> None:
    if not rows:
        return
    base = normalize_supabase_url(url)
    host = base.split("//", 1)[1]
    if not host.endswith(".supabase.co"):
        print(f"Warning: SUPABASE_URL host is {host!r}; expected something like abcd1234.supabase.co")
    endpoint = base + "/rest/v1/activities?on_conflict=garmin_id"
    headers = {
        "apikey": service_key,
        "Content-Type": "application/json",
        "Prefer": "resolution=merge-duplicates,return=minimal",
    }
    # Legacy service_role keys are JWTs and also go in the Authorization header;
    # newer sb_secret_... keys go in the apikey header only.
    if service_key.startswith("eyJ"):
        headers["Authorization"] = f"Bearer {service_key}"
    for i in range(0, len(rows), 200):
        chunk = rows[i:i + 200]
        resp = requests.post(endpoint, headers=headers, data=json.dumps(chunk, default=str), timeout=60)
        if resp.status_code not in (200, 201, 204):
            sys.exit(f"Supabase upsert to {host} failed: HTTP {resp.status_code} {resp.text[:300]}")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--days", type=int, default=14, help="how many days back to pull")
    args = parser.parse_args()

    api_key = env("GARMIN_API_KEY")
    sb_url = env("SUPABASE_URL")
    sb_key = env("SUPABASE_SERVICE_KEY")
    owner = env("OWNER_ID")

    end = dt.date.today() + dt.timedelta(days=1)
    start = end - dt.timedelta(days=args.days + 1)

    token = get_access_token(api_key)
    activities = fetch_activities(token, start, end)
    rows = [to_row(a, owner) for a in activities if a.get("activityId") is not None]
    upsert(rows, sb_url, sb_key)

    kinds = {}
    for r in rows:
        kinds[r["type_key"]] = kinds.get(r["type_key"], 0) + 1
    print(f"Pulled {len(rows)} activities from {start} to {end}: {kinds}")


if __name__ == "__main__":
    main()
