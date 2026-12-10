import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule, FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiService, errorMessage } from '../../core/services/api.service';
import { Food, Numeric, Recipe } from '../../core/models/models';
import { MacroBarComponent } from '../../shared/components/macro-bar.component';
import { MacroMapComponent } from '../../shared/components/macro-map.component';
import { MetricsComponent } from '../../shared/components/metrics.component';
import { NutritionRadarComponent } from '../../shared/components/nutrition-radar.component';
import { AmountInput } from '../../shared/utils/amount-input';
import { AmountPipe } from '../../shared/utils/amount';
import {
  densityNutrition, foodComposition, measure, nutrientAxes, Nutrition, NutritionSeries, ratio, reading, sumNutrition,
} from '../../shared/utils/nutrition-view';

type Ingredient = { food_id: number; quantity_g: Numeric };

interface RecipeProfile {
  density: NutritionSeries;
  combined: NutritionSeries;
  ingredients: NutritionSeries[];
  totals: Nutrition;
  edible: Numeric;
}

@Component({
  standalone: true,
  imports: [
    AmountInput, AmountPipe, FormsModule, ReactiveFormsModule, MetricsComponent, MacroBarComponent,
    MacroMapComponent, NutritionRadarComponent, NgTemplateOutlet,
  ],
  templateUrl: './recipes.component.html',
})
export class RecipesComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly fb = inject(FormBuilder);
  readonly recipes = signal<Recipe[]>([]);
  readonly foods = signal<Food[]>([]);
  readonly ingredients = signal<Ingredient[]>([]);
  readonly selectedId = signal<number | null>(null);
  readonly foodById = computed(() => new Map(this.foods().map(food => [food.id, food])));
  readonly selectedProfile = computed(() => {
    const recipe = this.recipes().find(recipe => recipe.id === this.selectedId());
    return recipe ? this.profile(recipe.name, recipe.nutrition, recipe.nutrition.edible_g, recipe.per_100g, recipe.ingredients) : null;
  });
  readonly draftProfile = computed(() => {
    const ingredients = this.ingredients();
    if (!ingredients.length || !this.validIngredients()) return null;
    const portions = ingredients.map(item => {
      const food = this.foodById().get(item.food_id);
      return { values: food ? foodComposition(food) : {}, grams: item.quantity_g };
    });
    const grams = portions.reduce((weight, portion) => weight + Number(portion.grams), 0);
    const totals = sumNutrition(portions);
    return this.profile('Combined recipe', totals, grams, densityNutrition(totals, grams), ingredients);
  });
  readonly validIngredients = computed(() => this.ingredients().length > 0
    && this.ingredients().every(item => (reading(item.quantity_g) ?? 0) > 0));
  readonly measure = measure;
  readonly axes = nutrientAxes;
  readonly form = this.fb.group({
    name: ['', Validators.required], description: [''], notes: [''], default_portion_g: [null as number | null],
  });
  error = '';
  editing = false;
  busy = false;
  id: number | null = null;

  ngOnInit() { void this.load(); }

  private async load() {
    try {
      const [recipes, foods] = await Promise.all([this.api.get<Recipe[]>('/recipes'), this.api.listFoods()]);
      this.recipes.set(recipes);
      this.foods.set(foods);
    } catch (error) {
      this.error = errorMessage(error);
    }
  }

  edit(recipe?: Recipe) {
    this.editing = true;
    this.id = recipe?.id ?? null;
    this.ingredients.set(recipe ? structuredClone(recipe.ingredients) : []);
    this.form.reset({
      name: recipe?.name ?? '',
      description: recipe?.description ?? '',
      notes: recipe?.notes ?? '',
      default_portion_g: recipe?.default_portion_g ? Number(recipe.default_portion_g) : null,
    });
  }

  add() {
    const food = this.foods()[0];
    if (food) this.ingredients.update(items => [...items, { food_id: food.id, quantity_g: 100 }]);
  }

  updateIngredient(index: number, change: Partial<Ingredient>) {
    this.ingredients.update(items => items.map((item, current) => current === index ? { ...item, ...change } : item));
  }

  remove(index: number) {
    this.ingredients.update(items => items.filter((_, current) => current !== index));
  }

  private profile(name: string, totals: Nutrition, edible: Numeric, per100: Nutrition, ingredients: Ingredient[]): RecipeProfile {
    const density = ratio(totals.kcal, edible);
    return {
      totals, edible,
      density: { id: 'recipe', name, values: per100 },
      combined: { id: 'combined', name, values: totals, color: '#235e47', density },
      ingredients: ingredients.map((item, index) => {
        const food = this.foodById().get(item.food_id);
        const values = food ? foodComposition(food) : {};
        return {
          id: index, name: food?.name ?? 'Food #' + item.food_id,
          values, density: ratio(values.kcal, 100), color: '#677c98',
        };
      }),
    };
  }

  async save() {
    this.busy = true;
    this.error = '';
    try {
      const body = { ...this.form.getRawValue(), ingredients: this.ingredients() };
      const recipe = this.id ? await this.api.patch<Recipe>('/recipes/' + this.id, body) : await this.api.post<Recipe>('/recipes', body);
      this.selectedId.set(recipe.id);
      this.editing = false;
      await this.load();
    } catch (error) {
      this.error = errorMessage(error);
    } finally {
      this.busy = false;
    }
  }

  async archive(recipe: Recipe) {
    if (!confirm('Archive ' + recipe.name + '?')) return;
    try {
      await this.api.delete('/recipes/' + recipe.id);
      if (this.selectedId() === recipe.id) this.selectedId.set(null);
      await this.load();
    } catch (error) {
      this.error = errorMessage(error);
    }
  }
}
