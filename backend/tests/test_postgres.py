"""Real PostgreSQL migrations/constraints/transactions, isolated in a random schema."""
import os
import uuid

import pytest
from alembic.config import Config
from sqlalchemy import create_engine, text
from sqlalchemy.exc import IntegrityError

from alembic import command

URL = os.environ.get('TEST_POSTGRES_URL')
pytestmark = [pytest.mark.postgres, pytest.mark.skipif(not URL, reason='Set TEST_POSTGRES_URL to a disposable PostgreSQL database.')]


def test_clean_migrations_jsonb_constraints_and_downgrade():
    if not URL or not URL.split('/')[-1].split('?')[0].endswith('_test'):
        pytest.fail('TEST_POSTGRES_URL database name must end in _test.')
    admin = create_engine(URL)
    schema = 'hiking_test_' + uuid.uuid4().hex
    with admin.begin() as connection:
        connection.execute(text(f'CREATE SCHEMA "{schema}"'))
    try:
        engine = create_engine(URL, connect_args={'options': f'-csearch_path={schema}'})
        cfg = Config('alembic.ini')
        with engine.connect() as connection:
            cfg.attributes['connection'] = connection
            command.upgrade(cfg, 'head')
            command.check(cfg)
            assert connection.scalar(text("SELECT data_type FROM information_schema.columns WHERE table_schema=:schema AND table_name='meal_items' AND column_name='nutrition_snapshot'"), {'schema': schema}) == 'jsonb'
            connection.commit()
            with pytest.raises(IntegrityError), connection.begin():
                connection.execute(text("INSERT INTO foods (name, kcal_per_100g) VALUES ('bad', -1)"))
            with pytest.raises(IntegrityError), connection.begin():
                connection.execute(text("INSERT INTO trip_days (trip_id, day_number, date) VALUES (99999, 1, '2026-01-01')"))
            with pytest.raises(IntegrityError) as failure, connection.begin():
                connection.execute(text("INSERT INTO meal_items (meal_id, quantity_g, sort_order, nutrition_snapshot) VALUES (99999, 1, 0, '{}'::jsonb)"))
            assert failure.value.orig.diag.constraint_name == 'ck_meal_items_one_reference'
            command.downgrade(cfg, 'base')
            command.upgrade(cfg, 'head')
            command.check(cfg)
        engine.dispose()
    finally:
        with admin.begin() as connection:
            connection.execute(text(f'DROP SCHEMA "{schema}" CASCADE'))
        admin.dispose()
