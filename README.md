# Nagano Ski Trip · Jan 7–11, 2027

Interactive static web map comparing **16 verified stays** and **7 ski resorts** across Nagano & Myoko for **Jan 7–11, 2027 (4 Nights · 3 Adults, 2-Way Split)**, with precomputed real road driving routes.

**Live Map:** https://ryocown.github.io/nagano-ski-2027/

## Features
- **Click any stay** (card or pin) to draw all 7 color-coded driving routes to each ski resort (`≤30m`, `31–60m`, `61–90m`, `>90m`), permanent drive-time pills, photo gallery, parking & height-limit notes, cancellation status, 2-way split pricing, and direct Booking.com link.
- **Click any ski resort** to reverse-highlight drive times from all 16 stays plus late-December snow depth and lift pass reference pricing.
- **Winter Est. / Dry OSRM toggle** comparing dry-road OSRM times against a conservative winter mountain buffer (`1.25× dry + 15 min` for drives ≥25 min; `1.25×` for short local transfers).
- **Layer toggles** for Lodging, Ski Resorts, JR/Nagaden Stations, Food & Onsen Districts, and Route 292 / No-Gas Warnings.
- **Area & feature filters** (`Nagano Stn`, `Shiga / Ryuoo`, `Nozawa`, `Hakuba`, `Karuizawa`, `Free Cancel`, `Fits 4+`, `≤¥100k ea`, `No H-Limit`) and sorting by Avg Ski Drive, Price, Rating, or Closest Resort.
- **Zero build step** — pure static HTML/CSS/JS served directly from GitHub Pages.

## Refreshing Driving Routes
```bash
python3 scripts/fetch_routes.py
```
Fetches all 112 facility → resort routes from public OSRM with polite pacing and saves simplified polylines to `data/routes.json`.

## Attribution
- Map tiles: Esri World Topo Map, [GSI Japan Pale](https://maps.gsi.go.jp/development/ichiran.html), & [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors
- Routing: [OSRM](https://project-osrm.org/)
- Mapping library: [Leaflet](https://leafletjs.com/)
- Lodging & pricing snapshots: Booking.com live checks (Dec 28, 2026) for Jan 7–11, 2027
