import { useState } from 'react';
import type { TelephonyProviderSummary } from '@patriotai/shared';
import { useAuth } from '../../hooks/useAuth';
import {
  useDisconnectTelephonyProvider,
  useSaveTelephonyProviderCredentials,
  useTelephonyProviderBalance,
  useTelephonyProviders,
  useTestTelephonyProviderConnection,
} from '../../hooks/useTelephonyProviders';
import { Alert, Badge, Button, Card, Input, Label } from '../../components/ui';
import { ApiClientError } from '../../lib/apiClient';

function formatBalance(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

/** Real-time balance, straight from the provider's own billing API -
 * only fetched once this provider is actually connected (a balance call
 * against unconfigured/broken credentials would just repeat the same
 * error the connection status card already shows). */
function BalanceLine({ provider }: { provider: TelephonyProviderSummary }): JSX.Element | null {
  const enabled = provider.status === 'connected';
  const balanceQuery = useTelephonyProviderBalance(provider.key, enabled);

  if (!enabled) return null;
  if (balanceQuery.isLoading) return <p className="mt-2 text-xs text-ink-500">Loading balance...</p>;
  if (balanceQuery.isError) {
    return <p className="mt-2 text-xs text-red-600">Could not load balance: {balanceQuery.error instanceof ApiClientError ? balanceQuery.error.message : 'unknown error'}</p>;
  }
  const balance = balanceQuery.data?.balance;
  if (!balance) return null;
  return (
    <p className="mt-2 text-sm font-semibold text-ink-900">
      Balance: <span className="font-mono">{formatBalance(balance.amount, balance.currency)}</span>
    </p>
  );
}

function TwilioTelnyxCard({ provider }: { provider: TelephonyProviderSummary }): JSX.Element {
  const { hasPermission } = useAuth();
  const canManage = hasPermission('numbers.manage');
  const save = useSaveTelephonyProviderCredentials();
  const test = useTestTelephonyProviderConnection();
  const disconnect = useDisconnectTelephonyProvider();
  const isConnected = Boolean(provider.masked_credential);
  const numberCount = provider.number_count ?? 0;
  const [confirmingDisconnect, setConfirmingDisconnect] = useState(false);
  const [removeNumbers, setRemoveNumbers] = useState(true);
  const [disconnectMessage, setDisconnectMessage] = useState<string | null>(null);

  const [accountSid, setAccountSid] = useState('');
  const [authToken, setAuthToken] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null);

  async function handleSave() {
    setError(null);
    setSaved(false);
    try {
      if (provider.key === 'twilio') {
        if (!accountSid.trim() || !authToken.trim()) throw new Error('Both an Account SID and Auth Token are required.');
        await save.mutateAsync({ key: 'twilio', account_sid: accountSid.trim(), auth_token: authToken.trim() });
      } else {
        if (!apiKey.trim()) throw new Error('An API key is required.');
        await save.mutateAsync({ key: 'telnyx', api_key: apiKey.trim() });
      }
      setAccountSid('');
      setAuthToken('');
      setApiKey('');
      setSaved(true);
      setDisconnectMessage(null);
    } catch (err) {
      setError(err instanceof ApiClientError || err instanceof Error ? err.message : 'Could not save credentials.');
    }
  }

  async function handleDisconnect() {
    setError(null);
    setSaved(false);
    setTestResult(null);
    try {
      const result = await disconnect.mutateAsync({ key: provider.key, removeNumbers: removeNumbers && numberCount > 0 });
      setConfirmingDisconnect(false);
      setDisconnectMessage(
        result.numbers_removed > 0
          ? `Disconnected. ${result.numbers_removed} number${result.numbers_removed === 1 ? '' : 's'} removed (call history is kept).`
          : 'Disconnected.',
      );
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not disconnect.');
    }
  }

  async function handleTest() {
    setTestResult(null);
    try {
      const result = await test.mutateAsync(provider.key);
      setTestResult({ success: result.success, message: result.success ? 'Connection verified.' : result.last_error ?? 'Connection failed.' });
    } catch (err) {
      setTestResult({ success: false, message: err instanceof ApiClientError ? err.message : 'Connection test failed.' });
    }
  }

  return (
    <Card>
      <div className="flex items-center gap-2">
        <h3 className="text-sm font-semibold text-ink-900">{provider.display_name}</h3>
        <Badge tone={provider.status === 'connected' ? 'success' : provider.status === 'error' ? 'danger' : 'neutral'}>
          {provider.status.replace('_', ' ')}
        </Badge>
      </div>
      {provider.masked_credential && <p className="mt-1 text-xs text-ink-500">Current: {provider.masked_credential}</p>}
      {provider.last_error && <p className="mt-1 text-xs text-red-600">{provider.last_error}</p>}
      {provider.last_synced_at && <p className="mt-1 text-xs text-ink-500">Last synced: {new Date(provider.last_synced_at).toLocaleString()}</p>}
      <BalanceLine provider={provider} />

      {canManage && (
        <div className="mt-4 space-y-2">
          {error && <Alert>{error}</Alert>}
          {saved && !error && <Alert variant="success">Credentials saved. Click "Test connection" to confirm they work.</Alert>}
          {disconnectMessage && !error && <Alert variant="success">{disconnectMessage}</Alert>}
          {provider.key === 'twilio' ? (
            <>
              <div>
                <Label htmlFor="twilio-sid">Account SID</Label>
                <Input
                  id="twilio-sid"
                  name="twilio-account-sid"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="AC..."
                  value={accountSid}
                  onChange={(e) => setAccountSid(e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="twilio-token">Auth Token</Label>
                <Input
                  id="twilio-token"
                  name="twilio-auth-token"
                  type="password"
                  autoComplete="new-password"
                  placeholder={provider.masked_credential ? 'Enter a new value to replace it' : 'Auth token'}
                  value={authToken}
                  onChange={(e) => setAuthToken(e.target.value)}
                />
              </div>
            </>
          ) : (
            <div>
              <Label htmlFor="telnyx-key">API key</Label>
              <Input
                id="telnyx-key"
                name="telnyx-api-key"
                type="password"
                autoComplete="new-password"
                placeholder={provider.masked_credential ? 'Enter a new value to replace it' : 'KEY...'}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
              />
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button variant={isConnected ? 'secondary' : 'primary'} disabled={save.isPending} onClick={handleSave}>
              {save.isPending ? (isConnected ? 'Saving...' : 'Connecting...') : isConnected ? 'Update credentials' : 'Connect'}
            </Button>
            <Button variant="secondary" disabled={test.isPending || !isConnected} onClick={handleTest}>
              {test.isPending ? 'Testing...' : 'Test connection'}
            </Button>
            {isConnected && !confirmingDisconnect && (
              <Button variant="danger" disabled={disconnect.isPending} onClick={() => setConfirmingDisconnect(true)}>
                Disconnect
              </Button>
            )}
            {testResult && <span className={testResult.success ? 'text-xs text-green-700' : 'text-xs text-red-600'}>{testResult.message}</span>}
          </div>

          {confirmingDisconnect && (
            <div className="space-y-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-ink-800">
              <p className="font-medium">
                Disconnect {provider.display_name} ({provider.masked_credential})?
              </p>
              <p className="text-xs text-ink-600">
                Its saved credentials are deleted from Cash Advance America. Nothing changes in your {provider.display_name} account, and no number is released there.
              </p>
              {numberCount > 0 && (
                <label className="flex items-start gap-2 text-xs">
                  <input type="checkbox" className="mt-0.5" checked={removeNumbers} onChange={(e) => setRemoveNumbers(e.target.checked)} />
                  <span>
                    Also remove this account's {numberCount} phone number{numberCount === 1 ? '' : 's'} from Cash Advance America (recommended - otherwise
                    campaigns could still dial with {numberCount === 1 ? 'it' : 'them'}). Call history keeps the number.
                  </span>
                </label>
              )}
              <div className="flex gap-2">
                <Button variant="danger" disabled={disconnect.isPending} onClick={handleDisconnect}>
                  {disconnect.isPending ? 'Disconnecting...' : 'Disconnect'}
                </Button>
                <Button variant="ghost" disabled={disconnect.isPending} onClick={() => setConfirmingDisconnect(false)}>
                  Cancel
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

function ByonCard({ provider }: { provider: TelephonyProviderSummary }): JSX.Element {
  return (
    <Card>
      <div className="flex items-center gap-2">
        <h3 className="text-sm font-semibold text-ink-900">{provider.display_name}</h3>
        <Badge tone="neutral">Manual only</Badge>
      </div>
      <p className="mt-3 text-xs text-ink-600">
        BYON is not a third-party API - there is nothing to connect here. Go to the Phone Numbers tab and click
        "Import" &rarr; "Bring Your Own Number" to declare a number you already control (e.g. on your own SIP trunk).
      </p>
    </Card>
  );
}

export function ProviderConnectionsTab(): JSX.Element {
  const providersQuery = useTelephonyProviders();
  const providers = providersQuery.data ?? [];

  return (
    <div>
      <p className="text-sm text-ink-500">
        Connect Twilio and/or Telnyx with your own account credentials to sync real numbers you already own on those
        accounts. Bring Your Own Number needs no connection - it is a manual declaration, not an API integration.
      </p>
      {providersQuery.isLoading && <p className="mt-6 text-sm text-ink-500">Loading providers...</p>}
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        {providers.map((p) => (p.key === 'byon' ? <ByonCard key={p.key} provider={p} /> : <TwilioTelnyxCard key={p.key} provider={p} />))}
      </div>
    </div>
  );
}
