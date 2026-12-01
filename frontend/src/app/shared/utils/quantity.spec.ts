import { describe, expect, it } from 'vitest';
import { grams } from './quantity';
describe('quantity', () => {
  it('converts servings without changing gram inputs', () => {
    expect(grams(2, 'serving', 35)).toBe(70); expect(grams(2, 'g', null)).toBe(2);
    expect(grams(0.1, 'serving', 0.2)).toBe(0.02);
  });
  it('rejects missing serving sizes and invalid values', () => {
    expect(() => grams(2, 'serving', null)).toThrow(); expect(() => grams(-1, 'g', null)).toThrow();
  });
});
