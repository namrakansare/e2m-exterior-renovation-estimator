"""The only module that knows about the vision provider."""

import base64
import logging
from typing import get_args

from google import genai
from google.genai import types
from pydantic import BaseModel, ValidationError

from app.core.config import get_settings
from app.schemas.image import AnalysisResult, Component, ComponentType, Facade
from app.services.estimate import DEPTH_TYPES, EstimateError, homography

logger = logging.getLogger(__name__)

MAX_DEPTH_FT = 30

PROMPT = f"""You are analyzing a photo of a residential building for an exterior renovation planner.

Segment the visible exterior components. Allowed types: {", ".join(get_args(ComponentType))}.
Return one entry per separate component, with:
- type: one of the allowed types
- label: a short description a homeowner would understand, such as "Left ground-floor window"
- polygon: the outline as [x, y] points normalized to 0-1000, x across the width and y down the height,
  listed in order around the shape. Follow the visible edges.
- depth_ft: for a balcony or pillar, your estimate of how far it sticks out from the wall, in feet; otherwise null

Also set facade, your estimate of the front wall's size, so the user has a starting point:
- corners: its top left, top right, bottom right and bottom left as [x, y] points, normalized like the polygons
- width_ft and height_ft: its real size in feet, judged from things of known size such as doors and floor heights
Set facade to null if the front wall cannot be made out.

Set usable to false if the photo does not show a building exterior, or is too blurry, dark or
obstructed to map. In that case, explain in issues how to take a better photo. If the photo is
usable but has limits (parts hidden, strong angle), mention them in issues; otherwise leave it null."""


class VisionError(Exception):
    """The message is shown to the user."""


class RawComponent(BaseModel):
    type: ComponentType
    label: str
    polygon: list[list[int]]
    depth_ft: float | None = None


class RawFacade(BaseModel):
    corners: list[list[int]]
    width_ft: float
    height_ft: float


class RawAnalysis(BaseModel):
    usable: bool
    issues: str | None = None
    components: list[RawComponent]
    facade: RawFacade | None = None


def analyze(photo: bytes) -> AnalysisResult:
    settings = get_settings()
    if not settings.gemini_api_key:
        raise VisionError("Photo analysis is not set up. Add GEMINI_API_KEY to .env and restart the API.")

    encoded = base64.b64encode(photo).decode("ascii")
    try:
        client = genai.Client(
            api_key=settings.gemini_api_key,
            # Below the 120 s after which Vercel gives up on a request forwarded by the frontend.
            http_options=types.HttpOptions(timeout=100_000),
        )
        interaction = client.interactions.create(
            model=settings.gemini_model,
            input=[
                {"type": "text", "text": PROMPT},
                {"type": "image", "data": encoded, "mime_type": "image/jpeg"},
            ],
            response_format={
                "type": "text",
                "mime_type": "application/json",
                "schema": RawAnalysis.model_json_schema(),
            },
            # Do not keep the photo and the reply in the provider's interaction history.
            store=False,
            generation_config={"thinking_level": "low"},
        )
    except Exception as error:
        logger.exception("Vision request failed")
        status = getattr(error, "status_code", None) or getattr(error, "code", None)
        if status == 429:
            raise VisionError("The free-tier limit was reached. Wait a little and retry.") from error
        # Gemini reports a bad key as 400, not 401.
        if status in (401, 403) or "API_KEY_INVALID" in str(error):
            raise VisionError("The vision service rejected the API key.") from error
        if status == 404:
            raise VisionError(f"The model '{settings.gemini_model}' is not available.") from error
        raise VisionError("The vision service did not respond. Retry in a moment.") from error

    return parse_response(interaction.output_text)


def parse_response(text: str | None) -> AnalysisResult:
    try:
        raw = RawAnalysis.model_validate_json(text or "")
    except ValidationError as error:
        logger.error("Unreadable vision reply: %s", error)
        raise VisionError("The vision service returned an unreadable reply. Retry.") from error

    components: list[Component] = []
    for item in raw.components:
        points = fractions(item.polygon)
        if len(points) < 3:
            continue
        # A wild guess is dropped rather than shown.
        depth = item.depth_ft if item.depth_ft and 0 < item.depth_ft <= MAX_DEPTH_FT else None
        components.append(
            Component(
                id=f"c{len(components) + 1}", type=item.type, label=item.label, polygon=points,
                depth_ft=depth if item.type in DEPTH_TYPES else None,
            )
        )

    if raw.components and not components:
        raise VisionError("The vision service returned no usable outlines. Retry.")
    return AnalysisResult(
        usable=raw.usable, issues=raw.issues or None, components=components, suggestion=suggestion(raw.facade)
    )


def fractions(points: list[list[int]]) -> list[tuple[float, float]]:
    return [
        (min(max(point[0], 0), 1000) / 1000, min(max(point[1], 0), 1000) / 1000)
        for point in points
        if len(point) == 2
    ]


def suggestion(raw: RawFacade | None) -> Facade | None:
    """A guess the app cannot use is left out; the outlines are still good."""
    if raw is None:
        return None
    try:
        facade = Facade(corners=fractions(raw.corners), width_ft=raw.width_ft, height_ft=raw.height_ft)
        homography(facade)
    except (ValidationError, EstimateError):
        return None
    return facade
