import { expect, it } from 'vitest';
import { normalizeFood } from './food-form';
it('normalizes per-serving nutrition and preserves unknown macros', () => {
  const result = normalizeFood({serving_g: 25, kcal_per_100g: 100, protein_per_100g: ''}, true);
  expect(result.kcal_per_100g).toBe('100'); expect(result.protein_per_100g).toBeNull();
  expect((result as Record<string,unknown>)['nutrition_basis']).toBe('serving');
  expect(() => normalizeFood({serving_g: 0}, true)).toThrow();
});
