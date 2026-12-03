import { query } from './db.js';
import { httpError } from './lib.js';

export const FEEDBACK_TAGS = [
  'Smooth Check-In',
  'Great Venue',
  'Engaging Content',
  'Well Organized',
  'Would Attend Again',
];

export function validateFeedbackInput(body = {}) {
  const rating = Number(body.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw httpError(400, 'Select a star rating between 1 and 5');
  }

  const rawTags = Array.isArray(body.tags) ? body.tags : [];
  const tags = [...new Set(rawTags.map((t) => String(t ?? '').trim().slice(0, 40)).filter(Boolean))].slice(0, 6);

  const rawComment = body.comment === undefined || body.comment === null ? '' : String(body.comment).trim();
  if (rawComment.length > 600) {
    throw httpError(400, 'Comment must be 600 characters or fewer');
  }

  return {
    rating,
    tags,
    comment: rawComment || null,
  };
}

function normalizeTags(raw) {
  if (Array.isArray(raw)) return raw.filter((t) => typeof t === 'string' && t.trim());
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((t) => typeof t === 'string' && t.trim()) : [];
    } catch {
      return [];
    }
  }
  return [];
}

export async function upsertFeedback({ eventId, registrationId, rating, tags, comment }) {
  const { rows: existing } = await query('select id from event_feedback where registration_id = $1', [registrationId]);
  const isUpdate = existing.length > 0;

  const { rows } = await query(
    `insert into event_feedback (event_id, registration_id, rating, tags, comment)
     values ($1, $2, $3, $4::jsonb, $5)
     on conflict (registration_id) do update
       set rating = excluded.rating,
           tags = excluded.tags,
           comment = excluded.comment,
           updated_at = now()
     returning id, event_id, registration_id, rating, tags, comment, created_at, updated_at`,
    [eventId, registrationId, rating, JSON.stringify(tags), comment],
  );

  const row = rows[0];
  return {
    created: !isUpdate,
    feedback: {
      id: row.id,
      eventId: row.event_id,
      registrationId: row.registration_id,
      rating: row.rating,
      tags: normalizeTags(row.tags),
      comment: row.comment ?? '',
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    },
  };
}

export async function feedbackForRegistration(registrationId) {
  const { rows } = await query(
    `select id, event_id, registration_id, rating, tags, comment, created_at, updated_at
       from event_feedback
      where registration_id = $1`,
    [registrationId],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    id: row.id,
    eventId: row.event_id,
    registrationId: row.registration_id,
    rating: row.rating,
    tags: normalizeTags(row.tags),
    comment: row.comment ?? '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function feedbackSummaryForEvent(eventId) {
  const { rows } = await query(
    `select rating, tags from event_feedback where event_id = $1`,
    [eventId],
  );

  const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  const tagCounts = new Map();
  let sum = 0;

  for (const row of rows) {
    const r = Number(row.rating);
    if (r >= 1 && r <= 5) {
      distribution[r] += 1;
      sum += r;
    }
    for (const tag of normalizeTags(row.tags)) {
      tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
    }
  }

  const count = rows.length;
  const averageRating = count > 0 ? Math.round((sum / count) * 10) / 10 : null;
  const topTags = [...tagCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 6)
    .map(([tag, tagCount]) => ({ tag, count: tagCount }));

  return {
    averageRating,
    count,
    distribution,
    topTags,
  };
}

export async function feedbackListForEvent(eventId) {
  const { rows } = await query(
    `select f.id, f.rating, f.tags, f.comment, f.created_at, f.updated_at,
            r.attendee_name, r.seat_label, r.checked_in_at
       from event_feedback f
       join registrations r on r.id = f.registration_id
      where f.event_id = $1
      order by f.updated_at desc`,
    [eventId],
  );

  return rows.map((row) => ({
    id: row.id,
    rating: row.rating,
    tags: normalizeTags(row.tags),
    comment: row.comment ?? '',
    attendeeName: row.attendee_name,
    seatLabel: row.seat_label ?? null,
    checkedIn: Boolean(row.checked_in_at),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
}
