import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { cleanHeaders, detectPhoneColumn, inferColumnMapping, inferMappingFromValues, looksLikeHeaderRow, parseFileBufferAsync } from './importLeads.js';

async function xlsx(cells: Record<string, unknown>): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Leads');
  for (const [ref, value] of Object.entries(cells)) ws.getCell(ref).value = value as ExcelJS.CellValue;
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe('lead import file parsing', () => {
  it('handles a blank header cell in an xlsx without crashing', async () => {
    const buf = await xlsx({ A1: 'First Name', C1: 'Phone', A2: 'Sam', B2: 'x', C2: 8563697859 });
    const { headers, rows } = await parseFileBufferAsync(buf, 'leads.xlsx');
    expect(headers).toEqual(['First Name', 'Column 2', 'Phone']);
    expect(rows).toEqual([{ 'First Name': 'Sam', 'Column 2': 'x', Phone: '8563697859' }]);
    expect(inferColumnMapping(headers, [])).toEqual({ 'First Name': 'first_name', Phone: 'phone' });
  });

  it('reads hyperlinked and rich-text cells as their text', async () => {
    const buf = await xlsx({
      A1: 'Phone',
      B1: 'Email',
      C1: { richText: [{ text: 'Last ' }, { text: 'Name' }] },
      A2: '(856) 369-7859',
      B2: { text: 'sam@example.com', hyperlink: 'mailto:sam@example.com' },
      C2: 'Lee',
    });
    const { rows } = await parseFileBufferAsync(buf, 'leads.xlsx');
    expect(rows[0]).toEqual({ Phone: '(856) 369-7859', Email: 'sam@example.com', 'Last Name': 'Lee' });
  });

  it('skips blank rows and keeps short rows', async () => {
    const buf = await xlsx({ A1: 'Phone', B1: 'City', A2: '8563697859', A4: '8563697860', B4: 'Camden' });
    const { rows } = await parseFileBufferAsync(buf, 'leads.xlsx');
    expect(rows).toEqual([{ Phone: '8563697859', City: '' }, { Phone: '8563697860', City: 'Camden' }]);
  });

  it('handles blank and repeated CSV headers', async () => {
    const { headers, rows } = await parseFileBufferAsync(Buffer.from('Phone,,Phone\n8563697859,a,8563697860\n'), 'leads.csv');
    expect(headers).toEqual(['Phone', 'Column 2', 'Phone (2)']);
    expect(rows[0]).toEqual({ Phone: '8563697859', 'Column 2': 'a', 'Phone (2)': '8563697860' });
  });

  it('cleanHeaders never returns an empty or undefined name', () => {
    expect(cleanHeaders([undefined, null, ' ', 'Email', 'email'])).toEqual(['Column 1', 'Column 2', 'Column 3', 'Email', 'email (2)']);
  });

  it('reads a sheet with no header row as data and maps it from the values', async () => {
    const buf = await xlsx({
      A1: 'Paul', B1: 'Smith', C1: new Date('1978-07-18'), D1: 2025550143, F1: 'Chicago', G1: 'IL', H1: 60641,
      A2: 'Ann', B2: 'Lee Ray', C2: new Date('1969-07-23'), D2: 2025550188, F2: 'Rialto', G2: 'CA', H2: 92376,
    });
    const parsed = await parseFileBufferAsync(buf, 'leads.xlsx');
    expect(parsed.headerless).toBe(true);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0]['Column 1']).toBe('Paul');
    expect(inferMappingFromValues(parsed.headers, parsed.rows)).toEqual({
      'Column 1': 'first_name',
      'Column 2': 'last_name',
      'Column 4': 'phone',
      'Column 6': 'city',
      'Column 7': 'state',
      'Column 8': 'zip',
    });
  });

  it('tells header rows from data rows', () => {
    expect(looksLikeHeaderRow(['First Name', 'Phone', 'Email'])).toBe(true);
    expect(looksLikeHeaderRow(['Paul', 'Smith', '2025550143'])).toBe(false);
    expect(looksLikeHeaderRow(['Paul', 'paul@example.com'])).toBe(false);
  });

  it('finds the phone column by a header word or by its values', () => {
    expect(detectPhoneColumn(['Name', 'Customer Phone 1'], [], {})).toBe('Customer Phone 1');
    const rows = [{ Name: 'A', Digits: '(202) 555-0143' }, { Name: 'B', Digits: '202.555.0188' }];
    expect(detectPhoneColumn(['Name', 'Digits'], rows, {})).toBe('Digits');
    expect(inferColumnMapping(['Mobile No.', 'Contact Number'], [])).toMatchObject({ 'Mobile No.': 'phone' });
  });
});
