"""Learned expected-rating ranking plus optional bounded diversity.

No genre weights, provider popularity score, or fake match percentage is used.
Eligibility is an input from the existing authoritative history policy.
"""
from dataclasses import dataclass
import math
from typing import Sequence

import numpy as np

from .features import FeatureVector
from .learner import FittedModel, predict, uncertainty


@dataclass(frozen=True)
class Candidate:
    key: str
    features: FeatureVector


@dataclass(frozen=True)
class Ranked:
    key: str
    mean: float
    uncertainty: float
    narrative: bool


def content_similarity(left: FeatureVector, right: FeatureVector) -> float:
    """Cosine of shared, observed presence; no similarity from missing masks."""
    pairs = [(a, b) for a, b in zip(left.values[:28], right.values[:28], strict=True)
             if a is not None and b is not None]
    if len(pairs) < 4:
        return 0.
    a = np.array([pair[0] for pair in pairs]); b = np.array([pair[1] for pair in pairs])
    norm = float(np.linalg.norm(a) * np.linalg.norm(b))
    return float(np.clip(a @ b / norm, 0., 1.)) if norm > 0 else 0.


def similarities_to(values: np.ndarray, known: np.ndarray, index: int) -> np.ndarray:
    """Same shared-observation cosine as content_similarity, batched for one seed.

    Both arrays have shape (n,28); unknown values are represented by zero, with
    a separate presence mask. No pair receives similarity from missing fields.
    """
    if values.ndim != 2 or values.shape != known.shape or values.shape[1] != 28 or not 0 <= index < len(values):
        raise ValueError("Invalid similarity matrix")
    overlap = known @ known[index]
    left_energy = (values * values) @ known[index]
    right_energy = known @ (values[index] * values[index])
    denominator = np.sqrt(np.maximum(0., left_energy * right_energy))
    similarity = np.divide(values @ values[index], denominator,
                           out=np.zeros(len(values)), where=(overlap >= 4) & (denominator > 0))
    return np.clip(similarity, 0., 1.)


def rank_candidates(model: FittedModel, candidates: Sequence[Candidate], *,
                    eligible: set[str], limit: int = 24, diversity: float = .1) -> list[Ranked]:
    if not model.ready:
        raise ValueError("Insufficient distinct covered rating evidence")
    if not 1 <= limit <= 300 or not 0 <= diversity <= .25 or len(candidates) > 300:
        raise ValueError("Ranking budget or diversity outside contract")
    unique = {}
    for candidate in candidates:
        if candidate.key in unique and unique[candidate.key].features != candidate.features:
            raise ValueError("Conflicting candidate identity")
        unique[candidate.key] = candidate
    pool = sorted((c for c in unique.values() if c.key in eligible and c.features.usable), key=lambda c: c.key)
    if not pool:
        return []
    x = np.array([c.features.encode() for c in pool])
    means = predict(model, x)
    # Calculate uncertainty only for this bounded ranking window, not the corpus.
    errors = uncertainty(model, x)
    low, high = float(means.min()), float(means.max())
    relevance = (means - low) / (high - low) if high - low > 1e-12 else np.zeros(len(pool))
    selected = []
    remaining = set(range(len(pool)))
    max_similarity = np.zeros(len(pool))
    presence = np.array([[0. if v is None else v for v in c.features.values[:28]] for c in pool])
    known = np.array([[float(v is not None) for v in c.features.values[:28]] for c in pool])
    while remaining and len(selected) < limit:
        # Mean and key are deterministic tie-breaks; no popularity in score.
        index = min(remaining, key=lambda i: (
            -((1 - diversity) * relevance[i] - diversity * max_similarity[i]),
            -float(means[i]), pool[i].key,
        ))
        selected.append(index); remaining.remove(index)
        if diversity:
            max_similarity = np.maximum(max_similarity, similarities_to(presence, known, index))
    return [Ranked(pool[i].key, float(means[i]), float(errors[i]), pool[i].features.narrative_known >= 4)
            for i in selected]


def choose_question(model: FittedModel, familiar_unrated: Sequence[Candidate]) -> tuple[str, float] | None:
    """Information proxy only. Caller enforces ownership, familiarity and cooldown."""
    if len(familiar_unrated) > 30:
        raise ValueError("Question pool is bounded to 30 familiar titles")
    pool = sorted((item for item in familiar_unrated if item.features.usable), key=lambda c: c.key)
    if not pool:
        return None
    u = uncertainty(model, np.array([item.features.encode() for item in pool]))
    index = int(np.argmax(u))
    return pool[index].key, .5 * math.log1p(float(u[index] ** 2))
