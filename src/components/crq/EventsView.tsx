import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { useEvents, CanonicalEvent } from '@/hooks/useCrqData';
import { EmptyState } from './SampleDataNotice';

const TIER_COLOR: Record<string, string> = {
  Critical: 'border-red-500 text-red-400', High: 'border-orange-500 text-orange-400',
  Medium: 'border-yellow-500 text-yellow-400', Low: 'border-slate-500 text-slate-300',
};

export function EventsTable({ events, compact = false }: { events: CanonicalEvent[]; compact?: boolean }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="text-slate-300">When</TableHead>
          <TableHead className="text-slate-300">Type</TableHead>
          <TableHead className="text-slate-300">Tier</TableHead>
          <TableHead className="text-slate-300">Bucket</TableHead>
          {!compact && <TableHead className="text-slate-300">Source</TableHead>}
          {!compact && <TableHead className="text-slate-300">Summary</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {events.map((e) => (
          <TableRow key={e.id}>
            <TableCell className="text-slate-300 whitespace-nowrap">{new Date(e.occurred_at).toLocaleString()}</TableCell>
            <TableCell className="text-white">{e.event_type}</TableCell>
            <TableCell>{e.canonical_tier ? <Badge variant="outline" className={TIER_COLOR[e.canonical_tier]}>{e.canonical_tier}</Badge> : '—'}</TableCell>
            <TableCell><code className="text-blue-300">{e.bucket_key}</code></TableCell>
            {!compact && <TableCell className="text-slate-300">{e.source_system}</TableCell>}
            {!compact && <TableCell className="text-slate-300">{String(e.payload?.summary ?? e.source_ref ?? '')}</TableCell>}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export function EventsView() {
  const events = useEvents();
  return (
    <Card className="bg-slate-800/50 border-slate-700">
      <CardHeader>
        <CardTitle className="text-white">Risk events</CardTitle>
        <CardDescription className="text-slate-400">
          Normalised threat, vulnerability, loss and cost events from connected sources (canonical event envelope).
        </CardDescription>
      </CardHeader>
      <CardContent>
        {events.isLoading ? <p className="text-slate-400">Loading…</p>
          : events.error ? <p className="text-red-400">Could not load events: {(events.error as Error).message}</p>
          : (events.data ?? []).length === 0 ? <EmptyState title="No events yet" body="Events appear here once a data source is connected." />
          : <EventsTable events={events.data ?? []} />}
      </CardContent>
    </Card>
  );
}
