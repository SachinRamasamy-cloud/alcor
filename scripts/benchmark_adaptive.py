"""Reproducible CPU microbenchmark. Does not measure database/network/quality."""
import argparse
import json
import os
import platform
import sys
import time
from pathlib import Path

os.environ.setdefault('OPENBLAS_NUM_THREADS','1')
os.environ.setdefault('OMP_NUM_THREADS','1')
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'backend'))

import numpy as np
from app.algorithms.adaptive.features import FeatureVector, normalize_rating
from app.algorithms.adaptive.learner import fit, predict, uncertainty
from app.algorithms.adaptive.rank import Candidate, rank_candidates
from app.algorithms.adaptive.statistics import Statistics


def measure(operation, repeats=30):
    if repeats < 3: raise ValueError('At least three repetitions required')
    for _ in range(3): operation()
    timings=[]
    for _ in range(repeats):
        start=time.perf_counter_ns(); operation(); timings.append((time.perf_counter_ns()-start)/1e6)
    return dict(samples=repeats,p50_ms=float(np.median(timings)),p95_ms=float(np.percentile(timings,95)))


def benchmark(repeats=30):
    rng=np.random.default_rng(729)
    vectors=[FeatureVector(tuple(float(x) for x in rng.random(32))) for _ in range(1000)]
    observations=[(vectors[i].encode(),normalize_rating(int(rng.integers(1,11)))) for i in range(350)]
    def rebuild():
        stats=Statistics.empty()
        for observation in observations: stats=stats.replace(None,observation)
        return stats,fit(stats)
    state,model=rebuild()
    candidates=[Candidate(str(i),vectors[i]) for i in range(300)]
    keys={c.key for c in candidates}
    matrix=np.stack([v.encode() for v in vectors])
    encoded=state.encode()
    results=dict(
        rebuild_350_and_solve=measure(rebuild,repeats),
        replace_one_rating_and_solve=measure(lambda:fit(state.replace(observations[0],(observations[0][0],-observations[0][1]))),repeats),
        decode_and_solve=measure(lambda:fit(Statistics.decode(encoded)),repeats),
        score_1000=measure(lambda:predict(model,matrix),repeats),
        uncertainty_300=measure(lambda:uncertainty(model,matrix[:300]),repeats),
        diversify_select_24_of_300=measure(lambda:rank_candidates(model,candidates,eligible=keys),repeats))
    return dict(synthetic=True,python=platform.python_version(),numpy=np.__version__,
        blas_threads=os.getenv('OPENBLAS_NUM_THREADS'),dimension=65,results=results,
        exclusions=['database','HTTP','provider retrieval','concurrent load','real recommendation quality'])


if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--repeats',type=int,default=30);parser.add_argument('--output',type=Path)
    args=parser.parse_args();result=benchmark(args.repeats);output=json.dumps(result,indent=2)+'\n'
    if args.output: args.output.parent.mkdir(parents=True,exist_ok=True);args.output.write_text(output)
    print(output,end='')
