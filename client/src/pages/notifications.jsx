import { useState } from 'react';
import { BellOff, Check, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import { Empty, ErrorNote, PageHeader, PageLoading } from '@/components/shared.jsx';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { relative } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { cn } from '@/lib/utils';

const KIND_TONE = { info: 'primary', success: 'press', warning: 'apricot', alert: 'rose' };

export default function NotificationsPage() {
  const list = useApi('/api/notifications');
  const [filter, setFilter] = useState('all');

  const all = list.data?.notifications ?? [];
  const unread = list.data?.unread ?? 0;
  const items = filter === 'unread' ? all.filter((item) => !item.read_at) : all;

  async function markRead(item) {
    try {
      await api(`/api/notifications/${item.id}/read`, { method: 'PATCH' });
      list.reload();
    } catch (err) {
      toast.error(err.message);
    }
  }

  async function remove(item) {
    try {
      await api(`/api/notifications/${item.id}`, { method: 'DELETE' });
      list.reload();
    } catch (err) {
      toast.error(err.message);
    }
  }

  async function markAll() {
    try {
      await api('/api/notifications/read-all', { method: 'POST' });
      toast.success('All caught up');
      list.reload();
    } catch (err) {
      toast.error(err.message);
    }
  }

  return (
    <div className="reveal">
      <PageHeader
        title="Notifications"
        description="Registration confirmations, waitlist moves, event announcements and warnings about the plan."
        meta={<span>{unread} unread</span>}
      >
        <Button size="sm" variant="outline" onClick={markAll} disabled={unread === 0}>
          <Check /> Mark all read
        </Button>
      </PageHeader>

      <div className="mb-4 flex gap-1">
        {[
          ['all', 'Everything'],
          ['unread', 'Unread'],
        ].map(([value, label]) => (
          <button
            key={value}
            type="button"
            onClick={() => setFilter(value)}
            className={cn(
              'rounded-full border px-3 py-1.5 text-xs transition-colors',
              filter === value
                ? 'border-cobalt/30 bg-cobalt/10 font-medium text-cobalt'
                : 'border-border text-muted-foreground hover:bg-accent',
            )}
          >
            {label}
            {value === 'unread' && unread > 0 ? ` (${unread})` : ''}
          </button>
        ))}
      </div>

      <ErrorNote error={list.error} />

      {list.loading && !list.data ? (
        <PageLoading rows={3} />
      ) : items.length === 0 ? (
        <Empty
          title={filter === 'unread' ? 'Nothing unread' : 'No notifications yet'}
          body={
            filter === 'unread'
              ? 'You have read everything. New confirmations and announcements land here.'
              : 'Register for an event, or send an announcement, and it will show up here.'
          }
        />
      ) : (
        <ul className="grid gap-2">
          {items.map((item) => (
            <li
              key={item.id}
              className={cn(
                'flex items-start gap-3 rounded-lg border bg-card px-4 py-3',
                !item.read_at && 'border-l-2 border-l-cobalt',
              )}
            >
              <Badge variant={KIND_TONE[item.kind] ?? 'muted'} className="mt-1 size-2 rounded-full p-0" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <p className={cn('text-sm', !item.read_at && 'font-medium')}>{item.title}</p>
                  {item.event_title && (
                    <span className="text-xs text-muted-foreground">· {item.event_title}</span>
                  )}
                </div>
                {item.body && <p className="mt-0.5 text-sm text-muted-foreground">{item.body}</p>}
                <p className="mt-1 text-xs text-muted-foreground">{relative(item.created_at)}</p>
              </div>
              <div className="flex shrink-0 gap-0.5">
                {!item.read_at && (
                  <Button variant="ghost" size="icon" className="size-7" onClick={() => markRead(item)} aria-label="Mark as read">
                    <Check />
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-7 text-muted-foreground hover:text-destructive"
                  onClick={() => remove(item)}
                  aria-label="Delete notification"
                >
                  <Trash2 />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {items.length > 0 && (
        <p className="mt-4 flex items-center gap-1.5 text-xs text-muted-foreground">
          <BellOff className="size-3.5" /> Workspace alerts live in the app. Guest tickets and event announcements are sent via SMTP when configured.
        </p>
      )}
    </div>
  );
}
