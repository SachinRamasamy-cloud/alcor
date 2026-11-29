"""Independent numerical oracles, not assertions copied from the learner."""
import numpy as np
import pytest

from app.algorithms.adaptive.features import DIMENSION, FeatureVector, normalize_rating
from app.algorithms.adaptive.learner import fit, predict, uncertainty
from app.algorithms.adaptive.statistics import Statistics


def test_analytical_two_dimensional_correction_and_removal():
    state = Statistics.empty(2)
    state = state.replace(None, (np.array([1., 0.]), 1.))
    state = state.replace(None, (np.array([0., 1.]), -1.))
    assert np.allclose(fit(state, np.ones(2)).weights, [.5, -.5])
    state = state.replace((np.array([1., 0.]), 1.), (np.array([1., 0.]), -1.))
    assert state.n == 2
    assert np.allclose(fit(state, np.ones(2)).weights, [-.5, -.5])
    state = state.replace((np.array([1., 0.]), -1.), None)
    assert state.n == 1
    assert np.allclose(fit(state, np.ones(2)).weights, [0., -.5])


def test_incremental_350_matches_batch_then_correction_withdrawal():
    rng = np.random.default_rng(77)
    x = rng.uniform(-1, 1, (350, DIMENSION)); x[:, 0] = 1
    y = (rng.integers(1, 11, 350) - 5.5) / 4.5
    state = Statistics.empty(DIMENSION)
    for row, label in zip(x, y, strict=True):
        state = state.replace(None, (row, label))
    prior = np.array([1.] + [8.] * 32 + [32.] * 32)
    expected = np.linalg.solve(x.T @ x + np.diag(prior), x.T @ y)
    assert np.allclose(fit(state).weights, expected, rtol=1e-9, atol=1e-10)
    state = state.replace((x[11], y[11]), (x[11], -1.)); y[11] = -1
    state = state.replace((x[37], y[37]), None)
    x = np.delete(x, 37, axis=0); y = np.delete(y, 37)
    expected = np.linalg.solve(x.T @ x + np.diag(prior), x.T @ y)
    assert np.allclose(fit(state).weights, expected, rtol=1e-9, atol=1e-10)
    assert np.allclose(state.h, x.T @ x)
    assert np.allclose(state.g, x.T @ y)
    assert state.q == pytest.approx(float(y @ y))
    assert state.n == 349


def test_uncertainty_matches_independent_solve():
    state = Statistics.empty(2).replace(None, (np.array([1., 2.]), .5))
    model = fit(state, np.ones(2))
    x = np.array([[1., 0.], [2., -1.]])
    expected = [np.sqrt(row @ np.linalg.solve(np.eye(2) + state.h, row)) for row in x]
    assert np.allclose(uncertainty(model, x), expected)
    assert np.allclose(predict(model, x), x @ model.weights)


def test_invalid_update_leaves_original_unchanged():
    state = Statistics.empty(2)
    with pytest.raises(ValueError):
        state.replace(None, (np.array([np.nan, 0.]), 1.))
    assert state.n == 0 and not state.h.any()
    with pytest.raises(ValueError):
        state.replace((np.ones(2), 1.), None)


@pytest.mark.parametrize('rating', [0, 11, 2.5, True, float('nan')])
def test_invalid_ratings_rejected(rating):
    with pytest.raises(ValueError):
        normalize_rating(rating)


def test_unknown_known_absence_and_midpoint_are_distinct():
    unknown = FeatureVector.from_mapping({'action': None})
    absent = FeatureVector.from_mapping({'action': 0.})
    middle = FeatureVector.from_mapping({'action': .5})
    assert unknown.encode()[1] == 0 and unknown.encode()[33] == 0
    assert absent.encode()[1] == -1 and absent.encode()[33] == 1
    assert middle.encode()[1] == 0 and middle.encode()[33] == 1
