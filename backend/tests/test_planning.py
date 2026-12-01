from decimal import Decimal as D

import pytest


def create_food(client, **overrides):
    response = client.post('/api/foods', json={"name": "Peanuts", "serving_g": "30", "kcal_per_100g": "600",
        "protein_per_100g": "25", "carbs_per_100g": "20", "fat_per_100g": "50", **overrides})
    assert response.status_code == 201, response.text
    return response.json()


def template_trip(client):
    food = create_food(client)
    meals = [{"meal_type": "breakfast", "name": "Trail breakfast", "items": [{"food_id": food['id'], "quantity_g": "100"}]}]
    template = client.post('/api/day-templates', json={"name": "Big hiking day", "meals": meals}).json()
    response = client.post('/api/trips', json={"name": "Highlands", "start_date": "2026-07-01", "end_date": "2026-07-03", "source_template_id": template['id']})
    assert response.status_code == 201, response.text
    return food, template, response.json()


def test_recipes_and_portions(client):
    food = create_food(client)
    response = client.post('/api/recipes', json={"name": "Trail mix", "default_portion_g": "50", "ingredients": [{"food_id": food['id'], "quantity_g": "200"}]})
    assert response.status_code == 201, response.text
    recipe = response.json()
    assert D(recipe['nutrition']['kcal']) == 1200
    assert D(recipe['portion']['kcal']) == 300
    assert D(recipe['per_100g']['protein_g']) == 25
    assert client.post('/api/recipes', json={"name": "bad", "ingredients": [{"recipe_id": recipe['id'], "quantity_g": 100}]}).status_code == 422


def test_template_isolation_averages_and_snapshot_stability(client):
    food, template, trip = template_trip(client)
    day = trip['days'][0]
    item = day['meals'][0]['items'][0]
    response = client.put(f"/api/trips/{trip['id']}/days/{day['id']}/meals", json={"revision": 1, "meals": [
        {"meal_type": "breakfast", "name": "Light day", "items": [{"id": item['id'], "food_id": food['id'], "quantity_g": 50}]}]})
    assert response.status_code == 200, response.text
    updated = response.json()
    assert D(updated['days'][1]['meals'][0]['items'][0]['quantity_g']) == 100
    summary = client.get(f"/api/trips/{trip['id']}/summary").json()
    assert D(summary['totals']['kcal']) == 1500
    assert D(summary['daily_average']['kcal']) == 500
    assert D(summary['representative_day']['totals']['kcal']) == 600
    client.patch(f"/api/foods/{food['id']}", json={"kcal_per_100g": "100"})
    assert D(client.get(f"/api/trips/{trip['id']}/summary").json()['totals']['kcal']) == 1500
    # Editing grams keeps the original snapshot, not the latest library value.
    new_item = updated['days'][0]['meals'][0]['items'][0]
    client.put(f"/api/trips/{trip['id']}/days/{day['id']}/meals", json={"revision": 2, "meals": [
        {"meal_type": "breakfast", "name": "Light day", "items": [{"id": new_item['id'], "food_id": food['id'], "quantity_g": 60}]}]})
    assert D(client.get(f"/api/trips/{trip['id']}/summary").json()['totals']['kcal']) == 1560
    assert client.post(f"/api/trips/{trip['id']}/refresh-nutrition", json={"revision": 3}).status_code == 200
    refreshed = client.get(f"/api/trips/{trip['id']}/summary").json()
    assert D(refreshed['totals']['kcal']) == 260
    assert D(refreshed['representative_day']['totals']['kcal']) == 100
    assert D(client.get(f"/api/day-templates/{template['id']}").json()['meals'][0]['items'][0]['quantity_g']) == 100


def test_atomic_replacement_stale_revisions_and_day_ownership(client):
    food, _, trip = template_trip(client)
    day_id = trip['days'][0]['id']
    path = f"/api/trips/{trip['id']}/days/{day_id}/meals"
    invalid = {"revision": 1, "meals": [{"meal_type": "lunch", "name": "Bad", "items": [
        {"food_id": food['id'], "quantity_g": 1}, {"food_id": 99999, "quantity_g": 1}]}]}
    assert client.put(path, json=invalid).status_code == 404
    assert client.get(f"/api/trips/{trip['id']}").json()['revision'] == 1
    assert D(client.get(f"/api/trips/{trip['id']}/summary").json()['totals']['kcal']) == 1800
    assert client.put(path, json={"revision": 1, "meals": []}).status_code == 200
    conflict = client.put(path, json={"revision": 1, "meals": []})
    assert conflict.status_code == 409
    assert conflict.json()['error']['code'] == 'stale_revision'
    assert client.put(f"/api/trips/{trip['id']}/days/999/meals", json={"revision": 2, "meals": []}).status_code == 404


def test_copy_duplicate_archive_and_comparison(client):
    _, _, trip = template_trip(client)
    response = client.post(f"/api/trips/{trip['id']}/days/{trip['days'][0]['id']}/copy-to-days", json={"revision": 1, "day_ids": [trip['days'][1]['id']]})
    assert response.status_code == 200, response.text
    duplicate = client.post(f"/api/trips/{trip['id']}/duplicate", json={"revision": 2}).json()
    assert duplicate['id'] != trip['id']
    assert duplicate['days'][0]['meals'][0]['items'][0]['id'] != trip['days'][0]['meals'][0]['items'][0]['id']
    for mode, expected in [('total_trip', 1800), ('average_calendar_day', 600), ('representative_hiking_day', 600)]:
        comparison = client.post('/api/analytics/compare', json={"trip_ids": [trip['id'], duplicate['id']], "normalization": mode})
        assert comparison.status_code == 200, comparison.text
        assert D(comparison.json()['trips'][0]['metrics']['kcal']) == expected
    assert client.delete(f"/api/trips/{trip['id']}?revision=3").status_code == 200
    assert len(client.get('/api/trips').json()) == 1


@pytest.mark.parametrize('quantity', [-1, 'NaN', 'Infinity'])
def test_invalid_quantities(client, quantity):
    food, _, trip = template_trip(client)
    assert client.put(f"/api/trips/{trip['id']}/days/{trip['days'][0]['id']}/meals", json={"revision": 1, "meals": [
        {"meal_type": "snacks", "name": "Snack", "items": [{"food_id": food['id'], "quantity_g": quantity}]}]}).status_code == 422
