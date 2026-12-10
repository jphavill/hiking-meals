import { Component, computed, input } from '@angular/core';
import { measure, nutrientAxes, NutritionSeries, reading, seriesColors } from '../utils/nutrition-view';

const center = { x: 180, y: 119 };
const radius = 80;

function point(fraction: number, index: number) {
  const angle = index * 2 * Math.PI / nutrientAxes.length;
  return { x: center.x + Math.sin(angle) * radius * fraction, y: center.y - Math.cos(angle) * radius * fraction };
}

const coordinates = ({ x, y }: typeof center) => x + ',' + y;

@Component({
  selector: 'app-nutrition-radar',
  standalone: true,
  template: `
    <figure>
      <svg viewBox="0 0 360 224" role="img" aria-label="Nutrient density radar per 100 grams">
        @for (ring of rings; track ring) {
          <polygon [attr.points]="ring" fill="none" stroke="#d5e1da"/>
        }
        @for (axis of axes; track axis.label) {
          <line x1="180" y1="119" [attr.x2]="axis.tip.x" [attr.y2]="axis.tip.y" stroke="#d5e1da"/>
          <text [attr.x]="axis.text.x" [attr.y]="axis.text.y" text-anchor="middle"
            dominant-baseline="middle">{{axis.label}}</text>
        }
        @for (profile of profiles(); track profile.id) {
          <g>
            <title>{{profile.name}} · {{profile.readings.join(' · ')}}</title>
            @if (profile.complete) {
              <polygon [attr.points]="profile.shape" [attr.fill]="profile.color" fill-opacity=".08"
                [attr.stroke]="profile.color" stroke-width="2" stroke-linejoin="round"/>
            } @else {
              @for (line of profile.lines; track $index) {
                <polyline [attr.points]="line" fill="none" [attr.stroke]="profile.color" stroke-width="2"/>
              }
            }
            @for (marker of profile.markers; track $index) {
              @if (marker) {
                <circle [attr.cx]="marker.x" [attr.cy]="marker.y" [attr.r]="marker.overflow ? 5 : 3"
                  [attr.fill]="marker.overflow ? 'white' : profile.color" [attr.stroke]="profile.color"
                  [attr.stroke-width]="marker.overflow ? 2.5 : 1"/>
              }
            }
          </g>
        }
      </svg>
      <figcaption>
        <ul class="chart-key" aria-label="Radar series">
          @for (profile of profiles(); track profile.id) {
            <li><span class="chart-swatch" [style.background]="profile.color"></span>{{profile.name}}
              @if (profile.missing.length) { <small> · Missing {{profile.missing.join(', ')}}</small> }
              @if (profile.overflow.length) { <small> · Beyond reference: {{profile.overflow.join(', ')}}</small> }
            </li>
          }
        </ul>
        <details>
          <summary>Radar reference scales</summary>
          <p>Outer ring per 100 g · 884 kcal, 100 g protein, 2,000 mg sodium, 100 g carbs and 100 g fat.
            Open dots mark values above the ring. Gaps mark unknown values. These are visual references. Area does not indicate health.</p>
        </details>
      </figcaption>
    </figure>
  `,
  styles: [`
    figure { margin: 0; }
    svg { display: block; width: 100%; max-width: 430px; margin: auto; overflow: visible; }
    svg text { font: 12px system-ui, sans-serif; fill: #425f53; }
    figcaption { font-size: .83rem; color: #466356; }
    details { margin-top: 9px; }
    summary { cursor: pointer; }
  `],
})
export class NutritionRadarComponent {
  readonly series = input.required<NutritionSeries[]>();
  readonly axes = nutrientAxes.map((axis, index) => ({ ...axis, tip: point(1, index), text: point(1.27, index) }));
  readonly rings = [.25, .5, .75, 1].map(fraction =>
    nutrientAxes.map((_, index) => coordinates(point(fraction, index))).join(' '));

  readonly profiles = computed(() => this.series().map((series, seriesIndex) => {
    const values = nutrientAxes.map(({ key }) => reading(series.values[key]));
    const markers = this.axes.map(({ reference }, index) => {
      const value = values[index];
      return value === null ? null : { ...point(Math.min(value / reference, 1), index), overflow: value > reference };
    });
    return {
      ...series,
      color: series.color ?? seriesColors[seriesIndex % seriesColors.length],
      markers,
      complete: markers.every(marker => marker !== null),
      shape: markers.filter(marker => marker !== null).map(coordinates).join(' '),
      lines: markers.flatMap((marker, index) => {
        const next = markers[(index + 1) % markers.length];
        return marker && next ? [coordinates(marker) + ' ' + coordinates(next)] : [];
      }),
      readings: this.axes.map(({ label, unit }, index) => label + ' ' + measure(values[index], unit, true)),
      missing: this.axes.flatMap(({ label }, index) => values[index] === null ? [label] : []),
      overflow: this.axes.flatMap(({ label, unit, reference }, index) =>
        (values[index] ?? 0) > reference ? [label + ' ' + measure(values[index], unit, true)] : []),
    };
  }));
}
