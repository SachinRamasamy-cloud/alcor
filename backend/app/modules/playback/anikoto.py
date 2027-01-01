"""Identity-only catalogue and bounded, on-demand AniKoto episode lookups."""

import json
import re
from collections import OrderedDict
from pathlib import Path
from threading import Lock
from time import monotonic, sleep

import httpx

FILE = Path(__file__).with_name("anikoto.tsv")
INDEX = {}
if FILE.exists():
    for line in FILE.read_text().splitlines():
        aid, sid, flag = line.split("\t")
        INDEX[aid] = (int(sid), flag == "1")


def valid(value):
    return bool(re.fullmatch("[1-9][0-9]{0,9}", str(value)))


def listed():
    return [int(aid) for aid, (_, flag) in INDEX.items() if flag]


def index_rows(rows):
    index = {}
    conflicts = set()
    dual = set()
    formats = {}
    # A film and a TV series can share even a seemingly valid external ID.
    for row in rows:
        mal = str(row.get("mal_id"))
        if valid(mal):
            terms = row.get("terms_by_type") or {}
            formats.setdefault(mal, set()).update(terms.get("type") or [])
    for row in rows:
        aid, sid = str(row.get("ani_id")), row.get("id")
        if {"Movie", "TV"} <= formats.get(str(row.get("mal_id")), set()):
            continue
        if not valid(aid) or not valid(sid):
            continue
        if valid(row.get("mal_id")):
            if aid not in dual:
                dual.add(aid)
                conflicts.discard(aid)
                index.pop(aid, None)
        elif aid in dual:
            continue
        if aid in index and index[aid][0] != int(sid):
            conflicts.add(aid)
        flag = row.get("status") in {"Currently Airing", "Finished Airing"} and valid(
            row.get("episodes")
        )
        index[aid] = (int(sid), flag)
    return {k: v for k, v in index.items() if k not in conflicts}


def read(path):
    with httpx.stream(
        "GET", "https://anikotoapi.site/" + path, timeout=6, follow_redirects=False
    ) as response:
        response.raise_for_status()
        data = bytearray()
        for part in response.iter_bytes():
            data.extend(part)
            if len(data) > 4_000_000:
                raise ValueError("Oversized AniKoto response")
        return json.loads(data)


def refresh():
    rows = []
    page = 1
    while True:
        body = read(f"recent-anime?page={page}&per_page=100")
        if (
            body.get("ok") is not True
            or int(body["pagination"]["page"]) != page
            or not body["data"]
        ):
            raise ValueError("Invalid catalogue page")
        rows.extend(body["data"])
        if page >= int(body["pagination"]["total_pages"]):
            break
        page += 1
        sleep(2.2)
    index = index_rows(rows)
    if not index or len(index) < 0.9 * len(INDEX):
        raise ValueError("Incomplete index")
    tmp = FILE.with_suffix(".tmp")
    tmp.write_text(
        "".join(
            f"{k}\t{v}\t{int(flag)}\n"
            for k, (v, flag) in sorted(index.items(), key=lambda pair: int(pair[0]))
        )
    )
    tmp.replace(FILE)


def parse(doc, aid, sid, mal):
    if not isinstance(doc, dict) or doc.get("ok") is not True:
        return {}
    data = doc.get("data")
    if not isinstance(data, dict) or not isinstance(data.get("episodes"), list):
        return {}
    anime = data.get("anime")
    if (
        not isinstance(anime, dict)
        or str(anime.get("ani_id")) != aid
        or str(anime.get("id")) != str(sid)
    ):
        return {}
    if mal and anime.get("mal_id") and str(anime["mal_id"]) != str(mal):
        return {}
    found = {}
    seen = set()
    for row in data["episodes"]:
        if not isinstance(row, dict):
            continue
        key = str(row.get("number"))
        if key in seen:
            found.pop(key, None)
            continue
        seen.add(key)
        eid = row.get("episode_embed_id")
        urls = row.get("embed_url")
        if not valid(key) or not valid(eid) or not isinstance(urls, dict):
            continue
        modes = {
            m: int(eid)
            for m in ("sub", "dub")
            if urls.get(m) == f"https://megaplay.buzz/stream/s-2/{eid}/{m}"
        }
        if modes:
            found[key] = modes
    return found


class AniKoto:
    def __init__(self):
        self.cache = OrderedDict()
        self.lock = Lock()
        self.until = 0

    def episodes(self, aid, mal):
        if aid not in INDEX:
            return {}
        sid = INDEX[aid][0]
        key = (aid, str(mal))
        with self.lock:
            hit = self.cache.get(key)
            if hit and hit[0] > monotonic():
                return hit[1]
            if monotonic() < self.until:
                return {}
            self.until = monotonic() + 2.1
        try:
            result = parse(read(f"series/{sid}"), aid, sid, mal)
        except (ValueError, RecursionError, httpx.HTTPError) as exc:
            if isinstance(exc, httpx.HTTPStatusError) and exc.response.status_code in {403, 429}:
                with self.lock:
                    self.until = max(self.until, monotonic() + 120)
            result = {}
        with self.lock:
            self.cache[key] = (monotonic() + (300 if result else 30), result)
            self.cache.move_to_end(key)
            if len(self.cache) > 128:
                self.cache.popitem(last=False)
        return result


if __name__ == "__main__":
    refresh()
