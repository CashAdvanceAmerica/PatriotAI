import { Link } from 'react-router-dom';
import { MailCheck } from 'lucide-react';
import { useApplyEmails, type ApplyEmailItem } from '../hooks/useApplyEmails';
import { Badge, Card } from '../components/ui';

const TONE: Record<ApplyEmailItem['status'], 'success' | 'danger' | 'neutral'> = { sent: 'success', failed: 'danger', sending: 'neutral' };

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <Card>
      <p className="text-xs font-medium uppercase tracking-wide text-ink-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-ink-900">{value}</p>
    </Card>
  );
}

export function ApplyEmailsPage(): JSX.Element {
  const query = useApplyEmails();
  const stats = query.data?.stats;
  const items = query.data?.items ?? [];

  return (
    <div>
      <h1 className="text-2xl font-semibold text-ink-900">Apply Emails</h1>
      <p className="mt-1 text-sm text-ink-500">
        The apply-link email goes out automatically after a successful call, once per lead, to the email on the lead or the one the caller gave on the call.
      </p>

      <div className="mt-6 grid gap-4 sm:grid-cols-4">
        <Stat label="Sent (total)" value={stats?.sent ?? '-'} />
        <Stat label="Sent today (UTC)" value={stats?.sent_today ?? '-'} />
        <Stat label="Failed" value={stats?.failed ?? '-'} />
        <Stat label="Sending" value={stats?.sending ?? '-'} />
      </div>

      {query.isLoading && <p className="mt-8 text-sm text-ink-500">Loading...</p>}
      {query.isError && <p className="mt-8 text-sm text-red-600">Could not load apply emails.</p>}

      {!query.isLoading && items.length === 0 && (
        <Card className="mt-8 flex flex-col items-center justify-center py-16 text-center">
          <MailCheck className="h-10 w-10 text-ink-300" />
          <p className="mt-3 text-sm font-medium text-ink-700">No apply emails yet</p>
        </Card>
      )}

      {items.length > 0 && (
        <div className="mt-6 overflow-x-auto rounded-lg border border-ink-200">
          <table className="min-w-full divide-y divide-ink-200 text-sm">
            <thead className="bg-ink-50 text-left text-xs font-medium uppercase tracking-wide text-ink-500">
              <tr>
                <th className="px-4 py-2">Sent</th>
                <th className="px-4 py-2">Lead</th>
                <th className="px-4 py-2">Email</th>
                <th className="px-4 py-2">Campaign</th>
                <th className="px-4 py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100 bg-white">
              {items.map((e) => (
                <tr key={e.id}>
                  <td className="px-4 py-2 text-ink-900">{new Date(e.sent_at ?? e.created_at).toLocaleString()}</td>
                  <td className="px-4 py-2">
                    <Link className="text-royal-500 hover:underline" to={`/leads/${e.lead_id}`}>
                      {e.lead_name ?? 'Lead'}
                    </Link>
                  </td>
                  <td className="px-4 py-2 text-ink-700">{e.recipient_email}</td>
                  <td className="px-4 py-2 text-ink-700">{e.campaign_name ?? '-'}</td>
                  <td className="px-4 py-2">
                    <Badge tone={TONE[e.status]}>{e.status}</Badge>
                    {e.error && <p className="mt-1 max-w-xs text-xs text-red-600">{e.error}</p>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
