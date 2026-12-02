import { Component, inject, OnInit } from '@angular/core';
import { FormsModule, FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { AmountPipe } from '../../shared/utils/amount';
import { Router, RouterLink } from '@angular/router';
import { ApiService, errorMessage } from '../../core/services/api.service';
import { DayTemplate, Trip } from '../../core/models/models';

@Component({standalone:true,imports:[FormsModule,ReactiveFormsModule,RouterLink,AmountPipe],template:`<div class="toolbar"><div><span class="pill">TRAIL FOOD PLANNER</span><h1>Fuel your next adventure.</h1><p>Every calorie counts. Every gram comes along.</p></div><button (click)="creating=!creating">+ Create trip</button></div>
  @if(error){<p class="error" role="alert">{{error}}</p>}
  @if(creating){<form [formGroup]="form" (ngSubmit)="create()"><h2>Create a trip</h2><div class="form-grid"><label>Trip name<input formControlName="name" required></label><label>Start date<input type="date" formControlName="start_date" required></label><label>End date<input type="date" formControlName="end_date" required></label><label>Representative day<select formControlName="source_template_id"><option [ngValue]="null">Start with empty days</option>@for(t of templates;track t.id){<option [ngValue]="t.id">{{t.name}}</option>}</select></label></div><button [disabled]="form.invalid||busy">Create plan</button><p class="muted">All calendar days, including partial arrival/departure days, count as one day. Edit their meals individually.</p></form>}
  <div class="toolbar"><h2>Saved trips <span class="pill">{{trips.length}}</span></h2><div class="row"><button type="button" class="toggle" [attr.aria-pressed]="archived" (click)="archived=!archived; load()">Include archived</button><a routerLink="/compare" class="button secondary">Compare trips →</a></div></div>
  <div class="grid">@for(trip of trips;track trip.id){<article class="card"><span class="pill">{{trip.status}}</span><h2><a [routerLink]="['/trips',trip.id]">{{trip.name}}</a></h2><p class="muted">{{trip.start_date}} → {{trip.end_date}}</p>
  <div class="grid"><div><strong>{{trip.summary?.totals?.kcal === null ? 'Unknown' : (trip.summary?.totals?.kcal | amount)}}</strong><div class="muted">total kcal</div></div><div><strong>{{trip.summary?.totals?.edible_g | amount}} g</strong><div class="muted">edible weight</div></div><div><strong>{{trip.summary?.daily_average?.kcal === null ? 'Unknown' : (trip.summary?.daily_average?.kcal | amount)}}</strong><div class="muted">average kcal / calendar day</div></div><div><strong>{{trip.summary?.representative_day?.totals?.kcal | amount:'Not set'}}</strong><div class="muted">representative kcal / hiking day</div></div><div><strong>{{trip.summary?.totals?.kcal_per_g | amount}}</strong><div class="muted">kcal / g</div></div></div>
  <div class="toolbar"><a [routerLink]="['/trips',trip.id]" class="button">Open plan</a><button class="secondary" (click)="duplicate(trip)">Duplicate</button><button class="secondary" (click)="archive(trip)">Archive</button></div></article>}
  @empty{<div class="empty"><h2>A lighter pack starts here.</h2><p>Create a trip or import your spreadsheet to begin.</p><a routerLink="/imports" class="button secondary">Import workbook</a></div>}</div>`})
export class DashboardComponent implements OnInit {
  api=inject(ApiService);router=inject(Router);fb=inject(FormBuilder);trips:Trip[]=[];templates:DayTemplate[]=[];creating=false;busy=false;archived=false;error='';
  form=this.fb.group({name:['',Validators.required],start_date:['',Validators.required],end_date:['',Validators.required],source_template_id:[null as number|null]});
  ngOnInit(){void this.load();}
  async load(){try{[this.trips,this.templates]=await Promise.all([this.api.get<Trip[]>(`/trips?archived=${this.archived}`),this.api.get<DayTemplate[]>('/day-templates')]);}catch(e){this.error=errorMessage(e);}}
  async create(){this.busy=true;try{const trip=await this.api.post<Trip>('/trips',this.form.getRawValue());await this.router.navigate(['/trips',trip.id]);}catch(e){this.error=errorMessage(e);}finally{this.busy=false;}}
  async duplicate(t:Trip){try{await this.api.post(`/trips/${t.id}/duplicate`,{revision:t.revision});await this.load();}catch(e){this.error=errorMessage(e);}}
  async archive(t:Trip){if(!confirm(`Archive ${t.name}?`))return;try{await this.api.delete(`/trips/${t.id}?revision=${t.revision}`);await this.load();}catch(e){this.error=errorMessage(e);}}
}
