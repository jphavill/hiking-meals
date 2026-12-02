export type Numeric = string | number | null;
export interface Food {
  id: number; name: string; serving_g: Numeric;
  kcal_per_100g: Numeric; protein_per_100g: Numeric; carbs_per_100g: Numeric; fat_per_100g: Numeric;
  sodium_mg_per_100g: Numeric; notes: string | null; archived_at: string | null;
}
export interface Page<T> { items: T[]; total: number; limit: number; offset: number; }
export interface Metrics { kcal: Numeric; protein_g: Numeric; carbs_g: Numeric; fat_g: Numeric; sodium_mg: Numeric; edible_g: Numeric; packaging_g: Numeric; water_g: Numeric; kcal_per_g: Numeric; }
export interface Snapshot { name: string; serving_g: Numeric; per100: Record<string, Numeric>; ingredients?: unknown[] | null; }
export interface MealItem { id?: number | null; food_id: number | null; recipe_id: number | null; quantity_g: Numeric; packaging_g: Numeric; water_g: Numeric; name: string; nutrition_snapshot: Snapshot; localKey?: string; }
export interface Meal { id?: number; meal_type: string; name: string; items: MealItem[]; totals?: Metrics; }
export interface Day { id: number; day_number: number; date: string; label: string | null; notes: string | null; target_kcal: Numeric; meals: Meal[]; }
export interface Trip { id: number; name: string; start_date: string; end_date: string; status: string; notes: string | null; source_template_id: number | null; revision: number; days: Day[]; summary?: Summary; }
type Macronutrient = 'protein_g' | 'carbs_g' | 'fat_g';
export interface Summary { calendar_days: number; totals: Metrics; macros: Record<Macronutrient, { grams: Numeric; kcal: Numeric }>; daily_average: Metrics; representative_day: {name: string; totals: Metrics; by_meal: {meal_type: string; name: string; totals: Metrics}[]} | null; by_day: {id:number; day_number: number; date: string; totals: Metrics; remaining_food_g: Numeric}[]; by_meal: {meal_type: string; totals: Metrics}[]; }
export interface Recipe { id: number; name: string; description: string | null; notes: string | null; default_portion_g: Numeric; ingredients: {food_id: number; quantity_g: Numeric}[]; nutrition: Metrics; per_100g: Record<string, Numeric>; portion: Record<string, Numeric> | null; }
export interface DayTemplate { id: number; name: string; description: string | null; target_kcal: Numeric; target_protein_g: Numeric; target_carbs_g: Numeric; target_fat_g: Numeric; meals: Meal[]; totals: Metrics; }
export function mealPayload(meals: Meal[]) { return meals.map(m=>({meal_type:m.meal_type,name:m.name,items:m.items.map(i=>({id:i.id??null,food_id:i.food_id,recipe_id:i.recipe_id,quantity_g:i.quantity_g,packaging_g:i.packaging_g??0,water_g:i.water_g??0}))})); }
