"""Trusted administrative import of reviewed annotations, not a public API."""
import json
from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StrictBool, field_validator, model_validator
from sqlalchemy import text


class FeatureAnnotation(BaseModel):
    model_config = ConfigDict(extra='forbid')
    media_id: UUID
    attributes: dict[str, float | None]
    author: str = Field(min_length=1, max_length=200)
    reviewer: str = Field(min_length=1, max_length=200)
    evidence_reference: str = Field(min_length=1, max_length=2000)
    observed_at: datetime
    safe_for_general_audience: StrictBool

    @field_validator('attributes', mode='before')
    @classmethod
    def no_boolean_traits(cls, attributes):
        if isinstance(attributes, dict) and any(isinstance(v, bool) for v in attributes.values()):
            raise ValueError('Trait values must be reviewed numbers, not booleans')
        return attributes

    @model_validator(mode='after')
    def validate_features(self):
        from app.algorithms.adaptive.features import FeatureVector
        FeatureVector.from_mapping(self.attributes)
        if self.observed_at.tzinfo is None:
            raise ValueError('Feature observations require an explicit timezone')
        return self


class FeatureImport(BaseModel):
    model_config = ConfigDict(extra='forbid')
    permission_id: str = Field(min_length=1, max_length=128)
    approval_reference: str = Field(min_length=1, max_length=2000)
    source_kind: Literal['original_editorial', 'licensed']
    approved_at: datetime
    annotations: list[FeatureAnnotation] = Field(min_length=1, max_length=256)

    @model_validator(mode='after')
    def unique_titles(self):
        if len({row.media_id for row in self.annotations}) != len(self.annotations):
            raise ValueError('Duplicate canonical title in import')
        if self.approved_at.tzinfo is None:
            raise ValueError('Approval must include a timezone')
        return self


async def ingest(connection, document: FeatureImport, *, allow_fixtures=False):
    """Caller owns one administrative transaction and source-permission approval."""
    from app.algorithms.adaptive.features import FeatureVector
    previous = (await connection.execute(text('SELECT * FROM catalogue.adaptive_permissions WHERE id=:id FOR UPDATE'),
                                        {'id': document.permission_id})).mappings().one_or_none()
    if previous and (not previous['enabled'] or previous['description'] != document.approval_reference
                     or previous['source_kind'] != document.source_kind):
        raise ValueError('Permission is revoked or does not match its approved record')
    if previous is None:
        await connection.execute(text('''INSERT INTO catalogue.adaptive_permissions(id,description,enabled,source_kind,approved_at)
          VALUES(:id,:description,true,:kind,:approved)'''), {'id': document.permission_id,
          'description': document.approval_reference, 'kind': document.source_kind, 'approved': document.approved_at})
    changed = 0
    for item in sorted(document.annotations, key=lambda item: item.media_id):
        await connection.execute(text('SELECT pg_advisory_xact_lock(hashtextextended(:key,0))'),
                                 {'key': f'adaptive-feature:{item.media_id}'})
        payload = await connection.scalar(text('SELECT payload FROM catalogue.media WHERE id=:id'), {'id': item.media_id})
        if payload is None:
            raise ValueError('Feature import requires an existing verified canonical media ID')
        if not allow_fixtures and payload.get('source', {}).get('is_fixture', True):
            raise ValueError('Development catalogue data cannot become production features')
        values = list(FeatureVector.from_mapping(item.attributes).values)
        provenance = {'author': item.author, 'reviewer': item.reviewer,
                      'evidence_reference': item.evidence_reference,
                      'safe_for_general_audience': item.safe_for_general_audience}
        old = (await connection.execute(text('''SELECT f.* FROM catalogue.media_feature_heads h
          JOIN catalogue.media_feature_revisions f USING(media_id,schema_id,revision)
          WHERE h.media_id=:id AND h.schema_id='narrative-v1' ''') , {'id': item.media_id})).mappings().one_or_none()
        if old and old['values_json'] == values and old['provenance'] == provenance and old['permission_id'] == document.permission_id:
            continue
        revision = (await connection.scalar(text('''SELECT COALESCE(max(revision),0)+1
          FROM catalogue.media_feature_revisions WHERE media_id=:id AND schema_id='narrative-v1' '''), {'id': item.media_id}))
        await connection.execute(text('''INSERT INTO catalogue.media_feature_revisions
          (media_id,schema_id,revision,values_json,permission_id,provenance,observed_at)
          VALUES(:id,'narrative-v1',:revision,CAST(:values AS jsonb),:permission,CAST(:provenance AS jsonb),:observed)'''),
          {'id': item.media_id, 'revision': revision, 'values': json.dumps(values), 'permission': document.permission_id,
           'provenance': json.dumps(provenance), 'observed': item.observed_at})
        await connection.execute(text('''INSERT INTO catalogue.media_feature_heads(media_id,schema_id,revision)
          VALUES(:id,'narrative-v1',:revision) ON CONFLICT(media_id,schema_id) DO UPDATE SET revision=excluded.revision'''),
          {'id': item.media_id, 'revision': revision})
        changed += 1
    return changed


async def revoke_permission(connection, permission_id: str):
    result = await connection.execute(text('''UPDATE catalogue.adaptive_permissions
      SET enabled=false,updated_at=now() WHERE id=:id AND enabled RETURNING id'''), {'id': permission_id})
    return result.scalar_one_or_none() is not None
