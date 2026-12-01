import '@angular/compiler';
import { expect, it } from 'vitest';
import { canCompare } from './compare.component';
it('requires at least two distinct trips',()=>{expect(canCompare(new Set())).toBe(false);expect(canCompare(new Set([1]))).toBe(false);expect(canCompare(new Set([1,2]))).toBe(true);});
