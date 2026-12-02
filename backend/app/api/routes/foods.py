from typing import Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.db.models import Food
from app.db.session import get_db
from app.schemas.foods import FoodCreate, FoodOut, FoodPage, FoodPatch
from app.services import library

router = APIRouter(prefix="/foods", tags=["foods"])


@router.get("", response_model=FoodPage)
def list_foods(q: str = "",
               sort: Literal["name", "kcal_per_100g", "serving_g", "protein_per_100g",
                             "kcal_per_serving", "protein_per_serving", "carbs_per_serving",
                             "fat_per_serving", "macros_per_serving"] = "name",
               descending: bool = False, limit: int = Query(50, ge=1, le=500),
               offset: int = Query(0, ge=0), archived: bool = False, db: Session = Depends(get_db)):
    return library.list_foods(db, q, sort, descending, limit, offset, archived)


@router.post("", response_model=FoodOut, status_code=201)
def create(data: FoodCreate, db: Session = Depends(get_db, scope='function')):
    return library.create_food(db, data)


@router.get("/{food_id}", response_model=FoodOut)
def retrieve(food_id: int, db: Session = Depends(get_db)):
    return library.get(db, Food, food_id)


@router.patch("/{food_id}", response_model=FoodOut)
def patch(food_id: int, data: FoodPatch, db: Session = Depends(get_db, scope='function')):
    return library.patch_food(db, food_id, data)


@router.delete("/{food_id}")
def delete(food_id: int, db: Session = Depends(get_db, scope='function')):
    return library.archive(db, Food, food_id)
