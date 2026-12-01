from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.db.models import Trip
from app.db.session import get_db
from app.schemas.analytics import DaySummary, MealSummary, PackingRow, SummaryOut, TripListOut
from app.schemas.planning import (
    CopyDays,
    DayOut,
    DayPatch,
    DuplicateTrip,
    Revision,
    TripIn,
    TripMealsIn,
    TripOut,
    TripPatch,
)
from app.services import library, planning
from app.services.packing import food_analytics, packing_list

router = APIRouter(prefix="/trips", tags=["trips"])


@router.get("", response_model=list[TripListOut])
def listing(archived: bool = False, db: Session = Depends(get_db)):
    return planning.list_trips(db, archived)


@router.post("", response_model=TripOut, status_code=201)
def create(data: TripIn, db: Session = Depends(get_db, scope='function')):
    return planning.trip_out(db, planning.create_trip(db, data))


@router.get("/{trip_id}", response_model=TripOut)
def retrieve(trip_id: int, db: Session = Depends(get_db)):
    return planning.trip_out(db, library.get(db, Trip, trip_id))


@router.patch("/{trip_id}", response_model=TripOut)
def patch(trip_id: int, data: TripPatch, db: Session = Depends(get_db, scope='function')):
    trip = library.get(db, Trip, trip_id)
    planning.bump(db, trip, data.revision)
    for key, value in data.model_dump(exclude_unset=True, exclude={"revision"}).items():
        setattr(trip, key, value)
    db.flush()
    return planning.trip_out(db, trip)


@router.delete("/{trip_id}")
def delete(trip_id: int, revision: int = Query(ge=1), db: Session = Depends(get_db, scope='function')):
    trip = library.get(db, Trip, trip_id)
    planning.bump(db, trip, revision)
    trip.status = "archived"
    return {"archived": True, "revision": trip.revision}


@router.post("/{trip_id}/duplicate", response_model=TripOut, status_code=201)
def duplicate(trip_id: int, data: DuplicateTrip, db: Session = Depends(get_db, scope='function')):
    return planning.duplicate_trip(db, trip_id, data)


@router.get("/{trip_id}/days", response_model=list[DayOut])
def days(trip_id: int, db: Session = Depends(get_db)):
    return [planning.day_out(db, d) for d in library.get(db, Trip, trip_id).days]


@router.patch("/{trip_id}/days/{day_id}", response_model=TripOut)
def patch_day(trip_id: int, day_id: int, data: DayPatch, db: Session = Depends(get_db, scope='function')):
    trip = library.get(db, Trip, trip_id)
    day = planning.day_for(trip, day_id)
    planning.bump(db, trip, data.revision)
    for key, value in data.model_dump(exclude_unset=True, exclude={"revision"}).items():
        setattr(day, key, value)
    db.flush()
    return planning.trip_out(db, trip)


@router.put("/{trip_id}/days/{day_id}/meals", response_model=TripOut)
def replace(trip_id: int, day_id: int, data: TripMealsIn, db: Session = Depends(get_db, scope='function')):
    return planning.replace_day(db, trip_id, day_id, data)


@router.post("/{trip_id}/days/{day_id}/copy-to-days", response_model=TripOut)
def copy(trip_id: int, day_id: int, data: CopyDays, db: Session = Depends(get_db, scope='function')):
    return planning.copy_days(db, trip_id, day_id, data)


@router.post("/{trip_id}/refresh-nutrition", response_model=TripOut)
def refresh(trip_id: int, data: Revision, db: Session = Depends(get_db, scope='function')):
    return planning.refresh(db, trip_id, data)


@router.get("/{trip_id}/summary", response_model=SummaryOut)
def summary(trip_id: int, db: Session = Depends(get_db)):
    return planning.summary(db, library.get(db, Trip, trip_id))


@router.get("/{trip_id}/nutrition-by-day", response_model=list[DaySummary])
def nutrition_day(trip_id: int, db: Session = Depends(get_db)):
    return planning.summary(db, library.get(db, Trip, trip_id))["by_day"]


@router.get("/{trip_id}/nutrition-by-meal", response_model=list[MealSummary])
def nutrition_meal(trip_id: int, db: Session = Depends(get_db)):
    return planning.summary(db, library.get(db, Trip, trip_id))["by_meal"]


@router.get("/{trip_id}/packing-list", response_model=list[PackingRow])
def packing(trip_id: int, db: Session = Depends(get_db)):
    return packing_list(library.get(db, Trip, trip_id))


@router.get("/{trip_id}/food-analytics")
def analytics(trip_id: int, db: Session = Depends(get_db)):
    return food_analytics(library.get(db, Trip, trip_id))
