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

  const state = {
    facilities: [],
    resorts: [],
    stations: [],
    districts: [],
    warnings: [],
    routesByPair: new Map(), // `${facId}__${resortId}` -> route
    driveMode: 'winter', // 'winter' | 'dry'
    area: 'all',
    filters: {
      freeCancel: false,
      fits4: false,
      under100k: false,
      noHeightLimit: false,
    },
    search: '',
    sort: 'avg',
    selectedType: null, // 'facility' | 'resort' | null
    selectedId: null,
    galleryIdx: 0,
    basemap: 'topo',
    hoveredKey: null,
    layersVisible: {
      lodging: true,
      resorts: true,
      stations: true,
      districts: true,
      warnings: true,
    },
  };

  // DOM references
  const $ = (id) => document.getElementById(id);
  const cardListEl = $('cardList');
  const resultsCountEl = $('resultsCount');
  const resetFiltersBtn = $('resetFiltersBtn');
  const listViewEl = $('listView');
  const detailViewEl = $('detailView');
  const detailBodyEl = $('detailBody');
  const selectionHudEl = $('selectionHud');
  const hudTitleEl = $('hudTitle');
  const hudSubtitleEl = $('hudSubtitle');
  const workspaceEl = document.querySelector('.workspace');
  const mobileToggleLabelEl = $('mobileToggleLabel');
  const mobileSheetFabTextEl = $('mobileSheetFabText');

  // Map setup
  const map = L.map('map', {
    center: [36.74, 138.24],
    zoom: 10,
    zoomControl: true,
  });

  const BASEMAPS = {
    topo: L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
      {
        attribution:
          'Tiles &copy; Esri &mdash; Esri, HERE, Garmin, GeoTechnologies, OpenStreetMap contributors',
        maxZoom: 18,
      }
    ),
    pale: L.tileLayer(
      'https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png',
      {
        attribution:
          '&copy; <a href="https://maps.gsi.go.jp/development/ichiran.html">Geospatial Information Authority of Japan (GSI)</a>',
        minZoom: 5,
        maxZoom: 18,
      }
    ),
    osm: L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19,
    }),
  };
  BASEMAPS.topo.addTo(map);

  const layerGroups = {
    routesCasing: L.layerGroup().addTo(map),
    routes: L.layerGroup().addTo(map),
    routeLabels: L.layerGroup().addTo(map),
    stations: L.layerGroup().addTo(map),
    districts: L.layerGroup().addTo(map),
    warnings: L.layerGroup().addTo(map),
    resorts: L.layerGroup().addTo(map),
    lodging: L.layerGroup().addTo(map),
  };

  const facilityMarkers = new Map();
  const resortMarkers = new Map();
  const activeRouteLayers = new Map(); // key -> { casing, line, label }

  // Helpers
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

  function driveColor(minutes) {
    if (minutes <= 30) return '#059669';
    if (minutes <= 60) return '#0284c7';
    if (minutes <= 90) return '#d97706';
    return '#e11d48';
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

  function routeTime(route) {
    if (!route) return null;
    return state.driveMode === 'winter' ? route.winter_min : route.base_min;
  }

  function facilityDriveStats(fac) {
    const times = state.resorts
      .map((r) => routeTime(getRoute(fac.id, r.id)))
      .filter((t) => typeof t === 'number');
    if (!times.length) return { avg: 999, min: 999, closestResort: null };
    const avg = Math.round(times.reduce((a, b) => a + b, 0) / times.length);
    let min = Infinity;
    let closestResort = null;
    for (const r of state.resorts) {
      const t = routeTime(getRoute(fac.id, r.id));
      if (typeof t === 'number' && t < min) {
        min = t;
        closestResort = r;
      }
    }
    return { avg, min, closestResort };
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
      setTimeout(() => map.invalidateSize(), 240);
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
        if (state.filters.under100k && f.split_jpy > 100000) return false;
        if (state.filters.noHeightLimit && !f.no_height_limit) return false;
        if (q) {
          const hay = [
            f.name,
            f.name_jp,
            f.area_label,
            f.parking,
            f.room_summary,
            f.features,
            f.address,
          ]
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
    return (
      state.area !== 'all' ||
      state.search.trim() !== '' ||
      Object.values(state.filters).some(Boolean)
    );
  }

  // Render Sidebar List
  function renderList() {
    const list = getFilteredFacilities();
    resultsCountEl.textContent = `Showing ${list.length} of ${state.facilities.length} stays`;
    mobileSheetFabTextEl.textContent = `Browse ${list.length} Stays`;
    resetFiltersBtn.hidden = !hasActiveFilters();

    const filteredIds = new Set(list.map((f) => f.id));
    for (const [id, marker] of facilityMarkers.entries()) {
      const el = marker.getElement()?.querySelector('.marker-lodging');
      if (!el) continue;
      if (state.selectedType === 'facility') {
        el.classList.toggle('selected', state.selectedId === id);
        el.classList.toggle('dimmed', state.selectedId !== id);
      } else if (state.selectedType === 'resort') {
        el.classList.remove('selected');
        el.classList.toggle('dimmed', !filteredIds.has(id));
      } else {
        el.classList.remove('selected');
        el.classList.toggle('dimmed', !filteredIds.has(id));
      }
    }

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
          <button type="button" class="stay-card ${isSelected ? 'selected' : ''}" data-facility-id="${escapeHtml(f.id)}">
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
                <div class="stay-sub">${escapeHtml(f.room_summary || f.distance_note || '')}</div>
              </div>
              <div class="stay-badges">
                ${f.free_cancel ? '<span class="mini-badge green">Free Cancel</span>' : '<span class="mini-badge amber">Check Cancel</span>'}
                ${f.fits_4_plus ? '<span class="mini-badge violet">Fits 4+</span>' : ''}
                ${f.no_height_limit ? '<span class="mini-badge blue">No H-Limit</span>' : ''}
                ${f.height_warning ? `<span class="mini-badge rose">${escapeHtml(f.height_warning)}</span>` : ''}
              </div>
              <div class="stay-card-footer">
                <div class="price-block">
                  <div class="price-split">${yen(f.split_jpy)} <span>/ea</span></div>
                  <div class="price-total">${yen(f.total_jpy)} total · 4n</div>
                </div>
                <div class="drive-summary">
                  <span class="drive-pill" style="background:${col}">${formatMins(stats.min)} min</span>
                  <span class="drive-avg">Avg ${formatMins(stats.avg)}</span>
                </div>
              </div>
            </div>
          </button>
        `;
      })
      .join('');

    cardListEl.querySelectorAll('.stay-card').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectFacility(btn.dataset.facilityId, { focusMap: true });
      });
    });
  }

  // Create Map Markers
  function buildMarkers() {
    layerGroups.lodging.clearLayers();
    layerGroups.resorts.clearLayers();
    layerGroups.stations.clearLayers();
    layerGroups.districts.clearLayers();
    layerGroups.warnings.clearLayers();
    facilityMarkers.clear();
    resortMarkers.clear();

    // Lodging markers
    for (const f of state.facilities) {
      const icon = L.divIcon({
        className: '',
        html: `<div class="marker-lodging" title="${escapeHtml(f.name)}">${yenShort(f.split_jpy)}</div>`,
        iconSize: [0, 0],
      });
      const m = L.marker([f.lat, f.lng], { icon, zIndexOffset: 200 });
      m.on('click', () => selectFacility(f.id, { focusMap: true }));
      m.bindTooltip(
        `<strong>${escapeHtml(f.name)}</strong><br/>${yen(f.split_jpy)} ea (${yen(f.total_jpy)} total) · ★ ${f.rating}`,
        { direction: 'top', offset: [0, -14], opacity: 0.96 }
      );
      m.addTo(layerGroups.lodging);
      facilityMarkers.set(f.id, m);
    }

    // Ski Resorts (apply tiny pixel offsets where two bases sit <3km apart so labels never collide)
    const RESORT_ANCHORS = {
      'hakuba-happo-one': [10, 16],
      'hakuba-goryu': [-12, -12],
      'ryuoo-ski-park': [0, 12],
      'shiga-kogen': [0, -10],
    };
    for (const r of state.resorts) {
      const shortName = r.short_name || r.name.replace(/ Ski Resort| Mountain Resort| Onsen/gi, '');
      const icon = L.divIcon({
        className: '',
        html: `<div class="marker-resort" title="${escapeHtml(r.name)}"><span>⛷</span><span>${escapeHtml(shortName)}</span></div>`,
        iconSize: [0, 0],
        iconAnchor: RESORT_ANCHORS[r.id] || [0, 0],
      });
      const m = L.marker([r.lat, r.lng], { icon, zIndexOffset: 340 });
      m.on('click', () => selectResort(r.id, { focusMap: true }));
      m.bindTooltip(
        `<strong>${escapeHtml(r.name)}</strong><br/>Snow: ${escapeHtml(r.snow_depth || 'See notes')} · Pass: ${escapeHtml(r.lift_pass || '—')}`,
        { direction: 'top', offset: [0, -16], opacity: 0.96 }
      );
      m.addTo(layerGroups.resorts);
      resortMarkers.set(r.id, m);
    }

    // Stations
    for (const s of state.stations) {
      const icon = L.divIcon({
        className: '',
        html: `<div class="marker-station" title="${escapeHtml(s.name)}">R</div>`,
        iconSize: [0, 0],
      });
      const m = L.marker([s.lat, s.lng], { icon, zIndexOffset: 100 });
      m.bindPopup(
        `<div class="popup-title">${escapeHtml(s.name)}</div>
         ${s.name_jp ? `<div class="popup-sub">${escapeHtml(s.name_jp)}</div>` : ''}
         <div>${escapeHtml(s.description || '')}</div>`
      );
      m.addTo(layerGroups.stations);
    }

    // Food & Onsen Districts
    for (const d of state.districts) {
      const emoji = d.kind === 'onsen' ? '♨' : d.kind === 'temple' ? '⛩' : d.kind === 'monkey' ? '🐒' : '🍜';
      const icon = L.divIcon({
        className: '',
        html: `<div class="marker-district" title="${escapeHtml(d.name)}">${emoji}</div>`,
        iconSize: [0, 0],
      });
      const m = L.marker([d.lat, d.lng], { icon, zIndexOffset: 90 });
      const highlightsHtml =
        Array.isArray(d.highlights) && d.highlights.length
          ? `<ul class="popup-list">${d.highlights.map((h) => `<li>${escapeHtml(h)}</li>`).join('')}</ul>`
          : '';
      m.bindPopup(
        `<div class="popup-title">${escapeHtml(d.name)}</div>
         ${d.name_jp ? `<div class="popup-sub">${escapeHtml(d.name_jp)}</div>` : ''}
         <div>${escapeHtml(d.description || '')}</div>
         ${highlightsHtml}`
      );
      m.addTo(layerGroups.districts);
    }

    // Warnings (Last Gas / Route 292)
    for (const w of state.warnings) {
      const icon = L.divIcon({
        className: '',
        html: `<div class="marker-warning" title="${escapeHtml(w.name)}">!</div>`,
        iconSize: [0, 0],
      });
      const m = L.marker([w.lat, w.lng], { icon, zIndexOffset: 400 });
      m.bindPopup(
        `<div class="popup-title">${escapeHtml(w.name)}</div>
         ${w.name_jp ? `<div class="popup-sub">${escapeHtml(w.name_jp)}</div>` : ''}
         <div class="popup-warn">${escapeHtml(w.description || '')}</div>`
      );
      m.addTo(layerGroups.warnings);
    }

    $('countLodging').textContent = `(${state.facilities.length})`;
    $('countResorts').textContent = `(${state.resorts.length})`;
    $('countStations').textContent = `(${state.stations.length})`;
    $('countDistricts').textContent = `(${state.districts.length})`;
  }

  // Clear routes
  function clearRoutes() {
    layerGroups.routesCasing.clearLayers();
    layerGroups.routes.clearLayers();
    layerGroups.routeLabels.clearLayers();
    activeRouteLayers.clear();
  }

  function highlightRouteKey(key) {
    state.hoveredKey = key;
    for (const [k, obj] of activeRouteLayers.entries()) {
      const active = key === k;
      if (obj.line) {
        obj.line.setStyle({
          weight: active ? 6.5 : key ? 3 : 4.2,
          opacity: active ? 1 : key ? 0.35 : 0.88,
        });
        if (active) obj.line.bringToFront();
      }
      if (obj.casing) {
        obj.casing.setStyle({
          weight: active ? 9.5 : key ? 4.5 : 6.8,
          opacity: active ? 0.95 : key ? 0.2 : 0.8,
        });
        if (active) obj.casing.bringToFront();
      }
      if (obj.label) {
        const el = obj.label.getElement()?.querySelector('.drive-map-label');
        if (el) el.classList.toggle('highlight', active);
        obj.label.setZIndexOffset(active ? 900 : 500);
      }
    }
    detailBodyEl.querySelectorAll('.route-row').forEach((row) => {
      row.classList.toggle('hovered', row.dataset.routeKey === key);
    });
  }

  function pickLabelPoint(coords, fallbackLatLng, frac = 0.72) {
    if (!Array.isArray(coords) || coords.length < 2) return fallbackLatLng;
    const idx = Math.min(coords.length - 1, Math.max(1, Math.floor(coords.length * frac)));
    return coords[idx];
  }

  // Draw Routes for Selected Facility or Resort
  function drawSelectionRoutes(fit = false) {
    clearRoutes();

    if (!state.selectedType || !state.selectedId) {
      selectionHudEl.hidden = true;
      for (const marker of resortMarkers.values()) {
        marker.getElement()?.querySelector('.marker-resort')?.classList.remove('selected', 'dimmed');
      }
      renderList();
      return;
    }

    const boundsPts = [];

    if (state.selectedType === 'facility') {
      const fac = state.facilities.find((f) => f.id === state.selectedId);
      if (!fac) return;
      boundsPts.push([fac.lat, fac.lng]);

      hudTitleEl.textContent = fac.name;
      hudSubtitleEl.textContent = `Showing 7 routes · ${state.driveMode === 'winter' ? 'Winter Est.' : 'Dry OSRM'} · ${yen(fac.split_jpy)}/ea`;
      selectionHudEl.hidden = false;

      // Update resort pin styles
      for (const [id, marker] of resortMarkers.entries()) {
        const el = marker.getElement()?.querySelector('.marker-resort');
        if (el) el.classList.remove('selected', 'dimmed');
      }

      for (const r of state.resorts) {
        const route = getRoute(fac.id, r.id);
        if (!route) continue;
        const mins = routeTime(route);
        const col = driveColor(mins);
        const coords = route.coords && route.coords.length >= 2 ? route.coords : [[fac.lat, fac.lng], [r.lat, r.lng]];
        const key = `${fac.id}__${r.id}`;

        const casing = L.polyline(coords, {
          color: '#ffffff',
          weight: 6.8,
          opacity: 0.85,
          lineCap: 'round',
          lineJoin: 'round',
          interactive: false,
        }).addTo(layerGroups.routesCasing);

        const line = L.polyline(coords, {
          color: col,
          weight: 4.2,
          opacity: 0.88,
          dashArray: route.fallback ? '7 6' : null,
          lineCap: 'round',
          lineJoin: 'round',
        }).addTo(layerGroups.routes);

        line.on('mouseover', () => highlightRouteKey(key));
        line.on('mouseout', () => highlightRouteKey(null));
        line.on('click', () => selectResort(r.id, { focusMap: true }));

        const labelCoord = pickLabelPoint(coords, [r.lat, r.lng], 0.56);
        const label = L.marker(labelCoord, {
          icon: L.divIcon({
            className: '',
            html: `<div class="drive-map-label" style="background:${col}">${formatMins(mins)}<span class="label-km"> · ${Math.round(route.distance_km)}km</span>${route.fallback ? '*' : ''}</div>`,
            iconSize: [0, 0],
          }),
          zIndexOffset: 500,
        }).addTo(layerGroups.routeLabels);
        label.on('mouseover', () => highlightRouteKey(key));
        label.on('mouseout', () => highlightRouteKey(null));
        label.on('click', () => selectResort(r.id, { focusMap: true }));

        activeRouteLayers.set(key, { casing, line, label });
        boundsPts.push([r.lat, r.lng]);
      }
    } else if (state.selectedType === 'resort') {
      const resort = state.resorts.find((r) => r.id === state.selectedId);
      if (!resort) return;
      boundsPts.push([resort.lat, resort.lng]);

      hudTitleEl.textContent = resort.name;
      hudSubtitleEl.textContent = `Routes from all ${state.facilities.length} stays · ${state.driveMode === 'winter' ? 'Winter Est.' : 'Dry OSRM'}`;
      selectionHudEl.hidden = false;

      for (const [id, marker] of resortMarkers.entries()) {
        const el = marker.getElement()?.querySelector('.marker-resort');
        if (!el) continue;
        el.classList.toggle('selected', id === resort.id);
        el.classList.toggle('dimmed', id !== resort.id);
      }

      for (const f of state.facilities) {
        const route = getRoute(f.id, resort.id);
        if (!route) continue;
        const mins = routeTime(route);
        const col = driveColor(mins);
        const coords = route.coords && route.coords.length >= 2 ? route.coords : [[f.lat, f.lng], [resort.lat, resort.lng]];
        const key = `${f.id}__${resort.id}`;

        const casing = L.polyline(coords, {
          color: '#ffffff',
          weight: 5.2,
          opacity: 0.72,
          lineCap: 'round',
          lineJoin: 'round',
          interactive: false,
        }).addTo(layerGroups.routesCasing);

        const line = L.polyline(coords, {
          color: col,
          weight: 3.2,
          opacity: 0.76,
          dashArray: route.fallback ? '7 6' : null,
          lineCap: 'round',
          lineJoin: 'round',
        }).addTo(layerGroups.routes);

        line.on('mouseover', () => highlightRouteKey(key));
        line.on('mouseout', () => highlightRouteKey(null));
        line.on('click', () => selectFacility(f.id, { focusMap: true }));

        const labelCoord = pickLabelPoint(coords, [f.lat, f.lng], 0.42);
        const label = L.marker(labelCoord, {
          icon: L.divIcon({
            className: '',
            html: `<div class="drive-map-label" style="background:${col}">${formatMins(mins)}</div>`,
            iconSize: [0, 0],
          }),
          zIndexOffset: 500,
        }).addTo(layerGroups.routeLabels);
        label.on('mouseover', () => highlightRouteKey(key));
        label.on('mouseout', () => highlightRouteKey(null));
        label.on('click', () => selectFacility(f.id, { focusMap: true }));

        activeRouteLayers.set(key, { casing, line, label });
        boundsPts.push([f.lat, f.lng]);
      }
    }

    if (fit && boundsPts.length >= 2) {
      const isDesktop = window.innerWidth > 900;
      map.fitBounds(L.latLngBounds(boundsPts), {
        paddingTopLeft: isDesktop ? [58, 76] : [54, 108],
        paddingBottomRight: isDesktop ? [218, 78] : [48, 120],
        maxZoom: 12,
        animate: true,
      });
    }

    // Update marker highlight state
    for (const [id, marker] of facilityMarkers.entries()) {
      const el = marker.getElement()?.querySelector('.marker-lodging');
      if (!el) continue;
      if (state.selectedType === 'facility') {
        el.classList.toggle('selected', id === state.selectedId);
        el.classList.toggle('dimmed', id !== state.selectedId);
      } else {
        el.classList.remove('selected', 'dimmed');
      }
    }
  }

  // Render Facility Detail Panel
  function renderFacilityDetail(fac) {
    const photos = fac.photos && fac.photos.length ? fac.photos : [FALLBACK_SVG];
    if (state.galleryIdx >= photos.length) state.galleryIdx = 0;

    const routesSorted = state.resorts
      .map((r) => ({ resort: r, route: getRoute(fac.id, r.id) }))
      .filter((x) => x.route)
      .sort((a, b) => routeTime(a.route) - routeTime(b.route));

    const altHtml = fac.alt_option
      ? `<div class="price-card-alt"><strong>Alternate config:</strong> ${escapeHtml(fac.alt_option)}</div>`
      : '';

    detailBodyEl.innerHTML = `
      <div class="gallery-wrap">
        <img id="detailHeroImg" src="${escapeHtml(photos[state.galleryIdx])}" alt="${escapeHtml(fac.name)}" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='${FALLBACK_SVG}'" />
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
          ${fac.free_cancel ? '<span class="mini-badge green">Free Cancel</span>' : '<span class="mini-badge amber">Check Cancellation</span>'}
          ${fac.fits_4_plus ? '<span class="mini-badge violet">Fits 4+</span>' : ''}
          ${fac.no_height_limit ? '<span class="mini-badge blue">No Height Limit</span>' : ''}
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
            ? `<div class="info-row">
                 <span class="info-row-label">Highlights</span>
                 <span class="info-row-val">${escapeHtml(fac.features)}</span>
               </div>`
            : ''
        }
        ${
          fac.address
            ? `<div class="info-row">
                 <span class="info-row-label">Address</span>
                 <span class="info-row-val">${escapeHtml(fac.address)}</span>
               </div>`
            : ''
        }
      </div>

      <div>
        <div class="section-title-row">
          <h3>Drive Times to All 7 Ski Resorts</h3>
          <span>${state.driveMode === 'winter' ? 'Winter Est.' : 'Dry OSRM'} · Fastest first</span>
        </div>
        <div class="route-table">
          ${routesSorted
            .map(({ resort, route }) => {
              const mins = routeTime(route);
              const altMins = state.driveMode === 'winter' ? route.base_min : route.winter_min;
              const altLabel = state.driveMode === 'winter' ? `Dry ${formatMins(altMins)}` : `Winter ${formatMins(altMins)}`;
              const col = driveColor(mins);
              const key = `${fac.id}__${resort.id}`;
              return `
                <button type="button" class="route-row" data-route-key="${escapeHtml(key)}" data-resort-id="${escapeHtml(resort.id)}">
                  <span class="route-dot" style="background:${col}"></span>
                  <div class="route-row-main">
                    <div class="route-row-name">${escapeHtml(resort.name)}</div>
                    <div class="route-row-meta">${route.distance_km.toFixed(1)} km · ${escapeHtml(resort.snow_depth || '')}${route.fallback ? ' · est. fallback' : ''}</div>
                  </div>
                  <div class="route-row-time">
                    <div class="route-row-min" style="color:${col}">${formatMins(mins)}</div>
                    <div class="route-row-sub">${altLabel}</div>
                  </div>
                </button>
              `;
            })
            .join('')}
        </div>
      </div>

      <div class="cta-row">
        <a class="primary-cta" href="${escapeHtml(safeUrl(fac.booking_url))}" target="_blank" rel="noopener noreferrer">
          Open on Booking.com ↗
        </a>
      </div>
    `;

    // Gallery handlers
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

    // Route row hover & click
    detailBodyEl.querySelectorAll('.route-row').forEach((row) => {
      row.addEventListener('mouseenter', () => highlightRouteKey(row.dataset.routeKey));
      row.addEventListener('mouseleave', () => highlightRouteKey(null));
      row.addEventListener('click', () => selectResort(row.dataset.resortId, { focusMap: true }));
    });
  }

  // Render Resort Detail Panel
  function renderResortDetail(resort) {
    const staysSorted = state.facilities
      .map((f) => ({ fac: f, route: getRoute(f.id, resort.id) }))
      .filter((x) => x.route)
      .sort((a, b) => routeTime(a.route) - routeTime(b.route));

    detailBodyEl.innerHTML = `
      <div class="detail-header">
        <h2>⛷ ${escapeHtml(resort.name)}</h2>
        ${resort.name_jp ? `<p class="detail-jp-name">${escapeHtml(resort.name_jp)}</p>` : ''}
        <div class="detail-badges">
          <span class="mini-badge blue">${escapeHtml(resort.region || 'Nagano / Niigata')}</span>
          ${resort.elevation ? `<span class="mini-badge">${escapeHtml(resort.elevation)}</span>` : ''}
        </div>
      </div>

      <div class="resort-stat-grid">
        <div class="stat-tile">
          <div class="stat-tile-label">Snow Depth (Dec 28)</div>
          <div class="stat-tile-val">${escapeHtml(resort.snow_depth || 'Check site')}</div>
          <div class="stat-tile-sub">${escapeHtml(resort.snow_status || 'Early season report')}</div>
        </div>
        <div class="stat-tile">
          <div class="stat-tile-label">1-Day Lift Pass</div>
          <div class="stat-tile-val">${escapeHtml(resort.lift_pass || '—')}</div>
          <div class="stat-tile-sub">${escapeHtml(resort.lift_note || 'Adult 1-day ref')}</div>
        </div>
      </div>

      ${
        resort.description
          ? `<div class="detail-info-grid">
               <div class="info-row" style="grid-template-columns:1fr">
                 <span class="info-row-val">${escapeHtml(resort.description)}</span>
               </div>
             </div>`
          : ''
      }

      <div>
        <div class="section-title-row">
          <h3>Drive Times from All ${staysSorted.length} Stays</h3>
          <span>${state.driveMode === 'winter' ? 'Winter Est.' : 'Dry OSRM'} · Fastest first</span>
        </div>
        <div class="route-table">
          ${staysSorted
            .map(({ fac, route }) => {
              const mins = routeTime(route);
              const col = driveColor(mins);
              const key = `${fac.id}__${resort.id}`;
              return `
                <button type="button" class="route-row" data-route-key="${escapeHtml(key)}" data-fac-id="${escapeHtml(fac.id)}">
                  <span class="route-dot" style="background:${col}"></span>
                  <div class="route-row-main">
                    <div class="route-row-name">${escapeHtml(fac.name)}</div>
                    <div class="route-row-meta">${yen(fac.split_jpy)}/ea · ★ ${fac.rating} · ${route.distance_km.toFixed(1)} km</div>
                  </div>
                  <div class="route-row-time">
                    <div class="route-row-min" style="color:${col}">${formatMins(mins)}</div>
                    <div class="route-row-sub">${escapeHtml(fac.area_label || AREA_LABELS[fac.area])}</div>
                  </div>
                </button>
              `;
            })
            .join('')}
        </div>
      </div>

      ${
        resort.url
          ? `<div class="cta-row">
               <a class="primary-cta resort-cta" href="${escapeHtml(safeUrl(resort.url))}" target="_blank" rel="noopener noreferrer">
                 Official Resort Site ↗
               </a>
             </div>`
          : ''
      }
    `;

    detailBodyEl.querySelectorAll('.route-row').forEach((row) => {
      row.addEventListener('mouseenter', () => highlightRouteKey(row.dataset.routeKey));
      row.addEventListener('mouseleave', () => highlightRouteKey(null));
      row.addEventListener('click', () => selectFacility(row.dataset.facId, { focusMap: true }));
    });
  }

  // Selection Controllers
  function selectFacility(id, { focusMap = false } = {}) {
    const fac = state.facilities.find((f) => f.id === id);
    if (!fac) return;
    state.selectedType = 'facility';
    state.selectedId = id;
    state.galleryIdx = 0;

    listViewEl.hidden = true;
    detailViewEl.hidden = false;
    detailBodyEl.scrollTop = 0;
    renderFacilityDetail(fac);
    drawSelectionRoutes(focusMap);
    history.replaceState(null, '', `#stay=${encodeURIComponent(id)}`);
  }

  function selectResort(id, { focusMap = false } = {}) {
    const resort = state.resorts.find((r) => r.id === id);
    if (!resort) return;
    state.selectedType = 'resort';
    state.selectedId = id;

    listViewEl.hidden = true;
    detailViewEl.hidden = false;
    detailBodyEl.scrollTop = 0;
    renderResortDetail(resort);
    drawSelectionRoutes(focusMap);
    history.replaceState(null, '', `#resort=${encodeURIComponent(id)}`);
  }

  function clearSelection({ keepZoom = false } = {}) {
    state.selectedType = null;
    state.selectedId = null;
    detailViewEl.hidden = true;
    listViewEl.hidden = false;
    clearRoutes();
    selectionHudEl.hidden = true;
    history.replaceState(null, '', window.location.pathname + window.location.search);
    for (const marker of resortMarkers.values()) {
      marker.getElement()?.querySelector('.marker-resort')?.classList.remove('selected', 'dimmed');
    }
    renderList();
    if (!keepZoom) fitOverview();
  }

  function fitOverview() {
    const pts = [];
    for (const f of state.facilities) pts.push([f.lat, f.lng]);
    for (const r of state.resorts) pts.push([r.lat, r.lng]);
    if (pts.length) {
      const isDesktop = window.innerWidth > 900;
      map.fitBounds(L.latLngBounds(pts), {
        paddingTopLeft: isDesktop ? [48, 56] : [30, 62],
        paddingBottomRight: isDesktop ? [210, 74] : [30, 114],
        maxZoom: 10,
      });
    }
  }

  function populateModalSnowTable() {
    const wrap = $('modalSnowTable');
    if (!wrap) return;
    wrap.innerHTML = `
      <table class="snow-mini-table">
        <thead>
          <tr>
            <th>Resort</th>
            <th>Region</th>
            <th>Snow Depth (Dec 28)</th>
            <th>1-Day Pass</th>
            <th>Notes</th>
          </tr>
        </thead>
        <tbody>
          ${state.resorts
            .map(
              (r) => `
                <tr>
                  <td><strong>${escapeHtml(r.name)}</strong></td>
                  <td>${escapeHtml(r.region || '—')}</td>
                  <td>${escapeHtml(r.snow_depth || '—')}</td>
                  <td>${escapeHtml(r.lift_pass || '—')}</td>
                  <td>${escapeHtml(r.snow_status || r.description || '')}</td>
                </tr>
              `
            )
            .join('')}
        </tbody>
      </table>
    `;
  }

  // Event Wiring
  function bindEvents() {
    // Search & sort
    $('searchInput').addEventListener('input', (e) => {
      state.search = e.target.value;
      renderList();
    });
    $('sortSelect').addEventListener('change', (e) => {
      state.sort = e.target.value;
      renderList();
    });

    // Area chips
    $('areaChips').querySelectorAll('.chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.area = btn.dataset.area;
        $('areaChips').querySelectorAll('.chip').forEach((c) => c.classList.toggle('active', c === btn));
        renderList();
      });
    });

    // Feature toggle chips
    document.querySelectorAll('.chip-toggle').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.filter;
        state.filters[key] = !state.filters[key];
        btn.classList.toggle('active', state.filters[key]);
        renderList();
      });
    });

    // Reset filters
    resetFiltersBtn.addEventListener('click', () => {
      state.area = 'all';
      state.search = '';
      $('searchInput').value = '';
      Object.keys(state.filters).forEach((k) => (state.filters[k] = false));
      $('areaChips').querySelectorAll('.chip').forEach((c) => c.classList.toggle('active', c.dataset.area === 'all'));
      document.querySelectorAll('.chip-toggle').forEach((c) => c.classList.remove('active'));
      renderList();
    });

    // Detail view buttons
    $('backToListBtn').addEventListener('click', () => {
      detailViewEl.hidden = true;
      listViewEl.hidden = false;
      renderList();
    });
    $('clearSelectionBtn').addEventListener('click', () => clearSelection());
    $('hudClearBtn').addEventListener('click', () => clearSelection());
    $('hudFitBtn').addEventListener('click', () => drawSelectionRoutes(true));
    $('copyLinkBtn').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(window.location.href);
        showToast('Share link copied to clipboard');
      } catch (_) {
        showToast('Copy the URL from your browser address bar');
      }
    });

    // Drive mode switch
    document.querySelectorAll('[data-drive-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.driveMode = btn.dataset.driveMode;
        document.querySelectorAll('[data-drive-mode]').forEach((b) => b.classList.toggle('active', b === btn));
        $('legendModeLabel').textContent = state.driveMode === 'winter' ? '(Winter Est.)' : '(Dry OSRM)';
        if (state.selectedType === 'facility') {
          const fac = state.facilities.find((f) => f.id === state.selectedId);
          if (fac) renderFacilityDetail(fac);
          drawSelectionRoutes(false);
        } else if (state.selectedType === 'resort') {
          const r = state.resorts.find((x) => x.id === state.selectedId);
          if (r) renderResortDetail(r);
          drawSelectionRoutes(false);
        } else {
          renderList();
        }
      });
    });

    // Layers toggle
    $('layerToggleHeader').addEventListener('click', (e) => {
      const btn = e.currentTarget;
      const expanded = btn.getAttribute('aria-expanded') === 'true';
      btn.setAttribute('aria-expanded', String(!expanded));
      $('layerPanelBody').hidden = expanded;
    });

    document.querySelectorAll('[data-layer]').forEach((input) => {
      input.addEventListener('change', (e) => {
        const key = e.target.dataset.layer;
        state.layersVisible[key] = e.target.checked;
        if (e.target.checked) {
          layerGroups[key].addTo(map);
        } else {
          map.removeLayer(layerGroups[key]);
        }
      });
    });

    // Basemap switch
    document.querySelectorAll('[data-basemap]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.basemap;
        if (next === state.basemap) return;
        map.removeLayer(BASEMAPS[state.basemap]);
        BASEMAPS[next].addTo(map);
        state.basemap = next;
        document.querySelectorAll('[data-basemap]').forEach((b) => b.classList.toggle('active', b === btn));
      });
    });

    // Info modal
    const modal = $('infoModal');
    const openModal = () => {
      modal.hidden = false;
    };
    const closeModal = () => {
      modal.hidden = true;
    };
    $('openInfoBtn').addEventListener('click', openModal);
    $('snowBannerBtn').addEventListener('click', openModal);
    $('closeInfoBtn').addEventListener('click', closeModal);
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (!modal.hidden) closeModal();
        else if (state.selectedId) clearSelection();
      }
    });

    // Mobile view toggles
    $('mobileToggleBtn').addEventListener('click', () => {
      setMobileView(workspaceEl.dataset.mobileView === 'map' ? 'list' : 'map');
    });
    $('mobileSheetFab').addEventListener('click', () => setMobileView('list'));
  }

  // Deep link restore
  function restoreFromHash() {
    const hash = window.location.hash || '';
    if (hash.startsWith('#stay=')) {
      const id = decodeURIComponent(hash.slice(6));
      if (state.facilities.some((f) => f.id === id)) {
        selectFacility(id, { focusMap: true });
        return true;
      }
    } else if (hash.startsWith('#resort=')) {
      const id = decodeURIComponent(hash.slice(8));
      if (state.resorts.some((r) => r.id === id)) {
        selectResort(id, { focusMap: true });
        return true;
      }
    }
    return false;
  }

  // Boot
  async function init() {
    bindEvents();
    // Collapse Layers panel by default on mobile so more map is visible
    if (window.innerWidth <= 768) {
      $('layerToggleHeader').setAttribute('aria-expanded', 'false');
      $('layerPanelBody').hidden = true;
    }
    const updateZoomClass = () => {
      map.getContainer().classList.toggle('zoom-overview', map.getZoom() <= 10);
    };
    map.on('zoomend', updateZoomClass);
    updateZoomClass();
    try {
      const [facRes, poiRes, routeRes] = await Promise.all([
        fetch('data/facilities.json'),
        fetch('data/pois.json'),
        fetch('data/routes.json'),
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

      buildMarkers();
      populateModalSnowTable();
      renderList();

      if (!restoreFromHash()) {
        fitOverview();
      }
    } catch (err) {
      console.error(err);
      resultsCountEl.textContent = 'Error loading data';
      cardListEl.innerHTML = `<div class="empty-state">Unable to load map data files. Please refresh or check console.</div>`;
    }
  }

  init();
})();
