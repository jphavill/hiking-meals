import { Component, computed, input } from '@angular/core';
import { Summary } from '../../core/models/models';
import { ChartComponent } from '../../shared/components/chart.component';
import { MacroBarComponent } from '../../shared/components/macro-bar.component';
import { MacroMapComponent } from '../../shared/components/macro-map.component';
import { NutritionRadarComponent } from '../../shared/components/nutrition-radar.component';
import { WeightSummaryComponent } from '../../shared/components/weight-summary.component';
import { formatAmount } from '../../shared/utils/amount';
import {
  densityNutrition, edibleColor, measure, nutrientAxes, NutritionSeries, packagingColor, ratio, reading, weightMetrics,
} from '../../shared/utils/nutrition-view';

export type OverviewScope = 'totals' | 'daily_average' | 'representative_day';

@Component({
  selector: 'app-trip-charts',
  standalone: true,
  imports: [ChartComponent, MacroBarComponent, MacroMapComponent, NutritionRadarComponent, WeightSummaryComponent],
  templateUrl: './trip-charts.component.html',
  styles: [`
    .trip-readings { display: flex; gap: 12px 26px; flex-wrap: wrap; margin: 16px 0 0; }
    .trip-readings dt { color: #536c60; }
    .trip-readings dd { margin: 0; font-weight: 650; font-variant-numeric: tabular-nums; }
    details summary { cursor: pointer; color: #466356; }
    details table { margin-top: 10px; }
  `],
})
export class TripChartsComponent {
  readonly summary = input.required<Summary>();
  readonly scope = input<OverviewScope>('totals');
  readonly foodAnalytics = input<{ density_scatter: Record<string, unknown>[] }>({ density_scatter: [] });
  selected = '';

  readonly measure = measure;
  readonly edibleColor = edibleColor;
  readonly packagingColor = packagingColor;
  readonly nutrients = nutrientAxes;

  readonly scoped = computed(() => {
    const summary = this.summary();
    const scope = this.scope();
    return scope === 'representative_day' ? summary.representative_day?.totals ?? null : summary[scope];
  });
  readonly weights = computed(() => weightMetrics(this.scoped()));
  readonly radar = computed<NutritionSeries[]>(() => {
    const values = this.scoped();
    const name = this.scope() === 'representative_day' ? this.summary().representative_day?.name : null;
    return values ? [{ id: 'scope', name: name ?? 'Selected scope', values: densityNutrition(values, values.edible_g) }] : [];
  });
  readonly composition = computed<NutritionSeries[]>(() => {
    const values = this.scoped();
    return values ? [{ id: 'scope', name: 'Menu', values, density: this.weights().edibleDensity }] : [];
  });

  private readonly scopedMeals = computed(() => {
    const summary = this.summary();
    const scope = this.scope();
    if (scope === 'representative_day') return summary.representative_day?.by_meal ?? [];
    return summary.by_meal.map(meal => ({ ...meal, name: meal.meal_type }));
  });

  readonly packagingRank = computed(() => {
    const factor = this.scope() === 'daily_average' ? this.summary().calendar_days : 1;
    return this.scopedMeals().map(meal => {
      const weight = weightMetrics(meal.totals);
      return { name: meal.name, packaging: ratio(weight.packaging, factor), overhead: weight.overhead };
    }).filter(meal => meal.packaging === null || meal.packaging > 0)
      .sort((a, b) => (b.overhead ?? -1) - (a.overhead ?? -1));
  });

  readonly mealCalories = computed(() => {
    const factor = this.scope() === 'daily_average' ? this.summary().calendar_days : 1;
    const meals = this.scopedMeals().flatMap(meal => {
      const value = ratio(meal.totals.kcal, factor);
      return value === null ? [] : [{ name: meal.name.charAt(0).toUpperCase() + meal.name.slice(1), value }];
    });
    if (!meals.some(meal => meal.value > 0)) return null;
    return {
      tooltip: {
        trigger: 'item', renderMode: 'richText', confine: true,
        formatter: ({ name, value, percent }: { name: string; value: number; percent: number }) =>
          name + '\n' + measure(value, 'kcal', true) + ' · ' + percent + '% of known meal calories',
      },
      legend: { type: 'scroll', bottom: 0, selectedMode: false },
      series: [{ type: 'pie', radius: '72%', center: ['50%', '45%'], label: { show: false }, data: meals }],
    };
  });

  readonly countdownRows = computed(() => {
    const { totals, by_day } = this.summary();
    const packaging = reading(totals.packaging_g);
    const rows = [
      { label: 'Start', edible: totals.edible_g, energy: null },
      ...by_day.map(day => ({ label: 'Day ' + day.day_number, edible: day.remaining_food_g, energy: day.totals.kcal })),
    ];
    return rows.map(row => ({
      ...row, ...weightMetrics({ edible_g: row.edible, packaging_g: packaging }),
    }));
  });

  readonly foodCountdown = computed(() => {
    const rows = this.countdownRows();
    const series = [
      { name: 'Packaging carried', color: packagingColor, values: rows.map(row => row.packaging) },
      { name: 'Edible food remaining', color: edibleColor, values: rows.map(row => row.edible) },
    ];
    return {
      legend: { bottom: 0, selectedMode: false },
      tooltip: {
        trigger: 'axis', renderMode: 'richText', confine: true,
        formatter: (points: { dataIndex: number }[]) => {
          const index = points[0]?.dataIndex;
          const row = index === undefined ? undefined : rows[index];
          if (!row) return '';
          return [
            index === 0 ? 'Trip start' : 'End of ' + row.label,
            'Edible food remaining · ' + measure(row.edible, 'g', true),
            'Packaging carried · ' + measure(row.packaging, 'g', true),
            'Total carried food weight · ' + measure(row.packed, 'g', true),
            ...(index === 0 ? [] : ['Daily energy · ' + measure(row.energy, 'kcal', true)]),
          ].join('\n');
        },
      },
      grid: { left: 48, right: 23, top: 25, bottom: 63 },
      xAxis: { type: 'category', boundaryGap: false, data: rows.map(row => row.label) },
      yAxis: { type: 'value', min: 0, name: 'g', axisLabel: { formatter: formatAmountTick } },
      series: series.filter(entry => entry.values.some(value => value !== null)).map(({ name, color, values }) => ({
        name, type: 'line', step: 'end', stack: 'carry', data: values,
        itemStyle: { color }, lineStyle: { color }, areaStyle: { color, opacity: .55 },
        symbolSize: 5,
      })),
    };
  });

  private readonly points = computed(() => this.foodAnalytics().density_scatter.filter(row => row['kcal_per_g'] != null));
  readonly hasFoodPoints = computed(() => this.points().length > 0);
  readonly scatter = computed(() => ({
    tooltip: {
      trigger: 'item', renderMode: 'richText', confine: true,
      formatter: ({ data }: { data: { name: string; value: number[] } }) =>
        data.name + '\n' + measure(data.value[0], 'g', true) + ' · ' + measure(data.value[1], 'kcal/g', true),
    },
    grid: { left: 55, right: 36, bottom: 50 },
    xAxis: { type: 'value', axisLabel: { formatter: formatAmountTick }, name: 'Edible grams', nameLocation: 'middle', nameGap: 28 },
    yAxis: { type: 'value', axisLabel: { formatter: formatAmountTick }, name: 'kcal/g' },
    series: [{
      type: 'scatter', symbolSize: 13, itemStyle: { color: edibleColor },
      data: this.points().map(row => ({
        name: row['name'], value: [Number(row['quantity_g']), Number(row['kcal_per_g'])],
      })),
    }],
  }));

  selectScatter(index: number) {
    const row = this.points()[index];
    if (row) this.selected = String(row['name']);
  }
}

function formatAmountTick(value: number): string {
  return formatAmount(value);
}
