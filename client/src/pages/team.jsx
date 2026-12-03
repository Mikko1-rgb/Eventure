import { useEffect, useState } from 'react';
import { ShieldCheck, Trash2, UserPlus } from 'lucide-react';
import { toast } from 'sonner';

import { ErrorNote, PageHeader, PageLoading } from '@/components/shared.jsx';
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api } from '@/lib/api';
import { dateShort, relative } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useAuth } from '@/lib/session';

function AddMemberDialog({ open, onOpenChange, onSaved }) {
  const [role, setRole] = useState('staff');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  useEffect(() => {
    setRole('staff');
    setError('');
  }, [open]);

  async function submit(event) {
    event.preventDefault();
    setPending(true);
    setError('');
    const form = new FormData(event.currentTarget);
    try {
      await api('/api/users', {
        method: 'POST',
        body: {
          fullName: form.get('fullName'),
          email: form.get('email'),
          password: form.get('password'),
          role,
        },
      });
      toast.success('Teammate added');
      onOpenChange(false);
      onSaved();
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
          <DialogTitle>Add a team member</DialogTitle>
          <DialogDescription>Only workspace organizers can create new organizer or staff accounts.</DialogDescription>
        </DialogHeader>
        <form key={open ? 'open' : 'closed'} className="grid gap-4" onSubmit={submit}>
          <div className="grid gap-1.5">
            <Label htmlFor="member-name">Full name</Label>
            <Input id="member-name" name="fullName" required autoFocus />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="member-email">Email</Label>
            <Input id="member-email" name="email" type="email" required />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="member-password">Temporary password</Label>
              <Input id="member-password" name="password" type="password" minLength={8} required />
            </div>
            <div className="grid gap-1.5">
              <Label>Role</Label>
              <Select value={role} onValueChange={setRole}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="staff">Staff</SelectItem>
                  <SelectItem value="admin">Organizer</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? 'Adding…' : 'Add teammate'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function TeamPage() {
  const list = useApi('/api/users');
  const { user } = useAuth();
  const [adding, setAdding] = useState(false);
  const users = list.data?.users ?? [];

  async function changeRole(person, role) {
    if (person.role === role) return;
    try {
      await api(`/api/users/${person.id}/role`, { method: 'PATCH', body: { role } });
      toast.success(`${person.full_name} is now ${role === 'admin' ? 'an organizer' : 'staff'}`);
      list.reload();
    } catch (err) {
      toast.error(err.message);
    }
  }

  async function removeMember(person) {
    if (!window.confirm(`Remove ${person.full_name} (${person.email}) from the team? Their active sessions will end immediately.`)) {
      return;
    }
    try {
      await api(`/api/users/${person.id}`, { method: 'DELETE' });
      toast.success(`${person.full_name} removed from team`);
      list.reload();
    } catch (err) {
      toast.error(err.message);
    }
  }

  return (
    <div className="reveal">
      <PageHeader
        title="Team"
        description="Team accounts are for organizers and staff. Guest RSVP records stay separate and do not need accounts."
        meta={<span>{users.length} organizer/staff account{users.length === 1 ? '' : 's'}</span>}
      >
        <Button size="sm" onClick={() => setAdding(true)}>
          <UserPlus /> Add teammate
        </Button>
      </PageHeader>

      <ErrorNote error={list.error} />

      {list.loading && !list.data ? (
        <PageLoading rows={3} />
      ) : (
        <div className="overflow-hidden rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Person</TableHead>
                <TableHead>Role</TableHead>
                <TableHead className="text-right">Registrations</TableHead>
                <TableHead>Joined</TableHead>
                <TableHead className="w-44">Access</TableHead>
                <TableHead className="w-12" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {users.map((person) => (
                <TableRow key={person.id}>
                  <TableCell>
                    <div className="flex items-center gap-2 font-medium">
                      {person.full_name}
                      {person.id === user?.id && <Badge variant="outline">you</Badge>}
                    </div>
                    <div className="text-xs text-muted-foreground">{person.email}</div>
                  </TableCell>
                  <TableCell>
                    <Badge variant={person.role === 'admin' ? 'primary' : 'muted'}>
                      {person.role === 'admin' ? (
                        <>
                          <ShieldCheck /> Organizer
                        </>
                      ) : (
                        'Staff'
                      )}
                    </Badge>
                  </TableCell>
                  <TableCell className="num text-right">{person.registrations}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {dateShort(person.created_at)}
                    <span className="block">{relative(person.created_at)}</span>
                  </TableCell>
                  <TableCell>
                    <Select
                      value={person.role}
                      onValueChange={(role) => changeRole(person, role)}
                      disabled={person.id === user?.id}
                    >
                      <SelectTrigger className="h-8 w-40">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="admin">Organizer</SelectItem>
                        <SelectItem value="staff">Staff</SelectItem>
                      </SelectContent>
                    </Select>
                  </TableCell>
                  <TableCell>
                    {person.id !== user?.id && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-8 text-muted-foreground hover:text-destructive"
                        onClick={() => removeMember(person)}
                        aria-label={`Remove ${person.full_name}`}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <AddMemberDialog open={adding} onOpenChange={setAdding} onSaved={list.reload} />
    </div>
  );
}
