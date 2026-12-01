import '@angular/compiler';
import { afterEach, expect, it, vi } from 'vitest';
import { MealEditorComponent } from './meal-editor.component';
import { Meal } from '../../core/models/models';

afterEach(()=>vi.unstubAllGlobals());
it('arrow navigation focuses/selects the next table cell',()=>{
  const focus=vi.fn(),select=vi.fn(),querySelector=vi.fn(()=>({focus,select}));vi.stubGlobal('document',{querySelector});
  const component=new MealEditorComponent();const preventDefault=vi.fn();component.navigate({key:'ArrowDown',preventDefault} as unknown as KeyboardEvent,0,0,1);
  expect(querySelector).toHaveBeenCalledWith('[data-cell="0-1-1"]');expect(focus).toHaveBeenCalled();expect(select).toHaveBeenCalled();expect(preventDefault).toHaveBeenCalled();
});
it('gram and serving controls mutate the same meal data without binary multiplication drift',()=>{
  const component=new MealEditorComponent();const meals:Meal[]=[{name:'Snacks',meal_type:'snacks',items:[{id:1,food_id:1,recipe_id:null,name:'Food',quantity_g:1,packaging_g:0,water_g:0,nutrition_snapshot:{name:'Food',serving_g:'0.2',per100:{kcal:100}}}]}];component.meals=meals;component.units['1']='serving';component.mutate.subscribe(change=>change(meals));component.quantity(0,0,0.1);expect(meals[0].items[0].quantity_g).toBe(0.02);component.setWeight(0,0,'quantity_g',5);expect(component.displayQuantity(meals[0].items[0])).toBe(25);
});
