import { useMemo, useState } from 'react';
import { FileText, Mic, PhoneCall, Radio, type LucideIcon } from 'lucide-react';
import type { CdrRow } from '@patriotai/shared';
import { useCdrList } from '../../hooks/useCdr';
import { CallDetailDrawer } from '../cdr/CallDetailDrawer';
import { Badge, Card } from '../ui';

type Section = 'calls' | 'campaigns' | 'recordings' | 'transcripts';

function fmtDuration(s: number | null): string {
  if (s == null) return '-';
  return s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`;
}
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : '-');

/** This lead's calls, campaigns, recordings and transcripts, from the
 * call records (CDR). Each call opens the full call detail panel. */
export function LeadActivity({ leadId }: { leadId: string }): JSX.Element {
  const [section, setSection] = useState<Section | null>(null);
  const [openCall, setOpenCall] = useState<string | null>(null);
  const query = useCdrList(1, 100, { lead_id: leadId });
  const calls = query.data?.data ?? [];

  const campaigns = useMemo(() => {
    const byName = new Map<string, { name: string; calls: number; connected: number; last: CdrRow }>();
    for (const c of calls) {
      const name = c.campaign_name ?? 'No campaign (manual / inbound)';
      const entry = byName.get(name) ?? { name, calls: 0, connected: 0, last: c };
      entry.calls += 1;
      if ((c.talk_duration_seconds ?? 0) > 0) entry.connected += 1;
      if ((c.started_at ?? '') > (entry.last.started_at ?? '')) entry.last = c;
      byName.set(name, entry);
    }
    return [...byName.values()];
  }, [calls]);
  const recordings = calls.filter((c) => c.has_recording);
  const transcripts = calls.filter((c) => c.has_transcript);

  const loading = query.isLoading;
  const tiles: { key: Section; icon: LucideIcon; title: string; count: number; empty: string }[] = [
    { key: 'calls', icon: PhoneCall, title: 'Call History', count: calls.length, empty: 'No calls to this lead yet.' },
    { key: 'campaigns', icon: Radio, title: 'Campaign History', count: campaigns.length, empty: 'This lead has not been in a campaign call yet.' },
    { key: 'recordings', icon: Mic, title: 'Recordings', count: recordings.length, empty: 'No recordings for this lead.' },
    { key: 'transcripts', icon: FileText, title: 'Transcripts', count: transcripts.length, empty: 'No transcripts for this lead.' },
  ];
  const active = tiles.find((t) => t.key === section);

  const callTable = (rows: CdrRow[], extra?: 'recording' | 'transcript') => (
    <div className="overflow-x-auto rounded-lg border border-ink-200">
      <table className="min-w-full divide-y divide-ink-200 text-sm">
        <thead className="bg-ink-50 text-left text-xs font-medium uppercase tracking-wide text-ink-500">
          <tr>
            <th className="px-4 py-2">Started</th>
            <th className="px-4 py-2">Campaign</th>
            <th className="px-4 py-2">Direction</th>
            <th className="px-4 py-2">Talk time</th>
            <th className="px-4 py-2">Outcome</th>
            <th className="px-4 py-2" />
          </tr>
        </thead>
        <tbody className="divide-y divide-ink-100 bg-white">
          {rows.map((c) => (
            <tr key={c.call_id} className="cursor-pointer hover:bg-ink-50" onClick={() => setOpenCall(c.call_id)}>
              <td className="px-4 py-2 text-ink-900">{when(c.started_at)}</td>
              <td className="px-4 py-2 text-ink-700">{c.campaign_name ?? '-'}</td>
              <td className="px-4 py-2 text-ink-700">{c.direction === 'inbound' ? 'Incoming' : 'Outgoing'}</td>
              <td className="px-4 py-2 text-ink-700">{fmtDuration(c.talk_duration_seconds)}</td>
              <td className="px-4 py-2">
                <Badge tone={(c.talk_duration_seconds ?? 0) > 0 ? 'success' : 'neutral'}>{c.disposition_name ?? c.status}</Badge>
              </td>
              <td className="px-4 py-2 text-right text-xs font-medium text-royal-500">
                {extra === 'recording' ? 'Play recording' : extra === 'transcript' ? 'Read transcript' : 'Open call'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="mt-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {tiles.map((t) => {
          const Icon = t.icon;
          const selected = section === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setSection(selected ? null : t.key)}
              className={`flex flex-col items-center justify-center rounded-lg border bg-white px-4 py-6 text-center shadow-sm transition hover:border-royal-500 hover:shadow ${selected ? 'border-royal-500 ring-2 ring-royal-500/20' : 'border-ink-200'}`}
            >
              <Icon className={`h-6 w-6 ${selected ? 'text-royal-500' : 'text-ink-400'}`} />
              <p className="mt-2 text-sm font-semibold text-ink-900">{t.title}</p>
              <p className="mt-1 text-2xl font-semibold text-ink-900">{loading ? '…' : t.count}</p>
              <p className="mt-1 text-xs text-ink-500">{selected ? 'Click to hide' : 'Click to view'}</p>
            </button>
          );
        })}
      </div>

      {query.isError && <p className="mt-4 text-sm text-red-600">Could not load this lead's calls.</p>}

      {active && !loading && (
        <div className="mt-4">
          <h2 className="mb-2 text-sm font-semibold text-ink-900">{active.title}</h2>
          {active.count === 0 ? (
            <Card className="py-8 text-center text-sm text-ink-500">{active.empty}</Card>
          ) : section === 'campaigns' ? (
            <div className="overflow-x-auto rounded-lg border border-ink-200">
              <table className="min-w-full divide-y divide-ink-200 text-sm">
                <thead className="bg-ink-50 text-left text-xs font-medium uppercase tracking-wide text-ink-500">
                  <tr>
                    <th className="px-4 py-2">Campaign</th>
                    <th className="px-4 py-2">Calls</th>
                    <th className="px-4 py-2">Connected</th>
                    <th className="px-4 py-2">Last call</th>
                    <th className="px-4 py-2">Last outcome</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-100 bg-white">
                  {campaigns.map((c) => (
                    <tr key={c.name} className="cursor-pointer hover:bg-ink-50" onClick={() => setOpenCall(c.last.call_id)}>
                      <td className="px-4 py-2 font-medium text-ink-900">{c.name}</td>
                      <td className="px-4 py-2 text-ink-700">{c.calls}</td>
                      <td className="px-4 py-2 text-ink-700">{c.connected}</td>
                      <td className="px-4 py-2 text-ink-700">{when(c.last.started_at)}</td>
                      <td className="px-4 py-2 text-ink-700">{c.last.disposition_name ?? c.last.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            callTable(section === 'recordings' ? recordings : section === 'transcripts' ? transcripts : calls, section === 'recordings' ? 'recording' : section === 'transcripts' ? 'transcript' : undefined)
          )}
        </div>
      )}

      {openCall && <CallDetailDrawer callId={openCall} onClose={() => setOpenCall(null)} onDeleted={() => setOpenCall(null)} />}
    </div>
  );
}
