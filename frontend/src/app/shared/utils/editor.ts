import { Meal } from '../../core/models/models';
export function moveItem(meals:Meal[],fromMeal:number,fromIndex:number,toMeal:number,toIndex:number){
  const [item]=meals[fromMeal].items.splice(fromIndex,1);meals[toMeal].items.splice(toIndex,0,item);
}
export function pasteQuantities(meals:Meal[],mealIndex:number,itemIndex:number,text:string){
  const rows=text.trim().split(/\r?\n/).map(r=>r.split('\t'));
  const values=rows.map(c=>c.map(v=>{const n=Number(v);if(v.trim()===''||!Number.isFinite(n)||n<0)throw new Error('Paste nonnegative grams, packaging and water columns only.');return n;}));
  values.forEach((cols,r)=>{const item=meals[mealIndex]?.items[itemIndex+r];if(!item)throw new Error('Paste exceeds the items in this meal.');if(cols.length>3)throw new Error('Paste at most three columns.');});
  values.forEach((cols,r)=>cols.forEach((value,c)=>{meals[mealIndex].items[itemIndex+r][(['quantity_g','packaging_g','water_g'] as const)[c]]=value;}));
}
export function draftTotals(meals:Meal[]){
  const result:Record<string,number|null>={kcal:0,protein_g:0,carbs_g:0,fat_g:0,edible_g:0};
  for(const m of meals)for(const i of m.items){result['edible_g']!+=Number(i.quantity_g);for(const n of ['kcal','protein_g','carbs_g','fat_g']){
    const value=i.nutrition_snapshot.per100[n];if(value===null||value===undefined)result[n]=null;
    else if(result[n]!==null)result[n]!+=Number(value)*Number(i.quantity_g)/100;
  }}return result;
}
