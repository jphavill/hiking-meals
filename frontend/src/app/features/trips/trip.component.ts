import { AmountPipe } from '../../shared/utils/amount';
import { Component, HostListener, inject, OnDestroy, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ApiService, errorMessage } from '../../core/services/api.service';
import { Day, Food, Meal, Page, Recipe, Summary, Trip } from '../../core/models/models';
import { DraftStore } from '../../shared/utils/draft-store';
import { MealEditorComponent } from '../../shared/components/meal-editor.component';
import { MetricsComponent } from '../../shared/components/metrics.component';
import { TripChartsComponent } from './trip-charts.component';

@Component({standalone:true,imports:[AmountPipe,FormsModule,RouterLink,MealEditorComponent,MetricsComponent,TripChartsComponent],template:`@if(error){<p class="error" role="alert">{{error}}</p>}
  @if(trip && draft){<div class="toolbar"><div><a routerLink="/">← All trips</a><h1>{{trip.name}}</h1><p>{{trip.start_date}} → {{trip.end_date}} · {{trip.days.length}} calendar days</p></div><div class="row no-print"><span class="pill" role="status">{{draft.status}}</span><button class="secondary" [disabled]="!draft.canUndo" (click)="draft.undo()">Undo</button><button (click)="draft.flush()" [disabled]="!draft.unsaved">Save now</button></div></div>
  @if(draft.status==='error'||draft.status==='conflict'){<div class="error" role="alert">{{saveError()}}<div class="row"><button (click)="draft.retry()" [disabled]="draft.status==='conflict'">Retry save</button><button class="secondary" (click)="exportDraft()">Download unsaved draft</button><button class="secondary" (click)="reload()">Reload server version</button></div></div>}
  <div class="tabs no-print">@for(t of ['Overview','Meal planner','Packing list','Notes'];track t){<button [class.active]="tab===t" (click)="tab=t">{{t}}</button>}</div>
  @if(tab==='Overview'){
    <div class="row"><label>Show metrics<select [(ngModel)]="normalization"><option value="totals">Full trip</option><option value="daily_average">Average calendar day</option><option value="representative_day">Representative hiking day</option></select></label><button class="secondary no-print" (click)="refresh()" [disabled]="draft.unsaved">Refresh nutrition from library</button><a class="button secondary" [href]="api.url('/export/trips/'+trip.id)">Export JSON</a></div>
    @if(summary){<app-metrics [values]="normalization==='representative_day' ? (summary.representative_day?.totals??null) : normalization==='daily_average' ? summary.daily_average : summary.totals"/>
    @if(normalization==='representative_day'&&!summary.representative_day){<p class="notice">No representative template was selected for this trip.</p>}
    <p class="muted">Average uses all {{summary.calendar_days}} inclusive calendar days; partial arrival/departure days each count as one. Representative-day metrics are a snapshot of the selected template, not the trip divided by its length. Refresh explicitly updates item and representative-day nutrition.</p>
    <div class="panel"><h2>Weight boundaries</h2><p>Edible food: {{summary.totals.edible_g | amount}} g · Packaging: {{summary.totals.packaging_g | amount}} g · Water obtained on trail: {{summary.totals.water_g | amount}} g (not included in food density).</p></div><app-trip-charts [summary]="summary" [foodAnalytics]="foodAnalytics"/>}
  }
  @if(tab==='Meal planner'){
    <div class="toolbar"><label>Planned day<select [ngModel]="selected?.id" (ngModelChange)="selectDay($event)">@for(d of trip.days;track d.id){<option [ngValue]="d.id">Day {{d.day_number}} · {{d.date}} {{d.label||''}}</option>}</select></label><button class="secondary" (click)="copy()" [disabled]="draft.unsaved">Copy meals to selected days…</button></div>
    @if(copying){<div class="panel"><h2>Replace meals on selected days</h2>@for(d of trip.days;track d.id){@if(d.id!==selected?.id){<button type="button" class="toggle" [attr.aria-pressed]="copyTargets.has(d.id)" (click)="toggleTarget(d.id)">Day {{d.day_number}} · {{d.date}}</button>}}<button (click)="commitCopy()" [disabled]="!copyTargets.size">Copy day</button></div>}
    <app-meal-editor [meals]="draft.meals" [foods]="foods" [recipes]="recipes" (mutate)="mutate($event)"/>
  }
  @if(tab==='Packing list'){<section class="panel"><h2>Packing list</h2><p>Consolidated ingredient quantities use the saved plan. Save edits before exporting.</p><div class="row"><a class="button" [href]="api.url('/export/trips/'+trip.id+'/packing-list.csv')">Download CSV</a><button class="secondary" (click)="print()">Print</button><button class="secondary" (click)="loadPacking()">Reload list</button></div><div class="table-wrap"><table><thead><tr><th>Food</th><th>Grams</th><th>Servings</th><th>kcal</th><th>Meals</th></tr></thead><tbody>@for(row of packing;track $index){<tr><td>{{row['name']}}</td><td>{{row['quantity_g'] | amount}}</td><td>{{row['servings'] | amount}}</td><td>{{row['kcal'] | amount}}</td><td>{{row['allocation_text']}}</td></tr>}</tbody></table></div></section>}
  @if(tab==='Notes'){<section class="panel"><h2>Trip details & post-trip review</h2><div class="form-grid"><label>Trip name<input [(ngModel)]="tripName"></label><label>Status<select [(ngModel)]="tripStatus"><option value="planned">Planned</option><option value="completed">Completed</option><option value="archived">Archived</option></select></label></div><label>Notes<textarea [(ngModel)]="notes"></textarea></label><button (click)="saveNotes()" [disabled]="draft.unsaved||!tripName.trim()">Save trip details</button><p class="muted">Review notes are retained as reference. Actual consumption tracking is intentionally not implemented.</p></section>
  @if(selected){<section class="panel"><h2>Day {{selected.day_number}} details</h2><div class="form-grid"><label>Day label<input [(ngModel)]="dayLabel"></label><label>Calorie target<input type="number" min="0" [(ngModel)]="dayTarget"></label></div><label>Day notes<textarea [(ngModel)]="dayNotes"></textarea></label><button (click)="saveDay()" [disabled]="draft.unsaved">Save day details</button></section>}}
  }@else{<p>Loading trip…</p>}`})
export class TripComponent implements OnInit,OnDestroy {
  api=inject(ApiService);route=inject(ActivatedRoute);trip?:Trip;summary?:Summary;draft?:DraftStore;selected?:Day;foods:Food[]=[];recipes:Recipe[]=[];
  error='';tab='Overview';normalization='totals';notes='';copying=false;copyTargets=new Set<number>();packing:Record<string,unknown>[]=[];private summaryRequest=0;
  tripName='';tripStatus='planned';dayLabel='';dayNotes='';dayTarget:number|null=null;
  foodAnalytics:{density_scatter:Record<string,unknown>[]}={density_scatter:[]};
  ngOnInit(){void this.load();}
  ngOnDestroy(){this.draft?.dispose();}
  @HostListener('window:beforeunload',['$event']) beforeUnload(event:BeforeUnloadEvent){if(this.hasUnsaved()){event.preventDefault();event.returnValue='';}}
  hasUnsaved(){return !!this.draft?.unsaved||!!this.trip&&(this.notes!==(this.trip.notes??'')||this.tripName!==this.trip.name||this.tripStatus!==this.trip.status)||!!this.selected&&(this.dayLabel!==(this.selected.label??'')||this.dayNotes!==(this.selected.notes??'')||this.dayTarget!==(this.selected.target_kcal===null?null:Number(this.selected.target_kcal)));}
  async load(){try{const id=Number(this.route.snapshot.paramMap.get('id'));[this.trip,this.foods,this.recipes]=await Promise.all([this.api.get<Trip>(`/trips/${id}`),this.api.get<Page<Food>>('/foods?limit=500').then(p=>p.items),this.api.get<Recipe[]>('/recipes')]);this.notes=this.trip.notes??'';this.tripName=this.trip.name;this.tripStatus=this.trip.status;this.activate(this.trip.days[0]);await this.loadSummary();await this.loadPacking();}catch(e){this.error=errorMessage(e);}}
  private storageKey(){return `hiking-draft-${this.trip!.id}-${this.selected!.id}`;}
  activate(day:Day){this.draft?.dispose();this.selected=day;this.dayLabel=day.label??'';this.dayNotes=day.notes??'';this.dayTarget=day.target_kcal===null?null:Number(day.target_kcal);const key=`hiking-draft-${this.trip!.id}-${day.id}`;this.draft=new DraftStore(day.meals,this.trip!.revision,day.id,(revision,meals)=>this.api.put<Trip>(`/trips/${this.trip!.id}/days/${day.id}/meals`,{revision,meals}));
    this.draft.onSaved=t=>{this.trip=t;this.selected=t.days.find(d=>d.id===day.id);void this.loadSummary();void this.loadPacking();};
    this.draft.onChange=()=>{try{if(this.draft?.unsaved)localStorage.setItem(key,JSON.stringify({revision:this.draft.revision,meals:this.draft.meals}));else localStorage.removeItem(key);}catch{/* Storage may be unavailable; in-memory draft remains. */}};
    const cached=localStorage.getItem(key);if(cached&&confirm('Recover an unsaved local draft for this day?')){try{const value=JSON.parse(cached);this.draft.revision=value.revision;this.draft.restore(value.meals);}catch{this.error='Could not read the local draft.';}}
  }
  async selectDay(id:number){await this.draft?.flush();if(this.draft?.unsaved){this.error='Save or resolve this day’s draft before switching days.';return;}if(this.hasUnsaved()&&!confirm('Switch days and discard unsaved day details? Trip details remain in memory.'))return;const day=this.trip?.days.find(d=>d.id===id);if(day)this.activate(day);}
  mutate(change:(m:Meal[])=>void){this.draft?.edit(change);}
  saveError(){return errorMessage(this.draft?.error);}
  async loadSummary(){if(!this.trip)return;const n=++this.summaryRequest;try{const s=await this.api.get<Summary>(`/trips/${this.trip.id}/summary`);if(n===this.summaryRequest)this.summary=s;}catch(e){this.error=errorMessage(e);}}
  async loadPacking(){if(!this.trip)return;try{[this.packing,this.foodAnalytics]=await Promise.all([this.api.get<Record<string,unknown>[]>(`/trips/${this.trip.id}/packing-list`),this.api.get<typeof this.foodAnalytics>(`/trips/${this.trip.id}/food-analytics`)]);}catch(e){this.error=errorMessage(e);}}
  async reload(){if(!confirm('Discard this local draft and reload the saved trip? Download it first if needed.'))return;localStorage.removeItem(this.storageKey());this.draft?.dispose();await this.load();}
  exportDraft(){const blob=new Blob([JSON.stringify({trip_id:this.trip?.id,day_id:this.selected?.id,revision:this.draft?.revision,meals:this.draft?.meals},null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='hiking-unsaved-draft.json';a.click();URL.revokeObjectURL(url);}
  copy(){this.copying=!this.copying;}
  toggleTarget(id:number){if(this.copyTargets.has(id))this.copyTargets.delete(id);else this.copyTargets.add(id);}
  async commitCopy(){try{const t=await this.api.post<Trip>(`/trips/${this.trip!.id}/days/${this.selected!.id}/copy-to-days`,{revision:this.draft!.revision,day_ids:[...this.copyTargets]});this.accept(t);this.copying=false;this.copyTargets.clear();}catch(e){this.error=errorMessage(e);}}
  private accept(t:Trip,resetDay=false){const id=this.selected!.id;const details={label:this.dayLabel,notes:this.dayNotes,target:this.dayTarget};this.trip=t;this.activate(t.days.find(d=>d.id===id)!);if(!resetDay){this.dayLabel=details.label;this.dayNotes=details.notes;this.dayTarget=details.target;}void this.loadSummary();void this.loadPacking();}
  async refresh(){if(!confirm('Replace snapshots with current library nutrition, including the representative template?'))return;try{this.accept(await this.api.post<Trip>(`/trips/${this.trip!.id}/refresh-nutrition`,{revision:this.draft!.revision}));}catch(e){this.error=errorMessage(e);}}
  async saveNotes(){try{const t=await this.api.patch<Trip>(`/trips/${this.trip!.id}`,{revision:this.draft!.revision,notes:this.notes,name:this.tripName,status:this.tripStatus});this.accept(t);}catch(e){this.error=errorMessage(e);}}
  async saveDay(){try{const t=await this.api.patch<Trip>(`/trips/${this.trip!.id}/days/${this.selected!.id}`,{revision:this.draft!.revision,label:this.dayLabel,notes:this.dayNotes,target_kcal:this.dayTarget});this.accept(t,true);}catch(e){this.error=errorMessage(e);}}
  print(){window.print();}
}
