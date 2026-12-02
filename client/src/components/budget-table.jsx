import { useEffect, useState } from 'react';
import { Download, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';
import { downloadCsv, money, toCents } from '@/lib/format';
import { cn } from '@/lib/utils';

const CATEGORIES = ['venue', 'catering', 'av', 'marketing', 'staffing', 'logistics', 'other'];

function BudgetLineDialog({ open, onOpenChange, eventId, item = null, onSaved }) {
  const [category, setCategory] = useState(item?.category ?? 'venue');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  useEffect(() => {
    setCategory(CATEGORIES.includes(item?.category) ? item.category : 'venue');
    setError('');
  }, [item, open]);

  async function submit(submitEvent) {
    submitEvent.preventDefault();
    setPending(true);
    setError('');
    const form = new FormData(submitEvent.currentTarget);
    const body = {
      label: String(form.get('label') ?? '').trim(),
      category,
      plannedCents: toCents(form.get('planned')),
      actualCents: toCents(form.get('actual')),
      paid: form.get('paid') === 'on',
      notes: String(form.get('notes') ?? '').trim() || null,
    };
    try {
      if (item) await api(`/api/events/budget/${item.id}`, { method: 'PATCH', body });
      else await api(`/api/events/${eventId}/budget`, { method: 'POST', body });
      toast.success(item ? 'Budget line updated' : 'Budget line added');
      onOpenChange(false);
      onSaved?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{item ? 'Edit budget line' : 'Add a budget line'}</DialogTitle>
          <DialogDescription>
            {item
              ? 'Update the estimate, enter the final invoice amount, or add vendor notes.'
              : 'Plan the cost now, replace it with the real number when the invoice lands.'}
          </DialogDescription>
        </DialogHeader>
        <form key={item?.id ?? (open ? 'new' : 'closed')} className="grid gap-4" onSubmit={submit}>
          <div className="grid gap-1.5">
            <Label htmlFor="budget-label">What is it for</Label>
            <Input
              id="budget-label"
              name="label"
              defaultValue={item?.label ?? ''}
              placeholder="Catering, 320 covers"
              required
              autoFocus
            />
          </div>
          <div className="grid gap-1.5">
            <Label>Category</Label>
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CATEGORIES.map((value) => (
                  <SelectItem key={value} value={value} className="capitalize">
                    {value}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="budget-planned">Planned (USD)</Label>
              <Input
                id="budget-planned"
                name="planned"
                type="number"
                min={0}
                step="0.01"
                defaultValue={item ? item.planned_cents / 100 : 0}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="budget-actual">Actual (USD)</Label>
              <Input
                id="budget-actual"
                name="actual"
                type="number"
                min={0}
                step="0.01"
                defaultValue={item ? item.actual_cents / 100 : 0}
              />
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="budget-notes">Notes (optional)</Label>
            <Textarea
              id="budget-notes"
              name="notes"
              rows={2}
              defaultValue={item?.notes ?? ''}
              placeholder="Vendor, invoice #, or payment terms."
            />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="paid"
              defaultChecked={item?.paid ?? false}
              className="size-4 accent-[var(--cobalt)]"
            />
            Already paid
          </label>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? 'Saving…' : item ? 'Save changes' : 'Add line'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function BudgetTable({
  eventId,
  items,
  registered = 0,
  checkedIn = 0,
  onChanged,
  readOnly = false,
}) {
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(null);

  const planned = items.reduce((sum, item) => sum + item.planned_cents, 0);
  const actual = items.reduce((sum, item) => sum + item.actual_cents, 0);
  const paidTotal = items.reduce((sum, item) => sum + (item.paid ? item.actual_cents : 0), 0);
  const openTotal = Math.max(0, actual - paidTotal);
  const variance = planned - actual;
  const percent = planned > 0 ? Math.round((actual / planned) * 100) : actual > 0 ? 100 : 0;
  const costPerGuest = registered > 0 ? Math.round(actual / registered) : null;
  const costPerAttended = checkedIn > 0 ? Math.round(actual / checkedIn) : null;

  async function togglePaid(item) {
    try {
      await api(`/api/events/budget/${item.id}`, { method: 'PATCH', body: { paid: !item.paid } });
      onChanged?.();
    } catch (err) {
      toast.error(err.message);
    }
  }

  async function remove(item) {
    try {
      await api(`/api/events/budget/${item.id}`, { method: 'DELETE' });
      toast.success('Line removed');
      onChanged?.();
    } catch (err) {
      toast.error(err.message);
    }
  }

  function exportBudgetCsv() {
    const header = ['Line', 'Category', 'Planned (USD)', 'Actual (USD)', 'Variance (USD)', 'Paid', 'Notes'];
    const rows = items.map((item) => [
      item.label,
      item.category,
      (item.planned_cents / 100).toFixed(2),
      (item.actual_cents / 100).toFixed(2),
      ((item.planned_cents - item.actual_cents) / 100).toFixed(2),
      item.paid ? 'Paid' : 'Open',
      item.notes ?? '',
    ]);
    downloadCsv(`event-budget-${new Date().toISOString().slice(0, 10)}.csv`, header, rows);
  }

  return (
    <div className="grid gap-4">
      <div className="grid gap-4 rounded-lg border bg-card p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <div className="text-xs text-muted-foreground">Planned</div>
          <div className="num mt-1 font-display text-xl font-semibold">{money(planned)}</div>
        </div>
        <div>
          <div className="text-xs text-muted-foreground">Committed</div>
          <div className="num mt-1 font-display text-xl font-semibold">{money(actual)}</div>
        </div>
        <div>
          <div className="text-xs text-muted-foreground">{variance >= 0 ? 'Left to spend' : 'Over plan'}</div>
          <div className={cn('num mt-1 font-display text-xl font-semibold', variance < 0 && 'text-rose')}>
            {money(Math.abs(variance))}
          </div>
        </div>
        <div>
          <div className="text-xs text-muted-foreground">Cost / guest</div>
          <div className="num mt-1 font-display text-xl font-semibold">
            {costPerGuest === null ? '—' : money(costPerGuest)}
          </div>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {registered > 0
              ? `${registered} registered${costPerAttended !== null ? ` · ${money(costPerAttended)}/attended` : ''}`
              : 'No guests registered yet'}
          </p>
        </div>
        <div className="sm:col-span-2 lg:col-span-4">
          <Progress value={percent} max={100} tone={percent > 100 ? 'rose' : percent > 85 ? 'apricot' : 'press'} />
          <p className="mt-1.5 text-xs text-muted-foreground">
            {planned > 0
              ? `${percent}% of the planned budget is committed.`
              : actual > 0
                ? 'Unplanned costs committed.'
                : 'No costs planned yet.'}
            {actual > 0 && ` ${money(paidTotal)} paid · ${money(openTotal)} open.`}
          </p>
        </div>
      </div>

      <div className="rounded-lg border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Line</TableHead>
              <TableHead>Category</TableHead>
              <TableHead className="text-right">Planned</TableHead>
              <TableHead className="text-right">Actual</TableHead>
              <TableHead>Paid</TableHead>
              {!readOnly && <TableHead className="w-20" />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.length === 0 && (
              <TableRow>
                <TableCell colSpan={readOnly ? 5 : 6} className="py-8 text-center text-sm text-muted-foreground">
                  No budget lines yet. Add venue, catering and production costs to see the variance.
                </TableCell>
              </TableRow>
            )}
            {items.map((item) => (
              <TableRow key={item.id}>
                <TableCell>
                  <div className="font-medium">{item.label}</div>
                  {item.notes && <p className="mt-0.5 text-xs text-muted-foreground">{item.notes}</p>}
                </TableCell>
                <TableCell className="text-sm text-muted-foreground capitalize">{item.category}</TableCell>
                <TableCell className="num text-right">{money(item.planned_cents)}</TableCell>
                <TableCell className={cn('num text-right', item.actual_cents > item.planned_cents && 'text-rose')}>
                  {money(item.actual_cents)}
                </TableCell>
                <TableCell>
                  <button
                    type="button"
                    onClick={() => !readOnly && togglePaid(item)}
                    className={cn(!readOnly && 'cursor-pointer')}
                    aria-label={item.paid ? 'Mark unpaid' : 'Mark paid'}
                  >
                    <Badge variant={item.paid ? 'press' : 'muted'}>{item.paid ? 'Paid' : 'Open'}</Badge>
                  </button>
                </TableCell>
                {!readOnly && (
                  <TableCell>
                    <div className="flex justify-end gap-0.5">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-7 text-muted-foreground hover:text-foreground"
                        onClick={() => setEditing(item)}
                        aria-label={`Edit ${item.label}`}
                      >
                        <Pencil />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-7 text-muted-foreground hover:text-destructive"
                        onClick={() => remove(item)}
                        aria-label={`Remove ${item.label}`}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
          {items.length > 0 && (
            <TableFooter>
              <TableRow>
                <TableCell colSpan={2}>Total</TableCell>
                <TableCell className="num text-right">{money(planned)}</TableCell>
                <TableCell className="num text-right">{money(actual)}</TableCell>
                <TableCell colSpan={readOnly ? 1 : 2} />
              </TableRow>
            </TableFooter>
          )}
        </Table>

        {(!readOnly || items.length > 0) && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3">
            {!readOnly ? (
              <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
                <Plus /> Add a line
              </Button>
            ) : (
              <span />
            )}
            {items.length > 0 && (
              <Button variant="outline" size="sm" onClick={exportBudgetCsv}>
                <Download /> Export CSV
              </Button>
            )}
          </div>
        )}
      </div>

      <BudgetLineDialog open={adding} onOpenChange={setAdding} eventId={eventId} onSaved={onChanged} />
      <BudgetLineDialog
        open={Boolean(editing)}
        onOpenChange={(open) => !open && setEditing(null)}
        eventId={eventId}
        item={editing}
        onSaved={onChanged}
      />
    </div>
  );
}
