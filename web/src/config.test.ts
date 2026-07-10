import { describe, expect, it } from 'vitest';

import { formatXlm, parseXlm, STROOPS_PER_XLM } from './config';

describe('parseXlm', () => {
  it('converts whole and fractional XLM to stroops', () => {
    expect(parseXlm('1')).toBe(STROOPS_PER_XLM);
    expect(parseXlm('0.5')).toBe(5_000_000n);
    expect(parseXlm('25.1234567')).toBe(251_234_567n);
    expect(parseXlm('  10  ')).toBe(100_000_000n);
  });

  it('treats a bare fraction and a trailing dot as valid', () => {
    expect(parseXlm('.25')).toBe(2_500_000n);
    expect(parseXlm('3.')).toBe(30_000_000n);
  });

  it('rejects more precision than XLM has', () => {
    expect(() => parseXlm('1.12345678')).toThrow(/7 decimal places/);
  });

  it.each(['', '.', 'abc', '1,5', '-1', '1.2.3'])('rejects %j', (input) => {
    expect(() => parseXlm(input)).toThrow();
  });
});

describe('formatXlm', () => {
  it('renders stroops as XLM without trailing zeros', () => {
    expect(formatXlm(STROOPS_PER_XLM)).toBe('1');
    expect(formatXlm(5_000_000n)).toBe('0.5');
    expect(formatXlm(0n)).toBe('0');
  });

  it('groups thousands', () => {
    expect(formatXlm(10_000_000_000n)).toBe('1,000');
  });

  it('truncates beyond the requested precision rather than rounding up', () => {
    expect(formatXlm(19_999_999n)).toBe('1.9999');
    expect(formatXlm(19_999_999n, 7)).toBe('1.9999999');
  });

  it('keeps the sign on negative amounts', () => {
    expect(formatXlm(-5_000_000n)).toBe('-0.5');
  });
});

describe('parseXlm / formatXlm round trip', () => {
  // formatXlm groups thousands for display, so compare without the separators.
  it.each(['0', '1', '0.5', '25.1234567', '1000'])('survives %j', (input) => {
    expect(formatXlm(parseXlm(input), 7).replace(/,/g, '')).toBe(Number(input).toString());
  });
});
