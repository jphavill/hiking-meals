import { AmountInput } from '../utils/amount-input';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AmountPipe } from '../utils/amount';
import { CdkDragDrop, DragDropModule } from '@angular/cdk/drag-drop';
import { Food, Meal, MealItem, Recipe } from '../../core/models/models';
import { keyed } from '../utils/draft-store';
import { draftTotals, moveItem, pasteQuantities } from '../utils/editor';
import { grams } from '../utils/quantity';
import { foodComposition, measure } from '../utils/nutrition-view';
import { DayTargets, LiveNutritionComponent } from './live-nutrition.component';

@Component({selector:'app-meal-editor',standalone:true,imports: [AmountInput, FormsModule,AmountPipe,DragDropModule,LiveNutritionComponent],
  styles:[`.meal>summary{cursor:pointer;font-size:1.1rem}.cdk-drop-list{min-height:48px}.cdk-drag-preview{background:white;padding:10px;box-shadow:0 3px 12px #0003}.cdk-drag-placeholder{opacity:.25}`],
  template:`<div class="toolbar no-print"><div class="tabs"><button type="button" [class.active]="mode==='visual'" (click)="mode='visual'">Visual builder</button><button type="button" [class.active]="mode==='table'" (click)="mode='table'">Spreadsheet</button></div>
    <input aria-label="Filter planned foods" [(ngModel)]="filter" placeholder="Filter planned foods…"></div>
    @if(error){<p class="error" role="alert">{{error}}</p>}
    <div class="nutrition-layout">
    <div><div cdkDropListGroup>@for(meal of meals; track $index; let mi=$index){
      @let total = mealTotal(meal);
      <details class="meal" open><summary><strong>{{meal.name}}</strong> · {{meal.items.length}} items</summary><div class="toolbar no-print"><div class="row"><label>Meal name<input [ngModel]="meal.name" (ngModelChange)="renameMeal(mi,$event)"></label><label>Meal type<select [ngModel]="meal.meal_type" (ngModelChange)="setMealType(mi,$event)">@for(t of mealTypes;track t){<option [value]="t">{{t}}</option>}</select></label></div><div class="row"><button class="secondary" type="button" (click)="sort(mi)">Sort A–Z</button><button class="secondary" type="button" (click)="duplicateMeal(mi)">Duplicate meal</button><button class="secondary" type="button" (click)="removeMeal(mi)">Remove meal</button></div></div>
      <p class="muted">{{measure(total.kcal, 'kcal')}} · {{measure(total.edible_g, 'g')}} edible ·
        @if (total.missingPackaging) {
          {{measure(total.knownPackaging, 'g')}} recorded packaging · {{total.missingPackaging}} unknown
        } @else { {{measure(total.packaging_g, 'g')}} packaging }
      </p>
      @if(mode==='visual'){
        <div cdkDropList [cdkDropListData]="mi" (cdkDropListDropped)="drop($event)">
        @for(item of meal.items; track item.localKey || item.id || $index; let ii=$index){@if(matches(item)){
          <div class="item" cdkDrag><span class="handle" cdkDragHandle aria-label="Drag item">⠿</span><div class="item-name"><strong>{{item.name}}</strong><div class="muted">{{item.nutrition_snapshot.per100['kcal'] | amount:'?'}} kcal / 100 g</div></div>
          <label>Quantity<input aria-label="Item quantity" type="number" min="0" step="any" [ngModel]="displayQuantity(item)" (ngModelChange)="quantity(mi,ii,$event)"></label>
          <select aria-label="Quantity unit" [ngModel]="unit(item)" (ngModelChange)="units[key(item)]=$event"><option value="g">g</option><option value="serving" [disabled]="!item.nutrition_snapshot.serving_g">servings</option></select>
          <button class="secondary no-print" type="button" (click)="duplicateItem(mi,ii)" aria-label="Duplicate item">Copy</button><button class="secondary no-print" type="button" (click)="remove(mi,ii)" aria-label="Remove item">×</button></div>
        }}</div>
      }@else{<div class="table-wrap"><table><thead><tr><th>Food / recipe</th><th>Grams</th><th>Packaging g</th><th>Trail water g</th><th></th></tr></thead><tbody>
        @for(item of meal.items; track item.localKey || item.id || $index; let ii=$index){@if(matches(item)){
        <tr><td>{{item.name}}</td>@for(field of weightFields; track field; let ci=$index){<td><input [attr.aria-label]="field+' '+item.name" [attr.data-cell]="mi+'-'+ii+'-'+ci" type="number" min="0" step="any" [ngModel]="item[field]" (ngModelChange)="setWeight(mi,ii,field,$event)" (paste)="paste($event,mi,ii,ci)" (keydown)="navigate($event,mi,ii,ci)"></td>}
        <td><button type="button" class="secondary" (click)="remove(mi,ii)" aria-label="Remove item">×</button></td></tr>
        }}</tbody></table></div>}
      <div class="row no-print"><input [attr.aria-label]="'Search foods for '+meal.name" [ngModel]="searches[mi]||''" (ngModelChange)="searches[mi]=$event" placeholder="Find food or recipe…">
        <select [attr.aria-label]="'Food picker for '+meal.name" [ngModel]="selections[mi]||''" (ngModelChange)="selections[mi]=$event"><option value="">Choose item</option>
        <optgroup label="Foods">@for(food of foodChoices(mi); track food.id){<option [value]="'f'+food.id">{{food.name}}</option>}</optgroup>
        <optgroup label="Recipes">@for(recipe of recipeChoices(mi); track recipe.id){<option [value]="'r'+recipe.id">{{recipe.name}}</option>}</optgroup></select>
        <button type="button" (click)="add(mi)" [disabled]="!selections[mi]">Add item</button></div></details>
    }</div><button type="button" class="secondary no-print" (click)="addMeal()">+ Add meal group</button>
    @if(mode==='table'){<p class="muted">Paste tab-separated grams / packaging / trail-water values starting in the grams column. Arrow keys navigate cells. Tab moves normally.</p>}</div>
    <aside class="nutrition-aside"><app-live-nutrition [totals]="totals()" [targets]="targets"/></aside>
    </div>`})
export class MealEditorComponent {
  @Input() meals:Meal[]=[];@Input() foods:Food[]=[];@Input() recipes:Recipe[]=[];
  @Input() targets:DayTargets={};
  @Output() mutate=new EventEmitter<(meals:Meal[])=>void>();
  mode='visual';filter='';error='';searches:Record<number,string>={};selections:Record<number,string>={};units:Record<string,'g'|'serving'>={};
  weightFields=['quantity_g','packaging_g','water_g'] as const;
  mealTypes=['breakfast','lunch','dinner','snacks','other'];
  readonly measure = measure;
  renameMeal(index:number,name:string){if(!name.trim()){this.error='A meal name is required.';return;}this.mutate.emit(ms=>ms[index].name=name);}
  setMealType(index:number,type:string){this.mutate.emit(ms=>ms[index].meal_type=type);}
  key(i:MealItem){return i.localKey||String(i.id);}
  unit(i:MealItem){return this.units[this.key(i)]||'g';}
  totals(){return draftTotals(this.meals);}
  mealTotal(meal:Meal){return draftTotals([meal]);}
  matches(i:MealItem){return i.name.toLowerCase().includes(this.filter.toLowerCase());}
  foodChoices(mi:number){return this.foods.filter(f=>f.name.toLowerCase().includes((this.searches[mi]||'').toLowerCase()));}
  recipeChoices(mi:number){return this.recipes.filter(r=>r.name.toLowerCase().includes((this.searches[mi]||'').toLowerCase()));}
  displayQuantity(i:MealItem){return this.unit(i)==='g'?Number(i.quantity_g):Number(i.quantity_g)/Number(i.nutrition_snapshot.serving_g);}
  quantity(mi:number,ii:number,value:number){try{const i=this.meals[mi].items[ii];const q=grams(value,this.unit(i),i.nutrition_snapshot.serving_g===null?null:Number(i.nutrition_snapshot.serving_g));this.mutate.emit(ms=>ms[mi].items[ii].quantity_g=q);}catch(e){this.error=(e as Error).message;}}
  setWeight(mi:number,ii:number,field:typeof this.weightFields[number],value:number){if(value===null||!Number.isFinite(value)||value<0){this.error='Enter a nonnegative weight.';return;}this.mutate.emit(ms=>ms[mi].items[ii][field]=value);}
  add(mi:number){const selected=this.selections[mi];const recipe=selected[0]==='r'?this.recipes.find(r=>r.id===Number(selected.slice(1))):null;const food=selected[0]==='f'?this.foods.find(f=>f.id===Number(selected.slice(1))):null;if(!food&&!recipe)return;
    const snapshot=food?{name:food.name,serving_g:food.serving_g,per100:foodComposition(food)}:{name:recipe!.name,serving_g:recipe!.default_portion_g,per100:recipe!.per_100g};
    const i:MealItem={food_id:food?.id??null,recipe_id:recipe?.id??null,quantity_g:snapshot.serving_g||100,packaging_g:0,water_g:0,name:snapshot.name,nutrition_snapshot:snapshot};
    this.mutate.emit(ms=>ms[mi].items.push(keyed([{meal_type:'',name:'',items:[i]}])[0].items[0]));}
  remove(mi:number,ii:number){this.mutate.emit(ms=>ms[mi].items.splice(ii,1));}
  removeMeal(mi:number){this.mutate.emit(ms=>ms.splice(mi,1));}
  addMeal(){this.mutate.emit(ms=>ms.push({meal_type:'other',name:'Extra meal',items:[]}));}
  duplicateItem(mi:number,ii:number){this.mutate.emit(ms=>{const i=structuredClone(ms[mi].items[ii]);delete i.id;delete i.localKey;ms[mi].items.push(keyed([{meal_type:'',name:'',items:[i]}])[0].items[0]);});}
  duplicateMeal(mi:number){this.mutate.emit(ms=>{const m=structuredClone(ms[mi]);delete m.id;for(const i of m.items){delete i.id;delete i.localKey;}m.name+=' (copy)';ms.push(keyed([m])[0]);});}
  sort(mi:number){this.mutate.emit(ms=>ms[mi].items.sort((a,b)=>a.name.localeCompare(b.name)));}
  drop(event:CdkDragDrop<number>){if(this.filter){this.error='Clear the filter before dragging.';return;}this.mutate.emit(ms=>moveItem(ms,event.previousContainer.data,event.previousIndex,event.container.data,event.currentIndex));}
  paste(event:ClipboardEvent,mi:number,ii:number,ci:number){const text=event.clipboardData?.getData('text')||'';if(ci!==0||!/[\t\n]/.test(text))return;event.preventDefault();try{const draft=structuredClone(this.meals);pasteQuantities(draft,mi,ii,text);this.mutate.emit(ms=>pasteQuantities(ms,mi,ii,text));}catch(e){this.error=(e as Error).message;}}
  navigate(event:KeyboardEvent,mi:number,ii:number,ci:number){let row=ii,col=ci;if(event.key==='ArrowDown')row++;else if(event.key==='ArrowUp')row--;else if(event.key==='ArrowLeft')col--;else if(event.key==='ArrowRight')col++;else return;const target=document.querySelector<HTMLInputElement>(`[data-cell="${mi}-${row}-${col}"]`);if(target){event.preventDefault();target.focus();target.select();}}
}
