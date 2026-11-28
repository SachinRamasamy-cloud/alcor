from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.integrations.metadata.schemas import CataloguePage, CatalogueQuery, Media
from app.modules.library.schemas import LibraryStatus


class PersonalQuery(CatalogueQuery):
    media_type: Literal["anime", "manga"] | None = None
    mode: Literal["all", "hide_watched", "new_to_me"] = "all"
    include_planned: bool | None = None


class StatusOverlay(BaseModel):
    status: LibraryStatus
    ever_completed: bool
    favorite: bool
    version: int


class PersonalPage(CataloguePage):
    personal_status: dict[str, StatusOverlay]


class FilterCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    query: PersonalQuery
    request_id: UUID


class FilterUpdate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    query: PersonalQuery
    expected_version: int = Field(ge=1)


class FilterRead(BaseModel):
    id: UUID
    name: str
    query: PersonalQuery
    version: int


FeedbackContext = Literal["favorites", "taste", "similar", "management"]


class FeedbackWrite(BaseModel):
    dismissed: bool
    expected_version: int = Field(ge=0)
    context: FeedbackContext


class FeedbackRead(BaseModel):
    media_id: UUID | None
    dismissed: bool
    version: int
    updated_at: datetime | None = None
    context: FeedbackContext | None = None


class FeedbackMutation(FeedbackRead):
    changed: bool


class FeedbackItem(FeedbackRead):
    media: Media


class FeedbackPage(BaseModel):
    data: list[FeedbackItem]
    total: int
    next_cursor: str | None


class CandidateFeedback(FeedbackRead):
    anilist_id: int


DiscoveryMode = Literal["all", "hide_watched", "new_to_me"]
RecommendationKind = Literal["favorites", "taste", "similar"]
ExclusionReason = Literal[
    "EVER_COMPLETED", "IN_PROGRESS", "COMPLETED", "ON_HOLD", "DROPPED",
    "NOT_INTERESTED", "PLANNED_EXCLUDED", "RECOMMENDATION_DISMISSED",
]


class SourceCandidate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    namespace: Literal["anilist"] = "anilist"
    media_type: Literal["anime", "manga"]
    external_id: str = Field(pattern=r"^[1-9][0-9]{0,9}$", max_length=10)
    mal_id: str | None = Field(default=None, pattern=r"^[1-9][0-9]{0,9}$", max_length=10)

    @field_validator("external_id", "mal_id")
    @classmethod
    def provider_integer_range(cls, value):
        if value is not None and int(value) > 2147483647:
            raise ValueError("Provider identity is out of range")
        return value

    @property
    def source_key(self) -> str:
        return f"{self.namespace}:{self.media_type}:{self.external_id}"


class CandidateStateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    candidates: list[SourceCandidate] = Field(min_length=1, max_length=100)
    mode: DiscoveryMode = "new_to_me"
    recommendation: bool = False
    recommendation_context: RecommendationKind | None = None

    @model_validator(mode="after")
    def context_is_recommendation(self):
        if self.recommendation_context is not None and not self.recommendation:
            raise ValueError("A recommendation context requires recommendation=true")
        return self


class CandidateState(BaseModel):
    source_key: str
    namespace: Literal["anilist"] = "anilist"
    media_type: Literal["anime", "manga"]
    external_id: str
    resolution: Literal["known", "unrecorded"]
    canonical_id: UUID | None
    personal_history: Literal["recorded", "unrecorded"]
    library_status: LibraryStatus | None
    ever_completed: bool | None
    library_version: int | None
    removed: bool
    dismissed: bool
    feedback_version: int
    feedback_updated_at: datetime | None = None
    feedback_context: FeedbackContext | None = None
    include: bool
    reasons: list[ExclusionReason]


class CandidateStateResponse(BaseModel):
    items: list[CandidateState]
    preferences_version: int
    include_planned: bool
