import { Meal } from '../../core/models/models';
import { reading, sumNutrition } from './nutrition-view';
export function moveItem(meals:Meal[],fromMeal:number,fromIndex:number,toMeal:number,toIndex:number){
  const [item]=meals[fromMeal].items.splice(fromIndex,1);meals[toMeal].items.splice(toIndex,0,item);
}
export function pasteQuantities(meals:Meal[],mealIndex:number,itemIndex:number,text:string){
  const rows=text.trim().split(/\r?\n/).map(r=>r.split('\t'));
  const values=rows.map(c=>c.map(v=>{const n=Number(v);if(v.trim()===''||!Number.isFinite(n)||n<0)throw new Error('Paste nonnegative grams, packaging and water columns only.');return n;}));
  values.forEach((cols,r)=>{const item=meals[mealIndex]?.items[itemIndex+r];if(!item)throw new Error('Paste exceeds the items in this meal.');if(cols.length>3)throw new Error('Paste at most three columns.');});
  values.forEach((cols,r)=>cols.forEach((value,c)=>{meals[mealIndex].items[itemIndex+r][(['quantity_g','packaging_g','water_g'] as const)[c]]=value;}));
}
export function draftTotals(meals: Meal[]) {
  const items = meals.flatMap(meal => meal.items);
  const nutrition = sumNutrition(items.map(item => ({ values: item.nutrition_snapshot.per100, grams: item.quantity_g })));
  const edible = items.reduce((sum, item) => sum + Number(item.quantity_g), 0);
  let packaging = 0;
  let missingPackaging = 0;
  for (const item of items) {
    const grams = reading(item.packaging_g);
    if (grams === null) missingPackaging++;
    else packaging += grams;
  }
  return {
    ...nutrition,
    edible_g: edible,
    packaging_g: missingPackaging ? null : packaging,
    knownPackaging: packaging,
    missingPackaging,
  };
}
