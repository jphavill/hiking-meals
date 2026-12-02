import { AmountInput } from '../../shared/utils/amount-input';
import { Component, inject, OnInit } from '@angular/core';
import { AmountPipe } from '../../shared/utils/amount';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { FormsModule } from '@angular/forms';
import { ApiService, errorMessage } from '../../core/services/api.service';
import { Food, Page } from '../../core/models/models';
import { normalizeFood, nutrientFields } from '../../shared/utils/food-form';

const foodColumns = [
  {label: 'Food', sort: 'name', cellClass: ''},
  {label: 'kcal', sort: 'kcal_per_serving', cellClass: 'energy energy-start'},
  {label: 'Serving', sort: 'serving_g', cellClass: 'energy'},
  {label: 'kcal / g', sort: 'kcal_per_100g', cellClass: 'energy energy-end'},
  {label: 'Protein', sort: 'protein_per_serving', cellClass: 'protein'},
  {label: 'Carbs', sort: 'carbs_per_serving', cellClass: 'carbs'},
  {label: 'Fats', sort: 'fat_per_serving', cellClass: 'fats'},
] as const;
type FoodSort = typeof foodColumns[number]['sort'];

@Component({standalone: true, imports: [AmountInput, FormsModule, ReactiveFormsModule, AmountPipe],
  styles: [`
    .food-fields {
      display: flex;
      flex-wrap: wrap;
      gap: 14px;
      margin-bottom: 18px;
    }
    .food-fields label {
      width: 120px;
      max-width: 100%;
    }
    .food-fields .food-name {
      width: 200px;
    }
    .foods-table {
      min-width: 49rem;
      table-layout: fixed;
      border-collapse: separate;
      border-spacing: 0;
    }
    .energy { --energy-outline: 2px solid #c8daed; }
    thead .energy {
      border-block-start: var(--energy-outline);
    }
    .energy-start {
      border-inline-start: var(--energy-outline);
    }
    .energy-end {
      border-inline-end: var(--energy-outline);
    }
    tbody tr:last-child .energy, .foods-table.no-foods thead .energy {
      border-block-end: var(--energy-outline);
    }
    .protein { background-color: rgb(239 198 200 / 45%); }
    .carbs { background-color: rgb(197 222 200 / 45%); }
    .fats { background-color: rgb(237 223 166 / 45%); }
    .foods-table td {
      overflow-wrap: anywhere;
    }
    .sortable-heading {
      padding: 0;
    }
    .sortable-heading:not(:first-child) {
      width: 6rem;
    }
    .food-actions {
      width: 4.3rem;
    }
    .sortable-heading button {
      width: 100%;
      padding: 12px;
      background: transparent;
      color: inherit;
      font-weight: inherit;
      text-align: inherit;
      text-transform: inherit;
      white-space: nowrap;
    }
    .sortable-heading button:hover {
      background: #e3eade;
    }
    .sortable-heading:is(.protein, .carbs, .fats) button:hover {
      background: rgb(0 0 0 / 5%);
    }
    .sort-arrow {
      display: inline-block;
      width: 1em;
      margin-inline-start: 4px;
      text-align: center;
    }
    .delete-food {
      display: inline-grid;
      place-items: center;
      width: 40px;
      height: 40px;
      padding: 0;
      background: #f7dddd;
      color: #8c3025;
      font-size: 1.4rem;
      line-height: 1;
    }
    .delete-food:hover {
      background: #f2caca;
    }
  `],
  template: `<div class="toolbar"><div><h1>Food library</h1><p>Your trail staples, with nutrition you trust.</p></div><button (click)="edit()">+ Add food</button></div>
    @if(error){<p class="error" role="alert">{{error}}</p>}
    <div class="row"><input aria-label="Search foods" placeholder="Search foods…" [(ngModel)]="query" (input)="offset=0; load()"></div>
    @if(editing){<form [formGroup]="form" (ngSubmit)="save()"><h2>{{editingId ? 'Edit' : 'New'}} food</h2><p>Enter calories and nutrients for one serving.</p><div class="food-fields">
      <label class="food-name">Name<input formControlName="name" required></label>
      <label>Serving weight (g)<input type="number" formControlName="serving_g" min="0.00000001" step="any"></label>
      @for(field of fields; track field; let i=$index){<label>{{labels[i]}}<input type="number" [formControlName]="field" min="0" step="any" placeholder="Unknown"></label>}
      </div><label>Notes<textarea formControlName="notes"></textarea></label><p class="muted">Blank means unknown. Labeled calories are preserved; macros only supply calories if no label value exists.</p>
      <div class="row"><button [disabled]="form.invalid || busy">Save food</button><button type="button" class="secondary" (click)="editing=false">Cancel</button></div></form>}
    <div class="table-wrap panel"><table class="foods-table" [class.no-foods]="foods.length === 0"><thead><tr>
      @for(column of columns; track column.sort) {
        <th scope="col" class="sortable-heading" [class]="column.cellClass" [attr.aria-sort]="sort === column.sort ? (descending ? 'descending' : 'ascending') : null">
          <button type="button" (click)="sortBy(column.sort)">{{column.label}}<span class="sort-arrow" aria-hidden="true">{{sort === column.sort ? (descending ? '↓' : '↑') : ''}}</span></button>
        </th>
      }
      <th scope="col" class="food-actions" aria-label="Actions"></th></tr></thead><tbody>
      @for(food of foods; track food.id){<tr><td><button class="secondary" (click)="edit(food)">{{food.name}}</button></td>
      <td class="energy energy-start">{{display(food, 'kcal_per_100g') | amount}}</td>
      <td class="energy">{{food.serving_g | amount:'—'}} g</td>
      <td class="energy energy-end">{{food.kcal_per_100g === null ? '—' : (density(food) | amount)}}</td>
      <td class="protein">{{display(food, 'protein_per_100g') | amount}}</td>
      <td class="carbs">{{display(food, 'carbs_per_100g') | amount}}</td>
      <td class="fats">{{display(food, 'fat_per_100g') | amount}}</td>
      <td><button type="button" class="delete-food" [attr.aria-label]="'Delete ' + food.name" title="Delete food"
        (click)="deleteFood(food)"><span aria-hidden="true">×</span></button></td></tr>}
      @empty{<tr><td [attr.colspan]="columns.length + 1">No foods yet. Add one or import a workbook.</td></tr>}</tbody></table>
      <div class="toolbar"><button class="secondary" [disabled]="offset===0" (click)="page(-1)">Previous</button><span>{{offset + 1}}–{{offset + foods.length}} of {{total}}</span><button class="secondary" [disabled]="offset+foods.length>=total" (click)="page(1)">Next</button></div></div>`})
export class FoodsComponent implements OnInit {
  api = inject(ApiService); fb = inject(FormBuilder); foods: Food[] = []; total=0; offset=0;
  query=''; sort: FoodSort='name'; descending=true; error=''; editing=false; editingId: number | null=null; busy=false;
  columns = foodColumns;
  fields = nutrientFields; labels=['Calories (kcal)', 'Protein (g)', 'Carbs (g)', 'Fat (g)', 'Sodium (mg)'];
  form = this.fb.group({name: ['', Validators.required], serving_g: [null as number | null, Validators.required], kcal_per_100g: [null as number | null], protein_per_100g: [null as number | null], carbs_per_100g: [null as number | null], fat_per_100g: [null as number | null], sodium_mg_per_100g: [null as number | null], notes: ['']});
  private request=0;
  ngOnInit(){void this.load();}
  async load(){const token=++this.request; try{const p=await this.api.get<Page<Food>>(`/foods?q=${encodeURIComponent(this.query)}&sort=${this.sort}&descending=${this.descending}&offset=${this.offset}`);if(token===this.request){this.foods=p.items;this.total=p.total;}}catch(e){if(token===this.request){this.error=errorMessage(e);}}}
  sortBy(column: FoodSort) {
    this.descending = this.sort === column && !this.descending;
    this.sort = column;
    this.offset = 0;
    void this.load();
  }
  page(direction:number){this.offset=Math.max(0,this.offset+direction*50);void this.load();}
  density(food:Food){return Number(food.kcal_per_100g)/100;}
  original?: Food;
  display(food: Food, field: typeof nutrientFields[number]) {
    if (food[field] == null || food.serving_g == null) return null;
    return Number(food[field]) * Number(food.serving_g) / 100;
  }
  edit(food?: Food) {
    this.editing = true;
    this.original = food;
    this.editingId = food?.id ?? null;
    this.form.reset();
    if (!food) return;
    // Older foods without a serving have a known 100 g reference portion.
    const grams = Number(food.serving_g ?? 100);
    this.form.patchValue({name: food.name, notes: food.notes, serving_g: grams});
    for (const field of this.fields) {
      const value = food[field];
      this.form.controls[field].setValue(value == null ? null : Number((Number(value) * grams / 100).toFixed(8)));
    }
  }
  async save(){try{this.busy=true;this.error='';const body=normalizeFood(this.form.getRawValue(),true);if (this.original) {
    for (const field of this.fields) {
      if (this.form.controls[field].pristine && Number(this.original.serving_g ?? 100) === body.serving_g) delete body[field];
    }
  }
  if(this.editingId)await this.api.patch(`/foods/${this.editingId}`,body);else await this.api.post('/foods',body);this.editing=false;await this.load();}catch(e){this.error=errorMessage(e);}finally{this.busy=false;}}
  async deleteFood(food: Food) {
    if (!confirm(`Delete ${food.name}? Saved trip nutrition will be preserved.`)) return;
    try {
      await this.api.delete(`/foods/${food.id}`);
      await this.load();
    } catch (e) {
      this.error = errorMessage(e);
    }
  }
}
