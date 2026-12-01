from functools import cache
from io import BytesIO

import pytest
from openpyxl import Workbook
from sqlalchemy import func, select

from app.db.models import DayTemplate, Food, ImportJob, Trip


@cache
def workbook():
    wb = Workbook()
    ws = wb.active
    ws.title = 'Cape Breton synthetic'
    for row in [
        ['Full trip'], ['Food', 'Weight (g)', 'Calories', 'Protein', 'Carbs', 'Fat', 'Meal', 'Day'],
        ['Oats', 200, 800, None, None, None, 'breakfast', 1], ['Nuts', None, '=B4*6', None, None, None, 'snacks', None],
        ['Total', 300, 1500], ['Representative day'], ['Food', 'Weight (g)', 'Calories'], ['Oats', 60, 240],
        ['Total', 60, 240], ['Post-trip review'], ['Too many oats; keep less next time.'],
    ]:
        ws.append(row)
    content = BytesIO()
    wb.save(content)
    return content.getvalue()


def preview(client):
    response = client.post('/api/imports/preview', files={'file': ('Cape Breton Sea Wall.xlsx', workbook(), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')})
    assert response.status_code == 200, response.text
    return response.json()


def payload(p):
    rows = p['rows']
    rows[1].update(quantity_g='100', kcal='600', day_number=2)
    return dict(filename=p['filename'], source_hash=p['source_hash'], rows=rows, totals=p['totals'],
        trip_name='Imported trail', template_name='Typical trail day', start_date='2026-07-01', end_date='2026-07-03',
        review_notes=p['review_notes'], acknowledge_reconciliation=True)


def test_preview_no_persistent_writes_and_formula_gaps(client, db):
    p = preview(client)
    assert len(p['rows']) == 3
    assert p['rows'][1]['kcal'] is None
    assert any('Formula cache' in issue for issue in p['rows'][1]['issues'])
    assert any('recomputed' in warning for warning in p['warnings'])
    assert p['rows'][0]['protein_g'] is None
    for model in [Food, Trip, DayTemplate, ImportJob]:
        assert db.scalar(select(func.count()).select_from(model)) == 0


def test_commit_preserves_independent_sections_and_review(client):
    p = preview(client)
    data = payload(p)
    response = client.post('/api/imports/commit', json=data)
    assert response.status_code == 201, response.text
    result = response.json()
    assert float(result['summary']['totals']['kcal']) == 1400
    assert float(result['summary']['representative_day']['totals']['kcal']) == 240
    assert float(result['summary']['daily_average']['kcal']) != 240
    assert result['summary']['totals']['protein_g'] is None
    trip = client.get(f"/api/trips/{result['trip_id']}").json()
    assert 'Too many oats' in trip['notes']
    assert preview(client)['duplicate'] is True
    assert client.post('/api/imports/commit', json=data).status_code == 409
    assert client.post('/api/imports/commit', json={**data, 'allow_duplicate': True}).status_code == 201


def test_validation_and_atomicity(client, db):
    data = payload(preview(client))
    data['rows'][-1]['quantity_g'] = None
    assert client.post('/api/imports/commit', json=data).status_code == 422
    for model in [Food, Trip, DayTemplate, ImportJob]:
        assert db.scalar(select(func.count()).select_from(model)) == 0
    assert client.post('/api/imports/preview', files={'file': ('bad.xlsx', b'not a workbook')}).status_code == 422
    assert client.post('/api/imports/preview', files={'file': ('bad.xls', b'no')}).status_code == 422


def test_rollback_after_persistent_writes(client, db, monkeypatch):
    from app.services import imports
    data = payload(preview(client))
    def fail(*args, **kwargs):
        raise RuntimeError('simulated failure after foods/templates were flushed')
    monkeypatch.setattr(imports, 'create_trip', fail)
    with pytest.raises(RuntimeError):
        client.post('/api/imports/commit', json=data)
    for model in [Food, Trip, DayTemplate, ImportJob]:
        assert db.scalar(select(func.count()).select_from(model)) == 0


def test_ambiguous_units_and_duplicate_rows(client):
    wb = Workbook()
    ws = wb.active
    ws.title = 'Full trip'
    for row in [['Food', 'Quantity', 'Unit', 'Calories'], ['Bars', 2, 'packs', 400], ['Bars', 2, 'packs', 400]]:
        ws.append(row)
    buffer = BytesIO()
    wb.save(buffer)
    p = client.post('/api/imports/preview', files={'file': ('test.xlsx', buffer.getvalue())}).json()
    assert any('Ambiguous' in issue for issue in p['rows'][0]['issues'])
    assert any('duplicate' in issue for issue in p['rows'][1]['issues'])
