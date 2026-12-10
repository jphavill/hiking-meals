import { Component, inject, OnInit } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiService, errorMessage } from '../../core/services/api.service';
import { DayTemplate, Food, Meal, mealPayload, Recipe } from '../../core/models/models';
import { MealEditorComponent } from '../../shared/components/meal-editor.component';
import { MetricsComponent } from '../../shared/components/metrics.component';
import { keyed } from '../../shared/utils/draft-store';

@Component({standalone:true,imports:[ReactiveFormsModule,MealEditorComponent,MetricsComponent],template:`<div class="toolbar"><div><h1>Representative days</h1><p>Reusable hiking days, not mathematical trip averages.</p></div><button (click)="edit()">+ New template</button></div>
  @if(error){<p class="error" role="alert">{{error}}</p>}
  @if(editing){<form [formGroup]="form" (ngSubmit)="save()"><h2>{{id?'Edit':'New'}} template</h2><div class="form-grid"><label>Name<input formControlName="name" required></label><label>Calorie target<input formControlName="target_kcal" type="number" min="0"></label><label>Protein target (g)<input formControlName="target_protein_g" type="number" min="0"></label><label>Carbs target (g)<input formControlName="target_carbs_g" type="number" min="0"></label><label>Fat target (g)<input formControlName="target_fat_g" type="number" min="0"></label></div><label>Description<textarea formControlName="description"></textarea></label>
  <app-meal-editor [meals]="meals" [foods]="foods" [recipes]="recipes"
    [targets]="{kcal: form.controls.target_kcal.value, protein_g: form.controls.target_protein_g.value,
      carbs_g: form.controls.target_carbs_g.value, fat_g: form.controls.target_fat_g.value}" (mutate)="mutate($event)"/>
  <p class="notice">Saving this template does not modify existing trips or their representative-day snapshots.</p><div class="row"><button [disabled]="form.invalid||busy">Save template</button><button type="button" class="secondary" (click)="editing=false">Cancel</button></div></form>}
  @for(t of templates;track t.id){<section class="panel"><div class="toolbar"><h2>{{t.name}}</h2><div class="row"><button class="secondary" (click)="edit(t)">Edit</button><button class="secondary" (click)="duplicate(t)">Duplicate</button><button class="secondary" (click)="archive(t)">Archive</button></div></div><p>{{t.description}}</p><app-metrics [values]="t.totals"/></section>}
  @empty{<div class="empty">Start with a typical hiking day. A trip copies it into independent calendar days.</div>}`})
export class TemplatesComponent implements OnInit {
  api=inject(ApiService);fb=inject(FormBuilder);templates:DayTemplate[]=[];foods:Food[]=[];recipes:Recipe[]=[];error='';editing=false;busy=false;id:number|null=null;meals:Meal[]=[];
  form=this.fb.group({name:['',Validators.required],description:[''],target_kcal:[null as number|null],target_protein_g:[null as number|null],target_carbs_g:[null as number|null],target_fat_g:[null as number|null]});
  ngOnInit(){void this.load();}
  async load(){try{[this.templates,this.foods,this.recipes]=await Promise.all([this.api.get<DayTemplate[]>('/day-templates'),this.api.listFoods(),this.api.get<Recipe[]>('/recipes')]);}catch(e){this.error=errorMessage(e);}}
  edit(t?:DayTemplate){this.editing=true;this.id=t?.id??null;this.form.reset({name:t?.name??'',description:t?.description??'',target_kcal:t?.target_kcal?Number(t.target_kcal):null,target_protein_g:t?.target_protein_g?Number(t.target_protein_g):null,target_carbs_g:t?.target_carbs_g?Number(t.target_carbs_g):null,target_fat_g:t?.target_fat_g?Number(t.target_fat_g):null});this.meals=keyed(t?t.meals:['breakfast','lunch','dinner','snacks'].map(k=>({meal_type:k,name:k[0].toUpperCase()+k.slice(1),items:[]})));}
  mutate(change:(m:Meal[])=>void){change(this.meals);}
  async save(){this.busy=true;try{if(this.id){await this.api.patch(`/day-templates/${this.id}`,this.form.getRawValue());await this.api.put(`/day-templates/${this.id}/meals`,{meals:mealPayload(this.meals)});}else await this.api.post('/day-templates',{...this.form.getRawValue(),meals:mealPayload(this.meals)});this.editing=false;await this.load();}catch(e){this.error=errorMessage(e);}finally{this.busy=false;}}
  async duplicate(t:DayTemplate){try{await this.api.post(`/day-templates/${t.id}/duplicate`,{});await this.load();}catch(e){this.error=errorMessage(e);}}
  async archive(t:DayTemplate){if(!confirm(`Archive ${t.name}?`))return;try{await this.api.delete(`/day-templates/${t.id}`);await this.load();}catch(e){this.error=errorMessage(e);}}
}
