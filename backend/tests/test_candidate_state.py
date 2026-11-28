from contextlib import asynccontextmanager
from types import SimpleNamespace
from uuid import uuid4

import pytest
from pydantic import ValidationError

from app.core.errors import AppError
from app.infrastructure.rate_policy import private_rate_policy
from app.modules.discovery.candidates import (
    CANDIDATE_STATE_SQL,
    assemble_state,
    deduplicate_candidates,
    legacy_candidates,
    read_candidate_state,
)
from app.modules.discovery.policy import exclusion_reasons
from app.modules.discovery.schemas import CandidateStateRequest, SourceCandidate


def candidate(id="1", type="anime", mal=None):
    return SourceCandidate(media_type=type, external_id=id, mal_id=mal)


def row(c, **overrides):
    result = dict(namespace="anilist", media_type=c.media_type, external_id=c.external_id,
                  ids=None, type_matches=None, status=None, ever_completed=None,
                  library_version=None, deleted_at=None, dismissed=None, feedback_version=None,
                  feedback_updated_at=None, feedback_context=None, preferences=None,
                  preferences_version=None)
    result.update(overrides)
    return result


@pytest.mark.parametrize("status", ["in_progress", "completed", "on_hold", "dropped", "not_interested"])
def test_new_to_me_preserves_nonplanned_history_including_removed(status):
    assert exclusion_reasons(mode="new_to_me", status=status, removed=True) == [status.upper()]
    assert exclusion_reasons(mode="hide_watched", status=status, ever_completed=False) == []


@pytest.mark.parametrize("mode", ["hide_watched", "new_to_me"])
@pytest.mark.parametrize("removed", [False, True])
def test_completed_rewatch_or_removed_history_stays_excluded(mode, removed):
    assert exclusion_reasons(mode=mode, status="in_progress", ever_completed=True,
                             removed=removed) == ["EVER_COMPLETED"]


@pytest.mark.parametrize("allowed", [False, True])
@pytest.mark.parametrize("removed", [False, True])
def test_planned_policy(allowed, removed):
    assert bool(exclusion_reasons(mode="new_to_me", status="planned", removed=removed,
                                  include_planned=allowed)) is (not allowed and not removed)


def test_show_all_catalogue_is_not_recommendation():
    assert exclusion_reasons(mode="all", ever_completed=True, dismissed=True) == []
    assert exclusion_reasons(mode="all", ever_completed=True, dismissed=True,
                             recommendation=True) == ["RECOMMENDATION_DISMISSED"]


def test_unknown_is_eligible_but_never_claimed_unwatched():
    c = candidate()
    item = assemble_state([row(c)], [c], "new_to_me", True).items[0]
    assert item.include and item.resolution == "unrecorded"
    assert item.personal_history == "unrecorded" and item.ever_completed is None
    assert item.library_status is None and item.canonical_id is None


def test_known_catalogue_does_not_imply_personal_history():
    c = candidate()
    item = assemble_state([row(c, ids=[uuid4()], type_matches=True)], [c], "new_to_me", True).items[0]
    assert item.resolution == "known" and item.personal_history == "unrecorded"
    assert item.ever_completed is None and item.include


def test_independent_five_title_oracle():
    refs = [candidate(str(i)) for i in range(1, 6)]
    rows = [row(c, ids=[uuid4()], type_matches=True, preferences={"include_planned": True},
                preferences_version=7) for c in refs]
    rows[0].update(status="in_progress", ever_completed=True, library_version=2)
    rows[1].update(status="in_progress", ever_completed=False, library_version=1)
    rows[3].update(status="planned", ever_completed=False, library_version=1)
    rows[4].update(dismissed=True, feedback_version=1)
    new = assemble_state(rows, refs, "new_to_me", True)
    assert [i.external_id for i in new.items if i.include] == ["3", "4"]
    assert new.preferences_version == 7
    assert all(i.include for i in assemble_state(rows, refs, "all", False).items)
    assert [i.external_id for i in assemble_state(rows, refs, "all", True).items if i.include] == ["1", "2", "3", "4"]


@pytest.mark.parametrize("overrides", [{"ids": [uuid4(), uuid4()], "type_matches": True},
                                       {"ids": [uuid4()], "type_matches": False}])
def test_identity_conflict_fails_batch_closed(overrides):
    c = candidate()
    with pytest.raises(AppError) as error:
        assemble_state([row(c, **overrides)], [c], "new_to_me", False)
    assert error.value.code == "IDENTITY_CONFLICT"


def test_missing_or_misordered_state_is_not_absence():
    c = candidate()
    with pytest.raises(AppError):
        assemble_state([], [c], "all", False)
    with pytest.raises(AppError):
        assemble_state([row(c, external_id="2")], [c], "all", False)


def test_namespaces_and_alias_conflicts():
    refs = [candidate("3", "anime"), candidate("3", "manga"), candidate("3", "anime", "5")]
    result = deduplicate_candidates(refs)
    assert [c.source_key for c in result] == ["anilist:anime:3", "anilist:manga:3"]
    assert result[0].mal_id == "5"
    with pytest.raises(AppError):
        deduplicate_candidates([candidate(mal="5"), candidate(mal="6")])
    with pytest.raises(AppError):
        legacy_candidates([SimpleNamespace(anilist_id=3, media_type=t, mal_id=None) for t in ("anime", "manga")])


@pytest.mark.parametrize("value", ["0", "-1", "1.5", "01", "1e2", "2147483648", "12345678901", "x"])
def test_source_ids_are_strict(value):
    with pytest.raises(ValidationError):
        candidate(value)


def test_contract_bounds_and_owner_rejected():
    with pytest.raises(ValidationError):
        CandidateStateRequest(candidates=[])
    with pytest.raises(ValidationError):
        CandidateStateRequest(candidates=[candidate()] * 101)
    with pytest.raises(ValidationError):
        CandidateStateRequest(candidates=[candidate()], user_id=str(uuid4()))
    with pytest.raises(ValidationError):
        CandidateStateRequest(candidates=[candidate()], recommendation_context="favorites")


@pytest.mark.parametrize("path", ["/api/v1/me/discovery-exclusions", "/api/v1/me/recommendation-feedback/read", "/api/v1/me/candidate-state"])
def test_exact_read_post_quota_allowlist(path):
    assert private_rate_policy("POST", path) == ("read-batch", 180)
    assert private_rate_policy("PUT", path) == ("write", 60)
    assert private_rate_policy("POST", path + "/unapproved") == ("write", 60)


def test_mutation_and_regular_read_budgets_preserved():
    assert private_rate_policy("POST", "/api/v1/me/media/resolve") == ("write", 60)
    assert private_rate_policy("PUT", "/api/v1/me/wishlist/abc") == ("write", 30)
    assert private_rate_policy("GET", "/api/v1/me/preferences") == ("read", 180)


async def test_one_read_statement_no_n_plus_one():
    refs = [candidate(str(i)) for i in range(1, 101)]
    calls = []
    class Database:
        @asynccontextmanager
        async def transaction(self, user):
            assert user == owner
            yield self
        async def execute(self, statement, params):
            calls.append((str(statement), params))
            return SimpleNamespace(mappings=lambda: SimpleNamespace(all=lambda: [row(c) for c in refs]))
    owner = uuid4()
    result = await read_candidate_state(Database(), owner, refs, "new_to_me", True)
    assert len(result.items) == 100 and len(calls) == 1
    assert calls[0][0] == CANDIDATE_STATE_SQL and calls[0][1]["user"] == owner
    # This is a service-boundary unit test, NOT a PostgreSQL execution-plan/RLS test.
    assert not any(word in CANDIDATE_STATE_SQL.upper().split() for word in ("INSERT", "UPDATE", "DELETE"))
