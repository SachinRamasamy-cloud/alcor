"""No providers/database: demonstrate learned opposite tastes with original fixtures.

Run: OPENBLAS_NUM_THREADS=1 python scripts/adaptive_demo.py
Requires the pinned NumPy overlay only. Numbers are synthetic, NOT quality evidence.
"""
import argparse
import json
import os
import sys
from pathlib import Path

os.environ.setdefault('OPENBLAS_NUM_THREADS', '1')
os.environ.setdefault('OMP_NUM_THREADS', '1')
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'backend'))

from app.algorithms.adaptive.features import FeatureVector, normalize_rating
from app.algorithms.adaptive.learner import fit
from app.algorithms.adaptive.rank import Candidate, rank_candidates
from app.algorithms.adaptive.statistics import Statistics


def fictional_features(strategy):
    """Same genres; only explicit fictional narrative annotations differ."""
    return FeatureVector.from_mapping(dict(action=1.,adventure=1.,fantasy=1.,science_fiction=0.,
        mystery=1.,psychological=1.,romance=0.,comedy=0.,strategic_conflict=strategy,
        political_intrigue=strategy,protagonist_planning=strategy,power_progression=1.-strategy))


def train_fixture(reverse=False):
    state = Statistics.empty()
    for i in range(24):
        strategy = float(i % 2)
        rating = 9 if bool(strategy) != reverse else 3
        state = state.replace(None,(fictional_features(strategy).encode(),normalize_rating(rating)))
    return state


def demonstrate():
    strategy = Candidate('fictional-strategy', fictional_features(1.))
    power = Candidate('fictional-power-progression', fictional_features(0.))
    candidates = [power,strategy]  # Same provider order for BOTH users.
    eligible = {item.key for item in candidates}
    a, b = train_fixture(), train_fixture(reverse=True)
    ranked_a = [r.key for r in rank_candidates(fit(a),candidates,eligible=eligible)]
    ranked_b = [r.key for r in rank_candidates(fit(b),candidates,eligible=eligible)]
    corrected = a
    for i in range(24):
        vector = fictional_features(float(i%2)).encode()
        old, new = (9,3) if i%2 else (3,9)
        corrected = corrected.replace((vector,normalize_rating(old)),(vector,normalize_rating(new)))
    ranked_corrected = [r.key for r in rank_candidates(fit(corrected),candidates,eligible=eligible)]
    assert ranked_a == ['fictional-strategy','fictional-power-progression']
    assert ranked_b == ranked_corrected == list(reversed(ranked_a))
    assert corrected.n == a.n == b.n == 24
    assert (abs(corrected.g-b.g)<1e-10).all()
    return dict(synthetic=True,provider_order=[c.key for c in candidates],same_genres=True,
        user_a_ranking=ranked_a,user_b_ranking=ranked_b,after_correcting_a_ratings=ranked_corrected,
        observations_per_user=24,double_counted_corrections=False,
        raw_statistics_bytes=len(a.encode()),model='65-dimensional reversible regularized regression',
        limitations='Original synthetic annotations. No live database, provider, or recommendation-quality benchmark.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--output', type=Path)
    result = demonstrate()
    output = json.dumps(result, indent=2)+'\n'
    options = parser.parse_args()
    if options.output:
        options.output.parent.mkdir(parents=True,exist_ok=True)
        options.output.write_text(output)
    print(output, end='')
