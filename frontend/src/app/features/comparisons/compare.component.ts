import { formatAmount } from '../../shared/utils/amount';
import { Component, inject, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AmountPipe } from '../../shared/utils/amount';
import { ApiService, errorMessage } from '../../core/services/api.service';
import { Metrics, Trip } from '../../core/models/models';
import { ChartComponent } from '../../shared/components/chart.component';
export interface Comparison {normalization:string;trips:{trip_id:number;name:string;metrics:Metrics|null;by_meal:{meal_type:string;totals:Metrics}[]}[];}
export function canCompare(ids:Set<number>){return ids.size>=2&&ids.size<=20;}
@Component({standalone:true,imports:[FormsModule,AmountPipe,ChartComponent],template:`<h1>Compare trips</h1><p>Compare like with like. Choose the normalization explicitly.</p>@if(error){<p class="error" role="alert">{{error}}</p>}
  <section class="panel"><div class="form-grid">@for(t of trips;track t.id){<button type="button" class="toggle" [attr.aria-pressed]="selected.has(t.id)" (click)="toggle(t.id)">{{t.name}}</button>}@empty{<p>Create at least two saved trips to compare.</p>}</div><div class="row"><label>Normalization<select [(ngModel)]="normalization" (change)="changeNormalization()"><option value="total_trip">Total trip</option><option value="average_calendar_day">Average calendar day</option><option value="representative_hiking_day">Representative hiking day</option></select></label><button (click)="compare()" [disabled]="!valid()||busy">Compare selected trips</button></div></section>
  @if(result){<div class="table-wrap panel"><table><thead><tr><th>Metric</th>@for(t of result.trips;track t.trip_id){<th>{{t.name}}</th>}</tr></thead><tbody>@for(metric of metrics;track metric[0]){<tr><th>{{metric[1]}}</th>@for(t of result.trips;track t.trip_id){<td>{{value(t.metrics,metric[0])===null?'Unknown / not set':(value(t.metrics,metric[0])| amount)}}</td>}</tr>}</tbody></table></div><div class="grid"><section class="panel"><h2>Energy comparison</h2><app-chart label="Normalized calories by trip" [option]="energyChart()"/></section><section class="panel"><h2>Meal distribution</h2><app-chart label="Normalized meal calories by trip" [option]="mealChart()"/></section></div>}`})
export class CompareComponent implements OnInit {
  api=inject(ApiService);trips:Trip[]=[];selected=new Set<number>();normalization='total_trip';result?:Comparison;error='';busy=false;private request=0;
  metrics=[['kcal','Energy (kcal)'],['edible_g','Food weight (g)'],['kcal_per_g','Density (kcal/g)'],['protein_g','Protein (g)'],['carbs_g','Carbs (g)'],['fat_g','Fat (g)']];
  ngOnInit(){void this.api.get<Trip[]>('/trips').then(t=>this.trips=t).catch(e=>this.error=errorMessage(e));}
  toggle(id:number){if(this.selected.has(id))this.selected.delete(id);else this.selected.add(id);this.result=undefined;this.request++;}
  changeNormalization(){this.result=undefined;this.request++;}
  valid(){return canCompare(this.selected);}
  value(m:Metrics|null,k:string){return m?.[k as keyof Metrics]??null;}
  async compare(){if(!this.valid())return;const token=++this.request;this.busy=true;this.error='';try{const r=await this.api.post<Comparison>('/analytics/compare',{trip_ids:[...this.selected],normalization:this.normalization});if(token===this.request)this.result=r;}catch(e){this.error=errorMessage(e);}finally{this.busy=false;}}
  energyChart(){return {tooltip:{trigger:'axis',valueFormatter:(value:unknown)=>formatAmount(value)},xAxis:{type:'category',data:this.result!.trips.map(t=>t.name)},yAxis:{type:'value',axisLabel:{formatter:(value:number)=>formatAmount(value)},name:'kcal'},series:[{type:'bar',data:this.result!.trips.map(t=>t.metrics?.kcal??null),itemStyle:{color:'#477659'}}]};}
  mealChart(){const kinds=[...new Set(this.result!.trips.flatMap(t=>t.by_meal.map(m=>m.meal_type)))];return {tooltip:{trigger:'axis',valueFormatter:(value:unknown)=>formatAmount(value)},legend:{bottom:0},xAxis:{type:'category',data:this.result!.trips.map(t=>t.name)},yAxis:{type:'value',axisLabel:{formatter:(value:number)=>formatAmount(value)},name:'kcal'},series:kinds.map(kind=>({name:kind,type:'bar',stack:'meals',data:this.result!.trips.map(t=>t.by_meal.find(m=>m.meal_type===kind)?.totals.kcal??null)}))};}
}
