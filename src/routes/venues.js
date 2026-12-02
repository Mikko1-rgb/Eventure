import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Router } from 'express';
import { query } from '../db.js';
import { requireUser } from '../auth.js';
import { httpError, requireFields, toInt } from '../lib.js';
import { broadcastAnalytics } from '../notify.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const router = Router();

// --- free OpenStreetMap nearby venue discovery (Nominatim + Overpass) ------

const OSM_USER_AGENT = 'Eventure/1.0 (open-source hackathon project)';
const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];
const DISCOVER_CACHE_TTL_MS = 10 * 60 * 1000;
const discoverCache = new Map();

function haversineMeters(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function normalizeWebsite(raw) {
  const value = String(raw ?? '').trim();
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return value;
  if (/^[a-z0-9.-]+\.[a-z]{2,}/i.test(value)) return `https://${value}`;
  return null;
}

function classifyOsmVenue(tags = {}) {
  const amenity = tags.amenity;
  if (amenity === 'conference_centre' || amenity === 'events_venue') {
    return { category: 'conference', categoryLabel: 'Conference & Events' };
  }
  if (amenity === 'community_centre' || amenity === 'arts_centre' || amenity === 'theatre') {
    return { category: 'community_arts', categoryLabel: 'Community & Arts' };
  }
  if (amenity === 'coworking_space') {
    return { category: 'coworking', categoryLabel: 'Coworking' };
  }
  if (tags.tourism === 'hotel') {
    return { category: 'hotel', categoryLabel: 'Hotel' };
  }
  return { category: 'other', categoryLabel: 'Venue' };
}

function formatOsmAddress(tags = {}) {
  const street = [tags['addr:housenumber'], tags['addr:street']].filter(Boolean).join(' ').trim();
  const city = tags['addr:city'] || tags['addr:town'] || tags['addr:suburb'] || tags['addr:village'] || '';
  const postcode = tags['addr:postcode'] || '';
  const full = [street, city, postcode].filter(Boolean).join(', ');
  return { address: full || tags['addr:full'] || null, city: city || null };
}

async function geocodePlace(q) {
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`;
  const res = await fetch(url, {
    headers: { 'User-Agent': OSM_USER_AGENT, Accept: 'application/json' },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw httpError(502, 'Could not geocode that location right now');
  const results = await res.json();
  const hit = results?.[0];
  if (!hit) throw httpError(404, `Could not find a location matching "${q}"`);
  return {
    lat: Number(hit.lat),
    lon: Number(hit.lon),
    label: hit.display_name || q,
  };
}

function boundingBox(lat, lon, radiusMeters) {
  const latDelta = radiusMeters / 111320;
  const lonDelta = radiusMeters / (111320 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  return {
    south: lat - latDelta,
    west: lon - lonDelta,
    north: lat + latDelta,
    east: lon + lonDelta,
  };
}

async function fetchOverpass(lat, lon, radius) {
  const { south, west, north, east } = boundingBox(lat, lon, radius);
  const bbox = `${south.toFixed(5)},${west.toFixed(5)},${north.toFixed(5)},${east.toFixed(5)}`;
  // Exact tag clauses + bbox on nodes/ways execute ~10x faster than regex+around+relations.
  const overpassQuery = `
[out:json][timeout:8][bbox:${bbox}];
(
  nw["amenity"="events_venue"];
  nw["amenity"="conference_centre"];
  nw["amenity"="community_centre"];
  nw["amenity"="arts_centre"];
  nw["amenity"="theatre"];
  nw["amenity"="coworking_space"];
  nw["tourism"="hotel"];
);
out center 50;
`.trim();

  const queryEndpoint = async (endpoint) => {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'User-Agent': OSM_USER_AGENT,
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: `data=${encodeURIComponent(overpassQuery)}`,
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) throw new Error(`Overpass HTTP ${res.status}`);
    const json = await res.json();
    if (!Array.isArray(json?.elements)) throw new Error('Invalid Overpass payload');
    return json;
  };

  try {
    return await Promise.any(OVERPASS_ENDPOINTS.map(queryEndpoint));
  } catch {
    return null;
  }
}

async function fetchNominatimFallback(lat, lon, radius) {
  const { south, west, north, east } = boundingBox(lat, lon, radius);
  const viewbox = `${west.toFixed(5)},${north.toFixed(5)},${east.toFixed(5)},${south.toFixed(5)}`;
  const terms = [
    ['conference center', 'conference', 'Conference & Events'],
    ['theatre', 'community_arts', 'Community & Arts'],
    ['hotel', 'hotel', 'Hotel'],
  ];

  const elements = [];
  for (const [term, category, categoryLabel] of terms) {
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&extratags=1&bounded=1&limit=10&viewbox=${encodeURIComponent(viewbox)}&q=${encodeURIComponent(term)}`;
      const res = await fetch(url, {
        headers: { 'User-Agent': OSM_USER_AGENT, Accept: 'application/json' },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) continue;
      const hits = await res.json();
      for (const hit of hits ?? []) {
        const extra = hit.extratags ?? {};
        const addr = hit.address ?? {};
        const name = String(hit.name || hit.display_name?.split(',')[0] || '').trim();
        if (!name) continue;
        elements.push({
          type: hit.osm_type || 'node',
          id: hit.osm_id || hit.place_id,
          lat: Number(hit.lat),
          lon: Number(hit.lon),
          tags: {
            name,
            _category: category,
            _categoryLabel: categoryLabel,
            'addr:housenumber': addr.house_number,
            'addr:street': addr.road,
            'addr:city': addr.city || addr.town || addr.suburb,
            'addr:postcode': addr.postcode,
            phone: extra.phone || extra['contact:phone'],
            email: extra.email || extra['contact:email'],
            website: extra.website || extra['contact:website'],
            capacity: extra.capacity,
          },
        });
      }
    } catch {
      // Continue with remaining free OSM queries
    }
  }
  return { elements };
}

router.get('/discover', requireUser(), async (req, res) => {
  const q = String(req.query.q ?? '').trim();
  const rawLat = req.query.lat !== undefined ? Number(req.query.lat) : null;
  const rawLon = req.query.lon !== undefined ? Number(req.query.lon) : null;
  const radius = Math.min(15000, Math.max(500, toInt(req.query.radius, 3000)));

  let center;
  if (Number.isFinite(rawLat) && Number.isFinite(rawLon)) {
    center = { lat: rawLat, lon: rawLon, label: q || `${rawLat.toFixed(3)}, ${rawLon.toFixed(3)}` };
  } else if (q) {
    center = await geocodePlace(q);
  } else {
    throw httpError(400, 'Enter a city or area, or share your location to discover venues');
  }

  const cacheKey = `${center.lat.toFixed(3)},${center.lon.toFixed(3)},${radius}`;
  const cached = discoverCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return res.json({ ...cached.payload, cached: true });
  }

  let data = await fetchOverpass(center.lat, center.lon, radius);
  if (!data || (data.elements?.length ?? 0) === 0) {
    data = await fetchNominatimFallback(center.lat, center.lon, radius);
  }
  if (!data) {
    return res.status(503).json({ error: 'OpenStreetMap venue search is busy right now. Please try again.' });
  }

  const seen = new Set();
  const venues = [];

  for (const el of data?.elements ?? []) {
    const tags = el.tags ?? {};
    const name = String(tags.name ?? '').trim();
    if (!name) continue;

    const elLat = el.lat ?? el.center?.lat;
    const elLon = el.lon ?? el.center?.lon;
    if (!Number.isFinite(elLat) || !Number.isFinite(elLon)) continue;

    const distanceMeters = haversineMeters(center.lat, center.lon, elLat, elLon);
    if (distanceMeters > radius * 1.25) continue;

    const dedupeKey = `${name.toLowerCase()}@${elLat.toFixed(3)},${elLon.toFixed(3)}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const { category, categoryLabel } = tags._category
      ? { category: tags._category, categoryLabel: tags._categoryLabel }
      : classifyOsmVenue(tags);
    const { address, city } = formatOsmAddress(tags);
    const parsedCap = Number.parseInt(tags.capacity, 10);
    const phone = String(tags.phone || tags['contact:phone'] || '').trim() || null;
    const email = String(tags.email || tags['contact:email'] || '').trim() || null;
    const website = normalizeWebsite(tags.website || tags['contact:website'] || tags.url);

    venues.push({
      osmId: `${el.type}/${el.id}`,
      name,
      category,
      categoryLabel,
      address,
      city,
      lat: elLat,
      lon: elLon,
      distanceMeters,
      capacity: Number.isFinite(parsedCap) && parsedCap > 0 ? parsedCap : null,
      phone,
      email,
      website,
      osmUrl: `https://www.openstreetmap.org/${el.type}/${el.id}`,
    });
  }

  // Prefer venues with real reach-out info and closer distance first.
  venues.sort((a, b) => {
    const aHasContact = a.email || a.phone || a.website ? 1 : 0;
    const bHasContact = b.email || b.phone || b.website ? 1 : 0;
    if (aHasContact !== bHasContact) return bHasContact - aHasContact;
    return a.distanceMeters - b.distanceMeters;
  });

  const payload = {
    center,
    radius,
    venues: venues.slice(0, 48),
    attribution: 'OpenStreetMap contributors',
  };

  if (discoverCache.size >= 80) {
    const oldestKey = discoverCache.keys().next().value;
    if (oldestKey) discoverCache.delete(oldestKey);
  }
  discoverCache.set(cacheKey, { expiresAt: Date.now() + DISCOVER_CACHE_TTL_MS, payload });

  res.json({ ...payload, cached: false });
});

// --- scan client/public/venues/ for .glb / .gltf 3D venue shell models ----

router.get('/models', requireUser(), (_req, res) => {
  const dirs = [
    path.join(here, '..', '..', 'client', 'public', 'venues'),
    path.join(here, '..', '..', 'public', 'venues'),
  ];
  const found = new Map();
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    for (const file of fs.readdirSync(dir)) {
      if (!/\.(glb|gltf)$/i.test(file)) continue;
      if (found.has(file)) continue;
      const label = file
        .replace(/\.(glb|gltf)$/i, '')
        .replace(/[-_]+/g, ' ')
        .replace(/\b\w/g, (ch) => ch.toUpperCase());
      found.set(file, { name: file, label, url: `/venues/${encodeURIComponent(file)}` });
    }
  }
  res.json({ models: [...found.values()] });
});

// --- workspace venues CRUD + 3D layout_config persistence ------------------

const ALLOWED_ITEM_TYPES = new Set(['chair_row', 'chair', 'round_table', 'rect_table', 'stage', 'desk']);

function defaultLayoutForVenue(venue = {}) {
  const name = String(venue.name ?? '').toLowerCase();
  const cap = Number(venue.capacity ?? 0);

  if (/studio|workshop|kestrel/.test(name) || (cap > 0 && cap <= 80)) {
    return {
      modelUrl: '',
      roomWidth: 18,
      roomDepth: 15,
      items: [
        { id: 'stage-1', type: 'stage', x: 0, z: -5.5, rotation: 0, label: 'Podium', width: 6.4, depth: 2.4 },
        { id: 't1', type: 'rect_table', x: -4.2, z: -1.6, rotation: 0, label: 'T1', seatCount: 6, width: 2.6, depth: 1.1, tier: 'vip' },
        { id: 't2', type: 'rect_table', x: 4.2, z: -1.6, rotation: 0, label: 'T2', seatCount: 6, width: 2.6, depth: 1.1, tier: 'vip' },
        { id: 't3', type: 'rect_table', x: -4.2, z: 1.8, rotation: 0, label: 'T3', seatCount: 6, width: 2.6, depth: 1.1, tier: 'standard' },
        { id: 't4', type: 'rect_table', x: 4.2, z: 1.8, rotation: 0, label: 'T4', seatCount: 6, width: 2.6, depth: 1.1, tier: 'standard' },
        { id: 'desk-1', type: 'desk', x: 0, z: 6.2, rotation: 0, label: 'Check-In', width: 2.8, depth: 0.85 },
      ],
    };
  }
  if (/foundry|expo/.test(name)) {
    return {
      modelUrl: '',
      roomWidth: 24,
      roomDepth: 18,
      items: [
        { id: 'stage-1', type: 'stage', x: 0, z: -6.8, rotation: 0, label: 'Main Stage', width: 9.6, depth: 3.0 },
        { id: 'rt-1', type: 'round_table', x: -4.4, z: -2.2, rotation: 0, label: 'T1', seatCount: 6, radius: 1.0, tier: 'vip' },
        { id: 'rt-2', type: 'round_table', x: 4.4, z: -2.2, rotation: 0, label: 'T2', seatCount: 6, radius: 1.0, tier: 'vip' },
        { id: 'rt-3', type: 'round_table', x: -7.2, z: 1.8, rotation: 0, label: 'T3', seatCount: 6, radius: 1.0, tier: 'standard' },
        { id: 'rt-4', type: 'round_table', x: 0, z: 1.8, rotation: 0, label: 'T4', seatCount: 6, radius: 1.0, tier: 'standard' },
        { id: 'rt-5', type: 'round_table', x: 7.2, z: 1.8, rotation: 0, label: 'T5', seatCount: 6, radius: 1.0, tier: 'standard' },
        { id: 'rt-6', type: 'round_table', x: -4.4, z: 5.2, rotation: 0, label: 'T6', seatCount: 6, radius: 1.0, tier: 'standard' },
        { id: 'rt-7', type: 'round_table', x: 4.4, z: 5.2, rotation: 0, label: 'T7', seatCount: 6, radius: 1.0, tier: 'standard' },
        { id: 'desk-1', type: 'desk', x: 0, z: 7.8, rotation: 0, label: 'Check-In', width: 3.4, depth: 0.9 },
      ],
    };
  }
  return {
    modelUrl: '',
    roomWidth: 22,
    roomDepth: 18,
    items: [
      { id: 'stage-1', type: 'stage', x: 0, z: -6.8, rotation: 0, label: 'Main Stage', width: 10.5, depth: 3.2 },
      { id: 'row-vip', type: 'chair_row', x: 0, z: -3.2, rotation: 0, label: 'VIP', seatCount: 10, rowCount: 1, spacing: 0.92, tier: 'vip' },
      { id: 'block-l', type: 'chair_row', x: -4.4, z: 1.0, rotation: 0.08, label: 'A', seatCount: 6, rowCount: 6, spacing: 0.9, tier: 'standard' },
      { id: 'block-r', type: 'chair_row', x: 4.4, z: 1.0, rotation: -0.08, label: 'G', seatCount: 6, rowCount: 6, spacing: 0.9, tier: 'standard' },
      { id: 'desk-1', type: 'desk', x: 0, z: 7.4, rotation: 0, label: 'Check-In', width: 3.6, depth: 0.9 },
    ],
  };
}

function sanitizeLayoutConfig(raw) {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw httpError(400, 'layout_config must be an object');
  }

  const rawModel = String(raw.modelUrl ?? '').trim();
  const modelUrl = rawModel && rawModel.startsWith('/venues/') && !rawModel.includes('..') ? rawModel.slice(0, 200) : '';
  const roomWidth = Math.min(60, Math.max(10, Number(raw.roomWidth) || 22));
  const roomDepth = Math.min(60, Math.max(10, Number(raw.roomDepth) || 18));

  if (!Array.isArray(raw.items)) {
    throw httpError(400, 'layout_config.items must be an array');
  }
  if (raw.items.length > 200) {
    throw httpError(400, 'layout_config supports up to 200 elements');
  }

  const items = raw.items.map((item, idx) => {
    if (!item || typeof item !== 'object') throw httpError(400, 'Invalid layout item');
    const type = String(item.type ?? '');
    if (!ALLOWED_ITEM_TYPES.has(type)) throw httpError(400, `Unknown venue item type: ${type}`);
    return {
      id: String(item.id || `item-${idx + 1}`).slice(0, 64),
      type,
      x: Math.min(35, Math.max(-35, Number(item.x) || 0)),
      z: Math.min(35, Math.max(-35, Number(item.z) || 0)),
      rotation: Number.isFinite(Number(item.rotation)) ? Number(item.rotation) : 0,
      label: String(item.label ?? '').trim().slice(0, 32) || `Item ${idx + 1}`,
      seatCount: Math.max(1, Math.min(24, toInt(item.seatCount, 6))),
      rowCount: Math.max(1, Math.min(12, toInt(item.rowCount, 1))),
      spacing: Math.min(2.0, Math.max(0.65, Number(item.spacing) || 0.9)),
      tier: item.tier === 'vip' ? 'vip' : 'standard',
      width: Math.min(24, Math.max(1.2, Number(item.width) || (type === 'stage' ? 9 : 2.6))),
      depth: Math.min(12, Math.max(0.6, Number(item.depth) || (type === 'stage' ? 3 : 1.1))),
      radius: Math.min(2.4, Math.max(0.6, Number(item.radius) || 1.0)),
    };
  });

  return { modelUrl, roomWidth, roomDepth, items };
}

function hydrateVenue(row) {
  if (!row) return row;
  const saved = row.layout_config && Array.isArray(row.layout_config.items) ? row.layout_config : null;
  return {
    ...row,
    layout_config: saved ?? defaultLayoutForVenue(row),
  };
}

router.get('/', requireUser(), async (req, res) => {
  const { rows } = await query(`
    select v.*,
      (select count(*) from events e where e.venue_id = v.id)::int as event_count,
      (select count(*) from events e where e.venue_id = v.id and e.ends_at > now())::int as upcoming_count
    from venues v
    order by v.name
  `);
  res.json({ venues: rows.map(hydrateVenue) });
});

router.post('/', requireUser('admin'), async (req, res) => {
  const body = req.body ?? {};
  requireFields(body, ['name']);
  const rawLayout = body.layoutConfig ?? body.layout_config;
  const layoutConfig = rawLayout === undefined ? null : sanitizeLayoutConfig(rawLayout);

  const { rows } = await query(
    `insert into venues (name, address, city, capacity, contact_name, contact_phone, hourly_rate_cents, notes, layout_config)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb) returning *`,
    [
      String(body.name).trim(),
      body.address ?? null,
      body.city ?? null,
      toInt(body.capacity, 0),
      body.contactName ?? null,
      body.contactPhone ?? null,
      toInt(body.hourlyRateCents, 0),
      body.notes ?? null,
      layoutConfig ? JSON.stringify(layoutConfig) : null,
    ],
  );
  await broadcastAnalytics();
  res.status(201).json({ venue: hydrateVenue(rows[0]) });
});

router.patch('/:id', requireUser('admin'), async (req, res) => {
  const body = req.body ?? {};
  const hasLayout = Object.hasOwn(body, 'layoutConfig') || Object.hasOwn(body, 'layout_config');
  const rawLayout = body.layoutConfig ?? body.layout_config;
  const layoutConfig = hasLayout ? sanitizeLayoutConfig(rawLayout) : null;

  const { rows } = await query(
    `update venues set
       name = coalesce($2, name),
       address = coalesce($3, address),
       city = coalesce($4, city),
       capacity = coalesce($5, capacity),
       contact_name = coalesce($6, contact_name),
       contact_phone = coalesce($7, contact_phone),
       hourly_rate_cents = coalesce($8, hourly_rate_cents),
       notes = coalesce($9, notes),
       layout_config = case when $10::boolean then $11::jsonb else layout_config end
     where id = $1 returning *`,
    [
      req.params.id,
      body.name ?? null,
      body.address ?? null,
      body.city ?? null,
      body.capacity === undefined ? null : toInt(body.capacity, 0),
      body.contactName ?? null,
      body.contactPhone ?? null,
      body.hourlyRateCents === undefined ? null : toInt(body.hourlyRateCents, 0),
      body.notes ?? null,
      hasLayout,
      layoutConfig ? JSON.stringify(layoutConfig) : null,
    ],
  );
  if (!rows[0]) throw httpError(404, 'Venue not found');
  res.json({ venue: hydrateVenue(rows[0]) });
});

router.delete('/:id', requireUser('admin'), async (req, res) => {
  const { rowCount } = await query('delete from venues where id = $1', [req.params.id]);
  if (rowCount === 0) throw httpError(404, 'Venue not found');
  await broadcastAnalytics();
  res.json({ ok: true });
});

export default router;
