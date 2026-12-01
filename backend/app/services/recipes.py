from sqlalchemy import select

from app.db.models import Food, Recipe, RecipeIngredient
from app.services.library import active, get
from app.services.nutrition import ZERO, aggregate, food_composition, metrics, present, scale, snapshot_values


def recipe_composition(recipe):
    weight = sum((i.quantity_g for i in recipe.ingredients), ZERO)
    nutrition = aggregate(scale(food_composition(i.food), i.quantity_g) for i in recipe.ingredients)
    per100 = {key: value * 100 / weight if value is not None and weight else None
              for key, value in nutrition.items()}
    return per100, weight, nutrition


def composition_snapshot(db, food_id, recipe_id, allow_archived=False):
    lookup = get if allow_archived else active
    if food_id is not None:
        food = lookup(db, Food, food_id)
        return snapshot_values({"name": food.name, "category": food.category, "serving_g": food.serving_g,
                                "per100": food_composition(food), "ingredients": None})
    recipe = lookup(db, Recipe, recipe_id)
    per100, weight, _ = recipe_composition(recipe)
    return snapshot_values({"name": recipe.name, "category": "Recipe", "serving_g": recipe.default_portion_g,
                            "per100": per100, "ingredients": [
        {"food_id": i.food_id, "name": i.food.name, "category": i.food.category,
         "grams_per_100g": i.quantity_g * 100 / weight, "serving_g": i.food.serving_g,
         "per100": food_composition(i.food)} for i in recipe.ingredients]})


def recipe_out(recipe):
    per100, weight, _ = recipe_composition(recipe)
    return {"id": recipe.id, "name": recipe.name, "description": recipe.description,
            "default_portion_g": str(recipe.default_portion_g) if recipe.default_portion_g is not None else None,
            "notes": recipe.notes, "archived_at": recipe.archived_at,
            "ingredients": recipe.ingredients,
            "nutrition": present(metrics([scale(per100, weight)], weight)), "per_100g": present(per100),
            "portion": present(scale(per100, recipe.default_portion_g)) if recipe.default_portion_g else None}


def list_recipes(db):
    return [recipe_out(r) for r in db.scalars(select(Recipe).where(Recipe.archived_at.is_(None)).order_by(Recipe.name))]


def write_recipe(db, data, recipe_id=None):
    values = data.model_dump(exclude_unset=recipe_id is not None)
    ingredients = values.pop("ingredients", None)
    if ingredients is not None:
        for item in ingredients:
            active(db, Food, item["food_id"])
    recipe = get(db, Recipe, recipe_id) if recipe_id else Recipe()
    for key, value in values.items():
        setattr(recipe, key, value)
    if ingredients is not None:
        recipe.ingredients = [RecipeIngredient(**i, sort_order=n) for n, i in enumerate(ingredients)]
    db.add(recipe)
    db.flush()
    db.expire(recipe, ["ingredients"])
    return recipe_out(recipe)
