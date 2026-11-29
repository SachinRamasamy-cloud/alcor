import numpy as np
import pytest

from app.algorithms.adaptive.evidence import Evidence, EvidenceLedger
from app.algorithms.adaptive.features import FeatureVector, normalized_length
from app.algorithms.adaptive.learner import fit
from app.algorithms.adaptive.rank import Candidate, choose_question, content_similarity, rank_candidates
from app.algorithms.adaptive.statistics import Statistics


def feature(strategy):
    # Genres are IDENTICAL. Narrative traits distinguish the two title groups.
    return FeatureVector.from_mapping({
        'action': 1., 'adventure': 1., 'fantasy': 1., 'romance': 0., 'comedy': 0.,
        'drama': 1., 'horror': 0., 'sports': 0.,
        'strategic_conflict': strategy, 'political_intrigue': strategy,
        'protagonist_planning': strategy, 'power_progression': 1. - strategy,
    })


def trained(reverse=False):
    ledger = EvidenceLedger()
    for i in range(12):
        strategy = float(i % 2)
        rating = (9 if strategy else 3) if not reverse else (3 if strategy else 9)
        ledger.apply(Evidence(f'rated-{i}', 1, 1, rating, feature(strategy)))
    return ledger


def test_same_genres_opposite_ratings_change_order_and_correct_online():
    a, b = trained(), trained(True)
    candidates = [Candidate('strategy', feature(1.)), Candidate('power', feature(0.))]
    kwargs = dict(eligible={'strategy', 'power'}, diversity=0)
    assert [r.key for r in rank_candidates(fit(a.state), candidates, **kwargs)] == ['strategy', 'power']
    assert [r.key for r in rank_candidates(fit(b.state), candidates, **kwargs)] == ['power', 'strategy']
    for i in range(12):
        strategy = float(i % 2)
        a.apply(Evidence(f'rated-{i}', 2, 1, 3 if strategy else 9, feature(strategy)))
    assert np.allclose(fit(a.state).weights, fit(b.state).weights)
    assert [r.key for r in rank_candidates(fit(a.state), candidates, **kwargs)] == ['power', 'strategy']


def test_duplicate_stale_removal_and_reactivation():
    ledger = EvidenceLedger()
    initial = Evidence('title', 1, 1, 10, feature(1.))
    assert ledger.apply(initial)
    assert not ledger.apply(initial)
    assert ledger.state.n == 1
    assert ledger.apply(Evidence('title', 2, 1, None, feature(1.)))
    assert ledger.state.n == 0
    assert not ledger.apply(initial)
    assert ledger.apply(Evidence('title', 3, 1, 4, feature(1.)))
    assert ledger.state.n == 1


def test_feature_replacement_and_conflicting_version():
    ledger = EvidenceLedger()
    ledger.apply(Evidence('title', 1, 1, 9, feature(1.)))
    ledger.apply(Evidence('title', 1, 2, 9, feature(0.)))
    independent = EvidenceLedger(); independent.apply(Evidence('title', 1, 2, 9, feature(0.)))
    assert np.allclose(ledger.state.h, independent.state.h)
    with pytest.raises(ValueError):
        ledger.apply(Evidence('title', 1, 2, 3, feature(0.)))


def test_missing_features_are_not_negative_labels():
    ledger = EvidenceLedger()
    ledger.apply(Evidence('title', 1, 0, 10, None))
    assert ledger.state.n == 0
    ledger.apply(Evidence('title', 1, 1, 10, feature(1.)))
    assert ledger.state.n == 1


def test_eligibility_always_wins_and_duplicates_do_not_fill_page():
    candidates = [Candidate('strategy', feature(1.)), Candidate('strategy', feature(1.)), Candidate('power', feature(0.))]
    assert [r.key for r in rank_candidates(fit(trained().state), candidates, eligible={'power'})] == ['power']


def test_readiness_without_ratings_and_uniform_labels():
    with pytest.raises(ValueError):
        rank_candidates(fit(Statistics.empty()), [], eligible=set())
    ledger = EvidenceLedger()
    for i in range(12):
        ledger.apply(Evidence(str(i), 1, 1, 8, feature(float(i % 2))))
    assert not fit(ledger.state).ready


def test_codec_roundtrip_tampering_and_length():
    state = trained().state
    blob = state.encode(); decoded = Statistics.decode(blob)
    assert np.array_equal(decoded.h, state.h)
    assert np.array_equal(decoded.g, state.g)
    assert decoded.n == state.n and decoded.q == state.q
    for broken in (blob[:-1], b'bad', blob[:-35] + b'xxx' + blob[-32:]):
        with pytest.raises(ValueError):
            Statistics.decode(broken)


def test_non_psd_model_rejected_even_with_strong_ridge():
    state = Statistics(np.array([[1., 2.], [2., 1.]]), np.zeros(2), 0., 1)
    with pytest.raises(ValueError):
        fit(state, np.array([8., 8.]))


def test_information_proxy_and_similarity():
    model = fit(trained().state)
    question = choose_question(model, [Candidate('known', feature(1.)), Candidate('other', feature(.5))])
    assert question is not None and question[1] > 0
    assert choose_question(model, []) is None
    assert content_similarity(feature(1.), feature(1.)) == pytest.approx(1.)
    assert content_similarity(FeatureVector.from_mapping({}), feature(1.)) == 0
    with pytest.raises(ValueError):
        choose_question(model, [Candidate(str(i), feature(1.)) for i in range(31)])


def test_registry_validation_and_count_transforms():
    assert normalized_length(None, 1000) is None
    assert normalized_length(1000, 1000) == 1
    assert normalized_length(0, 1000) == 0
    assert normalized_length(5000, 1000) == 1
    for invalid in ({'unknown': 1.}, {'action': float('inf')}, {'action': True}, {'action': -1.}):
        with pytest.raises(ValueError):
            FeatureVector.from_mapping(invalid)
    with pytest.raises(ValueError):
        FeatureVector((None,) * 32, 'future-schema')


def test_deterministic_ties_and_bounded_ranking():
    model = fit(trained().state)
    candidates = [Candidate('z', feature(1.)), Candidate('a', feature(1.))]
    assert [r.key for r in rank_candidates(model, candidates, eligible={'a','z'}, diversity=.1)] == ['a', 'z']
    with pytest.raises(ValueError):
        rank_candidates(model, candidates * 151, eligible={'a','z'})


def test_vectorized_similarity_equals_independent_pairwise_oracle():
    from app.algorithms.adaptive.rank import similarities_to, content_similarity
    rng = np.random.default_rng(81)
    features = [FeatureVector(tuple(None if rng.random()<.35 else float(rng.random()) for _ in range(32))) for _ in range(37)]
    features.extend([FeatureVector((None,)*32), FeatureVector((0.,)*32)])
    values = np.array([[0. if v is None else v for v in f.values[:28]] for f in features])
    known = np.array([[float(v is not None) for v in f.values[:28]] for f in features])
    for i, feature in enumerate(features):
        expected = [content_similarity(feature,other) for other in features]
        assert np.allclose(similarities_to(values,known,i),expected,rtol=1e-12,atol=1e-12)
    with pytest.raises(ValueError): similarities_to(values,known,1000)
