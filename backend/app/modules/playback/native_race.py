"""Report the first compatible video while bounded pools finish the alternatives."""

from concurrent.futures import FIRST_COMPLETED, Future, ThreadPoolExecutor, wait
from threading import Lock
from time import monotonic

# Separate coordinating, provider and probe pools avoid nested executor starvation.
_RACES = ThreadPoolExecutor(max_workers=8)
_WATCHES = ThreadPoolExecutor(max_workers=16)


class NativeRaces:
    """Share only active work for the same library, watch IDs and trusted origin."""

    def __init__(self):
        self.lock = Lock()
        self.active = {}
        self.health = {}

    def resolve(self, rows, origin, complete, fetch, probe, probes):
        key = origin, tuple(sorted((row.watch, row.key) for row in rows))
        with self.lock:
            if key not in self.active:
                first = Future()
                self.active[key] = first, _RACES.submit(
                    self._run, key, rows, origin, first, fetch, probe, probes
                )
            first, full = self.active[key]
        return (full if complete else first).result()

    def _run(self, key, rows, origin, first, fetch, probe, probes):
        try:
            sources, slow = self._collect(rows, origin, first, fetch, probe, probes)
            if slow and not sources:
                sources, slow = self._collect(slow, origin, first, fetch, probe, probes)
            result = sources, bool(slow)
            if not first.done():
                first.set_result(result)
            return result
        except Exception as exc:
            if not first.done():
                first.set_exception(exc)
            raise
        finally:
            with self.lock:
                self.active.pop(key, None)

    def _collect(self, rows, origin, first, fetch, probe, probes):
        start = monotonic()
        with self.lock:
            # Success first, then unknown, then failed. Expire samples after 10 minutes.
            self.health = {k: v for k, v in self.health.items() if start - v[2] < 600}
            ranked = sorted(rows, key=lambda r: self.health.get((r.provider, r.mode), (1, 0, 0)))
        jobs = {_WATCHES.submit(fetch, row): (row, None) for row in ranked}
        seen = set()
        accepted = []
        slow = []
        scores = {}
        while jobs:
            ready, _ = wait(jobs, return_when=FIRST_COMPLETED)
            for future in ready:
                row, video = jobs.pop(future)
                provider = row.provider, row.mode
                try:
                    result = future.result()
                except Exception:
                    # A failed provider or probe is never a usable video. Isolate it
                    # without logging exceptions that may contain signed URLs.
                    continue
                if video is None:
                    group = result
                    if group is None:
                        slow.append(row)
                    for source in group or ():
                        key = source.url, source.type, source.mode, source.audio
                        if key not in seen:
                            seen.add(key)
                            jobs[probes.submit(probe, source, origin)] = row, source
                elif result:
                    accepted.append(video)
                    now = monotonic()
                    scores.setdefault(provider, (0, now - start, now))
                    if not first.done() and (jobs or slow):
                        first.set_result(([video], True))
        now = monotonic()
        with self.lock:
            for row in rows:
                provider = row.provider, row.mode
                self.health[provider] = scores.get(provider, (2, now - start, now))
        return accepted, slow
