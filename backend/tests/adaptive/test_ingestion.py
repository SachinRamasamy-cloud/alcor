from uuid import uuid4
from datetime import datetime, UTC
from pathlib import Path
import importlib.util

import pytest
from pydantic import ValidationError
from app.modules.intelligence.ingestion import FeatureAnnotation, FeatureImport


def annotation(**changes):
    return dict(media_id=uuid4(),attributes={'action':1.},author='Original author',reviewer='Reviewer',
                evidence_reference='Owned editorial note A',observed_at=datetime(2026,1,1,tzinfo=UTC),
                safe_for_general_audience=True,**changes)


def test_annotation_is_explicit_and_does_not_fill_unknown_traits():
    row = FeatureAnnotation(**annotation())
    assert list(row.attributes) == ['action']
    for key, value in [('attributes',{'made_up_trait':1.}),('attributes',{'action':True}),
                       ('attributes',{'action':float('nan')}),('observed_at',datetime(2026,1,1)),
                       ('safe_for_general_audience','unknown')]:
        body = annotation(); body[key] = value
        with pytest.raises(ValidationError):
            FeatureAnnotation(**body)


def test_import_rejects_duplicate_titles_and_missing_authorization():
    row = annotation()
    with pytest.raises(ValidationError):
        FeatureImport(permission_id='owned',approval_reference='Permission',source_kind='original_editorial',
                      approved_at=datetime.now(UTC),annotations=[row,row])
    with pytest.raises(ValidationError):
        FeatureImport(annotations=[row])


def test_migrations_are_additive_and_worker_is_not_runtime_role():
    root = Path(__file__).resolve().parents[2]
    statements = []
    class Operation:
        def execute(self, sql): statements.append(sql)
    for filename in ('010_adaptive_features.py','011_adaptive_learning.py'):
        spec = importlib.util.spec_from_file_location(filename[:-3],root/'migrations/versions'/filename)
        module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module)
        module.op = Operation(); module.upgrade()
        with pytest.raises(RuntimeError): module.downgrade()
    sql = '\n'.join(statements)
    assert 'DROP TABLE' not in sql and 'TRUNCATE' not in sql
    assert 'FORCE ROW LEVEL SECURITY' in sql
    assert "current_setting('alcor.adaptive_enabled',true)" not in sql
    assert 'm.applied_revision<>c.desired_revision' in sql
    assert 'SELECT(user_id,media_id,rating,version,deleted_at)' in sql
    assert 'GRANT SELECT ON personal.library_entries TO alcor_adaptive_worker' not in sql
    assert 'FOR UPDATE SKIP LOCKED' in sql
    assert 'REVOKE ALL ON FUNCTION personal.adaptive_claim() FROM PUBLIC,alcor_runtime' in sql
