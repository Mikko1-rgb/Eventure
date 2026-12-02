import { query } from './db.js';
import { countSeatsInLayout } from './lib.js';
import { streamCount } from './realtime.js';

// One function builds the whole dashboard, so the first paint and every live
// update carry exactly the same shape.
export async function analyticsSnapshot() {
  const [totals, trend, categories, budgetByEvent, upcoming, activity, ticketTypes, eventBreakdown] = await Promise.all([
    query(`
      select
        (select count(*) from events)::int as events,
        (select count(*) from events where status in ('published', 'live'))::int as published,
        (select count(*) from registrations where status <> 'cancelled')::int as registrations,
        (select count(*) from registrations where checked_in_at is not null)::int as checked_in,
        (select count(*) from registrations where status in ('confirmed', 'pending') and checked_in_at is null)::int as confirmed_pending,
        (select count(*) from registrations where status = 'waitlisted')::int as waitlisted,
        (select count(*) from registrations where status = 'cancelled')::int as cancelled,
        (select count(*) from registrations where seat_id is not null and status in ('confirmed', 'pending'))::int as seated_count,
        (select count(*) from registrations where seat_id is null and status <> 'cancelled')::int as general_rsvp_count,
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
      select e.id, e.title, e.status, e.category, e.capacity, e.starts_at, e.ends_at,
        v.name as venue_name,
        (select count(*) from registrations r where r.event_id = e.id and r.status <> 'cancelled')::int as registered,
        (select count(*) from registrations r where r.event_id = e.id and r.checked_in_at is not null)::int as checked_in
      from events e left join venues v on v.id = e.venue_id
      where e.status in ('published', 'live') and e.ends_at > now() - interval '1 day'
      order by e.starts_at asc limit 6
    `),
    query(`
      select a.id, a.action, a.method, a.created_at,
        r.attendee_name, r.ticket_type, r.seat_label, e.title as event_title, e.id as event_id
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
      select
        e.id, e.slug, e.title, e.status, e.category, e.capacity, e.starts_at, e.ends_at,
        v.name as venue_name, v.city as venue_city, v.layout_config as venue_layout,
        (select count(*) from registrations r where r.event_id = e.id and r.status <> 'cancelled')::int as registered,
        (select count(*) from registrations r where r.event_id = e.id and r.checked_in_at is not null)::int as checked_in,
        (select count(*) from registrations r where r.event_id = e.id and r.status in ('confirmed', 'pending') and r.checked_in_at is null)::int as confirmed_pending,
        (select count(*) from registrations r where r.event_id = e.id and r.status = 'waitlisted')::int as waitlisted,
        (select count(*) from registrations r where r.event_id = e.id and r.status = 'cancelled')::int as cancelled,
        (select count(*) from registrations r where r.event_id = e.id and r.seat_id is not null and r.status in ('confirmed', 'pending'))::int as seated_count,
        (select coalesce(sum(b.planned_cents), 0) from budget_items b where b.event_id = e.id)::int as budget_planned,
        (select coalesce(sum(b.actual_cents), 0) from budget_items b where b.event_id = e.id)::int as budget_spent,
        (select coalesce(sum(b.actual_cents), 0) from budget_items b where b.event_id = e.id and b.paid)::int as budget_paid
      from events e
      left join venues v on v.id = e.venue_id
      order by e.starts_at desc
    `),
  ]);

  const t = totals.rows[0];
  const eventsReport = eventBreakdown.rows.map((row) => ({
    id: row.id,
    slug: row.slug,
    title: row.title,
    status: row.status,
    category: row.category,
    starts_at: row.starts_at,
    ends_at: row.ends_at,
    venue_name: row.venue_name,
    venue_city: row.venue_city,
    capacity: row.capacity,
    registered: row.registered,
    checkedIn: row.checked_in,
    confirmedPending: row.confirmed_pending,
    waitlisted: row.waitlisted,
    cancelled: row.cancelled,
    totalSeats: countSeatsInLayout(row.venue_layout),
    seatedCount: row.seated_count,
    budgetPlanned: row.budget_planned,
    budgetSpent: row.budget_spent,
    budgetPaid: row.budget_paid,
  }));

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
    activity: activity.rows,
    ticketTypes: ticketTypes.rows,
    eventsReport,
    streams: streamCount(),
    generatedAt: new Date().toISOString(),
  };
}
