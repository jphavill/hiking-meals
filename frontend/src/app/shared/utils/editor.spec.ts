import { expect, it } from 'vitest';
import { Meal } from '../../core/models/models';
import { draftTotals, moveItem, pasteQuantities } from './editor';
const ms=():Meal[]=>[{meal_type:'snacks',name:'Snacks',items:[1,2].map(id=>({id,food_id:id,recipe_id:null,quantity_g:100,packaging_g:0,water_g:0,name:'Nuts',nutrition_snapshot:{name:'Nuts',serving_g:25,per100:{kcal:600,protein_g:null,carbs_g:20,fat_g:50}}}))},{meal_type:'lunch',name:'Lunch',items:[]}];
it('pastes tab separated weights atomically and moves across meals',()=>{
  const meals=ms();pasteQuantities(meals,0,0,'50\t2\n75\t3');expect(meals[0].items[1].quantity_g).toBe(75);
  expect(()=>pasteQuantities(meals,0,0,'20\n-2')).toThrow();expect(meals[0].items[0].quantity_g).toBe(50);
  moveItem(meals,0,0,1,0);expect(meals[1].items[0].packaging_g).toBe(2);
});
it('shows unknown macros instead of zero',()=>{expect(draftTotals(ms())['protein_g']).toBeNull();expect(draftTotals(ms())['kcal']).toBe(1200);});
