import { Router } from 'express';
import { query } from '../db.js';
import { requireUser } from '../auth.js';
import { httpError } from '../lib.js';

const router = Router();

const PRIMARY_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const FALLBACK_MODELS = (process.env.GEMINI_FALLBACK_MODELS ?? 'gemini-3.1-flash-lite,gemini-3.8-flash')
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
  const [events, totals, budget, eventBudgets, venues] = await Promise.all([
    query(`
      select e.title, e.status, e.category, e.starts_at, e.capacity, v.name as venue,
        (select count(*) from registrations r where r.event_id = e.id and r.status <> 'cancelled')::int as registered,
        (select count(*) from registrations r where r.event_id = e.id and r.checked_in_at is not null)::int as checked_in
      from events e left join venues v on v.id = e.venue_id
      where e.ends_at > now() - interval '1 day'
      order by e.starts_at limit 12
    `),
    query(`
      select
        (select count(*) from events)::int as events,
        (select count(*) from registrations where status <> 'cancelled')::int as registrations,
        (select count(*) from registrations where checked_in_at is not null)::int as checked_in,
        (select count(*) from venues)::int as venues
    `),
    query(`
      select coalesce(sum(planned_cents), 0)::int as planned, coalesce(sum(actual_cents), 0)::int as actual
      from budget_items
    `),
    query(`
      select e.title, e.status,
        (select count(*) from registrations r where r.event_id = e.id and r.status <> 'cancelled')::int as registered,
        (select count(*) from registrations r where r.event_id = e.id and r.checked_in_at is not null)::int as checked_in,
        coalesce(sum(b.planned_cents), 0)::int as planned,
        coalesce(sum(b.actual_cents), 0)::int as actual
      from events e left join budget_items b on b.event_id = e.id
      group by e.id, e.title, e.status, e.starts_at
      order by e.starts_at desc
      limit 20
    `),
    query('select name, city, capacity from venues order by name limit 10'),
  ]);

  return {
    events: events.rows,
    totals: totals.rows[0],
    budget: budget.rows[0],
    eventBudgets: eventBudgets.rows,
    venues: venues.rows,
    user,
  };
}

function contextText(context) {
  const globalPerGuest =
    context.totals.registrations > 0 ? money(Math.round(context.budget.actual / context.totals.registrations)) : 'n/a';
  const lines = [
    `Operator: ${context.user.full_name} (${context.user.role})`,
    `Totals: ${context.totals.events} events, ${context.totals.registrations} registrations, ${context.totals.checked_in} checked in, ${context.totals.venues} venues.`,
    `Budget totals: ${money(context.budget.planned)} planned, ${money(context.budget.actual)} committed, ${globalPerGuest} per registered guest.`,
    'Event budgets:',
    ...context.eventBudgets.map((e) => {
      const diff = e.planned - e.actual;
      const perGuest = e.registered > 0 ? `${money(Math.round(e.actual / e.registered))}/registered` : 'no guests yet';
      const perAttended = e.checked_in > 0 ? `, ${money(Math.round(e.actual / e.checked_in))}/attended` : '';
      const status = diff < 0 ? `${money(Math.abs(diff))} OVER plan` : `${money(diff)} left of plan`;
      return `- ${e.title} (${e.status}): ${money(e.actual)} committed vs ${money(e.planned)} planned (${status}); ${e.registered} registered (${perGuest}${perAttended}).`;
    }),
    'Upcoming events:',
    ...context.events.map(
      (e) =>
        `- ${e.title} (${e.status}, ${e.category}) at ${e.venue ?? 'no venue yet'} on ${new Date(e.starts_at).toISOString().slice(0, 16).replace('T', ' ')} UTC: ${e.registered}/${e.capacity} registered, ${e.checked_in} checked in.`,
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
      ? `${best.title} is filling fastest right now at ${best.registered}/${best.capacity}. Open the Recommendations tab for events picked from your own history.`
      : 'Nothing is scheduled yet. Create an event, then I can start recommending.';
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

router.get('/recommendations', requireUser(), async (req, res) => {
  const affinity = await query(
    `select e.category, count(*)::int as weight
       from registrations r join events e on e.id = r.event_id
      where r.user_id = $1 and r.status <> 'cancelled'
      group by e.category`,
    [req.user.id],
  );
  const weights = Object.fromEntries(affinity.rows.map((row) => [row.category, row.weight]));

  const { rows } = await query(
    `select e.*, v.name as venue_name, v.city as venue_city,
       (select count(*) from registrations r where r.event_id = e.id and r.status <> 'cancelled')::int as registered
     from events e left join venues v on v.id = e.venue_id
     where e.status in ('published', 'live') and e.starts_at > now()
       and not exists (select 1 from registrations r2 where r2.event_id = e.id
                       and r2.user_id = $1 and r2.status <> 'cancelled')
     order by e.starts_at limit 20`,
    [req.user.id],
  );

  const scored = rows
    .map((event) => {
      const daysAway = Math.max(0, (new Date(event.starts_at) - Date.now()) / 86400000);
      const seatsLeft = Math.max(0, event.capacity - event.registered);
      const seatRatio = event.capacity > 0 ? seatsLeft / event.capacity : 0;
      const categoryWeight = weights[event.category] ?? 0;
      const score = categoryWeight * 12 + seatRatio * 20 + Math.max(0, 14 - daysAway) * 1.5;

      const reasons = [];
      if (categoryWeight > 0) reasons.push(`you have attended ${categoryWeight} ${event.category} event${categoryWeight === 1 ? '' : 's'}`);
      if (seatsLeft > 0 && seatRatio < 0.2) reasons.push('almost sold out');
      if (daysAway <= 3) reasons.push('happening in the next few days');
      if (reasons.length === 0) reasons.push('open seats and a date that fits');

      return { event, score: Math.round(score), reason: reasons.join(', ') };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);

  res.json({ recommendations: scored, hasHistory: Object.keys(weights).length > 0 });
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
