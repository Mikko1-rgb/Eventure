import { query } from './db.js';
import { streamCount } from './realtime.js';

// One function builds the whole dashboard, so the first paint and every live
// update carry exactly the same shape.
export async function analyticsSnapshot() {
  const [
    totals,
    trend,
    categories,
    budgetByEvent,
    upcoming,
    activity,
    ticketTypes,
    ticketTypesByEvent,
    actionItems,
    eventMetrics,
  ] = await Promise.all([
    query(`
      select
        (select count(*) from events)::int as events,
        (select count(*) from events where status in ('published', 'live'))::int as published,
        (select count(*) from events where status = 'live')::int as live,
        (select count(*) from events where status = 'draft')::int as draft,
        (select count(*) from events where status = 'completed')::int as completed,
        (select coalesce(sum(capacity), 0) from events where status <> 'cancelled')::int as capacity,
        (select count(*) from registrations where status <> 'cancelled')::int as registrations,
        (select count(*) from registrations where status in ('confirmed', 'pending'))::int as confirmed,
        (select count(*) from registrations where checked_in_at is not null and status <> 'cancelled')::int as checked_in,
        (select count(*) from registrations where status = 'waitlisted')::int as waitlisted,
        (select count(*) from registrations where status = 'cancelled')::int as cancelled,
        (select count(*) from venues)::int as venues,
        (select coalesce(sum(planned_cents), 0) from budget_items)::int as budget_planned,
        (select coalesce(sum(actual_cents), 0) from budget_items)::int as budget_actual,
        (select coalesce(sum(actual_cents), 0) from budget_items where paid)::int as budget_paid
    `),
    query(`
      select to_char(d, 'YYYY-MM-DD') as day,
        (select count(*) from registrations r where r.created_at::date = d and r.status <> 'cancelled')::int as registrations,
        (select count(*) from attendance_logs a where a.created_at::date = d and a.action = 'check_in')::int as checkins
      from generate_series(current_date - interval '13 days', current_date, interval '1 day') as d
      order by d
    `),
    query(`
      select e.category,
        count(r.id)::int as registrations,
        coalesce(sum(case when r.checked_in_at is not null then 1 else 0 end), 0)::int as checked_in
      from events e
      left join registrations r on r.event_id = e.id and r.status <> 'cancelled'
      group by e.category
      order by registrations desc, e.category
    `),
    query(`
      select e.id, e.title, e.status,
        coalesce(sum(b.planned_cents), 0)::int as planned,
        coalesce(sum(b.actual_cents), 0)::int as actual
      from events e left join budget_items b on b.event_id = e.id
      group by e.id, e.title, e.status
      having coalesce(sum(b.planned_cents), 0) + coalesce(sum(b.actual_cents), 0) > 0
      order by actual desc limit 6
    `),
    query(`
      select e.id, e.title, e.slug, e.status, e.category, e.accent, e.capacity, e.starts_at, e.ends_at,
        v.name as venue_name,
        (select count(*) from registrations r where r.event_id = e.id and r.status <> 'cancelled')::int as registered,
        (select count(*) from registrations r where r.event_id = e.id and r.status in ('confirmed', 'pending'))::int as confirmed,
        (select count(*) from registrations r where r.event_id = e.id and r.checked_in_at is not null and r.status <> 'cancelled')::int as checked_in,
        (select count(*) from registrations r where r.event_id = e.id and r.status = 'waitlisted')::int as waitlisted
      from events e left join venues v on v.id = e.venue_id
      where e.status in ('published', 'live') and e.ends_at > now() - interval '1 day'
      order by e.starts_at asc limit 6
    `),
    query(`
      select a.id, a.action, a.method, a.created_at,
        r.attendee_name, r.ticket_type, e.title as event_title, e.id as event_id
      from attendance_logs a
      join registrations r on r.id = a.registration_id
      join events e on e.id = a.event_id
      order by a.created_at desc limit 10
    `),
    query(`
      select ticket_type, count(*)::int as count
      from registrations where status <> 'cancelled'
      group by ticket_type order by count desc
    `),
    query(`
      select event_id, ticket_type, count(*)::int as count
      from registrations where status <> 'cancelled'
      group by event_id, ticket_type order by count desc, ticket_type asc
    `),
    query(`
      select ranked.*
      from (
        select actions.*,
          row_number() over (partition by kind order by starts_at asc nulls last, event_id) as kind_rank,
          count(*) over ()::int as total_count
        from (
          select e.id as event_id, e.title, 'waitlist'::text as kind, 1 as priority,
            count(*)::int as item_count, null::int as amount_cents, e.starts_at
          from events e
          join registrations r on r.event_id = e.id and r.status = 'waitlisted'
          where e.status in ('published', 'live') and e.ends_at > now() - interval '1 day'
          group by e.id, e.title, e.starts_at

          union all

          select e.id, e.title, 'unpaid', 2,
            count(*)::int, sum(b.actual_cents)::int, e.starts_at
          from events e
          join budget_items b on b.event_id = e.id and not b.paid and b.actual_cents > 0
          where e.status <> 'cancelled'
          group by e.id, e.title, e.starts_at

          union all

          select e.id, e.title, 'draft', 3, 0::int, null::int, e.starts_at
          from events e
          where e.status = 'draft' and e.ends_at > now()

          union all

          select e.id, e.title, 'venue', 4, 0::int, null::int, e.starts_at
          from events e
          where e.status in ('published', 'live')
            and e.starts_at > now() - interval '1 day'
            and e.venue_id is null

          union all

          select e.id, e.title, 'capacity', 5, 0::int, null::int, e.starts_at
          from events e
          join venues v on v.id = e.venue_id
          where e.status in ('published', 'live')
            and e.starts_at > now() - interval '1 day'
            and v.capacity > 0
            and e.capacity > v.capacity
        ) actions
      ) ranked
      where kind_rank <= 4
      order by priority, starts_at asc
      limit 10
    `),
    query(`
      select e.id, e.title, e.slug, e.status, e.category, e.accent, e.capacity, e.starts_at, e.ends_at,
        v.name as venue_name,
        (select count(*) from registrations r where r.event_id = e.id and r.status <> 'cancelled')::int as registered,
        (select count(*) from registrations r where r.event_id = e.id and r.status in ('confirmed', 'pending'))::int as confirmed,
        (select count(*) from registrations r where r.event_id = e.id and r.checked_in_at is not null and r.status <> 'cancelled')::int as checked_in,
        (select count(*) from registrations r where r.event_id = e.id and r.status = 'waitlisted')::int as waitlisted,
        (select count(*) from registrations r where r.event_id = e.id and r.status = 'cancelled')::int as cancelled,
        (select coalesce(sum(b.planned_cents), 0) from budget_items b where b.event_id = e.id)::int as budget_planned,
        (select coalesce(sum(b.actual_cents), 0) from budget_items b where b.event_id = e.id)::int as budget_actual,
        (select count(*) from budget_items b where b.event_id = e.id and not b.paid and b.actual_cents > 0)::int as unpaid_items
      from events e left join venues v on v.id = e.venue_id
      where e.status <> 'cancelled'
      order by e.starts_at asc
      limit 24
    `),
  ]);

  const t = totals.rows[0];
  return {
    totals: {
      ...t,
      checkinRate: t.registrations > 0 ? Math.round((t.checked_in / t.registrations) * 100) : 0,
      budgetVariance: t.budget_planned - t.budget_actual,
    },
    trend: trend.rows,
    categories: categories.rows,
    budgetByEvent: budgetByEvent.rows,
    upcoming: upcoming.rows,
    events: eventMetrics.rows,
    activity: activity.rows,
    ticketTypes: ticketTypes.rows,
    ticketTypesByEvent: ticketTypesByEvent.rows,
    actionItems: actionItems.rows,
    streams: streamCount(),
    generatedAt: new Date().toISOString(),
  };
}
