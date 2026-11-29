"""Exact private read-batch allowlist. Never infer read safety from POST bodies."""

READ_BATCH_ROUTES = frozenset({
    "/api/v1/me/discovery-exclusions",
    "/api/v1/me/recommendation-feedback/read",
    "/api/v1/me/candidate-state",
    "/api/v1/me/adaptive/rank",
})


def private_rate_policy(method: str, path: str) -> tuple[str, int]:
    if method == "POST" and path in READ_BATCH_ROUTES:
        return "read-batch", 180
    if method in {"GET", "HEAD", "OPTIONS"}:
        return "read", 180
    return "write", 30 if "wishlist" in path else 60
