import { Food } from '../../core/models/models';
export const nutrientFields = ['kcal_per_100g', 'protein_per_100g', 'carbs_per_100g', 'fat_per_100g', 'sodium_mg_per_100g'] as const;
export function normalizeFood(values: Record<string, unknown>, perServing: boolean): Partial<Food> {
  const result = {...values};
  const serving = Number(result['serving_g']);
  if (perServing && !(serving > 0)) throw new Error('A positive serving weight is required.');
  for (const key of nutrientFields) {
    const value = result[key];
    if (value === '' || value === null || value === undefined) result[key] = null;
    else {
      const n = Number(value);
      if (!Number.isFinite(n) || n < 0) throw new Error('Nutrition must be nonnegative.');
      result[key] = String(value);
    }
  }
  result['serving_g'] = serving > 0 ? serving : null;
  result['nutrition_basis'] = perServing ? 'serving' : 'per_100g';
  return result as Partial<Food>;
}
