import { Component, computed, input } from '@angular/core';
import { macros, macroShares, measure, Nutrition } from '../utils/nutrition-view';

@Component({
  selector: 'app-macro-bar',
  standalone: true,
  template: `
    @if (shares(); as values) {
      <div class="composition-track" [class.compact]="compact()" role="img" [attr.aria-label]="description()">
        @for (macro of macros; track macro.key; let index = $index) {
          <span [style.width.%]="values[index] * 100" [style.background]="macro.color"></span>
        }
      </div>
      @if (!compact()) {
        <ul class="chart-key" aria-label="Macro energy shares">
          @for (macro of macros; track macro.key; let index = $index) {
            <li><span class="chart-swatch" [style.background]="macro.color"></span>{{macro.label}} {{ measure(values[index] * 100, '%') }}</li>
          }
        </ul>
      }
    } @else if (compact()) {
      <div class="composition-track compact" role="img" aria-label="Macro energy shares unavailable"></div>
    } @else {
      <p class="muted">Macro energy shares are unavailable.</p>
    }
  `,
})
export class MacroBarComponent {
  readonly values = input.required<Nutrition>();
  readonly compact = input(false);
  readonly macros = macros;
  readonly measure = measure;
  readonly shares = computed(() => macroShares(this.values()));
  readonly description = computed(() => 'Macro energy shares · ' + macros.map(({ label }, index) =>
    label + ' ' + measure((this.shares()?.[index] ?? 0) * 100, '%')).join(' · '));
}
