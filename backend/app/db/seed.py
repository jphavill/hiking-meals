"""Opt-in example library; never automatically seed or overwrite user data."""
from sqlalchemy import select

from app.db.models import Food
from app.db.session import SessionLocal
from app.schemas.foods import FoodCreate
from app.services.library import create_food


def seed():
    examples = [
        {'name':'Rolled oats (example)', 'category':'Grains', 'serving_g':'40', 'kcal_per_100g':'379', 'protein_per_100g':'13.2', 'carbs_per_100g':'67.7', 'fat_per_100g':'6.5'},
        {'name':'Peanut butter (example)', 'category':'Nuts', 'serving_g':'32', 'kcal_per_100g':'588', 'protein_per_100g':'25', 'carbs_per_100g':'20', 'fat_per_100g':'50'},
        {'name':'Olive oil (example)', 'category':'Fats', 'serving_g':'14', 'kcal_per_100g':'884', 'protein_per_100g':'0', 'carbs_per_100g':'0', 'fat_per_100g':'100'},
    ]
    with SessionLocal.begin() as db:
        for food in examples:
            if not db.scalar(select(Food.id).where(Food.name == food['name'])):
                create_food(db, FoodCreate(**food, notes='Illustrative values. Replace with your product label.'))


if __name__ == '__main__':
    seed()
