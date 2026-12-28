"""Validate an uploaded photo and store a clean copy of it."""

from io import BytesIO
from pathlib import Path
from uuid import uuid4

from PIL import Image, ImageOps, UnidentifiedImageError

# MPO is the multi-picture JPEG that many phone cameras produce.
ALLOWED_FORMATS = {"JPEG", "MPO", "PNG", "WEBP"}
HEIC_BRANDS = {b"heic", b"heix", b"hevc", b"mif1", b"msf1"}
MIN_SHORT_SIDE = 480
MIN_LONG_SIDE = 640
MAX_SIDE = 8000
STORED_LONG_SIDE = 2048


class InvalidImage(ValueError):
    """The message is shown to the user, so it says how to fix the problem."""


def save_image(data: bytes, upload_dir: str, max_bytes: int) -> tuple[str, int, int]:
    """Return the stored file name, width and height."""
    if not data:
        raise InvalidImage("The file is empty.")
    if len(data) > max_bytes:
        raise InvalidImage(f"The file is too large. The limit is {max_bytes // (1024 * 1024)} MB.")
    if data[4:8] == b"ftyp" and data[8:12] in HEIC_BRANDS:
        raise InvalidImage("HEIC photos are not supported. Export the photo as JPEG and try again.")

    try:
        image = Image.open(BytesIO(data))
        if image.format not in ALLOWED_FORMATS:
            raise InvalidImage("Use a JPEG, PNG or WebP photo.")
        # Dimensions come from the header, so check them before decoding the pixels.
        width, height = image.size
        if max(width, height) > MAX_SIDE:
            raise InvalidImage(f"The photo is too big. Neither side may exceed {MAX_SIDE} px.")
        if min(width, height) < MIN_SHORT_SIDE or max(width, height) < MIN_LONG_SIDE:
            raise InvalidImage(
                f"The photo is too small ({width}x{height}). "
                f"Use at least {MIN_LONG_SIDE}x{MIN_SHORT_SIDE} px."
            )
        image = ImageOps.exif_transpose(image)
        if image.has_transparency_data:
            rgba = image.convert("RGBA")
            image = Image.new("RGB", rgba.size, "white")
            image.paste(rgba, mask=rgba.getchannel("A"))
        else:
            image = image.convert("RGB")
    except InvalidImage:
        raise
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError, SyntaxError) as error:
        raise InvalidImage("The file is not a readable JPEG, PNG or WebP photo.") from error

    image.thumbnail((STORED_LONG_SIDE, STORED_LONG_SIDE))
    image.info = {}  # drop EXIF (including GPS), comments and other metadata

    directory = Path(upload_dir)
    directory.mkdir(parents=True, exist_ok=True)
    name = f"{uuid4().hex}.jpg"
    image.save(directory / name, "JPEG", quality=90)
    return name, image.width, image.height
