import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Megaphone, Plus } from 'lucide-react';
import { CAMPAIGN_STATUS_LABELS, type CampaignStatus } from '@patriotai/shared';
import { useAuth } from '../hooks/useAuth';
import {
  useCampaignLifecycleAction,
  useCampaigns,
  useCreateCampaign,
  useDeleteCampaign,
  useDuplicateCampaign,
  type CampaignWithCounts,
} from '../hooks/useCampaigns';
import { usePhoneNumbers } from '../hooks/usePhoneNumbers';
import { Alert, Badge, Button, Card, Input, Label } from '../components/ui';
import { ApiClientError } from '../lib/apiClient';

const STATUS_TONE: Record<CampaignStatus, 'neutral' | 'success' | 'warning' | 'danger'> = {
  draft: 'neutral',
  scheduled: 'warning',
  running: 'success',
  paused: 'warning',
  completed: 'neutral',
  stopped: 'danger',
  failed: 'danger',
  archived: 'neutral',
};

export function CampaignsPage(): JSX.Element {
  const { hasPermission } = useAuth();
  const [showCreate, setShowCreate] = useState(false);
  const campaignsQuery = useCampaigns();
  const campaigns = campaignsQuery.data?.data ?? [];

  return (
    <div>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-ink-900">Campaigns</h1>
          <p className="mt-1 text-sm text-ink-500">Configure, launch and monitor your outbound dialing campaigns.</p>
        </div>
        {hasPermission('campaigns.create') && (
          <Button onClick={() => setShowCreate(true)}>
            <Plus className="h-4 w-4" /> New campaign
          </Button>
        )}
      </div>

      {showCreate && <CreateCampaignForm onClose={() => setShowCreate(false)} />}

      {campaignsQuery.isLoading && <p className="mt-8 text-sm text-ink-500">Loading campaigns...</p>}

      {!campaignsQuery.isLoading && campaigns.length === 0 && (
        <Card className="mt-8 flex flex-col items-center justify-center py-16 text-center">
          <Megaphone className="h-10 w-10 text-ink-300" />
          <p className="mt-3 text-sm font-medium text-ink-700">No campaigns yet</p>
          <p className="mt-1 text-sm text-ink-500">Create one to start dialing a lead list.</p>
        </Card>
      )}

      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {campaigns.map((c) => (
          <CampaignCard key={c.id} campaign={c} />
        ))}
      </div>
    </div>
  );
}

function CampaignCard({ campaign }: { campaign: CampaignWithCounts }): JSX.Element {
  const { hasPermission } = useAuth();
  const start = useCampaignLifecycleAction('start');
  const pause = useCampaignLifecycleAction('pause');
  const resume = useCampaignLifecycleAction('resume');
  const stop = useCampaignLifecycleAction('stop');
  const restart = useCampaignLifecycleAction('restart');
  const archive = useCampaignLifecycleAction('archive');
  const duplicate = useDuplicateCampaign();
  const deleteCampaign = useDeleteCampaign();

  const counts = campaign.counts;
  const called = counts.total - counts.pending - counts.retry_pending;
  const progressPct = counts.total > 0 ? Math.round((called / counts.total) * 100) : 0;
  const busy = start.isPending || pause.isPending || resume.isPending || stop.isPending || restart.isPending || archive.isPending || deleteCampaign.isPending;
  const [actionError, setActionError] = useState<{ message: string; reasons: string[] } | null>(null);

  // Runs a lifecycle action and, if the backend refuses (e.g. Start when
  // the campaign isn't ready), shows why instead of silently doing nothing.
  function run(action: typeof start, fallback: string) {
    setActionError(null);
    action.mutate(campaign.id, {
      onError: (err) => {
        const details = err instanceof ApiClientError ? (err.details as { errors?: { message: string }[] } | undefined) : undefined;
        setActionError({
          message: err instanceof ApiClientError ? err.message : fallback,
          reasons: (details?.errors ?? []).map((e) => e.message.replace(/^Campaign cannot start because /, '').replace(/^./, (c) => c.toUpperCase())),
        });
      },
    });
  }

  function handleDelete() {
    if (!window.confirm(`Delete "${campaign.name}"? This permanently removes the campaign and cannot be undone.`)) return;
    deleteCampaign.mutate(campaign.id, {
      onError: (err) => {
        window.alert(err instanceof ApiClientError ? err.message : 'Could not delete this campaign.');
      },
    });
  }

  return (
    <Card className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <Link to={`/campaigns/${campaign.id}`} className="truncate text-sm font-semibold text-ink-900 hover:underline">
            {campaign.name}
          </Link>
          {campaign.description && <p className="mt-0.5 truncate text-xs text-ink-500">{campaign.description}</p>}
        </div>
        <Badge tone={STATUS_TONE[campaign.status]}>{CAMPAIGN_STATUS_LABELS[campaign.status]}</Badge>
      </div>

      <div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-ink-100">
          <div className="h-full rounded-full bg-ink-900" style={{ width: `${progressPct}%` }} />
        </div>
        <div className="mt-1.5 flex justify-between text-xs text-ink-500">
          <span>Called: {called} / {counts.total}</span>
          <span>Remaining: {counts.pending + counts.retry_pending}</span>
        </div>
        {counts.outcomes ? (
          <>
            <div className="mt-2 grid grid-cols-3 gap-1.5 text-center">
              <OutcomeTile label="Connected" value={counts.outcomes.connected} tone="good" />
              <OutcomeTile label="Link sent" value={counts.outcomes.link_sent} tone="good" />
              <OutcomeTile label="Needs redial" value={counts.outcomes.needs_redial} tone="warn" />
            </div>
            <div className="mt-1.5 grid grid-cols-2 gap-x-4 gap-y-0.5 text-xs text-ink-500">
              <span>Voicemail: {counts.outcomes.voicemail}</span>
              <span>No answer: {counts.outcomes.no_answer}</span>
              <span>Hung up: {counts.outcomes.hung_up}</span>
              <span>Disconnected: {counts.outcomes.disconnected}</span>
              <span>Not interested: {counts.outcomes.not_interested}</span>
              <span>DNC: {counts.outcomes.dnc}</span>
            </div>
            {counts.outcomes.needs_redial > 0 && (
              <Link to={`/campaigns/${campaign.id}?tab=Leads&leads=${counts.outcomes.waiting_cooldown > 0 ? 'waiting' : 'due'}`} className="mt-1.5 block rounded-md bg-gold-50 px-2 py-1 text-xs text-ink-700 hover:bg-gold-100">
                Redial: <span className="font-medium">{counts.outcomes.ready_now}</span> ready now
                {counts.outcomes.waiting_cooldown > 0 && (
                  <>
                    , <span className="font-medium">{counts.outcomes.waiting_cooldown}</span> waiting on cooldown
                    {counts.outcomes.next_due_at && <> (next {new Date(counts.outcomes.next_due_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })})</>}
                  </>
                )}{' '}
                &rarr;
              </Link>
            )}
          </>
        ) : (
          <div className="mt-1.5 grid grid-cols-2 gap-x-4 gap-y-0.5 text-xs text-ink-500">
            <span>Connected: {counts.connected + counts.completed}</span>
            <span>DNC: {counts.dnc}</span>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between text-xs text-ink-500">
        <span>Concurrency: {counts.active_calls} / {campaign.concurrency_limit}</span>
        {campaign.calls_per_minute_limit && <span>{campaign.calls_per_minute_limit}/min</span>}
      </div>

      {actionError && (
        <Alert>
          <p className="font-medium">{actionError.message}</p>
          {actionError.reasons.length > 0 && (
            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs">
              {actionError.reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          )}
          {actionError.reasons.length > 0 && hasPermission('campaigns.edit') && (
            <Link to={`/campaigns/${campaign.id}?tab=Configuration`} className="mt-1 inline-block text-xs font-medium underline">
              Fix in campaign settings
            </Link>
          )}
        </Alert>
      )}

      {hasPermission('campaigns.start') && (
        <div className="flex flex-wrap gap-2 border-t border-ink-100 pt-3">
          {hasPermission('campaigns.edit') && (
            <Link to={`/campaigns/${campaign.id}?tab=Configuration`}>
              <Button
                variant="secondary"
                disabled={busy}
                title={campaign.status === 'running' ? 'Pause the campaign to edit its configuration' : undefined}
              >
                Edit
              </Button>
            </Link>
          )}
          {['draft', 'scheduled', 'paused'].includes(campaign.status) && (
            <Button variant="secondary" disabled={busy} onClick={() => run(campaign.status === 'paused' ? resume : start, 'Could not start this campaign.')}>
              {campaign.status === 'paused' ? 'Resume' : 'Start'}
            </Button>
          )}
          {campaign.status === 'running' && (
            <Button variant="secondary" disabled={busy} onClick={() => run(pause, 'Could not pause this campaign.')}>
              Pause
            </Button>
          )}
          {['running', 'paused', 'scheduled'].includes(campaign.status) && (
            <Button variant="secondary" disabled={busy} onClick={() => run(stop, 'Could not stop this campaign.')}>
              Stop
            </Button>
          )}
          {['stopped', 'completed', 'failed'].includes(campaign.status) && (
            <Button variant="secondary" disabled={busy} onClick={() => run(restart, 'Could not restart this campaign.')}>
              Restart
            </Button>
          )}
          <Button variant="ghost" disabled={duplicate.isPending} onClick={() => duplicate.mutate(campaign.id)}>
            Duplicate
          </Button>
          {['draft', 'stopped', 'completed', 'failed'].includes(campaign.status) && hasPermission('campaigns.delete') && (
            <>
              <Button variant="ghost" disabled={busy} onClick={() => run(archive, 'Could not archive this campaign.')}>
                Archive
              </Button>
              <Button variant="danger" disabled={busy} onClick={handleDelete}>
                Delete
              </Button>
            </>
          )}
          {campaign.status === 'archived' && hasPermission('campaigns.delete') && (
            <Button variant="danger" disabled={busy} onClick={handleDelete}>
              Delete
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}

function CreateCampaignForm({ onClose }: { onClose: () => void }): JSX.Element {
  const createCampaign = useCreateCampaign();
  const phoneNumbersQuery = usePhoneNumbers({ status: 'active' });
  const [name, setName] = useState('');
  const [phoneNumberId, setPhoneNumberId] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const campaign = await createCampaign.mutateAsync({ name, phone_number_id: phoneNumberId || undefined });
      window.location.assign(`/campaigns/${campaign.id}`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to create campaign.');
    }
  }

  return (
    <Card className="mt-6 max-w-lg">
      <form onSubmit={handleSubmit} className="space-y-4">
        <h2 className="text-sm font-semibold text-ink-900">New campaign</h2>
        {error && <Alert>{error}</Alert>}
        <div>
          <Label htmlFor="campaign-name">Name</Label>
          <Input id="campaign-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={200} />
        </div>
        <div>
          <Label htmlFor="campaign-phone">Phone number</Label>
          <select
            id="campaign-phone"
            className="w-full rounded-md border border-ink-300 bg-white px-3 py-2 text-sm text-ink-900 focus:border-ink-500 focus:outline-none focus:ring-1 focus:ring-ink-500"
            value={phoneNumberId}
            onChange={(e) => setPhoneNumberId(e.target.value)}
          >
            <option value="">Select later</option>
            {(phoneNumbersQuery.data?.data ?? []).map((p: any) => (
              <option key={p.id} value={p.id}>
                {p.friendly_name ?? p.phone_number}
              </option>
            ))}
          </select>
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={createCampaign.isPending}>
            Create draft
          </Button>
        </div>
      </form>
    </Card>
  );
}

function OutcomeTile({ label, value, tone }: { label: string; value: number; tone: 'good' | 'warn' }): JSX.Element {
  return (
    <div className={tone === 'good' ? 'rounded-md bg-royal-500/10 px-1 py-1' : 'rounded-md bg-gold-100 px-1 py-1'}>
      <div className="text-sm font-semibold text-ink-900">{value}</div>
      <div className="text-[10px] uppercase tracking-wide text-ink-500">{label}</div>
    </div>
  );
}
