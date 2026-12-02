import { AmountInput } from '../../shared/utils/amount-input';
import { AmountPipe } from '../../shared/utils/amount';
import { Component, inject, OnInit } from '@angular/core';
import { FormsModule, FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiService, errorMessage } from '../../core/services/api.service';
import { Food, Page, Recipe } from '../../core/models/models';
import { MetricsComponent } from '../../shared/components/metrics.component';

@Component({standalone:true,imports: [AmountInput, AmountPipe,FormsModule,ReactiveFormsModule,MetricsComponent],template:`<div class="toolbar"><div><h1>Recipes</h1><p>Build once. Pack again.</p></div><button (click)="edit()">+ New recipe</button></div>
  @if(error){<p class="error" role="alert">{{error}}</p>}
  @if(editing){<form [formGroup]="form" (ngSubmit)="save()"><h2>{{id?'Edit':'New'}} recipe</h2><div class="form-grid"><label>Name<input formControlName="name" required></label><label>Default portion (g)<input type="number" min="0.00000001" step="any" formControlName="default_portion_g"></label></div><label>Description<textarea formControlName="description"></textarea></label>
  @for(item of ingredients;track $index;let i=$index){<div class="row"><label>Ingredient<select [(ngModel)]="item.food_id" [ngModelOptions]="{standalone:true}">@for(food of foods;track food.id){<option [ngValue]="food.id">{{food.name}}</option>}</select></label><label>Grams<input type="number" min="0.00000001" step="any" [(ngModel)]="item.quantity_g" [ngModelOptions]="{standalone:true}"></label><button type="button" class="secondary" (click)="ingredients.splice(i,1)">Remove</button></div>}
  <div class="toolbar"><button type="button" class="secondary" (click)="add()" [disabled]="!foods.length">+ Ingredient</button><span class="muted">Foods only; nested recipes are not supported.</span></div><label>Notes<textarea formControlName="notes"></textarea></label><div class="row"><button [disabled]="form.invalid||!ingredients.length||busy">Save recipe</button><button type="button" class="secondary" (click)="editing=false">Cancel</button></div></form>}
  @for(recipe of recipes;track recipe.id){<section class="panel"><div class="toolbar"><h2>{{recipe.name}}</h2><div class="row"><button class="secondary" (click)="edit(recipe)">Edit</button><button class="secondary" (click)="archive(recipe)">Archive</button></div></div><p>{{recipe.description}}</p><app-metrics [values]="recipe.nutrition"/><p class="muted">Whole recipe · Default portion: {{recipe.default_portion_g | amount}} g · Portion kcal: {{recipe.portion?.['kcal'] | amount}}</p></section>}
  @empty{<div class="empty">No recipes yet. Add foods, then build your first trail meal.</div>}`})
export class RecipesComponent implements OnInit {
  api=inject(ApiService);fb=inject(FormBuilder);recipes:Recipe[]=[];foods:Food[]=[];error='';editing=false;busy=false;id:number|null=null;
  ingredients:{food_id:number;quantity_g:string|number|null}[]=[];
  form=this.fb.group({name:['',Validators.required],description:[''],notes:[''],default_portion_g:[null as number|null]});
  ngOnInit(){void this.load();}
  async load(){try{[this.recipes,this.foods]=await Promise.all([this.api.get<Recipe[]>('/recipes'),this.api.get<Page<Food>>('/foods?limit=500').then(p=>p.items)]);}catch(e){this.error=errorMessage(e);}}
  edit(r?:Recipe){this.editing=true;this.id=r?.id??null;this.ingredients=r?structuredClone(r.ingredients).map(i=>({food_id:i.food_id,quantity_g:i.quantity_g})):[];this.form.reset({name:r?.name??'',description:r?.description??'',notes:r?.notes??'',default_portion_g:r?.default_portion_g?Number(r.default_portion_g):null});}
  add(){if(this.foods.length)this.ingredients.push({food_id:this.foods[0].id,quantity_g:100});}
  async save(){this.busy=true;try{const body={...this.form.getRawValue(),ingredients:this.ingredients};if(this.id)await this.api.patch(`/recipes/${this.id}`,body);else await this.api.post('/recipes',body);this.editing=false;await this.load();}catch(e){this.error=errorMessage(e);}finally{this.busy=false;}}
  async archive(r:Recipe){if(!confirm(`Archive ${r.name}?`))return;try{await this.api.delete(`/recipes/${r.id}`);await this.load();}catch(e){this.error=errorMessage(e);}}
}
