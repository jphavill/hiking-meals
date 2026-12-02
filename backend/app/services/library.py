from datetime import datetime, timezone

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db.models import Food


def get(db: Session, model, record_id):
    obj = db.get(model, record_id)
    if obj is None:
        raise HTTPException(404, f"{model.__name__} {record_id} not found.")
    return obj


def active(db, model, record_id):
    obj = get(db, model, record_id)
    if obj.archived_at is not None:
        raise HTTPException(422, f"{model.__name__} {record_id} is archived. Choose an active item.")
    return obj


def archive(db, model, record_id):
    obj = get(db, model, record_id)
    obj.archived_at = datetime.now(timezone.utc)
    db.flush()
    return {"archived": True}


def list_foods(db, q, sort, descending, limit, offset, archived):
    query = select(Food)
    if not archived:
        query = query.where(Food.archived_at.is_(None))
    if q:
        query = query.where(Food.name.ilike(f"%{q}%"))
    total = db.scalar(select(func.count()).select_from(query.subquery()))
    if sort == "macros_per_serving":
        columns = [nutrient * Food.serving_g / 100 for nutrient in
                   (Food.protein_per_100g, Food.carbs_per_100g, Food.fat_per_100g)]
    elif sort.endswith("_per_serving"):
        columns = [getattr(Food, sort.replace("_per_serving", "_per_100g")) * Food.serving_g / 100]
    else:
        columns = [getattr(Food, sort)]
    ordering = [column.desc() if descending else column.asc() for column in columns]
    query = query.order_by(*ordering, Food.id).limit(limit).offset(offset)
    return {"items": db.scalars(query).all(), "total": total, "limit": limit, "offset": offset}


def create_food(db, data):
    food = Food(**data.model_dump())
    db.add(food)
    db.flush()
    return food


def patch_food(db, food_id, data):
    food = get(db, Food, food_id)
    for key, value in data.model_dump(exclude_unset=True).items():
        setattr(food, key, value)
    db.flush()
    return food
