from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.schemas.analytics import ComparisonOut
from app.schemas.planning import CompareIn
from app.services.planning import compare

router = APIRouter(prefix="/analytics", tags=["analytics"])


@router.post("/compare", response_model=ComparisonOut)
def comparison(data: CompareIn, db: Session = Depends(get_db)):
    return compare(db, data)
