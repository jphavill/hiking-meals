from decimal import Decimal as D

from tests.test_imports import payload, preview
from tests.test_planning import create_food


def test_matching_does_not_overwrite_historical_macros_or_template_nutrition(client):
    food = create_food(client, name='Oats', kcal_per_100g=500)
    p = preview(client)
    assert p['rows'][0]['food_id'] == food['id']
    assert p['rows'][2]['food_id'] == food['id']
    response = client.post('/api/imports/commit', json=payload(p))
    assert response.status_code == 201, response.text
    result = response.json()
    assert D(result['summary']['representative_day']['totals']['kcal']) == 240
    template = client.get(f"/api/day-templates/{result['template_id']}").json()
    assert D(template['totals']['kcal']) == 240
    assert template['totals']['protein_g'] is None
    assert D(client.get(f"/api/foods/{food['id']}").json()['kcal_per_100g']) == 500


def test_library_nutrition_requires_explicit_choice(client):
    food = create_food(client, name='Oats', kcal_per_100g=500)
    data = payload(preview(client))
    data['rows'][0].update(food_id=food['id'], kcal=None, use_library_nutrition=True)
    reconciliation = client.post('/api/imports/reconcile', json={'rows':data['rows']})
    assert reconciliation.status_code == 200, reconciliation.text
    assert D(reconciliation.json()['full_trip']['kcal']) == 1600
    response = client.post('/api/imports/commit', json=data)
    assert response.status_code == 201, response.text
    assert D(response.json()['summary']['totals']['kcal']) == 1600
