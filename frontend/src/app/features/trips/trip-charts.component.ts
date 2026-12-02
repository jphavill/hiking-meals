import { formatAmount } from '../../shared/utils/amount';
import { Component, computed, EventEmitter, input, Output, signal } from '@angular/core';
import Decimal from 'decimal.js';
import { FormsModule } from '@angular/forms';
import { Summary } from '../../core/models/models';
import { ChartComponent } from '../../shared/components/chart.component';

const tooltipNumber = new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 });

function tooltipAmount(value: unknown, unit: string): string {
  if (value == null || value === '' || !Number.isFinite(Number(value))) return 'Unknown';
  return `${tooltipNumber.format(Number(value))} ${unit}`;
}

const macroSeries = [
  { key: 'protein_g', name: 'Protein', kcalPerGram: 4 },
  { key: 'carbs_g', name: 'Carbs', kcalPerGram: 4 },
  { key: 'fat_g', name: 'Fat', kcalPerGram: 9 },
] as const;

@Component({selector:'app-trip-charts',standalone:true,imports:[ChartComponent,FormsModule],template:`<div class="grid"><section class="panel"><h2>Calories by meal</h2><app-chart label="Calories by meal" [option]="mealCalories()"/></section><section class="panel"><h2>Macros by {{macroBy()}}</h2><div class="row"><select aria-label="Macro grouping" [ngModel]="macroBy()" (ngModelChange)="macroBy.set($event)"><option value="meal">Meal</option><option value="day">Day</option></select><select aria-label="Macro units" [ngModel]="macroUnits()" (ngModelChange)="macroUnits.set($event)"><option value="g">Grams</option><option value="kcal">Calorie contribution</option></select></div><app-chart label="Macro contribution" [option]="macros()"/></section></div>
  <div class="grid"><section class="panel"><h2>Energy by day</h2><app-chart label="Calories by calendar day" [option]="dailyEnergy()"/></section><section class="panel"><h2>Food weight by day</h2><app-chart label="Food grams by calendar day" [option]="dailyWeight()"/></section></div>
  <div class="grid"><section class="panel"><h2>Food remaining after each day</h2><app-chart label="Remaining edible food weight" [option]="remaining()"/></section></div>
  <section class="panel"><h2>Calorie density</h2><p class="muted">Edible grams versus kcal/g. Click a point to select a food. Unknown density is omitted.</p><app-chart label="Food weight versus calorie density" [option]="scatter()" (selectPoint)="selectScatter($event)"/>@if(selected){<p>Selected: <strong>{{selected}}</strong></p>}</section>`})
export class TripChartsComponent {
  readonly summary = input.required<Summary>();
  readonly foodAnalytics = input<{ density_scatter: Record<string, unknown>[] }>({ density_scatter: [] });
  @Output() foodSelected = new EventEmitter<number>();
  readonly macroBy = signal<'meal' | 'day'>('meal');
  readonly macroUnits = signal<'g' | 'kcal'>('g');
  selected = '';

  // Keep option references stable so change detection does not reset active charts.
  readonly mealCalories = computed(() => {
    const meals = this.summary().by_meal;
    return {
      ...this.base(meals.map(meal => meal.meal_type), 'kcal'),
      series: [{
        type: 'bar', name: 'Labeled calories', data: meals.map(meal => meal.totals.kcal),
        itemStyle: { color: '#477659' },
      }],
    };
  });

  readonly dailyEnergy = computed(() => this.daily('kcal', 'kcal', 'Labeled calories'));
  readonly dailyWeight = computed(() => this.daily('edible_g', 'g', 'Edible food'));

  readonly macros = computed(() => {
    const summary = this.summary();
    const rows = this.macroBy() === 'meal'
      ? summary.by_meal.map(meal => ({ label: meal.meal_type, totals: meal.totals }))
      : summary.by_day.map(day => ({ label: `Day ${day.day_number}`, totals: day.totals }));
    const unit = this.macroUnits();

    return {
      ...this.base(rows.map(row => row.label), unit),
      series: macroSeries.map(({ key, name, kcalPerGram }) => ({
        name, type: 'bar', stack: 'macros',
        data: rows.map(({ totals }) => {
          const grams = totals[key];
          return grams === null || unit === 'g' ? grams : new Decimal(grams).times(kcalPerGram).toString();
        }),
      })),
    };
  });

  readonly remaining = computed(() => {
    const days = this.summary().by_day;
    return {
      ...this.base(days.map(day => `Day ${day.day_number}`), 'g'),
      series: [{
        type: 'line', name: 'Remaining edible food', data: days.map(day => day.remaining_food_g),
        areaStyle: { color: '#dce9ce' }, itemStyle: { color: '#477659' },
      }],
    };
  });

  private readonly points = computed(() => this.foodAnalytics().density_scatter.filter(row => row['kcal_per_g'] !== null));

  readonly scatter = computed(() => ({
    tooltip: {
      trigger: 'item', renderMode: 'richText', confine: true,
      formatter: ({ data }: { data: { name: string; value: number[] } }) =>
        `${data.name}\n${tooltipAmount(data.value[0], 'g')} · ${tooltipAmount(data.value[1], 'kcal/g')}`,
    },
    grid: { left: 65, right: 20, bottom: 50 },
    xAxis: { type: 'value', axisLabel: { formatter: formatAmountTick }, name: 'Food grams' },
    yAxis: { type: 'value', axisLabel: { formatter: formatAmountTick }, name: 'kcal / g' },
    series: [{
      type: 'scatter', symbolSize: 15, itemStyle: { color: '#548261' },
      data: this.points().map(row => ({
        name: row['name'], value: [Number(row['quantity_g']), Number(row['kcal_per_g'])],
      })),
    }],
  }));

  selectScatter(index: number) {
    const row = this.points()[index];
    if (row) {
      this.selected = String(row['name']);
      if (row['food_id']) this.foodSelected.emit(Number(row['food_id']));
    }
  }

  private daily(key: 'kcal' | 'edible_g', unit: string, name: string) {
    const days = this.summary().by_day;
    return {
      ...this.base(days.map(day => `Day ${day.day_number}`), unit),
      series: [{
        type: 'bar', name, data: days.map(day => day.totals[key]), itemStyle: { color: '#75915b' },
      }],
    };
  }

  private base(labels: string[], unit: string) {
    return {
      tooltip: { trigger: 'axis', confine: true, valueFormatter: (value: unknown) => tooltipAmount(value, unit) },
      legend: { bottom: 0 },
      grid: { left: 65, right: 20, top: 25, bottom: 65 },
      xAxis: { type: 'category', data: labels },
      yAxis: { type: 'value', axisLabel: { formatter: formatAmountTick }, name: unit },
    };
  }
}

function formatAmountTick(value: number): string {
  return formatAmount(value);
}
