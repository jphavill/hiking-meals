import { Component, inject, OnInit } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { FormsModule } from '@angular/forms';
import { ApiService, errorMessage } from '../../core/services/api.service';
import { Food, Page } from '../../core/models/models';
import { normalizeFood, nutrientFields } from '../../shared/utils/food-form';

@Component({standalone: true, imports: [FormsModule, ReactiveFormsModule, DecimalPipe],
  template: `<div class="toolbar"><div><h1>Food library</h1><p>Your trail staples, with nutrition you trust.</p></div><button (click)="edit()">+ Add food</button></div>
    @if(error){<p class="error" role="alert">{{error}}</p>}
    <div class="row"><input aria-label="Search foods" placeholder="Search foods…" [(ngModel)]="query" (input)="load()">
    <input aria-label="Category filter" placeholder="Category" [(ngModel)]="category" (change)="load()">
    <select aria-label="Sort foods" [(ngModel)]="sort" (change)="load()"><option value="name">Name</option><option value="kcal_per_100g">Calories</option><option value="protein_per_100g">Protein</option></select>
    <label><input type="checkbox" [(ngModel)]="descending" (change)="load()"> Descending</label></div>
    @if(editing){<form [formGroup]="form" (ngSubmit)="save()"><h2>{{editingId ? 'Edit' : 'New'}} food</h2><div class="form-grid">
      <label>Name<input formControlName="name" required></label><label>Brand<input formControlName="brand"></label><label>Category<input formControlName="category"></label>
      <label>Serving weight (g)<input type="number" formControlName="serving_g" min="0.00000001" step="any"></label>
      <label>Nutrition basis<select [ngModel]="perServing" (ngModelChange)="changeBasis($event)" [ngModelOptions]="{standalone:true}"><option [ngValue]="false">Per 100 g</option><option [ngValue]="true">Per serving</option></select></label>
      @for(field of fields; track field; let i=$index){<label>{{labels[i]}}<input type="number" [formControlName]="field" min="0" step="any" placeholder="Unknown"></label>}
      </div><label>Notes<textarea formControlName="notes"></textarea></label><p class="muted">Blank means unknown. Labeled calories are preserved; macros only supply calories if no label value exists.</p>
      <div class="row"><button [disabled]="form.invalid || busy">Save food</button><button type="button" class="secondary" (click)="editing=false">Cancel</button></div></form>}
    <div class="table-wrap panel"><table><thead><tr><th>Food</th><th>Category</th><th>kcal / 100 g</th><th>P / C / F (g)</th><th>kcal / g</th><th>Serving</th><th></th></tr></thead><tbody>
      @for(food of foods; track food.id){<tr><td><button class="secondary" (click)="edit(food)">{{food.name}}</button><div class="muted">{{food.brand}}</div></td><td>{{food.category || '—'}}</td>
      <td>{{food.kcal_per_100g === null ? 'Unknown' : (food.kcal_per_100g | number:'1.0-1')}}</td><td>{{food.protein_per_100g ?? '?'}} / {{food.carbs_per_100g ?? '?'}} / {{food.fat_per_100g ?? '?'}}</td>
      <td>{{food.kcal_per_100g === null ? '—' : (density(food) | number:'1.1-2')}}</td><td>{{food.serving_g || '—'}} g</td><td><button class="secondary" (click)="archive(food)">Archive</button></td></tr>}
      @empty{<tr><td colspan="7">No foods yet. Add one or import a workbook.</td></tr>}</tbody></table>
      <div class="toolbar"><button class="secondary" [disabled]="offset===0" (click)="page(-1)">Previous</button><span>{{offset + 1}}–{{offset + foods.length}} of {{total}}</span><button class="secondary" [disabled]="offset+foods.length>=total" (click)="page(1)">Next</button></div></div>`})
export class FoodsComponent implements OnInit {
  api = inject(ApiService); fb = inject(FormBuilder); foods: Food[] = []; total=0; offset=0;
  query=''; category=''; sort='name'; descending=false; error=''; editing=false; editingId: number | null=null; busy=false; perServing=false;
  fields = nutrientFields; labels=['Calories (kcal)', 'Protein (g)', 'Carbs (g)', 'Fat (g)', 'Sodium (mg)'];
  form = this.fb.group({name: ['', Validators.required], brand: [''], category: [''], serving_g: [null as number | null], kcal_per_100g: [null as number | null], protein_per_100g: [null as number | null], carbs_per_100g: [null as number | null], fat_per_100g: [null as number | null], sodium_mg_per_100g: [null as number | null], notes: ['']});
  private request=0;
  ngOnInit(){void this.load();}
  async load(){const token=++this.request; try{const p=await this.api.get<Page<Food>>(`/foods?q=${encodeURIComponent(this.query)}&category=${encodeURIComponent(this.category)}&sort=${this.sort}&descending=${this.descending}&offset=${this.offset}`);if(token===this.request){this.foods=p.items;this.total=p.total;}}catch(e){this.error=errorMessage(e);}}
  page(direction:number){this.offset=Math.max(0,this.offset+direction*50);void this.load();}
  density(food:Food){return Number(food.kcal_per_100g)/100;}
  edit(food?:Food){this.editing=true;this.editingId=food?.id??null;this.perServing=false;this.form.reset();if(food){this.form.patchValue({...food, ...Object.fromEntries([...this.fields,'serving_g'].map(k=>[k,food[k as keyof Food]===null?null:Number(food[k as keyof Food])]))} as never);}}
  changeBasis(value:boolean){const serving=Number(this.form.value.serving_g);if(value&&!(serving>0)){this.error='Set a positive serving weight first.';return;}if(this.fields.some(k=>this.form.controls[k].value!==null)&&!confirm('Changing the entry basis clears nutrient inputs. Re-enter the label values in the selected unit?'))return;for(const field of this.fields)this.form.controls[field].setValue(null);this.perServing=value;this.error='';}
  async save(){try{this.busy=true;this.error='';const body=normalizeFood(this.form.getRawValue(),this.perServing);if(this.editingId)await this.api.patch(`/foods/${this.editingId}`,body);else await this.api.post('/foods',body);this.editing=false;await this.load();}catch(e){this.error=errorMessage(e);}finally{this.busy=false;}}
  async archive(food:Food){if(!confirm(`Archive ${food.name}? Saved trip nutrition will not change.`))return;try{await this.api.delete(`/foods/${food.id}`);await this.load();}catch(e){this.error=errorMessage(e);}}
}
