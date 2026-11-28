"""Bound only the new/read-batch JSON surfaces, including chunked requests."""

from uuid import uuid4

from starlette.responses import JSONResponse

from app.infrastructure.rate_policy import READ_BATCH_ROUTES

BOUNDED_ROUTES = READ_BATCH_ROUTES | {"/api/v1/me/recommendation-exposures"}


class BoundedCandidateBodyMiddleware:
    def __init__(self, app, max_bytes=65536):
        self.app = app
        self.max_bytes = max_bytes

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope.get("method") != "POST" or scope.get("path") not in BOUNDED_ROUTES:
            return await self.app(scope, receive, send)
        chunks = []
        size = 0
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                return
            chunk = message.get("body", b"")
            size += len(chunk)
            if size > self.max_bytes:
                request_id = str(uuid4())
                response = JSONResponse(status_code=413, content={"error": {
                    "code": "INVALID_REQUEST", "message": "The request is too large.",
                    "retryable": False, "request_id": request_id,
                }}, headers={"Cache-Control": "private, no-store", "X-Request-ID": request_id})
                return await response(scope, receive, send)
            chunks.append(chunk)
            if not message.get("more_body", False):
                break
        body = b"".join(chunks)
        delivered = False

        async def replay():
            nonlocal delivered
            if not delivered:
                delivered = True
                return {"type": "http.request", "body": body, "more_body": False}
            return await receive()

        return await self.app(scope, replay, send)
