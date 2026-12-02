import { Router } from 'express';
import { query } from '../db.js';
import { requireUser } from '../auth.js';
import { httpError } from '../lib.js';
import { answerLocally } from '../assistant-local.js';

const router = Router();

const PRIMARY_MODEL = process.env.GEMINI_MODEL || 'gemini-2.0-flash';
const FALLBACK_MODELS = (process.env.GEMINI_FALLBACK_MODELS ?? 'gemini-2.0-flash-lite,gemini-2.5-flash')
  .split(',')
  .map((model) => model.trim())
  .filter(Boolean);
const MODELS = [...new Set([PRIMARY_MODEL, ...FALLBACK_MODELS])];

const FALLBACK_STATUSES = new Set([404, 429, 500, 502, 503, 504]);
const GEMINI_TIMEOUT_MS = 4500;
const OLLAMA_PROBE_MS = 450;
const OLLAMA_CHAT_MS = 6000;

const money = (cents) =>
  new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 0 }).format(
    Number(cents ?? 0) / 100,
  );

function isEnvOffline() {
  return String(process.env.AI_OFFLINE_MODE ?? '').trim().toLowerCase() === 'true';
}

function getOllamaConfig() {
  const url = String(process.env.OLLAMA_URL ?? '').trim().replace(/\/+$/, '');
  const model = String(process.env.OLLAMA_MODEL ?? '').trim();
  return url && model ? { url, model } : null;
}

async function requestGeminiModel(model, apiKey, payload, signal) {
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify(payload),
      signal,
    },
  );

  if (response.ok) {
    const data = await response.json();
    const reply = (data.candidates?.[0]?.content?.parts ?? [])
      .map((part) => part.text ?? '')
      .join('')
      .trim();
    return { ok: true, reply };
  }

  return { ok: false, status: response.status };
}

async function tryGemini(message, history, context) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;

  const contents = [
    ...history
      .filter((turn) => turn && typeof turn.text === 'string' && ['user', 'assistant'].includes(turn.role))
      .map((turn) => ({ role: turn.role === 'assistant' ? 'model' : 'user', parts: [{ text: turn.text }] })),
    { role: 'user', parts: [{ text: message }] },
  ];

  const payload = {
    systemInstruction: { parts: [{ text: `${SYSTEM_PROMPT}\n\nLIVE DATA\n${contextText(context)}` }] },
    contents,
    generationConfig: { temperature: 0.4, maxOutputTokens: 600 },
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);

  try {
    for (const model of MODELS) {
      const result = await requestGeminiModel(model, apiKey, payload, controller.signal);
      if (result.ok && result.reply) {
        return { reply: result.reply, mode: 'gemini', source: 'gemini', model, offline: false };
      }
      if (!result.ok && !FALLBACK_STATUSES.has(result.status)) {
        break;
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function tryOllama(message, history, context) {
  const config = getOllamaConfig();
  if (!config) return null;

  // Fast <500ms probe so a stopped Ollama daemon never adds noticeable latency.
  const probeController = new AbortController();
  const probeTimer = setTimeout(() => probeController.abort(), OLLAMA_PROBE_MS);
  try {
    const probe = await fetch(`${config.url}/api/tags`, { signal: probeController.signal });
    if (!probe.ok) return null;
  } catch {
    return null;
  } finally {
    clearTimeout(probeTimer);
  }

  const chatController = new AbortController();
  const chatTimer = setTimeout(() => chatController.abort(), OLLAMA_CHAT_MS);
  try {
    const messages = [
      { role: 'system', content: `${SYSTEM_PROMPT}\n\nLIVE DATA\n${contextText(context)}` },
      ...history
        .filter((turn) => turn && typeof turn.text === 'string' && ['user', 'assistant'].includes(turn.role))
        .map((turn) => ({ role: turn.role, content: turn.text })),
      { role: 'user', content: message },
    ];
    const response = await fetch(`${config.url}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: config.model, messages, stream: false }),
      signal: chatController.signal,
    });
    if (!response.ok) return null;
    const data = await response.json();
    const reply = String(data?.message?.content ?? '').trim();
    if (!reply) return null;
    return { reply, mode: 'ollama', source: 'ollama', model: config.model, offline: true };
  } catch {
    return null;
  } finally {
    clearTimeout(chatTimer);
  }
}

async function buildContext(user, message = '') {
  const ticketCodeMatch = String(message).match(/\bEVT-[A-Z0-9]{4,}\b/i)?.[0]?.toUpperCase() ?? null;
  const emailMatch = String(message).match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i)?.[0]?.toLowerCase() ?? null;

  const [events, totals, budget, eventBudgets, unpaidLines, venues, sessions, attendees, directAttendee] =
    await Promise.all([
      query(`
        select e.id, e.slug, e.title, e.status, e.category, e.starts_at, e.ends_at, e.capacity,
          v.id as venue_id, v.name as venue, v.city as venue_city,
          (select count(*) from registrations r where r.event_id = e.id and r.status <> 'cancelled')::int as registered,
          (select count(*) from registrations r where r.event_id = e.id and r.status in ('confirmed', 'pending'))::int as confirmed,
          (select count(*) from registrations r where r.event_id = e.id and r.checked_in_at is not null and r.status <> 'cancelled')::int as checked_in,
          (select count(*) from registrations r where r.event_id = e.id and r.status = 'waitlisted')::int as waitlisted,
          (select count(*) from registrations r where r.event_id = e.id and r.status = 'cancelled')::int as cancelled
        from events e left join venues v on v.id = e.venue_id
        order by case when e.ends_at > now() - interval '1 day' then 0 else 1 end, e.starts_at asc
        limit 30
      `),
      query(`
        select
          (select count(*) from events)::int as events,
          (select count(*) from registrations where status <> 'cancelled')::int as registrations,
          (select count(*) from registrations where checked_in_at is not null and status <> 'cancelled')::int as checked_in,
          (select count(*) from registrations where status = 'waitlisted')::int as waitlisted,
          (select count(*) from venues)::int as venues
      `),
      query(`
        select coalesce(sum(planned_cents), 0)::int as planned,
               coalesce(sum(actual_cents), 0)::int as actual,
               coalesce(sum(actual_cents) filter (where not paid), 0)::int as unpaid
        from budget_items
      `),
      query(`
        select e.id, e.title, e.status,
          (select count(*) from registrations r where r.event_id = e.id and r.status <> 'cancelled')::int as registered,
          (select count(*) from registrations r where r.event_id = e.id and r.checked_in_at is not null and r.status <> 'cancelled')::int as checked_in,
          coalesce(sum(b.planned_cents), 0)::int as planned,
          coalesce(sum(b.actual_cents), 0)::int as actual,
          coalesce(sum(b.actual_cents) filter (where not b.paid and b.actual_cents > 0), 0)::int as unpaid,
          count(*) filter (where not b.paid and b.actual_cents > 0)::int as unpaid_items
        from events e left join budget_items b on b.event_id = e.id
        group by e.id, e.title, e.status, e.starts_at
        order by e.starts_at desc
        limit 30
      `),
      query(`
        select b.id, b.event_id, b.label, b.category, b.planned_cents, b.actual_cents, e.title as event_title
        from budget_items b
        join events e on e.id = b.event_id
        where not b.paid and b.actual_cents > 0
        order by b.actual_cents desc
        limit 20
      `),
      query('select id, name, city, address, capacity from venues order by name limit 30'),
      query(`
        select s.id, s.event_id, s.title, s.starts_at, s.ends_at, s.room, s.speaker, e.title as event_title
          from event_sessions s
          join events e on e.id = s.event_id
         where e.status <> 'cancelled'
         order by s.starts_at asc
         limit 50
      `),
      query(`
        select r.id, r.event_id, r.attendee_name, r.attendee_email, r.company, r.ticket_type,
               r.status, r.ticket_code, r.checked_in_at, r.checked_out_at,
               e.title as event_title, e.starts_at as event_starts_at
          from registrations r
          join events e on e.id = r.event_id
         order by r.created_at desc
         limit 250
      `),
      ticketCodeMatch || emailMatch
        ? query(
            `select r.id, r.event_id, r.attendee_name, r.attendee_email, r.company, r.ticket_type,
                    r.status, r.ticket_code, r.checked_in_at, r.checked_out_at,
                    e.title as event_title, e.starts_at as event_starts_at
               from registrations r
               join events e on e.id = r.event_id
              where ($1::text is not null and upper(r.ticket_code) = $1)
                 or ($2::text is not null and lower(r.attendee_email) = $2)
              limit 5`,
            [ticketCodeMatch, emailMatch],
          )
        : Promise.resolve({ rows: [] }),
    ]);

  const seenAttendeeIds = new Set();
  const mergedAttendees = [];
  for (const row of [...directAttendee.rows, ...attendees.rows]) {
    if (seenAttendeeIds.has(row.id)) continue;
    seenAttendeeIds.add(row.id);
    mergedAttendees.push(row);
  }

  return {
    events: events.rows,
    totals: totals.rows[0],
    budget: budget.rows[0],
    eventBudgets: eventBudgets.rows,
    unpaidLines: unpaidLines.rows,
    venues: venues.rows,
    sessions: sessions.rows,
    attendees: mergedAttendees,
    user,
  };
}

function contextText(context) {
  const globalPerGuest =
    context.totals.registrations > 0 ? money(Math.round(context.budget.actual / context.totals.registrations)) : 'n/a';
  const lines = [
    `Operator: ${context.user.full_name} (${context.user.role})`,
    `Totals: ${context.totals.events} events, ${context.totals.registrations} registrations, ${context.totals.checked_in} checked in, ${context.totals.waitlisted} waitlisted, ${context.totals.venues} venues.`,
    `Budget totals: ${money(context.budget.planned)} planned, ${money(context.budget.actual)} committed (${money(context.budget.unpaid)} unpaid), ${globalPerGuest} per registered guest.`,
    'Event budgets:',
    ...context.eventBudgets.map((e) => {
      const diff = e.planned - e.actual;
      const perGuest = e.registered > 0 ? `${money(Math.round(e.actual / e.registered))}/registered` : 'no guests yet';
      const perAttended = e.checked_in > 0 ? `, ${money(Math.round(e.actual / e.checked_in))}/attended` : '';
      const status = diff < 0 ? `${money(Math.abs(diff))} OVER plan` : `${money(diff)} left of plan`;
      const unpaidNote = e.unpaid_items > 0 ? `; ${e.unpaid_items} unpaid (${money(e.unpaid)})` : '';
      return `- ${e.title} (${e.status}): ${money(e.actual)} committed vs ${money(e.planned)} planned (${status}${unpaidNote}); ${e.registered} registered (${perGuest}${perAttended}).`;
    }),
    'Events:',
    ...context.events.map(
      (e) =>
        `- ${e.title} (${e.status}, ${e.category}) at ${e.venue ?? 'no venue yet'} on ${new Date(e.starts_at).toISOString().slice(0, 16).replace('T', ' ')} UTC: ${e.registered}/${e.capacity} registered, ${e.checked_in} checked in, ${e.waitlisted} waitlisted.`,
    ),
    'Agenda sessions:',
    ...context.sessions.map(
      (s) =>
        `- ${s.event_title} — "${s.title}" on ${new Date(s.starts_at).toISOString().slice(0, 16).replace('T', ' ')} UTC${s.room ? ` in ${s.room}` : ''}${s.speaker ? ` with ${s.speaker}` : ''}.`,
    ),
    'Venues:',
    ...context.venues.map((v) => `- ${v.name}${v.city ? `, ${v.city}` : ''} (capacity ${v.capacity})`),
  ];
  return lines.join('\n');
}

const SYSTEM_PROMPT = `You are Evie, the operations assistant inside "Eventure", an event management system.
Answer from the supplied live data only. Be concise: two or three sentences, or a short bulleted list.
Use plain, direct language. Never invent events, numbers, people or venues.
If the data does not answer the question, say what the operator can check instead.
Amounts are in Philippine pesos (PHP). Format dates as "12 Mar, 09:00".`;

router.get('/recommendations', requireUser(), async (_req, res) => {
  const { rows } = await query(`
    select e.*, v.name as venue_name, v.city as venue_city,
      (select count(*) from registrations r where r.event_id = e.id and r.status <> 'cancelled')::int as registered,
      (select count(*) from registrations r where r.event_id = e.id and r.status = 'waitlisted')::int as waitlisted,
      (select coalesce(sum(b.planned_cents), 0) from budget_items b where b.event_id = e.id)::int as budget_planned,
      (select coalesce(sum(b.actual_cents), 0) from budget_items b where b.event_id = e.id)::int as budget_actual
    from events e left join venues v on v.id = e.venue_id
    where e.status in ('draft', 'published', 'live') and e.ends_at > now() - interval '1 day'
    order by e.starts_at asc limit 25
  `);

  const scored = rows
    .map((event) => {
      const daysAway = Math.max(0, (new Date(event.starts_at) - Date.now()) / 86400000);
      const fillRatio = event.capacity > 0 ? event.registered / event.capacity : 0;
      const reasons = [];
      let score = 0;

      if (event.status === 'live') {
        score += 45;
        reasons.push('live right now');
      }
      if (event.waitlisted > 0) {
        score += 30 + Math.min(20, event.waitlisted * 2);
        reasons.push(`${event.waitlisted} on waitlist`);
      }
      if (event.budget_actual > event.budget_planned) {
        score += 25;
        reasons.push(`${money(event.budget_actual - event.budget_planned)} over plan`);
      }
      if (event.status === 'draft') {
        score += 15 + (daysAway <= 21 ? 15 : 0);
        reasons.push('still a draft — publish to open RSVP');
      }
      if (fillRatio >= 0.85 && event.status !== 'draft') {
        score += 18;
        reasons.push(`${Math.round(fillRatio * 100)}% full`);
      }
      if (daysAway <= 3 && event.status === 'published') {
        score += 15;
        reasons.push('starts in the next few days');
      }
      if (reasons.length === 0) {
        score += Math.max(1, Math.round(10 - daysAway));
        reasons.push('upcoming on the schedule');
      }

      return { event, score: Math.round(score), reason: reasons.join(' · ') };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);

  const ollama = getOllamaConfig();
  res.json({
    recommendations: scored,
    mode: 'operations',
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    geminiModel: PRIMARY_MODEL,
    ollamaConfigured: Boolean(ollama),
    ollamaModel: ollama?.model ?? null,
    offlineMode: isEnvOffline(),
  });
});

async function handleChat(req, res) {
  const message = String(req.body?.message ?? '').trim();
  if (!message) throw httpError(400, 'Ask a question first');

  const history = Array.isArray(req.body?.history) ? req.body.history.slice(-8) : [];
  const forceOffline = isEnvOffline() || req.body?.offlineMode === true;
  const context = await buildContext(req.user, message);

  // Always compute the deterministic local answer first (<50ms). If it produced a
  // structured Confirm Card (create draft event, add budget line, or attendee
  // ticket card), return it directly so IDs, amounts, and tickets are 100% exact.
  const local = answerLocally(message, context);
  if (local.action) {
    return res.json({
      reply: local.reply,
      mode: 'local',
      source: 'local',
      model: 'evie-local-db',
      offline: true,
      action: local.action,
    });
  }

  // Tier 1: Cloud Gemini (only when online & configured, strict 4.5s fail-fast timeout).
  let triedGemini = false;
  if (!forceOffline && process.env.GEMINI_API_KEY) {
    triedGemini = true;
    const geminiResult = await tryGemini(message, history, context);
    if (geminiResult) {
      return res.json({ ...geminiResult, action: null });
    }
  }

  // Tier 2: Optional local Ollama (opt-in via OLLAMA_URL + OLLAMA_MODEL, <500ms skip if stopped).
  if (getOllamaConfig()) {
    const ollamaResult = await tryOllama(message, history, context);
    if (ollamaResult) {
      return res.json({ ...ollamaResult, action: null });
    }
  }

  // Tier 3: Deterministic Local DB Engine (always available, <50ms, 100% factual).
  return res.json({
    reply: local.reply,
    mode: 'local',
    source: 'local',
    model: 'evie-local-db',
    offline: true,
    action: null,
    ...(triedGemini ? { notice: 'Cloud model unreachable — answered directly from your live local database.' } : {}),
  });
}

router.post('/chat', requireUser(), handleChat);
router.post('/', requireUser(), handleChat);

export default router;
