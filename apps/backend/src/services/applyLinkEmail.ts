/**
 * Follow-up "apply" email, sent automatically once a call ends as a real
 * conversation (disposition CALL_CONNECTED or TRANSFERRED).
 *
 * - Sent through the organization's own SMTP settings (Settings > Email),
 *   but always from APPLY_EMAIL_FROM (default noreply@patriotfinance.site),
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

type Supabase = ReturnType<typeof getSupabaseAdmin>;

/** Dispositions that count as a successful call. */
export const APPLY_EMAIL_DISPOSITIONS = new Set(['CALL_CONNECTED', 'TRANSFERRED']);

export function applyEmailConfig() {
  return {
    enabled: (process.env.APPLY_EMAIL_ENABLED ?? 'true').toLowerCase() !== 'false',
    applyUrl: process.env.APPLY_LINK_URL || 'https://www.patriotfinance.site/apply',
    fromEmail: process.env.APPLY_EMAIL_FROM || 'noreply@patriotfinance.site',
    fromName: process.env.APPLY_EMAIL_FROM_NAME || 'Patriot Finance',
    subject: process.env.APPLY_EMAIL_SUBJECT || 'Your next step with Patriot Finance: apply online',
    websiteUrl: process.env.APPLY_EMAIL_WEBSITE_URL || 'https://www.patriotfinance.site',
    // PNG (email clients don't show SVG/WebP), served by the PatriotAI
    // frontend from apps/frontend/public/email/.
    logoUrl: process.env.APPLY_EMAIL_LOGO_URL || 'https://patriotai.patriotfinance.site/email/patriot-finance-logo.png',
  };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Builds the branded apply email. Table-based layout with inline styles so
 * it renders the same in Gmail, Outlook and Apple Mail. */
export function renderApplyEmail(input: { firstName?: string | null; applyUrl: string; websiteUrl: string; logoUrl: string }): {
  html: string;
  text: string;
} {
  const name = (input.firstName ?? '').trim();
  const greeting = name ? `Hi ${escapeHtml(name)},` : 'Hello,';
  const greetingText = name ? `Hi ${name},` : 'Hello,';
  const url = escapeHtml(input.applyUrl);
  const site = escapeHtml(input.websiteUrl);
  const logo = escapeHtml(input.logoUrl);
  const siteLabel = escapeHtml(input.websiteUrl.replace(/^https?:\/\//, '').replace(/\/$/, ''));

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Apply with Patriot Finance</title>
</head>
<body style="margin:0;padding:0;background-color:#f5f7fb;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">Thanks for speaking with us. Your application takes just a few minutes.</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f5f7fb;">
  <tr>
    <td align="center" style="padding:32px 16px;">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;background-color:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e9edf5;">
        <tr>
          <td align="center" bgcolor="#07152f" style="background-color:#07152f;padding:16px 24px;border-bottom:4px solid #d9b56d;">
            <a href="${site}" target="_blank" style="text-decoration:none;">
              <img src="${logo}" width="280" height="70" alt="Patriot Finance" style="display:block;width:280px;max-width:100%;height:auto;border:0;outline:none;font-family:Arial,Helvetica,sans-serif;font-size:22px;font-weight:bold;color:#ffffff;">
            </a>
          </td>
        </tr>
        <tr>
          <td style="padding:36px 32px 8px 32px;font-family:Arial,Helvetica,sans-serif;color:#0b1f45;">
            <p style="margin:0 0 16px 0;font-size:16px;line-height:24px;">${greeting}</p>
            <p style="margin:0 0 16px 0;font-size:16px;line-height:24px;">Thank you for taking the time to speak with us today. As promised, here is the link to start your application with Patriot Finance.</p>
            <p style="margin:0 0 28px 0;font-size:16px;line-height:24px;">It only takes a few minutes, and our team will review it and follow up with you.</p>
          </td>
        </tr>
        <tr>
          <td align="center" style="padding:0 32px 32px 32px;">
            <table role="presentation" cellspacing="0" cellpadding="0" border="0">
              <tr>
                <td align="center" bgcolor="#c9263a" style="border-radius:8px;">
                  <a href="${url}" target="_blank" style="display:inline-block;padding:14px 36px;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:8px;">Apply Now</a>
                </td>
              </tr>
            </table>
          </td>
        </tr>
        <tr>
          <td style="padding:0 32px 32px 32px;font-family:Arial,Helvetica,sans-serif;color:#5d6b89;">
            <p style="margin:0 0 8px 0;font-size:13px;line-height:20px;">If the button doesn't work, copy and paste this link into your browser:</p>
            <p style="margin:0;font-size:13px;line-height:20px;word-break:break-all;"><a href="${url}" target="_blank" style="color:#12346b;">${url}</a></p>
          </td>
        </tr>
        <tr>
          <td style="background-color:#f5f7fb;padding:20px 32px;border-top:1px solid #e9edf5;font-family:Arial,Helvetica,sans-serif;color:#8592ad;">
            <p style="margin:0 0 6px 0;font-size:12px;line-height:18px;">You're receiving this email because you spoke with Patriot Finance. This mailbox isn't monitored, so please don't reply.</p>
            <p style="margin:0;font-size:12px;line-height:18px;"><a href="${site}" target="_blank" style="color:#12346b;text-decoration:none;">${siteLabel}</a></p>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;

  const text = [
    greetingText,
    '',
    'Thank you for taking the time to speak with us today. As promised, here is the link to start your application with Patriot Finance:',
    '',
    input.applyUrl,
    '',
    'It only takes a few minutes, and our team will review it and follow up with you.',
    '',
    "You're receiving this email because you spoke with Patriot Finance. This mailbox isn't monitored, so please don't reply.",
    input.websiteUrl,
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
  call: { id: string; organization_id: string; lead_id: string | null },
  dispositionCode: string | null,
): Promise<ApplyEmailOutcome> {
  const config = applyEmailConfig();
  if (!config.enabled) return 'disabled';
  if (!dispositionCode || !APPLY_EMAIL_DISPOSITIONS.has(dispositionCode)) return 'not_successful';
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
    await sendEmail(settings, { to: email, subject: config.subject, html, text });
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
