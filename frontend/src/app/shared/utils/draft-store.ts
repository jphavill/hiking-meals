import { Meal, mealPayload, Trip } from '../../core/models/models';

export type SaveStatus = 'clean' | 'dirty' | 'saving' | 'saved' | 'error' | 'conflict';
type Save = (revision: number, meals: ReturnType<typeof mealPayload>) => Promise<Trip>;
const clone = <T>(value: T): T => structuredClone(value);
let sequence=0;
const localKey=()=>globalThis.crypto?.randomUUID?.()??`${Date.now()}-${sequence++}-${Math.random().toString(36).slice(2)}`;
export function keyed(meals: Meal[]): Meal[] {
  return clone(meals).map(m=>({...m,items:m.items.map(i=>({...i,localKey:i.localKey??localKey()}))}));
}

/** Shared, framework-independent state for both editing modes. Only one request may run at a time. */
export class DraftStore {
  meals: Meal[]; status: SaveStatus = 'clean'; error: unknown; revision: number;
  private generation=0; private savedGeneration=0; private timer?: ReturnType<typeof setTimeout>;
  private flight?: Promise<void>; private history: Meal[][]=[]; private disposed=false;
  onChange: () => void = () => {}; onSaved: (trip: Trip) => void = () => {};
  constructor(meals: Meal[], revision: number, private dayId: number, private saveRequest: Save, private delay=650) {
    this.meals=keyed(meals);this.revision=revision;
  }
  get unsaved(){return this.generation!==this.savedGeneration || this.status==='saving';}
  get canUndo(){return this.history.length>0;}
  edit(change: (meals: Meal[])=>void){
    this.history.push(clone(this.meals));if(this.history.length>50)this.history.shift();
    change(this.meals);this.changed();
  }
  private changed(){this.generation++;if(this.status!=='conflict')this.status='dirty';this.onChange();
    clearTimeout(this.timer);if(this.status!=='conflict')this.timer=setTimeout(()=>void this.flush(),this.delay);}
  undo(){const previous=this.history.pop();if(previous){this.meals=previous;this.changed();}}
  async flush():Promise<void>{
    clearTimeout(this.timer);
    if(this.flight){await this.flight;if(this.status==='dirty')await this.flush();return;}
    if(!this.unsaved || this.status==='conflict' || this.disposed)return;
    const generation=this.generation;const sent=clone(this.meals);
    this.status='saving';this.onChange();
    this.flight=(async()=>{
      try{
        const trip=await this.saveRequest(this.revision,mealPayload(sent));
        if(this.disposed)return;
        this.revision=trip.revision;
        const savedDay=trip.days.find(d=>d.id===this.dayId)!;
        const ids=new Map<string,number>();
        sent.forEach((m,mi)=>m.items.forEach((i,ii)=>{const id=savedDay.meals[mi]?.items[ii]?.id;if(id)ids.set(i.localKey!,id);}));
        // Rebase IDs without overwriting edits made while the request was in flight.
        for(const meals of [this.meals,...this.history])for(const m of meals)for(const item of m.items){
          const id=ids.get(item.localKey!);if(id)item.id=id;else delete item.id;
        }
        sent.forEach((m,mi)=>m.items.forEach((sentItem,ii)=>{
          const current=this.meals.flatMap(m=>m.items).find(i=>i.localKey===sentItem.localKey);
          const saved=savedDay.meals[mi]?.items[ii];
          if(current&&saved&&current.food_id===saved.food_id&&current.recipe_id===saved.recipe_id){current.nutrition_snapshot=clone(saved.nutrition_snapshot);current.name=saved.name;}
        }));
        this.savedGeneration=generation;this.status=this.generation===generation?'saved':'dirty';this.error=null;
        this.onSaved(trip);
      }catch(e){this.error=e;this.status=(e as {status?:number}).status===409?'conflict':'error';}
      finally{this.flight=undefined;this.onChange();}
    })();
    await this.flight;
    if((this.status as SaveStatus)==='dirty'&&!this.disposed)await this.flush();
  }
  retry(){if(this.status!=='conflict')void this.flush();}
  restore(meals:Meal[]){this.meals=keyed(meals);this.changed();}
  dispose(){this.disposed=true;clearTimeout(this.timer);}
}
