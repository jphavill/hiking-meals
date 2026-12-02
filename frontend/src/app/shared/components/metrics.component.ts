import { Component, Input } from '@angular/core';
import { AmountPipe } from '../utils/amount';
import { Metrics, Numeric } from '../../core/models/models';
@Component({selector:'app-metrics',standalone:true,imports:[AmountPipe],template:`@if(values){<div class="stats">@for(card of cards;track card[0]){<div class="stat"><span class="muted">{{card[1]}}</span><strong>{{value(card[0]) === null ? 'Unknown' : (value(card[0]) | amount)}}</strong><span class="muted">{{card[2]}}</span></div>}</div>}`})
export class MetricsComponent {
  @Input() values:Metrics|null=null;
  cards=[['kcal','Energy','kcal'],['edible_g','Edible food','grams'],['kcal_per_g','Calorie density','kcal / g'],['protein_g','Protein','grams'],['carbs_g','Carbs','grams'],['fat_g','Fat','grams']];
  value(key:string):Numeric{return this.values?.[key as keyof Metrics]??null;}
}
