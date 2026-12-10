import { Component, computed, ElementRef, inject, OnInit, signal, ViewChild } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { Food, Numeric } from '../../core/models/models';
import { ApiService, errorMessage } from '../../core/services/api.service';
import { MacroBarComponent } from '../../shared/components/macro-bar.component';
import { MacroMapComponent } from '../../shared/components/macro-map.component';
import { NutritionRadarComponent } from '../../shared/components/nutrition-radar.component';
import { AmountInput } from '../../shared/utils/amount-input';
import { AmountPipe } from '../../shared/utils/amount';
import { normalizeFood, nutrientFields } from '../../shared/utils/food-form';
import {
  dominantMacro, foodNutrition, macros, macroShares, measure, nutrientAxes, NutritionSeries, ratio, reading,
} from '../../shared/utils/nutrition-view';

const columns = [
  { key: 'name', label: 'Food' },
  { key: 'kcalServing', label: 'kcal' },
  { key: 'serving', label: 'Serving' },
  { key: 'density', label: 'kcal / g' },
  { key: 'proteinServing', label: 'Protein' },
  { key: 'carbsServing', label: 'Carbs' },
  { key: 'fatServing', label: 'Fats' },
] as const;
const [, ...numericColumns] = columns;
const sortOptions = [
  { key: 'density', label: 'Calorie density' },
  { key: 'protein', label: 'Protein per 100 g' },
  { key: 'sodium', label: 'Sodium per 100 g' },
  { key: 'name', label: 'Name' },
  { key: 'serving', label: 'Serving weight' },
  { key: 'kcalServing', label: 'Calories per serving' },
  { key: 'proteinServing', label: 'Protein per serving' },
  { key: 'carbsServing', label: 'Carbs per serving' },
  { key: 'fatServing', label: 'Fat per serving' },
] as const;
type SortKey = typeof sortOptions[number]['key'];
type View = 'Periodic table' | 'Macro map' | 'Table';

const blended = { label: 'Balanced', color: '#547063' };
const unclassified = { label: 'Unclassified', color: '#657082' };
const densityKey = [
  { label: '5+ kcal/g', color: '#266549' },
  { label: '3 to <5 kcal/g', color: '#326d88' },
  { label: '<3 kcal/g', color: '#925725' },
  { label: 'Unknown density', color: unclassified.color },
];

interface Entry extends NutritionSeries {
  id: number;
  food: Food;
  symbol: string;
  family: string;
  macroColor: string;
  density: number | null;
}

function perServing(value: Numeric | undefined, serving: Numeric) {
  const nutrient = reading(value);
  const grams = reading(serving);
  return nutrient === null || grams === null ? null : nutrient * grams / 100;
}

function foodEntries(foods: Food[]): Entry[] {
  const used = new Set<string>();
  return [...foods].sort((a, b) => a.id - b.id).map(food => {
    const [first = 'F', second] = food.name.match(/[\p{L}\p{N}]+/gu) ?? [];
    const letters = second ? [...first][0] + [...second][0] : [...first].slice(0, 2).join('');
    const base = letters.toLocaleUpperCase();
    const symbol = used.has(base) ? base + '·' + food.id.toString(36).toUpperCase() : base;
    used.add(symbol);
    const values = foodNutrition(food);
    const dominant = dominantMacro(values);
    const key = dominant ?? (macroShares(values) ? blended : unclassified);
    return {
      id: food.id, food, name: food.name, symbol, values,
      family: dominant ? dominant.label + ' dominant' : key.label,
      macroColor: key.color, density: ratio(values.kcal, 100),
    };
  });
}

@Component({
  standalone: true,
  imports: [AmountInput, AmountPipe, FormsModule, ReactiveFormsModule, MacroBarComponent, MacroMapComponent, NutritionRadarComponent],
  templateUrl: './foods.component.html',
  styleUrl: './foods.component.css',
})
export class FoodsComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly fb = inject(FormBuilder);

  readonly foods = signal<Food[]>([]);
  readonly query = signal('');
  readonly family = signal('');
  readonly sort = signal<{ key: SortKey; descending: boolean }>({ key: 'density', descending: true });
  readonly pageIndex = signal(0);
  readonly selectedId = signal<number | null>(null);
  readonly otherId = signal<number | null>(null);
  readonly colorMode = signal<'macro' | 'density'>('macro');
  readonly columns = columns;
  readonly numericColumns = numericColumns;
  readonly views: View[] = ['Periodic table', 'Macro map', 'Table'];
  readonly fields = nutrientFields;
  readonly labels = ['Calories (kcal)', 'Protein (g)', 'Carbs (g)', 'Fat (g)', 'Sodium (mg)'];
  readonly axes = nutrientAxes;
  readonly sortOptions = sortOptions;
  readonly macroKey = [...macros.map(macro => ({ label: macro.label + ' dominant', color: macro.color })), blended, unclassified];
  readonly families = this.macroKey.map(key => key.label);
  readonly densityKey = densityKey;
  readonly measure = measure;
  readonly perServing = perServing;
  readonly pageSize = 48;

  readonly entries = computed(() => foodEntries(this.foods()));
  readonly filtered = computed(() => {
    const query = this.query().trim().toLocaleLowerCase();
    const family = this.family();
    const { key, descending } = this.sort();
    return this.entries()
      .filter(entry => (!family || entry.family === family) && entry.name.toLocaleLowerCase().includes(query))
      .sort((a, b) => this.compare(a, b, key, descending));
  });
  readonly pageEntries = computed(() => this.filtered().slice(
    this.pageIndex() * this.pageSize, (this.pageIndex() + 1) * this.pageSize,
  ));
  readonly groups = computed(() => {
    const groups = new Map<string, Entry[]>();
    for (const entry of this.pageEntries()) {
      const members = groups.get(entry.family);
      if (members) members.push(entry);
      else groups.set(entry.family, [entry]);
    }
    return [...groups].map(([name, entries]) => ({ name, entries }));
  });
  readonly mapSeries = computed(() => this.filtered().map(entry => ({ ...entry, color: this.color(entry) })));
  readonly densityLeader = computed(() => this.leader('density'));
  readonly proteinLeader = computed(() => this.leader('protein'));
  readonly selected = computed(() => this.entries().find(entry => entry.id === this.selectedId())
    ?? this.filtered()[0] ?? null);
  readonly compareChoices = computed(() => this.entries()
    .filter(entry => entry.id !== this.selected()?.id).sort((a, b) => a.name.localeCompare(b.name)));
  readonly other = computed(() => this.compareChoices().find(entry => entry.id === this.otherId()) ?? null);
  readonly radarSeries = computed(() => [this.selected(), this.other()].filter(entry => entry !== null));

  readonly form = this.fb.group({
    name: ['', Validators.required],
    serving_g: [null as number | null, Validators.required],
    kcal_per_100g: [null as number | null],
    protein_per_100g: [null as number | null],
    carbs_per_100g: [null as number | null],
    fat_per_100g: [null as number | null],
    sodium_mg_per_100g: [null as number | null],
    notes: [''],
  });

  @ViewChild('detailHeading') detailHeading?: ElementRef<HTMLHeadingElement>;
  @ViewChild('foodName') foodName?: ElementRef<HTMLInputElement>;
  view: View = 'Periodic table';
  densityBubbles = true;
  loading = true;
  error = '';
  editing = false;
  editingId: number | null = null;
  busy = false;
  private original?: Food;

  ngOnInit() { void this.load(); }

  private async load() {
    try {
      this.foods.set(await this.api.listFoods());
      const lastPage = Math.max(0, Math.ceil(this.filtered().length / this.pageSize) - 1);
      this.pageIndex.update(index => Math.min(index, lastPage));
    } catch (error) {
      this.error = errorMessage(error);
    } finally {
      this.loading = false;
    }
  }

  select(id: number) {
    this.selectedId.set(id);
    if (this.otherId() === id) this.otherId.set(null);
    const breakpoint = this.view === 'Table' ? '(max-width: 1020px)' : '(max-width: 840px)';
    if (matchMedia(breakpoint).matches) {
      requestAnimationFrame(() => this.detailHeading?.nativeElement.focus());
    }
  }

  search(query: string) {
    this.query.set(query);
    this.pageIndex.set(0);
  }

  chooseSort(key: SortKey) {
    this.sort.set({ key, descending: key !== 'name' });
    this.pageIndex.set(0);
  }

  sortBy(key: SortKey) {
    const previous = this.sort();
    this.sort.set({ key, descending: previous.key === key ? !previous.descending : false });
    this.pageIndex.set(0);
  }

  turnPage(direction: number) { this.pageIndex.update(index => index + direction); }

  sortValue(entry: Entry, key: Exclude<SortKey, 'name'>) {
    const portion = entry.food.serving_g;
    switch (key) {
      case 'density': return entry.density;
      case 'protein': return reading(entry.values.protein_g);
      case 'sodium': return reading(entry.values.sodium_mg);
      case 'serving': return reading(portion);
      case 'kcalServing': return perServing(entry.values.kcal, portion);
      case 'proteinServing': return perServing(entry.values.protein_g, portion);
      case 'carbsServing': return perServing(entry.values.carbs_g, portion);
      case 'fatServing': return perServing(entry.values.fat_g, portion);
    }
  }

  private compare(a: Entry, b: Entry, key: SortKey, descending: boolean) {
    const alphabetically = a.name.localeCompare(b.name) || a.id - b.id;
    if (key === 'name') return descending ? -alphabetically : alphabetically;
    const left = this.sortValue(a, key);
    const right = this.sortValue(b, key);
    if (left === null || right === null) return Number(left === null) - Number(right === null) || alphabetically;
    return (descending ? right - left : left - right) || alphabetically;
  }

  private leader(key: 'density' | 'protein'): Entry | undefined {
    return this.entries().filter(entry => this.sortValue(entry, key) !== null)
      .sort((a, b) => this.compare(a, b, key, true))[0];
  }

  tileMetric(entry: Entry) {
    switch (this.sort().key) {
      case 'protein': return measure(entry.values.protein_g, 'g protein');
      case 'sodium': return measure(entry.values.sodium_mg, 'mg sodium');
      default: return measure(entry.density, 'kcal/g');
    }
  }

  color(entry: Entry) {
    if (this.colorMode() === 'macro') return entry.macroColor;
    const density = entry.density;
    const index = density === null ? 3 : density >= 5 ? 0 : density >= 3 ? 1 : 2;
    return densityKey[index].color;
  }

  edit(food?: Food) {
    this.editing = true;
    this.original = food;
    this.editingId = food?.id ?? null;
    this.form.reset();
    requestAnimationFrame(() => this.foodName?.nativeElement.focus());
    if (!food) return;
    // Older foods without a serving have a known 100 g reference portion.
    const grams = Number(food.serving_g ?? 100);
    this.form.patchValue({ name: food.name, notes: food.notes, serving_g: grams });
    for (const field of this.fields) {
      const value = food[field];
      this.form.controls[field].setValue(value == null ? null : Number((Number(value) * grams / 100).toFixed(8)));
    }
  }

  async save() {
    this.busy = true;
    this.error = '';
    try {
      const body = normalizeFood(this.form.getRawValue(), true);
      if (this.original) {
        for (const field of this.fields) {
          if (this.form.controls[field].pristine && Number(this.original.serving_g ?? 100) === body.serving_g) delete body[field];
        }
      }
      const food = this.editingId
        ? await this.api.patch<Food>('/foods/' + this.editingId, body)
        : await this.api.post<Food>('/foods', body);
      this.selectedId.set(food.id);
      if (this.otherId() === food.id) this.otherId.set(null);
      this.editing = false;
      await this.load();
    } catch (error) {
      this.error = errorMessage(error);
    } finally {
      this.busy = false;
    }
  }

  async deleteFood(food: Food) {
    if (!confirm('Archive ' + food.name + '? Saved trip nutrition will be preserved.')) return;
    this.busy = true;
    this.error = '';
    try {
      await this.api.delete('/foods/' + food.id);
      if (this.selectedId() === food.id) this.selectedId.set(null);
      if (this.otherId() === food.id) this.otherId.set(null);
      if (this.editingId === food.id) this.editing = false;
      await this.load();
    } catch (error) {
      this.error = errorMessage(error);
    } finally {
      this.busy = false;
    }
  }
}
