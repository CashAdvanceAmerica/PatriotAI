/**
 * Apply-link emails sent after calls (services/applyLinkEmail.ts).
 * GET /api/v1/apply-emails          - totals and the latest 200
 * GET /api/v1/apply-emails?since=ISO - only emails sent after that time
 *   (the app polls this to show a "link sent" notice).
 */
import type { FastifyInstance } from 'fastify';
import { authenticate, requirePermission } from '../middleware/auth.js';
import { getSupabaseAdmin } from '../lib/supabase.js';
import { ok } from '../lib/response.js';
import { ValidationError } from '../lib/errors.js';

const COLUMNS = 'id, lead_id, call_id, recipient_email, status, error, sent_at, created_at, leads(first_name, last_name), calls(campaign_id, campaigns(name))';

function toItem(r: Record<string, any>) {
  const lead = r.leads ?? null;
  return {
    id: r.id as string,
    lead_id: r.lead_id as string,
    lead_name: lead ? `${lead.first_name ?? ''} ${lead.last_name ?? ''}`.trim() || null : null,
    call_id: (r.call_id as string | null) ?? null,
    campaign_name: (r.calls?.campaigns?.name as string | undefined) ?? null,
    recipient_email: r.recipient_email as string,
    status: r.status as 'sending' | 'sent' | 'failed',
    error: (r.error as string | null) ?? null,
    sent_at: (r.sent_at as string | null) ?? null,
    created_at: r.created_at as string,
  };
}

export async function applyEmailRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('preHandler', authenticate);
  app.addHook('preHandler', requirePermission('leads.view'));

  app.get('/', async (req) => {
    const supabase = getSupabaseAdmin();
    const orgId = req.user!.organizationId;
    const { since } = req.query as { since?: string };

    if (since) {
      if (Number.isNaN(Date.parse(since))) throw new ValidationError('since must be a date-time.');
      const { data, error } = await supabase
        .from('apply_link_emails')
        .select(COLUMNS)
        .eq('organization_id', orgId)
        .eq('status', 'sent')
        .gt('sent_at', new Date(since).toISOString())
        .order('sent_at', { ascending: true })
        .limit(20);
      if (error) throw error;
      return ok({ items: (data ?? []).map(toItem) });
    }

    const startOfDay = new Date();
    startOfDay.setUTCHours(0, 0, 0, 0);
    const count = async (status: string, after?: string) => {
      let q = supabase.from('apply_link_emails').select('id', { count: 'exact', head: true }).eq('organization_id', orgId).eq('status', status);
      if (after) q = q.gte('sent_at', after);
      const { count: n, error } = await q;
      if (error) throw error;
      return n ?? 0;
    };
    const [sent, failed, sending, sentToday, list] = await Promise.all([
      count('sent'),
      count('failed'),
      count('sending'),
      count('sent', startOfDay.toISOString()),
      supabase.from('apply_link_emails').select(COLUMNS).eq('organization_id', orgId).order('created_at', { ascending: false }).limit(200),
    ]);
    if (list.error) throw list.error;
    return ok({ stats: { sent, failed, sending, sent_today: sentToday }, items: (list.data ?? []).map(toItem) });
  });
}
