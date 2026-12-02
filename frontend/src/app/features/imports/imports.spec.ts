import '@angular/compiler';
import { expect, it } from 'vitest';
import { importTotals, ImportRow } from './imports.component';
it('reconciles representative and full-trip quantities separately and preserves unknowns',()=>{
  const rows=[{section:'full_trip',kcal:100,quantity_g:30,excluded:false},{section:'full_trip',kcal:null,quantity_g:10,excluded:false},{section:'representative_day',kcal:250,quantity_g:60,excluded:false}] as ImportRow[];
  expect(importTotals(rows, 'full_trip')).toEqual({kcal: null, grams: '40', kcalPerGram: null});
  expect(importTotals(rows, 'representative_day')).toEqual({kcal: '250', grams: '60', kcalPerGram: '4.1666666666666666667'});
});

it('uses included calorie and gram totals to calculate section density', () => {
  const rows = [
    {section: 'full_trip', kcal: '0.1', quantity_g: '0.2', excluded: false},
    {section: 'full_trip', kcal: '0.2', quantity_g: '0.1', excluded: false},
    {section: 'full_trip', kcal: null, quantity_g: '10', excluded: true},
  ] as ImportRow[];
  expect(importTotals(rows, 'full_trip')).toEqual({kcal: '0.3', grams: '0.3', kcalPerGram: '1'});
  expect(importTotals(rows, 'representative_day')).toEqual({kcal: '0', grams: '0', kcalPerGram: null});
});
