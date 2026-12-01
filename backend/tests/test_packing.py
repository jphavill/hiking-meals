import csv
from decimal import Decimal as D
from io import StringIO

from tests.test_planning import create_food, template_trip


def test_packing_and_exports(client):
    _, _, trip = template_trip(client)
    rows = client.get(f"/api/trips/{trip['id']}/packing-list").json()
    assert len(rows) == 1
    assert D(rows[0]['quantity_g']) == 300
    assert D(rows[0]['servings']) == 10
    assert D(rows[0]['kcal']) == 1800
    assert len(rows[0]['meal_allocation']) == 3
    response = client.get(f"/api/export/trips/{trip['id']}")
    assert response.json()['schema_version'] == 1
    assert len(response.json()['trip']['days']) == 3
    exported = client.get(f"/api/export/trips/{trip['id']}/packing-list.csv")
    assert list(csv.DictReader(StringIO(exported.text)))[0]['name'] == 'Peanuts'


def test_recipe_expansion_uses_snapshot_not_edited_ingredients(client):
    food = create_food(client)
    recipe = client.post('/api/recipes', json={'name': 'Mix', 'ingredients': [{'food_id': food['id'], 'quantity_g': 200}]}).json()
    trip = client.post('/api/trips', json={'name': 'One day', 'start_date': '2026-01-01', 'end_date': '2026-01-01'}).json()
    response = client.put(f"/api/trips/{trip['id']}/days/{trip['days'][0]['id']}/meals", json={'revision': 1, 'meals': [
        {'name': 'Lunch', 'meal_type': 'lunch', 'items': [{'recipe_id': recipe['id'], 'quantity_g': 50, 'packaging_g': 5, 'water_g': 200}]}]})
    assert response.status_code == 200, response.text
    other = create_food(client, name='Oats', kcal_per_100g=400)
    client.patch(f"/api/recipes/{recipe['id']}", json={'ingredients': [{'food_id': other['id'], 'quantity_g': 100}]})
    rows = client.get(f"/api/trips/{trip['id']}/packing-list").json()
    assert rows[0]['name'] == 'Peanuts'
    assert D(rows[0]['kcal']) == 300
    assert D(rows[0]['packaging_g']) == 5
    s = client.get(f"/api/trips/{trip['id']}/summary").json()
    assert D(s['totals']['edible_g']) == 50
    assert D(s['totals']['water_g']) == 200
    assert D(s['totals']['kcal_per_g']) == 6


def test_csv_formula_injection_escaped(client):
    food = create_food(client, name='=DANGEROUS()')
    t = client.post('/api/day-templates', json={'name': 'Day', 'meals': [{'meal_type':'snacks','name':'Snacks','items':[{'food_id':food['id'],'quantity_g':10}]}]}).json()
    trip = client.post('/api/trips', json={'name':'CSV', 'start_date':'2026-01-01','end_date':'2026-01-01','source_template_id':t['id']}).json()
    assert "'=DANGEROUS()" in client.get(f"/api/export/trips/{trip['id']}/packing-list.csv").text
