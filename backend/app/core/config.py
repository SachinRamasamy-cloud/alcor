from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_env: Literal["development", "test", "staging", "production"] = "development"
    database_url: SecretStr = SecretStr(
        "postgresql+asyncpg://alcor_app:alcor_local@127.0.0.1:55432/alcor"
    )
    playback_provider: Literal["megaplay", "anivexa"] | None = None
    playback_manifest: str | None = None
    playback_anivexa_manifest: str | None = None
    playback_anivexa_checkout: str | None = None
    playback_history_enabled: bool = True
    redis_url: SecretStr = SecretStr("redis://127.0.0.1:16379/0")
    allowed_origins: list[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]
    metadata_provider: Literal["fixture", "disabled"] = "fixture"
    anilist_use_approved: bool = False
    # F02 approves thresholds/retention, not the meaning of day. UTC is explicit
    # opt-in; leaving this disabled performs no impression collection.
    recommendation_exposure_day_policy: Literal["disabled", "utc"] = "disabled"
    # Experimental rating-only learner. No automatic enrollment or source ingestion.
    adaptive_learning_enabled: bool = False
    adaptive_rank_mode: Literal["off", "shadow", "pilot"] = "off"
    adaptive_feature_ingest_enabled: bool = False
    adaptive_worker_database_url: SecretStr | None = None
    adaptive_cursor_secret: SecretStr | None = None
    supabase_url: str = ""
    jwt_issuer: str = ""
    jwt_audience: str = "authenticated"

    @model_validator(mode="after")
    def production_is_explicit(self):
        if self.app_env in {"staging", "production"}:
            if self.metadata_provider == "fixture":
                raise ValueError(
                    "Development catalogue fixtures are forbidden outside development/test"
                )
            if not self.supabase_url.startswith("https://") or not self.jwt_issuer.startswith(
                "https://"
            ):
                raise ValueError("HTTPS identity configuration is required")
            if not self.allowed_origins or any(
                not origin.startswith("https://") or "localhost" in origin or "*" in origin
                for origin in self.allowed_origins
            ):
                raise ValueError("Explicit HTTPS production origins are required")
        if self.app_env == "production":
            # Never publish the operator's local media or custom development manifests.
            root = Path(__file__).resolve().parents[3]
            self.playback_manifest = None
            self.playback_provider = self.playback_provider or "megaplay"
            if self.playback_provider == "anivexa":
                self.playback_anivexa_manifest = str(root / "scripts" / "anivexa-all.json")
                self.playback_anivexa_checkout = str(root / "Anivexa-API")
        if self.playback_provider == "megaplay":
            self.playback_manifest = self.playback_anivexa_manifest = self.playback_anivexa_checkout = None
        if self.adaptive_rank_mode != "off" and not self.adaptive_learning_enabled:
            raise ValueError("Adaptive ranking requires the learning/storage capability")
        if self.adaptive_rank_mode != "off" and (
            self.adaptive_cursor_secret is None or len(self.adaptive_cursor_secret.get_secret_value()) < 32
        ):
            raise ValueError("Adaptive ranking requires a server-only cursor secret of at least 32 characters")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
