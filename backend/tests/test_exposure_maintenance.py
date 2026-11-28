"""Validate maintenance safety without opening any database connection."""
import importlib.util
from pathlib import Path

import pytest

path = Path(__file__).resolve().parents[2] / 'scripts/prune_recommendation_exposures.py'
spec = importlib.util.spec_from_file_location('exposure_maintenance', path)
maintenance = importlib.util.module_from_spec(spec)
spec.loader.exec_module(maintenance)


@pytest.mark.parametrize('host', ['127.0.0.1', '[::1]'])
def test_only_literal_loopback_is_implicitly_allowed(host):
    maintenance.validate_target(f'postgresql+asyncpg://runtime@{host}/local', False, 1000, 10)


@pytest.mark.parametrize('host', ['localhost', 'db.example.test', '127.0.0.1.example.test'])
def test_remote_maintenance_needs_distinct_authorization(host):
    with pytest.raises(ValueError):
        maintenance.validate_target(f'postgresql+asyncpg://runtime@{host}/local', False, 1000, 10)


@pytest.mark.parametrize('batch,count', [(0, 1), (5001, 1), (1, 0), (1, 101)])
def test_cleanup_bounds(batch, count):
    with pytest.raises(ValueError):
        maintenance.validate_target('postgresql+asyncpg://runtime@127.0.0.1/local', False, batch, count)


def test_sqlite_or_synchronous_driver_cannot_replace_postgres():
    with pytest.raises(ValueError):
        maintenance.validate_target('sqlite:///local.db', True, 1, 1)
