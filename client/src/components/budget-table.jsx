import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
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
import { api } from '@/lib/api';
import { money, toCents } from '@/lib/format';
import { cn } from '@/lib/utils';

const CATEGORIES = ['venue', 'catering', 'av', 'marketing', 'staffing', 'logistics', 'other'];

export default function BudgetTable({ eventId, items, onChanged, readOnly = false }) {
  const [adding, setAdding] = useState(false);
  const [category, setCategory] = useState('venue');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  const planned = items.reduce((sum, item) => sum + item.planned_cents, 0);
  const actual = items.reduce((sum, item) => sum + item.actual_cents, 0);
  const variance = planned - actual;
  const percent = planned > 0 ? Math.round((actual / planned) * 100) : 0;

  async function addLine(submitEvent) {
    submitEvent.preventDefault();
    setPending(true);
    setError('');
    const form = new FormData(submitEvent.currentTarget);
    try {
      await api(`/api/events/${eventId}/budget`, {
        method: 'POST',
        body: {
          label: form.get('label'),
          category,
          plannedCents: toCents(form.get('planned')),
          actualCents: toCents(form.get('actual')),
          paid: form.get('paid') === 'on',
          notes: form.get('notes') || null,
        },
      });
      toast.success('Budget line added');
      setAdding(false);
      onChanged?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setPending(false);
    }
  }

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

  return (
    <div className="grid gap-4">
      <div className="grid gap-4 rounded-lg border bg-card p-4 sm:grid-cols-3">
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
        <div className="sm:col-span-3">
          <Progress value={percent} max={100} tone={percent > 100 ? 'rose' : percent > 85 ? 'apricot' : 'press'} />
          <p className="mt-1.5 text-xs text-muted-foreground">{percent}% of the planned budget is committed.</p>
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
              {!readOnly && <TableHead className="w-10" />}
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
                <TableCell className="font-medium">{item.label}</TableCell>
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
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-7 text-muted-foreground hover:text-destructive"
                      onClick={() => remove(item)}
                      aria-label={`Remove ${item.label}`}
                    >
                      <Trash2 />
                    </Button>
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

        {!readOnly && (
          <div className="border-t px-4 py-3">
            <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
              <Plus /> Add a line
            </Button>
          </div>
        )}
      </div>

      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add a budget line</DialogTitle>
            <DialogDescription>Plan the cost now, replace it with the real number when the invoice lands.</DialogDescription>
          </DialogHeader>
          <form className="grid gap-4" onSubmit={addLine}>
            <div className="grid gap-1.5">
              <Label htmlFor="budget-label">What is it for</Label>
              <Input id="budget-label" name="label" placeholder="Catering, 320 covers" required autoFocus />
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
                <Input id="budget-planned" name="planned" type="number" min={0} step="0.01" defaultValue="0" />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="budget-actual">Actual (USD)</Label>
                <Input id="budget-actual" name="actual" type="number" min={0} step="0.01" defaultValue="0" />
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="paid" className="size-4 accent-[var(--cobalt)]" /> Already paid
            </label>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setAdding(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending}>
                {pending ? 'Adding…' : 'Add line'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
