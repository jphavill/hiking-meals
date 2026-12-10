import { Component, computed, input } from '@angular/core';
import { Numeric } from '../../core/models/models';
import { draftTotals } from '../utils/editor';
import { measure, ratio, reading, weightMetrics } from '../utils/nutrition-view';
import { MacroMapComponent } from './macro-map.component';

export interface DayTargets {
  kcal?: Numeric;
  protein_g?: Numeric;
  carbs_g?: Numeric;
  fat_g?: Numeric;
}

const nutrients = [
  { key: 'kcal', label: 'Calories', unit: 'kcal' },
  { key: 'protein_g', label: 'Protein', unit: 'g' },
  { key: 'carbs_g', label: 'Carbs', unit: 'g' },
  { key: 'fat_g', label: 'Fat', unit: 'g' },
] as const;

@Component({
  selector: 'app-live-nutrition',
  standalone: true,
  imports: [MacroMapComponent],
  template: `
    <details class="panel live-nutrition" open>
      <summary>Live nutrition</summary>
      @let weight = weights();
      <div class="live-weight">
        <span>Packed food</span><strong>{{measure(weight.packed, 'g')}}</strong>
        <span class="muted">{{measure(weight.edible, 'g')}} edible ·
          @if (totals().missingPackaging) {
            {{measure(totals().knownPackaging, 'g')}} recorded packaging · {{totals().missingPackaging}} unknown
          } @else {
            {{measure(weight.packaging, 'g')}} packaging
          }
        </span>
      </div>
      <dl>
        @for (metric of progress(); track metric.key) {
          <div class="target-row">
            <dt>{{metric.label}}</dt>
            <dd>
              {{measure(metric.actual, metric.unit)}}
              @if (metric.target !== null) { / {{measure(metric.target, metric.unit)}} }
            </dd>
          </div>
          @if (metric.fraction !== null) {
            <progress [value]="metric.fraction" max="1" [attr.aria-label]="metric.label + ' target progress'"></progress>
          }
        }
      </dl>
      <app-macro-map [series]="series()" [showMethod]="false"/>
    </details>
  `,
  styles: [`
    .live-nutrition { padding: 15px; margin: 0; }
    summary { cursor: pointer; font-size: 1.12rem; font-weight: 700; }
    .live-weight { display: grid; margin-top: 12px; }
    .live-weight strong { font-size: 1.35rem; }
    dl { margin: 12px 0 6px; }
    .target-row { display: flex; justify-content: space-between; gap: 8px; margin-top: 7px; }
    dd { margin: 0; text-align: end; font-weight: 600; }
    progress { accent-color: #2a6047; display: block; height: 8px; width: 100%; }
  `],
})
export class LiveNutritionComponent {
  readonly totals = input.required<ReturnType<typeof draftTotals>>();
  readonly targets = input<DayTargets>({});
  readonly weights = computed(() => weightMetrics(this.totals()));
  readonly measure = measure;
  readonly progress = computed(() => nutrients.map(metric => {
    const actual = this.totals()[metric.key];
    const target = reading(this.targets()[metric.key]);
    const fraction = ratio(actual, target);
    return { ...metric, actual, target, fraction: fraction === null ? null : Math.min(fraction, 1) };
  }));
  readonly series = computed(() => this.totals().edible_g > 0 ? [{
    id: 'day', name: 'Day', values: this.totals(), density: this.weights().edibleDensity,
  }] : []);
}
