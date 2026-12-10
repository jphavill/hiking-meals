import { Component, computed, input, output, signal } from '@angular/core';
import { macros, macroShares, MacroShares, measure, NutritionSeries, seriesColors } from '../utils/nutrition-view';

const vertices = [{ x: 180, y: 34 }, { x: 42, y: 243 }, { x: 318, y: 243 }];

function position(shares: MacroShares) {
  return vertices.reduce((point, vertex, index) => ({
    x: point.x + vertex.x * shares[index],
    y: point.y + vertex.y * shares[index],
  }), { x: 0, y: 0 });
}

function gridLine(axis: number, fraction: number) {
  const left = vertices.map((_, index) => index === axis ? fraction : index === (axis + 1) % 3 ? 1 - fraction : 0);
  const right = vertices.map((_, index) => index === axis ? fraction : index === (axis + 2) % 3 ? 1 - fraction : 0);
  const start = position(left as MacroShares);
  const end = position(right as MacroShares);
  return 'M' + start.x + ' ' + start.y + 'L' + end.x + ' ' + end.y;
}

@Component({
  selector: 'app-macro-map',
  standalone: true,
  template: `
    <figure>
      <svg viewBox="0 0 360 270" [attr.role]="interactive() || inspectable() ? 'group' : 'img'" aria-label="Macronutrient energy map">
        <polygon points="180,34 42,243 318,243" fill="#f4f8f4" stroke="#9bb4a7"/>
        @for (line of grid; track line) { <path [attr.d]="line" stroke="#d9e5dd" fill="none"/> }
        <text x="180" y="18" text-anchor="middle">Protein</text>
        <text x="42" y="263">Fat</text>
        <text x="318" y="263" text-anchor="end">Carbs</text>
        @if (combinedPoint(); as joint) {
          @for (point of points(); track point.id) {
            <line [attr.x1]="point.x" [attr.y1]="point.y" [attr.x2]="joint.x" [attr.y2]="joint.y"
              stroke="#91a99b" stroke-dasharray="3 4"/>
          }
        }
        @for (point of renderedPoints(); track point.id) {
          <g [attr.transform]="'translate(' + point.x + ' ' + point.y + ')'"
            [attr.tabindex]="interactive() || inspectable() ? 0 : null"
            [attr.role]="interactive() ? 'button' : 'img'"
            [attr.aria-label]="point.description"
            [attr.aria-pressed]="interactive() ? selected() === point.id : null"
            [class.active]="selected() === point.id || inspected() === point.id"
            [class.pickable]="interactive()"
            (click)="pick(point.id)" (keydown.enter)="pick(point.id)" (keydown.space)="$event.preventDefault(); pick(point.id)"
            (pointerenter)="hovered.set(point.id)" (pointerleave)="hovered.set(null)"
            (focus)="focused.set(point.id)" (blur)="focused.set(null)">
            <title>{{point.description}}</title>
            <circle class="point-hit" [attr.r]="point.radius + 3" fill="transparent" stroke="transparent"/>
            <circle [attr.r]="point.radius" [attr.fill]="point.hollow ? 'white' : point.color"
              [attr.stroke]="point.hollow ? point.color : 'white'" [attr.stroke-width]="point.hollow ? 2 : 1.5"
              pointer-events="none"/>
          </g>
        }
      </svg>
      <figcaption>
        @if (interactive() || inspectable()) {
          <div class="point-reading" [attr.aria-live]="interactive() ? 'polite' : null">
            {{detail()?.description ?? (renderedPoints().length ? 'Hover or focus a point to see its values.' : 'No entries can be plotted.')}}
          </div>
        } @else if (renderedPoints().length === 1) {
          <div class="point-reading">{{renderedPoints()[0].description}}</div>
        } @else if (!renderedPoints().length) {
          <div class="point-reading">No entries can be plotted.</div>
        }
        @if (omitted()) {
          <p>{{omitted()}} {{omitted() === 1 ? 'entry omitted' : 'entries omitted'}} due to missing macros or zero macro energy.</p>
        }
        @if (showMethod()) {
          <p>Shares use 4 kcal/g for protein and carbs and 9 kcal/g for fat. Label calories can differ because of rounding and fibre.</p>
        }
      </figcaption>
    </figure>
  `,
  styles: [`
    figure { margin: 0; }
    svg { display: block; width: 100%; max-width: 540px; margin: auto; overflow: visible; }
    svg text { font: 12px system-ui, sans-serif; fill: #425f53; }
    svg g:focus { outline: none; }
    svg g:focus-visible .point-hit, svg g.active .point-hit { stroke: #233f32; stroke-width: 1.7; }
    .pickable { cursor: pointer; }
    figcaption { color: #466356; font-size: .83rem; }
    .point-reading { min-height: 2.5em; font-weight: 600; margin-top: 8px; }
    p { margin: 7px 0 0; }
  `],
})
export class MacroMapComponent {
  readonly series = input.required<NutritionSeries[]>();
  readonly combined = input<NutritionSeries | null>(null);
  readonly selected = input<number | string | null>(null);
  readonly interactive = input(false);
  readonly inspectable = input(false);
  readonly sizeByDensity = input(false);
  readonly showMethod = input(true);
  readonly selectedPoint = output<number | string>();
  readonly hovered = signal<number | string | null>(null);
  readonly focused = signal<number | string | null>(null);
  readonly inspected = computed(() => this.focused() ?? this.hovered());
  readonly grid = vertices.flatMap((_, axis) => [.2, .4, .6, .8].map(fraction => gridLine(axis, fraction)));
  private readonly scale = computed(() =>
    this.series().reduce((maximum, entry) => Math.max(maximum, entry.density ?? 0), 8.84));

  readonly points = computed(() => this.series().flatMap((entry, index) => {
    const point = this.createPoint(entry, index);
    return point ? [point] : [];
  }));

  readonly combinedPoint = computed(() => {
    const combined = this.combined();
    return combined ? this.createPoint(combined, 0, true) : null;
  });

  readonly omitted = computed(() => this.series().length - this.points().length
    + (this.combined() && !this.combinedPoint() ? 1 : 0));

  readonly renderedPoints = computed(() => {
    const points = this.points();
    const combined = this.combinedPoint();
    if (combined) return [...points, combined];
    const selected = points.find(point => point.id === this.selected());
    return selected ? [...points.filter(point => point !== selected), selected] : points;
  });

  readonly detail = computed(() => this.renderedPoints().find(point => point.id === (this.inspected() ?? this.selected()))
    ?? this.combinedPoint());

  pick(id: number | string) {
    if (this.interactive()) this.selectedPoint.emit(id);
  }

  private createPoint(entry: NutritionSeries, index: number, combined = false) {
    const shares = macroShares(entry.values);
    if (!shares) return null;
    const density = entry.density;
    const hollow = this.sizeByDensity() && (density == null || density === 0);
    const radius = combined ? 10 : this.sizeByDensity() && density ? Math.sqrt(density / this.scale()) * 12 : 6;
    const breakdown = macros.map(({ label }, index) => label + ' ' + measure(shares[index] * 100, '%'));
    const description = [entry.name, ...breakdown, 'Density ' + measure(density, 'kcal/g')].join(' · ');
    return { ...entry, ...position(shares), radius, hollow, description, color: entry.color ?? seriesColors[index % seriesColors.length] };
  }
}
