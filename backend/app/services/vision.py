"""The only module that knows about the vision provider."""

import base64
import logging
from pathlib import Path
from typing import get_args

from google import genai
from google.genai import types
from pydantic import BaseModel, ValidationError

from app.core.config import get_settings
from app.schemas.image import AnalysisResult, Component, ComponentType

logger = logging.getLogger(__name__)

PROMPT = f"""You are analyzing a photo of a residential building for an exterior renovation planner.

Segment the visible exterior components. Allowed types: {", ".join(get_args(ComponentType))}.
Return one entry per separate component, with:
- type: one of the allowed types
- label: a short description a homeowner would understand, such as "Left ground-floor window"
- polygon: the outline as [x, y] points normalized to 0-1000, x across the width and y down the height,
  listed in order around the shape. Follow the visible edges.

Set usable to false if the photo does not show a building exterior, or is too blurry, dark or
obstructed to map. In that case, explain in issues how to take a better photo. If the photo is
usable but has limits (parts hidden, strong angle), mention them in issues; otherwise leave it null."""


class VisionError(Exception):
    """The message is shown to the user."""


class RawComponent(BaseModel):
    type: ComponentType
    label: str
    polygon: list[list[int]]


class RawAnalysis(BaseModel):
    usable: bool
    issues: str | None = None
    components: list[RawComponent]


def analyze(path: Path) -> AnalysisResult:
    settings = get_settings()
    if not settings.gemini_api_key:
        raise VisionError("Photo analysis is not set up. Add GEMINI_API_KEY to .env and restart the API.")

    encoded = base64.b64encode(path.read_bytes()).decode("ascii")
    try:
        client = genai.Client(
            api_key=settings.gemini_api_key,
            http_options=types.HttpOptions(timeout=120_000),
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
        points = [
            (min(max(point[0], 0), 1000) / 1000, min(max(point[1], 0), 1000) / 1000)
            for point in item.polygon
            if len(point) == 2
        ]
        if len(points) < 3:
            continue
        components.append(
            Component(id=f"c{len(components) + 1}", type=item.type, label=item.label, polygon=points)
        )

    if raw.components and not components:
        raise VisionError("The vision service returned no usable outlines. Retry.")
    return AnalysisResult(usable=raw.usable, issues=raw.issues or None, components=components)
