import csv
from io import StringIO

from fastapi import APIRouter, Depends
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse, Response
from sqlalchemy.orm import Session

from app.db.models import Trip
from app.db.session import get_db
from app.schemas.planning import TripOut
from app.services.library import get
from app.services.packing import packing_list
from app.services.planning import summary, trip_out

router = APIRouter(prefix='/export/trips', tags=['export'])


@router.get('/{trip_id}')
def export_json(trip_id: int, db: Session = Depends(get_db)):
    trip = get(db, Trip, trip_id)
    payload = {"schema_version": 1, 'trip': TripOut.model_validate(trip_out(db, trip)).model_dump(mode='json'),
               'summary': summary(db, trip), 'packing_list': packing_list(trip),
               'representative_snapshot': trip.representative_snapshot}
    return JSONResponse(jsonable_encoder(payload), headers={'Content-Disposition': f'attachment; filename="trip-{trip_id}.json"'})


def safe_cell(value):
    # Prevent formula execution if a user opens the CSV in a spreadsheet.
    if isinstance(value, str) and value.lstrip().startswith(('=', '+', '-', '@', '\t', '\r')):
        return "'" + value
    return value


@router.get('/{trip_id}/packing-list.csv')
def export_csv(trip_id: int, db: Session = Depends(get_db)):
    rows = packing_list(get(db, Trip, trip_id))
    output = StringIO(newline='')
    fields = ['name', 'category', 'quantity_g', 'servings', 'kcal', 'protein_g', 'carbs_g', 'fat_g', 'packaging_g', 'allocation_text']
    writer = csv.DictWriter(output, fieldnames=fields, extrasaction='ignore')
    writer.writeheader()
    for row in rows:
        writer.writerow({k: safe_cell(v) if v is not None else 'Unknown' for k, v in row.items()})
    return Response(output.getvalue(), media_type='text/csv', headers={
        'Content-Disposition': f'attachment; filename="trip-{trip_id}-packing.csv"'})
