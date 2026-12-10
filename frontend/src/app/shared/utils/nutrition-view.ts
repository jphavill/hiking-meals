import { Food, Numeric } from '../../core/models/models';

export const nutrientAxes = [
  { key: 'kcal', label: 'Energy', unit: 'kcal', reference: 884 },
  { key: 'protein_g', label: 'Protein', unit: 'g', reference: 100 },
  { key: 'sodium_mg', label: 'Sodium', unit: 'mg', reference: 2000 },
  { key: 'carbs_g', label: 'Carbs', unit: 'g', reference: 100 },
  { key: 'fat_g', label: 'Fat', unit: 'g', reference: 100 },
] as const;

export const macros = [
  { key: 'protein_g', label: 'Protein', factor: 4, color: '#5146ad' },
  { key: 'fat_g', label: 'Fat', factor: 9, color: '#a85715' },
  { key: 'carbs_g', label: 'Carbs', factor: 4, color: '#11776d' },
] as const;

export const seriesColors = [
  '#235e47', '#5146ad', '#a44d15', '#a62f65', '#226bb3', '#695735', '#7563a6',
  '#156f81', '#aa3829', '#456b1d', '#5f5b73', '#962e37', '#2355a0', '#9a6024',
  '#793184', '#16726b', '#496773', '#446044', '#98613d', '#6455b7',
];

export type Nutrient = typeof nutrientAxes[number]['key'];
export type Nutrition = Partial<Record<Nutrient, Numeric>>;
export type Macro = typeof macros[number];
export type MacroShares = [number, number, number];
export interface NutritionSeries {
  id: number | string;
  name: string;
  values: Nutrition;
  color?: string;
  density?: number | null;
}

export function reading(value: Numeric | undefined): number | null {
  if (value == null || (typeof value === 'string' && !value.trim())) return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

export function ratio(numerator: Numeric | undefined, denominator: Numeric | undefined) {
  const value = reading(numerator);
  const divisor = reading(denominator);
  return value === null || !divisor ? null : value / divisor;
}

export function foodNutrition(food: Food): Nutrition {
  return {
    kcal: food.kcal_per_100g,
    protein_g: food.protein_per_100g,
    sodium_mg: food.sodium_mg_per_100g,
    carbs_g: food.carbs_per_100g,
    fat_g: food.fat_per_100g,
  };
}

export function foodComposition(food: Food): Nutrition {
  const values = foodNutrition(food);
  const [protein, fat, carbs] = macros.map(({ key }) => reading(values[key]));
  if (values.kcal === null && protein !== null && fat !== null && carbs !== null) {
    values.kcal = protein * macros[0].factor + fat * macros[1].factor + carbs * macros[2].factor;
  }
  return values;
}

export function sumNutrition(portions: { values: Nutrition; grams: Numeric }[]): Record<Nutrient, number | null> {
  const totals: Record<Nutrient, number | null> = { kcal: 0, protein_g: 0, sodium_mg: 0, carbs_g: 0, fat_g: 0 };
  for (const portion of portions) {
    const grams = reading(portion.grams);
    for (const { key } of nutrientAxes) {
      const value = reading(portion.values[key]);
      const total = totals[key];
      totals[key] = value === null || total === null || grams === null ? null : total + value * grams / 100;
    }
  }
  return totals;
}

export function densityNutrition(totals: Nutrition, edible: Numeric): Nutrition {
  return Object.fromEntries(nutrientAxes.map(({ key }) => {
    const density = ratio(totals[key], edible);
    return [key, density === null ? null : density * 100];
  }));
}

export function macroShares(values: Nutrition): MacroShares | null {
  const [protein, fat, carbs] = macros.map(({ key }) => reading(values[key]));
  if (protein === null || fat === null || carbs === null) return null;
  const energy = [protein * macros[0].factor, fat * macros[1].factor, carbs * macros[2].factor] as const;
  const sum = energy[0] + energy[1] + energy[2];
  return sum > 0 ? [energy[0] / sum, energy[1] / sum, energy[2] / sum] : null;
}

export function dominantMacro(values: Nutrition): Macro | null {
  const shares = macroShares(values);
  if (!shares) return null;
  const max = Math.max(...shares);
  const index = shares.indexOf(max);
  return shares.lastIndexOf(max) === index ? macros[index] : null;
}

export const edibleColor = '#30745e';
export const packagingColor = '#a85715';

export function weightMetrics(values: {
  kcal?: Numeric;
  edible_g?: Numeric;
  packaging_g?: Numeric;
} | null | undefined) {
  const edible = reading(values?.edible_g);
  const packaging = reading(values?.packaging_g);
  const packed = edible === null || packaging === null ? null : edible + packaging;
  const overhead = ratio(packaging, packed);
  return {
    edible, packaging, packed,
    edibleDensity: ratio(values?.kcal, edible),
    packedDensity: ratio(values?.kcal, packed),
    overhead: overhead === null ? null : overhead * 100,
  };
}

const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const measurement = new Intl.NumberFormat('en-US', { maximumFractionDigits: 8 });
const precise = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 3 });

export function measure(value: Numeric | undefined, unit = '', exact = false): string {
  const amount = reading(value);
  if (amount === null) return 'Unknown';
  const formatted = amount > 0 && amount < .01 && !exact
    ? precise.format(amount)
    : (exact ? measurement : number).format(amount);
  return unit ? `${formatted}${unit === '%' ? '' : ' '}${unit}` : formatted;
}
