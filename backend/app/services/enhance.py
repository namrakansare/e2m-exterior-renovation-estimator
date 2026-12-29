"""An AI illustration of a design, made with FLUX.2 klein on Cloudflare Workers AI.

The model is given the photo and the flat preview from `overlay`. Only what it draws inside the
outlines of the surfaces with a material is kept; the rest of the picture is the original photo.
"""

import base64
import hashlib
import json
import logging

import cv2
import httpx
import numpy as np

from app.core.config import get_settings
from app.schemas.image import Component
from app.schemas.material import Material
from app.services.overlay import changed_region, compose

logger = logging.getLogger(__name__)

MODEL = "@cf/black-forest-labs/flux-2-klein-4b"
# Cloudflare accepts input images smaller than 512x512 only.
INPUT_SIDE = 511
# Up to one megapixel of output is billed as one, so there is no saving in asking for less.
OUTPUT_SIDE = 1024
# Raise this after changing the prompt or the blending, so that saved pictures are made again.
VERSION = 1


class EnhanceError(Exception):
    """The message is shown to the user."""

    def __init__(self, message: str, status_code: int = 502):
        super().__init__(message)
        self.status_code = status_code


def cache_name(design_id, photo_name: str, selections: dict) -> str:
    """The file an enhanced picture is kept in. It changes with the materials, not the design name."""
    key = json.dumps([VERSION, MODEL, photo_name, selections], sort_keys=True)
    return f"ai-{design_id}-{hashlib.sha256(key.encode()).hexdigest()[:16]}.jpg"


def enhance(
    source: bytes,
    components: list[Component],
    selections: dict[str, dict[str, str]],
    materials: dict[str, Material],
) -> bytes:
    photo = decode(source)
    if photo is None:
        raise EnhanceError("The photo file is missing or unreadable", 404)
    height, width = photo.shape[:2]
    preview = compose(photo, components, selections, materials)
    generated = decode(
        generate(prompt(components, selections, materials), shrink(photo), shrink(preview), output_size(width, height))
    )
    if generated is None:
        raise EnhanceError("The AI service returned no usable picture. Try again.")

    generated = cv2.resize(generated, (width, height), interpolation=cv2.INTER_LANCZOS4)
    keep = changed_region(components, selections, width, height)[..., None]
    result = photo * (1 - keep) + generated * keep
    ok, encoded = cv2.imencode(".jpg", (result + 0.5).astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 95])
    if not ok:
        raise EnhanceError("Could not create the image")
    return encoded.tobytes()


def decode(data: bytes | None) -> np.ndarray | None:
    return cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR) if data else None


def shrink(image: np.ndarray) -> bytes:
    scale = min(1, INPUT_SIDE / max(image.shape[:2]))
    if scale < 1:
        image = cv2.resize(image, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
    return cv2.imencode(".jpg", image, [cv2.IMWRITE_JPEG_QUALITY, 92])[1].tobytes()


def output_size(width: int, height: int) -> tuple[int, int]:
    """The photo's shape, in the multiples of 16 and the range that the model accepts."""
    scale = OUTPUT_SIDE / max(width, height)
    return tuple(min(1920, max(256, round(side * scale / 16) * 16)) for side in (width, height))


def prompt(components: list[Component], selections: dict, materials: dict[str, Material]) -> str:
    changes = []
    for component in components:
        selection = selections.get(component.id)
        material = materials.get(selection["material_id"]) if selection else None
        option = next((o for o in material.options if o.id == selection["option_id"]), None) if material else None
        if option:
            surface = component.type.replace("_", " ")
            changes.append(f"{surface}: {material.name} in {option.name} ({option.color})")
    return (
        "Image 0 is a photograph of a house. Image 1 is the same photograph with new exterior materials "
        "roughly painted onto some surfaces. Make a photorealistic photograph of the house in image 0 after "
        "renovation, with the materials exactly where image 1 shows them, with realistic texture, "
        "perspective, lighting and shadows. Keep the camera angle, the framing, the building shape and "
        f"everything else unchanged. Materials: {'; '.join(dict.fromkeys(changes))}."
    )


def generate(text: str, photo: bytes, preview: bytes, size: tuple[int, int]) -> bytes:
    settings = get_settings()
    if not settings.cloudflare_account_id or not settings.cloudflare_api_token:
        raise EnhanceError(
            "AI Enhance is not set up. Add CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN to .env "
            "and restart the API.",
            503,
        )
    url = f"https://api.cloudflare.com/client/v4/accounts/{settings.cloudflare_account_id}/ai/run/{MODEL}"
    try:
        response = httpx.post(
            url,
            headers={"Authorization": f"Bearer {settings.cloudflare_api_token}"},
            data={"prompt": text, "width": str(size[0]), "height": str(size[1])},
            files={
                "input_image_0": ("photo.jpg", photo, "image/jpeg"),
                "input_image_1": ("preview.jpg", preview, "image/jpeg"),
            },
            timeout=90,
        )
    except httpx.HTTPError:
        logger.exception("Could not reach Cloudflare")
        raise EnhanceError("Could not reach the AI service. Try again.") from None

    if response.status_code != 200:
        logger.error("Cloudflare returned %s: %s", response.status_code, response.text[:500])
        if response.status_code == 429:
            raise EnhanceError("The AI service limit is reached. The free allowance renews daily.", 429)
        if response.status_code in (401, 403):
            raise EnhanceError("Cloudflare refused the API token or account ID.", 503)
        raise EnhanceError("The AI service could not create the picture. Try again.")
    try:
        body = response.json()
        return base64.b64decode(body.get("result", body)["image"])
    except (ValueError, KeyError, TypeError, AttributeError):
        logger.error("Unexpected reply from Cloudflare: %s", response.text[:500])
        raise EnhanceError("The AI service returned no usable picture. Try again.") from None
