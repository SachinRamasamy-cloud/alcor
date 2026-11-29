"""Versioned numerical features. Unknown is neither absence nor a negative vote."""
from dataclasses import dataclass
from math import isfinite, log1p
from numbers import Integral
from typing import Mapping

import numpy as np

SCHEMA = "narrative-v1"
DIMENSION = 65
FEATURE_NAMES = (
    "action", "adventure", "fantasy", "science_fiction", "mystery", "psychological",
    "romance", "comedy", "drama", "horror", "sports", "slice_of_life",
    "strategic_conflict", "political_intrigue", "protagonist_planning", "moral_ambiguity",
    "world_building", "layered_mystery", "slow_burn", "rapid_pacing", "character_growth",
    "tragedy", "emotional_intensity", "power_progression", "ensemble_focus",
    "philosophical_themes", "romance_centrality", "character_agency",
    "final_unit_count", "unit_runtime", "narrative_closure", "episodic_structure",
)
MIN_KNOWN = 8
MIN_RATINGS = 10


@dataclass(frozen=True)
class FeatureVector:
    values: tuple[float | None, ...]
    schema: str = SCHEMA

    def __post_init__(self):
        if self.schema != SCHEMA or len(self.values) != 32:
            raise ValueError("Unsupported feature schema or dimension")
        for value in self.values:
            if value is not None and (
                isinstance(value, bool) or not isinstance(value, (int, float))
                or not isfinite(value) or not 0 <= value <= 1
            ):
                raise ValueError("Known feature values must be finite numbers in [0,1]")

    @classmethod
    def from_mapping(cls, attributes: Mapping[str, float | None]):
        if set(attributes) - set(FEATURE_NAMES):
            raise ValueError("Unregistered feature name")
        return cls(tuple(attributes.get(name) for name in FEATURE_NAMES))

    def encode(self) -> np.ndarray:
        known = np.array([v is not None for v in self.values], dtype=np.float64)
        values = np.array([0. if v is None else 2 * v - 1 for v in self.values])
        return np.concatenate(([1.], values, known))

    @property
    def usable(self) -> bool:
        return sum(v is not None for v in self.values) >= MIN_KNOWN and any(
            v is not None for v in self.values[:28]
        )

    @property
    def narrative_known(self) -> int:
        return sum(v is not None for v in self.values[12:28])


def normalize_rating(rating: int) -> float:
    if isinstance(rating, bool) or not isinstance(rating, Integral) or not 1 <= rating <= 10:
        raise ValueError("Only explicit integer ratings from 1 to 10 are labels")
    return (int(rating) - 5.5) / 4.5


def normalized_length(value: int | float | None, cap: int) -> float | None:
    """For verified FINAL totals/runtime only, never currently released counts."""
    if value is None:
        return None
    if isinstance(value, bool) or not isfinite(value) or value < 0 or cap <= 0:
        raise ValueError("Invalid final length")
    return min(log1p(value) / log1p(cap), 1.)
