"""Idempotent, versioned latest-label evidence for standalone use and workers."""
from dataclasses import dataclass

from .features import FeatureVector, normalize_rating
from .statistics import Statistics


@dataclass(frozen=True)
class Evidence:
    key: str
    library_version: int
    feature_revision: int
    rating: int | None
    features: FeatureVector | None

    def __post_init__(self):
        if not self.key or self.library_version < 1 or self.feature_revision < 0:
            raise ValueError("Invalid evidence identity/version")
        if self.rating is not None:
            normalize_rating(self.rating)

    @property
    def observation(self):
        if self.rating is None or self.features is None or not self.features.usable:
            return None
        return self.features.encode(), normalize_rating(self.rating)


def replace_evidence(state: Statistics, old: Evidence | None, new: Evidence):
    if old is not None:
        if old.key != new.key:
            raise ValueError("Cannot replace another title's evidence")
        if new.library_version < old.library_version or new.feature_revision < old.feature_revision:
            return state, False
        if new.library_version == old.library_version and new.feature_revision == old.feature_revision:
            if old != new:
                raise ValueError("Same evidence version has conflicting contents")
            return state, False
    updated = state.replace(old.observation if old else None, new.observation)
    return updated, True


class EvidenceLedger:
    """In-memory standalone ledger. Application persistence uses sparse SQL rows."""
    def __init__(self):
        self.state = Statistics.empty()
        self.entries: dict[str, Evidence] = {}

    def apply(self, evidence: Evidence) -> bool:
        state, changed = replace_evidence(self.state, self.entries.get(evidence.key), evidence)
        if changed:
            self.state = state
            # Keep a version tombstone after withdrawal to reject stale replay.
            self.entries[evidence.key] = evidence
        return changed
