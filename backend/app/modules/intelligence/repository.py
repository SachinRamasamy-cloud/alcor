"""SQL boundaries. All personal queries use the existing owner transaction."""
from sqlalchemy import text

MODEL_SQL = """
SELECT c.*,m.revision AS model_revision,m.generation AS model_generation,
 m.epoch AS model_epoch,m.applied_revision,m.state AS model_state,m.observations,m.waiting,m.statistics,
 e.epoch AS current_epoch,j.state AS job_state
FROM personal.taste_controls c
CROSS JOIN catalogue.adaptive_feature_epoch e
LEFT JOIN personal.taste_models m USING(user_id,media_type)
LEFT JOIN personal.taste_learning_jobs j USING(user_id,media_type)
WHERE c.user_id=:user AND c.media_type=:kind AND e.singleton
"""

FEATURE_COLUMNS = """m.id,m.media_type,m.payload,
 f.revision AS feature_revision,f.values_json,f.provenance,
 l.rating,l.version AS library_version,l.status,l.ever_completed,l.deleted_at,
 COALESCE(d.dismissed,false) AS dismissed"""
FEATURE_JOINS = """
 JOIN catalogue.media_feature_heads h ON h.media_id=m.id AND h.schema_id='narrative-v1'
 JOIN catalogue.media_feature_revisions f ON (f.media_id,f.schema_id,f.revision)=(h.media_id,h.schema_id,h.revision)
 JOIN catalogue.adaptive_permissions p ON p.id=f.permission_id AND p.enabled
 LEFT JOIN personal.library_entries l ON l.media_id=m.id AND l.user_id=:user
 LEFT JOIN personal.recommendation_feedback d ON d.media_id=m.id AND d.user_id=:user
"""


async def model_row(session, user, kind):
    return (await session.execute(text(MODEL_SQL), {'user': user, 'kind': kind})).mappings().one_or_none()


async def preferences_row(session, user):
    row = (await session.execute(text('SELECT payload,version FROM personal.user_preferences WHERE user_id=:user'),
                                 {'user': user})).mappings().one_or_none()
    return (row['payload'], row['version']) if row else ({}, 0)


async def corpus_rows(session, user, kind, after=None, limit=2000):
    return (await session.execute(text(f"""
      SELECT {FEATURE_COLUMNS} FROM catalogue.media m {FEATURE_JOINS}
      WHERE m.media_type=:kind AND (CAST(:after AS uuid) IS NULL OR m.id>CAST(:after AS uuid))
      ORDER BY m.id LIMIT :limit
    """), {'user': user, 'kind': kind, 'after': after, 'limit': limit + 1})).mappings().all()


async def feature_rows(session, user, kind, ids):
    if not ids:
        return []
    return (await session.execute(text(f"""
      SELECT {FEATURE_COLUMNS} FROM catalogue.media m {FEATURE_JOINS}
      WHERE m.media_type=:kind AND m.id=ANY(CAST(:ids AS uuid[])) ORDER BY m.id
    """), {'user': user, 'kind': kind, 'ids': list(ids)})).mappings().all()


async def training_rows(session, user, kind, ids):
    """Latest labels even when features are missing/revoked or library is removed."""
    if not ids:
        return []
    return (await session.execute(text("""
      SELECT m.id,l.version AS library_version,l.rating,l.deleted_at,
        CASE WHEN p.enabled THEN f.revision END AS feature_revision,
        CASE WHEN p.enabled THEN f.values_json END AS values_json
      FROM catalogue.media m
      LEFT JOIN personal.library_entries l ON l.media_id=m.id AND l.user_id=:user
      LEFT JOIN catalogue.media_feature_heads h ON h.media_id=m.id AND h.schema_id='narrative-v1'
      LEFT JOIN catalogue.media_feature_revisions f ON (f.media_id,f.schema_id,f.revision)=(h.media_id,h.schema_id,h.revision)
      LEFT JOIN catalogue.adaptive_permissions p ON p.id=f.permission_id
      WHERE m.media_type=:kind AND m.id=ANY(CAST(:ids AS uuid[])) ORDER BY m.id
    """), {'user': user, 'kind': kind, 'ids': list(ids)})).mappings().all()


async def release_claim(session, user, kind, token, *, failed=False):
    await session.execute(text("""
      UPDATE personal.taste_learning_jobs SET state=CASE WHEN :failed THEN 'failed' ELSE 'ready' END,
        lease_token=NULL,lease_until=NULL,available_at=now()
      WHERE user_id=:user AND media_type=:kind AND lease_token=:token
    """), {'user': user, 'kind': kind, 'token': token, 'failed': failed})
