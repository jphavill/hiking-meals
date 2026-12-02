import { formatAmount } from '../../shared/utils/amount';
import { Component, computed, EventEmitter, input, Output } from '@angular/core';
import { Summary } from '../../core/models/models';
import { ChartComponent } from '../../shared/components/chart.component';

const tooltipNumber = new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 });

function tooltipAmount(value: unknown, unit: string): string {
  if (value == null || value === '' || !Number.isFinite(Number(value))) return 'Unknown';
  return `${tooltipNumber.format(Number(value))} ${unit}`;
}

const tripMacros = [
  { key: 'protein_g', name: 'Protein' },
  { key: 'carbs_g', name: 'Carbs' },
  { key: 'fat_g', name: 'Fat' },
] as const;

@Component({selector:'app-trip-charts',standalone:true,imports:[ChartComponent],template:`<div class="grid"><section class="panel"><h2>Calories by meal</h2><app-chart label="Calories by meal" [option]="mealCalories()"/></section><section class="panel"><h2>Trip macros by calories</h2>@if(macros(); as option){<app-chart label="Trip macro breakdown by calories" [option]="option"/>}@else{<p class="muted">No macro amounts to chart.</p>}</section></div>
  <section class="panel"><h2>Daily food plan</h2><app-chart label="Planned calories, food weight, and food remaining by day" [option]="dailyPlan()"/></section>
  <section class="panel"><h2>Calorie density</h2><p class="muted">Edible grams versus kcal/g. Click a point to select a food. Unknown density is omitted.</p><app-chart label="Food weight versus calorie density" [option]="scatter()" (selectPoint)="selectScatter($event)"/>@if(selected){<p>Selected: <strong>{{selected}}</strong></p>}</section>`})
export class TripChartsComponent {
  readonly summary = input.required<Summary>();
  readonly foodAnalytics = input<{ density_scatter: Record<string, unknown>[] }>({ density_scatter: [] });
  @Output() foodSelected = new EventEmitter<number>();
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

  readonly macros = computed(() => {
    const macros = this.summary().macros;
    const data = tripMacros.flatMap(({ key, name }) => {
      const calories = macros[key].kcal;
      return calories === null ? [] : [{ name, value: Number(calories) }];
    });
    if (!data.some(({ value }) => value > 0)) return null;

    return {
      tooltip: {
        trigger: 'item', confine: true,
        formatter: ({ name, value, percent }: { name: string; value: number; percent: number }) =>
          `${name}: ${tooltipAmount(value, 'kcal')} (${percent}% of known macro calories)`,
      },
      legend: { bottom: 0, selectedMode: false },
      series: [{
        type: 'pie', radius: '72%', center: ['50%', '45%'],
        label: { show: false }, data,
      }],
    };
  });

  readonly dailyPlan = computed(() => {
    const days = this.summary().by_day;
    const weightColor = '#477659';
    const energyColor = '#495e9a';
    const base = this.base(days.map(day => `Day ${day.day_number}`), 'g');

    return {
      ...base,
      legend: { left: 10, right: 10, bottom: 4 },
      grid: { left: 65, right: 65, top: 28, bottom: 76 },
      yAxis: [
        { ...base.yAxis, min: 0 },
        { ...base.yAxis, name: 'kcal', min: 0, splitLine: { show: false }, axisLabel: { formatter: formatAmountTick, color: energyColor }, nameTextStyle: { color: energyColor } },
      ],
      series: [
        {
          type: 'line', name: 'Food remaining', data: days.map(day => day.remaining_food_g),
          areaStyle: { color: '#e1ecd8', opacity: 0.65 }, itemStyle: { color: weightColor },
          symbolSize: 7, z: 2,
        },
        {
          type: 'bar', name: 'Daily food weight', data: days.map(day => day.totals.edible_g),
          itemStyle: { color: '#bb9558' }, barMaxWidth: 30, z: 3,
        },
        {
          type: 'line', name: 'Daily energy', data: days.map(day => day.totals.kcal), yAxisIndex: 1,
          itemStyle: { color: energyColor }, lineStyle: { type: 'dashed' }, symbolSize: 7,
          tooltip: { valueFormatter: (value: unknown) => tooltipAmount(value, 'kcal') }, z: 4,
        },
      ],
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
