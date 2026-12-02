import { Router } from 'express';
import { query } from '../db.js';
import { requireUser } from '../auth.js';
import { httpError } from '../lib.js';

const router = Router();

const PRIMARY_MODEL = process.env.GEMINI_MODEL || 'gemini-2.0-flash';
const FALLBACK_MODELS = (process.env.GEMINI_FALLBACK_MODELS ?? 'gemini-2.0-flash-lite,gemini-2.5-flash')
  .split(',')
  .map((model) => model.trim())
  .filter(Boolean);
const MODELS = [...new Set([PRIMARY_MODEL, ...FALLBACK_MODELS])];

// Retry once on transient 5xx spikes; move straight to the next fallback model on 404/429.
const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504]);
const FALLBACK_STATUSES = new Set([404, ...RETRYABLE_STATUSES]);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function requestGeminiModel(model, apiKey, payload, signal) {
  const maxAttempts = 2;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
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

    const detail = await response.text();
    console.error(`Gemini error (${model})`, response.status, detail.slice(0, 300));

    if (attempt < maxAttempts && response.status >= 500 && RETRYABLE_STATUSES.has(response.status)) {
      await sleep(400 + Math.floor(Math.random() * 300));
      continue;
    }

    return { ok: false, status: response.status };
  }

  return { ok: false, status: 503 };
}

const money = (cents) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(
    Number(cents ?? 0) / 100,
  );

async function buildContext(user) {
  const [events, totals, budget, eventBudgets, venues, sessions] = await Promise.all([
    query(`
      select e.title, e.status, e.category, e.starts_at, e.ends_at, e.capacity, v.name as venue,
        (select count(*) from registrations r where r.event_id = e.id and r.status <> 'cancelled')::int as registered,
        (select count(*) from registrations r where r.event_id = e.id and r.checked_in_at is not null and r.status <> 'cancelled')::int as checked_in,
        (select count(*) from registrations r where r.event_id = e.id and r.status = 'waitlisted')::int as waitlisted
      from events e left join venues v on v.id = e.venue_id
      order by case when e.ends_at > now() - interval '1 day' then 0 else 1 end, e.starts_at asc
      limit 20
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
      select e.title, e.status,
        (select count(*) from registrations r where r.event_id = e.id and r.status <> 'cancelled')::int as registered,
        (select count(*) from registrations r where r.event_id = e.id and r.checked_in_at is not null and r.status <> 'cancelled')::int as checked_in,
        coalesce(sum(b.planned_cents), 0)::int as planned,
        coalesce(sum(b.actual_cents), 0)::int as actual,
        coalesce(sum(b.actual_cents) filter (where not b.paid and b.actual_cents > 0), 0)::int as unpaid,
        count(*) filter (where not b.paid and b.actual_cents > 0)::int as unpaid_items
      from events e left join budget_items b on b.event_id = e.id
      group by e.id, e.title, e.status, e.starts_at
      order by e.starts_at desc
      limit 20
    `),
    query('select name, city, capacity from venues order by name limit 10'),
    query(`
      select s.title, s.starts_at, s.room, s.speaker, e.title as event_title
        from event_sessions s
        join events e on e.id = s.event_id
       where e.status <> 'cancelled'
       order by s.starts_at asc
       limit 30
    `),
  ]);

  return {
    events: events.rows,
    totals: totals.rows[0],
    budget: budget.rows[0],
    eventBudgets: eventBudgets.rows,
    venues: venues.rows,
    sessions: sessions.rows,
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

const SYSTEM_PROMPT = `You are the operations assistant inside "Eventure", an event management system.
Answer from the supplied live data only. Be concise: two or three sentences, or a short list.
Use plain, direct language. Never invent events, numbers, people or venues.
If the data does not answer the question, say what the operator can check instead.
Amounts are in US dollars. Format dates as "12 Mar, 09:00".`;

// A small local brain for when no Gemini key is configured: the assistant still
// answers real questions from real rows instead of apologising.
function localAnswer(message, context) {
  const text = message.toLowerCase();
  const events = context.events;
  const upcoming = events.filter((e) => new Date(e.starts_at) > new Date());
  const format = (d) =>
    new Date(d).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

  if (/waitlist|queue|waiting/.test(text)) {
    const queued = events.filter((e) => e.waitlisted > 0);
    if (queued.length === 0) return 'No event currently has a waitlist.';
    return `Waitlists active (${context.totals.waitlisted} total): ${queued
      .map((e) => `${e.title} (${e.waitlisted} waiting, ${e.registered}/${e.capacity} registered)`)
      .join('; ')}.`;
  }
  if (/unpaid|invoice|owe|due|open bill/.test(text)) {
    const unpaid = context.eventBudgets.filter((e) => e.unpaid_items > 0);
    if (unpaid.length === 0) return 'All committed budget lines are marked paid right now.';
    return `Unpaid invoices (${money(context.budget.unpaid)} total): ${unpaid
      .map((e) => `${e.title} (${e.unpaid_items} open, ${money(e.unpaid)})`)
      .join('; ')}.`;
  }
  if (/speaker|agenda|session|talk|lineup/.test(text)) {
    const withSpeakers = context.sessions.filter((s) => s.speaker);
    const list = withSpeakers.length > 0 ? withSpeakers : context.sessions;
    if (list.length === 0) return 'No agenda sessions are scheduled yet.';
    return list
      .slice(0, 4)
      .map((s) => `${s.event_title}: "${s.title}"${s.speaker ? ` with ${s.speaker}` : ''} (${format(s.starts_at)}${s.room ? `, ${s.room}` : ''})`)
      .join('; ');
  }
  if (/per attendee|per guest|per person|per head|cost per/.test(text)) {
    const withGuests = context.eventBudgets.filter((e) => e.registered > 0 && e.actual > 0);
    const globalPerGuest =
      context.totals.registrations > 0 ? money(Math.round(context.budget.actual / context.totals.registrations)) : '$0';
    if (withGuests.length === 0) {
      return `Across all events, average cost is ${globalPerGuest} per registered guest (${money(context.budget.actual)} committed across ${context.totals.registrations} registrations).`;
    }
    const breakdown = withGuests
      .slice(0, 3)
      .map((e) => `${e.title}: ${money(Math.round(e.actual / e.registered))}/guest (${e.registered} registered)`)
      .join('; ');
    return `Overall cost is ${globalPerGuest} per registered guest. By event: ${breakdown}.`;
  }
  if (/over budget|over plan|exceed|overspend/.test(text)) {
    const over = context.eventBudgets.filter((e) => e.actual > e.planned);
    if (over.length === 0) {
      return `No event is currently over budget — ${money(context.budget.actual)} committed against ${money(context.budget.planned)} planned overall.`;
    }
    return `Over budget: ${over
      .map((e) => `${e.title} (${money(e.actual)} committed vs ${money(e.planned)} planned, ${money(e.actual - e.planned)} over)`)
      .join('; ')}.`;
  }
  if (/budget|cost|spend|money|expense/.test(text)) {
    const variance = context.budget.planned - context.budget.actual;
    const perGuest =
      context.totals.registrations > 0 ? money(Math.round(context.budget.actual / context.totals.registrations)) : '$0';
    const over = context.eventBudgets.filter((e) => e.actual > e.planned);
    const overNote = over.length > 0 ? ` Over plan: ${over.map((e) => e.title).join(', ')}.` : '';
    return `You have ${money(context.budget.planned)} planned and ${money(context.budget.actual)} committed (${perGuest}/guest), leaving ${money(Math.abs(variance))} ${variance >= 0 ? 'unspent' : 'over plan'}.${overNote}`;
  }
  if (/check|attend|scan|door|turnout/.test(text)) {
    const rate = context.totals.registrations
      ? Math.round((context.totals.checked_in / context.totals.registrations) * 100)
      : 0;
    return `${context.totals.checked_in} of ${context.totals.registrations} registered people have checked in — ${rate}% turnout. The check-in desk scans a ticket QR and toggles the person in or out.`;
  }
  if (/venue|room|location|space/.test(text)) {
    if (context.venues.length === 0) return 'No venues are on file yet. Add one in Venues before you schedule anything.';
    return `You have ${context.venues.length} venues on file: ${context.venues.map((v) => `${v.name} (${v.capacity})`).join(', ')}.`;
  }
  if (/recommend|suggest|what should|idea/.test(text)) {
    const best = upcoming
      .slice()
      .sort((a, b) => b.registered / Math.max(b.capacity, 1) - a.registered / Math.max(a.capacity, 1))[0];
    return best
      ? `${best.title} is filling fastest right now at ${best.registered}/${best.capacity}. Check the Needs attention panel beside this chat for live priorities.`
      : 'Nothing is scheduled yet. Create an event, then I can start tracking priorities.';
  }
  if (/how many|count|total|number/.test(text)) {
    return `Across the workspace: ${context.totals.events} events, ${context.totals.registrations} registrations, ${context.totals.checked_in} check-ins and ${context.totals.venues} venues.`;
  }
  if (/next|upcoming|soon|schedule|event/.test(text)) {
    if (upcoming.length === 0) return 'There is nothing on the calendar right now. Create an event to start the schedule.';
    return upcoming
      .slice(0, 3)
      .map((e) => `${e.title} — ${format(e.starts_at)} at ${e.venue ?? 'venue TBD'}, ${e.registered}/${e.capacity} registered.`)
      .join(' ');
  }
  return `I can answer questions about your schedule, registrations, check-ins, budget and venues. For example: "what is next on the calendar" or "how is the budget tracking". You have ${upcoming.length} upcoming event${upcoming.length === 1 ? '' : 's'} right now.`;
}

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

  res.json({
    recommendations: scored,
    mode: 'operations',
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
  });
});

router.post('/chat', requireUser(), async (req, res) => {
  const message = String(req.body?.message ?? '').trim();
  if (!message) throw httpError(400, 'Ask a question first');

  const context = await buildContext(req.user);
  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    return res.json({ reply: localAnswer(message, context), source: 'local' });
  }

  const history = Array.isArray(req.body?.history) ? req.body.history.slice(-8) : [];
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

  try {
    const signal = AbortSignal.timeout(20000);
    let sawEmpty = false;

    for (const model of MODELS) {
      const result = await requestGeminiModel(model, apiKey, payload, signal);
      if (result.ok) {
        if (result.reply) {
          return res.json({ reply: result.reply, source: 'gemini', model });
        }
        sawEmpty = true;
        continue;
      }
      if (!FALLBACK_STATUSES.has(result.status)) {
        break;
      }
    }

    return res.json({
      reply: localAnswer(message, context),
      source: 'local',
      notice: sawEmpty
        ? 'Gemini returned an empty answer.'
        : 'Gemini did not answer, so this came from the built-in assistant.',
    });
  } catch (err) {
    console.error('Gemini request failed:', err.message);
    return res.json({
      reply: localAnswer(message, context),
      source: 'local',
      notice: 'Could not reach Gemini, so this came from the built-in assistant.',
    });
  }
});

export default router;
