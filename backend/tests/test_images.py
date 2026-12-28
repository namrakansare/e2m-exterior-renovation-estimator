from io import BytesIO

import pytest
from PIL import Image

from app.services.images import InvalidImage, save_image

LIMIT = 10 * 1024 * 1024


def photo(size=(1200, 900), fmt="JPEG", mode="RGB", **save_options) -> bytes:
    buffer = BytesIO()
    Image.new(mode, size).save(buffer, fmt, **save_options)
    return buffer.getvalue()


@pytest.mark.parametrize("fmt", ["JPEG", "PNG", "WEBP"])
def test_accepts_supported_formats(tmp_path, fmt):
    name, width, height = save_image(photo(fmt=fmt), str(tmp_path), LIMIT)
    assert (width, height) == (1200, 900)
    assert (tmp_path / name).is_file()


def test_downscales_large_photos(tmp_path):
    _, width, height = save_image(photo((4000, 3000)), str(tmp_path), LIMIT)
    assert (width, height) == (2048, 1536)


def test_applies_rotation_and_strips_metadata(tmp_path):
    exif = Image.Exif()
    exif[0x0112] = 6  # rotate 90 degrees
    exif[0x010F] = "PhoneMaker"
    name, width, height = save_image(photo(exif=exif, comment=b"secret"), str(tmp_path), LIMIT)
    assert (width, height) == (900, 1200)
    stored = Image.open(tmp_path / name)
    assert not stored.getexif()
    assert "comment" not in stored.info


def test_accepts_transparent_png(tmp_path):
    name, _, _ = save_image(photo(fmt="PNG", mode="RGBA"), str(tmp_path), LIMIT)
    assert Image.open(tmp_path / name).getpixel((0, 0)) == (255, 255, 255)


@pytest.mark.parametrize(
    ("data", "message"),
    [
        (b"", "empty"),
        (b"not a picture", "not a readable"),
        (b"\x00\x00\x00\x18ftypheic" + b"\x00" * 20, "HEIC"),
        (photo((500, 400)), "too small"),
        (photo((8100, 600)), "too big"),
        (photo(fmt="GIF", mode="P"), "JPEG, PNG or WebP"),
        (photo()[:200], "not a readable"),
    ],
)
def test_rejects_bad_input(tmp_path, data, message):
    with pytest.raises(InvalidImage, match=message):
        save_image(data, str(tmp_path), LIMIT)
    assert not list(tmp_path.iterdir())


def test_rejects_oversized_file(tmp_path):
    with pytest.raises(InvalidImage, match="too large"):
        save_image(photo(), str(tmp_path), 100)
