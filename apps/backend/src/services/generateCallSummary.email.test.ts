import { describe, expect, it } from 'vitest';
import { parseSummaryResponse, toEmail } from './generateCallSummary.js';

describe('customer_email from the summary', () => {
  it('keeps a valid address, lowercased and without spaces', () => {
    expect(toEmail(' BrendaAlbitre897@Gmail.com ')).toBe('brendaalbitre897@gmail.com');
    expect(toEmail('brenda albitre897 @gmail.com')).toBe('brendaalbitre897@gmail.com');
  });
  it('rejects anything that is not an address', () => {
    for (const v of [null, '', 'Brenda Albitre', 'brenda@gmail', 'a@b@c.com', 42]) expect(toEmail(v)).toBeNull();
  });
  it('is parsed from the summary JSON, null when absent', () => {
    expect(parseSummaryResponse('{"summary":"s","customer_email":"x.y@gmail.com"}').customer_email).toBe('x.y@gmail.com');
    expect(parseSummaryResponse('{"summary":"s"}').customer_email).toBeNull();
  });
});

describe('apply email only after the script is completed', () => {
  it('needs the agent to reach the application-link step', async () => {
    const { reachedApplyStep } = await import('./generateCallSummary.js');
    expect(reachedApplyStep(['To help you get started with the application, the secure application link will be sent to your email after we finish this call.'])).toBe(true);
    expect(reachedApplyStep(["and then we'll get your application link set up."])).toBe(true);
    expect(reachedApplyStep(['Hi, John. How are you today?', 'This is Ronnie calling on behalf of Patriot Finance.'])).toBe(false);
    expect(reachedApplyStep(['Depending on your eligibility, you could explore a personal loan of up to $8,000.'])).toBe(false);
  });
  it('reads script_completed strictly', () => {
    expect(parseSummaryResponse('{"summary":"s","script_completed":true}').script_completed).toBe(true);
    expect(parseSummaryResponse('{"summary":"s","script_completed":"yes"}').script_completed).toBe(false);
    expect(parseSummaryResponse('{"summary":"s"}').script_completed).toBe(false);
  });
});
