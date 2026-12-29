"""Report the first compatible video while bounded pools finish the alternatives."""

import logging
from concurrent.futures import FIRST_COMPLETED, Future, ThreadPoolExecutor, wait
from threading import Lock
from time import monotonic

# Separate coordinating, provider and probe pools avoid nested executor starvation.
_RACES = ThreadPoolExecutor(max_workers=8)
_WATCHES = ThreadPoolExecutor(max_workers=16)
_LOG = logging.getLogger(__name__)
RESOLVE_SECONDS = 8.0
COALESCE_SECONDS = 0.04
COOLDOWN_SECONDS = 30


class NativeRaces:
    """Share only active work for the same library, watch IDs and trusted origin."""

    def __init__(self):
        self.lock = Lock()
        self.active = {}
        self.health = {}
        self.failures = {}

    def resolve(self, rows, origin, complete, fetch, probe, probes, deadline=None):
        key = origin, tuple(sorted((row.watch, row.key) for row in rows))
        deadline = min(deadline or float("inf"), monotonic() + RESOLVE_SECONDS)
        if deadline <= monotonic():
            return [], False
        with self.lock:
            if key not in self.active:
                first = Future()
                self.active[key] = first, _RACES.submit(
                    self._run, key, rows, origin, first, fetch, probe, probes, deadline
                )
            first, full = self.active[key]
        try:
            return (full if complete else first).result(timeout=max(0, deadline - monotonic()))
        except TimeoutError:
            # Never allow queued jobs to hold a request past its own deadline.
            _LOG.info("playback resolver deadline reached")
            return first.result() if first.done() else ([], False)

    def _run(self, key, rows, origin, first, fetch, probe, probes, deadline):
        try:
            active, cooling = self._rank(rows, origin)
            args = origin, first, fetch, probe, probes, deadline
            sources, slow = self._collect(active, *args)
            # A cooling provider must never make an episode unavailable by itself.
            if cooling and not sources:
                extra, deferred = self._collect(cooling, *args)
                sources.extend(s for s in extra if s not in sources)
                slow.extend(deferred)
            if slow and not sources:
                sources, slow = self._collect(slow, *args)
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

    def _rank(self, rows, origin):
        now = monotonic()
        with self.lock:
            self.health = {k: v for k, v in self.health.items() if now - v[2] < 600}
            self.failures = {
                k: v for k, v in self.failures.items() if now - v[1] < COOLDOWN_SECONDS
            }
            ranked = sorted(rows, key=lambda r: self.health.get((r.provider, r.mode), (1, 0, 0)))
            active, cooling = [], []
            for row in ranked:
                count, _ = self.failures.get((origin, row.provider, row.mode), (0, 0))
                (cooling if count >= 2 else active).append(row)
        # Always keep candidates for every requested language mode.
        healthy_modes = {r.mode for r in active}
        active.extend(r for r in cooling if r.mode not in healthy_modes)
        return active, [r for r in cooling if r.mode in healthy_modes]

    def _collect(self, rows, origin, first, fetch, probe, probes, deadline):
        start = monotonic()
        if start >= deadline:
            return [], []
        jobs = {_WATCHES.submit(fetch, row): (row, None) for row in rows}
        seen = set()
        accepted = []
        slow = []
        scores = {}
        # Briefly coalesce sources that arrive together. If all finish in the
        # same window, the browser receives one complete response, with no
        # redundant completion round trip and no retention of signed URLs.
        flush = deadline
        while jobs:
            now = monotonic()
            if accepted and not first.done() and now >= flush:
                first.set_result((accepted.copy(), True))
            if now >= deadline:
                for job in jobs:
                    job.cancel()
                break
            end = deadline if first.done() else flush
            ready, _ = wait(jobs, timeout=end - now, return_when=FIRST_COMPLETED)
            for future in ready:
                row, video = jobs.pop(future)
                provider = row.provider, row.mode
                try:
                    result = future.result()
                except Exception:
                    # Never log exceptions that may contain signed media URLs.
                    _LOG.info("playback lookup failed provider=%s mode=%s", *provider)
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
                    flush = min(flush, now + COALESCE_SECONDS)
        now = monotonic()
        with self.lock:
            for row in rows:
                provider = row.provider, row.mode
                self.health[provider] = scores.get(provider, (2, now - start, now))
                k = origin, *provider
                if provider in scores:
                    self.failures.pop(k, None)
                else:
                    count, _ = self.failures.get(k, (0, now))
                    self.failures[k] = count + 1, now
        _LOG.info(
            "playback providers=%d usable=%d slow=%d deadline=%s elapsed_ms=%d",
            len(rows), len(accepted), len(slow), bool(jobs), (now - start) * 1000,
        )
        return accepted, slow
