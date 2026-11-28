"""Bounded, read-only canonical/history/feedback lookup.

Indexed equality branches replace the old OR/subquery alias joins. Every
candidate is resolved against all known aliases; ambiguity fails closed.
There are no provider requests or canonical writes in this module.
"""

import json

from sqlalchemy import text

from app.core.errors import AppError
from app.modules.discovery.policy import exclusion_reasons
from app.modules.discovery.schemas import CandidateState, CandidateStateResponse, SourceCandidate
from app.modules.preferences.schemas import Preferences

# A single SQL statement gives history, preferences and feedback the same MVCC
# snapshot. UNION (not UNION ALL) collapses matching legacy + normalized aliases.
CANDIDATE_STATE_SQL = """
WITH input AS (
  SELECT * FROM jsonb_to_recordset(CAST(:candidates AS jsonb))
    AS i(position integer, namespace text, media_type text, external_id text, mal_id text)
), matches AS (
  SELECT i.position,s.media_id FROM input i JOIN catalogue.source_ids s
    ON s.namespace=i.namespace AND s.media_type=i.media_type AND s.external_id=i.external_id
  UNION
  SELECT i.position,s.media_id FROM input i JOIN catalogue.source_ids s
    ON s.namespace='mal' AND s.media_type=i.media_type AND s.external_id=i.mal_id
  UNION
  SELECT i.position,m.id FROM input i JOIN catalogue.media m
    ON m.media_type=i.media_type AND m.external_id='anilist:'||i.external_id
  UNION
  SELECT i.position,m.id FROM input i JOIN catalogue.media m
    ON m.media_type=i.media_type AND m.external_id=i.mal_id
), resolved AS (
  SELECT i.position,i.namespace,i.media_type,i.external_id,
    array_agg(m.id ORDER BY m.id) FILTER (WHERE m.id IS NOT NULL) AS ids,
    bool_and(m.media_type=i.media_type) AS type_matches
  FROM input i LEFT JOIN matches a ON a.position=i.position
    LEFT JOIN catalogue.media m ON m.id=a.media_id
  GROUP BY i.position,i.namespace,i.media_type,i.external_id
)
SELECT r.*,e.status,e.ever_completed,e.version AS library_version,e.deleted_at,
       f.dismissed,f.version AS feedback_version,f.updated_at AS feedback_updated_at,
       f.context AS feedback_context,p.payload AS preferences,p.version AS preferences_version
FROM resolved r
LEFT JOIN personal.library_entries e ON e.user_id=:user
  AND cardinality(r.ids)=1 AND e.media_id=r.ids[1]
LEFT JOIN personal.recommendation_feedback f ON f.user_id=:user
  AND cardinality(r.ids)=1 AND f.media_id=r.ids[1]
LEFT JOIN personal.user_preferences p ON p.user_id=:user
ORDER BY r.position
"""


def deduplicate_candidates(candidates):
    unique = {}
    for candidate in candidates:
        old = unique.get(candidate.source_key)
        if old and old.mal_id and candidate.mal_id and old.mal_id != candidate.mal_id:
            raise AppError(409, "IDENTITY_CONFLICT", "This title's identity needs review.")
        if old is None or candidate.mal_id is not None:
            unique[candidate.source_key] = candidate
    if len(unique) > 100:
        raise AppError(422, "INVALID_REQUEST", "Select at most 100 titles.")
    return list(unique.values())


def legacy_candidates(candidates):
    # The legacy response only carries an integer AniList ID. Reject the rare
    # mixed-type collision rather than wrongly applying anime history to manga.
    types = {}
    result = []
    for candidate in candidates:
        key = str(candidate.anilist_id)
        if key in types and types[key] != candidate.media_type:
            raise AppError(422, "INVALID_REQUEST", "Use typed candidate-state references.")
        types[key] = candidate.media_type
        result.append(SourceCandidate(
            media_type=candidate.media_type, external_id=key,
            mal_id=str(candidate.mal_id) if candidate.mal_id else None,
        ))
    return result


def candidate_payload(candidates):
    return json.dumps([
        {"position": index, **candidate.model_dump()}
        for index, candidate in enumerate(candidates)
    ])


def assemble_state(rows, candidates, mode, recommendation):
    if len(rows) != len(candidates):
        raise AppError(503, "CANDIDATE_STATE_UNAVAILABLE", "Personal filtering is unavailable.")
    pref = rows[0]["preferences"] if rows else None
    preferences = Preferences.model_validate(pref) if pref else Preferences()
    version = (rows[0]["preferences_version"] or 0) if rows else 0
    items = []
    for row, candidate in zip(rows, candidates, strict=True):
        identities = row["ids"] or []
        if len(identities) > 1 or (identities and row["type_matches"] is not True):
            raise AppError(409, "IDENTITY_CONFLICT", "This title's identity needs review.")
        if (row["namespace"], row["media_type"], row["external_id"]) != (
            candidate.namespace, candidate.media_type, candidate.external_id
        ):
            raise AppError(503, "CANDIDATE_STATE_UNAVAILABLE", "Personal filtering is unavailable.")
        reasons = exclusion_reasons(
            mode=mode, status=row["status"], ever_completed=row["ever_completed"],
            removed=row["deleted_at"] is not None, include_planned=preferences.include_planned,
            dismissed=bool(row["dismissed"]), recommendation=recommendation,
        )
        items.append(CandidateState(
            source_key=candidate.source_key, namespace=candidate.namespace,
            media_type=candidate.media_type, external_id=candidate.external_id,
            resolution="known" if identities else "unrecorded",
            canonical_id=identities[0] if identities else None,
            personal_history="recorded" if row["status"] is not None else "unrecorded",
            library_status=row["status"], ever_completed=row["ever_completed"],
            library_version=row["library_version"], removed=row["deleted_at"] is not None,
            dismissed=bool(row["dismissed"]), feedback_version=row["feedback_version"] or 0,
            feedback_updated_at=row["feedback_updated_at"],
            feedback_context=row["feedback_context"], include=not reasons, reasons=reasons,
        ))
    return CandidateStateResponse(items=items, preferences_version=version,
                                  include_planned=preferences.include_planned)


async def read_candidate_state(database, user, candidates, mode="all", recommendation=False):
    candidates = deduplicate_candidates(candidates)
    if not candidates:
        return CandidateStateResponse(items=[], preferences_version=0,
                                      include_planned=Preferences().include_planned)
    async with database.transaction(user) as session:
        rows = (await session.execute(text(CANDIDATE_STATE_SQL), {
            "user": user, "candidates": candidate_payload(candidates),
        })).mappings().all()
    return assemble_state(rows, candidates, mode, recommendation)
