"""Account-owned client-observed impressions, never ranking or provider evidence."""

import json
from datetime import UTC, datetime, timedelta
from typing import Literal
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field
from sqlalchemy import text

from app.core.errors import AppError
from app.modules.discovery.schemas import RecommendationKind, SourceCandidate

RETENTION_DAYS = 90
MAX_EVENT_AGE = timedelta(hours=24)
MAX_FUTURE_SKEW = timedelta(minutes=5)


class ExposureEvent(SourceCandidate):
    # No account ID, metadata, token, notes or consumption assertion is accepted.
    event_id: UUID
    kind: RecommendationKind
    context_hash: str = Field(pattern=r"^[0-9a-f]{64}$", max_length=64)
    observed_at: AwareDatetime


class ExposureBatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    events: list[ExposureEvent] = Field(min_length=1, max_length=100)


class ExposureResult(BaseModel):
    accepted: int
    unchanged: int


class ExposurePolicy(BaseModel):
    enabled: bool
    day_policy: Literal["utc"] | None
    visible_ratio: float = 0.5
    dwell_ms: int = 1000
    retention_days: int = RETENTION_DAYS


def exposure_policy(settings):
    enabled = settings.recommendation_exposure_day_policy == "utc"
    return ExposurePolicy(enabled=enabled, day_policy="utc" if enabled else None)


def prepare_events(events, now: datetime):
    now = now.astimezone(UTC)
    identities = {}
    semantic = set()
    prepared = []
    for event in events:
        seen = event.observed_at.astimezone(UTC)
        if seen < now - MAX_EVENT_AGE or seen > now + MAX_FUTURE_SKEW:
            raise AppError(422, "INVALID_REQUEST", "Check the impression timestamp.")
        # UTC is an explicit opt-in deployment policy; never server-local time.
        day = seen.date()
        identity = (event.namespace, event.media_type, event.external_id, event.kind,
                    event.context_hash, str(day))
        if event.event_id in identities and identities[event.event_id] != identity:
            raise AppError(409, "CONFLICT", "An impression ID was reused.")
        identities[event.event_id] = identity
        if identity in semantic:
            continue
        semantic.add(identity)
        prepared.append({
            "event_id": str(event.event_id), "namespace": event.namespace,
            "media_type": event.media_type, "external_id": event.external_id,
            "kind": event.kind, "context_hash": event.context_hash,
            "first_seen_at": seen.isoformat(), "event_day": str(day),
        })
    return prepared


INSERT_EXPOSURES_SQL = """
INSERT INTO personal.recommendation_exposures
  (user_id,event_id,namespace,media_type,external_id,kind,context_hash,first_seen_at,event_day)
SELECT :user,i.event_id,i.namespace,i.media_type,i.external_id,i.kind,i.context_hash,
       i.first_seen_at,i.event_day
FROM jsonb_to_recordset(CAST(:events AS jsonb)) AS i(
  event_id uuid,namespace text,media_type text,external_id text,kind text,context_hash text,
  first_seen_at timestamptz,event_day date)
ON CONFLICT DO NOTHING
RETURNING event_id
"""
# Equality on owner is present in addition to FORCE RLS. The only deleted rows
# are expired telemetry, never personal history, feedback or canonical media.
PRUNE_OWN_EXPOSURES_SQL = """
DELETE FROM personal.recommendation_exposures
WHERE user_id=:user AND event_id IN (
  SELECT event_id FROM personal.recommendation_exposures
  WHERE user_id=:user AND first_seen_at < :cutoff
  ORDER BY first_seen_at,event_id LIMIT 500)
"""


async def record_exposures(database, user, body, settings, *, now=None):
    if not exposure_policy(settings).enabled:
        raise AppError(503, "EXPOSURES_DISABLED", "Recommendation impressions are disabled.")
    now = now or datetime.now(UTC)
    prepared = prepare_events(body.events, now)
    async with database.transaction(user) as session:
        # Serialize a bounded owner batch for retry-ID conflict detection. This
        # never locks the library and never calls an upstream provider.
        await session.execute(text("SELECT pg_advisory_xact_lock(hashtextextended(:key,0))"),
                              {"key": f"recommendation-exposures:{user}"})
        existing = (await session.execute(text("""
          SELECT event_id,namespace,media_type,external_id,kind,context_hash,event_day
          FROM personal.recommendation_exposures
          WHERE user_id=:user AND event_id=ANY(CAST(:ids AS uuid[]))
        """), {"user": user, "ids": [UUID(event["event_id"]) for event in prepared]})).mappings().all()
        incoming = {event["event_id"]: event for event in prepared}
        for row in existing:
            event = incoming[str(row["event_id"])]
            if any(str(row[key]) != str(event[key]) for key in
                   ("namespace", "media_type", "external_id", "kind", "context_hash", "event_day")):
                raise AppError(409, "CONFLICT", "An impression ID was reused.")
        inserted = (await session.execute(text(INSERT_EXPOSURES_SQL),
                    {"user": user, "events": json.dumps(prepared)})).scalars().all()
        await session.execute(text(PRUNE_OWN_EXPOSURES_SQL),
                              {"user": user, "cutoff": now - timedelta(days=RETENTION_DAYS)})
    return ExposureResult(accepted=len(inserted), unchanged=len(body.events) - len(inserted))
