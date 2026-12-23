/**
 * Shared Cash Advance America email layout: navy logo header and a footer with
 * the company's contact details, used by every email the backend sends
 * (apply-link follow-ups, email campaigns, the SMTP test email).
 *
 * Contact details mirror cashadvanceamerica.site (its lib/site.ts). The site
 * leaves phone and physical address unset until they're verified, so here
 * they come from EMAIL_COMPANY_PHONE / EMAIL_COMPANY_ADDRESS and the footer
 * simply leaves a line out while it's empty, rather than showing made-up data.
 *
 * Table-based layout with inline styles so it renders the same in Gmail,
 * Outlook and Apple Mail.
 */

export interface EmailBrand {
  companyName: string;
  tagline: string;
  websiteUrl: string;
  logoUrl: string;
  contactEmail: string;
  phone: string;
  address: string;
}

export function emailBrand(): EmailBrand {
  const env = process.env;
  return {
    // Defaults from the Cash Advance America website (lib/site.ts).
    companyName: env.EMAIL_COMPANY_NAME || 'Cash Advance America',
    tagline: env.EMAIL_COMPANY_TAGLINE || "Fast Funds for Life's Next Step",
    websiteUrl: env.EMAIL_WEBSITE_URL || env.APPLY_EMAIL_WEBSITE_URL || 'https://cashadvanceamerica.site',
    // PNG (email clients don't show SVG/WebP), served by this platform's
    // frontend from apps/frontend/public/email/.
    logoUrl: env.EMAIL_LOGO_URL || env.APPLY_EMAIL_LOGO_URL || `${(env.FRONTEND_URL || 'https://patriotai.patriotfinance.site').replace(/\/+$/, '')}/email/cash-advance-america-logo.png`,
    contactEmail: env.EMAIL_CONTACT_EMAIL || 'contact@cashadvanceamerica.site',
    phone: (env.EMAIL_COMPANY_PHONE || '+1 (856) 369-7859').trim(),
    address: (env.EMAIL_COMPANY_ADDRESS || '94 E River Dr, East Hartford, CT 06108, USA').trim(),
  };
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function siteLabel(url: string): string {
  return url.replace(/^https?:\/\//, '').replace(/\/$/, '');
}

const FONT = 'font-family:Arial,Helvetica,sans-serif;';

/** Wraps already-built body HTML in the branded header and footer.
 * `bodyHtml` is inserted as is (the caller escapes anything user-supplied);
 * `note` is plain text shown at the top of the footer. */
export function renderBrandedEmail(input: { title: string; bodyHtml: string; preheader?: string; note?: string; brand?: EmailBrand }): string {
  const b = input.brand ?? emailBrand();
  const site = escapeHtml(b.websiteUrl);
  const contact = escapeHtml(b.contactEmail);
  const tel = b.phone.replace(/[^\d+]/g, '');
  // Address may be written on one line with commas or across lines.
  const addressHtml = b.address
    .split(/\r?\n/)
    .map((line) => escapeHtml(line.trim()))
    .filter(Boolean)
    .join('<br>');

  const contactLines = [
    `<a href="mailto:${contact}" style="color:#14356e;text-decoration:none;">${contact}</a>`,
    b.phone ? `<a href="tel:${escapeHtml(tel)}" style="color:#14356e;text-decoration:none;">${escapeHtml(b.phone)}</a>` : '',
    `<a href="${site}" target="_blank" style="color:#14356e;text-decoration:none;">${escapeHtml(siteLabel(b.websiteUrl))}</a>`,
  ]
    .filter(Boolean)
    .join('&nbsp;&nbsp;|&nbsp;&nbsp;');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(input.title)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f5f7fb;">
${input.preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(input.preheader)}</div>\n` : ''}<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f5f7fb;">
  <tr>
    <td align="center" style="padding:32px 16px;">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;background-color:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e9edf5;">
        <tr>
          <td align="center" bgcolor="#0a1a40" style="background-color:#0a1a40;padding:16px 24px;border-bottom:4px solid #d6a63e;">
            <a href="${site}" target="_blank" style="text-decoration:none;">
              <img src="${escapeHtml(b.logoUrl)}" width="280" height="70" alt="${escapeHtml(b.companyName)}" style="display:block;width:280px;max-width:100%;height:auto;border:0;outline:none;${FONT}font-size:22px;font-weight:bold;color:#ffffff;">
            </a>
          </td>
        </tr>
        <tr>
          <td style="padding:32px 32px 24px 32px;${FONT}font-size:16px;line-height:24px;color:#0f2555;">
${input.bodyHtml}
          </td>
        </tr>
        <tr>
          <td style="background-color:#f5f7fb;padding:24px 32px;border-top:1px solid #e9edf5;${FONT}color:#5d6b89;">
            ${input.note ? `<p style="margin:0 0 14px 0;font-size:12px;line-height:18px;color:#8592ad;">${escapeHtml(input.note)}</p>` : ''}
            <p style="margin:0 0 2px 0;font-size:14px;line-height:20px;font-weight:bold;color:#0f2555;">${escapeHtml(b.companyName)}</p>
            <p style="margin:0 0 8px 0;font-size:12px;line-height:18px;color:#b5801d;">${escapeHtml(b.tagline)}</p>
            ${addressHtml ? `<p style="margin:0 0 8px 0;font-size:12px;line-height:18px;">${addressHtml}</p>` : ''}
            <p style="margin:0;font-size:12px;line-height:18px;">${contactLines}</p>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;
}

/** Plain-text footer matching renderBrandedEmail's, for the text/plain part. */
export function brandedTextFooter(note?: string, brand?: EmailBrand): string {
  const b = brand ?? emailBrand();
  return [
    '--',
    ...(note ? [note, ''] : []),
    b.companyName,
    ...(b.address ? b.address.split(/\r?\n/).map((l) => l.trim()).filter(Boolean) : []),
    b.contactEmail,
    ...(b.phone ? [b.phone] : []),
    b.websiteUrl,
  ].join('\n');
}

/** Campaign bodies may be a fragment or a whole HTML document: take what's
 * inside <body> so the branded layout isn't nested inside another page. */
export function extractBodyContent(html: string): string {
  const match = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(html);
  if (match) return match[1];
  return html.replace(/<!DOCTYPE[^>]*>/i, '').replace(/<\/?(html|head)[^>]*>/gi, '').replace(/<title>[\s\S]*?<\/title>/i, '');
}

/** Turns HTML into readable plain text for the text/plain part. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(style|script|head)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<a [^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_m, href: string, label: string) => {
      const text = label.replace(/<[^>]+>/g, '').trim();
      return text && text !== href ? `${text} (${href})` : href;
    })
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|tr)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Wraps a campaign email body in the branded layout (HTML and text). */
export function brandCampaignEmail(input: { subject: string; html: string }): { html: string; text: string } {
  const body = extractBodyContent(input.html);
  return {
    html: renderBrandedEmail({ title: input.subject, bodyHtml: body }),
    text: `${htmlToText(body)}\n\n${brandedTextFooter()}`,
  };
}
