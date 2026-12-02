import { Router } from 'express';
import { query } from '../db.js';
import { requireUser } from '../auth.js';
import { countSeatsInLayout, httpError } from '../lib.js';

const router = Router();

const PRIMARY_MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
const FALLBACK_MODELS = (process.env.GEMINI_FALLBACK_MODELS ?? 'gemini-2.5-flash-lite')
  .split(',')
  .map((model) => model.trim())
  .filter(Boolean);
const MODELS = [...new Set([PRIMARY_MODEL, ...FALLBACK_MODELS])];
const GEMINI_TIMEOUT_MS = 4000;

const FALLBACK_STATUSES = new Set([404, 429, 500, 502, 503, 504]);

async function requestGeminiModel(model, apiKey, payload, signal) {
  try {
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
  } catch {
    return { ok: false, status: 503 };
  }
}

const money = (cents) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(
    Number(cents ?? 0) / 100,
  );

async function buildContext(user) {
  const [events, totals, budget, eventBudgets, venues] = await Promise.all([
    query(`
      select e.id, e.title, e.status, e.category, e.starts_at, e.ends_at, e.capacity,
        v.name as venue, v.layout_config as venue_layout,
        (select count(*) from registrations r where r.event_id = e.id and r.status <> 'cancelled')::int as registered,
        (select count(*) from registrations r where r.event_id = e.id and r.checked_in_at is not null)::int as checked_in,
        (select count(*) from registrations r where r.event_id = e.id and r.status = 'waitlisted')::int as waitlisted,
        (select count(*) from registrations r where r.event_id = e.id and r.seat_id is not null and r.status in ('confirmed', 'pending'))::int as seated_count
      from events e left join venues v on v.id = e.venue_id
      order by e.starts_at asc limit 20
    `),
    query(`
      select
        (select count(*) from events)::int as events,
        (select count(*) from registrations where status <> 'cancelled')::int as registrations,
        (select count(*) from registrations where checked_in_at is not null)::int as checked_in,
        (select count(*) from registrations where status = 'waitlisted')::int as waitlisted,
        (select count(*) from registrations where seat_id is not null and status in ('confirmed', 'pending'))::int as seated_count,
        (select count(*) from venues)::int as venues
    `),
    query(`
      select
        coalesce(sum(planned_cents), 0)::int as planned,
        coalesce(sum(actual_cents), 0)::int as actual,
        coalesce(sum(actual_cents) filter (where paid), 0)::int as paid,
        coalesce(sum(actual_cents) filter (where not paid), 0)::int as unpaid
      from budget_items
    `),
    query(`
      select e.title, e.status,
        (select count(*) from registrations r where r.event_id = e.id and r.status <> 'cancelled')::int as registered,
        (select count(*) from registrations r where r.event_id = e.id and r.checked_in_at is not null)::int as checked_in,
        coalesce(sum(b.planned_cents), 0)::int as planned,
        coalesce(sum(b.actual_cents), 0)::int as actual,
        coalesce(sum(b.actual_cents) filter (where not b.paid), 0)::int as unpaid
      from events e left join budget_items b on b.event_id = e.id
      group by e.id, e.title, e.status, e.starts_at
      order by e.starts_at desc
      limit 20
    `),
    query('select name, city, capacity, layout_config from venues order by name limit 15'),
  ]);

  const enrichedEvents = events.rows.map((e) => ({
    ...e,
    totalSeats: countSeatsInLayout(e.venue_layout),
  }));

  return {
    events: enrichedEvents,
    totals: totals.rows[0],
    budget: budget.rows[0],
    eventBudgets: eventBudgets.rows,
    venues: venues.rows.map((v) => ({
      name: v.name,
      city: v.city,
      capacity: v.capacity,
      totalSeats: countSeatsInLayout(v.layout_config),
    })),
    user,
  };
}

async function lookupAttendees(message) {
  const ticketMatch = message.match(/\bEVT-[A-Z0-9]{4,12}\b/i);
  const emailMatch = message.match(/\b[^\s@]+@[^\s@]+\.[^\s@]+\b/);
  let term = ticketMatch?.[0] ?? emailMatch?.[0] ?? null;

  if (!term) {
    const named = message.match(/(?:find|lookup|look up|search|who is|attendee|guest|ticket for)\s+([a-z0-9 .'-]{2,40})/i);
    if (named?.[1]) {
      term = named[1].replace(/\b(attendee|guest|ticket|status|seat|for|the|is)\b/gi, '').trim();
    }
  }
  if (!term || term.length < 2) return [];

  const { rows } = await query(
    `select r.attendee_name, r.attendee_email, r.status, r.ticket_code, r.seat_label, r.checked_in_at, e.title as event_title
       from registrations r
       join events e on e.id = r.event_id
      where r.attendee_name ilike $1
         or r.attendee_email ilike $1
         or r.ticket_code ilike $1
         or coalesce(r.seat_label, '') ilike $1
      order by r.created_at desc
      limit 4`,
    [`%${term}%`],
  );
  return rows;
}

function contextText(context) {
  const globalPerGuest =
    context.totals.registrations > 0 ? money(Math.round(context.budget.actual / context.totals.registrations)) : 'n/a';
  const lines = [
    `Operator: ${context.user.full_name} (${context.user.role})`,
    `Totals: ${context.totals.events} events, ${context.totals.registrations} registrations, ${context.totals.checked_in} checked in, ${context.totals.waitlisted} waitlisted, ${context.totals.seated_count} 3D seats claimed, ${context.totals.venues} venues.`,
    `Budget totals: ${money(context.budget.planned)} planned, ${money(context.budget.actual)} committed (${money(context.budget.unpaid)} unpaid), ${globalPerGuest} per registered guest.`,
    'Event budgets:',
    ...context.eventBudgets.map((e) => {
      const diff = e.planned - e.actual;
      const perGuest = e.registered > 0 ? `${money(Math.round(e.actual / e.registered))}/registered` : 'no guests yet';
      const status = diff < 0 ? `${money(Math.abs(diff))} OVER plan` : `${money(diff)} left of plan`;
      return `- ${e.title} (${e.status}): ${money(e.actual)} committed (${money(e.unpaid)} unpaid) vs ${money(e.planned)} planned (${status}); ${e.registered} registered (${perGuest}).`;
    }),
    'Events:',
    ...context.events.map(
      (e) =>
        `- ${e.title} (${e.status}, ${e.category}) at ${e.venue ?? 'no venue yet'} on ${new Date(e.starts_at).toISOString().slice(0, 16).replace('T', ' ')} UTC: ${e.registered}/${e.capacity} registered, ${e.checked_in} checked in, ${e.waitlisted} waitlisted${e.totalSeats > 0 ? `, ${e.seated_count}/${e.totalSeats} 3D seats picked` : ''}.`,
    ),
    'Venues:',
    ...context.venues.map(
      (v) => `- ${v.name}${v.city ? `, ${v.city}` : ''} (capacity ${v.capacity}${v.totalSeats > 0 ? `, ${v.totalSeats} 3D seats` : ''})`,
    ),
  ];
  return lines.join('\n');
}

const SYSTEM_PROMPT = `You are Evie, the operations assistant inside "Eventure", an event management system.
Answer from the supplied live data only. Be concise: two or three sentences, or a short list.
Use plain, direct language. Never invent events, numbers, people or venues.
If the data does not answer the question, say what the operator can check instead.
Amounts are in US dollars. Format dates as "12 Mar, 09:00".`;

// Deterministic local Postgres brain: answers real workspace questions in <100ms with zero internet.
async function localAnswer(message, context) {
  const text = message.toLowerCase();
  const events = context.events;
  const now = Date.now();
  const upcoming = events.filter((e) => new Date(e.ends_at ?? e.starts_at).getTime() >= now && e.status !== 'cancelled');
  const format = (d) =>
    new Date(d).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

  // 1. Direct attendee / ticket code / email lookup
  if (/\bEVT-[A-Z0-9]{4,12}\b/i.test(message) || /\b[^\s@]+@[^\s@]+\.[^\s@]+\b/.test(message) || /\b(find|lookup|look up|search|who is)\b.*\b(attendee|guest|ticket)?/i.test(text)) {
    const matches = await lookupAttendees(message);
    if (matches.length > 0) {
      return matches
        .map(
          (m) =>
            `${m.attendee_name} (${m.attendee_email}) — ${m.event_title}, ${m.checked_in_at ? 'checked in' : m.status}, code ${m.ticket_code}${m.seat_label ? `, ${m.seat_label}` : ''}.`,
        )
        .join(' ');
    }
  }

  // 2. Specific event health / readiness query by event name
  const mentionedEvent = events.find((e) => e.title.length >= 4 && text.includes(e.title.toLowerCase()));
  if (mentionedEvent && !/over budget|per guest|per attendee/.test(text)) {
    const fillPct = mentionedEvent.capacity > 0 ? Math.round((mentionedEvent.registered / mentionedEvent.capacity) * 100) : 0;
    const seatNote =
      mentionedEvent.totalSeats > 0 ? `, ${mentionedEvent.seated_count}/${mentionedEvent.totalSeats} 3D seats picked` : '';
    const waitNote = mentionedEvent.waitlisted > 0 ? `, ${mentionedEvent.waitlisted} waitlisted` : '';
    const bud = context.eventBudgets.find((b) => b.title === mentionedEvent.title);
    const budNote = bud
      ? ` Budget: ${money(bud.actual)} committed of ${money(bud.planned)} planned (${money(bud.unpaid)} unpaid).`
      : '';
    return `${mentionedEvent.title} (${mentionedEvent.status}) at ${mentionedEvent.venue ?? 'venue TBD'} on ${format(mentionedEvent.starts_at)}: ${mentionedEvent.registered}/${mentionedEvent.capacity} registered (${fillPct}%), ${mentionedEvent.checked_in} checked in${seatNote}${waitNote}.${budNote}`;
  }

  // 3. 3D seats picked
  if (/3d|seat|seating|chair|table/.test(text)) {
    const withSeats = events.filter((e) => e.totalSeats > 0);
    if (withSeats.length === 0) {
      return 'No events currently use a 3D seating plan. Customize a venue in Venues Studio to enable 3D seat booking.';
    }
    const totalPlaced = withSeats.reduce((sum, e) => sum + e.totalSeats, 0);
    const breakdown = withSeats
      .filter((e) => e.seated_count > 0)
      .slice(0, 4)
      .map((e) => `${e.title}: ${e.seated_count}/${e.totalSeats}`)
      .join('; ');
    return `${context.totals.seated_count} 3D seats claimed across ${withSeats.length} seated events (${totalPlaced} total 3D chairs).${breakdown ? ` Active rooms: ${breakdown}.` : ''}`;
  }

  // 4. Waitlist status
  if (/waitlist|queue|full|nearly full|filling/.test(text)) {
    const withWait = events.filter((e) => e.waitlisted > 0);
    const fullest = upcoming
      .slice()
      .sort((a, b) => b.registered / Math.max(b.capacity, 1) - a.registered / Math.max(a.capacity, 1))[0];
    if (withWait.length > 0) {
      return `${context.totals.waitlisted} guest${context.totals.waitlisted === 1 ? '' : 's'} currently waitlisted: ${withWait
        .map((e) => `${e.title} (${e.waitlisted} waiting, ${e.registered}/${e.capacity})`)
        .join('; ')}.`;
    }
    return fullest
      ? `No active waitlist right now. Fastest filling upcoming event is ${fullest.title} at ${fullest.registered}/${fullest.capacity} (${Math.round((fullest.registered / Math.max(1, fullest.capacity)) * 100)}%).`
      : 'No active waitlist or upcoming events on file.';
  }

  // 5. Unpaid budget items
  if (/unpaid|owe|outstanding|invoice|due/.test(text)) {
    const withUnpaid = context.eventBudgets.filter((e) => e.unpaid > 0);
    if (withUnpaid.length === 0) {
      return `All ${money(context.budget.actual)} of committed budget lines are marked paid.`;
    }
    return `${money(context.budget.unpaid)} in committed costs is still unpaid across ${withUnpaid.length} event${withUnpaid.length === 1 ? '' : 's'}: ${withUnpaid
      .slice(0, 4)
      .map((e) => `${e.title} (${money(e.unpaid)})`)
      .join(', ')}.`;
  }

  // 6. Cost per guest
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

  // 7. Over-budget check
  if (/over budget|over plan|exceed|overspend/.test(text)) {
    const over = context.eventBudgets.filter((e) => e.actual > e.planned && e.planned > 0);
    if (over.length === 0) {
      return `No event is currently over budget — ${money(context.budget.actual)} committed against ${money(context.budget.planned)} planned overall.`;
    }
    return `Over budget: ${over
      .map((e) => `${e.title} (${money(e.actual)} committed vs ${money(e.planned)} planned, ${money(e.actual - e.planned)} over)`)
      .join('; ')}.`;
  }

  // 8. General budget summary
  if (/budget|cost|spend|money|expense|variance/.test(text)) {
    const variance = context.budget.planned - context.budget.actual;
    const perGuest =
      context.totals.registrations > 0 ? money(Math.round(context.budget.actual / context.totals.registrations)) : '$0';
    const over = context.eventBudgets.filter((e) => e.actual > e.planned && e.planned > 0);
    const overNote = over.length > 0 ? ` Over plan: ${over.map((e) => e.title).join(', ')}.` : '';
    const unpaidNote = context.budget.unpaid > 0 ? ` ${money(context.budget.unpaid)} still unpaid.` : '';
    return `You have ${money(context.budget.planned)} planned and ${money(context.budget.actual)} committed (${perGuest}/guest), leaving ${money(Math.abs(variance))} ${variance >= 0 ? 'unspent' : 'over plan'}.${overNote}${unpaidNote}`;
  }

  // 9. Turnout / check-ins
  if (/check|attend|scan|door|turnout/.test(text)) {
    const rate = context.totals.registrations
      ? Math.round((context.totals.checked_in / context.totals.registrations) * 100)
      : 0;
    return `${context.totals.checked_in} of ${context.totals.registrations} registered people have checked in — ${rate}% turnout (${context.totals.seated_count} 3D seats claimed). The check-in desk scans a ticket QR and toggles guests in or out.`;
  }

  // 10. Venues
  if (/venue|room|location|space/.test(text)) {
    if (context.venues.length === 0) return 'No venues are on file yet. Add one in Venues before you schedule anything.';
    return `You have ${context.venues.length} venues on file: ${context.venues
      .map((v) => `${v.name} (${v.capacity} cap${v.totalSeats > 0 ? `, ${v.totalSeats} 3D seats` : ''})`)
      .join(', ')}.`;
  }

  // 11. Health / summary / totals
  if (/health|summary|summarize|status|overview|how many|count|total|number/.test(text)) {
    const rate = context.totals.registrations
      ? Math.round((context.totals.checked_in / context.totals.registrations) * 100)
      : 0;
    const overCount = context.eventBudgets.filter((e) => e.actual > e.planned && e.planned > 0).length;
    return `Workspace snapshot: ${context.totals.events} events (${upcoming.length} active/upcoming), ${context.totals.registrations} registrations, ${context.totals.checked_in} checked in (${rate}%), ${context.totals.seated_count} 3D seats claimed, ${context.totals.waitlisted} waitlisted, and ${money(context.budget.actual)} of ${money(context.budget.planned)} budget committed${overCount > 0 ? ` (${overCount} over plan)` : ''}.`;
  }

  // 12. Recommendations
  if (/recommend|suggest|what should|idea/.test(text)) {
    const best = upcoming
      .slice()
      .sort((a, b) => b.registered / Math.max(b.capacity, 1) - a.registered / Math.max(a.capacity, 1))[0];
    return best
      ? `${best.title} is filling fastest right now at ${best.registered}/${best.capacity}. Open the Recommendations panel for events picked from your history.`
      : 'Nothing is scheduled yet. Create an event, then I can start recommending.';
  }

  // 13. Upcoming schedule
  if (/next|upcoming|soon|schedule|calendar|event/.test(text)) {
    if (upcoming.length === 0) return 'There is nothing on the calendar right now. Create an event to start the schedule.';
    return upcoming
      .slice(0, 3)
      .map(
        (e) =>
          `${e.title} — ${format(e.starts_at)} at ${e.venue ?? 'venue TBD'}, ${e.registered}/${e.capacity} registered${e.totalSeats > 0 ? ` (${e.seated_count}/${e.totalSeats} 3D seats)` : ''}.`,
      )
      .join(' ');
  }

  return `I can answer questions directly from your live database about upcoming events, 3D seats picked, check-in turnout, waitlists, unpaid budgets, venues, or specific attendees. You have ${upcoming.length} upcoming event${upcoming.length === 1 ? '' : 's'} right now.`;
}

router.get('/status', requireUser(), (_req, res) => {
  const hasKey = Boolean(String(process.env.GEMINI_API_KEY ?? '').trim());
  res.json({
    mode: hasKey ? 'gemini' : 'local',
    model: hasKey ? PRIMARY_MODEL : null,
  });
});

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
  const apiKey = String(process.env.GEMINI_API_KEY ?? '').trim();

  if (!apiKey) {
    return res.json({ reply: await localAnswer(message, context), source: 'local' });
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

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);

  try {
    for (const model of MODELS) {
      if (controller.signal.aborted) break;
      const result = await requestGeminiModel(model, apiKey, payload, controller.signal);
      if (result.ok && result.reply) {
        return res.json({ reply: result.reply, source: 'gemini', model });
      }
      if (!FALLBACK_STATUSES.has(result.status)) {
        break;
      }
    }
  } catch {
    // Fall back silently to local Postgres engine
  } finally {
    clearTimeout(timeout);
  }

  return res.json({
    reply: await localAnswer(message, context),
    source: 'local',
  });
});

export default router;
