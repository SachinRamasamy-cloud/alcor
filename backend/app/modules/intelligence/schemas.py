from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.integrations.metadata.schemas import Media
from app.modules.discovery.schemas import DiscoveryMode, SourceCandidate

MediaType = Literal['anime', 'manga']
AdaptiveStatusName = Literal['disabled', 'opted_out', 'pending', 'ready', 'insufficient', 'failed']


class AdaptiveStatus(BaseModel):
    available: bool
    enabled: bool = False
    version: int = 0
    status: AdaptiveStatusName = 'disabled'
    model_revision: int | None = None
    covered_ratings: int = 0
    waiting_for_features: int = 0
    minimum_ratings: int = 10
    schema_id: Literal['narrative-v1'] = 'narrative-v1'


class AdaptiveControlWrite(BaseModel):
    model_config = ConfigDict(extra='forbid')
    enabled: bool
    expected_version: int = Field(ge=0)
    acknowledge_rating_use: bool = False

    @model_validator(mode='after')
    def explicit_consent(self):
        if self.enabled and not self.acknowledge_rating_use:
            raise ValueError('Explicit rating-use consent is required')
        return self


class AdaptiveRebuild(BaseModel):
    model_config = ConfigDict(extra='forbid')
    expected_version: int = Field(ge=1)


class AdaptiveConstraints(BaseModel):
    model_config = ConfigDict(extra='forbid')
    excluded_genres: list[str] = Field(default_factory=list, max_length=50)
    excluded_themes: list[str] = Field(default_factory=list, max_length=50)
    max_units: int | None = Field(default=None, ge=1, le=100000)
    formats: list[str] = Field(default_factory=list, max_length=20)

    @model_validator(mode='after')
    def bounded_strings(self):
        if any(not value.strip() or len(value) > 100 for values in (
            self.excluded_genres, self.excluded_themes, self.formats
        ) for value in values):
            raise ValueError('Invalid filter value')
        return self


class AdaptiveRankRequest(BaseModel):
    model_config = ConfigDict(extra='forbid')
    media_type: MediaType
    mode: DiscoveryMode = 'new_to_me'
    candidates: list[SourceCandidate] = Field(default_factory=list, max_length=100)
    constraints: AdaptiveConstraints = Field(default_factory=AdaptiveConstraints)
    cursor: str | None = Field(default=None, max_length=32768)

    @model_validator(mode='after')
    def one_media_type(self):
        if any(c.media_type != self.media_type for c in self.candidates):
            raise ValueError('Candidate namespace must match this model')
        if self.cursor and self.candidates:
            raise ValueError('Continuation already carries the candidate window')
        return self


class AdaptiveItem(BaseModel):
    media: Media
    reason: Literal['learned_from_ratings'] = 'learned_from_ratings'
    feature_basis: Literal['metadata', 'narrative']


class AdaptivePage(BaseModel):
    status: AdaptiveStatusName
    items: list[AdaptiveItem] = Field(default_factory=list)
    model_revision: int | None = None
    preferences_version: int = 0
    schema_id: Literal['narrative-v1'] = 'narrative-v1'
    next_cursor: str | None = None
    partial: bool = False
    pool_scanned: int = 0
    feature_coverage: int = 0
    # Explicitly a bounded authorized pool, never the whole external catalogue.
    source: Literal['approved_feature_pool'] = 'approved_feature_pool'
