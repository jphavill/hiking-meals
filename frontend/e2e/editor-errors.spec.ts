import { test, expect } from '@playwright/test';

test('save errors preserve the shared draft, retry succeeds, and conflicts do not overwrite',async({page,request})=>{
  const suffix=Date.now();
  const food=await (await request.post('api/foods',{data:{name:`E2E Retry ${suffix}`,kcal_per_100g:400,serving_g:50}})).json();
  const trip=await (await request.post('api/trips',{data:{name:`E2E Error ${suffix}`,start_date:'2026-01-01',end_date:'2026-01-01'}})).json();
  await page.goto(`trips/${trip.id}`);await page.getByRole('button',{name:'Meal planner',exact:true}).click();
  let fail=true;await page.route(`**/api/trips/${trip.id}/days/*/meals`,async route=>{if(fail)await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:{message:'Simulated connection failure'}})});else await route.continue();});
  await page.getByLabel('Food picker for Breakfast',{exact:true}).selectOption(`f${food.id}`);await page.getByRole('button',{name:'Add item',exact:true}).first().click();
  await page.getByLabel('Item quantity',{exact:true}).fill('75');await expect(page.getByRole('status')).toHaveText('error');
  await page.getByRole('button',{name:'Spreadsheet',exact:true}).click();await expect(page.getByLabel(`quantity_g ${food.name}`,{exact:true})).toHaveValue('75.0');
  fail=false;await page.getByRole('button',{name:'Retry save',exact:true}).click();await expect(page.getByRole('status')).toHaveText('saved');
  const saved=await (await request.get(`api/trips/${trip.id}`)).json();await request.patch(`api/trips/${trip.id}`,{data:{revision:saved.revision,notes:'Changed in another tab'}});
  await page.getByLabel(`quantity_g ${food.name}`,{exact:true}).fill('90');await expect(page.getByRole('status')).toHaveText('conflict');await expect(page.getByLabel(`quantity_g ${food.name}`,{exact:true})).toHaveValue('90');
  const after=await (await request.get(`api/trips/${trip.id}`)).json();expect(Number(after.days[0].meals[0].items[0].quantity_g)).toBe(75);
});

test('food per-serving form and recipe reuse',async({page})=>{
  const suffix=Date.now();await page.goto('foods');await page.getByRole('button',{name:'+ Add food',exact:true}).click();
  await page.getByLabel('Name',{exact:true}).fill(`E2E Form ${suffix}`);await page.getByLabel('Serving weight (g)',{exact:true}).fill('25');
  await page.getByLabel('Calories (kcal)',{exact:true}).fill('100');
  await page.getByRole('button',{name:'Save food',exact:true}).click();await page.getByRole('button',{name:'Table',exact:true}).click();await page.getByLabel('Search foods',{exact:true}).fill(`E2E Form ${suffix}`);await expect(page.getByRole('row').filter({has:page.getByRole('button',{name:`E2E Form ${suffix}`,exact:true})}).getByRole('cell',{name:'100.0',exact:true})).toBeVisible();
  await page.goto('recipes');await page.getByRole('button',{name:'+ New recipe',exact:true}).click();await page.getByLabel('Name',{exact:true}).fill(`E2E Recipe ${suffix}`);await page.getByLabel('Default portion (g)',{exact:true}).fill('50');
  await page.getByRole('button',{name:'+ Ingredient',exact:true}).click();await page.getByRole('combobox',{name:'Ingredient',exact:true}).selectOption({label:`E2E Form ${suffix}`});await page.getByLabel('Grams',{exact:true}).fill('100');
  await expect(page.getByRole('heading',{name:'Live recipe nutrition'})).toBeVisible();
  await expect(page.getByText('400 kcal',{exact:true}).first()).toBeVisible();
  await page.getByRole('button',{name:'Save recipe',exact:true}).click();await expect(page.getByRole('heading',{name:`E2E Recipe ${suffix}`,exact:true})).toBeVisible();await expect(page.locator('section').filter({has:page.getByRole('heading',{name:`E2E Recipe ${suffix}`,exact:true})}).getByText(/Portion kcal: 200/)).toBeVisible();
});
