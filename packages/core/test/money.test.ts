import { describe, expect, it } from 'vitest';
import { amountInWords, formatMoney, fromTaka, groupLakh, percentOf, roundDiv, splitEven, toBanglaDigits } from '../src/money';

describe('money', () => {
  it('parses taka input to integer paisa', () => {
    expect(fromTaka('1,25,000.50')).toBe(12500050);
    expect(fromTaka('১২৫০')).toBe(125000);
    expect(fromTaka('0.1')).toBe(10);
    expect(() => fromTaka('12.345')).toThrow();
  });
  it('groups lakh/crore', () => {
    expect(groupLakh('12345678')).toBe('1,23,45,678');
    expect(formatMoney(12345678900)).toBe('৳12,34,56,789.00');
    expect(formatMoney(5000000, { compact: true })).toBe('৳50000.00'.replace('50000.00', '50,000.00'));
  });
  it('rounds half-up and splits exactly', () => {
    expect(roundDiv(5, 2)).toBe(3);
    expect(roundDiv(-5, 2)).toBe(-3);
    expect(percentOf(1000000, 250)).toBe(25000);
    const parts = splitEven(1000001, 3, 100);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(1000001);
  });
  it('amount in words EN/BN', () => {
    expect(amountInWords(12345650)).toBe('Taka One Lakh Twenty-Three Thousand Four Hundred Fifty-Six and Fifty Paisa Only');
    expect(amountInWords(150000000, 'bn')).toBe('পনেরো লক্ষ টাকা মাত্র');
    expect(amountInWords(1000000000)).toBe('Taka One Crore Only');
    expect(toBanglaDigits('2026')).toBe('২০২৬');
  });
});
