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

@Component({selector:'app-trip-charts',standalone:true,imports:[ChartComponent],template:`<div class="grid"><section class="panel"><h2>Calories by meal</h2>@if(mealCalories(); as option){<app-chart label="Calories by meal" [option]="option"/>}@else{<p class="muted">No meal calories to chart.</p>}</section><section class="panel"><h2>Trip macros by calories</h2>@if(macros(); as option){<app-chart label="Trip macro breakdown by calories" [option]="option"/>}@else{<p class="muted">No macro amounts to chart.</p>}</section></div>
  <section class="panel"><h2>Food weight countdown</h2><p class="muted">{{dailyRation()}}</p><app-chart label="Planned food weight remaining from trip start through each day" [option]="foodCountdown()"/></section>
  <section class="panel"><h2>Calorie density</h2><p class="muted">Edible grams versus kcal/g. Click a point to select a food. Unknown density is omitted.</p><app-chart label="Food weight versus calorie density" [option]="scatter()" (selectPoint)="selectScatter($event)"/>@if(selected){<p>Selected: <strong>{{selected}}</strong></p>}</section>`})
export class TripChartsComponent {
  readonly summary = input.required<Summary>();
  readonly foodAnalytics = input<{ density_scatter: Record<string, unknown>[] }>({ density_scatter: [] });
  @Output() foodSelected = new EventEmitter<number>();
  selected = '';

  // Keep option references stable so change detection does not reset active charts.
  readonly mealCalories = computed(() => {
    const data = this.summary().by_meal.flatMap(({ meal_type, totals }) =>
      totals.kcal === null ? [] : [{
        name: meal_type.charAt(0).toUpperCase() + meal_type.slice(1),
        value: Number(totals.kcal),
      }],
    );
    return this.caloriePie(data, 'known meal calories');
  });

  readonly macros = computed(() => {
    const macros = this.summary().macros;
    const data = tripMacros.flatMap(({ key, name }) => {
      const calories = macros[key].kcal;
      return calories === null ? [] : [{ name, value: Number(calories) }];
    });
    return this.caloriePie(data, 'known macro calories');
  });

  readonly dailyRation = computed(() => {
    const { by_day, daily_average } = this.summary();
    const first = by_day[0]?.totals;
    const sameRation = first?.edible_g != null && first.kcal != null &&
      by_day.every(({ totals }) => totals.edible_g === first.edible_g && totals.kcal === first.kcal);
    const ration = sameRation ? first : daily_average;
    const weight = ration.edible_g === null ? 'unknown food weight' : tooltipAmount(ration.edible_g, 'g');
    const energy = ration.kcal === null ? 'unknown calories' : tooltipAmount(ration.kcal, 'kcal');
    return `${weight} and ${energy} per day${sameRation ? '' : ' on average'}`;
  });

  readonly foodCountdown = computed(() => {
    const { totals, by_day } = this.summary();
    const weightColor = '#477659';

    return {
      tooltip: {
        trigger: 'axis', confine: true,
        formatter: (points: { dataIndex: number }[]) => {
          const index = points[0]?.dataIndex;
          if (index === 0) return `Trip start<br>Food remaining: ${tooltipAmount(totals.edible_g, 'g')}`;
          const day = by_day[index - 1];
          if (!day) return '';
          return [
            `End of Day ${day.day_number}`,
            `Food remaining: ${tooltipAmount(day.remaining_food_g, 'g')}`,
            `Daily food: ${tooltipAmount(day.totals.edible_g, 'g')}`,
            `Daily energy: ${tooltipAmount(day.totals.kcal, 'kcal')}`,
          ].join('<br>');
        },
      },
      grid: { left: 65, right: 28, top: 28, bottom: 40 },
      xAxis: { type: 'category', boundaryGap: false, data: ['Start', ...by_day.map(day => `Day ${day.day_number}`)] },
      yAxis: { type: 'value', min: 0, name: 'g', axisLabel: { formatter: formatAmountTick } },
      series: [{
        type: 'line', step: 'end', name: 'Food remaining',
        data: [totals.edible_g, ...by_day.map(day => day.remaining_food_g)],
        areaStyle: { color: '#e1ecd8', opacity: 0.65 }, itemStyle: { color: weightColor },
        symbolSize: 7,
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

  private caloriePie(data: { name: string; value: number }[], shareLabel: string) {
    if (!data.some(({ value }) => value > 0)) return null;

    return {
      tooltip: {
        trigger: 'item', renderMode: 'richText', confine: true,
        formatter: ({ name, value, percent }: { name: string; value: number; percent: number }) =>
          `${name}: ${tooltipAmount(value, 'kcal')}\n${percent}% of ${shareLabel}`,
      },
      legend: { bottom: 0, selectedMode: false },
      series: [{
        type: 'pie', radius: '72%', center: ['50%', '45%'],
        label: { show: false }, data,
      }],
    };
  }
}

function formatAmountTick(value: number): string {
  return formatAmount(value);
}
