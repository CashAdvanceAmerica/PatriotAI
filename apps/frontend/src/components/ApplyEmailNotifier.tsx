import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { MailCheck, X } from 'lucide-react';
import { api } from '../lib/apiClient';
import { useAuth } from '../hooks/useAuth';
import type { ApplyEmailItem } from '../hooks/useApplyEmails';

const POLL_MS = 10_000;
const SHOW_MS = 12_000;

/** Pops up a notice whenever an apply-link email is sent (polls the API
 * for emails sent since the page was opened). */
export function ApplyEmailNotifier(): JSX.Element | null {
  const { hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const since = useRef(new Date().toISOString());
  const [notices, setNotices] = useState<ApplyEmailItem[]>([]);
  const allowed = hasPermission('leads.view');

  useEffect(() => {
    if (!allowed) return;
    let stopped = false;
    const tick = async () => {
      if (document.hidden) return;
      try {
        const { items } = await api.get<{ items: ApplyEmailItem[] }>(`/apply-emails?since=${encodeURIComponent(since.current)}`);
        if (stopped || items.length === 0) return;
        since.current = items[items.length - 1].sent_at ?? since.current;
        setNotices((n) => [...n, ...items].slice(-4));
        queryClient.invalidateQueries({ queryKey: ['apply-emails'] });
        for (const item of items) setTimeout(() => setNotices((n) => n.filter((x) => x.id !== item.id)), SHOW_MS);
      } catch {
        // Quiet: a missed poll just shows the notice on the next one.
      }
    };
    const timer = setInterval(tick, POLL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [allowed, queryClient]);

  if (notices.length === 0) return null;
  return (
    <div className="fixed bottom-4 right-4 z-50 flex w-80 flex-col gap-2">
      {notices.map((n) => (
        <div key={n.id} className="flex items-start gap-3 rounded-lg border border-green-200 bg-white p-3 shadow-lg">
          <MailCheck className="mt-0.5 h-5 w-5 shrink-0 text-green-600" />
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-medium text-ink-900">Apply link sent</p>
            <p className="truncate text-ink-600">
              {n.lead_name ? `${n.lead_name} - ` : ''}
              {n.recipient_email}
            </p>
            <Link to="/apply-emails" className="text-xs text-royal-500 hover:underline">
              View all apply emails
            </Link>
          </div>
          <button aria-label="Dismiss" className="text-ink-400 hover:text-ink-700" onClick={() => setNotices((x) => x.filter((y) => y.id !== n.id))}>
            <X className="h-4 w-4" />
          </button>
        </div>
      ))}
    </div>
  );
}
