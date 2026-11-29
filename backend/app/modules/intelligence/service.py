"""Bounded personalized retrieval/ranking, never training on an HTTP read."""
import asyncio
from uuid import UUID

from app.core.errors import AppError
from app.integrations.metadata.schemas import Media
from app.modules.discovery.candidates import read_candidate_state
from app.modules.preferences.schemas import Preferences

from . import repository as repo
from .cursors import context_hash, decode_cursor, encode_cursor
from .policy import eligible_row, status_name
from .schemas import AdaptiveItem, AdaptivePage

CORPUS_WINDOW = 2000
LEARNED_POOL = 150
VARIETY_POOL = 50


def _rank_window(model_blob, rows, provider_ids, continuation_ids=None):
    """Pure numerical boundary called off the API event loop."""
    import numpy as np
    from app.algorithms.adaptive.features import FeatureVector
    from app.algorithms.adaptive.learner import fit, predict
    from app.algorithms.adaptive.rank import Candidate, rank_candidates
    from app.algorithms.adaptive.statistics import Statistics

    model = fit(Statistics.decode(bytes(model_blob)))
    if not model.ready:
        raise ValueError('Model readiness does not match stored state')
    candidates = [Candidate(str(row['id']), FeatureVector(tuple(row['values_json']))) for row in rows]
    candidates = [item for item in candidates if item.features.usable]
    if not candidates:
        return [], [], 0
    means = predict(model, np.array([item.features.encode() for item in candidates]))
    sorted_candidates = [candidates[i] for i in sorted(range(len(candidates)), key=lambda i: (-float(means[i]), candidates[i].key))]
    if continuation_ids is None:
        learned = sorted_candidates[:LEARNED_POOL]
        chosen = {c.key: c for c in learned}
        for candidate in candidates:
            if candidate.key in provider_ids:
                chosen[candidate.key] = candidate
        # Deterministic coverage variety, not randomized exploration or labels.
        extra = sorted((c for c in candidates if c.key not in chosen),
                       key=lambda c: (-c.features.narrative_known, c.key))[:VARIETY_POOL]
        chosen.update((c.key, c) for c in extra)
        window = list(chosen.values())
    else:
        allowed = set(continuation_ids)
        window = [item for item in candidates if item.key in allowed]
    ranked = rank_candidates(model, window, eligible={c.key for c in window}, limit=24)
    selected = {r.key for r in ranked}
    keys = {c.key for c in window}
    remaining = [c.key for c in sorted_candidates if c.key in keys and c.key not in selected]
    return ranked, remaining, len(candidates)


async def adaptive_rank(database, user, body, settings):
    if not settings.adaptive_learning_enabled or settings.adaptive_rank_mode != 'pilot':
        return AdaptivePage(status='disabled')
    secret = settings.adaptive_cursor_secret.get_secret_value()
    provided = []
    if body.candidates:
        state = await read_candidate_state(database, user, body.candidates, body.mode, True)
        provided = list(dict.fromkeys(str(item.canonical_id) for item in state.items if item.canonical_id and item.include))
    async with database.transaction(user) as session:
        row = await repo.model_row(session, user, body.media_type)
        status = status_name(row)
        if status != 'ready':
            return AdaptivePage(status=status)
        prefs_payload, pref_version = await repo.preferences_row(session, user)
        preferences = Preferences.model_validate(prefs_payload)
        fingerprint = context_hash(user, body, row, pref_version)
        cursor = decode_cursor(body.cursor, secret, fingerprint) if body.cursor else None
        remaining_ids = cursor['remaining'] if cursor else []
        after = cursor.get('after') if cursor else None
        seen = set(cursor['seen']) if cursor else set()
        provided = cursor.get('provider_ids', []) if cursor else provided
        if remaining_ids:
            rows = await repo.feature_rows(session, user, body.media_type, [UUID(v) for v in remaining_ids])
            has_more = cursor['has_more']
            scanned = 0
        else:
            corpus = await repo.corpus_rows(session, user, body.media_type, after, CORPUS_WINDOW)
            has_more = len(corpus) > CORPUS_WINDOW
            corpus = corpus[:CORPUS_WINDOW]
            scanned = len(corpus)
            after = str(corpus[-1]['id']) if corpus else after
            extra = await repo.feature_rows(session, user, body.media_type, [UUID(v) for v in provided if v not in seen])
            rows = list({str(r['id']): r for r in [*corpus, *extra]}.values())
        usable_rows = [r for r in rows if str(r['id']) not in seen and eligible_row(r, body.mode, preferences, body.constraints)]
        model = dict(row)
    try:
        ranked, remaining, coverage = await asyncio.to_thread(
            _rank_window, model['statistics'], usable_rows, set(provided), remaining_ids or None)
    except ValueError as exc:
        raise AppError(503, 'ADAPTIVE_UNAVAILABLE', 'Personal recommendations need to be refreshed.', retryable=True) from exc
    # Last read checks consent, feature revocation, model revision, preferences
    # and CURRENT history again after CPU work. No cached read can waive this.
    async with database.transaction(user) as session:
        current = await repo.model_row(session, user, body.media_type)
        current_preferences, current_version = await repo.preferences_row(session, user)
        if status_name(current) != 'ready' or context_hash(user, body, current, current_version) != fingerprint:
            raise AppError(409, 'ADAPTIVE_CONTEXT_CHANGED', 'Your recommendations changed. Refresh to continue.')
        live = await repo.feature_rows(session, user, body.media_type, [UUID(item.key) for item in ranked])
        eligible = {str(r['id']): r for r in live if eligible_row(r, body.mode,
                    Preferences.model_validate(current_preferences), body.constraints)}
    items = [AdaptiveItem(media=Media.model_validate(eligible[item.key]['payload']),
              feature_basis='narrative' if item.narrative else 'metadata')
             for item in ranked if item.key in eligible]
    seen.update(item.key for item in ranked)
    # Corpus windows are disjoint by UUID. Retain only provided-title exclusions
    # between windows, so cursor memory is bounded over arbitrarily many scans.
    next_seen = sorted(seen) if remaining else sorted(seen & set(provided))
    limited = has_more or coverage > len(ranked) + len(remaining) or bool(cursor and cursor.get('partial'))
    token = encode_cursor({'partial': limited, 'context': fingerprint, 'remaining': remaining, 'seen': next_seen,
                           'after': after, 'has_more': has_more, 'provider_ids': provided}, secret) if remaining or has_more else None
    return AdaptivePage(status='ready', items=items, model_revision=model['model_revision'],
                        preferences_version=pref_version, next_cursor=token, partial=limited,
                        pool_scanned=scanned, feature_coverage=coverage)
