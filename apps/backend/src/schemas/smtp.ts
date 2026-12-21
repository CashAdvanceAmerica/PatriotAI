import { z } from 'zod';
import { emailSchema } from './common.js';

export const EMAIL_PROVIDERS = ['smtp', 'resend'] as const;

export const saveSmtpSettingsSchema = z
  .object({
    // 'resend' sends through Resend's HTTPS API (works where outbound SMTP
    // is blocked, e.g. Railway's non-Pro plans); host/port/username are then
    // not used.
    provider: z.enum(EMAIL_PROVIDERS).default('smtp'),
    host: z.string().trim().max(255).optional(),
    port: z.coerce.number().int().min(1).max(65535).optional(),
    username: z.string().trim().max(255).optional(),
    // SMTP password, or the Resend API key. Optional on update - omitted
    // means "keep the existing one".
    password: z.string().trim().min(1).max(500).optional(),
    encryption: z.enum(['tls', 'ssl', 'none']).default('tls'),
    from_name: z.string().trim().max(200).default(''),
    from_email: emailSchema,
  })
  .superRefine((v, ctx) => {
    if (v.provider !== 'smtp') return;
    if (!v.host) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['host'], message: 'Host is required.' });
    if (!v.port) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['port'], message: 'Port is required.' });
    if (!v.username) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['username'], message: 'Username is required.' });
  })
  .transform((v) =>
    v.provider === 'resend'
      ? { ...v, host: 'api.resend.com', port: 443, username: 'resend', encryption: 'tls' as const }
      : { ...v, host: v.host!, port: v.port!, username: v.username! },
  );

export const testSmtpSettingsSchema = z.object({
  recipient: emailSchema,
});
