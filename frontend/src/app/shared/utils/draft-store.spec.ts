import { afterEach, describe, expect, it, vi } from 'vitest';
import { DraftStore } from './draft-store';
import { Meal, Trip } from '../../core/models/models';
const meals=():Meal[]=>[{meal_type:'breakfast',name:'Breakfast',items:[{id:1,food_id:1,recipe_id:null,quantity_g:100,packaging_g:0,water_g:0,name:'Oats',nutrition_snapshot:{name:'Oats',serving_g:50,per100:{kcal:400}}}]}];
const response=(ms:Meal[],revision=2):Trip=>({id:1,name:'Trail',start_date:'2026-01-01',end_date:'2026-01-01',revision,status:'planned',notes:null,source_template_id:null,days:[{id:1,day_number:1,date:'2026-01-01',label:null,notes:null,target_kcal:null,meals:ms}]});
afterEach(()=>vi.useRealTimers());
describe('shared editor draft',()=>{
  it('debounces both editing modes through one state and supports undo',async()=>{
    vi.useFakeTimers();const save=vi.fn(async()=>response(meals()));const state=new DraftStore(meals(),1,1,save);
    state.edit(ms=>ms[0].items[0].quantity_g=50);state.edit(ms=>ms[0].items[0].quantity_g=60);
    expect(state.status).toBe('dirty');await vi.advanceTimersByTimeAsync(650);expect(save).toHaveBeenCalledTimes(1);expect(state.status).toBe('saved');
    state.undo();expect(state.meals[0].items[0].quantity_g).toBe(50);state.dispose();
  });
  it('preserves changes made during save and rebases IDs before serial retry',async()=>{
    let resolve!:(trip:Trip)=>void;const save=vi.fn().mockImplementationOnce(()=>new Promise<Trip>(r=>resolve=r)).mockResolvedValue(response(meals(),3));
    const state=new DraftStore(meals(),1,1,save);state.edit(ms=>ms[0].items[0].quantity_g=50);const flight=state.flush();state.edit(ms=>ms[0].items[0].quantity_g=75);
    const returned=meals();returned[0].items[0].id=99;resolve(response(returned));await flight;
    expect(state.meals[0].items[0].quantity_g).toBe(75);expect(save.mock.calls[1][0]).toBe(2);expect(save.mock.calls[1][1][0].items[0].id).toBe(99);state.dispose();
  });
  it('retains failed edits, retries network errors and blocks stale-revision retries',async()=>{
    const save=vi.fn().mockRejectedValueOnce({status:500}).mockResolvedValue(response(meals()));const state=new DraftStore(meals(),1,1,save);
    state.edit(ms=>ms[0].items[0].quantity_g=42);await state.flush();expect(state.status).toBe('error');expect(state.unsaved).toBe(true);expect(state.meals[0].items[0].quantity_g).toBe(42);
    await state.flush();expect(state.status).toBe('saved');state.dispose();
    const conflict=new DraftStore(meals(),1,1,vi.fn().mockRejectedValue({status:409}));conflict.edit(()=>{});await conflict.flush();expect(conflict.status).toBe('conflict');conflict.retry();expect(conflict.unsaved).toBe(true);conflict.dispose();
  });
});
