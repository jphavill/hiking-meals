from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.session import get_db
from app.schemas.imports import ImportCommit, ImportPreview, ReconcileIn
from app.services import imports

router = APIRouter(prefix='/imports', tags=['imports'])


@router.post('/preview', response_model=ImportPreview)
def preview(file: UploadFile = File(...), db: Session = Depends(get_db, scope='function')):
    content = file.file.read(settings.max_upload_bytes + 1)
    try:
        return imports.preview(db, file.filename or '', content)
    except ValidationError as exc:
        raise HTTPException(422, f'Workbook values exceed supported precision (8 decimal places). Correct the source values: {exc}') from exc


@router.post('/commit', status_code=201)
def commit(data: ImportCommit, db: Session = Depends(get_db, scope='function')):
    try:
        return imports.commit(db, data)
    except ValidationError as exc:
        raise HTTPException(422, f'Correct the converted nutrition/weight values before retrying: {exc}') from exc


@router.post('/reconcile')
def reconcile(data: ReconcileIn, db: Session = Depends(get_db, scope='function')):
    return imports.reconcile(db, data.rows)
