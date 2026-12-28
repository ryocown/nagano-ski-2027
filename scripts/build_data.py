#!/usr/bin/env python3
"""Merge verified scratch JSONs with Booking.com Jan 7-11, 2027 metadata into data/.

Reads:
  <SCRATCH_DIR>/facilities_geo_pics.json
  <SCRATCH_DIR>/pois_verified.json

Writes:
  data/facilities.json
  data/pois.json
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"

# Keyed by Booking.com URL slug (part between /hotel/jp/ and .ja.html)
FACILITY_META = [
    {
        "id": "metropolitan-nagano",
        "slug": "metropolitan-nagano-nagano",
        "name": "Hotel Metropolitan Nagano",
        "name_jp": "ホテルメトロポリタン長野",
        "area": "nagano",
        "area_label": "Nagano Stn",
        "rating": 8.8,
        "room_summary": "1 triple room (30m²) · 150m to Nagano Stn",
        "total_jpy": 166320,
        "split_jpy": 83160,
        "alt_option": "2 rooms: ¥288,720 total (¥144,360 ea)",
        "free_cancel": True,
        "fits_4_plus": False,
        "no_height_limit": False,
        "height_warning": "2.3m H limit",
        "parking": "¥1,000/night · Underground garage (2.3m height limit)",
        "features": "Direct station access, spacious 30m² triple, reliable flagship hotel.",
        "booking_url": "https://www.booking.com/hotel/jp/metropolitan-nagano-nagano.ja.html",
    },
    {
        "id": "nagano-tokyu-rei",
        "slug": "nagano-tokyu-rei",
        "name": "Nagano Tokyu REI Hotel",
        "name_jp": "長野東急REIホテル",
        "area": "nagano",
        "area_label": "Nagano Stn",
        "rating": 8.4,
        "room_summary": "1 triple room (24m²) · 150m to Nagano Stn",
        "total_jpy": 136203,
        "split_jpy": 68102,
        "alt_option": "2 rooms: ¥159,386 total (¥79,693 ea)",
        "free_cancel": True,
        "fits_4_plus": False,
        "no_height_limit": False,
        "height_warning": "2.1m H limit",
        "parking": "¥1,100/night · Tokyu #1 garage (2.1m height limit — check roof boxes)",
        "features": "Lowest total price at Nagano Station; 150m walk to Zenkoji-guchi dining.",
        "booking_url": "https://www.booking.com/hotel/jp/nagano-tokyu-rei.ja.html",
    },
    {
        "id": "jal-city-nagano",
        "slug": "jal-city-nagano",
        "name": "Hotel JAL City Nagano",
        "name_jp": "ホテルJALシティ長野",
        "area": "nagano",
        "area_label": "Nagano Stn",
        "rating": 8.5,
        "room_summary": "2 non-smoking rooms · 600m to Nagano Stn",
        "total_jpy": 180036,
        "split_jpy": 90018,
        "alt_option": None,
        "free_cancel": True,
        "fits_4_plus": False,
        "no_height_limit": True,
        "height_warning": None,
        "parking": "¥1,000/night · Flat outdoor lot (no strict height limit)",
        "features": "Easy SUV/van/roof-box parking, 2 separate rooms for 3 adults.",
        "booking_url": "https://www.booking.com/hotel/jp/jal-city-nagano.ja.html",
    },
    {
        "id": "chisun-grand-nagano",
        "slug": "chisun-grand-nagano",
        "name": "Chisun Grand Nagano",
        "name_jp": "チサン グランド 長野",
        "area": "nagano",
        "area_label": "Nagano Stn",
        "rating": 8.8,
        "room_summary": "2 non-smoking rooms · 450m to Nagano Stn",
        "total_jpy": 195216,
        "split_jpy": 97608,
        "alt_option": None,
        "free_cancel": True,
        "fits_4_plus": False,
        "no_height_limit": True,
        "height_warning": None,
        "parking": "¥1,000–1,200/night · On-site flat lot (~50 cars, NO height limit)",
        "features": "12F breakfast, strong rating (8.8), worry-free flat lot right on site.",
        "booking_url": "https://www.booking.com/hotel/jp/chisun-grand-nagano.ja.html",
    },
    {
        "id": "dormy-inn-nagano",
        "slug": "dormy-inn-nagano",
        "name": "Dormy Inn Nagano",
        "name_jp": "ドーミーイン長野",
        "area": "nagano",
        "area_label": "Nagano Stn",
        "rating": 8.6,
        "room_summary": "2 non-smoking rooms · 250m to Nagano Stn",
        "total_jpy": 231912,
        "split_jpy": 115956,
        "alt_option": None,
        "free_cancel": True,
        "fits_4_plus": False,
        "no_height_limit": False,
        "height_warning": "Partner lot",
        "parking": "Tokyu partner lot (Fri–Sun busy — confirm height limit & space)",
        "features": "Natural onsen bath, sauna, free late-night Yonaki Soba, breakfast included.",
        "cancel_detail": "Free cancellation until Jan 6, 2027 (verify on Booking.com)",
        "booking_url": "https://www.booking.com/hotel/jp/dormy-inn-nagano.ja.html",
    },
    {
        "id": "hotel-kokusai-21",
        "slug": "hotel-kokusai21",
        "name": "Hotel Kokusai 21",
        "name_jp": "長野 ホテル国際21",
        "area": "nagano",
        "area_label": "Nagano Stn",
        "rating": 8.3,
        "room_summary": "1 triple room · Free 8-min station shuttle",
        "total_jpy": 164100,
        "split_jpy": 82050,
        "alt_option": "2 rooms: ¥170,900 total (¥85,450 ea)",
        "free_cancel": True,
        "fits_4_plus": False,
        "no_height_limit": True,
        "height_warning": None,
        "parking": "¥1,000/stay · Open-air lot (no height limit)",
        "features": "Free 8-min shuttle to Nagano Stn, onsen shuttle ticket, cheap flat parking.",
        "booking_url": "https://www.booking.com/hotel/jp/hotel-kokusai21.ja.html",
    },
    {
        "id": "five-peaks-ryuoo",
        "slug": "autive-house-ryuo",
        "name": "Five Peaks Ryuoo",
        "name_jp": "Five Peaks Ryuoo",
        "area": "shiga",
        "area_label": "Shiga / Ryuoo",
        "rating": 9.5,
        "room_summary": "3BR apartment (86m²) · 4 singles + 2 futons",
        "total_jpy": 162000,
        "split_jpy": 81000,
        "alt_option": None,
        "free_cancel": True,
        "fits_4_plus": True,
        "no_height_limit": True,
        "height_warning": None,
        "parking": "Free private on-site parking",
        "features": "Fits 4+ comfortably (3 bedrooms, 86m²), kitchen, washer, 9.5 guest score.",
        "booking_url": "https://www.booking.com/hotel/jp/autive-house-ryuo.ja.html",
    },
    {
        "id": "inaka-lodge",
        "slug": "inaka-lodge",
        "name": "Inaka Lodge",
        "name_jp": "Inaka Lodge - Countryside Stay",
        "area": "shiga",
        "area_label": "Shiga / Ryuoo",
        "rating": 9.3,
        "room_summary": "Boutique lodge · Yamanouchi / Kita-Shiga",
        "total_jpy": 169200,
        "split_jpy": 84600,
        "alt_option": None,
        "free_cancel": True,
        "fits_4_plus": False,
        "no_height_limit": True,
        "height_warning": None,
        "parking": "Free parking (notify property in advance)",
        "features": "Cedar ofuro soaking bath + dedicated ski wax room, peaceful village base.",
        "booking_url": "https://www.booking.com/hotel/jp/inaka-lodge.ja.html",
    },
    {
        "id": "t-hotel-ryuoo",
        "slug": "t-hotellong-wang",
        "name": "T Hotel Ryuoo",
        "name_jp": "T Hotel 竜王",
        "area": "shiga",
        "area_label": "Shiga / Ryuoo",
        "rating": 8.5,
        "room_summary": "True ski-in/out · Ryuoo Ski Park base",
        "total_jpy": 194931,
        "split_jpy": 97466,
        "alt_option": None,
        "free_cancel": True,
        "fits_4_plus": False,
        "no_height_limit": True,
        "height_warning": None,
        "parking": "Free outdoor lot (snowcat shuttle to slopes)",
        "features": "True ski-in/out at Ryuoo base with snowcat shuttle access.",
        "booking_url": "https://www.booking.com/hotel/jp/t-hotellong-wang.ja.html",
    },
    {
        "id": "shiga-ishinoyu",
        "slug": "zhi-he-shi-notang-hoteru",
        "name": "Shiga Ishinoyu Hotel",
        "name_jp": "志賀 石の湯ホテル",
        "area": "shiga",
        "area_label": "Shiga / Ryuoo",
        "rating": 9.0,
        "room_summary": "On-mountain hotel · Shiga Kogen",
        "total_jpy": 241500,
        "split_jpy": 120750,
        "alt_option": None,
        "free_cancel": False,
        "fits_4_plus": False,
        "no_height_limit": False,
        "height_warning": None,
        "parking": "On-mountain lot (4WD + studless + fill gas in Yamanouchi)",
        "features": "High-elevation Shiga Kogen base for first tracks and strongest snowpack.",
        "booking_url": "https://www.booking.com/hotel/jp/zhi-he-shi-notang-hoteru.ja.html",
    },
    {
        "id": "togoro-nozawa",
        "slug": "tougorou",
        "name": "Togoro",
        "name_jp": "Togoro",
        "area": "nozawa",
        "area_label": "Nozawa",
        "rating": 9.6,
        "room_summary": "Village lodge · Nozawa Onsen",
        "total_jpy": 208080,
        "split_jpy": 104040,
        "alt_option": None,
        "free_cancel": False,
        "fits_4_plus": False,
        "no_height_limit": False,
        "height_warning": None,
        "parking": "Confirm village winter parking / shuttle directly with property",
        "features": "Top-rated Nozawa Onsen stay (9.6) near public sotoyu baths & dining.",
        "booking_url": "https://www.booking.com/hotel/jp/tougorou.ja.html",
    },
    {
        "id": "masuya-ryokan",
        "slug": "masuya-ryokan",
        "name": "Masuya Ryokan",
        "name_jp": "ますや旅館",
        "area": "nozawa",
        "area_label": "Nozawa",
        "rating": 9.2,
        "room_summary": "Traditional ryokan · Nozawa Onsen",
        "total_jpy": 232800,
        "split_jpy": 116400,
        "alt_option": None,
        "free_cancel": True,
        "fits_4_plus": False,
        "no_height_limit": False,
        "height_warning": None,
        "parking": "Confirm village winter parking directly with ryokan",
        "features": "Classic Japanese ryokan steps from Nozawa Onsen Oyu bath strip.",
        "booking_url": "https://www.booking.com/hotel/jp/masuya-ryokan.ja.html",
    },
    {
        "id": "hakuba-alpine",
        "slug": "hakuba-alpine",
        "name": "Hakuba Alpine Hotel",
        "name_jp": "白馬アルパインホテル",
        "area": "hakuba",
        "area_label": "Hakuba",
        "rating": 9.2,
        "room_summary": "Mountain hotel · Hakuba Valley",
        "total_jpy": 178200,
        "split_jpy": 89100,
        "alt_option": None,
        "free_cancel": True,
        "fits_4_plus": False,
        "no_height_limit": False,
        "height_warning": None,
        "parking": "Confirm winter lot availability with hotel",
        "features": "Strong value in Hakuba Valley with 9.2 rating and free cancellation.",
        "booking_url": "https://www.booking.com/hotel/jp/hakuba-alpine.ja.html",
    },
    {
        "id": "hakuba-snow-fox",
        "slug": "hakuba-snow-fox",
        "name": "Hakuba Snow Fox",
        "name_jp": "Hakuba Snow Fox",
        "area": "hakuba",
        "area_label": "Hakuba",
        "rating": 9.4,
        "room_summary": "Boutique lodge · Hakuba Valley",
        "total_jpy": 192000,
        "split_jpy": 96000,
        "alt_option": None,
        "free_cancel": False,
        "fits_4_plus": False,
        "no_height_limit": False,
        "height_warning": None,
        "parking": "Confirm parking directly with property",
        "features": "9.4-rated boutique stay close to Hakuba lifts & dining.",
        "booking_url": "https://www.booking.com/hotel/jp/hakuba-snow-fox.ja.html",
    },
    {
        "id": "sejour-mint-hakuba",
        "slug": "sejour-mint",
        "name": "Hotel Sejour Mint in Hakuba",
        "name_jp": "ホテル セジュール ミント",
        "area": "hakuba",
        "area_label": "Hakuba",
        "rating": 9.5,
        "room_summary": "Lodge hotel · Hakuba Valley",
        "total_jpy": 192780,
        "split_jpy": 96390,
        "alt_option": None,
        "free_cancel": False,
        "fits_4_plus": False,
        "no_height_limit": False,
        "height_warning": None,
        "parking": "Confirm parking directly with property",
        "features": "Top-rated Hakuba base (9.5) convenient for Happo-One & Goryu access.",
        "booking_url": "https://www.booking.com/hotel/jp/sejour-mint.ja.html",
    },
    {
        "id": "le-grand-karuizawa",
        "slug": "ruguranqing-jing-ze",
        "name": "Le Grand Kyu Karuizawa",
        "name_jp": "ルグラン旧軽井沢",
        "area": "karuizawa",
        "area_label": "Karuizawa",
        "rating": 8.9,
        "room_summary": "Upscale hotel · 32m Shinkansen to Nagano",
        "total_jpy": 208440,
        "split_jpy": 104220,
        "alt_option": None,
        "free_cancel": True,
        "fits_4_plus": False,
        "no_height_limit": False,
        "height_warning": None,
        "parking": "Confirm hotel parking / winter fees directly",
        "features": "Classic Kyu-Karuizawa ambiance; longer drive to northern ski resorts.",
        "booking_url": "https://www.booking.com/hotel/jp/ruguranqing-jing-ze.ja.html",
    },
]

SHORT_RESORT_NAMES = {
    "shiga-kogen": "Shiga Kogen",
    "nozawa-onsen": "Nozawa",
    "ryuoo-ski-park": "Ryuoo",
    "madarao": "Madarao",
    "myoko-akakura": "Myoko",
    "hakuba-happo-one": "Happo-One",
    "hakuba-goryu": "Goryu",
}


def find_geo_record(geo_records: list[dict], meta: dict) -> dict:
    slug = meta["slug"].lower()
    name_l = meta["name"].lower()
    for rec in geo_records:
        url = str(rec.get("url") or rec.get("booking_url") or "").lower()
        rid = str(rec.get("id") or "").lower()
        rname = str(rec.get("name") or rec.get("name_en") or "").lower()
        if slug in url or slug == rid or (name_l and name_l in rname) or (rname and rname in name_l):
            return rec
    raise KeyError(f"Could not match geo record for {meta['id']} ({slug})")


def normalize_geo_list(raw) -> list[dict]:
    if isinstance(raw, list):
        return raw
    if isinstance(raw, dict):
        for key in ("facilities", "properties", "items", "results"):
            if isinstance(raw.get(key), list):
                return raw[key]
        # Dict keyed by slug/id
        vals = list(raw.values())
        if vals and isinstance(vals[0], dict):
            out = []
            for k, v in raw.items():
                item = dict(v)
                item.setdefault("id", k)
                out.append(item)
            return out
    raise ValueError("Unsupported facilities_geo_pics.json structure")


def extract_photos(rec: dict) -> list[str]:
    for key in ("photos", "images", "photo_urls", "image_urls"):
        val = rec.get(key)
        if isinstance(val, list) and val:
            return [u for u in val if isinstance(u, str) and u.startswith("http")][:3]
    for key in ("photo", "image", "og_image"):
        val = rec.get(key)
        if isinstance(val, str) and val.startswith("http"):
            return [val]
    return []


def build_pois(scratch_dir: Path) -> dict:
    raw = json.loads((scratch_dir / "pois_verified.json").read_text(encoding="utf-8"))

    resorts = []
    for r in raw["ski_resorts"]:
        rid = r["id"]
        resorts.append(
            {
                "id": rid,
                "short_name": SHORT_RESORT_NAMES.get(rid, r["name_en"].split()[0]),
                "name": r["name_en"],
                "name_jp": r.get("name_ja", ""),
                "region": (
                    "Hakuba Valley"
                    if "hakuba" in rid
                    else "Myoko (Niigata)"
                    if "myoko" in rid
                    else "North Nagano"
                ),
                "lat": float(r["lat"]),
                "lng": float(r["lng"]),
                "snow_depth": r.get("snow_depth_dec28", ""),
                "snow_status": "Strongest early base" if "myoko" in rid else ("Upper strong, lower thin" if "hakuba" in rid else "See official live report"),
                "lift_pass": f"¥{r['lift_pass_1day_jpy']:,}" if r.get("lift_pass_1day_jpy") else "—",
                "lift_note": r.get("lift_pass_note", ""),
                "url": r.get("url", ""),
                "description": r.get("tooltip", ""),
            }
        )

    stations = [
        {
            "id": s["id"],
            "name": s["name_en"],
            "name_jp": s.get("name_ja", ""),
            "lat": float(s["lat"]),
            "lng": float(s["lng"]),
            "description": s.get("note", ""),
        }
        for s in raw["stations"]
    ]

    districts = []
    warnings = []
    for d in raw["districts_and_pois"]:
        cat = d.get("category", "food")
        entry = {
            "id": d["id"],
            "name": d["name_en"],
            "name_jp": d.get("name_ja", ""),
            "kind": "temple" if cat == "culture" else ("monkey" if "monkey" in d["id"] else cat),
            "lat": float(d["lat"]),
            "lng": float(d["lng"]),
            "description": d.get("description", ""),
        }
        if cat == "warning":
            warnings.append(entry)
        else:
            districts.append(entry)

    return {
        "generated_at": raw.get("generated_at", "2026-12-28"),
        "snow_banner": "Myoko & Shiga Kogen strongest · Hakuba lower bases thin · 4WD + studless + fill gas before R292",
        "resorts": resorts,
        "stations": stations,
        "districts": districts,
        "warnings": warnings,
    }


def build_facilities(scratch_dir: Path) -> list[dict]:
    raw = json.loads((scratch_dir / "facilities_geo_pics.json").read_text(encoding="utf-8"))
    geo_records = normalize_geo_list(raw)
    out = []
    for meta in FACILITY_META:
        rec = find_geo_record(geo_records, meta)
        lat = rec.get("lat") or rec.get("latitude")
        lng = rec.get("lng") or rec.get("lon") or rec.get("longitude")
        if lat is None or lng is None:
            raise ValueError(f"Missing lat/lng for {meta['id']}")

        item = dict(meta)
        item["lat"] = round(float(lat), 6)
        item["lng"] = round(float(lng), 6)
        item["photos"] = extract_photos(rec)
        item["address"] = rec.get("address") or rec.get("address_en") or rec.get("address_ja") or ""
        rating_str = str(rec.get("rating") or "")
        m_rev = re.search(r"([0-9,]+)件のクチコミ", rating_str)
        if m_rev:
            item["review_count"] = int(m_rev.group(1).replace(",", ""))
        if not item.get("cancel_detail") and rec.get("cancel"):
            item["cancel_detail"] = str(rec["cancel"])
        # Drop internal helper key
        item.pop("slug", None)
        out.append(item)
    return out


def main() -> int:
    parser = argparse.ArgumentParser(description="Build public JSON files in data/ from scratch inputs.")
    parser.add_argument("--scratch-dir", required=True, help="Directory holding facilities_geo_pics.json and pois_verified.json")
    args = parser.parse_args()
    scratch_dir = Path(args.scratch_dir)

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    pois = build_pois(scratch_dir)
    (DATA_DIR / "pois.json").write_text(json.dumps(pois, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Wrote data/pois.json ({len(pois['resorts'])} resorts, {len(pois['stations'])} stations, {len(pois['districts'])} districts, {len(pois['warnings'])} warnings)")

    geo_path = scratch_dir / "facilities_geo_pics.json"
    if not geo_path.exists():
        print("Waiting for facilities_geo_pics.json...", file=sys.stderr)
        return 2

    facilities = build_facilities(scratch_dir)
    (DATA_DIR / "facilities.json").write_text(json.dumps(facilities, ensure_ascii=False, indent=2), encoding="utf-8")
    missing_photos = [f["id"] for f in facilities if not f["photos"]]
    print(f"Wrote data/facilities.json ({len(facilities)} stays; missing photos: {missing_photos or 'none'})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
