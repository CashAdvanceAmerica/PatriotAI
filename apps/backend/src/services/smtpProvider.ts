/**
 * Phase 13: real SMTP client (master spec section 39), using `nodemailer`
 * (a real, standard, well-supported library) configured per-organization
 * from its stored `smtp_settings` row. The password is decrypted (via
 * Phase 4's exact `lib/crypto/credentials.ts` helper) only in-memory at
 * send time and is never logged - see `buildTransport()` below, which
 * only ever passes it straight into nodemailer's own transport config.
 *
 * There is deliberately no fallback/simulated "send" path: if SMTP
 * settings aren't configured for an org, sending throws
 * SmtpNotConfiguredError rather than pretending to send.
 */
import nodemailer, { type Transporter } from 'nodemailer';
import { decryptCredentials, type EncryptedEnvelope } from '../lib/crypto/credentials.js';
import { brandedTextFooter, renderBrandedEmail } from './emailLayout.js';

export class SmtpNotConfiguredError extends Error {
  constructor(message = 'SMTP is not configured for this organization. Add settings under Settings > SMTP.') {
    super(message);
    this.name = 'SmtpNotConfiguredError';
  }
}

export class SmtpSendError extends Error {
  constructor(
    message: string,
    public cause?: unknown,
  ) {
    super(message);
    this.name = 'SmtpSendError';
  }
}

export interface SmtpSettingsRow {
  /** 'resend' = Resend HTTPS API (encrypted_password holds the API key).
   * Missing on rows saved before the column existed, meaning SMTP. */
  provider?: 'smtp' | 'resend' | null;
  host: string;
  port: number;
  username: string;
  encrypted_password: EncryptedEnvelope;
  encryption: 'tls' | 'ssl' | 'none';
  from_name: string;
  from_email: string;
}

export interface SendEmailInput {
  to: string;
  subject: string;
  html: string;
  text?: string;
  /** Hidden copies (e.g. the company's own mailbox). */
  bcc?: string[];
  /** Where replies go. */
  replyTo?: string;
}

/**
 * Maps nodemailer's own raw error into a short, human-readable message -
 * never a raw stack trace, but also never a fabricated success. Common
 * SMTP failure classes: auth rejected, connection refused/timed out, TLS
 * handshake failure, invalid recipient.
 */
export function humanizeSmtpError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  const code = (err as { code?: string; responseCode?: number })?.code;
  if (code === 'EAUTH' || /auth/i.test(raw)) {
    return 'The SMTP server rejected the username/password. Double-check your credentials.';
  }
  if (code === 'ECONNECTION' || code === 'ETIMEDOUT' || /timed out|timeout|ECONNREFUSED/i.test(raw)) {
    return 'Could not reach the SMTP server. Check the host and port. If the backend runs on Railway outside the Pro plan, outbound SMTP is blocked there: choose Resend as the provider instead.';
  }
  if (code === 'ESOCKET' || /certificate|TLS|SSL/i.test(raw)) {
    return 'A TLS/SSL connection error occurred talking to the SMTP server. Check the encryption setting.';
  }
  if (/recipient|mailbox/i.test(raw)) {
    return 'The SMTP server rejected the recipient address.';
  }
  return `SMTP error: ${raw.slice(0, 300)}`;
}

function buildTransport(settings: SmtpSettingsRow, encryptionKey?: string): Transporter {
  const { password } = decryptCredentials<{ password: string }>(settings.encrypted_password, encryptionKey);
  return nodemailer.createTransport({
    host: settings.host,
    port: settings.port,
    secure: settings.encryption === 'ssl', // implicit TLS (typically port 465)
    requireTLS: settings.encryption === 'tls', // STARTTLS (typically port 587)
    ignoreTLS: settings.encryption === 'none',
    auth: { user: settings.username, pass: password },
    // Fail in seconds rather than hang (e.g. where outbound SMTP is blocked).
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  });
}

let transportOverride: Transporter | null = null;
/** Test-only hook to inject a fake nodemailer transport without touching
 * real credentials or making a real network connection. */
export function __setSmtpTransportForTests(transport: Transporter | null): void {
  transportOverride = transport;
}

/** Sends one real email through the org's configured SMTP server.
 * Throws SmtpSendError (humanized message) on any failure - never
 * silently "succeeds". */
export async function sendEmail(settings: SmtpSettingsRow, input: SendEmailInput, encryptionKey?: string): Promise<{ messageId: string }> {
  if (settings.provider === 'resend') return sendViaResend(settings, input, encryptionKey);
  const transport = transportOverride ?? buildTransport(settings, encryptionKey);
  try {
    const info = await transport.sendMail({
      from: settings.from_name ? `"${settings.from_name}" <${settings.from_email}>` : settings.from_email,
      to: input.to,
      ...(input.bcc?.length ? { bcc: input.bcc } : {}),
      ...(input.replyTo ? { replyTo: input.replyTo } : {}),
      subject: input.subject,
      html: input.html,
      text: input.text,
    });
    return { messageId: info.messageId };
  } catch (err) {
    throw new SmtpSendError(humanizeSmtpError(err), err);
  }
}

/** Sends a real test email - used by POST /settings/smtp/test. Same code
 * path as a real campaign send (no special-cased "test mode" branch), so
 * a successful test genuinely proves the configuration works. */
export async function sendTestEmail(settings: SmtpSettingsRow, recipient: string, encryptionKey?: string): Promise<{ messageId: string }> {
  return sendEmail(
    settings,
    {
      to: recipient,
      subject: 'Cash Advance America test email',
      html: renderBrandedEmail({
        title: 'Cash Advance America test email',
        bodyHtml:
          '<p style="margin:0 0 16px 0;">This is a test email from Cash Advance America to confirm your email settings are working.</p>' +
          '<p style="margin:0;">If you can read this, your email campaigns and follow-up emails will go out with this same header and footer.</p>',
      }),
      text: `This is a test email from Cash Advance America to confirm your email settings are working.\n\n${brandedTextFooter()}`,
    },
    encryptionKey,
  );
}


const RESEND_API_URL = 'https://api.resend.com/emails';

/** Turns Resend's error response into a short, actionable message. */
export function humanizeResendError(status: number, body: { message?: string; name?: string } | null): string {
  const detail = body?.message ? ` ${body.message}` : '';
  if (status === 401 || status === 403) {
    if (/domain/i.test(detail)) return `Resend refused the sender address.${detail} Verify the domain at resend.com/domains.`;
    return `Resend rejected the API key.${detail}`;
  }
  if (status === 422) return `Resend rejected the email.${detail}`;
  if (status === 429) return 'Resend rate limit reached. Try again shortly.';
  return `Resend error (${status}).${detail}`;
}

let fetchOverride: typeof fetch | null = null;
/** Test-only hook to stub the Resend HTTP call. */
export function __setResendFetchForTests(fn: typeof fetch | null): void {
  fetchOverride = fn;
}

async function sendViaResend(settings: SmtpSettingsRow, input: SendEmailInput, encryptionKey?: string): Promise<{ messageId: string }> {
  const { password: apiKey } = decryptCredentials<{ password: string }>(settings.encrypted_password, encryptionKey);
  const from = settings.from_name ? `${settings.from_name.replace(/[<>"]/g, '')} <${settings.from_email}>` : settings.from_email;
  let res: Response;
  try {
    res = await (fetchOverride ?? fetch)(RESEND_API_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [input.to], ...(input.bcc?.length ? { bcc: input.bcc } : {}), ...(input.replyTo ? { reply_to: input.replyTo } : {}), subject: input.subject, html: input.html, ...(input.text ? { text: input.text } : {}) }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (err) {
    throw new SmtpSendError('Could not reach Resend. Try again shortly.', err);
  }
  const body = (await res.json().catch(() => null)) as { id?: string; message?: string; name?: string } | null;
  if (!res.ok) throw new SmtpSendError(humanizeResendError(res.status, body));
  return { messageId: body?.id ?? '' };
}
