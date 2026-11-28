"""One history policy for database-backed discovery; never infer unwatched."""


def exclusion_reasons(*, mode, status=None, ever_completed=None, removed=False,
                      include_planned=True, dismissed=False, recommendation=False):
    if mode not in {"all", "hide_watched", "new_to_me"}:
        raise ValueError("Unknown discovery mode")
    reasons = []
    if mode != "all" and ever_completed:
        reasons.append("EVER_COMPLETED")
    elif mode == "new_to_me":
        if status in {"in_progress", "completed", "on_hold", "dropped", "not_interested"}:
            reasons.append(status.upper())
        elif status == "planned" and not removed and not include_planned:
            reasons.append("PLANNED_EXCLUDED")
    if recommendation and dismissed:
        reasons.append("RECOMMENDATION_DISMISSED")
    return reasons
