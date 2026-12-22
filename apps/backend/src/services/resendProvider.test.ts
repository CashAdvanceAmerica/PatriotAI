import { afterEach, describe, expect, it, vi } from 'vitest';
import { encryptCredentials } from '../lib/crypto/credentials.js';
import { __setResendFetchForTests, sendEmail, SmtpSendError, type SmtpSettingsRow } from './smtpProvider.js';
import { saveSmtpSettingsSchema } from '../schemas/smtp.js';

const TEST_KEY = 'a'.repeat(64);

function resendRow(): SmtpSettingsRow {
  return {
    provider: 'resend',
    host: 'api.resend.com',
    port: 443,
    username: 'resend',
    encrypted_password: encryptCredentials({ password: 're_test_123' }, TEST_KEY),
    encryption: 'tls',
    from_name: 'Patriot Finance',
    from_email: 'noreply@patriotfinance.site',
  };
}

afterEach(() => __setResendFetchForTests(null));

describe('Resend provider', () => {
  it('posts the email to the Resend API with the decrypted key', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: 'msg_1' }), { status: 200 }));
    __setResendFetchForTests(fetchMock as unknown as typeof fetch);
    const out = await sendEmail(resendRow(), { to: 'a@b.com', subject: 'S', html: '<p>H</p>', text: 'H' }, TEST_KEY);
    expect(out.messageId).toBe('msg_1');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.resend.com/emails');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer re_test_123');
    expect(JSON.parse(init.body as string)).toEqual({ from: 'Patriot Finance <noreply@patriotfinance.site>', to: ['a@b.com'], subject: 'S', html: '<p>H</p>', text: 'H' });
  });

  it('sends hidden copies as bcc', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: 'msg_2' }), { status: 200 }));
    __setResendFetchForTests(fetchMock as unknown as typeof fetch);
    await sendEmail(resendRow(), { to: 'a@b.com', bcc: ['team@patriotfinance.site'], subject: 'S', html: 'x' }, TEST_KEY);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(init.body as string).bcc).toEqual(['team@patriotfinance.site']);
  });

  it('turns an unverified-domain refusal into a clear error', async () => {
    __setResendFetchForTests((async () => new Response(JSON.stringify({ message: 'The patriotfinance.site domain is not verified.' }), { status: 403 })) as unknown as typeof fetch);
    const err = await sendEmail(resendRow(), { to: 'a@b.com', subject: 'S', html: 'x' }, TEST_KEY).catch((e) => e);
    expect(err).toBeInstanceOf(SmtpSendError);
    expect(err.message).toContain('resend.com/domains');
  });
});

describe('saveSmtpSettingsSchema', () => {
  it('needs only an API key and sender for Resend', () => {
    const v = saveSmtpSettingsSchema.parse({ provider: 'resend', password: 're_x', from_email: 'noreply@patriotfinance.site' });
    expect(v).toMatchObject({ provider: 'resend', host: 'api.resend.com', port: 443, username: 'resend' });
  });

  it('still requires host, port and username for SMTP', () => {
    expect(saveSmtpSettingsSchema.safeParse({ provider: 'smtp', from_email: 'a@b.com' }).success).toBe(false);
    expect(saveSmtpSettingsSchema.safeParse({ host: 'smtp.x.com', port: 587, username: 'u', from_email: 'a@b.com' }).success).toBe(true);
  });
});
