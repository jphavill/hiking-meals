import { test, expect } from '@playwright/test';

test('create trip → edit both modes → save → reload → copy → compare',async({page,request})=>{
  const suffix=Date.now();
  const food=await (await request.post('api/foods',{data:{name:`E2E Oats ${suffix}`,serving_g:'50',kcal_per_100g:'400',protein_per_100g:'10',carbs_per_100g:'60',fat_per_100g:'10'}})).json();
  await page.goto('./');await page.getByRole('button',{name:'+ Create trip',exact:true}).click();
  await page.getByLabel('Trip name',{exact:true}).fill(`E2E Trail ${suffix}`);await page.getByLabel('Start date',{exact:true}).fill('2026-07-01');await page.getByLabel('End date',{exact:true}).fill('2026-07-02');await page.getByRole('button',{name:'Create plan',exact:true}).click();
  await expect(page).toHaveURL(/\/trips\/\d+/);const tripUrl=page.url();
  const jsonLink = page.getByRole('link', {name: 'Export JSON'});
  const jsonUrl = await jsonLink.evaluate((link: HTMLAnchorElement) => link.href);
  const jsonExport = await request.get(jsonUrl);
  expect(jsonExport).toBeOK();
  expect(jsonExport.headers()['content-type']).toContain('application/json');
  await page.getByRole('button', {name:'Packing list', exact:true}).click();
  const csvLink = page.getByRole('link', {name: 'Download CSV'});
  const csvUrl = await csvLink.evaluate((link: HTMLAnchorElement) => link.href);
  const csvExport = await request.get(csvUrl);
  expect(csvExport).toBeOK();
  expect(csvExport.headers()['content-type']).toContain('text/csv');
  await page.getByRole('button',{name:'Meal planner',exact:true}).click();
  await page.getByLabel('Food picker for Breakfast',{exact:true}).selectOption(`f${food.id}`);await page.getByRole('button',{name:'Add item',exact:true}).first().click();
  await page.getByLabel('Item quantity',{exact:true}).fill('75');await page.getByRole('button',{name:'Spreadsheet',exact:true}).click();
  await expect(page.getByLabel(`quantity_g ${food.name}`,{exact:true})).toHaveValue('75');await page.getByLabel(`quantity_g ${food.name}`,{exact:true}).fill('100');
  await expect(page.getByRole('status')).toHaveText('saved');await page.reload();await page.getByRole('button',{name:'Meal planner',exact:true}).click();
  await expect(page.getByLabel('Item quantity',{exact:true})).toHaveValue('100');await page.getByRole('button',{name:'Copy meals to selected days…',exact:true}).click();await page.getByRole('checkbox',{name:/Day 2/}).check();const copied=page.waitForResponse(r=>r.url().endsWith('/copy-to-days')&&r.status()===200);await page.getByRole('button',{name:'Copy day',exact:true}).click();await copied;
  const id=Number(tripUrl.split('/').pop());const original=await (await request.get(`api/trips/${id}`)).json();const duplicateResponse=await request.post(`api/trips/${id}/duplicate`,{data:{revision:original.revision,name:`E2E Copy ${suffix}`}});expect(duplicateResponse.status()).toBe(201);const duplicate=await duplicateResponse.json();
  await page.goto('compare');await page.getByRole('checkbox',{name:`E2E Trail ${suffix}`,exact:true}).check();await page.getByRole('checkbox',{name:`E2E Copy ${suffix}`,exact:true}).check();await page.getByRole('combobox',{name:'Normalization',exact:true}).selectOption('average_calendar_day');await page.getByRole('button',{name:'Compare selected trips',exact:true}).click();
  await expect(page.getByRole('cell',{name:'400',exact:true}).first()).toBeVisible();
  expect(duplicate.id).not.toBe(id);
});

test('import workbook → correct → reconcile → atomic commit',async({page})=>{
  await page.goto('imports');await page.getByLabel('Workbook',{exact:true}).setInputFiles('e2e/fixtures/sections.xlsx');
  await expect(page.getByRole('heading',{name:/2. Preview/})).toBeVisible();await page.getByLabel('Trip name',{exact:true}).fill(`E2E Import ${Date.now()}`);await page.getByLabel('Start date',{exact:true}).fill('2026-08-01');await page.getByLabel('End date',{exact:true}).fill('2026-08-02');
  await page.getByLabel('Import calendar day',{exact:true}).first().fill('1');await page.getByLabel('Import calendar day',{exact:true}).nth(1).fill('2');
  await page.getByLabel('quantity_g row 2',{exact:true}).fill('100');await page.getByLabel('kcal row 2',{exact:true}).fill('600');
  const duplicate=page.getByRole('checkbox',{name:'I intend to create a duplicate import.'});if(await duplicate.count())await duplicate.check();
  await page.getByRole('button',{name:'Recalculate corrected totals',exact:true}).click();await page.getByRole('checkbox',{name:/I reviewed both sections/}).check();await page.getByRole('button',{name:'4. Commit import atomically',exact:true}).click();
  await expect(page).toHaveURL(/\/trips\/\d+/);await expect(page.getByRole('heading',{name:/E2E Import/})).toBeVisible();
  await page.getByRole('combobox',{name:'Show metrics',exact:true}).selectOption('representative_day');await expect(page.getByText('240',{exact:true}).first()).toBeVisible();
});

test('template UI creates independent days with distinct representative and average metrics',async({page,request})=>{
  const suffix=Date.now();const food=await (await request.post('api/foods',{data:{name:`E2E Template food ${suffix}`,kcal_per_100g:400,serving_g:25}})).json();
  await page.goto('templates');await page.getByRole('button',{name:'+ New template',exact:true}).click();await page.getByLabel('Name',{exact:true}).fill(`E2E Template ${suffix}`);
  await page.getByLabel('Food picker for Breakfast',{exact:true}).selectOption(`f${food.id}`);await page.getByRole('button',{name:'Add item',exact:true}).first().click();await page.getByRole('button',{name:'Save template',exact:true}).click();
  await expect(page.getByRole('heading',{name:`E2E Template ${suffix}`,exact:true})).toBeVisible();await page.goto('./');await page.getByRole('button',{name:'+ Create trip',exact:true}).click();
  await page.getByLabel('Trip name',{exact:true}).fill(`E2E From template ${suffix}`);await page.getByLabel('Start date',{exact:true}).fill('2026-09-01');await page.getByLabel('End date',{exact:true}).fill('2026-09-02');await page.getByRole('combobox',{name:'Representative day',exact:true}).selectOption({label:`E2E Template ${suffix}`});await page.getByRole('button',{name:'Create plan',exact:true}).click();await expect(page).toHaveURL(/\/trips\/\d+/);
  await page.getByRole('button',{name:'Meal planner',exact:true}).click();await page.getByLabel('Item quantity',{exact:true}).fill('50');await expect(page.getByRole('status')).toHaveText('saved');
  const id=Number(page.url().split('/').pop());await page.getByRole('combobox',{name:'Planned day',exact:true}).selectOption({label:'Day 2 · 2026-09-02'});await expect(page.getByLabel('Item quantity',{exact:true})).toHaveValue('25');
  const summary=await (await request.get(`api/trips/${id}/summary`)).json();expect(Number(summary.totals.kcal)).toBe(300);expect(Number(summary.daily_average.kcal)).toBe(150);expect(Number(summary.representative_day.totals.kcal)).toBe(100);
});
