from pathlib import Path
import importlib.util

import pytest

SCRIPTS=Path(__file__).resolve().parents[3]/'scripts'


def load(name):
    spec=importlib.util.spec_from_file_location(name,SCRIPTS/(name+'.py'))
    module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
    return module


def test_demo_requires_different_learned_outputs_and_exact_correction():
    demo=load('adaptive_demo').demonstrate()
    assert demo['user_a_ranking'] != demo['user_b_ranking']
    assert demo['after_correcting_a_ratings'] == demo['user_b_ranking']
    assert demo['observations_per_user']==24 and demo['same_genres']


def test_benchmark_measurement_does_not_claim_end_to_end_latency():
    module=load('benchmark_adaptive');count=[]
    result=module.measure(lambda:count.append(1),3)
    assert len(count)==6 and result['samples']==3 and result['p95_ms']>=result['p50_ms']>=0
    with pytest.raises(ValueError):module.measure(lambda:None,1)


def test_new_contract_is_regenerated_from_real_schema():
    module=load('generate_adaptive_contract')
    actual=(SCRIPTS.parent/'frontend/src/features/recommendations/adaptive-schema.ts').read_text()
    assert module.generate()==actual
    assert module.typescript({'type':'array','items':{'type':'integer'}})=='Array<number>'
    with pytest.raises(ValueError):module.typescript({'unsupported':'schema'})
