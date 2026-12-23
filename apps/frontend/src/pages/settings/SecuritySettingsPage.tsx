import { useEffect, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/apiClient';
import { Alert, Button, Card, Input, Label } from '../../components/ui';
import { supabase } from '../../lib/supabaseClient';

/** Change the email used to sign in. Supabase sends a confirmation link;
 * the change applies once it's clicked, then the platform's copy of the
 * address is synced. All data stays (it belongs to the user id). */
function ChangeEmailCard(): JSX.Element {
  const queryClient = useQueryClient();
  const [current, setCurrent] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    // Returning from the confirmation link (or any visit): sync the
    // platform's copy of the address with the confirmed one.
    void supabase.auth.refreshSession().finally(async () => {
      const { data } = await supabase.auth.getUser();
      setCurrent(data.user?.email ?? null);
      setPending((data.user as { new_email?: string } | null)?.new_email ?? null);
      try {
        const r = await api.post<{ email: string; changed: boolean }>('/me/sync-email');
        if (r.changed) {
          setNotice(`Your login email is now ${r.email}.`);
          queryClient.invalidateQueries();
        }
      } catch {
        // Not fatal: the next visit syncs it.
      }
    });
  }, [queryClient]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const next = email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(next)) {
      setError('Enter a valid email address.');
      return;
    }
    if (next === current?.toLowerCase()) {
      setError('That is already your login email.');
      return;
    }
    setLoading(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser(
        { email: next },
        { emailRedirectTo: `${window.location.origin}/settings/security` },
      );
      if (updateError) throw updateError;
      setPending(next);
      setEmail('');
      setNotice(
        `Confirmation sent. Click the link in the email sent to ${next} (and, if one arrives, the one sent to ${current ?? 'your current address'}). Your login changes once confirmed; until then keep signing in with ${current ?? 'your current email'}.`,
      );
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Could not start the email change. Try signing out and back in, then retry.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card className="max-w-xl">
      <h2 className="text-base font-semibold text-ink-900">Login email</h2>
      <p className="mt-1 text-sm text-ink-500">
        You sign in with <span className="font-medium text-ink-800">{current ?? '...'}</span>. Changing it keeps all your data, settings and call history.
      </p>
      {pending && pending !== current && (
        <p className="mt-2 text-sm text-ink-600">
          Waiting for confirmation of <span className="font-medium">{pending}</span>.
        </p>
      )}
      <form className="mt-6 space-y-4" onSubmit={handleSubmit}>
        {error && <Alert>{error}</Alert>}
        {notice && <Alert variant="success">{notice}</Alert>}
        <div>
          <Label htmlFor="new_email">New login email</Label>
          <Input id="new_email" type="email" autoComplete="email" placeholder="you@cashadvanceamerica.site" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </div>
        <Button type="submit" disabled={loading}>
          {loading ? 'Sending...' : 'Change login email'}
        </Button>
      </form>
    </Card>
  );
}

export function SecuritySettingsPage(): JSX.Element {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(false);

    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw updateError;
      setSuccess(true);
      setPassword('');
      setConfirmPassword('');
    } catch {
      setError('Could not update your password. Try signing out and back in, then retry.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
    <ChangeEmailCard />
    <Card className="max-w-xl">
      <h2 className="text-base font-semibold text-ink-900">Security</h2>
      <p className="mt-1 text-sm text-ink-500">Change your password.</p>
      <form className="mt-6 space-y-4" onSubmit={handleSubmit}>
        {error && <Alert>{error}</Alert>}
        {success && <Alert variant="success">Password updated.</Alert>}
        <div>
          <Label htmlFor="new_password">New password</Label>
          <Input
            id="new_password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            minLength={8}
            required
          />
        </div>
        <div>
          <Label htmlFor="confirm_password">Confirm new password</Label>
          <Input
            id="confirm_password"
            type="password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            minLength={8}
            required
          />
        </div>
        <Button type="submit" disabled={loading}>
          {loading ? 'Updating...' : 'Update password'}
        </Button>
      </form>
    </Card>
    </div>
  );
}
