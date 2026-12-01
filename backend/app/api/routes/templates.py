from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import DayTemplate
from app.db.session import get_db
from app.schemas.planning import MealsIn, TemplateIn, TemplateOut, TemplatePatch
from app.services import library, planning

router = APIRouter(prefix="/day-templates", tags=["day templates"])


@router.get("", response_model=list[TemplateOut])
def listing(db: Session = Depends(get_db)):
    return [planning.template_out(db, t) for t in db.scalars(select(DayTemplate).where(DayTemplate.archived_at.is_(None)))]


@router.post("", response_model=TemplateOut, status_code=201)
def create(data: TemplateIn, db: Session = Depends(get_db, scope='function')):
    return planning.write_template(db, data)


@router.get("/{template_id}", response_model=TemplateOut)
def retrieve(template_id: int, db: Session = Depends(get_db)):
    return planning.template_out(db, library.get(db, DayTemplate, template_id))


@router.patch("/{template_id}", response_model=TemplateOut)
def patch(template_id: int, data: TemplatePatch, db: Session = Depends(get_db, scope='function')):
    return planning.write_template(db, data, template_id)


@router.put("/{template_id}/meals", response_model=TemplateOut)
def replace(template_id: int, data: MealsIn, db: Session = Depends(get_db, scope='function')):
    return planning.replace_template(db, template_id, data)


@router.post("/{template_id}/duplicate", response_model=TemplateOut, status_code=201)
def duplicate(template_id: int, db: Session = Depends(get_db, scope='function')):
    template = library.get(db, DayTemplate, template_id)
    return planning.write_template(db, TemplateIn(name=f"{template.name} (copy)",
        description=template.description, target_kcal=template.target_kcal,
        target_protein_g=template.target_protein_g, target_carbs_g=template.target_carbs_g,
        target_fat_g=template.target_fat_g, meals=planning.meal_inputs(template.meals)))


@router.delete("/{template_id}")
def delete(template_id: int, db: Session = Depends(get_db, scope='function')):
    return library.archive(db, DayTemplate, template_id)
