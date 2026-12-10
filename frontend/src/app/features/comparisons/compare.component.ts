import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService, errorMessage } from '../../core/services/api.service';
import { Metrics, Numeric, Trip } from '../../core/models/models';
import { ChartComponent } from '../../shared/components/chart.component';
import { MacroMapComponent } from '../../shared/components/macro-map.component';
import { NutritionRadarComponent } from '../../shared/components/nutrition-radar.component';
import { formatAmount } from '../../shared/utils/amount';
import { densityNutrition, measure, NutritionSeries, seriesColors, weightMetrics } from '../../shared/utils/nutrition-view';

export interface Comparison {
  normalization: string;
  trips: { trip_id: number; name: string; metrics: Metrics | null; by_meal: { meal_type: string; totals: Metrics }[] }[];
}

export function canCompare(ids: Set<number>) { return ids.size >= 2 && ids.size <= 20; }

const rows: { label: string; value: (metrics: Metrics) => Numeric }[] = [
  { label: 'Energy (kcal)', value: metrics => metrics.kcal },
  { label: 'Edible weight (g)', value: metrics => metrics.edible_g },
  { label: 'Packaging (g)', value: metrics => metrics.packaging_g },
  { label: 'Packed food (g)', value: metrics => weightMetrics(metrics).packed },
  { label: 'Packaging overhead (%)', value: metrics => weightMetrics(metrics).overhead },
  { label: 'Edible density (kcal/g)', value: metrics => metrics.kcal_per_g },
  { label: 'Packed density (kcal/g)', value: metrics => weightMetrics(metrics).packedDensity },
  { label: 'Protein (g)', value: metrics => metrics.protein_g },
  { label: 'Carbs (g)', value: metrics => metrics.carbs_g },
  { label: 'Fat (g)', value: metrics => metrics.fat_g },
  { label: 'Sodium (mg)', value: metrics => metrics.sodium_mg },
];

@Component({
  standalone: true,
  imports: [FormsModule, ChartComponent, MacroMapComponent, NutritionRadarComponent],
  templateUrl: './compare.component.html',
  styles: [`
    .radar-controls { display: flex; gap: 5px 12px; flex-wrap: wrap; margin: 0 0 10px; }
    .radar-controls label { display: inline-flex; flex-direction: row; align-items: center; }
    .weight-bars { display: grid; gap: 10px; margin: 12px 0; }
    .weight-legend { display: flex; align-items: center; gap: 6px; }
    .solid, .hatched { display: inline-block; }
    .weight-legend .solid, .weight-legend .hatched { width: 12px; height: 10px; }
    .solid { background: var(--series-color, #366d56); }
    .hatched { background: repeating-linear-gradient(135deg, var(--series-color, #366d56) 0 2px, white 2px 4px); }
    .weight-label { display: flex; align-items: baseline; justify-content: space-between; gap: 6px 12px; flex-wrap: wrap; }
    .weight-label .muted { font-variant-numeric: tabular-nums; }
    .exact-table th, .exact-table td { min-width: 7rem; }
    .exact-table tbody th { background: #f3f6ef; text-transform: none; }
    .compare-charts { margin: 16px 0; }
  `],
})
export class CompareComponent implements OnInit {
  private readonly api = inject(ApiService);
  private request = 0;
  trips: Trip[] = [];
  selected = new Set<number>();
  normalization = 'total_trip';
  readonly result = signal<Comparison | undefined>(undefined);
  readonly radarIds = signal<number[]>([]);
  error = '';
  busy = false;
  readonly rows = rows;
  readonly measure = measure;

  readonly entries = computed(() => this.result()?.trips.map((trip, index) => ({
    ...trip, color: seriesColors[index], weight: weightMetrics(trip.metrics),
  })) ?? []);

  readonly macroSeries = computed<NutritionSeries[]>(() => this.entries().map(trip => ({
    id: trip.trip_id, name: trip.name, values: trip.metrics ?? {}, density: trip.weight.edibleDensity, color: trip.color,
  })));
  readonly radarSeries = computed<NutritionSeries[]>(() => this.entries().flatMap(trip =>
    trip.metrics && this.radarIds().includes(trip.trip_id)
      ? [{ id: trip.trip_id, name: trip.name, values: densityNutrition(trip.metrics, trip.metrics.edible_g), color: trip.color }]
      : []));
  readonly largestWeight = computed(() => Math.max(1, ...this.entries().map(trip => trip.weight.packed ?? trip.weight.edible ?? 0)));

  readonly energyChart = computed(() => ({
    tooltip: { trigger: 'axis', renderMode: 'richText', confine: true, valueFormatter: formatChartValue },
    grid: { left: 58, right: 22, top: 32, bottom: 58, containLabel: true },
    xAxis: this.tripAxis(),
    yAxis: { type: 'value', axisLabel: { formatter: formatChartValue }, name: 'kcal' },
    series: [{ type: 'bar', data: this.entries().map(trip => ({
      value: trip.metrics?.kcal ?? null, itemStyle: { color: trip.color },
    })) }],
  }));

  readonly mealChart = computed(() => {
    const kinds = [...new Set(this.entries().flatMap(trip => trip.by_meal.map(meal => meal.meal_type)))];
    return {
      tooltip: { trigger: 'axis', renderMode: 'richText', confine: true, valueFormatter: formatChartValue },
      legend: { bottom: 0, type: 'scroll' },
      grid: { left: 58, right: 22, top: 34, bottom: 80, containLabel: true },
      xAxis: this.tripAxis(),
      yAxis: { type: 'value', axisLabel: { formatter: formatChartValue }, name: 'kcal' },
      series: kinds.map(kind => ({
        name: kind, type: 'bar', stack: 'meals', data: this.entries().map(trip =>
          trip.by_meal.find(meal => meal.meal_type === kind)?.totals.kcal ?? null),
      })),
    };
  });

  private tripAxis() {
    return {
      type: 'category', data: this.entries().map(trip => trip.name),
      axisLabel: { width: 90, overflow: 'truncate', rotate: this.entries().length > 4 ? 30 : 0 },
    };
  }

  ngOnInit() {
    void this.api.get<Trip[]>('/trips').then(trips => this.trips = trips).catch(error => this.error = errorMessage(error));
  }

  toggle(id: number) {
    if (this.selected.has(id)) this.selected.delete(id);
    else if (this.selected.size < 20) this.selected.add(id);
    this.changeNormalization();
  }

  changeNormalization() {
    this.result.set(undefined);
    this.request++;
  }

  toggleRadar(id: number) {
    this.radarIds.update(ids => ids.includes(id) ? ids.filter(selected => selected !== id) : ids.length < 4 ? [...ids, id] : ids);
  }

  valid() { return canCompare(this.selected); }

  async compare() {
    if (!this.valid()) return;
    const token = ++this.request;
    this.busy = true;
    this.error = '';
    try {
      const result = await this.api.post<Comparison>('/analytics/compare', {
        trip_ids: [...this.selected], normalization: this.normalization,
      });
      if (token === this.request) {
        const available = result.trips.filter(trip => trip.metrics).map(trip => trip.trip_id);
        const retained = this.radarIds().filter(id => available.includes(id));
        this.radarIds.set(retained.length ? retained : available.slice(0, 4));
        this.result.set(result);
      }
    } catch (error) {
      if (token === this.request) this.error = errorMessage(error);
    } finally {
      this.busy = false;
    }
  }
}

function formatChartValue(value: unknown) { return formatAmount(value); }
