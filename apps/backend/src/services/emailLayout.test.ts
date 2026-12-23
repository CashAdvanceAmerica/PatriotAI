import { afterEach, describe, expect, it } from 'vitest';
import { brandCampaignEmail, brandedTextFooter, extractBodyContent, renderBrandedEmail } from './emailLayout.js';

const saved = { ...process.env };
afterEach(() => {
  process.env = { ...saved };
});

describe('renderBrandedEmail', () => {
  it('has the logo header and the site contact footer', () => {
    const html = renderBrandedEmail({ title: 'T', bodyHtml: '<p>Body</p>' });
    expect(html).toContain('src="https://patriotai.patriotfinance.site/email/cash-advance-america-logo.png"');
    expect(html).toContain('mailto:contact@cashadvanceamerica.site');
    expect(html).toContain('cashadvanceamerica.site');
    expect(html).toContain('Cash Advance America');
    expect(html).toContain('<p>Body</p>');
    expect(html).toContain('tel:+18563697859');
  });

  it('shows phone and address once configured, escaped', () => {
    process.env.EMAIL_COMPANY_PHONE = '(555) 010-2000';
    process.env.EMAIL_COMPANY_ADDRESS = '1 Main St\nSuite <2>';
    const html = renderBrandedEmail({ title: 'T', bodyHtml: '' });
    expect(html).toContain('href="tel:5550102000"');
    expect(html).toContain('1 Main St<br>Suite &lt;2&gt;');
    expect(brandedTextFooter()).toContain('(555) 010-2000');
  });
});

describe('brandCampaignEmail', () => {
  it('wraps only the body of a full document and adds a text part', () => {
    const out = brandCampaignEmail({ subject: 'Hi', html: '<html><head><title>x</title></head><body><p>Hello <a href="https://a.b">there</a></p></body></html>' });
    expect(out.html.match(/<html/g)?.length).toBe(1);
    expect(out.html).toContain('<p>Hello <a href="https://a.b">there</a></p>');
    expect(out.text).toContain('Hello there (https://a.b)');
    expect(out.text).toContain('contact@cashadvanceamerica.site');
  });

  it('keeps fragments as is', () => {
    expect(extractBodyContent('<p>x</p>')).toBe('<p>x</p>');
  });
});
