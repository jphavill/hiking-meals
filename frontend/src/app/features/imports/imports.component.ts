import { AmountInput } from '../../shared/utils/amount-input';
import { AmountPipe } from '../../shared/utils/amount';
import { Component, inject, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import Decimal from 'decimal.js';
import { ApiService, errorMessage } from '../../core/services/api.service';
import { Food, Numeric, Page } from '../../core/models/models';

type Section = 'full_trip' | 'representative_day';
type ImportTotals = { kcal: Numeric; grams: Numeric; kcalPerGram: Numeric };
type ReconciledTotals = Record<Section, { kcal: Numeric; edible_g: Numeric; kcal_per_g: Numeric }>;

export interface ImportRow {
  source: string;
  section: Section;
  meal_type: string;
  name: string;
  quantity_g: Numeric;
  kcal: Numeric;
  protein_g: Numeric;
  carbs_g: Numeric;
  fat_g: Numeric;
  sodium_mg: Numeric;
  serving_g: Numeric;
  food_id: number | null;
  use_library_nutrition: boolean;
  day_number: number | null;
  excluded: boolean;
  issues: string[];
}

interface Preview {
  filename: string;
  source_hash: string;
  rows: ImportRow[];
  totals: { source: string; section: Section; kcal: Numeric; edible_g: Numeric }[];
  warnings: string[];
  review_notes: string;
  duplicate: boolean;
}

export function importTotals(rows: ImportRow[], section: Section): ImportTotals {
  const included = rows.filter(row => !row.excluded && row.section === section);
  const sum = (field: 'kcal' | 'quantity_g') => {
    let total = new Decimal(0);
    for (const row of included) {
      const value = row[field];
      if (value === null || value === '') return null;
      total = total.plus(value);
    }
    return total;
  };
  const kcal = sum('kcal');
  const grams = sum('quantity_g');
  return {
    kcal: kcal?.toString() ?? null,
    grams: grams?.toString() ?? null,
    kcalPerGram: kcal && grams && !grams.isZero() ? kcal.dividedBy(grams).toString() : null,
  };
}

@Component({
  standalone: true,
  imports: [AmountInput, FormsModule, AmountPipe],
  template: `
    <h1>Import a hiking workbook</h1>
    <p>Upload, review the food and totals, then save the trip.</p>
    @if (error) { <p class="error" role="alert">{{error}}</p> }

    <section class="panel">
      <h2>1. Upload .xlsx</h2>
      <p>Use Full Trip, Typical Day or Post-Trip Review as section headings. Enter food weight and calories as row totals or with serving sizes and counts. The Cape Breton workbook layout is also supported. Maximum 10 MiB.</p>
      <input type="file" accept=".xlsx" aria-label="Workbook" (change)="upload($event)" [disabled]="busy">
    </section>

    @if (preview; as workbook) {
      <section class="panel" (input)="invalidate()" (change)="invalidate()">
        <h2>2. Preview &amp; correct · {{workbook.filename}}</h2>
        @for (warning of workbook.warnings; track $index) { <p class="notice">{{warning}}</p> }
        <div class="form-grid">
          <label>Trip name<input [(ngModel)]="tripName" required></label>
          <label>Start date<input type="date" [(ngModel)]="startDate" required></label>
          <label>End date<input type="date" [(ngModel)]="endDate" required></label>
          <label>Template name<input [(ngModel)]="templateName"></label>
        </div>
        <p class="muted">Full-trip quantities are split evenly across the selected dates. The representative day creates a separate reusable template.</p>
      </section>

      @for (section of sections; track section.key) {
        @let rows = rowsFor(section.key);
        @let rowsWithNotes = rows.filter(hasImportNotes);
        <section class="panel" [attr.aria-labelledby]="section.key + '-heading'" (input)="invalidate()" (change)="invalidate()">
          <h3 [id]="section.key + '-heading'">{{section.title}}</h3>
          <div class="table-wrap">
            <table class="import-table" [attr.aria-labelledby]="section.key + '-heading'">
              <thead>
                <tr>
                  <th scope="col">Include</th><th scope="col">Section / source</th><th scope="col">Food / meal</th>
                  <th scope="col">Weight g</th><th scope="col">kcal</th><th scope="col">Protein g</th>
                  <th scope="col">Carbs g</th><th scope="col">Fat g</th><th scope="col">Match</th>
                  <th scope="col">Nutrition source</th>
                </tr>
              </thead>
              <tbody>
                @for (entry of rows; track entry.row) {
                  @let row = entry.row;
                  @let source = splitRowSource(row.source);
                  <tr>
                    <td class="include-cell"><button type="button" class="toggle" aria-label="Include row" [attr.aria-pressed]="!row.excluded" (click)="row.excluded=!row.excluded">{{row.excluded ? 'Excluded' : 'Included'}}</button></td>
                    <td class="section-cell">
                      <select [(ngModel)]="row.section" aria-label="Import section">
                        @for (target of sections; track target.key) {
                          <option [value]="target.key">{{target.title}}</option>
                        }
                      </select>
                      <div class="muted row-source" [title]="row.source">
                        <span class="source-sheet">{{source.sheet}}</span>
                        @if (source.row) { <span>{{' ' + source.row}}</span> }
                      </div>
                    </td>
                    <td class="food-cell">
                      <input [(ngModel)]="row.name" aria-label="Imported food name">
                      <select [(ngModel)]="row.meal_type" aria-label="Imported meal">
                        @for (meal of mealTypes; track meal) { <option [value]="meal">{{meal}}</option> }
                      </select>
                    </td>
                    @for (field of fields; track field) {
                      <td><input type="number" min="0" step="any" [(ngModel)]="row[field]"
                        [class.unknown-macro]="macroFields.has(field) && row[field] === null"
                        [attr.aria-label]="field + ' row ' + (entry.index + 1)" placeholder="Unknown"></td>
                    }
                    <td class="match-cell">
                      <select [ngModel]="row.food_id" (ngModelChange)="setLibraryMatch(row, $event)" aria-label="Match library food">
                        <option [ngValue]="null">Create food</option>
                        @for (food of foods; track food.id) { <option [ngValue]="food.id">{{food.name}}</option> }
                      </select>
                    </td>
                    <td>
                      <button type="button" role="switch" class="nutrition-switch"
                        [class.library-mode]="row.use_library_nutrition" [attr.aria-checked]="row.use_library_nutrition"
                        [attr.aria-label]="'Use library nutrition for ' + row.name" [disabled]="row.food_id === null"
                        (click)="toggleNutritionSource(row)">
                        <span class="switch-track" aria-hidden="true"></span>
                        {{row.use_library_nutrition ? 'Library' : 'Worksheet'}}
                      </button>
                    </td>
                  </tr>
                } @empty {
                  <tr><td colspan="10">This section has no food rows.</td></tr>
                }
              </tbody>
            </table>
          </div>
          @if (rowsWithNotes.length) {
            <details class="workbook-notes">
              <summary>Workbook notes ({{rowsWithNotes.length}})</summary>
              <ul>
                @for (entry of rowsWithNotes; track entry.row) {
                  <li>
                    <strong>{{entry.row.source}} · {{entry.row.name}}</strong>
                    <ul>
                      @for (issue of entry.row.issues; track $index) { <li>{{issue}}</li> }
                    </ul>
                  </li>
                }
              </ul>
            </details>
          }
          @let totals = totalsFor(section.key);
          <p class="muted" [class.success]="serverTotals">{{serverTotals ? 'Reconciled totals' : 'Worksheet totals'}}</p>
          <dl class="stats section-totals">
            <div class="stat"><dt>Total calories</dt>
              <dd>{{totals.kcal === null ? 'Unknown' : (totals.kcal | amount) + ' kcal'}}</dd></div>
            <div class="stat"><dt>Total weight</dt>
              <dd>{{totals.grams === null ? 'Unknown' : (totals.grams | amount) + ' g'}}</dd></div>
            <div class="stat"><dt>Calories per gram</dt>
              <dd>{{totals.kcalPerGram === null ? 'Unknown' : (totals.kcalPerGram | amount) + ' kcal/g'}}</dd></div>
          </dl>
          @for (total of workbook.totals; track $index) {
            @if (total.section === section.key) {
              <p class="muted">Workbook total ({{total.source}}) · {{total.kcal | amount}} kcal · {{total.edible_g | amount}} g</p>
            }
          }
        </section>
      }

      <section class="panel">
        <h2>3. Reconcile section totals</h2>
        <p class="muted">Recalculate to include library nutrition substitutions and calories derived from macros. The reconciled figures appear below each table.</p>
        <button class="secondary" (click)="recalculate()" [disabled]="busy">Recalculate corrected totals</button>
        <label>Post-trip review (notes only)<textarea [(ngModel)]="workbook.review_notes"></textarea></label>
        @if (workbook.duplicate) {
          <button type="button" class="toggle" [attr.aria-pressed]="allowDuplicate" (click)="allowDuplicate=!allowDuplicate">I intend to create a duplicate import.</button>
        }
        <button type="button" class="toggle" [attr.aria-pressed]="reconciled" (click)="reconciled=!reconciled" [disabled]="!serverTotals">I reviewed both sections, unknown nutrients and corrected totals.</button>
      </section>
      <button (click)="commit()" [disabled]="busy || !reconciled || !tripName || !startDate || !endDate || (workbook.duplicate && !allowDuplicate)">
        {{busy ? 'Importing…' : '4. Commit import atomically'}}</button>
    }
  `,
  styles: `
    h3 { margin-top: 0; font-size: 1.15rem; }
    .import-table th, .import-table td { padding: 8px; }
    .import-table th { white-space: nowrap; }
    .import-table td { vertical-align: top; }
    .import-table .include-cell { padding-top: 16px; text-align: center; }
    .include-cell input { width: auto; min-width: 0; }
    .import-table select, .import-table input:not([type=checkbox]) {
      display: block;
      width: 100%;
      min-height: 2.45rem;
      padding: .35rem .5rem;
    }
    .section-cell select { min-width: 10rem; }
    .food-cell input, .match-cell select { min-width: 8.5rem; }
    .match-cell select { max-width: 11rem; text-overflow: ellipsis; }
    .food-cell input { margin-bottom: 4px; }
    .row-source {
      display: flex;
      gap: .25em;
      max-width: 11rem;
      margin-top: 4px;
      white-space: nowrap;
    }
    .source-sheet {
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .import-table input[type=number] { min-width: 5.75rem; }
    .import-table .unknown-macro { background: #fff3d4; border-color: #b98b38; }
    .unknown-macro::placeholder { color: #725114; opacity: 1; }
    .nutrition-switch {
      display: flex;
      align-items: center;
      gap: .4rem;
      width: 100%;
      min-width: 7.65rem;
      min-height: 2.45rem;
      padding: .35rem .5rem;
      border: 1px solid #bac9d4;
      background: #edf2f6;
      color: #314657;
      font-size: .85rem;
      font-weight: 650;
    }
    .nutrition-switch:enabled:hover { background: #e1eaf1; }
    .nutrition-switch.library-mode { background: #dcefe1; border-color: #8bb59a; color: #24563b; }
    .nutrition-switch.library-mode:hover { background: #cfe8d6; }
    .nutrition-switch:disabled { opacity: .72; }
    .switch-track {
      position: relative;
      flex: 0 0 1.75rem;
      height: 1rem;
      border-radius: .5rem;
      background: #637586;
    }
    .switch-track::after {
      content: '';
      position: absolute;
      top: .15rem;
      left: .15rem;
      width: .7rem;
      height: .7rem;
      border-radius: 50%;
      background: white;
    }
    .library-mode .switch-track { background: #2a6047; }
    .library-mode .switch-track::after { left: .9rem; }
    .workbook-notes { margin-top: 10px; font-size: .9rem; }
    .workbook-notes summary { cursor: pointer; }
    .section-totals { margin-top: 0; }
    .section-totals .stat { background: #f6f8f3; padding: 12px 16px; }
    .section-totals dt { color: #536c60; font-size: .9rem; }
    .section-totals dd { margin: 3px 0 0; font-size: 1.15rem; font-weight: 650; }
  `,
})
export class ImportsComponent implements OnInit {
  private api = inject(ApiService);
  private router = inject(Router);
  private version = 0;

  preview?: Preview;
  serverTotals?: ReconciledTotals;
  foods: Food[] = [];
  busy = false;
  error = '';
  tripName = '';
  templateName = 'Imported representative hiking day';
  startDate = '';
  endDate = '';
  allowDuplicate = false;
  reconciled = false;
  readonly mealTypes = ['breakfast', 'lunch', 'dinner', 'snacks', 'other'];
  readonly sections = [
    { key: 'full_trip', title: 'Full Trip' },
    { key: 'representative_day', title: 'Representative Day' },
  ] as const;
  readonly fields = ['quantity_g', 'kcal', 'protein_g', 'carbs_g', 'fat_g'] as const;
  readonly macroFields = new Set<keyof ImportRow>(['protein_g', 'carbs_g', 'fat_g']);
  readonly hasImportNotes = ({row}: {row: ImportRow}) => row.issues.length > 0;

  ngOnInit() {
    void this.api.get<Page<Food>>('/foods?limit=500')
      .then(page => this.foods = page.items)
      .catch(error => this.error = errorMessage(error));
  }

  rowsFor(section: Section) {
    return (this.preview?.rows ?? [])
      .map((row, index) => ({row, index}))
      .filter(entry => entry.row.section === section);
  }

  splitRowSource(source: string) {
    const match = /^(.*) (row [0-9]+)$/.exec(source);
    return {sheet: match?.[1] ?? source, row: match?.[2]};
  }

  setLibraryMatch(row: ImportRow, foodId: number | null) {
    row.food_id = foodId;
    if (foodId === null) row.use_library_nutrition = false;
    this.invalidate();
  }

  toggleNutritionSource(row: ImportRow) {
    row.use_library_nutrition = !row.use_library_nutrition;
    this.invalidate();
  }

  totalsFor(section: Section): ImportTotals {
    const reconciled = this.serverTotals?.[section];
    return reconciled
      ? {kcal: reconciled.kcal, grams: reconciled.edible_g, kcalPerGram: reconciled.kcal_per_g}
      : importTotals(this.preview?.rows ?? [], section);
  }

  invalidate() {
    this.version++;
    this.serverTotals = undefined;
    this.reconciled = false;
  }

  async recalculate() {
    if (!this.preview) return;
    const version = this.version;
    this.busy = true;
    try {
      const totals = await this.api.post<ReconciledTotals>('/imports/reconcile', { rows: this.preview.rows });
      if (version === this.version) this.serverTotals = totals;
    } catch (error) {
      if (version === this.version) this.error = errorMessage(error);
    } finally {
      this.busy = false;
    }
  }

  async upload(event: Event) {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024 || !file.name.toLowerCase().endsWith('.xlsx')) {
      this.error = 'Choose an .xlsx file no larger than 10 MiB.';
      return;
    }
    this.invalidate();
    this.preview = undefined;
    this.busy = true;
    this.error = '';
    try {
      const body = new FormData();
      body.append('file', file);
      const preview = await this.api.post<Preview>('/imports/preview', body);
      // The form always repeats the full-trip menu across the selected dates.
      for (const row of preview.rows) row.day_number = null;
      this.preview = preview;
      this.tripName = file.name.replace(/\.xlsx$/i, '');
      this.allowDuplicate = false;
    } catch (error) {
      this.error = errorMessage(error);
    } finally {
      this.busy = false;
    }
  }

  async commit() {
    if (!this.preview) return;
    this.busy = true;
    this.error = '';
    try {
      const result = await this.api.post<{ trip_id: number }>('/imports/commit', {
        filename: this.preview.filename,
        source_hash: this.preview.source_hash,
        trip_name: this.tripName,
        template_name: this.templateName,
        start_date: this.startDate,
        end_date: this.endDate,
        rows: this.preview.rows,
        totals: this.preview.totals,
        review_notes: this.preview.review_notes,
        allow_duplicate: this.allowDuplicate,
        acknowledge_reconciliation: this.reconciled,
      });
      await this.router.navigate(['/trips', result.trip_id]);
    } catch (error) {
      this.error = errorMessage(error);
    } finally {
      this.busy = false;
    }
  }
}
