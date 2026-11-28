"""Owned feedback never creates consumption records or canonical media."""

import base64
from uuid import UUID

from sqlalchemy import text

from app.core.errors import AppError
from app.modules.discovery.candidates import legacy_candidates, read_candidate_state
from app.modules.discovery.schemas import (
    CandidateFeedback,
    FeedbackItem,
    FeedbackMutation,
    FeedbackPage,
)
from app.modules.library import public as library


async def write(database, user, media_id, body):
    async with database.transaction(user) as session:
        await session.execute(
            text("SELECT pg_advisory_xact_lock(hashtextextended(:key,0))"),
            {"key": f"recommendation-feedback:{user}:{media_id}"},
        )
        if await library.verified_ids(session, [media_id]) != {media_id}:
            raise AppError(404, "NOT_FOUND", "This title is not available.")
        row = (
            (
                await session.execute(
                    text(
                        "SELECT * FROM personal.recommendation_feedback WHERE user_id=:user AND media_id=:media FOR UPDATE"
                    ),
                    {"user": user, "media": media_id},
                )
            )
            .mappings()
            .one_or_none()
        )
        current = dict(row) if row else {"media_id": media_id, "dismissed": False, "version": 0}
        if current["dismissed"] == body.dismissed:
            return FeedbackMutation(**current, changed=False)
        if current["version"] != body.expected_version:
            raise AppError(409, "CONFLICT", "Review the latest recommendation feedback.")
        updated = (
            (
                await session.execute(
                    text("""
            INSERT INTO personal.recommendation_feedback(user_id,media_id,dismissed,version,updated_at,context)
            VALUES(:user,:media,:dismissed,1,now(),:context)
            ON CONFLICT(user_id,media_id) DO UPDATE SET dismissed=excluded.dismissed,
              version=personal.recommendation_feedback.version+1,updated_at=now(),context=excluded.context
            RETURNING media_id,dismissed,version,updated_at,context
        """),
                    {
                        "user": user,
                        "media": media_id,
                        "dismissed": body.dismissed,
                        "context": body.context,
                    },
                )
            )
            .mappings()
            .one()
        )
        await library.record_activity(
            session,
            user,
            media_id,
            "recommendation.dismissed" if body.dismissed else "recommendation.restored",
            {key: current.get(key) for key in ("dismissed", "version", "updated_at", "context")},
            dict(updated),
        )
        result = FeedbackMutation(**updated, changed=True)
    return result


async def read(database, user, candidates):
    state = await read_candidate_state(database, user, legacy_candidates(candidates))
    return [CandidateFeedback(
        anilist_id=int(item.external_id), media_id=item.canonical_id,
        dismissed=item.dismissed, version=item.feedback_version,
        updated_at=item.feedback_updated_at, context=item.feedback_context,
    ) for item in state.items]


async def page(database, user, limit, cursor):
    last = None
    if cursor:
        try:
            last = UUID(base64.urlsafe_b64decode(cursor.encode()).decode())
        except (ValueError, UnicodeError) as exc:
            raise AppError(422, "INVALID_CURSOR", "Choose a valid feedback page.") from exc
    async with database.transaction(user) as session:
        total = await session.scalar(
            text(
                "SELECT count(*) FROM personal.recommendation_feedback WHERE user_id=:user AND dismissed"
            ),
            {"user": user},
        )
        rows = (
            (
                await session.execute(
                    text("""
            SELECT * FROM personal.recommendation_feedback WHERE user_id=:user AND dismissed
            AND (CAST(:last AS uuid) IS NULL OR media_id>CAST(:last AS uuid)) ORDER BY media_id LIMIT :limit
        """),
                    {"user": user, "last": last, "limit": limit + 1},
                )
            )
            .mappings()
            .all()
        )
        media = {
            item.id: item
            for item in await library.stored_media_batch(
                session, [row["media_id"] for row in rows[:limit]]
            )
        }
        items = [FeedbackItem(**row, media=media[row["media_id"]]) for row in rows[:limit]]
        next_cursor = (
            base64.urlsafe_b64encode(str(items[-1].media_id).encode()).decode()
            if len(rows) > limit
            else None
        )
        return FeedbackPage(data=items, total=total, next_cursor=next_cursor)
