// Shared deterministic 3D venue floorplan schema, seat generator, and starter templates.
// Every bookable chair resolves to a stable, human-readable { seatId, seatLabel }.

export const ITEM_TYPES = [
  { id: 'chair_row', label: 'Chair Row', defaultSeats: 8 },
  { id: 'chair', label: 'Single Chair', defaultSeats: 1 },
  { id: 'round_table', label: 'Round Table', defaultSeats: 6 },
  { id: 'rect_table', label: 'Rect Table', defaultSeats: 6 },
  { id: 'stage', label: 'Main Stage', defaultSeats: 0 },
  { id: 'desk', label: 'Check-In Desk', defaultSeats: 0 },
];

export const STARTER_TEMPLATES = [
  {
    id: 'theater_80',
    label: 'Theater 80',
    description: 'Main stage, VIP front row, twin seating blocks & check-in desk',
    build: () => ({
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
    }),
  },
  {
    id: 'workshop_tables',
    label: 'Workshop Tables',
    description: 'Presenter stage & 6 rectangular collaboration tables (36 seats)',
    build: () => ({
      modelUrl: '',
      roomWidth: 18,
      roomDepth: 15,
      items: [
        { id: 'stage-1', type: 'stage', x: 0, z: -5.5, rotation: 0, label: 'Podium', width: 6.4, depth: 2.4 },
        { id: 't1', type: 'rect_table', x: -4.2, z: -1.6, rotation: 0, label: 'T1', seatCount: 6, width: 2.6, depth: 1.1, tier: 'vip' },
        { id: 't2', type: 'rect_table', x: 4.2, z: -1.6, rotation: 0, label: 'T2', seatCount: 6, width: 2.6, depth: 1.1, tier: 'vip' },
        { id: 't3', type: 'rect_table', x: -4.2, z: 1.8, rotation: 0, label: 'T3', seatCount: 6, width: 2.6, depth: 1.1, tier: 'standard' },
        { id: 't4', type: 'rect_table', x: 4.2, z: 1.8, rotation: 0, label: 'T4', seatCount: 6, width: 2.6, depth: 1.1, tier: 'standard' },
        { id: 't5', type: 'rect_table', x: -4.2, z: 5.0, rotation: 0, label: 'T5', seatCount: 6, width: 2.6, depth: 1.1, tier: 'standard' },
        { id: 't6', type: 'rect_table', x: 4.2, z: 5.0, rotation: 0, label: 'T6', seatCount: 6, width: 2.6, depth: 1.1, tier: 'standard' },
        { id: 'desk-1', type: 'desk', x: 0, z: 6.4, rotation: 0, label: 'Check-In', width: 2.8, depth: 0.85 },
      ],
    }),
  },
  {
    id: 'gala_round_tables',
    label: 'Gala Round Tables',
    description: 'Stage + 8 banquet round tables with 6 seats each (48 seats)',
    build: () => ({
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
        { id: 'rt-6', type: 'round_table', x: -7.2, z: 5.4, rotation: 0, label: 'T6', seatCount: 6, radius: 1.0, tier: 'standard' },
        { id: 'rt-7', type: 'round_table', x: 0, z: 5.4, rotation: 0, label: 'T7', seatCount: 6, radius: 1.0, tier: 'standard' },
        { id: 'rt-8', type: 'round_table', x: 7.2, z: 5.4, rotation: 0, label: 'T8', seatCount: 6, radius: 1.0, tier: 'standard' },
        { id: 'desk-1', type: 'desk', x: 0, z: 7.8, rotation: 0, label: 'Check-In', width: 3.4, depth: 0.9 },
      ],
    }),
  },
  {
    id: 'concert_hall',
    label: 'Concert Hall',
    description: 'Wide concert stage, VIP balcony front rows & 80 arena seats',
    build: () => ({
      modelUrl: '',
      roomWidth: 26,
      roomDepth: 20,
      items: [
        { id: 'stage-1', type: 'stage', x: 0, z: -7.4, rotation: 0, label: 'Live Stage', width: 14.0, depth: 3.8 },
        { id: 'vip-1', type: 'chair_row', x: 0, z: -3.2, rotation: 0, label: 'V', seatCount: 12, rowCount: 2, spacing: 0.92, tier: 'vip' },
        { id: 'main-l', type: 'chair_row', x: -5.4, z: 1.8, rotation: 0.1, label: 'A', seatCount: 7, rowCount: 5, spacing: 0.92, tier: 'standard' },
        { id: 'main-r', type: 'chair_row', x: 5.4, z: 1.8, rotation: -0.1, label: 'F', seatCount: 7, rowCount: 5, spacing: 0.92, tier: 'standard' },
        { id: 'desk-1', type: 'desk', x: 0, z: 8.2, rotation: 0, label: 'Door Desk', width: 4.0, depth: 0.95 },
      ],
    }),
  },
];

function nextRowLabel(baseLabel, offset) {
  const clean = String(baseLabel || 'A').trim().toUpperCase();
  if (offset === 0) return clean;
  if (/^[A-Z]$/.test(clean)) {
    const code = clean.charCodeAt(0) + offset;
    if (code <= 90) return String.fromCharCode(code);
    return `${clean}${offset + 1}`;
  }
  return `${clean}${offset + 1}`;
}

function cleanSlug(value) {
  return String(value ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'S';
}

function rotatePoint(lx, lz, cx, cz, rot) {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  return {
    x: cx + lx * c - lz * s,
    z: cz + lx * s + lz * c,
  };
}

export function normalizeVenue3DLayout(raw, venue = {}) {
  if (raw && typeof raw === 'object' && Array.isArray(raw.items)) {
    return {
      modelUrl: typeof raw.modelUrl === 'string' ? raw.modelUrl : '',
      roomWidth: Math.min(60, Math.max(10, Number(raw.roomWidth) || 22)),
      roomDepth: Math.min(60, Math.max(10, Number(raw.roomDepth) || 18)),
      items: raw.items.map((item, idx) => ({
        id: String(item.id || `item-${idx + 1}`),
        type: item.type || 'chair_row',
        x: Number.isFinite(Number(item.x)) ? Number(item.x) : 0,
        z: Number.isFinite(Number(item.z)) ? Number(item.z) : 0,
        rotation: Number.isFinite(Number(item.rotation)) ? Number(item.rotation) : 0,
        label: String(item.label ?? '').trim() || `Item ${idx + 1}`,
        seatCount: Math.max(1, Math.min(24, Number(item.seatCount) || 6)),
        rowCount: Math.max(1, Math.min(12, Number(item.rowCount) || 1)),
        spacing: Math.max(0.65, Math.min(2.0, Number(item.spacing) || 0.9)),
        tier: item.tier === 'vip' ? 'vip' : 'standard',
        width: Math.max(1.2, Math.min(24, Number(item.width) || (item.type === 'stage' ? 9 : 2.6))),
        depth: Math.max(0.6, Math.min(12, Number(item.depth) || (item.type === 'stage' ? 3 : 1.1))),
        radius: Math.max(0.6, Math.min(2.4, Number(item.radius) || 1.0)),
      })),
    };
  }

  // Deterministic template fallback for venues without saved 3D items yet.
  const name = String(venue?.name ?? '').toLowerCase();
  const cap = Number(venue?.capacity ?? 0);
  if (/studio|workshop|kestrel/.test(name) || (cap > 0 && cap <= 80)) {
    return STARTER_TEMPLATES[1].build();
  }
  if (/pier|warehouse|concert/.test(name) || cap >= 600) {
    return STARTER_TEMPLATES[3].build();
  }
  if (/foundry|expo/.test(name)) {
    return STARTER_TEMPLATES[2].build();
  }
  return STARTER_TEMPLATES[0].build();
}

// Deterministically expand layout items into world-space chairs & furniture geometry descriptors.
export function expandVenueLayout(layout) {
  const normalized = normalizeVenue3DLayout(layout);
  const seats = [];
  const tables = [];
  const stages = [];
  const desks = [];
  const usedIds = new Set();

  const uniqueSeatId = (preferred) => {
    let candidate = preferred;
    let n = 2;
    while (usedIds.has(candidate)) {
      candidate = `${preferred}-${n}`;
      n += 1;
    }
    usedIds.add(candidate);
    return candidate;
  };

  for (const item of normalized.items) {
    const rot = Number(item.rotation) || 0;
    const tier = item.tier === 'vip' ? 'vip' : 'standard';

    if (item.type === 'chair_row') {
      const cols = Math.max(1, Math.min(24, Number(item.seatCount) || 8));
      const rows = Math.max(1, Math.min(12, Number(item.rowCount) || 1));
      const colSpacing = Math.max(0.65, Math.min(2.0, Number(item.spacing) || 0.9));
      const rowSpacing = Math.max(0.95, colSpacing * 1.2);
      const totalW = (cols - 1) * colSpacing;
      const totalD = (rows - 1) * rowSpacing;

      for (let r = 0; r < rows; r += 1) {
        const rowLbl = nextRowLabel(item.label || 'A', r);
        const lz = -totalD / 2 + r * rowSpacing;
        for (let c = 0; c < cols; c += 1) {
          const lx = -totalW / 2 + c * colSpacing;
          const pos = rotatePoint(lx, lz, item.x, item.z, rot);
          const seatNum = c + 1;
          const seatId = uniqueSeatId(`row-${cleanSlug(rowLbl)}-${seatNum}`);
          seats.push({
            seatId,
            seatLabel: `Row ${rowLbl} · Seat ${seatNum}`,
            itemId: item.id,
            tier,
            x: pos.x,
            y: 0,
            z: pos.z,
            rotationY: Math.PI - rot,
          });
        }
      }
    } else if (item.type === 'chair') {
      const lbl = String(item.label || 'S1').trim();
      const seatId = uniqueSeatId(`chair-${cleanSlug(lbl)}`);
      seats.push({
        seatId,
        seatLabel: `Seat ${lbl}`,
        itemId: item.id,
        tier,
        x: item.x,
        y: 0,
        z: item.z,
        rotationY: Math.PI - rot,
      });
    } else if (item.type === 'round_table') {
      const count = Math.max(2, Math.min(12, Number(item.seatCount) || 6));
      const radius = Math.max(0.7, Math.min(2.2, Number(item.radius) || 1.0));
      const chairOrbit = radius + 0.56;
      const tblLabel = String(item.label || 'T1').trim();
      const prettyTbl = tblLabel.replace(/^T(\d+)$/i, '$1');

      tables.push({
        kind: 'round',
        itemId: item.id,
        label: tblLabel,
        tier,
        x: item.x,
        z: item.z,
        rotationY: -rot,
        radius,
      });

      for (let i = 0; i < count; i += 1) {
        const angle = (i / count) * Math.PI * 2;
        const lx = Math.cos(angle) * chairOrbit;
        const lz = Math.sin(angle) * chairOrbit;
        const pos = rotatePoint(lx, lz, item.x, item.z, rot);
        // Chair faces inward toward the center of the table
        const faceAngle = Math.atan2(item.x - pos.x, item.z - pos.z);
        const seatNum = i + 1;
        const seatId = uniqueSeatId(`table-${cleanSlug(tblLabel)}-${seatNum}`);
        seats.push({
          seatId,
          seatLabel: `Table ${prettyTbl} · Seat ${seatNum}`,
          itemId: item.id,
          tier,
          x: pos.x,
          y: 0,
          z: pos.z,
          rotationY: faceAngle,
        });
      }
    } else if (item.type === 'rect_table') {
      const count = Math.max(2, Math.min(12, Number(item.seatCount) || 6));
      const w = Math.max(1.4, Math.min(5.0, Number(item.width) || 2.6));
      const d = Math.max(0.75, Math.min(2.0, Number(item.depth) || 1.1));
      const tblLabel = String(item.label || 'T1').trim();
      const prettyTbl = tblLabel.replace(/^T(\d+)$/i, '$1');

      tables.push({
        kind: 'rect',
        itemId: item.id,
        label: tblLabel,
        tier,
        x: item.x,
        z: item.z,
        rotationY: -rot,
        width: w,
        depth: d,
      });

      const perSide = Math.ceil(count / 2);
      let placed = 0;
      for (const side of [-1, 1]) {
        const sideCount = side === -1 ? perSide : count - perSide;
        if (sideCount <= 0) continue;
        const span = Math.max(0, w - 0.8);
        for (let i = 0; i < sideCount; i += 1) {
          const lx = sideCount === 1 ? 0 : -span / 2 + (i / (sideCount - 1)) * span;
          const lz = side * (d / 2 + 0.52);
          const pos = rotatePoint(lx, lz, item.x, item.z, rot);
          const faceAngle = Math.atan2(item.x - pos.x, item.z - pos.z);
          placed += 1;
          const seatId = uniqueSeatId(`table-${cleanSlug(tblLabel)}-${placed}`);
          seats.push({
            seatId,
            seatLabel: `Table ${prettyTbl} · Seat ${placed}`,
            itemId: item.id,
            tier,
            x: pos.x,
            y: 0,
            z: pos.z,
            rotationY: faceAngle,
          });
        }
      }
    } else if (item.type === 'stage') {
      stages.push({
        itemId: item.id,
        label: item.label || 'Stage',
        x: item.x,
        z: item.z,
        rotationY: -rot,
        width: Math.max(2.5, Number(item.width) || 9.5),
        depth: Math.max(1.5, Number(item.depth) || 3.0),
      });
    } else if (item.type === 'desk') {
      desks.push({
        itemId: item.id,
        label: item.label || 'Check-In Desk',
        x: item.x,
        z: item.z,
        rotationY: -rot,
        width: Math.max(1.4, Number(item.width) || 3.2),
        depth: Math.max(0.6, Number(item.depth) || 0.9),
      });
    }
  }

  return {
    layout: normalized,
    seats,
    tables,
    stages,
    desks,
    totalSeats: seats.length,
  };
}

export function countLayoutSeats(layout) {
  if (!layout || !Array.isArray(layout.items)) return 0;
  return expandVenueLayout(layout).totalSeats;
}

export function getItemFootprint(item) {
  if (item.type === 'stage' || item.type === 'desk' || item.type === 'rect_table') {
    return {
      width: Number(item.width) || 3,
      depth: Number(item.depth) || 1.5,
    };
  }
  if (item.type === 'round_table') {
    const r = (Number(item.radius) || 1.0) + 0.85;
    return { width: r * 2, depth: r * 2 };
  }
  if (item.type === 'chair_row') {
    const cols = Number(item.seatCount) || 8;
    const rows = Number(item.rowCount) || 1;
    const sp = Number(item.spacing) || 0.9;
    return { width: Math.max(1.0, cols * sp), depth: Math.max(1.0, rows * sp * 1.2) };
  }
  return { width: 1.0, depth: 1.0 };
}
