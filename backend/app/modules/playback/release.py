"""Shared release evidence for remote episode inventories."""

import re
from datetime import UTC, datetime, timedelta


def released(value):
    if not isinstance(value, str):
        return None
    try:
        # A calendar date alone cannot establish a release time within that day.
        if re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
            date = datetime.fromisoformat(value).replace(tzinfo=UTC) + timedelta(days=1)
        else:
            date = datetime.fromisoformat(value)
        return date if date.tzinfo and date <= datetime.now(UTC) else None
    except (ValueError, OverflowError):
        return None


def release_evidence(item):
    calendar = item.get("airDate")
    instant = item.get("airDateUtc")
    if not instant:
        return released(calendar)
    # A timezone-qualified timestamp can establish a same-day release. Never
    # override a conflicting date or accept a date-only value as an instant.
    if not isinstance(instant, str) or "T" not in instant:
        return None
    precise = released(instant)
    if not precise or not calendar:
        return precise
    if calendar == precise.date().isoformat():
        return precise
    other = released(calendar)
    return max(other, precise) if other else None
