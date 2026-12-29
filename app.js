(() => {
  'use strict';

  const FALLBACK_SVG =
    'data:image/svg+xml;charset=UTF-8,' +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400">
        <defs>
          <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#0f172a"/>
            <stop offset="100%" stop-color="#0369a1"/>
          </linearGradient>
        </defs>
        <rect width="640" height="400" fill="url(#g)"/>
        <path d="M80 340L240 120l95 130 65-90 160 180H80z" fill="#e0f2fe" fill-opacity="0.22"/>
        <path d="M240 120l-42 58 42-14 38 14-38-58z" fill="#fff" fill-opacity="0.72"/>
        <text x="320" y="368" text-anchor="middle" fill="#cbd5e1" font-family="Inter, sans-serif" font-size="18" font-weight="600">Nagano Winter Stay</text>
      </svg>`
    );

  const AREA_LABELS = {
    all: 'All',
    nagano: 'Nagano Stn',
    shiga: 'Shiga / Ryuoo',
    nozawa: 'Nozawa',
    hakuba: 'Hakuba',
    karuizawa: 'Karuizawa',
  };

  const STYLES = {
    liberty: 'https://tiles.openfreemap.org/styles/liberty',
    bright: 'https://tiles.openfreemap.org/styles/bright',
    positron: 'https://tiles.openfreemap.org/styles/positron',
  };

  const PILL_COLORS = {
    green: '#059669',
    blue: '#0284c7',
    amber: '#d97706',
    rose: '#e11d48',
  };

  const RESORT_OFFSETS = {
    'hakuba-happo-one': [-12, -16],
    'hakuba-goryu': [14, 15],
    'ryuoo-ski-park': [0, -14],
    'shiga-kogen': [8, 12],
  };

  const state = {
    facilities: [],
    resorts: [],
    stations: [],
    districts: [],
    warnings: [],
    routesByPair: new Map(),
    area: 'all',
    filters: {
      freeCancel: false,
      fits4: false,
      bed3: false,
      bed4: false,
      wholeHome: false,
      under100k: false,
      noHeightLimit: false,
    },
    search: '',
    sort: 'avg',
    selectedType: null, // 'facility' | 'resort' | null
    selectedId: null,
    focusedRouteKey: null,
    galleryIdx: 0,
    basemap: 'liberty',
    hoveredKey: null,
    layersOpen: false,
    layersVisible: {
      lodging: true,
      resorts: true,
      stations: true,
      districts: true,
      warnings: true,
    },
  };

  const $ = (id) => document.getElementById(id);
  const cardListEl = $('cardList');
  const resultsCountEl = $('resultsCount');
  const resetFiltersBtn = $('resetFiltersBtn');
  const listViewEl = $('listView');
  const detailViewEl = $('detailView');
  const detailBodyEl = $('detailBody');
  const detailStickyBarEl = $('detailStickyBar');
  const selectionHudEl = $('selectionHud');
  const hudTitleEl = $('hudTitle');
  const hudSubtitleEl = $('hudSubtitle');
  const workspaceEl = document.querySelector('.workspace');
  const mobileToggleLabelEl = $('mobileToggleLabel');
  const mobileSheetFabTextEl = $('mobileSheetFabText');
  const layersFabEl = $('layersFab');
  const layersPanelEl = $('layersPanel');
  const layersBackdropEl = $('layersBackdrop');

  // MapLibre GL JS setup (GPU vector tiles)
  const map = new maplibregl.Map({
    container: 'map',
    style: STYLES.liberty,
    center: [138.22, 36.73],
    zoom: 9.2,
    attributionControl: true,
    maxZoom: 17,
    minZoom: 6.5,
  });

  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-left');

  const facilityMarkers = new Map();
  const resortMarkers = new Map();
  let activePopup = null;
  let mapReady = false;

  // Helpers
  function isMobile() {
    return window.innerWidth <= 768;
  }

  function yen(n) {
    if (n == null || Number.isNaN(n)) return '—';
    return '¥' + Math.round(n).toLocaleString('en-US');
  }

  function yenShort(n) {
    if (n == null) return '—';
    return '¥' + Math.round(n / 1000) + 'k';
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');
  }

  function safeUrl(url) {
    if (!url) return '#';
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.href;
    } catch (_) {
      return '#';
    }
    return '#';
  }

  function googleMapsPinUrl(lat, lng) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lat},${lng}`)}`;
  }

  function googleMapsDirUrl(sLat, sLng, dLat, dLng) {
    return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(`${sLat},${sLng}`)}&destination=${encodeURIComponent(`${dLat},${dLng}`)}&travelmode=driving`;
  }

  function driveColorKey(minutes) {
    if (minutes <= 30) return 'green';
    if (minutes <= 60) return 'blue';
    if (minutes <= 90) return 'amber';
    return 'rose';
  }

  function driveColor(minutes) {
    return PILL_COLORS[driveColorKey(minutes)];
  }

  function formatMins(minutes) {
    if (minutes == null) return '—';
    const m = Math.round(minutes);
    if (m < 60) return `${m}m`;
    const h = Math.floor(m / 60);
    const rem = m % 60;
    return rem === 0 ? `${h}h` : `${h}h ${rem}m`;
  }

  function getRoute(facId, resortId) {
    return state.routesByPair.get(`${facId}__${resortId}`) || null;
  }

  function facilityDriveStats(fac) {
    const times = state.resorts
      .map((r) => getRoute(fac.id, r.id)?.winter_min)
      .filter((t) => typeof t === 'number');
    if (!times.length) return { avg: 999, min: 999 };
    const avg = Math.round(times.reduce((a, b) => a + b, 0) / times.length);
    return { avg, min: Math.min(...times) };
  }

  function showToast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => {
      el.hidden = true;
    }, 2400);
  }

  function setMobileView(view) {
    workspaceEl.dataset.mobileView = view;
    mobileToggleLabelEl.textContent = view === 'map' ? 'List' : 'Map';
    if (view === 'map') {
      setTimeout(() => map.resize(), 120);
    }
  }

  function setLayersOpen(open) {
    state.layersOpen = open;
    layersFabEl.setAttribute('aria-expanded', String(open));
    layersPanelEl.hidden = !open;
    layersBackdropEl.hidden = !(open && isMobile());
  }

  // Create crisp rounded pill stretchable background images for MapLibre symbol layers
  function registerPillImages() {
    const entries = Object.entries(PILL_COLORS);
    for (const [key, hex] of entries) {
      const id = `pill-${key}`;
      if (map.hasImage(id)) continue;
      const w = 64;
      const h = 36;
      const r = 18;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.beginPath();
      ctx.roundRect(2, 2, w - 4, h - 4, r);
      ctx.fillStyle = hex;
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();

      map.addImage(
        id,
        { width: w, height: h, data: ctx.getImageData(0, 0, w, h).data },
        {
          pixelRatio: 2,
          stretchX: [[18, w - 18]],
          stretchY: [[14, h - 14]],
          content: [12, 6, w - 12, h - 6],
        }
      );
    }
  }

  // GeoJSON builders
  function buildPoisGeoJson(items, kind) {
    return {
      type: 'FeatureCollection',
      features: items.map((item) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [item.lng, item.lat] },
        properties: {
          id: item.id,
          name: item.name,
          name_jp: item.name_jp || '',
          description: item.description || '',
          kind: item.kind || kind,
          shortLabel:
            item.name.length > 20 ? item.name.replace(/ Station| Temple.*| Park.*/, '') : item.name,
        },
      })),
    };
  }

  function buildActiveRoutesGeoJson() {
    const lineFeatures = [];
    const labelFeatures = [];

    if (!state.selectedType || !state.selectedId) {
      return {
        lines: { type: 'FeatureCollection', features: lineFeatures },
        labels: { type: 'FeatureCollection', features: labelFeatures },
      };
    }

    const activeFocus = state.hoveredKey || state.focusedRouteKey;

    if (state.selectedType === 'facility') {
      const fac = state.facilities.find((f) => f.id === state.selectedId);
      if (fac) {
        for (const r of state.resorts) {
          const route = getRoute(fac.id, r.id);
          if (!route) continue;
          const mins = route.winter_min;
          const cKey = driveColorKey(mins);
          const color = PILL_COLORS[cKey];
          const pairKey = `${fac.id}__${r.id}`;
          const coords =
            route.coords && route.coords.length >= 2
              ? route.coords.map(([lat, lng]) => [lng, lat])
              : [[fac.lng, fac.lat], [r.lng, r.lat]];

          lineFeatures.push({
            type: 'Feature',
            geometry: { type: 'LineString', coordinates: coords },
            properties: {
              key: pairKey,
              resort_id: r.id,
              facility_id: fac.id,
              color,
              mins,
              highlighted: activeFocus === pairKey ? 1 : 0,
              dimmed: activeFocus && activeFocus !== pairKey ? 1 : 0,
              fallback: route.fallback ? 1 : 0,
            },
          });

          const midIdx = Math.min(coords.length - 1, Math.max(1, Math.floor(coords.length * 0.56)));
          labelFeatures.push({
            type: 'Feature',
            geometry: { type: 'Point', coordinates: coords[midIdx] },
            properties: {
              key: pairKey,
              resort_id: r.id,
              facility_id: fac.id,
              pill: `pill-${cKey}`,
              label: isMobile() ? formatMins(mins) : `${formatMins(mins)} · ${Math.round(route.distance_km)}km`,
              mins,
              sortKey: activeFocus === pairKey ? -1 : mins,
            },
          });
        }
      }
    } else if (state.selectedType === 'resort') {
      const resort = state.resorts.find((r) => r.id === state.selectedId);
      if (resort) {
        for (const f of state.facilities) {
          const route = getRoute(f.id, resort.id);
          if (!route) continue;
          const mins = route.winter_min;
          const cKey = driveColorKey(mins);
          const color = PILL_COLORS[cKey];
          const pairKey = `${f.id}__${resort.id}`;
          const coords =
            route.coords && route.coords.length >= 2
              ? route.coords.map(([lat, lng]) => [lng, lat])
              : [[f.lng, f.lat], [resort.lng, resort.lat]];

          lineFeatures.push({
            type: 'Feature',
            geometry: { type: 'LineString', coordinates: coords },
            properties: {
              key: pairKey,
              resort_id: resort.id,
              facility_id: f.id,
              color,
              mins,
              highlighted: activeFocus === pairKey ? 1 : 0,
              dimmed: activeFocus && activeFocus !== pairKey ? 1 : 0,
              fallback: route.fallback ? 1 : 0,
            },
          });

          const midIdx = Math.min(coords.length - 1, Math.max(1, Math.floor(coords.length * 0.45)));
          labelFeatures.push({
            type: 'Feature',
            geometry: { type: 'Point', coordinates: coords[midIdx] },
            properties: {
              key: pairKey,
              resort_id: resort.id,
              facility_id: f.id,
              pill: `pill-${cKey}`,
              label: formatMins(mins),
              mins,
              sortKey: activeFocus === pairKey ? -1 : mins,
            },
          });
        }
      }
    }

    return {
      lines: { type: 'FeatureCollection', features: lineFeatures },
      labels: { type: 'FeatureCollection', features: labelFeatures },
    };
  }

  // Register sources & native GPU vector layers (safe to re-run on setStyle)
  function ensureMapLayers() {
    registerPillImages();

    const { lines, labels } = buildActiveRoutesGeoJson();

    if (!map.getSource('routes-source')) {
      map.addSource('routes-source', { type: 'geojson', data: lines });
    } else {
      map.getSource('routes-source').setData(lines);
    }

    if (!map.getSource('route-labels-source')) {
      map.addSource('route-labels-source', { type: 'geojson', data: labels });
    } else {
      map.getSource('route-labels-source').setData(labels);
    }

    if (!map.getSource('stations-source')) {
      map.addSource('stations-source', {
        type: 'geojson',
        data: buildPoisGeoJson(state.stations, 'station'),
      });
    }
    if (!map.getSource('districts-source')) {
      map.addSource('districts-source', {
        type: 'geojson',
        data: buildPoisGeoJson(state.districts, 'district'),
      });
    }
    if (!map.getSource('warnings-source')) {
      map.addSource('warnings-source', {
        type: 'geojson',
        data: buildPoisGeoJson(state.warnings, 'warning'),
      });
    }

    // Route casing (white halo underneath lines)
    if (!map.getLayer('routes-casing')) {
      map.addLayer({
        id: 'routes-casing',
        type: 'line',
        source: 'routes-source',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#ffffff',
          'line-width': ['case', ['==', ['get', 'highlighted'], 1], 10, ['==', ['get', 'dimmed'], 1], 4.5, 7],
          'line-opacity': ['case', ['==', ['get', 'dimmed'], 1], 0.25, 0.9],
        },
      });
    }

    // Route colored lines
    if (!map.getLayer('routes-line')) {
      map.addLayer({
        id: 'routes-line',
        type: 'line',
        source: 'routes-source',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': ['case', ['==', ['get', 'highlighted'], 1], 6, ['==', ['get', 'dimmed'], 1], 2.5, 4],
          'line-opacity': ['case', ['==', ['get', 'dimmed'], 1], 0.28, 0.94],
        },
      });

      map.on('click', 'routes-line', (e) => {
        const props = e.features?.[0]?.properties;
        if (!props) return;
        if (state.selectedType === 'facility') selectResort(props.resort_id, { focusMap: true });
        else if (state.selectedType === 'resort') selectFacility(props.facility_id, { focusMap: true });
      });
      map.on('mouseenter', 'routes-line', () => {
        map.getCanvas().style.cursor = 'pointer';
      });
      map.on('mouseleave', 'routes-line', () => {
        map.getCanvas().style.cursor = '';
      });
    }

    // Stations
    if (!map.getLayer('stations-circle')) {
      map.addLayer({
        id: 'stations-circle',
        type: 'circle',
        source: 'stations-source',
        layout: { visibility: state.layersVisible.stations ? 'visible' : 'none' },
        paint: {
          'circle-radius': 6.5,
          'circle-color': '#4f46e5',
          'circle-stroke-width': 2,
          'circle-stroke-color': '#ffffff',
        },
      });
      map.on('click', 'stations-circle', (e) => showPoiPopup(e));
      map.on('mouseenter', 'stations-circle', () => (map.getCanvas().style.cursor = 'pointer'));
      map.on('mouseleave', 'stations-circle', () => (map.getCanvas().style.cursor = ''));
    }

    // Food & Onsen Districts
    if (!map.getLayer('districts-circle')) {
      map.addLayer({
        id: 'districts-circle',
        type: 'circle',
        source: 'districts-source',
        layout: { visibility: state.layersVisible.districts ? 'visible' : 'none' },
        paint: {
          'circle-radius': 6.5,
          'circle-color': '#d97706',
          'circle-stroke-width': 2,
          'circle-stroke-color': '#ffffff',
        },
      });
      map.on('click', 'districts-circle', (e) => showPoiPopup(e));
      map.on('mouseenter', 'districts-circle', () => (map.getCanvas().style.cursor = 'pointer'));
      map.on('mouseleave', 'districts-circle', () => (map.getCanvas().style.cursor = ''));
    }

    // Warnings (Route 292 / Last Gas)
    if (!map.getLayer('warnings-circle')) {
      map.addLayer({
        id: 'warnings-circle',
        type: 'circle',
        source: 'warnings-source',
        layout: { visibility: state.layersVisible.warnings ? 'visible' : 'none' },
        paint: {
          'circle-radius': 10,
          'circle-color': '#e11d48',
          'circle-stroke-width': 2.5,
          'circle-stroke-color': '#ffffff',
        },
      });
      map.addLayer({
        id: 'warnings-symbol',
        type: 'symbol',
        source: 'warnings-source',
        layout: {
          visibility: state.layersVisible.warnings ? 'visible' : 'none',
          'text-field': '!',
          'text-font': ['Noto Sans Bold'],
          'text-size': 12,
          'text-allow-overlap': true,
        },
        paint: { 'text-color': '#ffffff' },
      });
      map.on('click', 'warnings-circle', (e) => showPoiPopup(e, true));
      map.on('click', 'warnings-symbol', (e) => showPoiPopup(e, true));
      map.on('mouseenter', 'warnings-circle', () => (map.getCanvas().style.cursor = 'pointer'));
      map.on('mouseleave', 'warnings-circle', () => (map.getCanvas().style.cursor = ''));
    }

    // Route drive-time pill labels with native collision avoidance!
    if (!map.getLayer('route-labels-layer')) {
      map.addLayer({
        id: 'route-labels-layer',
        type: 'symbol',
        source: 'route-labels-source',
        layout: {
          'icon-image': ['get', 'pill'],
          'icon-text-fit': 'both',
          'icon-text-fit-padding': [2, 6, 2, 6],
          'text-field': ['get', 'label'],
          'text-font': ['Noto Sans Bold'],
          'text-size': 11,
          'text-allow-overlap': false,
          'icon-allow-overlap': false,
          'text-padding': 4,
          'symbol-sort-key': ['get', 'sortKey'],
        },
        paint: {
          'text-color': '#ffffff',
        },
      });
      map.on('click', 'route-labels-layer', (e) => {
        const props = e.features?.[0]?.properties;
        if (!props) return;
        if (state.selectedType === 'facility') selectResort(props.resort_id, { focusMap: true });
        else if (state.selectedType === 'resort') selectFacility(props.facility_id, { focusMap: true });
      });
      map.on('mouseenter', 'route-labels-layer', () => (map.getCanvas().style.cursor = 'pointer'));
      map.on('mouseleave', 'route-labels-layer', () => (map.getCanvas().style.cursor = ''));
    }
  }

  function showPoiPopup(e, isWarning = false) {
    const feat = e.features?.[0];
    if (!feat) return;
    const p = feat.properties;
    const coords = feat.geometry.coordinates;
    if (activePopup) activePopup.remove();
    activePopup = new maplibregl.Popup({ closeButton: true, offset: 12 })
      .setLngLat(coords)
      .setHTML(
        `<div class="popup-title">${escapeHtml(p.name)}</div>
         ${p.name_jp ? `<div class="popup-sub">${escapeHtml(p.name_jp)}</div>` : ''}
         ${isWarning ? `<div class="popup-warn">${escapeHtml(p.description)}</div>` : `<div>${escapeHtml(p.description)}</div>`}`
      )
      .addTo(map);
  }

  function refreshRouteSources() {
    if (!mapReady || !map.getSource('routes-source')) return;
    const { lines, labels } = buildActiveRoutesGeoJson();
    map.getSource('routes-source').setData(lines);
    map.getSource('route-labels-source').setData(labels);
  }

  // Create clickable DOM markers for lodging price pills & ski resorts
  function buildDomMarkers() {
    for (const m of facilityMarkers.values()) m.remove();
    for (const m of resortMarkers.values()) m.remove();
    facilityMarkers.clear();
    resortMarkers.clear();

    for (const f of state.facilities) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = `marker-lodging${f.sold_out ? ' sold-out' : ''}`;
      el.textContent = yenShort(f.split_jpy);
      el.title = `${f.name} — ${yen(f.split_jpy)}/ea${f.sold_out ? ' (Sold Out)' : ''}`;
      el.style.zIndex = '2';
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        selectFacility(f.id, { focusMap: true, openDetail: !isMobile() });
      });
      const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat([f.lng, f.lat])
        .addTo(map);
      facilityMarkers.set(f.id, marker);
    }

    for (const r of state.resorts) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'marker-resort';
      el.innerHTML = `<span>⛷</span><span>${escapeHtml(r.short_name || r.name)}</span>`;
      el.title = r.name;
      el.style.zIndex = '4';
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        selectResort(r.id, { focusMap: true, openDetail: !isMobile() });
      });
      const marker = new maplibregl.Marker({
        element: el,
        anchor: 'center',
        offset: RESORT_OFFSETS[r.id] || [0, 0],
      })
        .setLngLat([r.lng, r.lat])
        .addTo(map);
      resortMarkers.set(r.id, marker);
    }

    $('countLodging').textContent = `(${state.facilities.length})`;
    $('countResorts').textContent = `(${state.resorts.length})`;
    $('countStations').textContent = `(${state.stations.length})`;
    $('countDistricts').textContent = `(${state.districts.length})`;
    applyMarkerVisibility();
  }

  function applyMarkerVisibility() {
    const filteredIds = new Set(getFilteredFacilities().map((f) => f.id));

    for (const [id, marker] of facilityMarkers.entries()) {
      const el = marker.getElement();
      el.style.display = state.layersVisible.lodging ? '' : 'none';
      if (state.selectedType === 'facility') {
        const isSel = state.selectedId === id;
        el.classList.toggle('selected', isSel);
        el.classList.toggle('dimmed', !isSel);
        el.style.zIndex = isSel ? '10' : '1';
      } else {
        el.classList.remove('selected');
        el.classList.toggle('dimmed', !filteredIds.has(id));
        el.style.zIndex = filteredIds.has(id) ? '2' : '1';
      }
    }

    for (const [id, marker] of resortMarkers.entries()) {
      const el = marker.getElement();
      el.style.display = state.layersVisible.resorts ? '' : 'none';
      if (state.selectedType === 'resort') {
        const isSel = state.selectedId === id;
        el.classList.toggle('selected', isSel);
        el.classList.toggle('dimmed', !isSel);
        el.style.zIndex = isSel ? '12' : '3';
      } else {
        el.classList.remove('selected', 'dimmed');
        el.style.zIndex = '5';
      }
    }
  }

  function fitPoints(pts, maxZoom = 11.5) {
    if (!pts.length) return;
    const bounds = new maplibregl.LngLatBounds();
    for (const [lng, lat] of pts) bounds.extend([lng, lat]);
    const mobile = isMobile();
    map.fitBounds(bounds, {
      padding: mobile
        ? { top: state.selectedId ? 116 : 68, bottom: 132, left: 44, right: 36 }
        : { top: 82, bottom: 78, left: 66, right: state.layersOpen ? 250 : 96 },
      maxZoom,
      duration: 500,
    });
  }

  function fitOverview() {
    const pts = [
      ...state.facilities.map((f) => [f.lng, f.lat]),
      ...state.resorts.map((r) => [r.lng, r.lat]),
    ];
    fitPoints(pts, 10.2);
  }

  function fitCurrentSelection() {
    if (!state.selectedType || !state.selectedId) {
      fitOverview();
      return;
    }
    if (state.selectedType === 'facility') {
      const fac = state.facilities.find((f) => f.id === state.selectedId);
      if (!fac) return;
      if (state.focusedRouteKey) {
        const [, resId] = state.focusedRouteKey.split('__');
        const r = state.resorts.find((x) => x.id === resId);
        const route = r ? getRoute(fac.id, r.id) : null;
        if (route && route.coords?.length) {
          fitPoints(route.coords.map(([lat, lng]) => [lng, lat]), 12);
          return;
        }
      }
      fitPoints([[fac.lng, fac.lat], ...state.resorts.map((r) => [r.lng, r.lat])], 11.2);
    } else if (state.selectedType === 'resort') {
      const resort = state.resorts.find((r) => r.id === state.selectedId);
      if (!resort) return;
      fitPoints([[resort.lng, resort.lat], ...state.facilities.map((f) => [f.lng, f.lat])], 11);
    }
  }

  // Filtering & Sorting
  function getFilteredFacilities() {
    const q = state.search.trim().toLowerCase();
    return state.facilities
      .filter((f) => {
        if (state.area !== 'all' && f.area !== state.area) return false;
        if (state.filters.freeCancel && !f.free_cancel) return false;
        if (state.filters.fits4 && !f.fits_4_plus) return false;
        if (state.filters.bed3 && !f.is_3_bed) return false;
        if (state.filters.bed4 && !f.is_4_bed) return false;
        if (state.filters.wholeHome && !f.is_whole_home) return false;
        if (state.filters.under100k && f.split_jpy > 100000) return false;
        if (state.filters.noHeightLimit && !f.no_height_limit) return false;
        if (q) {
          const hay = [f.name, f.name_jp, f.area_label, f.parking, f.room_summary, f.bed_summary, f.features, f.address]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (state.sort === 'price') return a.total_jpy - b.total_jpy;
        if (state.sort === 'rating') return (b.rating || 0) - (a.rating || 0) || a.total_jpy - b.total_jpy;
        if (state.sort === 'closest') return facilityDriveStats(a).min - facilityDriveStats(b).min;
        return facilityDriveStats(a).avg - facilityDriveStats(b).avg;
      });
  }

  function hasActiveFilters() {
    return state.area !== 'all' || state.search.trim() !== '' || Object.values(state.filters).some(Boolean);
  }

  // Render Sidebar List
  function updateFab() {
    const fab = $('mobileSheetFab');
    if (state.selectedType && state.selectedId) {
      mobileSheetFabTextEl.textContent = 'View Details';
      fab.classList.add('has-selection');
    } else {
      const count = getFilteredFacilities().length;
      mobileSheetFabTextEl.textContent = `Browse ${count} Stays`;
      fab.classList.remove('has-selection');
    }
  }

  function openSelectedDetails() {
    if (!state.selectedType || !state.selectedId) {
      setMobileView('list');
      return;
    }
    if (state.selectedType === 'facility') {
      const fac = state.facilities.find((f) => f.id === state.selectedId);
      if (fac) renderFacilityDetail(fac);
    } else if (state.selectedType === 'resort') {
      const resort = state.resorts.find((r) => r.id === state.selectedId);
      if (resort) renderResortDetail(resort);
    }
    listViewEl.hidden = true;
    detailViewEl.hidden = false;
    detailBodyEl.scrollTop = 0;
    if (isMobile()) setMobileView('list');
  }

  function renderList() {
    const list = getFilteredFacilities();
    resultsCountEl.textContent = `Showing ${list.length} of ${state.facilities.length} stays`;
    updateFab();
    resetFiltersBtn.hidden = !hasActiveFilters();
    applyMarkerVisibility();

    if (!list.length) {
      cardListEl.innerHTML = `<div class="empty-state">No stays match your filters. Try clearing a filter chip.</div>`;
      return;
    }

    cardListEl.innerHTML = list
      .map((f) => {
        const stats = facilityDriveStats(f);
        const col = driveColor(stats.min);
        const thumb = f.photos && f.photos.length ? f.photos[0] : FALLBACK_SVG;
        const isSelected = state.selectedType === 'facility' && state.selectedId === f.id;
        return `
          <div class="stay-card ${isSelected ? 'selected' : ''}${f.sold_out ? ' sold-out' : ''}" role="button" tabindex="0" data-facility-id="${escapeHtml(f.id)}">
            <div class="stay-card-main">
              <div class="stay-thumb">
                <img src="${escapeHtml(thumb)}" alt="${escapeHtml(f.name)}" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='${FALLBACK_SVG}'" />
                <span class="rating-pill">${f.rating ? f.rating.toFixed(1) : 'New'}</span>
              </div>
              <div class="stay-card-body">
                <div>
                  <div class="stay-card-top">
                    <h3 class="stay-name">${escapeHtml(f.name)}</h3>
                    <span class="area-tag">${escapeHtml(f.area_label || AREA_LABELS[f.area] || f.area)}</span>
                  </div>
                  <div class="stay-sub">${escapeHtml(f.bed_summary || f.room_summary || '')}</div>
                </div>
                <div class="stay-badges">
                  ${f.sold_out ? '<span class="mini-badge soldout">Sold Out</span>' : ''}
                  ${f.is_whole_home ? '<span class="mini-badge teal">Whole Home</span>' : ''}
                  ${f.is_3_bed ? '<span class="mini-badge indigo">3 Bed</span>' : ''}
                  ${f.is_4_bed ? '<span class="mini-badge purple">4 Bed</span>' : ''}
                  ${f.fits_4_plus ? '<span class="mini-badge violet">Fits 4+</span>' : ''}
                  ${!f.sold_out ? (f.free_cancel ? '<span class="mini-badge green">Free Cancel</span>' : '<span class="mini-badge amber">Check Cancel</span>') : ''}
                  ${f.no_height_limit ? '<span class="mini-badge blue">No H-Limit</span>' : ''}
                  ${f.height_warning ? `<span class="mini-badge rose">${escapeHtml(f.height_warning)}</span>` : ''}
                </div>
              </div>
            </div>
            <div class="stay-card-footer">
              <div class="price-block">
                <div class="price-split">${yen(f.split_jpy)} <span>/ea</span></div>
                <div class="price-total">${yen(f.total_jpy)} total · 4n</div>
              </div>
              <div class="card-right-actions">
                <div class="drive-summary">
                  <span class="drive-pill" style="background:${col}">${formatMins(stats.min)} min</span>
                  <span class="drive-avg">Avg ${formatMins(stats.avg)}</span>
                </div>
                <button type="button" class="card-map-btn" data-show-map="${escapeHtml(f.id)}">Map</button>
              </div>
            </div>
          </div>
        `;
      })
      .join('');

    cardListEl.querySelectorAll('.stay-card').forEach((card) => {
      const id = card.dataset.facilityId;
      card.addEventListener('click', () => {
        selectFacility(id, { focusMap: true, openDetail: true });
      });
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          selectFacility(id, { focusMap: true, openDetail: true });
        }
      });
    });

    cardListEl.querySelectorAll('[data-show-map]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = btn.dataset.showMap;
        selectFacility(id, { focusMap: true, openDetail: true });
        if (isMobile()) setMobileView('map');
      });
    });
  }

  // Detail Renderers
  function renderFacilityDetail(fac) {
    const photos = fac.photos && fac.photos.length ? fac.photos : [FALLBACK_SVG];
    if (state.galleryIdx >= photos.length) state.galleryIdx = 0;

    const routesSorted = state.resorts
      .map((r) => ({ resort: r, route: getRoute(fac.id, r.id) }))
      .filter((x) => x.route)
      .sort((a, b) => a.route.winter_min - b.route.winter_min);

    const altHtml = fac.alt_option
      ? `<div class="price-card-alt"><strong>Alternate config:</strong> ${escapeHtml(fac.alt_option)}</div>`
      : '';

    detailBodyEl.innerHTML = `
      <div class="gallery-wrap">
        <img src="${escapeHtml(photos[state.galleryIdx])}" alt="${escapeHtml(fac.name)}" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='${FALLBACK_SVG}'" />
        <span class="gallery-rating">★ ${fac.rating ? fac.rating.toFixed(1) : 'New'}${fac.review_count ? ` <small style="font-weight:500;opacity:0.8">(${fac.review_count.toLocaleString('en-US')})</small>` : ''}</span>
        ${
          photos.length > 1
            ? `<button type="button" class="gallery-nav prev" id="galleryPrev" aria-label="Previous photo">‹</button>
               <button type="button" class="gallery-nav next" id="galleryNext" aria-label="Next photo">›</button>
               <span class="gallery-counter">${state.galleryIdx + 1} / ${photos.length}</span>`
            : ''
        }
      </div>

      <div class="detail-header">
        <h2>${escapeHtml(fac.name)}</h2>
        ${fac.name_jp ? `<p class="detail-jp-name">${escapeHtml(fac.name_jp)}</p>` : ''}
        <div class="detail-badges">
          <span class="mini-badge">${escapeHtml(fac.area_label || AREA_LABELS[fac.area] || fac.area)}</span>
          ${fac.sold_out ? '<span class="mini-badge soldout">Sold Out (Dec 29)</span>' : ''}
          ${fac.is_whole_home ? '<span class="mini-badge teal">Whole Home</span>' : ''}
          ${fac.is_3_bed ? '<span class="mini-badge indigo">3 Bed</span>' : ''}
          ${fac.is_4_bed ? '<span class="mini-badge purple">4 Bed</span>' : ''}
          ${fac.fits_4_plus ? '<span class="mini-badge violet">Fits 4+</span>' : ''}
          ${!fac.sold_out ? (fac.free_cancel ? '<span class="mini-badge green">Free Cancel</span>' : '<span class="mini-badge amber">Check Cancellation</span>') : ''}
          ${fac.no_height_limit ? '<span class="mini-badge blue">No H-Limit</span>' : ''}
          ${fac.height_warning ? `<span class="mini-badge rose">${escapeHtml(fac.height_warning)}</span>` : ''}
        </div>
      </div>

      <div class="price-card">
        <div>
          <div class="price-card-label">2-Way Split (Each)</div>
          <div class="price-card-big">${yen(fac.split_jpy)}</div>
          <div class="price-card-sub">${yen(Math.round(fac.split_jpy / 4))}/night per payer</div>
        </div>
        <div>
          <div class="price-card-label">4-Night Total (3 Adults)</div>
          <div class="price-card-big">${yen(fac.total_jpy)}</div>
          <div class="price-card-sub">${escapeHtml(fac.room_summary || 'Jan 7–11, 2027')}</div>
        </div>
        ${altHtml}
      </div>

      <div class="detail-info-grid">
        ${
          fac.bed_summary
            ? `<div class="info-row"><span class="info-row-label">Beds</span><span class="info-row-val">${escapeHtml(fac.bed_summary)}</span></div>`
            : ''
        }
        <div class="info-row">
          <span class="info-row-label">Parking</span>
          <span class="info-row-val">${escapeHtml(fac.parking || 'Confirm parking directly with property')}</span>
        </div>
        <div class="info-row">
          <span class="info-row-label">Cancel</span>
          <span class="info-row-val">${escapeHtml(fac.cancel_detail || (fac.free_cancel ? 'Free cancellation (verify deadline on Booking.com)' : 'Check exact cancellation window on Booking.com'))}</span>
        </div>
        ${
          fac.features
            ? `<div class="info-row"><span class="info-row-label">Highlights</span><span class="info-row-val">${escapeHtml(fac.features)}</span></div>`
            : ''
        }
        ${
          fac.address
            ? `<div class="info-row"><span class="info-row-label">Address</span><span class="info-row-val">${escapeHtml(fac.address)}</span></div>`
            : ''
        }
      </div>

      <div>
        <div class="section-title-row">
          <h3>Winter Drive Times to 7 Resorts</h3>
          <span>Fastest first · tap to view</span>
        </div>
        <div class="route-table">
          ${routesSorted
            .map(({ resort, route }) => {
              const col = driveColor(route.winter_min);
              const key = `${fac.id}__${resort.id}`;
              return `
                <div class="route-row" role="button" tabindex="0" data-route-key="${escapeHtml(key)}" data-resort-id="${escapeHtml(resort.id)}">
                  <span class="route-dot" style="background:${col}"></span>
                  <div class="route-row-main">
                    <div class="route-row-name">${escapeHtml(resort.name)}</div>
                    <div class="route-row-meta">${route.distance_km.toFixed(1)} km · ${escapeHtml(resort.snow_depth || '')}</div>
                  </div>
                  <div class="route-row-time">
                    <div class="route-row-min" style="color:${col}">${formatMins(route.winter_min)}</div>
                    <div class="route-row-sub">${Math.round(route.distance_km)} km</div>
                  </div>
                  <a class="route-gmaps-link" href="${escapeHtml(googleMapsDirUrl(fac.lat, fac.lng, resort.lat, resort.lng))}" target="_blank" rel="noopener noreferrer" title="Open directions in Google Maps" aria-label="Directions to ${escapeHtml(resort.name)}">↗</a>
                </div>
              `;
            })
            .join('')}
        </div>
      </div>
    `;

    // Sticky bottom bar: Show on Map + Booking.com + Google Maps
    detailStickyBarEl.className = 'detail-sticky-bar';
    detailStickyBarEl.innerHTML = `
      <button type="button" class="cta-btn cta-map" id="stickyShowOnMapBtn">Show on Map</button>
      <a class="cta-btn cta-booking" href="${escapeHtml(safeUrl(fac.booking_url))}" target="_blank" rel="noopener noreferrer">Booking.com ↗</a>
      <a class="cta-btn cta-gmaps" href="${escapeHtml(googleMapsPinUrl(fac.lat, fac.lng))}" target="_blank" rel="noopener noreferrer" title="Open hotel in Google Maps">Maps ↗</a>
    `;

    $('stickyShowOnMapBtn').addEventListener('click', () => {
      state.focusedRouteKey = null;
      refreshRouteSources();
      if (isMobile()) setMobileView('map');
      setTimeout(() => fitCurrentSelection(), isMobile() ? 160 : 0);
    });

    const prevBtn = $('galleryPrev');
    const nextBtn = $('galleryNext');
    if (prevBtn) {
      prevBtn.addEventListener('click', () => {
        state.galleryIdx = (state.galleryIdx - 1 + photos.length) % photos.length;
        renderFacilityDetail(fac);
      });
    }
    if (nextBtn) {
      nextBtn.addEventListener('click', () => {
        state.galleryIdx = (state.galleryIdx + 1) % photos.length;
        renderFacilityDetail(fac);
      });
    }

    detailBodyEl.querySelectorAll('.route-gmaps-link').forEach((link) => {
      link.addEventListener('click', (e) => e.stopPropagation());
    });

    detailBodyEl.querySelectorAll('.route-row').forEach((row) => {
      const key = row.dataset.routeKey;
      row.addEventListener('mouseenter', () => {
        state.hoveredKey = key;
        refreshRouteSources();
      });
      row.addEventListener('mouseleave', () => {
        state.hoveredKey = null;
        refreshRouteSources();
      });
      row.addEventListener('click', () => {
        state.focusedRouteKey = key;
        refreshRouteSources();
        if (isMobile()) setMobileView('map');
        setTimeout(() => fitCurrentSelection(), isMobile() ? 160 : 0);
      });
    });
  }

  function renderResortDetail(resort) {
    const staysSorted = state.facilities
      .map((f) => ({ fac: f, route: getRoute(f.id, resort.id) }))
      .filter((x) => x.route)
      .sort((a, b) => a.route.winter_min - b.route.winter_min);

    detailBodyEl.innerHTML = `
      <div class="detail-header">
        <h2>⛷ ${escapeHtml(resort.name)}</h2>
        ${resort.name_jp ? `<p class="detail-jp-name">${escapeHtml(resort.name_jp)}</p>` : ''}
        <div class="detail-badges">
          <span class="mini-badge blue">${escapeHtml(resort.region || 'Nagano / Niigata')}</span>
        </div>
      </div>

      <div class="resort-stat-grid">
        <div class="stat-tile">
          <div class="stat-tile-label">Snow Depth (Dec 28)</div>
          <div class="stat-tile-val" style="font-size:13px;line-height:1.35">${escapeHtml(resort.snow_depth || 'Check site')}</div>
        </div>
        <div class="stat-tile">
          <div class="stat-tile-label">1-Day Lift Pass</div>
          <div class="stat-tile-val">${escapeHtml(resort.lift_pass || '—')}</div>
          <div class="stat-tile-sub">${escapeHtml(resort.lift_note || '')}</div>
        </div>
      </div>

      ${
        resort.description
          ? `<div class="detail-info-grid"><div class="info-row" style="grid-template-columns:1fr"><span class="info-row-val">${escapeHtml(resort.description)}</span></div></div>`
          : ''
      }

      <div>
        <div class="section-title-row">
          <h3>Winter Drive from All ${staysSorted.length} Stays</h3>
          <span>Fastest first</span>
        </div>
        <div class="route-table">
          ${staysSorted
            .map(({ fac, route }) => {
              const col = driveColor(route.winter_min);
              const key = `${fac.id}__${resort.id}`;
              return `
                <div class="route-row" role="button" tabindex="0" data-route-key="${escapeHtml(key)}" data-fac-id="${escapeHtml(fac.id)}">
                  <span class="route-dot" style="background:${col}"></span>
                  <div class="route-row-main">
                    <div class="route-row-name">${escapeHtml(fac.name)}</div>
                    <div class="route-row-meta">${yen(fac.split_jpy)}/ea · ★ ${fac.rating} · ${route.distance_km.toFixed(1)} km</div>
                  </div>
                  <div class="route-row-time">
                    <div class="route-row-min" style="color:${col}">${formatMins(route.winter_min)}</div>
                    <div class="route-row-sub">${escapeHtml(fac.area_label || AREA_LABELS[fac.area])}</div>
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
      </div>
    `;

    detailStickyBarEl.className = 'detail-sticky-bar resort-mode';
    detailStickyBarEl.innerHTML = `
      <button type="button" class="cta-btn cta-map" id="stickyShowResortMapBtn">Show on Map</button>
      ${
        resort.url
          ? `<a class="cta-btn cta-booking" href="${escapeHtml(safeUrl(resort.url))}" target="_blank" rel="noopener noreferrer">Official Site ↗</a>`
          : `<a class="cta-btn cta-gmaps" href="${escapeHtml(googleMapsPinUrl(resort.lat, resort.lng))}" target="_blank" rel="noopener noreferrer">Google Maps ↗</a>`
      }
    `;

    $('stickyShowResortMapBtn').addEventListener('click', () => {
      if (isMobile()) setMobileView('map');
      setTimeout(() => fitCurrentSelection(), isMobile() ? 160 : 0);
    });

    detailBodyEl.querySelectorAll('.route-row').forEach((row) => {
      const key = row.dataset.routeKey;
      row.addEventListener('mouseenter', () => {
        state.hoveredKey = key;
        refreshRouteSources();
      });
      row.addEventListener('mouseleave', () => {
        state.hoveredKey = null;
        refreshRouteSources();
      });
      row.addEventListener('click', () => {
        selectFacility(row.dataset.facId, { focusMap: true, openDetail: true });
      });
    });
  }

  // Selection Controllers
  function updateHud() {
    const mapWrap = document.querySelector('.map-wrap');
    if (!state.selectedType || !state.selectedId) {
      selectionHudEl.hidden = true;
      mapWrap?.classList.remove('has-hud');
      updateFab();
      return;
    }
    mapWrap?.classList.add('has-hud');
    if (state.selectedType === 'facility') {
      const fac = state.facilities.find((f) => f.id === state.selectedId);
      if (!fac) return;
      hudTitleEl.textContent = fac.name;
      hudSubtitleEl.textContent = `7 winter routes · ${yen(fac.split_jpy)}/ea`;
      selectionHudEl.hidden = false;
    } else if (state.selectedType === 'resort') {
      const r = state.resorts.find((x) => x.id === state.selectedId);
      if (!r) return;
      hudTitleEl.textContent = r.name;
      hudSubtitleEl.textContent = `${state.facilities.length} stays · ${r.lift_pass || ''}`;
      selectionHudEl.hidden = false;
    }
    updateFab();
  }

  function selectFacility(id, { focusMap = false, openDetail = true } = {}) {
    const fac = state.facilities.find((f) => f.id === id);
    if (!fac) return;
    if (isMobile()) setLayersOpen(false);
    state.selectedType = 'facility';
    state.selectedId = id;
    state.focusedRouteKey = null;
    state.hoveredKey = null;
    state.galleryIdx = 0;

    if (openDetail) {
      listViewEl.hidden = true;
      detailViewEl.hidden = false;
      detailBodyEl.scrollTop = 0;
    }
    renderFacilityDetail(fac);
    updateHud();
    applyMarkerVisibility();
    refreshRouteSources();
    if (focusMap) fitCurrentSelection();
    history.replaceState(null, '', `#stay=${encodeURIComponent(id)}`);
  }

  function selectResort(id, { focusMap = false, openDetail = true } = {}) {
    const resort = state.resorts.find((r) => r.id === id);
    if (!resort) return;
    if (isMobile()) setLayersOpen(false);
    state.selectedType = 'resort';
    state.selectedId = id;
    state.focusedRouteKey = null;
    state.hoveredKey = null;

    if (openDetail) {
      listViewEl.hidden = true;
      detailViewEl.hidden = false;
      detailBodyEl.scrollTop = 0;
    }
    renderResortDetail(resort);
    updateHud();
    applyMarkerVisibility();
    refreshRouteSources();
    if (focusMap) fitCurrentSelection();
    history.replaceState(null, '', `#resort=${encodeURIComponent(id)}`);
  }

  function clearSelection() {
    state.selectedType = null;
    state.selectedId = null;
    state.focusedRouteKey = null;
    state.hoveredKey = null;
    detailViewEl.hidden = true;
    listViewEl.hidden = false;
    updateHud();
    refreshRouteSources();
    renderList();
    fitOverview();
    history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  // Stacked Mobile-Friendly Snow Cards
  function populateModalSnowCards() {
    const wrap = $('modalSnowCards');
    if (!wrap) return;
    wrap.innerHTML = state.resorts
      .map(
        (r) => `
          <div class="snow-card">
            <div class="snow-card-top">
              <div>
                <div class="snow-card-title">${escapeHtml(r.name)}</div>
                <span class="snow-card-region">${escapeHtml(r.region || 'Nagano')}</span>
              </div>
              <span class="snow-pass-badge">${escapeHtml(r.lift_pass || '—')}</span>
            </div>
            <p class="snow-card-depth">${escapeHtml(r.snow_depth || 'Check official live report.')}</p>
            <div class="snow-card-footer">
              <span class="snow-card-note">${escapeHtml(r.lift_note || r.snow_status || '')}</span>
              ${
                r.url
                  ? `<a class="snow-report-link" href="${escapeHtml(safeUrl(r.url))}" target="_blank" rel="noopener noreferrer">Official report ↗</a>`
                  : ''
              }
            </div>
          </div>
        `
      )
      .join('');
  }

  // Event Wiring
  function bindEvents() {
    $('searchInput').addEventListener('input', (e) => {
      state.search = e.target.value;
      renderList();
    });
    $('sortSelect').addEventListener('change', (e) => {
      state.sort = e.target.value;
      renderList();
    });

    $('areaChips').querySelectorAll('.chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.area = btn.dataset.area;
        $('areaChips').querySelectorAll('.chip').forEach((c) => c.classList.toggle('active', c === btn));
        renderList();
      });
    });

    document.querySelectorAll('.chip-toggle').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.filter;
        state.filters[key] = !state.filters[key];
        btn.classList.toggle('active', state.filters[key]);
        renderList();
      });
    });

    resetFiltersBtn.addEventListener('click', () => {
      state.area = 'all';
      state.search = '';
      $('searchInput').value = '';
      Object.keys(state.filters).forEach((k) => (state.filters[k] = false));
      $('areaChips').querySelectorAll('.chip').forEach((c) => c.classList.toggle('active', c.dataset.area === 'all'));
      document.querySelectorAll('.chip-toggle').forEach((c) => c.classList.remove('active'));
      renderList();
    });

    $('backToListBtn').addEventListener('click', () => {
      detailViewEl.hidden = true;
      listViewEl.hidden = false;
      renderList();
    });
    $('clearSelectionBtn').addEventListener('click', clearSelection);
    $('hudClearBtn').addEventListener('click', clearSelection);
    $('hudDetailsBtn').addEventListener('click', openSelectedDetails);
    $('hudTextBtn').addEventListener('click', openSelectedDetails);
    $('hudTextBtn').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openSelectedDetails();
      }
    });
    $('hudFitBtn').addEventListener('click', () => {
      state.focusedRouteKey = null;
      refreshRouteSources();
      fitCurrentSelection();
    });
    $('copyLinkBtn').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(window.location.href);
        showToast('Share link copied');
      } catch (_) {
        showToast('Copy URL from address bar');
      }
    });

    // Layers toggle (popover on desktop, bottom sheet on mobile)
    layersFabEl.addEventListener('click', () => setLayersOpen(!state.layersOpen));
    $('layersDoneBtn').addEventListener('click', () => setLayersOpen(false));
    layersBackdropEl.addEventListener('click', () => setLayersOpen(false));

    document.querySelectorAll('[data-layer]').forEach((input) => {
      input.addEventListener('change', (e) => {
        const key = e.target.dataset.layer;
        state.layersVisible[key] = e.target.checked;
        if (key === 'lodging' || key === 'resorts') {
          applyMarkerVisibility();
        } else if (key === 'stations' && map.getLayer('stations-circle')) {
          map.setLayoutProperty('stations-circle', 'visibility', e.target.checked ? 'visible' : 'none');
        } else if (key === 'districts' && map.getLayer('districts-circle')) {
          map.setLayoutProperty('districts-circle', 'visibility', e.target.checked ? 'visible' : 'none');
        } else if (key === 'warnings') {
          const vis = e.target.checked ? 'visible' : 'none';
          if (map.getLayer('warnings-circle')) map.setLayoutProperty('warnings-circle', 'visibility', vis);
          if (map.getLayer('warnings-symbol')) map.setLayoutProperty('warnings-symbol', 'visibility', vis);
        }
      });
    });

    document.querySelectorAll('[data-basemap]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.basemap;
        if (next === state.basemap) return;
        state.basemap = next;
        document.querySelectorAll('[data-basemap]').forEach((b) => b.classList.toggle('active', b === btn));
        map.setStyle(STYLES[next]);
      });
    });

    // Info modal
    const modal = $('infoModal');
    const openModal = () => (modal.hidden = false);
    const closeModal = () => (modal.hidden = true);
    $('openInfoBtn').addEventListener('click', openModal);
    $('snowBannerBtn').addEventListener('click', openModal);
    $('closeInfoBtn').addEventListener('click', closeModal);
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (!modal.hidden) closeModal();
        else if (state.layersOpen) setLayersOpen(false);
        else if (state.selectedId) clearSelection();
      }
    });

    $('mobileToggleBtn').addEventListener('click', () => {
      setMobileView(workspaceEl.dataset.mobileView === 'map' ? 'list' : 'map');
    });
    $('mobileSheetFab').addEventListener('click', () => {
      if (state.selectedType && state.selectedId) openSelectedDetails();
      else setMobileView('list');
    });

    window.addEventListener('hashchange', () => {
      if (!restoreFromHash()) clearSelection();
    });
    window.addEventListener('resize', () => {
      layersBackdropEl.hidden = !(state.layersOpen && isMobile());
    });

    // Tap empty map area to deselect active stay/resort
    map.on('click', (e) => {
      if (!state.selectedType || !state.selectedId) return;
      const target = e.originalEvent?.target;
      if (
        target &&
        target.closest &&
        target.closest('.maplibregl-marker, .maplibregl-popup, .maplibregl-ctrl, .map-top-stack, .map-bottom-dock, .layers-panel')
      ) {
        return;
      }
      const interactiveLayers = [
        'routes-line',
        'route-labels-layer',
        'stations-circle',
        'districts-circle',
        'warnings-circle',
        'warnings-symbol',
      ].filter((id) => map.getLayer(id));
      if (interactiveLayers.length && map.queryRenderedFeatures(e.point, { layers: interactiveLayers }).length > 0) {
        return;
      }
      clearSelection();
    });
  }

  function restoreFromHash() {
    const hash = window.location.hash || '';
    if (hash.startsWith('#stay=')) {
      const id = decodeURIComponent(hash.slice(6));
      if (state.facilities.some((f) => f.id === id)) {
        selectFacility(id, { focusMap: true, openDetail: true });
        return true;
      }
    } else if (hash.startsWith('#resort=')) {
      const id = decodeURIComponent(hash.slice(8));
      if (state.resorts.some((r) => r.id === id)) {
        selectResort(id, { focusMap: true, openDetail: true });
        return true;
      }
    }
    return false;
  }

  async function init() {
    bindEvents();

    const styleLoadPromise = new Promise((resolve) => {
      if (map.isStyleLoaded()) resolve();
      else map.once('load', resolve);
    });

    map.on('style.load', () => {
      if (mapReady) ensureMapLayers();
    });

    try {
      const [facRes, poiRes, routeRes] = await Promise.all([
        fetch('data/facilities.json'),
        fetch('data/pois.json'),
        fetch('data/routes.json'),
        styleLoadPromise,
      ]);
      if (!facRes.ok || !poiRes.ok || !routeRes.ok) {
        throw new Error('Failed to load trip data JSON files');
      }
      const facData = await facRes.json();
      const poiData = await poiRes.json();
      const routeData = await routeRes.json();

      state.facilities = Array.isArray(facData) ? facData : facData.facilities || [];
      state.resorts = poiData.resorts || [];
      state.stations = poiData.stations || [];
      state.districts = poiData.districts || [];
      state.warnings = poiData.warnings || [];

      const routes = Array.isArray(routeData) ? routeData : routeData.routes || [];
      for (const r of routes) {
        state.routesByPair.set(`${r.facility_id}__${r.resort_id}`, r);
      }

      if (poiData.snow_banner) {
        $('snowBannerText').innerHTML = `<strong>Dec 28 Snow:</strong> ${escapeHtml(poiData.snow_banner)}`;
      }

      mapReady = true;
      ensureMapLayers();
      buildDomMarkers();
      populateModalSnowCards();
      renderList();

      if (!restoreFromHash()) {
        fitOverview();
      }
    } catch (err) {
      console.error(err);
      resultsCountEl.textContent = 'Error loading data';
      cardListEl.innerHTML = `<div class="empty-state">Unable to load map data. Please refresh.</div>`;
    }
  }

  init();
})();
