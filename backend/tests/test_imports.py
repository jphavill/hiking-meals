import re
from decimal import Decimal
from functools import cache
from io import BytesIO
from zipfile import ZipFile

import pytest
from openpyxl import Workbook
from openpyxl.worksheet.table import Table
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
    assert p['rows'][0]['source'] == 'Cape Breton synthetic row 3'
    assert p['rows'][0]['issues'] == []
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
    assert [[item['name'] for meal in day['meals'] for item in meal['items']] for day in trip['days']] == [
        ['Oats'], ['Nuts'], [],
    ]
    assert preview(client)['duplicate'] is True
    assert client.post('/api/imports/commit', json=data).status_code == 409
    assert client.post('/api/imports/commit', json={**data, 'allow_duplicate': True}).status_code == 201


def test_commit_repeats_full_trip_meals_and_preserves_total_weight(client):
    data = payload(preview(client))
    for row in data['rows']:
        row['day_number'] = None
    reconciled = client.post('/api/imports/reconcile', json={'rows': data['rows']}).json()
    assert reconciled['full_trip']['kcal_per_g'] == '4.6667'
    assert reconciled['representative_day']['kcal_per_g'] == '4.0000'

    response = client.post('/api/imports/commit', json=data)
    assert response.status_code == 201, response.text
    result = response.json()
    assert result['summary']['totals']['kcal'] == '1400.0000'
    assert result['summary']['totals']['edible_g'] == '300.0000'
    assert result['summary']['representative_day']['totals']['kcal'] == '240.0000'
    trip = client.get(f"/api/trips/{result['trip_id']}").json()
    quantities = []
    for day in trip['days']:
        assert [meal['meal_type'] for meal in day['meals']] == ['breakfast', 'snacks']
        items = [item for meal in day['meals'] for item in meal['items']]
        assert [item['name'] for item in items] == ['Oats', 'Nuts']
        quantities.append([Decimal(item['quantity_g']) for item in items])
    assert quantities == [
        [Decimal('66.66666667'), Decimal('33.33333334')],
        [Decimal('66.66666667'), Decimal('33.33333333')],
        [Decimal('66.66666666'), Decimal('33.33333333')],
    ]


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


SERVING_HEADERS = ['Column 1', 'Cal/serving', 'g/serving', '# servings', 'Total Cals', 'Total Weight', 'Cal/g']


def upload_workbook(client, wb, *, omit_dimensions=False):
    buffer = BytesIO()
    wb.save(buffer)
    if omit_dimensions:
        updated = BytesIO()
        with ZipFile(buffer) as original, ZipFile(updated, 'w') as archive:
            for name in original.namelist():
                data = original.read(name)
                if name == 'xl/worksheets/sheet1.xml':
                    data = re.sub(rb'<dimension\b[^>]*/>', b'', data)
                archive.writestr(name, data)
        buffer = updated
    return client.post('/api/imports/preview', files={'file': ('workbook.xlsx', buffer.getvalue())})


def test_cape_breton_layout_reconciles_servings_and_preserves_review(client):
    wb = Workbook()
    ws = wb.active
    for row in [
        SERVING_HEADERS,
        ['Breakfast', 150],
        ['Porridge', 150, 30, 3, '=B3*D3', '=C3*D3'],
        ['Supper', 200],
        ['Soup', 200, 40, 2, 400, 80],
        [],
        [None, 'Overall Cals', 'Overal Weight', 'Overal Cals/g'],
        [None, 850, 170],
        [],
        SERVING_HEADERS,
        ['Porridge', 150, 30, 2, 299, 60],
        [None, 'Overall Cals', 'Overal Weight'],
        [None, '=E11', '=F11'],
        [],
        SERVING_HEADERS,
        ['Supper', 205, 41, 5],
        ['Soup', 200, 40, 1, 200, 40],
        ['Seasoning', 5, 1, 1, 5, 1],
        [None, None, 'Pack a container'],
        [None, 'Overall Cals', 'Overal Weight'],
        [None, 200, 40],
    ]:
        ws.append(row)
    for name, ref in [('SeaWall', 'A1:G5'), ('SeaWall_Normalized', 'A10:G11'), ('SeaWall_Postgame', 'A15:G18')]:
        ws.add_table(Table(displayName=name, ref=ref))

    response = upload_workbook(client, wb, omit_dimensions=True)
    assert response.status_code == 200, response.text
    p = response.json()
    assert [(row['section'], row['name'], row['meal_type']) for row in p['rows']] == [
        ('full_trip', 'Porridge', 'breakfast'), ('full_trip', 'Soup', 'dinner'),
        ('representative_day', 'Porridge', 'other'),
    ]
    assert [(Decimal(row['kcal']), Decimal(row['quantity_g'])) for row in p['rows']] == [
        (450, 90), (400, 80), (300, 60),
    ]
    assert all(row['day_number'] is row['protein_g'] is row['sodium_mg'] is None for row in p['rows'])
    assert Decimal(p['rows'][0]['serving_g']) == 30
    assert all('Formula cache missing' not in issue for issue in p['rows'][0]['issues'])
    assert any('differs from the serving calculation' in issue for issue in p['rows'][2]['issues'])
    full_total, typical_total = p['totals']
    assert (Decimal(full_total['kcal']), Decimal(full_total['edible_g'])) == (850, 170)
    assert typical_total['kcal'] is typical_total['edible_g'] is None
    assert any('Workbook totals have a missing formula cache' in warning for warning in p['warnings'])
    assert 'recorded 200 kcal · 40 g. Food rows add up to 205 kcal · 41 g.' in p['review_notes']
    assert 'Pack a container' in p['review_notes']
    assert any('Check which food rows' in warning for warning in p['warnings'])


def test_visible_headings_work_without_excel_tables_and_take_precedence(client):
    wb = Workbook()
    ws = wb.active
    ws.title = 'Sheet1'
    for row in [
        [' FULL--TRIP '],
        ['Food', *SERVING_HEADERS[1:]],
        ['Oats', 100, 25, 1.5],
        ['Typical Day'],
        ['Food', 'Weight (g)', 'Calories'],
        ['Oats', 25, 100],
        ['Postgame Review'],
        ['Try this again'],
    ]:
        ws.append(row)
    ws.add_table(Table(displayName='SeaWall_Normalized', ref='A2:G3'))

    response = upload_workbook(client, wb)
    assert response.status_code == 200, response.text
    p = response.json()
    assert p['rows'][0]['source'] == 'Sheet 1 row 3'
    assert [(row['section'], Decimal(row['kcal']), Decimal(row['quantity_g'])) for row in p['rows']] == [
        ('full_trip', 150, Decimal('37.5')), ('representative_day', 100, 25),
    ]
    assert 'Try this again' in p['review_notes']


def test_table_fallback_requires_serving_headers(client):
    wb = Workbook()
    ws = wb.active
    ws.append(['Food', 'Weight (g)', 'Calories'])
    ws.append(['Bars', 30, 100])
    ws.add_table(Table(displayName='SeaWall', ref='A1:C2'))

    response = upload_workbook(client, wb)
    assert response.status_code == 422
    assert 'Add a Full Trip or Typical Day heading' in response.text
