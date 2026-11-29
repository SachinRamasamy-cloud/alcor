"""Regularized linear rating model; Cholesky solves, never explicit inversion."""
from dataclasses import dataclass

import numpy as np

from .features import DIMENSION, MIN_RATINGS
from .statistics import Statistics

PRIOR = np.array([1.] + [8.] * 32 + [32.] * 32)


@dataclass(frozen=True)
class FittedModel:
    weights: np.ndarray
    cholesky: np.ndarray
    observations: int
    ready: bool
    residual: float


def fit(state: Statistics, prior: np.ndarray | None = None) -> FittedModel:
    state.validate()
    d = state.g.size
    if prior is None:
        if d != DIMENSION:
            raise ValueError("Nonregistered dimensions require an explicit prior")
        prior = PRIOR
    prior = np.asarray(prior, dtype=np.float64)
    if prior.shape != (d,) or not np.isfinite(prior).all() or (prior <= 0).any():
        raise ValueError("Prior precision must be strictly positive")
    h = (state.h + state.h.T) * .5
    if np.linalg.eigvalsh(h)[0] < -1e-8 * max(1, state.n):
        raise ValueError("Feature energy is not positive semidefinite")
    a = h + np.diag(prior)
    try:
        lower = np.linalg.cholesky(a)
        weights = np.linalg.solve(lower.T, np.linalg.solve(lower, state.g))
    except np.linalg.LinAlgError as exc:
        raise ValueError("Model cannot be factorized") from exc
    residual = float(np.linalg.norm(a @ weights - state.g) / (1 + np.linalg.norm(state.g)))
    if not np.isfinite(weights).all() or residual > 1e-9:
        raise ValueError("Numerical solve failed residual check")
    # The production schema has a constant intercept. Toy oracles can omit it.
    variance = state.q / state.n - (state.g[0] / state.n) ** 2 if state.n else 0.
    if d == DIMENSION and abs(state.h[0, 0] - state.n) > 1e-8 * max(1, state.n):
        raise ValueError("Invalid registered intercept statistics")
    if d == DIMENSION and variance < -1e-8:
        raise ValueError("Impossible label variance")
    return FittedModel(weights, lower, state.n, state.n >= MIN_RATINGS and variance > 1e-8, residual)


def _matrix(model: FittedModel, features) -> np.ndarray:
    x = np.asarray(features, dtype=np.float64)
    if x.ndim != 2 or x.shape[1] != model.weights.size or not np.isfinite(x).all():
        raise ValueError("Invalid prediction matrix")
    return x


def predict(model: FittedModel, features) -> np.ndarray:
    return _matrix(model, features) @ model.weights


def uncertainty(model: FittedModel, features) -> np.ndarray:
    """Unit-noise epistemic leverage; NOT a probability/confidence percentage."""
    x = _matrix(model, features)
    projected = np.linalg.solve(model.cholesky, x.T)
    return np.sqrt(np.maximum(0., np.einsum('ij,ij->j', projected, projected)))
