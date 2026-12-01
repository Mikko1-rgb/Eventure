import { ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';

import { ErrorNote, PageHeader, PageLoading } from '@/components/shared.jsx';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api } from '@/lib/api';
import { dateShort, relative } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useAuth } from '@/lib/session';

export default function TeamPage() {
  const list = useApi('/api/users');
  const { user } = useAuth();
  const users = list.data?.users ?? [];

  async function changeRole(person, role) {
    if (person.role === role) return;
    try {
      await api(`/api/users/${person.id}/role`, { method: 'PATCH', body: { role } });
      toast.success(`${person.full_name} is now ${role === 'admin' ? 'an organizer' : 'an attendee'}`);
      list.reload();
    } catch (err) {
      toast.error(err.message);
    }
  }

  return (
    <div className="reveal">
      <PageHeader
        title="Team"
        description="Organizers can run every event; attendees can register and hold tickets. Account roles are the only difference."
        meta={<span>{users.filter((person) => person.role === 'admin').length} organizers · {users.length} accounts</span>}
      />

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
                        'Attendee'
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
                        <SelectItem value="user">Attendee</SelectItem>
                      </SelectContent>
                    </Select>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
