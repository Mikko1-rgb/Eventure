const moneyFormatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
});

const compactFormatter = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

export const money = (cents) => moneyFormatter.format(Number(cents ?? 0) / 100);
export const toCents = (value) => Math.round(Number(value || 0) * 100);
export const compact = (value) => compactFormatter.format(Number(value ?? 0));

export function tzShort(value = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZoneName: 'short' }).formatToParts(new Date(value));
  return parts.find((part) => part.type === 'timeZoneName')?.value ?? '';
}

export function dateTime(value) {
  if (!value) return '—';
  return new Date(value).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZoneName: 'short',
  });
}

export function dateShort(value) {
  if (!value) return '—';
  return new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function dateLong(value) {
  if (!value) return '—';
  return new Date(value).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

export function timeOnly(value) {
  if (!value) return '—';
  return new Date(value).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });
}

export function range(start, end) {
  if (!start) return '—';
  const tz = tzShort(start);
  const suffix = tz ? ` ${tz}` : '';
  const sameDay = new Date(start).toDateString() === new Date(end).toDateString();
  if (sameDay) return `${dateLong(start)} · ${timeOnly(start)}–${timeOnly(end)}${suffix}`;
  return `${dateLong(start)} ${timeOnly(start)} → ${dateLong(end)} ${timeOnly(end)}${suffix}`;
}

export function relative(value) {
  if (!value) return '—';
  const diff = new Date(value).getTime() - Date.now();
  const abs = Math.abs(diff);
  const minutes = Math.round(abs / 60000);
  const hours = Math.round(abs / 3600000);
  const days = Math.round(abs / 86400000);
  const unit =
    minutes < 60 ? `${minutes} min` : hours < 36 ? `${hours} hr` : `${days} day${days === 1 ? '' : 's'}`;
  return diff >= 0 ? `in ${unit}` : `${unit} ago`;
}

export function daysUntil(value) {
  return Math.ceil((new Date(value).getTime() - Date.now()) / 86400000);
}

// The date block on a ticket stub.
export function stubDate(value) {
  const date = new Date(value);
  return {
    day: String(date.getDate()).padStart(2, '0'),
    month: date.toLocaleDateString('en-US', { month: 'short' }).toUpperCase(),
  };
}

export function daysFromNow(offset) {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return date;
}

// <input type="datetime-local"> wants a local ISO string without a timezone.
export function toInputDateTime(value) {
  if (!value) return '';
  const date = new Date(value);
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(
    date.getMinutes(),
  )}`;
}

export const statusTone = {
  draft: 'muted',
  published: 'primary',
  live: 'rose',
  completed: 'press',
  cancelled: 'destructive',
  confirmed: 'press',
  pending: 'apricot',
  waitlisted: 'apricot',
};

export const statusLabel = {
  draft: 'Draft',
  published: 'Published',
  live: 'Live now',
  completed: 'Completed',
  cancelled: 'Cancelled',
  confirmed: 'Confirmed',
  pending: 'Pending',
  waitlisted: 'Waitlisted',
};

function csvCell(value) {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function downloadCsv(filename, header, rows) {
  const csv = [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function exportAttendeesCsv(filename, attendees, { includeEvent = false } = {}) {
  const header = [
    'Name',
    'Email',
    'Company',
    ...(includeEvent ? ['Event'] : []),
    'Ticket type',
    'Status',
    'Ticket code',
    'Checked in',
    'Checked out',
    'Registered at',
  ];
  const rows = attendees.map((person) => [
    person.attendee_name,
    person.attendee_email,
    person.company ?? '',
    ...(includeEvent ? [person.event_title ?? ''] : []),
    person.ticket_type,
    person.status,
    person.ticket_code,
    person.checked_in_at ? new Date(person.checked_in_at).toISOString() : '',
    person.checked_out_at ? new Date(person.checked_out_at).toISOString() : '',
    person.created_at ? new Date(person.created_at).toISOString() : '',
  ]);
  downloadCsv(filename, header, rows);
}
