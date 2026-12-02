import { Component, Input } from '@angular/core';
import { AmountPipe } from '../utils/amount';
import { Metrics } from '../../core/models/models';

const energyMetrics = [
  { key: 'kcal', label: 'Energy', unit: 'kcal' },
  { key: 'edible_g', label: 'Edible food', unit: 'g' },
  { key: 'kcal_per_g', label: 'Calorie density', unit: 'kcal/g' },
] as const;

const macroMetrics = [
  { key: 'protein_g', label: 'Protein', unit: 'g' },
  { key: 'carbs_g', label: 'Carbs', unit: 'g' },
  { key: 'fat_g', label: 'Fat', unit: 'g' },
] as const;

@Component({
  selector: 'app-metrics',
  standalone: true,
  imports: [AmountPipe],
  template: `
    @if (values; as totals) {
      @if (grouped) {
        <div class="metric-groups">
          @for (group of groups; track group.label) {
            <dl class="stat metric-group" [attr.aria-label]="group.label">
              @for (metric of group.metrics; track metric.key) {
                <div>
                  <dt class="muted">{{ metric.key === 'edible_g' ? 'Weight' : metric.label }}</dt>
                  <dd>
                    <strong>{{ totals[metric.key] | amount }}</strong>
                    @if (totals[metric.key] !== null) {
                      <span class="muted">{{ metric.unit }}</span>
                    }
                  </dd>
                </div>
              }
            </dl>
          }
        </div>
      } @else {
        <div class="stats">
          @for (metric of cards; track metric.key) {
            <div class="stat">
              <span class="muted">{{ metric.label }}</span>
              <strong>{{ totals[metric.key] | amount }}</strong>
              <span class="muted">{{ metric.unit === 'g' ? 'grams' : metric.unit === 'kcal/g' ? 'kcal / g' : metric.unit }}</span>
            </div>
          }
        </div>
      }
    }
  `,
  styles: [`
    .metric-groups {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 28rem), 1fr));
      gap: 12px;
      margin: 20px 0;
    }
    .metric-group {
      display: grid;
      grid-auto-flow: column;
      grid-auto-columns: minmax(0, 1fr);
      gap: 8px 12px;
      margin: 0;
      padding: 12px 16px;
    }
    .metric-group dd { margin: 0; }
    .metric-group strong { display: inline; font-size: 1.28rem; margin-inline-end: 0.25em; }
    .metric-group dd span { white-space: nowrap; font-size: 0.88rem; }
    @media (max-width: 480px) {
      .metric-group {
        grid-auto-flow: row;
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }
  `],
})
export class MetricsComponent {
  @Input() values: Metrics | null = null;
  @Input() grouped = false;

  readonly cards = [...energyMetrics, ...macroMetrics];
  readonly groups = [
    { label: 'Energy and weight', metrics: energyMetrics },
    { label: 'Macronutrients and sodium', metrics: [...macroMetrics, { key: 'sodium_mg', label: 'Sodium', unit: 'mg' }] },
  ] as const;
}
