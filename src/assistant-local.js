// Deterministic, zero-dependency local intent, fuzzy entity, and action-card
// engine for Evie. Queries live Postgres rows with zero network calls.

const money = (cents) =>
  new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 0 }).format(
    Number(cents ?? 0) / 100,
  );

const STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'at', 'about', 'all', 'any', 'add', 'budget', 'by', 'can', 'check',
  'checked', 'create', 'current', 'details', 'did', 'do', 'does', 'draft', 'event', 'events',
  'expense', 'find', 'for', 'from', 'get', 'has', 'have', 'how', 'i', 'in', 'info', 'invoice',
  'invoices', 'is', 'it', 'item', 'line', 'list', 'log', 'lookup', 'many', 'me', 'my', 'new',
  'next', 'of', 'on', 'or', 'our', 'over', 'plan', 'planned', 'please', 'record', 'schedule',
  'seat', 'seats', 'show', 'speaker', 'speakers', 'status', 'summary', 'tell', 'the', 'there',
  'this', 'ticket', 'to', 'total', 'upcoming', 'unpaid', 'venue', 'venues', 'waitlist',
  'waitlisted', 'what', 'whats', 'where', 'which', 'who', 'with', 'workspace', 'attendee',
  'attendees', 'guest', 'guests', 'person', 'people', 'rate', 'turnout', 'cost', 'spend',
  'spent', 'money', 'almost', 'full', 'capacity', 'near', 'alert', 'alerts',
]);

function normalizeText(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(value, { filterStopWords = true } = {}) {
  const tokens = normalizeText(value).split(' ').filter((t) => t.length >= 2);
  if (!filterStopWords) return tokens;
  return tokens.filter((t) => !STOP_WORDS.has(t));
}

function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  const curr = new Array(b.length + 1);
  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j += 1) prev[j] = curr[j];
  }
  return prev[b.length];
}

function tokenSimilarity(a, b) {
  if (a === b) return 1;
  if (a.length >= 4 && b.length >= 4 && (a.includes(b) || b.includes(a))) {
    return Math.min(a.length, b.length) / Math.max(a.length, b.length) + 0.15;
  }
  const maxLen = Math.max(a.length, b.length);
  if (maxLen <= 2) return 0;
  const dist = levenshtein(a, b);
  if (dist > 2 && dist / maxLen > 0.34) return 0;
  return 1 - dist / maxLen;
}

export function scoreMatch(prompt, label) {
  const normPrompt = normalizeText(prompt);
  const normLabel = normalizeText(label);
  if (!normPrompt || !normLabel) return 0;

  if (normPrompt.includes(normLabel)) {
    return 0.96 + Math.min(0.04, normLabel.length / 500);
  }

  const queryTokens = tokenize(prompt, { filterStopWords: true });
  const labelTokens = tokenize(label, { filterStopWords: false });
  if (queryTokens.length === 0 || labelTokens.length === 0) return 0;

  let matchedLabelScore = 0;
  let matchedCount = 0;
  for (const lt of labelTokens) {
    let best = 0;
    for (const qt of queryTokens) {
      const sim = tokenSimilarity(qt, lt);
      if (sim > best) best = sim;
    }
    if (best >= 0.72) {
      matchedLabelScore += Math.min(1, best);
      matchedCount += 1;
    }
  }

  if (matchedCount === 0) return 0;
  const labelCoverage = matchedLabelScore / labelTokens.length;
  const queryCoverage = Math.min(1, matchedCount / Math.max(1, queryTokens.length));
  return labelCoverage * 0.72 + queryCoverage * 0.28;
}

function findRankedEntities(prompt, items, getLabel, { minScore = 0.48 } = {}) {
  return items
    .map((item) => ({ item, score: scoreMatch(prompt, getLabel(item)) }))
    .filter((entry) => entry.score >= minScore)
    .sort((a, b) => b.score - a.score);
}

function findBestEvent(prompt, events, minScore = 0.45) {
  return findRankedEntities(prompt, events, (e) => e.title, { minScore })[0]?.item ?? null;
}

function findBestVenue(prompt, venues, minScore = 0.5) {
  return findRankedEntities(prompt, venues, (v) => v.name, { minScore })[0]?.item ?? null;
}

function findMatchingAttendees(prompt, attendees) {
  const rawLower = prompt.toLowerCase();
  const ticketMatch = prompt.match(/\bEVT-[A-Z0-9]{4,}\b/i);
  if (ticketMatch) {
    const code = ticketMatch[0].toUpperCase();
    const exact = attendees.filter((a) => String(a.ticket_code ?? '').toUpperCase() === code);
    if (exact.length > 0) return exact;
  }

  const emailMatch = prompt.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i);
  if (emailMatch) {
    const email = emailMatch[0].toLowerCase();
    const exact = attendees.filter((a) => String(a.attendee_email ?? '').toLowerCase().includes(email));
    if (exact.length > 0) return exact;
  }

  const scored = attendees
    .map((person) => {
      const nameScore = scoreMatch(prompt, person.attendee_name ?? '');
      const emailPrefix = String(person.attendee_email ?? '').split('@')[0]?.replace(/[._-]+/g, ' ') ?? '';
      const emailScore = emailPrefix && rawLower.includes(emailPrefix.toLowerCase()) ? 0.85 : 0;
      return { person, score: Math.max(nameScore, emailScore) };
    })
    .filter((entry) => entry.score >= 0.56)
    .sort((a, b) => b.score - a.score);

  return scored.slice(0, 5).map((entry) => entry.person);
}

function formatDateTime(value) {
  if (!value) return 'TBD';
  return new Date(value).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function formatDateShort(value) {
  if (!value) return 'TBD';
  return new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function parseNaturalDate(prompt) {
  const now = new Date();
  const base = new Date(now);
  base.setSeconds(0, 0);

  const iso = prompt.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (iso) {
    const parsed = new Date(`${iso[1]}T09:00:00`);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }

  const lower = prompt.toLowerCase();
  if (/\btoday\b/.test(lower)) {
    base.setHours(14, 0, 0, 0);
    return base;
  }
  if (/\btomorrow\b/.test(lower)) {
    base.setDate(base.getDate() + 1);
    base.setHours(9, 0, 0, 0);
    return base;
  }

  const inDays = lower.match(/\bin\s+(\d{1,3})\s+days?\b/);
  if (inDays) {
    base.setDate(base.getDate() + Number(inDays[1]));
    base.setHours(9, 0, 0, 0);
    return base;
  }

  const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const dayMatch = lower.match(/\b(?:next|this)?\s*(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/);
  if (dayMatch) {
    const targetDay = weekdays.indexOf(dayMatch[1]);
    let delta = (targetDay - base.getDay() + 7) % 7;
    if (delta === 0 || /\bnext\b/.test(dayMatch[0])) delta = delta === 0 ? 7 : delta;
    base.setDate(base.getDate() + delta);
    base.setHours(9, 0, 0, 0);
    return base;
  }

  const monthNames = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const monthRegex = new RegExp(`\\b(${monthNames.join('|')})[a-z]*\\s+(\\d{1,2})(?:,?\\s*(20\\d{2}))?\\b`, 'i');
  const monthMatch = prompt.match(monthRegex);
  if (monthMatch) {
    const monthIndex = monthNames.indexOf(monthMatch[1].slice(0, 3).toLowerCase());
    const day = Number(monthMatch[2]);
    const year = monthMatch[3] ? Number(monthMatch[3]) : now.getFullYear();
    const candidate = new Date(year, monthIndex, day, 9, 0, 0, 0);
    if (!Number.isNaN(candidate.getTime())) {
      if (!monthMatch[3] && candidate.getTime() < now.getTime() - 86400000) {
        candidate.setFullYear(year + 1);
      }
      return candidate;
    }
  }

  // Default: tomorrow at 09:00
  base.setDate(base.getDate() + 1);
  base.setHours(9, 0, 0, 0);
  return base;
}

function inferEventCategory(prompt) {
  const lower = prompt.toLowerCase();
  if (/workshop|bootcamp|lab|hands-on|training/.test(lower)) return 'workshop';
  if (/meetup|mixer|social|community/.test(lower)) return 'meetup';
  if (/festival|fair/.test(lower)) return 'festival';
  if (/concert|gig|showcase|music/.test(lower)) return 'concert';
  if (/expo|exhibition|trade show/.test(lower)) return 'expo';
  if (/sport|tournament|run|marathon/.test(lower)) return 'sports';
  return 'conference';
}

function inferBudgetCategory(prompt) {
  const lower = prompt.toLowerCase();
  if (/\b(av|audio|visual|sound|lighting|mic|projector|stage|rigging|led)\b/.test(lower)) return 'av';
  if (/\b(catering|food|lunch|dinner|breakfast|coffee|snacks|drinks|refreshments)\b/.test(lower)) return 'catering';
  if (/\b(venue|hall|room|rental|space|deposit)\b/.test(lower)) return 'venue';
  if (/\b(marketing|ads|promo|design|print|banner|merch|swag)\b/.test(lower)) return 'marketing';
  if (/\b(staff|staffing|crew|security|usher|host|emcee|photographer)\b/.test(lower)) return 'staffing';
  if (/\b(logistics|transport|delivery|truck|shipping|shuttle)\b/.test(lower)) return 'logistics';
  return 'other';
}

function parseCreateEventAction(message, context) {
  const lower = message.toLowerCase();
  const wantsCreate = /\b(create|draft|make|schedule|set up|setup|plan|add)\b.*\b(draft\s+)?event\b/.test(lower)
    || /^draft\s+["']?.+/i.test(message.trim());
  if (!wantsCreate) return null;

  const quoted = message.match(/["“']([^"”']{2,100})["”']/);
  let title = quoted ? quoted[1].trim() : '';

  if (!title) {
    const named = message.match(/\b(?:called|named|titled)\s+(.+?)(?=\s+(?:on|at|for|next|tomorrow|today|with|in\s+\d+\s+days|20\d{2}-)|$)/i);
    if (named) title = named[1].trim();
  }

  if (!title) {
    const afterEvent = message.match(/\b(?:draft\s+event|new\s+event|event)\s+(?:for\s+)?(.+?)(?=\s+(?:on\s+|at\s+|next\s+|tomorrow|today|for\s+\d+|with\s+\d+|capacity\s+\d+|20\d{2}-)|$)/i);
    if (afterEvent) {
      const candidate = afterEvent[1].replace(/^(?:called|named|titled|:|-)\s*/i, '').trim();
      if (candidate && !/^(?:next|tomorrow|today|for|at|on|\d+)$/i.test(candidate)) {
        title = candidate;
      }
    }
  }

  title = title.replace(/[.?!,;:]+$/, '').trim();
  if (!title || title.length < 2) {
    return {
      reply: 'What should I title the draft event? For example: **"Create a draft event \'Design Review Meetup\' next Friday for 40 seats"**.',
      action: null,
    };
  }

  const startsAt = parseNaturalDate(message);
  const endsAt = new Date(startsAt.getTime() + 3 * 3600000);

  const venueHintMatch = message.match(/\bat\s+([a-z0-9\s&'-]{2,50})(?=\s+(?:on|for|next|tomorrow|with|20\d{2}-)|$)/i);
  const matchedVenue = venueHintMatch
    ? findBestVenue(venueHintMatch[1], context.venues, 0.45)
    : findBestVenue(message, context.venues, 0.62);

  const capMatch = message.match(/\b(?:for|with|capacity|cap)\s+(\d{1,5})(?:\s+(?:seats?|guests?|people|attendees?|pax))?\b/i)
    || message.match(/\b(\d{1,5})\s+(?:seats?|guests?|people|attendees?|pax)\b/i);
  const capacity = capMatch
    ? Math.max(1, Number.parseInt(capMatch[1], 10))
    : (matchedVenue?.capacity > 0 ? matchedVenue.capacity : 60);

  const category = inferEventCategory(message);

  return {
    reply: [
      `I prepared a draft event for **${title}**.`,
      `- **Schedule:** ${formatDateTime(startsAt)} – ${formatDateTime(endsAt)}`,
      `- **Venue:** ${matchedVenue ? matchedVenue.name : 'To be assigned'} · **Capacity:** ${capacity} seats`,
      'Review the card below and click **Confirm** to save it as a draft.',
    ].join('\n'),
    action: {
      type: 'create_event',
      title: 'Create Draft Event',
      endpoint: '/api/events',
      method: 'POST',
      payload: {
        title,
        category,
        venueId: matchedVenue?.id ?? null,
        capacity,
        status: 'draft',
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
      },
      display: {
        title,
        category,
        venueName: matchedVenue?.name ?? 'Venue TBD',
        dateLabel: `${formatDateTime(startsAt)} – ${formatDateTime(endsAt)}`,
        capacity,
        status: 'draft',
      },
    },
  };
}

function parseAddBudgetAction(message, context) {
  const lower = message.toLowerCase();
  const wantsBudgetAdd = /\b(add|log|record|create|put)\b.*\b(budget|expense|line item|cost|invoice)\b/.test(lower)
    || (/\b(add|log|record)\b/.test(lower) && /(?:₱|php|\$)\s*[\d,]+/i.test(message));
  if (!wantsBudgetAdd) return null;

  const amountMatch = message.match(/(?:₱|php|\$|usd)\s*([\d,]+(?:\.\d{1,2})?)/i)
    || message.match(/\b([\d,]{2,}(?:\.\d{1,2})?)\s*(?:php|pesos?|dollars?|usd)\b/i)
    || message.match(/\b(?:of|for|amount)\s+([\d,]{2,}(?:\.\d{1,2})?)\b/i);

  const rawAmount = amountMatch ? Number(amountMatch[1].replace(/,/g, '')) : NaN;
  const matchedEvent = findBestEvent(message, context.events, 0.42);

  if (!matchedEvent) {
    const suggestions = context.events.slice(0, 3).map((e) => `**${e.title}**`).join(', ');
    return {
      reply: suggestions
        ? `Which event should I add this budget line to? Closest matches in your workspace: ${suggestions}.`
        : 'Create an event first before adding a budget line item.',
      action: null,
    };
  }

  if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
    return {
      reply: `What planned amount should I log for **${matchedEvent.title}**? Example: **"Add ₱15,000 for AV to ${matchedEvent.title}"**.`,
      action: null,
    };
  }

  const category = inferBudgetCategory(message);
  const labelFromFor = message.match(/\bfor\s+([a-z0-9\s&/-]{2,45}?)(?=\s+(?:to|on|in|for\s+event|at|under)\b|$)/i);
  let label = labelFromFor?.[1]?.trim() ?? '';
  if (label && scoreMatch(label, matchedEvent.title) > 0.65) label = '';
  if (!label) {
    const categoryDefaults = {
      av: 'AV & Technical Production',
      catering: 'Catering & Refreshments',
      venue: 'Venue Rental',
      marketing: 'Marketing & Print',
      staffing: 'Event Staffing',
      logistics: 'Logistics & Transport',
      other: 'Event Expense',
    };
    label = categoryDefaults[category];
  } else {
    label = label.replace(/[.?!,;:]+$/, '').trim();
    label = label.charAt(0).toUpperCase() + label.slice(1);
  }

  const plannedCents = Math.round(rawAmount * 100);

  return {
    reply: `Ready to log **${label}** (${money(plannedCents)}, category \`${category}\`) under **${matchedEvent.title}**. Click **Confirm** below to save it.`,
    action: {
      type: 'add_budget_item',
      title: 'Add Budget Line Item',
      endpoint: `/api/events/${matchedEvent.id}/budget`,
      method: 'POST',
      payload: {
        label,
        category,
        plannedCents,
        actualCents: 0,
        paid: false,
      },
      display: {
        eventId: matchedEvent.id,
        eventTitle: matchedEvent.title,
        label,
        category,
        amountFormatted: money(plannedCents),
      },
    },
  };
}

function buildAttendeeCardResponse(matches, prompt) {
  if (matches.length === 0) {
    return {
      reply: `I couldn't find a matching attendee for "${prompt}". Try searching by full name, email address, or ticket code (e.g., \`EVT-...\`), or browse all guests in [Attendees](/app/attendees).`,
      action: null,
    };
  }

  const primary = matches[0];
  const checkedInLabel = primary.checked_in_at
    ? `Checked in (${formatDateTime(primary.checked_in_at)})`
    : primary.status === 'waitlisted'
      ? 'On waitlist'
      : primary.status === 'cancelled'
        ? 'Cancelled'
        : 'Not checked in yet';

  const canCheckIn = ['confirmed', 'pending'].includes(primary.status) && !primary.checked_in_at;
  const extraMatches = matches.slice(1, 4);
  const lines = [
    `**${primary.attendee_name}** (${primary.attendee_email})`,
    `- **Event:** [${primary.event_title}](/app/events/${primary.event_id})`,
    `- **Ticket:** \`${primary.ticket_code}\` · **Tier:** ${primary.ticket_type} · **Status:** ${primary.status}`,
    `- **Door Status:** ${checkedInLabel}`,
  ];
  if (extraMatches.length > 0) {
    lines.push(
      `- **Also matched:** ${extraMatches.map((m) => `${m.attendee_name} (${m.event_title})`).join(', ')}`,
    );
  }

  return {
    reply: lines.join('\n'),
    action: {
      type: 'attendee_ticket',
      title: 'Attendee Ticket Card',
      endpoint: canCheckIn ? `/api/registrations/${primary.id}/checkin` : null,
      method: canCheckIn ? 'POST' : null,
      payload: canCheckIn ? {} : null,
      display: {
        registrationId: primary.id,
        eventId: primary.event_id,
        eventTitle: primary.event_title,
        attendeeName: primary.attendee_name,
        attendeeEmail: primary.attendee_email,
        company: primary.company ?? null,
        ticketCode: primary.ticket_code,
        ticketType: primary.ticket_type,
        status: primary.status,
        checkedInAt: primary.checked_in_at ?? null,
        canCheckIn,
      },
    },
  };
}

export function answerLocally(message, context) {
  const trimmed = String(message ?? '').trim();
  const text = trimmed.toLowerCase();
  const events = context.events ?? [];
  const attendees = context.attendees ?? [];
  const sessions = context.sessions ?? [];
  const venues = context.venues ?? [];
  const eventBudgets = context.eventBudgets ?? [];
  const unpaidLines = context.unpaidLines ?? [];

  const now = new Date();
  const upcoming = events.filter((e) => new Date(e.ends_at ?? e.starts_at) > now && e.status !== 'cancelled');

  // 1. Scoped Actionable Confirm Cards (always deterministic & accurate)
  const createEventResult = parseCreateEventAction(trimmed, context);
  if (createEventResult) return createEventResult;

  const addBudgetResult = parseAddBudgetAction(trimmed, context);
  if (addBudgetResult) return addBudgetResult;

  // 2. Explicit ticket code or attendee lookup ("find attendee ...", "did X check in?", "ticket for X")
  const hasExplicitTicketCode = /\bEVT-[A-Z0-9]{4,}\b/i.test(trimmed);
  const hasExplicitEmail = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.test(trimmed);
  const asksAttendeeLookup = hasExplicitTicketCode
    || hasExplicitEmail
    || /\b(find|lookup|look up|search|locate|status of|ticket for)\s+(attendee|guest|person|ticket)?\b/.test(text)
    || /\bdid\s+[a-z]+\s+.*check\s*-?\s*in\b/.test(text)
    || /\bhas\s+[a-z]+\s+.*checked\s*-?\s*in\b/.test(text);

  if (asksAttendeeLookup && !/\b(which event|what event|all events|who is waitlisted)\b/.test(text)) {
    const matchedAttendees = findMatchingAttendees(trimmed, attendees);
    if (matchedAttendees.length > 0 || hasExplicitTicketCode || hasExplicitEmail || /\b(find attendee|lookup attendee|did .* check)\b/.test(text)) {
      return buildAttendeeCardResponse(matchedAttendees, trimmed);
    }
  }

  // 3. Waitlist queries (supports event-specific "who is waitlisted for [Event]?")
  if (/\b(waitlist|waitlisted|queue|waiting)\b/.test(text)) {
    const matchedEvent = findBestEvent(trimmed, events, 0.48);
    if (matchedEvent) {
      const queuedPeople = attendees.filter((a) => a.event_id === matchedEvent.id && a.status === 'waitlisted');
      if (queuedPeople.length === 0) {
        return {
          reply: `**[${matchedEvent.title}](/app/events/${matchedEvent.id})** currently has **0** people on the waitlist (${matchedEvent.registered}/${matchedEvent.capacity} registered).`,
          action: null,
        };
      }
      const list = queuedPeople
        .slice(0, 8)
        .map((p) => `- **${p.attendee_name}** (${p.attendee_email}) · \`${p.ticket_code}\``)
        .join('\n');
      return {
        reply: [
          `**Waitlist for [${matchedEvent.title}](/app/events/${matchedEvent.id})** (${queuedPeople.length} waiting):`,
          list,
        ].join('\n'),
        action: null,
      };
    }

    const queuedEvents = events.filter((e) => e.waitlisted > 0);
    if (queuedEvents.length === 0) {
      return {
        reply: 'No event currently has an active waitlist. Check live capacity across all events in [Reports](/app/reports).',
        action: null,
      };
    }
    return {
      reply: [
        `**Active Waitlists** (${context.totals.waitlisted} waiting across ${queuedEvents.length} event${queuedEvents.length === 1 ? '' : 's'}):`,
        ...queuedEvents.map(
          (e) => `- **[${e.title}](/app/events/${e.id})** — **${e.waitlisted}** waiting (${e.registered}/${e.capacity} registered)`,
        ),
        'Open [Reports](/app/reports) to sort the leaderboard by waitlist pressure.',
      ].join('\n'),
      action: null,
    };
  }

  // 4. Unpaid invoices
  if (/\b(unpaid|invoice|invoices|owe|owed|due|open bill|bills)\b/.test(text)) {
    const unpaidEvents = eventBudgets.filter((e) => e.unpaid_items > 0);
    if (unpaidEvents.length === 0) {
      return {
        reply: 'All committed budget lines are marked paid right now. View the full ledger in [Reports](/app/reports).',
        action: null,
      };
    }
    const eventSummary = unpaidEvents.map(
      (e) => `- **[${e.title}](/app/events/${e.id})** — ${e.unpaid_items} unpaid item${e.unpaid_items === 1 ? '' : 's'} totaling **${money(e.unpaid)}**`,
    );
    const topLines = unpaidLines.slice(0, 4).map(
      (line) => `  · ${line.label} (${line.event_title}): **${money(line.actual_cents)}**`,
    );
    return {
      reply: [
        `**Unpaid Invoices** (${money(context.budget.unpaid)} total):`,
        ...eventSummary,
        ...(topLines.length > 0 ? ['**Top open lines:**', ...topLines] : []),
      ].join('\n'),
      action: null,
    };
  }

  // 5. Speakers & agenda
  if (/\b(speaker|speakers|agenda|session|sessions|talk|talks|lineup)\b/.test(text)) {
    const matchedEvent = findBestEvent(trimmed, events, 0.48);
    const scoped = matchedEvent ? sessions.filter((s) => s.event_id === matchedEvent.id) : sessions;
    const withSpeakers = scoped.filter((s) => s.speaker);
    const list = withSpeakers.length > 0 ? withSpeakers : scoped;
    if (list.length === 0) {
      return {
        reply: matchedEvent
          ? `No agenda sessions are scheduled yet for **[${matchedEvent.title}](/app/events/${matchedEvent.id})**.`
          : 'No agenda sessions are scheduled yet.',
        action: null,
      };
    }
    return {
      reply: [
        matchedEvent ? `**Agenda for [${matchedEvent.title}](/app/events/${matchedEvent.id}):**` : '**Upcoming Agenda & Speakers:**',
        ...list.slice(0, 6).map(
          (s) =>
            `- **${s.title}**${s.speaker ? ` with ${s.speaker}` : ''} — [${s.event_title}](/app/events/${s.event_id}) (${formatDateTime(s.starts_at)}${s.room ? `, ${s.room}` : ''})`,
        ),
      ].join('\n'),
      action: null,
    };
  }

  // 6. Cost per guest
  if (/\b(per attendee|per guest|per person|per head|cost per)\b/.test(text)) {
    const withGuests = eventBudgets.filter((e) => e.registered > 0 && e.actual > 0);
    const globalPerGuest = context.totals.registrations > 0
      ? money(Math.round(context.budget.actual / context.totals.registrations))
      : '₱0';
    if (withGuests.length === 0) {
      return {
        reply: `**Average Cost per Guest:** ${globalPerGuest} (${money(context.budget.actual)} committed across ${context.totals.registrations} registrations).`,
        action: null,
      };
    }
    return {
      reply: [
        `**Cost per Registered Guest:** ${globalPerGuest} overall`,
        ...withGuests.slice(0, 5).map(
          (e) =>
            `- **[${e.title}](/app/events/${e.id})** — **${money(Math.round(e.actual / e.registered))}/guest** (${e.registered} registered, ${money(e.actual)} actual)`,
        ),
      ].join('\n'),
      action: null,
    };
  }

  // 7. Over-budget events
  if (/\b(over budget|over plan|exceed|overspend|overspending)\b/.test(text)) {
    const over = eventBudgets.filter((e) => e.actual > e.planned);
    if (over.length === 0) {
      return {
        reply: `No event is currently over budget — **${money(context.budget.actual)}** committed against **${money(context.budget.planned)}** planned overall. See details in [Reports](/app/reports).`,
        action: null,
      };
    }
    return {
      reply: [
        `**Events Over Budget** (${over.length}):`,
        ...over.map(
          (e) =>
            `- **[${e.title}](/app/events/${e.id})** — ${money(e.actual)} actual vs ${money(e.planned)} planned (**+${money(e.actual - e.planned)} over**)`,
        ),
      ].join('\n'),
      action: null,
    };
  }

  // 8. Budget summary (or event-specific budget)
  if (/\b(budget|cost|spend|spent|money|expense|expenses|financial)\b/.test(text)) {
    const matchedEvent = findBestEvent(trimmed, events, 0.48);
    if (matchedEvent) {
      const eb = eventBudgets.find((item) => item.id === matchedEvent.id);
      const planned = eb?.planned ?? 0;
      const actual = eb?.actual ?? 0;
      const unpaid = eb?.unpaid ?? 0;
      const diff = planned - actual;
      return {
        reply: [
          `**Budget for [${matchedEvent.title}](/app/events/${matchedEvent.id}):**`,
          `- **Planned:** ${money(planned)} · **Committed:** ${money(actual)}`,
          `- **Variance:** ${diff >= 0 ? `${money(diff)} remaining` : `${money(Math.abs(diff))} over plan`}`,
          `- **Unpaid:** ${money(unpaid)}${eb?.unpaid_items ? ` (${eb.unpaid_items} open item${eb.unpaid_items === 1 ? '' : 's'})` : ''}`,
        ].join('\n'),
        action: null,
      };
    }

    const variance = context.budget.planned - context.budget.actual;
    const perGuest = context.totals.registrations > 0
      ? money(Math.round(context.budget.actual / context.totals.registrations))
      : '₱0';
    const over = eventBudgets.filter((e) => e.actual > e.planned);
    return {
      reply: [
        '**Workspace Budget Summary:**',
        `- **Planned:** ${money(context.budget.planned)} · **Committed:** ${money(context.budget.actual)} (${perGuest}/guest)`,
        `- **Variance:** ${money(Math.abs(variance))} ${variance >= 0 ? 'under plan' : 'over plan'} · **Unpaid:** ${money(context.budget.unpaid)}`,
        ...(over.length > 0 ? [`- **Over plan:** ${over.map((e) => `[${e.title}](/app/events/${e.id})`).join(', ')}`] : []),
        'Review line-by-line variance in [Reports](/app/reports).',
      ].join('\n'),
      action: null,
    };
  }

  // 9. Capacity alerts / almost full
  if (/\b(almost full|near full|filling|capacity alert|sold out|fullest|high demand)\b/.test(text)) {
    const hot = events
      .filter((e) => e.status !== 'cancelled' && e.capacity > 0)
      .map((e) => ({ ...e, fillPct: Math.round(((e.confirmed ?? e.registered) / e.capacity) * 100) }))
      .filter((e) => e.fillPct >= 75 || e.waitlisted > 0)
      .sort((a, b) => b.fillPct - a.fillPct);

    if (hot.length === 0) {
      return {
        reply: 'No events are above 75% capacity right now. Track fill rates in [Reports](/app/reports).',
        action: null,
      };
    }
    return {
      reply: [
        '**High-Demand & Almost-Full Events:**',
        ...hot.slice(0, 5).map(
          (e) =>
            `- **[${e.title}](/app/events/${e.id})** — **${e.fillPct}%** full (${e.confirmed ?? e.registered}/${e.capacity}${e.waitlisted > 0 ? `, +${e.waitlisted} WL` : ''})`,
        ),
      ].join('\n'),
      action: null,
    };
  }

  // 10. Venues list
  if (/\b(venue|venues|room|rooms|location|locations|space|spaces)\b/.test(text)) {
    if (venues.length === 0) {
      return {
        reply: 'No venues are on file yet. Add one or discover nearby OpenStreetMap venues in [Venues](/app/venues).',
        action: null,
      };
    }
    return {
      reply: [
        `**Venues on File** (${venues.length}):`,
        ...venues.map((v) => `- **${v.name}**${v.city ? ` (${v.city})` : ''} — capacity **${v.capacity}**`),
        'Manage or discover nearby spaces in [Venues](/app/venues).',
      ].join('\n'),
      action: null,
    };
  }

  // 11. Check-in / door turnout stats
  if (/\b(check-?in|checked in|turnout|show-?up|attendance|door|scan)\b/.test(text)) {
    const matchedEvent = findBestEvent(trimmed, events, 0.48);
    if (matchedEvent) {
      const rate = matchedEvent.registered > 0 ? Math.round((matchedEvent.checked_in / matchedEvent.registered) * 100) : 0;
      return {
        reply: [
          `**Check-In Stats for [${matchedEvent.title}](/app/events/${matchedEvent.id}):**`,
          `- **Checked In:** ${matchedEvent.checked_in} of ${matchedEvent.registered} registered (**${rate}%** turnout)`,
          `- **Confirmed:** ${matchedEvent.confirmed ?? matchedEvent.registered} · **Waitlisted:** ${matchedEvent.waitlisted}`,
          'Open the [Door Desk](/app/desk) to scan tickets live.',
        ].join('\n'),
        action: null,
      };
    }

    const rate = context.totals.registrations > 0
      ? Math.round((context.totals.checked_in / context.totals.registrations) * 100)
      : 0;
    const activeCheckins = events.filter((e) => e.checked_in > 0).slice(0, 4);
    return {
      reply: [
        `**Check-In Conversion:** **${rate}%** (${context.totals.checked_in} of ${context.totals.registrations} registered)`,
        ...activeCheckins.map((e) => {
          const evRate = e.registered > 0 ? Math.round((e.checked_in / e.registered) * 100) : 0;
          return `- **[${e.title}](/app/events/${e.id})** — ${e.checked_in}/${e.registered} (**${evRate}%**)`;
        }),
        'Scan QR tickets at the [Door Desk](/app/desk) or compare turnout in [Reports](/app/reports).',
      ].join('\n'),
      action: null,
    };
  }

  // 12. Fuzzy match to a specific Event Deep-Dive
  const matchedEvent = findBestEvent(trimmed, events, 0.54);
  if (matchedEvent) {
    const eb = eventBudgets.find((item) => item.id === matchedEvent.id);
    const evSessions = sessions.filter((s) => s.event_id === matchedEvent.id);
    const checkinRate = matchedEvent.registered > 0
      ? Math.round((matchedEvent.checked_in / matchedEvent.registered) * 100)
      : 0;
    const fillRate = matchedEvent.capacity > 0
      ? Math.round(((matchedEvent.confirmed ?? matchedEvent.registered) / matchedEvent.capacity) * 100)
      : 0;
    const lines = [
      `**[${matchedEvent.title}](/app/events/${matchedEvent.id})** (${matchedEvent.status} · ${matchedEvent.category})`,
      `- **When & Where:** ${formatDateTime(matchedEvent.starts_at)} at ${matchedEvent.venue ?? 'Venue TBD'}`,
      `- **Attendance:** ${matchedEvent.registered}/${matchedEvent.capacity} registered (${fillRate}% fill), **${matchedEvent.checked_in}** checked in (${checkinRate}%), **${matchedEvent.waitlisted}** waitlisted`,
    ];
    if (eb && (eb.planned > 0 || eb.actual > 0)) {
      lines.push(`- **Budget:** ${money(eb.actual)} committed of ${money(eb.planned)} planned${eb.unpaid > 0 ? ` (${money(eb.unpaid)} unpaid)` : ''}`);
    }
    if (evSessions.length > 0) {
      lines.push(
        `- **Agenda (${evSessions.length}):** ${evSessions.slice(0, 3).map((s) => `${s.title}${s.speaker ? ` (${s.speaker})` : ''}`).join(' · ')}`,
      );
    }
    return { reply: lines.join('\n'), action: null };
  }

  // 13. Fuzzy match to an Attendee directly by name (e.g. just typing "Jordan Reyes")
  const directAttendees = findMatchingAttendees(trimmed, attendees);
  if (directAttendees.length > 0) {
    return buildAttendeeCardResponse(directAttendees, trimmed);
  }

  // 14. Schedule & Next Up ("what's next", "upcoming", "this week", "this month")
  if (/\b(next|upcoming|soon|calendar|schedule|this week|this month|today|tomorrow)\b/.test(text)) {
    let scoped = upcoming;
    let heading = '**Upcoming Schedule:**';
    if (/\bthis week\b/.test(text)) {
      const weekEnd = new Date(now.getTime() + 7 * 86400000);
      scoped = upcoming.filter((e) => new Date(e.starts_at) <= weekEnd);
      heading = '**Events in the Next 7 Days:**';
    } else if (/\bthis month\b/.test(text)) {
      const monthEnd = new Date(now.getTime() + 31 * 86400000);
      scoped = upcoming.filter((e) => new Date(e.starts_at) <= monthEnd);
      heading = '**Events in the Next 30 Days:**';
    }

    if (scoped.length === 0) {
      return {
        reply: 'No upcoming events match that window right now. Create a new one or say **"Create a draft event..."**.',
        action: null,
      };
    }

    return {
      reply: [
        heading,
        ...scoped.slice(0, 5).map(
          (e) =>
            `- **[${e.title}](/app/events/${e.id})** (${e.status}) — ${formatDateTime(e.starts_at)} at ${e.venue ?? 'Venue TBD'} · ${e.registered}/${e.capacity} registered${e.waitlisted > 0 ? ` (+${e.waitlisted} WL)` : ''}`,
        ),
      ].join('\n'),
      action: null,
    };
  }

  // 15. Workspace overview / health check / recommendations / totals
  if (/\b(overview|health|summary|how many|count|total|totals|recommend|suggest|priority|priorities|attention|status)\b/.test(text)) {
    const rate = context.totals.registrations > 0
      ? Math.round((context.totals.checked_in / context.totals.registrations) * 100)
      : 0;
    const overCount = eventBudgets.filter((e) => e.actual > e.planned).length;
    const nextEvent = upcoming[0];
    return {
      reply: [
        '**Live Workspace Health Check:**',
        `- **Events:** ${context.totals.events} total (${upcoming.length} upcoming) across ${context.totals.venues} venues`,
        `- **Registrations:** ${context.totals.registrations} total · **${context.totals.checked_in}** checked in (${rate}% turnout) · **${context.totals.waitlisted}** waitlisted`,
        `- **Budget:** ${money(context.budget.actual)} committed of ${money(context.budget.planned)} planned · ${money(context.budget.unpaid)} unpaid${overCount > 0 ? ` · ${overCount} over plan` : ''}`,
        ...(nextEvent ? [`- **Next Up:** [${nextEvent.title}](/app/events/${nextEvent.id}) on ${formatDateShort(nextEvent.starts_at)}`] : []),
        'Explore full rankings in [Reports](/app/reports) or scan at the [Door Desk](/app/desk).',
      ].join('\n'),
      action: null,
    };
  }

  // 16. Greeting or helpful contextual suggestions referencing real workspace events
  const isGreeting = /^(hi|hello|hey|yo|good\s+(morning|afternoon|evening)|help|what can you do)\b/.test(text);
  const sampleEvent = upcoming[0]?.title || events[0]?.title;
  const sampleAttendee = attendees[0]?.attendee_name;
  const suggestions = [
    '- **"What is next on the calendar?"**',
    ...(sampleEvent ? [`- **"Tell me about ${sampleEvent}"**`, `- **"Add ₱15,000 for AV to ${sampleEvent}"**`] : []),
    ...(sampleAttendee ? [`- **"Find attendee ${sampleAttendee}"**`] : []),
    '- **"Which invoices are unpaid?"** or **"Which events have a waitlist?"**',
    '- **"Create a draft event \'Community Mixer\' next Friday for 40 seats"**',
  ];

  return {
    reply: [
      isGreeting
        ? `Hi ${context.user?.full_name?.split(' ')[0] || 'there'}! I'm **Evie**, connected directly to your live local Eventure database.`
        : `I can answer questions and prepare 1-click actions directly from your live workspace (${events.length} events, ${context.totals.registrations} registrations). Try asking:`,
      ...suggestions,
    ].join('\n'),
    action: null,
  };
}
