import { expect, test } from '@playwright/test';

test('food explorer shares selection and filtering across views and marks missing and overflow nutrients', async ({ page, request }) => {
  const prefix = 'Explorer ' + Date.now();
  const complete = prefix + ' Complete';
  const partial = prefix + ' Partial';
  const records = [
    { name: complete, serving_g: 25, kcal_per_100g: 500, protein_per_100g: 30,
      fat_per_100g: 30, carbs_per_100g: 30, sodium_mg_per_100g: 2300 },
    { name: partial, kcal_per_100g: 360, carbs_per_100g: 90 },
  ];
  for (const data of records) await expect(await request.post('api/foods', { data })).toBeOK();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('foods');
  await page.getByLabel('Search foods', { exact: true }).fill(prefix);
  const tiles = page.getByRole('region', { name: 'Periodic table', exact: true });
  await tiles.getByRole('button', { name: new RegExp(partial) }).click();
  const detail = page.getByRole('complementary', { name: 'Selected food' });
  await expect(detail.getByRole('heading', { name: partial })).toBeFocused();
  await expect(detail.getByText(/Missing Protein, Sodium, Fat/)).toBeVisible();
  await detail.getByLabel('Compare food').selectOption({ label: complete });
  await expect(detail.getByText(/Beyond reference: Sodium 2,300 mg/)).toBeVisible();

  await page.getByRole('button', { name: 'Macro map', exact: true }).click();
  const map = page.getByRole('region', { name: 'Macro map', exact: true });
  await expect(map.getByText(/1 entry omitted/)).toBeVisible();
  await map.getByRole('button', { name: new RegExp(complete) }).press('Enter');
  await expect(detail.getByRole('heading', { name: complete })).toBeVisible();
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await expect(page.getByLabel('Search foods', { exact: true })).toHaveValue(prefix);
  await expect(page.getByRole('button', { name: complete, exact: true, pressed: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('trip and compare keep weight, missing macros and representative scope distinct', async ({ page, request }) => {
  const suffix = Date.now();
  const food = await (await request.post('api/foods', { data: {
    name: 'Weight Oats ' + suffix, kcal_per_100g: 400, carbs_per_100g: 60, fat_per_100g: 10,
  } })).json();
  const template = await (await request.post('api/day-templates', { data: {
    name: 'Snapshot ' + suffix, target_kcal: 500,
    meals: [{ name: 'Breakfast', meal_type: 'breakfast', items: [{ food_id: food.id, quantity_g: 100, packaging_g: 9, water_g: 200 }] }],
  } })).json();
  const trip = await (await request.post('api/trips', { data: {
    name: 'Weight trip ' + suffix, start_date: '2026-09-01', end_date: '2026-09-02', source_template_id: template.id,
  } })).json();

  await page.goto('trips/' + trip.id);
  const weightCards = page.locator('app-weight-summary');
  await expect(weightCards.getByText('218 g', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Meal planner', exact: true }).click();
  await page.getByRole('button', { name: 'Spreadsheet', exact: true }).click();
  await page.getByLabel('packaging_g ' + food.name, { exact: true }).fill('20');
  await expect(page.getByText('120 g', { exact: true })).toBeVisible();
  await expect(page.getByRole('status')).toHaveText('saved');

  await page.getByRole('button', { name: 'Overview', exact: true }).click();
  await page.getByLabel('Show metrics').selectOption('representative_day');
  await expect(weightCards.getByText('109 g', { exact: true })).toBeVisible();
  await expect(page.getByText('Saved representative day · ' + template.name, { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Remaining carried food weight · full trip' })).toBeVisible();
  await expect(page.getByText(/Missing Protein, Sodium/)).toBeVisible();
  await page.getByText('Daily weight values', { exact: true }).click();
  const lastDay = page.getByRole('row').filter({ has: page.getByRole('rowheader', { name: 'Day 2', exact: true }) });
  await expect(lastDay.getByRole('cell')).toHaveText(['0 g', '29 g', '29 g']);

  await page.getByRole('button', { name: 'Packing list', exact: true }).click();
  await expect(page.getByText('29 g', { exact: true })).toBeVisible();
  await expect(page.getByText('229 g', { exact: true })).toBeVisible();

  const saved = await (await request.get('api/trips/' + trip.id)).json();
  const duplicate = await (await request.post('api/trips/' + trip.id + '/duplicate', {
    data: { revision: saved.revision, name: 'Weight copy ' + suffix },
  })).json();
  await page.goto('compare');
  for (const name of [trip.name, duplicate.name]) await page.getByRole('button', { name, exact: true }).click();
  await page.getByLabel('Normalization').selectOption('representative_hiking_day');
  await page.getByRole('button', { name: 'Compare selected trips' }).click();
  const weightRow = page.getByRole('row', { name: /Packed food \(g\)/ });
  await expect(weightRow.getByRole('cell')).toHaveText(['109', '109']);
  await expect(page.getByRole('checkbox', { name: trip.name })).toBeChecked();
  await expect(page.getByText(/2 entries omitted/)).toBeVisible();
});
