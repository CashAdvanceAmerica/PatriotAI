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
