from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import pytest
from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.db.models import Trip
from app.services.planning import bump


def test_concurrent_revision_compare_and_swap(client, db):
    if db.bind.dialect.name != 'postgresql':
        pytest.skip('Concurrent writers require real PostgreSQL.')
    trip = client.post('/api/trips', json={'name':'Concurrent', 'start_date':'2026-01-01', 'end_date':'2026-01-01'}).json()
    barrier = Barrier(2)

    def writer():
        try:
            with Session(db.bind) as session, session.begin():
                record = session.get(Trip, trip['id'])
                barrier.wait(timeout=5)
                bump(session, record, 1)
            return 200
        except HTTPException as exc:
            return exc.status_code

    with ThreadPoolExecutor(max_workers=2) as executor:
        results = list(executor.map(lambda _: writer(), range(2)))
    assert sorted(results) == [200, 409]
    assert client.get(f"/api/trips/{trip['id']}").json()['revision'] == 2
