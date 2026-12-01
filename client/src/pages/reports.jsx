import { Download } from 'lucide-react';

import { BarList, ErrorNote, PageHeader, PageLoading, StatBand } from '@/components/shared.jsx';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { compact, dateShort, money } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { cn } from '@/lib/utils';

function csvCell(value) {
  const text = String(value ?? '');
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export default function ReportsPage() {
  const analytics = useApi('/api/analytics');
  const events = useApi('/api/events');

  if (analytics.loading && !analytics.data) return <PageLoading rows={4} />;
  if (analytics.error) return <ErrorNote error={analytics.error} />;
  if (events.error) return <ErrorNote error={events.error} />;

  const { totals, categories, ticketTypes } = analytics.data;
  const rows = events.data?.events ?? [];

  const sums = rows.reduce(
    (acc, event) => ({
      registered: acc.registered + event.registered,
      checkedIn: acc.checkedIn + event.checked_in,
      planned: acc.planned + event.budget_planned,
      actual: acc.actual + event.budget_actual,
    }),
    { registered: 0, checkedIn: 0, planned: 0, actual: 0 },
  );

  const variance = sums.planned - sums.actual;

  function exportCsv() {
    const header = [
      'Event',
      'Status',
      'Category',
      'Start',
      'Venue',
      'Capacity',
      'Registered',
      'Checked in',
      'Turnout %',
      'Budget planned',
      'Budget actual',
      'Variance',
    ];
    const lines = rows.map((event) => [
      event.title,
      event.status,
      event.category,
      new Date(event.starts_at).toISOString(),
      event.venue_name ?? '',
      event.capacity,
      event.registered,
      event.checked_in,
      event.registered ? Math.round((event.checked_in / event.registered) * 100) : 0,
      (event.budget_planned / 100).toFixed(2),
      (event.budget_actual / 100).toFixed(2),
      ((event.budget_planned - event.budget_actual) / 100).toFixed(2),
    ]);

    const csv = [header, ...lines].map((row) => row.map(csvCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `eventure-events-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="reveal">
      <PageHeader
        title="Reports"
        description="Attendance and money, event by event. The numbers here are the same ones the dashboard streams."
        meta={<span>Generated {new Date().toLocaleString('en-US')}</span>}
      >
        <Button size="sm" variant="outline" onClick={exportCsv}>
          <Download /> Export CSV
        </Button>
      </PageHeader>

      <StatBand
        stats={[
          { label: 'Registrations', value: compact(sums.registered), note: 'across every event' },
          {
            label: 'Attended',
            value: compact(sums.checkedIn),
            note: `${sums.registered ? Math.round((sums.checkedIn / sums.registered) * 100) : 0}% turnout`,
          },
          { label: 'Budget planned', value: money(sums.planned), note: 'all lines' },
          {
            label: variance >= 0 ? 'Under plan' : 'Over plan',
            value: money(Math.abs(variance)),
            note: `${money(sums.actual)} committed`,
          },
        ]}
      />

      <section className="mt-6 overflow-hidden rounded-lg border bg-card">
        <header className="border-b px-4 py-3">
          <h2 className="text-sm font-semibold">Event breakdown</h2>
        </header>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Event</TableHead>
              <TableHead>Date</TableHead>
              <TableHead className="text-right">Capacity</TableHead>
              <TableHead className="text-right">Registered</TableHead>
              <TableHead className="text-right">Attended</TableHead>
              <TableHead className="text-right">Turnout</TableHead>
              <TableHead className="text-right">Budget</TableHead>
              <TableHead className="text-right">Variance</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={8} className="py-8 text-center text-sm text-muted-foreground">
                  No events to report on yet.
                </TableCell>
              </TableRow>
            )}
            {rows.map((event) => {
              const turnout = event.registered ? Math.round((event.checked_in / event.registered) * 100) : 0;
              const eventVariance = event.budget_planned - event.budget_actual;
              return (
                <TableRow key={event.id}>
                  <TableCell>
                    <div className="font-medium">{event.title}</div>
                    <div className="text-xs text-muted-foreground capitalize">
                      {event.category} · {event.status}
                    </div>
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">{dateShort(event.starts_at)}</TableCell>
                  <TableCell className="num text-right">{event.capacity}</TableCell>
                  <TableCell className="num text-right">{event.registered}</TableCell>
                  <TableCell className="num text-right">{event.checked_in}</TableCell>
                  <TableCell
                    className={cn(
                      'num text-right',
                      turnout >= 80 ? 'text-press' : turnout >= 50 ? 'text-apricot' : 'text-muted-foreground',
                    )}
                  >
                    {turnout}%
                  </TableCell>
                  <TableCell className="num text-right">
                    {money(event.budget_actual)}
                    <span className="block text-[11px] text-muted-foreground">of {money(event.budget_planned)}</span>
                  </TableCell>
                  <TableCell className={cn('num text-right', eventVariance < 0 ? 'text-rose' : 'text-press')}>
                    {eventVariance < 0 ? '−' : ''}
                    {money(Math.abs(eventVariance))}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
          {rows.length > 0 && (
            <TableFooter>
              <TableRow>
                <TableCell colSpan={3}>Total</TableCell>
                <TableCell className="num text-right">{sums.registered}</TableCell>
                <TableCell className="num text-right">{sums.checkedIn}</TableCell>
                <TableCell className="num text-right">
                  {sums.registered ? Math.round((sums.checkedIn / sums.registered) * 100) : 0}%
                </TableCell>
                <TableCell className="num text-right">{money(sums.actual)}</TableCell>
                <TableCell className={cn('num text-right', variance < 0 ? 'text-rose' : 'text-press')}>
                  {variance < 0 ? '−' : ''}
                  {money(Math.abs(variance))}
                </TableCell>
              </TableRow>
            </TableFooter>
          )}
        </Table>
      </section>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <section className="rounded-lg border bg-card">
          <header className="border-b px-4 py-3">
            <h2 className="text-sm font-semibold">Registrations by category</h2>
          </header>
          <div className="px-4 py-4">
            <BarList items={categories} />
          </div>
        </section>

        <section className="rounded-lg border bg-card">
          <header className="border-b px-4 py-3">
            <h2 className="text-sm font-semibold">Ticket mix</h2>
          </header>
          <div className="px-4 py-4">
            <BarList
              items={ticketTypes.map((row) => ({ ...row, label: row.ticket_type }))}
              labelKey="label"
              valueKey="count"
            />
          </div>
        </section>
      </div>

      <p className="mt-6 text-xs text-muted-foreground">
        {totals.events} events · {totals.registrations} registrations · {totals.budget_paid ? money(totals.budget_paid) : '$0'} already paid out
      </p>
    </div>
  );
}
