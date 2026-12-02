from decimal import Decimal as D

from app.db.models import Food
from app.services.nutrition import aggregate, food_composition, metrics, scale


def test_crud_validation_and_pagination(client):
    assert client.post("/api/foods", json={"name": " ", "serving_g": 0}).status_code == 422
    assert client.post("/api/foods", json={"name": "bad", "fat_per_100g": -1}).status_code == 422
    food = client.post("/api/foods", json={"name": "Oats", "kcal_per_100g": "389", "serving_g": "40"}).json()
    assert food["kcal_per_100g"] == "389"
    assert client.get("/api/foods?q=Oat").json()["total"] == 1
    assert client.patch(f'/api/foods/{food["id"]}', json={"name": None}).status_code == 422
    assert client.patch(f'/api/foods/{food["id"]}', json={"notes": "Trail staple"}).json()["notes"] == "Trail staple"
    assert client.delete(f'/api/foods/{food["id"]}').status_code == 200
    assert client.get("/api/foods").json()["total"] == 0
    assert client.get("/api/foods?archived=true").json()["total"] == 1


def test_decimal_and_unknowns():
    food = Food(kcal_per_100g=D("333.33333333"), protein_per_100g=D("1.2"))
    result = scale(food_composition(food), D("0.12345678"))
    assert result["kcal"] == D("0.411522599995884774")
    assert result["fat_g"] is None
    assert aggregate([result, result])["fat_g"] is None
    assert metrics([], D(0))["kcal_per_g"] is None


def test_labeled_calories_preserved_fallback_only_when_missing():
    food = Food(kcal_per_100g=D(500), protein_per_100g=D(10), carbs_per_100g=D(20), fat_per_100g=D(5))
    assert food_composition(food)["kcal"] == 500
    food.kcal_per_100g = None
    assert food_composition(food)["kcal"] == 165


def test_serving_and_gram_entry_use_server_decimal_conversion(client):
    response = client.post('/api/foods', json={'name':'Label', 'serving_g':'25', 'nutrition_basis':'serving',
        'kcal_per_100g':'100', 'protein_per_100g':'2.5'})
    assert response.status_code == 201, response.text
    food = response.json()
    assert D(food['kcal_per_100g']) == 400
    assert D(food['protein_per_100g']) == 10
    assert 'nutrition_basis' not in food
    assert client.post('/api/foods', json={'name':'Missing serving', 'nutrition_basis':'serving', 'kcal_per_100g':100}).status_code == 422
    result = client.patch(f"/api/foods/{food['id']}", json={'nutrition_basis':'gram','kcal_per_100g':'3.33'}).json()
    assert D(result['kcal_per_100g']) == 333
