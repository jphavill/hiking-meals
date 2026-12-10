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
  await expect(page.getByLabel(`quantity_g ${food.name}`,{exact:true})).toHaveValue('75.0');await page.getByLabel(`quantity_g ${food.name}`,{exact:true}).fill('100');
  await expect(page.getByRole('status')).toHaveText('saved');await page.reload();await page.getByRole('button',{name:'Meal planner',exact:true}).click();
  await expect(page.getByLabel('Item quantity',{exact:true})).toHaveValue('100.0');await page.getByRole('button',{name:'Copy meals to selected days…',exact:true}).click();await page.getByRole('button',{name:/Day 2/}).click();const copied=page.waitForResponse(r=>r.url().endsWith('/copy-to-days')&&r.status()===200);await page.getByRole('button',{name:'Copy day',exact:true}).click();await copied;
  const id=Number(tripUrl.split('/').pop());const original=await (await request.get(`api/trips/${id}`)).json();const duplicateResponse=await request.post(`api/trips/${id}/duplicate`,{data:{revision:original.revision,name:`E2E Copy ${suffix}`}});expect(duplicateResponse.status()).toBe(201);const duplicate=await duplicateResponse.json();
  await page.goto('compare');await page.getByRole('button',{name:`E2E Trail ${suffix}`,exact:true}).click();await page.getByRole('button',{name:`E2E Copy ${suffix}`,exact:true}).click();await page.getByRole('combobox',{name:'Normalization',exact:true}).selectOption('average_calendar_day');await page.getByRole('button',{name:'Compare selected trips',exact:true}).click();
  await expect(page.getByRole('cell',{name:'400',exact:true}).first()).toBeVisible();
  expect(duplicate.id).not.toBe(id);
});

test('import workbook → correct → reconcile → atomic commit',async({page,request})=>{
  const libraryFoodName = 'E2E Import Match ' + Date.now();
  const libraryFood = await request.post('api/foods', {
    data: {name: libraryFoodName, serving_g: '50', kcal_per_100g: '450'},
  });
  await expect(libraryFood).toBeOK();
  await page.goto('imports');await page.getByLabel('Workbook',{exact:true}).setInputFiles('e2e/fixtures/sections.xlsx');
  await expect(page.getByRole('heading',{name:/2. Preview/})).toBeVisible();await page.getByLabel('Trip name',{exact:true}).fill(`E2E Import ${Date.now()}`);await page.getByLabel('Start date',{exact:true}).fill('2026-08-01');await page.getByLabel('End date',{exact:true}).fill('2026-08-02');
  const fullTrip=page.getByRole('region',{name:'Full Trip',exact:true});
  const representative=page.getByRole('region',{name:'Representative Day',exact:true});
  await expect(fullTrip.getByRole('table').getByRole('columnheader',{name:'Weight g'})).toBeVisible();
  await expect(fullTrip.getByRole('columnheader',{name:'Nutrition source'})).toHaveCount(1);
  await expect(fullTrip.getByLabel('Imported food name')).toHaveCount(2);
  await expect(representative.getByLabel('Imported food name')).toHaveCount(1);
  await expect(page.getByLabel('Import calendar day',{exact:true})).toHaveCount(0);
  await expect(representative.getByText('240.0 kcal',{exact:true})).toBeVisible();
  await expect(representative.getByText('60.0 g',{exact:true})).toBeVisible();
  await expect(representative.getByText('4.0 kcal/g',{exact:true})).toBeVisible();
  const oats = fullTrip.getByRole('row').filter({hasText:'Synthetic Cape Breton layout row 3'});
  await expect(oats.getByText('row 3', {exact:true})).toBeVisible();
  const nutritionSource = oats.getByRole('switch', {name:'Use library nutrition for Example oats'});
  const match = oats.getByRole('combobox', {name:'Match library food'});
  await match.selectOption({label:'Create food'});
  await expect(nutritionSource).toBeDisabled();
  await expect(nutritionSource).toHaveText('Worksheet');
  await expect(oats.getByText(/Original:/)).toHaveCount(0);
  const protein = oats.getByLabel('protein_g row 1', {exact:true});
  await expect(protein).toHaveClass(/unknown-macro/);
  await protein.fill('0');
  await expect(protein).not.toHaveClass(/unknown-macro/);
  await protein.clear();
  await expect(protein).toHaveClass(/unknown-macro/);
  await fullTrip.getByText('Workbook notes (1)', {exact:true}).click();
  await expect(fullTrip.getByText(/Formula cache missing/)).toBeVisible();

  await page.getByLabel('quantity_g row 2',{exact:true}).fill('100');await page.getByLabel('kcal row 2',{exact:true}).fill('600');
  await match.selectOption({label: libraryFoodName});
  await nutritionSource.press('Space');
  await expect(nutritionSource).toHaveAttribute('aria-checked','true');
  await expect(nutritionSource).toHaveText('Library');
  await page.getByRole('button',{name:'Recalculate corrected totals',exact:true}).click();
  await expect(fullTrip.getByText('1,500.0 kcal',{exact:true})).toBeVisible();
  await nutritionSource.click();
  await expect(nutritionSource).toHaveAttribute('aria-checked','false');
  await expect(fullTrip.getByText('Worksheet totals',{exact:true})).toBeVisible();
  await nutritionSource.click();
  await match.selectOption({label:'Create food'});
  await expect(nutritionSource).toBeDisabled();
  await expect(nutritionSource).toHaveAttribute('aria-checked','false');
  const duplicate=page.getByRole('button',{name:'I intend to create a duplicate import.'});if(await duplicate.count())await duplicate.click();
  await page.getByRole('button',{name:'Recalculate corrected totals',exact:true}).click();
  await expect(fullTrip.getByText('Reconciled totals',{exact:true})).toBeVisible();
  await expect(fullTrip.getByText('1,400.0 kcal',{exact:true})).toBeVisible();
  await expect(fullTrip.getByText('300.0 g',{exact:true})).toBeVisible();
  await expect(fullTrip.getByText('4.7 kcal/g',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:/I reviewed both sections/}).click();await page.getByRole('button',{name:'4. Commit import atomically',exact:true}).click();
  await expect(page).toHaveURL(/\/trips\/\d+/);await expect(page.getByRole('heading',{name:/E2E Import/})).toBeVisible();
  const summary=await (await request.get(`api/trips/${page.url().split('/').pop()}/summary`)).json();
  expect(summary.by_day.map((day:{totals:Record<string,string>})=>[Number(day.totals.kcal),Number(day.totals.edible_g)]))
    .toEqual([[700,150],[700,150]]);
  await page.getByRole('combobox',{name:'Show metrics',exact:true}).selectOption('representative_day');await expect(page.getByText('240 kcal',{exact:true}).first()).toBeVisible();
});

test('template UI creates independent days with distinct representative and average metrics',async({page,request})=>{
  const suffix=Date.now();const food=await (await request.post('api/foods',{data:{name:`E2E Template food ${suffix}`,kcal_per_100g:400,serving_g:25}})).json();
  await page.goto('templates');await page.getByRole('button',{name:'+ New template',exact:true}).click();await page.getByLabel('Name',{exact:true}).fill(`E2E Template ${suffix}`);
  await page.getByLabel('Food picker for Breakfast',{exact:true}).selectOption(`f${food.id}`);await page.getByRole('button',{name:'Add item',exact:true}).first().click();await page.getByRole('button',{name:'Save template',exact:true}).click();
  await expect(page.getByRole('heading',{name:`E2E Template ${suffix}`,exact:true})).toBeVisible();await page.goto('./');await page.getByRole('button',{name:'+ Create trip',exact:true}).click();
  await page.getByLabel('Trip name',{exact:true}).fill(`E2E From template ${suffix}`);await page.getByLabel('Start date',{exact:true}).fill('2026-09-01');await page.getByLabel('End date',{exact:true}).fill('2026-09-02');await page.getByRole('combobox',{name:'Representative day',exact:true}).selectOption({label:`E2E Template ${suffix}`});await page.getByRole('button',{name:'Create plan',exact:true}).click();await expect(page).toHaveURL(/\/trips\/\d+/);
  await page.getByRole('button',{name:'Meal planner',exact:true}).click();await page.getByLabel('Item quantity',{exact:true}).fill('50');await expect(page.getByRole('status')).toHaveText('saved');
  const id=Number(page.url().split('/').pop());await page.getByRole('combobox',{name:'Planned day',exact:true}).selectOption({label:'Day 2 · 2026-09-02'});await expect(page.getByLabel('Item quantity',{exact:true})).toHaveValue('25.0');
  const summary=await (await request.get(`api/trips/${id}/summary`)).json();expect(Number(summary.totals.kcal)).toBe(300);expect(Number(summary.daily_average.kcal)).toBe(150);expect(Number(summary.representative_day.totals.kcal)).toBe(100);
});

test('library displays and edits nutrition per serving', async ({page, request}) => {
  const name = 'Serving label ' + Date.now();
  const response = await request.post('api/foods', {data: {
    name, serving_g: '20', nutrition_basis: 'serving',
    protein_per_100g: '5', carbs_per_100g: '0', fat_per_100g: '3'
  }});
  expect(response.ok()).toBeTruthy();
  await page.goto('foods');
  await page.getByRole('button', {name: 'Table', exact: true}).click();
  await page.getByLabel('Search foods', {exact: true}).fill(name);
  const table = page.getByRole('region', {name: 'Table', exact: true});
  const row = table.getByRole('row').filter({hasText: name});
  const cells = row.getByRole('cell');
  await expect(cells.nth(3)).toHaveText('5.0');
  await expect(cells.nth(4)).toHaveText('0');
  await expect(cells.nth(5)).toHaveText('3.0');
  await row.getByRole('button', {name, exact: true}).click();
  await page.getByRole('button', {name: 'Edit food', exact: true}).click();
  await expect(page.getByLabel('Protein (g)', {exact: true})).toHaveValue('5.0');
  await page.getByLabel('Protein (g)', {exact: true}).fill('4.5');
  await page.getByRole('button', {name: 'Save food'}).click();
  await expect(cells.nth(3)).toHaveText('4.5');

  await expect(cells).toHaveCount(6);
  const deleteFood = row.getByRole('button', {name: 'Delete ' + name, exact: true});
  await expect(deleteFood).toHaveCSS('opacity', '0');
  await row.getByRole('button', {name, exact: true}).hover();
  await expect(deleteFood).toHaveCSS('opacity', '1');
  page.once('dialog', dialog => dialog.accept());
  await deleteFood.click();
  await expect(row).toHaveCount(0);
  await expect(table.getByText('No foods match your search and filters.')).toBeVisible();
});

test('library sorts by the selected column and reverses on a second click', async ({page, request}) => {
  const prefix = 'Sorting ' + Date.now();
  const names = ['Alpha', 'Bravo', 'Charlie'].map(name => `${prefix} ${name}`);
  const portions = [
    {serving_g: 40, kcal_per_100g: 125, protein_per_100g: 5, carbs_per_100g: 10, fat_per_100g: 10},
    {serving_g: 10, kcal_per_100g: 300, protein_per_100g: 10, carbs_per_100g: 30, fat_per_100g: 50},
    {serving_g: 20, kcal_per_100g: 175, protein_per_100g: 15, carbs_per_100g: 8, fat_per_100g: 15},
  ];
  for (const [index, portion] of portions.entries()) {
    const response = await request.post('api/foods', {data: {name: names[index], ...portion}});
    expect(response.ok()).toBeTruthy();
  }
  await page.goto('foods');
  await page.getByRole('button', {name: 'Table', exact: true}).click();
  await page.getByLabel('Search foods', {exact: true}).fill(prefix);
  const table = page.getByRole('region', {name: 'Table', exact: true});
  await page.getByRole('combobox', {name: 'Sort by', exact: true}).selectOption({label: 'Name'});
  await table.getByRole('button', {name: 'Food', exact: true}).click();
  const rows = table.getByRole('rowheader').getByRole('button', {name: new RegExp(`^${prefix}`)});
  await expect(rows).toHaveText([names[2], names[1], names[0]]);

  const headerBounds = () => table.getByRole('columnheader').evaluateAll(headers => headers.map(header => {
    const {x, width} = header.getBoundingClientRect();
    return {x, width};
  }));
  const initialBounds = await headerBounds();
  const ascendingOrders = [
    ['Food', [0, 1, 2]],
    ['kcal', [1, 2, 0]],
    ['Serving', [1, 2, 0]],
    ['kcal / g', [0, 2, 1]],
    ['Protein', [1, 0, 2]],
    ['Carbs', [2, 1, 0]],
    ['Fats', [2, 0, 1]],
  ] as const;
  await expect(table.getByRole('columnheader').getByRole('button'))
    .toHaveText(ascendingOrders.map(([label]) => label === 'Food' ? /^Food\s*↓$/ : label));
  for (const [label, order] of ascendingOrders) {
    const header = table.getByRole('columnheader', {name: label, exact: true});
    const button = header.getByRole('button', {name: label, exact: true});
    await button.click();
    await expect(header).toHaveAttribute('aria-sort', 'ascending');
    await expect(header).toContainText('↑');
    await expect(rows).toHaveText(order.map(index => names[index]));
    expect(await headerBounds()).toEqual(initialBounds);

    await button.click();
    await expect(header).toHaveAttribute('aria-sort', 'descending');
    await expect(header).toContainText('↓');
    await expect(rows).toHaveText([...order].reverse().map(index => names[index]));
    expect(await headerBounds()).toEqual(initialBounds);
    await expect(page.locator('th[aria-sort]')).toHaveCount(1);
  }
});
