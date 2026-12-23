import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderApplyEmail, sendApplyLinkEmailForCall } from './applyLinkEmail.js';
import { __setSmtpTransportForTests } from './smtpProvider.js';
import { applyEmailAfterCall, type ParsedCallSummary } from './generateCallSummary.js';

type Row = Record<string, unknown>;

/** Minimal in-memory stand-in for the supabase-js query builder, covering
 * only the calls applyLinkEmail.ts makes. */
function fakeSupabase(tables: Record<string, Row[]>) {
  let nextId = 1;
  function from(table: string) {
    const rows = (tables[table] ??= []);
    const filters: Array<(r: Row) => boolean> = [];
    let mode: 'select' | 'insert' | 'update' = 'select';
    let payload: Row = {};
    const builder = {
      select: () => builder,
      eq: (col: string, val: unknown) => (filters.push((r) => r[col] === val), builder),
      or: () => builder,
      is: (col: string, val: unknown) => (filters.push((r) => (r[col] ?? null) === val), builder),
      limit: () => builder,
      in: (col: string, vals: unknown[]) => (filters.push((r) => vals.includes(r[col])), builder),
      insert: (row: Row) => {
        mode = 'insert';
        payload = row;
        return builder;
      },
      update: (row: Row) => {
        mode = 'update';
        payload = row;
        return builder;
      },
      run(): { data: Row | null; error: unknown } {
        if (mode === 'insert') {
          if (table === 'apply_link_emails' && rows.some((r) => r.organization_id === payload.organization_id && r.lead_id === payload.lead_id)) {
            return { data: null, error: { code: '23505' } };
          }
          const row = { id: `id-${nextId++}`, status: 'sending', ...payload };
          rows.push(row);
          return { data: row, error: null };
        }
        const matches = rows.filter((r) => filters.every((f) => f(r)));
        if (mode === 'update') matches.forEach((r) => Object.assign(r, payload));
        return { data: matches[0] ?? null, error: null };
      },
      single: async () => builder.run(),
      maybeSingle: async () => builder.run(),
      then: (resolve: (v: unknown) => void) => {
        if (mode !== 'select') return resolve(builder.run());
        resolve({ data: rows.filter((r) => filters.every((f) => f(r))), error: null });
      },
    };
    return builder;
  }
  return { from } as never;
}

const ORG = 'org-1';
const smtpRow = { organization_id: ORG, host: 'smtp.test', port: 587, username: 'u', encrypted_password: {}, encryption: 'tls', from_name: 'Other', from_email: 'other@x.com' };
const call = { id: 'call-1', organization_id: ORG, lead_id: 'lead-1' };

describe('renderApplyEmail', () => {
  it('includes the apply link, the greeting and a plain-text version', () => {
    const { html, text } = renderApplyEmail({ firstName: 'Sam', applyUrl: 'https://cashadvanceamerica.site/apply', websiteUrl: 'https://cashadvanceamerica.site', logoUrl: 'https://patriotai.patriotfinance.site/email/cash-advance-america-logo.png' });
    expect(html).toContain('src="https://patriotai.patriotfinance.site/email/cash-advance-america-logo.png"');
    expect(html).toContain('href="https://cashadvanceamerica.site/apply"');
    expect(html).toContain('Hi Sam,');
    expect(text).toContain('https://cashadvanceamerica.site/apply');
  });

  it('escapes the lead name', () => {
    const { html } = renderApplyEmail({ firstName: '<b>x</b>', applyUrl: 'https://a', websiteUrl: 'https://b', logoUrl: 'https://c/logo.png' });
    expect(html).not.toContain('<b>x</b>');
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
  });
});

describe('sendApplyLinkEmailForCall', () => {
  const sendMail = vi.fn();
  let tables: Record<string, Row[]>;

  beforeEach(() => {
    sendMail.mockReset().mockResolvedValue({ messageId: 'm1' });
    __setSmtpTransportForTests({ sendMail } as never);
    tables = {
      leads: [{ id: 'lead-1', organization_id: ORG, first_name: 'Sam', email: 'sam@example.com' }],
      smtp_settings: [smtpRow],
      email_suppressions: [],
      apply_link_emails: [],
    };
  });
  afterEach(() => __setSmtpTransportForTests(null));

  it('sends from contact@cashadvanceamerica.site on a connected call', async () => {
    const outcome = await sendApplyLinkEmailForCall(fakeSupabase(tables), call, 'CALL_CONNECTED');
    expect(outcome).toBe('sent');
    expect(sendMail).toHaveBeenCalledTimes(1);
    const mail = sendMail.mock.calls[0][0];
    expect(mail.from).toBe('"Cash Advance America" <contact@cashadvanceamerica.site>');
    expect(mail.to).toBe('sam@example.com');
    expect(mail.html).toContain('https://cashadvanceamerica.site/apply');
    expect(tables.apply_link_emails[0].status).toBe('sent');
  });

  it('skips calls that were not successful', async () => {
    for (const code of ['NOT_INTERESTED', 'VOICEMAIL', 'NO_ANSWER', 'DNC', 'HUNG_UP', null]) {
      expect(await sendApplyLinkEmailForCall(fakeSupabase(tables), call, code)).toBe('not_successful');
    }
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('sends only once per lead', async () => {
    const db = fakeSupabase(tables);
    expect(await sendApplyLinkEmailForCall(db, call, 'CALL_CONNECTED')).toBe('sent');
    expect(await sendApplyLinkEmailForCall(db, { ...call, id: 'call-2' }, 'TRANSFERRED')).toBe('already_sent');
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it('skips leads without an email, suppressed addresses and orgs without SMTP', async () => {
    tables.leads[0].email = null;
    expect(await sendApplyLinkEmailForCall(fakeSupabase(tables), call, 'CALL_CONNECTED')).toBe('no_email');
    tables.leads[0].email = 'sam@example.com';
    tables.email_suppressions.push({ email: 'sam@example.com', organization_id: ORG });
    expect(await sendApplyLinkEmailForCall(fakeSupabase(tables), call, 'CALL_CONNECTED')).toBe('suppressed');
    tables.email_suppressions = [];
    tables.smtp_settings = [];
    expect(await sendApplyLinkEmailForCall(fakeSupabase(tables), call, 'CALL_CONNECTED')).toBe('smtp_not_configured');
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('records a failed send and retries it on the next successful call', async () => {
    sendMail.mockRejectedValueOnce(new Error('connection refused'));
    const db = fakeSupabase(tables);
    expect(await sendApplyLinkEmailForCall(db, call, 'CALL_CONNECTED')).toBe('failed');
    expect(tables.apply_link_emails[0].status).toBe('failed');
    expect(await sendApplyLinkEmailForCall(db, { ...call, id: 'call-2' }, 'CALL_CONNECTED')).toBe('sent');
    expect(tables.apply_link_emails).toHaveLength(1);
    expect(tables.apply_link_emails[0].status).toBe('sent');
  });

  it('can be turned off with APPLY_EMAIL_ENABLED=false', async () => {
    vi.stubEnv('APPLY_EMAIL_ENABLED', 'false');
    expect(await sendApplyLinkEmailForCall(fakeSupabase(tables), call, 'CALL_CONNECTED')).toBe('disabled');
    vi.unstubAllEnvs();
  });
});

describe('apply email right after a completed script (inbound and outbound)', () => {
  const sendMail = vi.fn();
  let tables: Record<string, Row[]>;
  const AI_LINE = { call_id: 'call-1', speaker: 'ai', text: 'Perfect. The secure application link will be sent to your email right after this call.' };
  const parsed = (over: Partial<ParsedCallSummary> = {}): ParsedCallSummary => ({
    summary: 's', key_points: [], customer_intent: null, objections: [], questions: [], next_action: null, outcome: null,
    customer_name: null, customer_email: null, script_completed: true, ...over,
  });

  beforeEach(() => {
    sendMail.mockReset().mockResolvedValue({ messageId: 'm1' });
    __setSmtpTransportForTests({ sendMail } as never);
    tables = {
      calls: [{ id: 'call-1', organization_id: ORG, lead_id: 'lead-1', direction: 'outbound', customer_number: '+15551230000' }],
      call_transcript_segments: [AI_LINE],
      leads: [{ id: 'lead-1', organization_id: ORG, first_name: 'Sam', email: 'sam@example.com', custom_fields: {} }],
      smtp_settings: [smtpRow],
      email_suppressions: [],
      apply_link_emails: [],
    };
  });
  afterEach(() => __setSmtpTransportForTests(null));

  it('sends on a completed outbound call whatever the disposition, and stops redials', async () => {
    tables.campaign_leads = [{ id: 'cl-1', lead_id: 'lead-1', status: 'retry_pending' }];
    await applyEmailAfterCall(fakeSupabase(tables), 'call-1', parsed());
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(tables.campaign_leads[0]).toMatchObject({ status: 'completed', final_disposition: 'APPLY_LINK_SENT' });
    expect(tables.apply_link_emails[0]).toMatchObject({ status: 'sent', recipient_email: 'sam@example.com' });
  });

  it('does not send when the script was not completed or the agent never said the link is coming', async () => {
    await applyEmailAfterCall(fakeSupabase(tables), 'call-1', parsed({ script_completed: false }));
    tables.call_transcript_segments = [{ call_id: 'call-1', speaker: 'ai', text: 'Hi Sam, how are you today?' }];
    await applyEmailAfterCall(fakeSupabase(tables), 'call-1', parsed());
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('never sends on a voicemail, no answer, hang-up, not interested or DNC outcome', async () => {
    tables.dispositions = [];
    for (const code of ['VOICEMAIL', 'NO_ANSWER', 'HUNG_UP', 'NOT_INTERESTED', 'DNC']) {
      tables.call_dispositions = [{ call_id: 'call-1', dispositions: { code } }];
      await applyEmailAfterCall(fakeSupabase(tables), 'call-1', parsed());
    }
    expect(sendMail).not.toHaveBeenCalled();
    tables.call_dispositions = [{ call_id: 'call-1', dispositions: { code: 'CALL_CONNECTED' } }];
    await applyEmailAfterCall(fakeSupabase(tables), 'call-1', parsed());
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it('uses the email the caller confirmed on the call, keeping the old one', async () => {
    await applyEmailAfterCall(fakeSupabase(tables), 'call-1', parsed({ customer_email: 'sam.new@gmail.com' }));
    expect(tables.leads[0].email).toBe('sam.new@gmail.com');
    expect((tables.leads[0].custom_fields as Row).previous_email).toBe('sam@example.com');
    expect(tables.apply_link_emails[0].recipient_email).toBe('sam.new@gmail.com');
  });

  it('sends again when an earlier email went to another address, not to the same one', async () => {
    tables.apply_link_emails.push({ id: 'e1', organization_id: ORG, lead_id: 'lead-1', status: 'sent', recipient_email: 'sam@example.com', sent_at: new Date().toISOString() });
    await applyEmailAfterCall(fakeSupabase(tables), 'call-1', parsed());
    expect(sendMail).not.toHaveBeenCalled();
    await applyEmailAfterCall(fakeSupabase(tables), 'call-1', parsed({ customer_email: 'sam.new@gmail.com' }));
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(tables.apply_link_emails[0]).toMatchObject({ status: 'sent', recipient_email: 'sam.new@gmail.com' });
  });

  it('makes an unknown inbound caller a lead and sends them the link', async () => {
    tables.calls = [{ id: 'call-1', organization_id: ORG, lead_id: null, direction: 'inbound', customer_number: '+15557654321' }];
    tables.leads = [];
    await applyEmailAfterCall(fakeSupabase(tables), 'call-1', parsed({ customer_name: 'Maria Lopez', customer_email: 'maria@gmail.com' }));
    expect(tables.leads).toHaveLength(1);
    expect(tables.leads[0]).toMatchObject({ first_name: 'Maria', last_name: 'Lopez', email: 'maria@gmail.com', phone_normalized: '+15557654321' });
    expect(tables.calls[0].lead_id).toBe(tables.leads[0].id);
    expect(tables.apply_link_emails[0]).toMatchObject({ status: 'sent', recipient_email: 'maria@gmail.com' });
  });

  it('matches an inbound caller to their existing lead by phone number', async () => {
    tables.calls = [{ id: 'call-1', organization_id: ORG, lead_id: null, direction: 'inbound', customer_number: '+15551230000' }];
    tables.leads[0].phone_normalized = '+15551230000';
    await applyEmailAfterCall(fakeSupabase(tables), 'call-1', parsed());
    expect(tables.leads).toHaveLength(1);
    expect(tables.calls[0].lead_id).toBe('lead-1');
    expect(sendMail).toHaveBeenCalledTimes(1);
  });
});
