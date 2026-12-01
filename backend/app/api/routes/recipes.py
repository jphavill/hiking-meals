from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.db.models import Recipe
from app.db.session import get_db
from app.schemas.planning import RecipeIn, RecipeOut, RecipePatch
from app.services import library, recipes

router = APIRouter(prefix="/recipes", tags=["recipes"])


@router.get("", response_model=list[RecipeOut])
def listing(db: Session = Depends(get_db)):
    return recipes.list_recipes(db)


@router.post("", response_model=RecipeOut, status_code=201)
def create(data: RecipeIn, db: Session = Depends(get_db, scope='function')):
    return recipes.write_recipe(db, data)


@router.get("/{recipe_id}", response_model=RecipeOut)
def retrieve(recipe_id: int, db: Session = Depends(get_db)):
    return recipes.recipe_out(library.get(db, Recipe, recipe_id))


@router.patch("/{recipe_id}", response_model=RecipeOut)
def patch(recipe_id: int, data: RecipePatch, db: Session = Depends(get_db, scope='function')):
    return recipes.write_recipe(db, data, recipe_id)


@router.delete("/{recipe_id}")
def delete(recipe_id: int, db: Session = Depends(get_db, scope='function')):
    return library.archive(db, Recipe, recipe_id)
