"""Reuse history rules; only explicit hard exclusions constrain learned taste."""
import unicodedata

from app.integrations.metadata.schemas import Media
from app.modules.discovery.policy import exclusion_reasons
from app.modules.preferences.schemas import Preferences


def status_name(row):
    if not row or not row['enabled']:
        return 'opted_out'
    if row.get('job_state') == 'failed':
        return 'failed'
    if (row.get('model_revision') is None or row.get('model_generation') != row['generation']
            or row.get('model_epoch') != row['current_epoch']
            or row.get('applied_revision') != row['desired_revision']
            or row.get('model_state') == 'building'):
        return 'pending'
    return 'ready' if row['model_state'] == 'ready' else 'insufficient'


def _norm(value):
    return unicodedata.normalize('NFKC', value).strip().casefold()


def eligible_row(row, mode, preferences: Preferences, constraints):
    reasons = exclusion_reasons(mode=mode, status=row.get('status'),
        ever_completed=row.get('ever_completed'), removed=row.get('deleted_at') is not None,
        include_planned=preferences.include_planned, dismissed=row.get('dismissed', False), recommendation=True)
    if reasons:
        return False
    # Content approval is part of the reviewed ingestion record. Unknown safety
    # cannot silently broaden the existing non-adult catalogue contract.
    if row.get('provenance', {}).get('safe_for_general_audience') is not True:
        return False
    media = Media.model_validate(row['payload'])
    if media.id != row['id'] or media.media_type != row['media_type']:
        raise ValueError('Stored media identity mismatch')
    profile = preferences.intelligence_profile
    excluded = [*constraints.excluded_genres, *(profile.excluded_genres if profile else [])]
    if {_norm(v) for v in media.genres} & {_norm(v) for v in excluded}:
        return False
    if {_norm(v) for v in media.themes} & {_norm(v) for v in constraints.excluded_themes}:
        return False
    limits = [constraints.max_units, preferences.preferred_max_units,
              profile.max_anime_episodes if profile and media.media_type == 'anime' else None]
    limit = min((v for v in limits if v is not None), default=None)
    if limit is not None and (media.total_units is None or media.total_units > limit):
        return False
    if constraints.formats and _norm(media.format or '') not in {_norm(v) for v in constraints.formats}:
        return False
    if profile and profile.series_status != 'any':
        if _norm(media.status or '') != ('finished' if profile.series_status == 'finished' else 'releasing'):
            return False
    # preferred_genres/themes/studios are NOT converted into hard requirements.
    return True
