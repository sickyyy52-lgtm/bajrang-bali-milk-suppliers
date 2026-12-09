import { describe, expect, it } from 'vitest';
import { csvEscape, toCsv } from '@/lib/csv';

describe('csvEscape', () => {
  it('quotes values containing commas, quotes and newlines', () => {
    expect(csvEscape('a,b')).toBe('"a,b"');
    expect(csvEscape('she said "hi"')).toBe('"she said ""hi"""');
    expect(csvEscape('line1\nline2')).toBe('"line1\nline2"');
  });

  it('passes through simple values and blanks', () => {
    expect(csvEscape('hello')).toBe('hello');
    expect(csvEscape(42)).toBe('42');
    expect(csvEscape(null)).toBe('');
    expect(csvEscape(undefined)).toBe('');
  });
});

describe('toCsv', () => {
  it('builds CRLF-separated output with a header row', () => {
    const csv = toCsv(
      ['Order', 'Total'],
      [
        ['BBMS-1', 100],
        ['BBMS-2', 250.5],
      ]
    );
    expect(csv).toBe('Order,Total\r\nBBMS-1,100\r\nBBMS-2,250.5');
  });
});
