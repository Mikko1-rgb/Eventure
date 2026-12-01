import { query } from './db.js';
import { publish } from './realtime.js';
import { analyticsSnapshot } from './analytics.js';

// Notifications are rows, not emails: the bell in the app is the delivery
// channel, so a signed-in person sees them on any device.
export async function notify({ userIds, eventId = null, title, body = null, kind = 'info' }) {
  const ids = [...new Set((userIds ?? []).filter(Boolean))];
  if (ids.length === 0) return 0;

  await query(
    `insert into notifications (user_id, event_id, title, body, kind)
     select unnest($1::uuid[]), $2, $3, $4, $5`,
    [ids, eventId, title, body, kind],
  );
  publish('notification', { count: ids.length, title });
  return ids.length;
}

export async function notifyOrganizers(payload) {
  const { rows } = await query("select id from users where role in ('admin', 'staff')");
  return notify({ ...payload, userIds: rows.map((row) => row.id) });
}

// Every mutation ends here: one fresh snapshot pushed to every open dashboard,
// plus an optional check-in frame the event page listens for.
export async function broadcastAnalytics(checkin = null) {
  const snapshot = await analyticsSnapshot();
  publish('analytics', snapshot);
  if (checkin) publish('checkin', checkin);
  return snapshot;
}
