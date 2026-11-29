from uuid import uuid4
import numpy as np
import pytest

from app.algorithms.adaptive.statistics import Statistics
from app.modules.intelligence.service import _rank_window
from app.modules.intelligence.worker import Work, compute


def vector(strategy):
    values = [1.,1.,1.,0.,0.,1.,0.,0.] + [None]*4
    values += [strategy,strategy,strategy,0.,1.,1.,0.,1.,1.,0.,1.,1.-strategy,0.,0.,0.,1.]
    values += [None]*4
    return values


def work(rows, previous=None, blob=None):
    return Work(uuid4(),'anime',uuid4(),uuid4(),1,1,0,blob is None,False,None,False,blob,rows,previous or {},[r['id'] for r in rows])


def row(id, rating, strategy, version=1):
    return {'id':id,'library_version':version,'rating':rating,'deleted_at':None,
            'feature_revision':1,'values_json':vector(strategy)}


def test_worker_compute_learns_and_replaces_without_double_count():
    a, b = uuid4(), uuid4()
    state, _, records = compute(work([row(a,9,1.),row(b,3,0.)]))
    assert state.n == 2
    previous = {r['media_id']:r for r in records}
    previous = {a:previous[str(a)], b:previous[str(b)]}
    changed, _, records = compute(work([row(a,1,1.,2)], previous, state.encode()))
    independent, _, _ = compute(work([row(a,1,1.,2),row(b,3,0.)]))
    assert np.allclose(changed.h,independent.h)
    assert np.allclose(changed.g,independent.g)
    removed, _, records = compute(work([{**row(a,1,1.,3),'rating':None}],{a:records[0]},changed.encode()))
    assert removed.n == 1 and records == []


def test_unknown_features_wait_and_removal_does_not_fabricate_labels():
    identity = uuid4()
    missing = {**row(identity,10,1.),'values_json':None,'feature_revision':None}
    state, _, applied = compute(work([missing]))
    assert state.n == 0 and applied[0]['used'] is False
    state, _, applied = compute(work([{**missing,'deleted_at':'removed'}]))
    assert state.n == 0 and not applied


def test_full_numerical_serving_window_has_personal_order_not_provider_order():
    rows = [row(uuid4(),9 if i%2 else 3,float(i%2)) for i in range(12)]
    state, model, _ = compute(work(rows))
    assert model.ready
    strategy, power = uuid4(), uuid4()
    candidates = [row(power,None,0.),row(strategy,None,1.)]
    ranking, remainder, coverage = _rank_window(state.encode(),candidates,{str(power)})
    assert [result.key for result in ranking] == [str(strategy),str(power)]
    assert not remainder and coverage == 2


def test_corrupt_model_is_not_used():
    with pytest.raises(ValueError):
        compute(work([], blob=b'corrupt'))


def test_storage_size_matches_migration_contract():
    assert len(Statistics.empty().encode()) == 17740
