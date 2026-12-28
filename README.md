# Nagano Ski Trip · Jan 7–11, 2027

Mobile-first interactive vector map comparing **16 verified stays** and **7 ski resorts** across Nagano & Myoko for **Jan 7–11, 2027 (4 Nights · 3 Adults, 2-Way Split)**, powered by **MapLibre GL JS**, **OpenFreeMap** vector tiles, and precomputed **OSRM** road routes.

**Live Map:** https://ryocown.github.io/nagano-ski-2027/

## Features
- **GPU-accelerated vector map** (MapLibre GL JS 4.7.1 + OpenFreeMap Liberty / Bright / Positron styles) with zero API keys and crisp collision-avoiding drive-time pill labels.
- **Click any stay** (or its `Map` button) to draw all 7 color-coded winter driving routes (`≤30m`, `31–60m`, `61–90m`, `>90m`), photo gallery, parking & height-limit notes, cancellation status, 2-way split pricing, sticky bottom `Show on Map` / `Booking.com ↗` / `Google Maps ↗` action bar, and per-resort Google Maps driving directions.
- **Click any ski resort** to reverse-highlight winter drive times from all 16 stays alongside late-December snow depth and lift pass reference pricing.
- **Mobile-first UI**: untruncated compact header, `Layers` bottom sheet on phones (never overlaps the route HUD), stacked snow report cards (zero clipped tables), and `100dvh` safe-area layout.
- **Filters & sorting**: `Nagano Stn`, `Shiga / Ryuoo`, `Nozawa`, `Hakuba`, `Karuizawa`, `Free Cancel`, `Fits 4+`, `≤¥100k ea`, `No H-Limit`, plus sort by Avg Ski Drive, Price, Rating, or Closest Resort.
- **Zero build step** — pure static HTML/CSS/JS served directly from GitHub Pages.

## Refreshing Driving Routes
```bash
python3 scripts/fetch_routes.py
```

## Attribution
- Vector tiles: [OpenFreeMap](https://openfreemap.org/) & [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors
- Routing: [OSRM](https://project-osrm.org/)
- Map engine: [MapLibre GL JS](https://maplibre.org/)
- Lodging & pricing snapshots: Booking.com live checks (Dec 28, 2026) for Jan 7–11, 2027
