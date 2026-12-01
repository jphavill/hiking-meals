import '@angular/compiler';
import { expect, it } from 'vitest';
import { importTotals, ImportRow } from './imports.component';
it('reconciles representative and full-trip quantities separately and preserves unknowns',()=>{
  const rows=[{section:'full_trip',kcal:100,quantity_g:30,excluded:false},{section:'full_trip',kcal:null,quantity_g:10,excluded:false},{section:'representative_day',kcal:250,quantity_g:60,excluded:false}] as ImportRow[];
  expect(importTotals(rows,'full_trip')).toEqual({kcal:null,grams:40});expect(importTotals(rows,'representative_day')).toEqual({kcal:250,grams:60});
});
