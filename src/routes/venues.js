import { Router } from 'express';
import { query } from '../db.js';
import { requireAdminOnly, requireUser } from '../auth.js';
import { httpError, requireFields } from '../lib.js';
import { broadcastAnalytics } from '../notify.js';

const router = Router();
const adminOnly = requireAdminOnly('Only workspace organizers can delete venues');

const OSM_USER_AGENT = 'Eventure/1.0 (open-source hackathon project)';
const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';
const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];
const DISCOVER_CACHE_TTL_MS = 10 * 60 * 1000;
const DISCOVER_CACHE_MAX = 100;
const DISCOVER_TYPES = new Set(['all', 'conference', 'community', 'hotel', 'creative']);
const discoverCache = new Map();

function nonNegativeInteger(value, label, fallback = 0) {
  if (value === undefined || value === null || value === '') return fallback;
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 0) throw httpError(400, `${label} must be a whole number zero or more`);
  return number;
}

function haversineMeters(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const earthRadius = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * earthRadius * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function readCache(key) {
  const entry = discoverCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    discoverCache.delete(key);
    return null;
  }
  return entry.value;
}

function writeCache(key, value) {
  const now = Date.now();
  if (discoverCache.size >= DISCOVER_CACHE_MAX) {
    for (const [k, entry] of discoverCache) {
      if (now > entry.expiresAt) discoverCache.delete(k);
    }
  }
  while (discoverCache.size >= DISCOVER_CACHE_MAX) {
    const oldestKey = discoverCache.keys().next().value;
    if (oldestKey === undefined) break;
    discoverCache.delete(oldestKey);
  }
  discoverCache.set(key, { value, expiresAt: now + DISCOVER_CACHE_TTL_MS });
}

function buildOverpassQuery(lat, lon, radius, type) {
  const filters = [];
  if (type === 'all') {
    filters.push(
      `nwr(around:${radius},${lat},${lon})["amenity"~"events_venue|conference_centre|community_centre|arts_centre|theatre|social_facility|coworking_space"]["name"];`,
      `nwr(around:${radius},${lat},${lon})["tourism"="hotel"]["name"];`,
    );
  } else if (type === 'conference') {
    filters.push(
      `nwr(around:${radius},${lat},${lon})["amenity"~"events_venue|conference_centre"]["name"];`,
    );
  } else if (type === 'community') {
    filters.push(
      `nwr(around:${radius},${lat},${lon})["amenity"~"community_centre|arts_centre|theatre|social_facility"]["name"];`,
    );
  } else if (type === 'hotel') {
    filters.push(
      `nwr(around:${radius},${lat},${lon})["tourism"="hotel"]["name"];`,
    );
  } else if (type === 'creative') {
    filters.push(
      `nwr(around:${radius},${lat},${lon})["amenity"~"coworking_space|arts_centre"]["name"];`,
      `nwr(around:${radius},${lat},${lon})["office"="coworking"]["name"];`,
    );
  }

  return `[out:json][timeout:10];\n(\n  ${filters.join('\n  ')}\n);\nout center tags 30;`;
}

function classifyOsmVenue(tags) {
  const amenity = tags.amenity;
  if (amenity === 'events_venue') return { category: 'Event Venue', categoryGroup: 'conference' };
  if (amenity === 'conference_centre') return { category: 'Conference Centre', categoryGroup: 'conference' };
  if (amenity === 'community_centre') return { category: 'Community Centre', categoryGroup: 'community' };
  if (amenity === 'arts_centre') return { category: 'Arts Centre', categoryGroup: 'community' };
  if (amenity === 'theatre') return { category: 'Theatre', categoryGroup: 'community' };
  if (amenity === 'social_facility') return { category: 'Social Facility', categoryGroup: 'community' };
  if (amenity === 'coworking_space' || tags.office === 'coworking') {
    return { category: 'Coworking Space', categoryGroup: 'creative' };
  }
  if (tags.tourism === 'hotel') return { category: 'Hotel', categoryGroup: 'hotel' };
  return { category: 'Venue', categoryGroup: 'all' };
}

function assembleAddress(tags) {
  const street = [tags['addr:housenumber'], tags['addr:street']].filter(Boolean).join(' ').trim();
  const unit = (tags['addr:unit'] || tags['addr:floor'] || '').trim();
  const streetLine = street && unit ? `${street}, ${unit}` : street || (tags['addr:full'] || '').trim();
  const area = (tags['addr:suburb'] || tags['addr:neighbourhood'] || tags['addr:quarter'] || '').trim();
  const city = (tags['addr:city'] || tags['addr:town'] || tags['addr:municipality'] || '').trim();
  const state = (tags['addr:state'] || tags['addr:province'] || '').trim();
  const postcode = (tags['addr:postcode'] || '').trim();

  const parts = [];
  for (const part of [streetLine, area, city, state, postcode]) {
    if (!part) continue;
    if (parts.some((existing) => existing.toLowerCase() === part.toLowerCase())) continue;
    parts.push(part);
  }
  return {
    address: parts.length > 0 ? parts.join(', ') : null,
    city: city || area || null,
  };
}

function sanitizeWebsite(raw) {
  const value = String(raw ?? '').trim();
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return value;
  if (/^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(value)) return `https://${value}`;
  return null;
}

function parseCapacity(raw) {
  if (raw === undefined || raw === null) return null;
  const match = String(raw).match(/\d+/);
  if (!match) return null;
  const value = Number.parseInt(match[0], 10);
  return Number.isSafeInteger(value) && value > 0 && value <= 1000000 ? value : null;
}

function normalizeOsmElement(element, centerLat, centerLon) {
  const tags = element?.tags ?? {};
  const name = String(tags.name ?? '').trim();
  if (!name) return null;

  const lat = element.type === 'node' ? element.lat : element.center?.lat;
  const lon = element.type === 'node' ? element.lon : element.center?.lon;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  const { category, categoryGroup } = classifyOsmVenue(tags);
  const { address, city } = assembleAddress(tags);
  const phone = String(tags['contact:phone'] || tags.phone || tags['contact:mobile'] || '').trim() || null;
  const email = String(tags['contact:email'] || tags.email || '').trim() || null;
  const website = sanitizeWebsite(tags['contact:website'] || tags.website || tags.url);
  const openingHours = String(tags.opening_hours || '').trim() || null;
  const capacity = parseCapacity(tags.capacity);
  const distanceMeters = haversineMeters(centerLat, centerLon, lat, lon);

  return {
    osmId: `${element.type}/${element.id}`,
    name,
    category,
    categoryGroup,
    address,
    city,
    lat: Number(lat.toFixed(6)),
    lon: Number(lon.toFixed(6)),
    distanceMeters,
    capacity,
    phone,
    email,
    website,
    openingHours,
    osmUrl: `https://www.openstreetmap.org/?mlat=${lat.toFixed(6)}&mlon=${lon.toFixed(6)}#map=17/${lat.toFixed(6)}/${lon.toFixed(6)}`,
  };
}

function rankVenues(venues, radius) {
  const score = (venue) => {
    let total = 0;
    if (venue.email) total += 30;
    if (venue.phone) total += 20;
    if (venue.website) total += 15;
    if (venue.address) total += 5;
    if (venue.capacity) total += 5;
    const proximity = Math.max(0, 1 - venue.distanceMeters / Math.max(radius, 1));
    total += proximity * 40;
    return total;
  };

  return [...venues].sort((a, b) => {
    const diff = score(b) - score(a);
    if (Math.abs(diff) > 0.001) return diff;
    if (a.distanceMeters !== b.distanceMeters) return a.distanceMeters - b.distanceMeters;
    return a.name.localeCompare(b.name);
  });
}

async function geocodeLocation(q) {
  const url = `${NOMINATIM_URL}?format=json&limit=1&q=${encodeURIComponent(q)}`;
  const res = await fetch(url, {
    headers: {
      'User-Agent': OSM_USER_AGENT,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    const err = new Error(`Nominatim responded with status ${res.status}`);
    err.upstreamStatus = res.status;
    throw err;
  }
  const results = await res.json();
  if (!Array.isArray(results) || results.length === 0) return null;
  const hit = results[0];
  const lat = Number(hit.lat);
  const lon = Number(hit.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  return {
    lat,
    lon,
    label: String(hit.display_name || q),
  };
}

async function queryOverpass(overpassQuery) {
  let lastError = null;
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'User-Agent': OSM_USER_AGENT,
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          Accept: 'application/json',
        },
        body: `data=${encodeURIComponent(overpassQuery)}`,
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) {
        lastError = new Error(`Overpass (${endpoint}) responded with status ${res.status}`);
        continue;
      }
      const data = await res.json();
      if (!data || !Array.isArray(data.elements)) {
        lastError = new Error(`Overpass (${endpoint}) returned unexpected payload`);
        continue;
      }
      return data.elements;
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError ?? new Error('Overpass API unavailable');
}

function normalizeNominatimVenue(item, centerLat, centerLon) {
  const name = String(item?.name || item?.display_name?.split(',')[0] || '').trim();
  if (!name) return null;
  const lat = Number(item.lat);
  const lon = Number(item.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  const extra = item.extratags ?? {};
  const addr = item.address ?? {};
  const syntheticTags = {
    ...extra,
    name,
    amenity: item.class === 'amenity' ? item.type : extra.amenity,
    tourism: item.class === 'tourism' ? item.type : extra.tourism,
    office: item.class === 'office' ? item.type : extra.office,
    'addr:housenumber': extra['addr:housenumber'] || addr.house_number,
    'addr:street': extra['addr:street'] || addr.road || addr.pedestrian,
    'addr:suburb': extra['addr:suburb'] || addr.suburb || addr.neighbourhood || addr.quarter,
    'addr:city': extra['addr:city'] || addr.city || addr.town || addr.municipality,
    'addr:state': extra['addr:state'] || addr.state || addr.province,
    'addr:postcode': extra['addr:postcode'] || addr.postcode,
  };

  const { category, categoryGroup } = classifyOsmVenue(syntheticTags);
  const { address, city } = assembleAddress(syntheticTags);
  const phone = String(extra['contact:phone'] || extra.phone || extra['contact:mobile'] || '').trim() || null;
  const email = String(extra['contact:email'] || extra.email || '').trim() || null;
  const website = sanitizeWebsite(extra['contact:website'] || extra.website || extra.url);
  const openingHours = String(extra.opening_hours || '').trim() || null;
  const capacity = parseCapacity(extra.capacity);
  const distanceMeters = haversineMeters(centerLat, centerLon, lat, lon);
  const osmType = item.osm_type || 'node';
  const osmNum = item.osm_id || `${lat.toFixed(5)}_${lon.toFixed(5)}`;

  return {
    osmId: `${osmType}/${osmNum}`,
    name,
    category,
    categoryGroup,
    address,
    city,
    lat: Number(lat.toFixed(6)),
    lon: Number(lon.toFixed(6)),
    distanceMeters,
    capacity,
    phone,
    email,
    website,
    openingHours,
    osmUrl: `https://www.openstreetmap.org/?mlat=${lat.toFixed(6)}&mlon=${lon.toFixed(6)}#map=17/${lat.toFixed(6)}/${lon.toFixed(6)}`,
  };
}

async function queryNominatimFallback(centerLat, centerLon, radius, type) {
  const deltaLat = radius / 111320;
  const cosLat = Math.max(0.1, Math.cos((centerLat * Math.PI) / 180));
  const deltaLon = radius / (111320 * cosLat);
  const viewbox = [
    (centerLon - deltaLon).toFixed(5),
    (centerLat + deltaLat).toFixed(5),
    (centerLon + deltaLon).toFixed(5),
    (centerLat - deltaLat).toFixed(5),
  ].join(',');

  const queriesByType = {
    all: ['[amenity=events_venue]', '[tourism=hotel]'],
    conference: ['[amenity=events_venue]', '[amenity=conference_centre]'],
    community: ['[amenity=community_centre]'],
    hotel: ['[tourism=hotel]'],
    creative: ['coworking'],
  };
  const terms = queriesByType[type] ?? queriesByType.all;

  const collected = [];
  let succeeded = false;
  for (let i = 0; i < terms.length; i += 1) {
    if (i > 0) await new Promise((resolve) => setTimeout(resolve, 1050));
    const url = `${NOMINATIM_URL}?format=json&addressdetails=1&extratags=1&limit=15&bounded=1&viewbox=${viewbox}&q=${encodeURIComponent(terms[i])}`;
    const res = await fetch(url, {
      headers: {
        'User-Agent': OSM_USER_AGENT,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) continue;
    const rows = await res.json();
    if (!Array.isArray(rows)) continue;
    succeeded = true;
    for (const row of rows) {
      const venue = normalizeNominatimVenue(row, centerLat, centerLon);
      if (venue && venue.distanceMeters <= radius) collected.push(venue);
    }
  }
  if (!succeeded) throw new Error('Nominatim fallback unavailable');
  return collected;
}

router.get('/', requireUser(), async (req, res) => {
  const { rows } = await query(`
    select v.*,
      (select count(*) from events e where e.venue_id = v.id)::int as event_count,
      (select count(*) from events e where e.venue_id = v.id and e.ends_at > now())::int as upcoming_count
    from venues v
    order by v.name
  `);
  res.json({ venues: rows });
});

router.get('/discover', requireUser(), async (req, res) => {
  const q = String(req.query.q ?? '').trim();
  const hasLat = req.query.lat !== undefined && req.query.lat !== '';
  const hasLon = req.query.lon !== undefined && req.query.lon !== '';

  let centerLat = null;
  let centerLon = null;
  let centerLabel = q || 'Selected location';

  if (hasLat || hasLon) {
    centerLat = Number(req.query.lat);
    centerLon = Number(req.query.lon);
    if (
      !Number.isFinite(centerLat)
      || !Number.isFinite(centerLon)
      || centerLat < -90
      || centerLat > 90
      || centerLon < -180
      || centerLon > 180
    ) {
      throw httpError(400, 'lat and lon must be valid geographic coordinates');
    }
    if (!q) centerLabel = `${centerLat.toFixed(4)}, ${centerLon.toFixed(4)}`;
  } else if (!q) {
    throw httpError(400, 'Enter a city or area, or provide lat and lon coordinates');
  }

  const rawRadius = req.query.radius === undefined || req.query.radius === '' ? 3000 : Number(req.query.radius);
  const radius = Number.isFinite(rawRadius) ? Math.min(10000, Math.max(500, Math.round(rawRadius))) : 3000;

  const type = String(req.query.type ?? 'all').trim().toLowerCase() || 'all';
  if (!DISCOVER_TYPES.has(type)) {
    throw httpError(400, 'Venue type must be one of: all, conference, community, hotel, creative');
  }

  const cacheKey = centerLat !== null
    ? `ll:${centerLat.toFixed(3)},${centerLon.toFixed(3)}|r:${radius}|t:${type}`
    : `q:${q.toLowerCase().replace(/\s+/g, ' ')}|r:${radius}|t:${type}`;

  const cached = readCache(cacheKey);
  if (cached) {
    res.setHeader('X-Cache', 'HIT');
    return res.json({ ...cached, cached: true });
  }

  if (centerLat === null) {
    let geocoded;
    try {
      geocoded = await geocodeLocation(q);
    } catch {
      return res.status(503).json({
        error: 'OpenStreetMap location search is momentarily busy. Please retry in a few seconds.',
      });
    }
    if (!geocoded) {
      return res.status(404).json({
        error: `No matching location found for "${q}". Try a city, neighborhood, or landmark.`,
      });
    }
    centerLat = geocoded.lat;
    centerLon = geocoded.lon;
    centerLabel = geocoded.label;
  }

  const seen = new Set();
  const normalized = [];
  let source = 'overpass';

  try {
    const elements = await queryOverpass(buildOverpassQuery(centerLat, centerLon, radius, type));
    for (const el of elements) {
      const venue = normalizeOsmElement(el, centerLat, centerLon);
      if (!venue || seen.has(venue.osmId)) continue;
      seen.add(venue.osmId);
      normalized.push(venue);
    }
  } catch {
    // When public Overpass instances are temporarily at capacity, fall back to
    // OpenStreetMap Nominatim bounded POI search (still 100% free & OSM).
    try {
      source = 'nominatim';
      const fallbackVenues = await queryNominatimFallback(centerLat, centerLon, radius, type);
      for (const venue of fallbackVenues) {
        if (seen.has(venue.osmId)) continue;
        seen.add(venue.osmId);
        normalized.push(venue);
      }
    } catch {
      return res.status(503).json({
        error: 'OpenStreetMap venue directory is momentarily busy or timed out. Please try again shortly.',
      });
    }
  }

  const venues = rankVenues(normalized, radius);
  const payload = {
    center: {
      lat: Number(centerLat.toFixed(6)),
      lon: Number(centerLon.toFixed(6)),
      label: centerLabel,
    },
    radius,
    type,
    source,
    venues,
  };

  writeCache(cacheKey, payload);
  res.setHeader('X-Cache', 'MISS');
  return res.json({ ...payload, cached: false });
});

router.post('/', requireUser('admin'), async (req, res) => {
  const body = req.body ?? {};
  requireFields(body, ['name']);
  const { rows } = await query(
    `insert into venues (name, address, city, capacity, contact_name, contact_phone, hourly_rate_cents, notes)
     values ($1, $2, $3, $4, $5, $6, $7, $8) returning *`,
    [
      String(body.name).trim(),
      body.address ?? null,
      body.city ?? null,
      nonNegativeInteger(body.capacity, 'Venue capacity'),
      body.contactName ?? null,
      body.contactPhone ?? null,
      nonNegativeInteger(body.hourlyRateCents, 'Hourly rate'),
      body.notes ?? null,
    ],
  );
  await broadcastAnalytics();
  res.status(201).json({ venue: rows[0] });
});

router.patch('/:id', requireUser('admin'), async (req, res) => {
  const body = req.body ?? {};
  const { rows } = await query(
    `update venues set
       name = coalesce($2, name),
       address = coalesce($3, address),
       city = coalesce($4, city),
       capacity = coalesce($5, capacity),
       contact_name = coalesce($6, contact_name),
       contact_phone = coalesce($7, contact_phone),
       hourly_rate_cents = coalesce($8, hourly_rate_cents),
       notes = coalesce($9, notes)
     where id = $1 returning *`,
    [
      req.params.id,
      body.name ?? null,
      body.address ?? null,
      body.city ?? null,
      body.capacity === undefined ? null : nonNegativeInteger(body.capacity, 'Venue capacity'),
      body.contactName ?? null,
      body.contactPhone ?? null,
      body.hourlyRateCents === undefined ? null : nonNegativeInteger(body.hourlyRateCents, 'Hourly rate'),
      body.notes ?? null,
    ],
  );
  if (!rows[0]) throw httpError(404, 'Venue not found');
  await broadcastAnalytics();
  res.json({ venue: rows[0] });
});

router.delete('/:id', requireUser('admin'), adminOnly, async (req, res) => {
  const { rowCount } = await query('delete from venues where id = $1', [req.params.id]);
  if (rowCount === 0) throw httpError(404, 'Venue not found');
  await broadcastAnalytics();
  res.json({ ok: true });
});

export default router;
