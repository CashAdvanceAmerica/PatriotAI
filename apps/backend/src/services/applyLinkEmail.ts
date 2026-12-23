/**
 * Follow-up "apply" email, sent automatically once a call ends as a real
 * conversation (disposition CALL_CONNECTED or TRANSFERRED).
 *
 * - Sent through the organization's own SMTP settings (Settings > Email),
 *   but always from APPLY_EMAIL_FROM (default contact@cashadvanceamerica.site),
 *   so the SMTP account must be allowed to send as that address.
 * - At most once per lead: apply_link_emails has a unique (org, lead) index,
 *   and the row is claimed before sending, so concurrent calls can't
 *   double-send.
 * - Skipped (never an error) when the lead has no email, the address is on
 *   email_suppressions, or SMTP isn't configured.
 * - Set APPLY_EMAIL_ENABLED=false on the backend to turn it off.
 */
import type { getSupabaseAdmin } from '../lib/supabase.js';
import { sendEmail, type SmtpSettingsRow } from './smtpProvider.js';
import { brandedTextFooter, emailBrand, escapeHtml, renderBrandedEmail } from './emailLayout.js';

type Supabase = ReturnType<typeof getSupabaseAdmin>;

/** Dispositions that count as a successful call. */
export const APPLY_EMAIL_DISPOSITIONS = new Set(['CALL_CONNECTED', 'TRANSFERRED']);

export function applyEmailConfig() {
  return {
    enabled: (process.env.APPLY_EMAIL_ENABLED ?? 'true').toLowerCase() !== 'false',
    applyUrl: process.env.APPLY_LINK_URL || 'https://cashadvanceamerica.site/apply',
    fromEmail: process.env.APPLY_EMAIL_FROM || 'contact@cashadvanceamerica.site',
    fromName: process.env.APPLY_EMAIL_FROM_NAME || 'Cash Advance America',
    // Hidden copy of every apply email, e.g. the company's own mailbox
    // (comma-separated). Empty = no copy.
    bcc: (process.env.APPLY_EMAIL_BCC ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter((s) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s)),
    subject: process.env.APPLY_EMAIL_SUBJECT || 'Your next step with Cash Advance America: apply online',
    websiteUrl: emailBrand().websiteUrl,
    logoUrl: emailBrand().logoUrl,
  };
}

/** Builds the branded apply email (shared logo header and contact footer). */
export function renderApplyEmail(input: { firstName?: string | null; applyUrl: string; websiteUrl: string; logoUrl: string }): {
  html: string;
  text: string;
} {
  const brand = { ...emailBrand(), websiteUrl: input.websiteUrl, logoUrl: input.logoUrl };
  const name = (input.firstName ?? '').trim();
  const greeting = name ? `Hi ${escapeHtml(name)},` : 'Hello,';
  const greetingText = name ? `Hi ${name},` : 'Hello,';
  const url = escapeHtml(input.applyUrl);
  const note = `You're receiving this email because you spoke with ${brand.companyName}. Questions? Just reply to this email or write to ${brand.contactEmail}.`;

  const bodyHtml = `            <p style="margin:0 0 16px 0;">${greeting}</p>
            <p style="margin:0 0 16px 0;">Thank you for taking the time to speak with us today. As promised, here is the link to start your application with ${escapeHtml(brand.companyName)}.</p>
            <p style="margin:0 0 28px 0;">It only takes a few minutes, and our team will review it and follow up with you.</p>
            <table role="presentation" cellspacing="0" cellpadding="0" border="0" align="center" style="margin:0 auto 28px auto;">
              <tr>
                <td align="center" bgcolor="#c9263a" style="border-radius:8px;">
                  <a href="${url}" target="_blank" style="display:inline-block;padding:14px 36px;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:8px;">Apply Now</a>
                </td>
              </tr>
            </table>
            <p style="margin:0 0 8px 0;font-size:13px;line-height:20px;color:#5d6b89;">If the button doesn't work, copy and paste this link into your browser:</p>
            <p style="margin:0;font-size:13px;line-height:20px;word-break:break-all;"><a href="${url}" target="_blank" style="color:#12346b;">${url}</a></p>`;

  const html = renderBrandedEmail({
    title: `Apply with ${brand.companyName}`,
    preheader: 'Thanks for speaking with us. Your application takes just a few minutes.',
    bodyHtml,
    note,
    brand,
  });

  const text = [
    greetingText,
    '',
    `Thank you for taking the time to speak with us today. As promised, here is the link to start your application with ${brand.companyName}:`,
    '',
    input.applyUrl,
    '',
    'It only takes a few minutes, and our team will review it and follow up with you.',
    '',
    brandedTextFooter(note, brand),
  ].join('\n');

  return { html, text };
}

export type ApplyEmailOutcome =
  | 'sent'
  | 'disabled'
  | 'not_successful'
  | 'no_lead'
  | 'no_email'
  | 'suppressed'
  | 'smtp_not_configured'
  | 'already_sent'
  | 'failed';

/** Sends the apply email for one finished call, if it qualifies. Never
 * throws: every outcome is returned (and failures are recorded on the
 * apply_link_emails row). */
export async function sendApplyLinkEmailForCall(
  supabase: Supabase,
  call: { id: string | null; organization_id: string; lead_id: string | null },
  dispositionCode: string | null,
  /** A person chose to send it (lead page button): skips the
   * successful-call check. call.id may then be null. */
  opts: {
    manual?: boolean;
    /** The agent finished the script and said the link is being emailed
     * (inbound or outbound): sent whatever the disposition is, and again
     * if the lead's earlier email went to another address or is over a
     * week old. */
    scriptCompleted?: boolean;
  } = {},
): Promise<ApplyEmailOutcome> {
  const config = applyEmailConfig();
  if (!config.enabled) return 'disabled';
  if (!opts.manual && !opts.scriptCompleted && (!dispositionCode || !APPLY_EMAIL_DISPOSITIONS.has(dispositionCode))) return 'not_successful';
  if (!call.lead_id) return 'no_lead';

  const { data: lead } = await supabase
    .from('leads')
    .select('id, first_name, email')
    .eq('id', call.lead_id)
    .eq('organization_id', call.organization_id)
    .maybeSingle();
  if (!lead) return 'no_lead';
  const email = (lead.email as string | null)?.trim();
  if (!email) return 'no_email';

  const { data: suppression } = await supabase
    .from('email_suppressions')
    .select('id')
    .eq('email', email)
    .or(`organization_id.eq.${call.organization_id},organization_id.is.null`)
    .limit(1)
    .maybeSingle();
  if (suppression) return 'suppressed';

  const { data: smtp } = await supabase
    .from('smtp_settings')
    .select('*')
    .eq('organization_id', call.organization_id)
    .maybeSingle();
  if (!smtp) return 'smtp_not_configured';

  // Claim the lead first: the unique (organization_id, lead_id) index makes
  // this the once-per-lead guard.
  let { data: claimed } = await supabase
    .from('apply_link_emails')
    .insert({ organization_id: call.organization_id, lead_id: lead.id, call_id: call.id, recipient_email: email })
    .select('id')
    .single();
  if (!claimed) {
    // A previous attempt failed (e.g. SMTP was down): retry it now. The
    // status='failed' condition keeps this atomic - only one caller wins.
    ({ data: claimed } = await supabase
      .from('apply_link_emails')
      .update({ status: 'sending', error: null, call_id: call.id, recipient_email: email })
      .eq('organization_id', call.organization_id)
      .eq('lead_id', lead.id)
      .eq('status', 'failed')
      .select('id')
      .maybeSingle());
  }
  if (!claimed && opts.scriptCompleted) {
    const { data: prev } = await supabase
      .from('apply_link_emails')
      .select('id, recipient_email, sent_at, status')
      .eq('organization_id', call.organization_id)
      .eq('lead_id', lead.id)
      .maybeSingle();
    const weekAgo = Date.now() - 7 * 24 * 3600_000;
    const stale =
      prev &&
      prev.status === 'sent' &&
      (String(prev.recipient_email ?? '').toLowerCase() !== email.toLowerCase() || !prev.sent_at || new Date(prev.sent_at as string).getTime() < weekAgo);
    if (stale) {
      ({ data: claimed } = await supabase
        .from('apply_link_emails')
        .update({ status: 'sending', error: null, call_id: call.id, recipient_email: email })
        .eq('id', prev.id)
        .eq('status', 'sent')
        .select('id')
        .maybeSingle());
    }
  }
  if (!claimed) return 'already_sent';

  const { html, text } = renderApplyEmail({
    firstName: lead.first_name as string | null,
    applyUrl: config.applyUrl,
    websiteUrl: config.websiteUrl,
    logoUrl: config.logoUrl,
  });
  const settings: SmtpSettingsRow = {
    ...(smtp as SmtpSettingsRow),
    from_email: config.fromEmail,
    from_name: config.fromName,
  };

  try {
    await sendEmail(settings, { to: email, replyTo: emailBrand().contactEmail, bcc: config.bcc.filter((b) => b.toLowerCase() !== email.toLowerCase()), subject: config.subject, html, text });
    await supabase
      .from('apply_link_emails')
      .update({ status: 'sent', sent_at: new Date().toISOString() })
      .eq('id', claimed.id);
    return 'sent';
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await supabase.from('apply_link_emails').update({ status: 'failed', error: message }).eq('id', claimed.id);
    // eslint-disable-next-line no-console
    console.error('apply link email failed for call', call.id, message);
    return 'failed';
  }
}
