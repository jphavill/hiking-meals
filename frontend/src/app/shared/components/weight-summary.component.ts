import { Component, computed, input } from '@angular/core';
import { Metrics } from '../../core/models/models';
import { measure, weightMetrics } from '../utils/nutrition-view';

@Component({
  selector: 'app-weight-summary',
  standalone: true,
  template: `
    @let weight = weights();
    <div class="stats weight-summary">
      @if (packing()) {
        <div class="stat"><span>Edible food</span><strong>{{measure(weight.edible, 'g')}}</strong></div>
        <div class="stat"><span>Packaging</span><strong>{{measure(weight.packaging, 'g')}}</strong></div>
        <div class="stat"><span>Packed food</span><strong>{{measure(weight.packed, 'g')}}</strong></div>
      } @else {
        <div class="stat"><span>Calories</span><strong>{{measure(values().kcal, 'kcal')}}</strong></div>
        <div class="stat"><span>Packed food</span><strong>{{measure(weight.packed, 'g')}}</strong>
          <p class="muted">{{measure(weight.edible, 'g')}} edible</p></div>
        <div class="stat"><span>Packed calorie density</span><strong>{{measure(weight.packedDensity, 'kcal/g')}}</strong></div>
        <div class="stat"><span>Packaging overhead</span><strong>{{measure(weight.overhead, '%')}}</strong>
          <p class="muted">{{measure(weight.packaging, 'g')}} packaging</p></div>
      }
    </div>
    @if (weight.packaging === null) { <p class="muted">Packaging coverage is incomplete. Packed weight and packed density are unknown.</p> }
  `,
})
export class WeightSummaryComponent {
  readonly values = input.required<Metrics>();
  readonly packing = input(false);
  readonly weights = computed(() => weightMetrics(this.values()));
  readonly measure = measure;
}
