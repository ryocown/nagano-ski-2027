#!/usr/bin/env python3
"""Precompute driving routes from all lodging facilities to all ski resorts using public OSRM.

Reads:
  data/facilities.json
  data/pois.json

Writes:
  data/routes.json

Uses polite pacing (0.2s between calls), retries on HTTP 429/5xx, and falls back to
Haversine * 1.4 only if OSRM is unreachable (clearly marked with "fallback": true).
"""

from __future__ import annotations

import json
import math
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
OSRM_BASE = "https://router.project-osrm.org/route/v1/driving"
USER_AGENT = "nagano-ski-2027-static-map/1.0 (+https://github.com/ryocown/nagano-ski-2027)"


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlam = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlam / 2) ** 2
    return r * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def compute_winter_min(base_min: int) -> int:
    if base_min < 25:
        return max(1, round(base_min * 1.25))
    return round(base_min * 1.25) + 15


def thin_coords(coords: list[list[float]], max_points: int = 85) -> list[list[float]]:
    if len(coords) <= max_points:
        return [[round(lat, 5), round(lon, 5)] for lat, lon in coords]
    step = (len(coords) - 1) / (max_points - 1)
    out = []
    for i in range(max_points):
        idx = round(i * step)
        lat, lon = coords[idx]
        out.append([round(lat, 5), round(lon, 5)])
    return out


def fetch_osrm(lat1: float, lon1: float, lat2: float, lon2: float, retries: int = 3) -> dict | None:
    url = f"{OSRM_BASE}/{lon1},{lat1};{lon2},{lat2}?overview=simplified&geometries=geojson"
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    for attempt in range(retries):
        try:
            with urllib.request.urlopen(req, timeout=18) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            if data.get("code") == "Ok" and data.get("routes"):
                return data["routes"][0]
            return None
        except urllib.error.HTTPError as exc:
            if exc.code in (429, 500, 502, 503, 504) and attempt < retries - 1:
                wait = 1.5 * (attempt + 1)
                print(f"  HTTP {exc.code}, backing off {wait:.1f}s...", flush=True)
                time.sleep(wait)
                continue
            print(f"  HTTP error {exc.code}: {exc}", flush=True)
            return None
        except Exception as exc:
            if attempt < retries - 1:
                time.sleep(1.2 * (attempt + 1))
                continue
            print(f"  Error: {exc}", flush=True)
            return None
    return None


def main() -> int:
    fac_path = DATA_DIR / "facilities.json"
    poi_path = DATA_DIR / "pois.json"
    out_path = DATA_DIR / "routes.json"

    facilities = json.loads(fac_path.read_text(encoding="utf-8"))
    if isinstance(facilities, dict):
        facilities = facilities["facilities"]
    pois = json.loads(poi_path.read_text(encoding="utf-8"))
    resorts = pois["resorts"]

    total = len(facilities) * len(resorts)
    print(f"Fetching {total} routes ({len(facilities)} facilities x {len(resorts)} resorts)...")

    routes = []
    fallbacks = 0
    done = 0

    for fac in facilities:
        for res in resorts:
            done += 1
            route = fetch_osrm(fac["lat"], fac["lng"], res["lat"], res["lng"])
            if route:
                dist_km = round(route["distance"] / 1000.0, 1)
                base_min = max(1, round(route["duration"] / 60.0))
                # OSRM GeoJSON returns [lon, lat]; convert to [lat, lon] for Leaflet.
                raw_coords = [[pt[1], pt[0]] for pt in route["geometry"]["coordinates"]]
                coords = thin_coords(raw_coords, max_points=80)
                fallback = False
            else:
                fallbacks += 1
                dist_km = round(haversine_km(fac["lat"], fac["lng"], res["lat"], res["lng"]) * 1.4, 1)
                base_min = max(2, round(dist_km / 42.0 * 60.0))
                coords = [
                    [round(fac["lat"], 5), round(fac["lng"], 5)],
                    [round(res["lat"], 5), round(res["lng"], 5)],
                ]
                fallback = True

            winter_min = compute_winter_min(base_min)
            routes.append(
                {
                    "facility_id": fac["id"],
                    "resort_id": res["id"],
                    "distance_km": dist_km,
                    "base_min": base_min,
                    "winter_min": winter_min,
                    "fallback": fallback,
                    "coords": coords,
                }
            )
            tag = "FALLBACK" if fallback else "osrm"
            if done % 10 == 0 or done == total or fallback:
                print(
                    f"  [{done:>3}/{total}] {fac['id']} -> {res['id']}: "
                    f"{dist_km}km, dry {base_min}m, winter {winter_min}m ({tag})",
                    flush=True,
                )
            time.sleep(0.2)

    payload = {
        "generated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "pair_count": len(routes),
        "fallback_count": fallbacks,
        "winter_formula": "round(base_min * 1.25) + 15 if base_min >= 25 else round(base_min * 1.25)",
        "routes": routes,
    }
    out_path.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    size_kb = out_path.stat().st_size / 1024
    print(f"Wrote {out_path} ({len(routes)} pairs, {fallbacks} fallbacks, {size_kb:.1f} KB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
