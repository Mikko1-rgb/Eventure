import crypto from 'node:crypto';

export function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

export function slugify(value) {
  const base = String(value ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return base || 'event';
}

// A short, human-readable code that a printed badge or a phone can carry.
export function ticketCode() {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  let out = '';
  for (const byte of bytes) out += alphabet[byte % alphabet.length];
  return `EVT-${out}`;
}

export function toInt(value, fallback = 0) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function requireFields(body, fields) {
  const missing = fields.filter((field) => body?.[field] === undefined || body?.[field] === null || body?.[field] === '');
  if (missing.length > 0) throw httpError(400, `Missing required field${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}`);
}

export function parseDate(value, label) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw httpError(400, `${label} is not a valid date`);
  return date;
}

export const EVENT_STATUSES = ['draft', 'published', 'live', 'completed', 'cancelled'];
export const TICKET_TYPES = ['general', 'vip', 'student', 'speaker', 'press', 'staff'];
export const BUDGET_CATEGORIES = ['venue', 'catering', 'av', 'marketing', 'staffing', 'logistics', 'other'];
export const EVENT_CATEGORIES = ['conference', 'workshop', 'meetup', 'festival', 'concert', 'expo', 'sports', 'other'];

export function countSeatsInLayout(layout) {
  if (!layout || typeof layout !== 'object' || !Array.isArray(layout.items)) return 0;
  let total = 0;
  for (const item of layout.items) {
    if (!item || typeof item !== 'object') continue;
    if (item.type === 'chair_row') {
      const cols = Math.max(1, Math.min(24, Number(item.seatCount) || 8));
      const rows = Math.max(1, Math.min(12, Number(item.rowCount) || 1));
      total += cols * rows;
    } else if (item.type === 'chair') {
      total += 1;
    } else if (item.type === 'round_table' || item.type === 'rect_table') {
      total += Math.max(2, Math.min(12, Number(item.seatCount) || 6));
    }
  }
  return total;
}

// Lightweight zero-dependency sliding-window rate limiter keyed by client IP.
export function rateLimit({ windowMs = 15 * 60 * 1000, max = 30, message = 'Too many requests, try again shortly' } = {}) {
  const hits = new Map();

  return (req, res, next) => {
    const now = Date.now();
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const windowStart = now - windowMs;

    if (hits.size > 500) {
      for (const [key, timestamps] of hits) {
        if (timestamps.length === 0 || timestamps[timestamps.length - 1] <= windowStart) {
          hits.delete(key);
        }
      }
    }

    const recent = (hits.get(ip) ?? []).filter((ts) => ts > windowStart);
    if (recent.length >= max) {
      const retryAfter = Math.max(1, Math.ceil((recent[0] + windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfter));
      return res.status(429).json({ error: message });
    }

    recent.push(now);
    hits.set(ip, recent);
    return next();
  };
}
