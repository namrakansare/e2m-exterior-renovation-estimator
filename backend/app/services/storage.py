"""Where photos are kept: a private Vercel Blob store when one is connected, otherwise a folder.

The Blob SDK reads its credentials from the environment, which Vercel fills in for a connected store.
"""

import os
from pathlib import Path

from vercel.blob import BlobNotFoundError
from vercel.blob import sync as blob

PREFIX = "photos/"


def uses_blob() -> bool:
    return bool(os.environ.get("BLOB_READ_WRITE_TOKEN") or os.environ.get("BLOB_STORE_ID"))


def write(upload_dir: str, name: str, data: bytes) -> None:
    if uses_blob():
        blob.put_blob(PREFIX + name, data, access="private", content_type="image/jpeg")
        return
    directory = Path(upload_dir)
    directory.mkdir(parents=True, exist_ok=True)
    (directory / name).write_bytes(data)


def delete(upload_dir: str, name: str) -> None:
    """A photo that is already gone is not an error."""
    if uses_blob():
        blob.delete_blob(PREFIX + name)
        return
    (Path(upload_dir) / name).unlink(missing_ok=True)


def read(upload_dir: str, name: str) -> bytes | None:
    """None when there is no such photo."""
    if uses_blob():
        try:
            return blob.get_blob(PREFIX + name, access="private").body
        except BlobNotFoundError:
            return None
    path = Path(upload_dir) / name
    return path.read_bytes() if path.is_file() else None
