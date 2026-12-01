export function grams(value: number, unit: 'g' | 'serving', serving: number | null): number {
  if (!Number.isFinite(value) || value < 0) throw new Error('Quantity must be nonnegative.');
  if (unit === 'serving' && (!serving || serving <= 0)) throw new Error('Set a serving size first.');
  return unit === 'g' ? value : new Decimal(String(value)).times(String(serving!)).toDecimalPlaces(8).toNumber();
}
import Decimal from 'decimal.js';
