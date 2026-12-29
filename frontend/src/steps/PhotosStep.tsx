import { useState } from "react";
import { Photo, deleteImage, retryAnalysis, uploadImage } from "../api/client";
import { useBlockNext } from "../flow/FlowLayout";
import { isUsable, isWorking, useFlow } from "../flow/FlowProvider";
import { useUnsavedWarning } from "../flow/useUnsavedWarning";
import { message } from "../lib/format";
import { shrink } from "../lib/shrink";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { DropZone } from "../ui/DropZone";
import { Panel } from "../ui/Panel";
import { PhotoPicker } from "../ui/PhotoPicker";
import { PhotoStage } from "../ui/PhotoStage";
import { Split } from "../ui/Split";
import { ErrorMessage } from "../ui/Status";
import "./photos.css";

const MAX_FILES = 5;
const MAX_BYTES = 10 * 1024 * 1024;
const ACCEPTED = ["image/jpeg", "image/png", "image/webp"];

const STATUS_TEXT = {
  pending: "Waiting",
  processing: "Analyzing…",
  done: "Analyzed",
  failed: "Failed",
};

type Upload = { name: string; state: "waiting" | "uploading" | "done" | "failed"; error?: string };

const UPLOAD_TEXT = { waiting: "Waiting", uploading: "Uploading…", done: "Uploaded", failed: "Not uploaded" };

/** Why a file cannot be sent; the server checks the rest. */
function rejection(file: File): string | undefined {
  if (file.type && !ACCEPTED.includes(file.type)) {
    return "Use a JPEG, PNG or WebP photo.";
  }
  if (file.size > MAX_BYTES) {
    return "The file is too large. The limit is 10 MB.";
  }
  return undefined;
}

export function PhotosStep() {
  const { project, photos, photo, select, addPhoto, reloadPhotos } = useFlow();
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [uploading, setUploading] = useState(false);
  const [skipped, setSkipped] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState<string | null>(null);

  useBlockNext(
    uploading
      ? "Uploading photos"
      : !photo
        ? "Add a photo to continue"
        : isWorking(photo)
          ? "Waiting for the analysis"
          : null,
  );
  useUnsavedWarning(uploading);

  async function onFiles(files: File[]) {
    const batch = files.slice(0, MAX_FILES);
    setSkipped(files.length - batch.length);
    setError(null);
    setUploads(
      batch.map((file) => {
        const reason = rejection(file);
        return { name: file.name, state: reason ? "failed" : "waiting", error: reason };
      }),
    );
    const mark = (index: number, change: Partial<Upload>) =>
      setUploads((current) => current.map((item, i) => (i === index ? { ...item, ...change } : item)));

    setUploading(true);
    let shown = false;
    // One at a time, so a failure is tied to its file and the server is not flooded.
    for (const [index, file] of batch.entries()) {
      if (rejection(file)) {
        continue;
      }
      mark(index, { state: "uploading" });
      try {
        addPhoto(await uploadImage(project.id, await shrink(file)), !shown);
        shown = true;
        mark(index, { state: "done" });
      } catch (cause) {
        mark(index, { state: "failed", error: message(cause, "Could not upload the photo") });
      }
    }
    setUploading(false);
  }

  async function onRetry(id: string) {
    setError(null);
    setRetrying(id);
    try {
      await retryAnalysis(id);
      reloadPhotos();
    } catch (cause) {
      setError(message(cause, "Could not restart the analysis"));
    } finally {
      setRetrying(null);
    }
  }

  return (
    <Split narrow="left">
      <div className="photo-side">
        <DropZone
          accept={ACCEPTED}
          disabled={uploading}
          title={uploading ? "Uploading…" : "Drag photos here"}
          hint={`Up to ${MAX_FILES} at once. JPEG, PNG or WebP, 10 MB each, at least 640×480.`}
          onFiles={(files) => void onFiles(files)}
        />

        {skipped > 0 && (
          <ErrorMessage>
            Only {MAX_FILES} photos can be added at once. {skipped} left out; add them next.
          </ErrorMessage>
        )}

        {photo && (
          <PhotoPicker
            all={photos}
            selectedId={photo.id}
            onSelect={select}
            caption={(item) => STATUS_TEXT[item.status]}
          />
        )}

        {uploads.length > 0 && (
          <ul className="uploads" aria-live="polite">
            {uploads.map((item, index) => (
              <li key={index} className={`upload-${item.state}`}>
                <span className="upload-name">{item.name}</span>
                <span>{UPLOAD_TEXT[item.state]}</span>
                {item.error && <span className="upload-error">{item.error}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>

      {photo ? (
        <PhotoStatus key={photo.id} photo={photo} onRetry={onRetry} retrying={retrying === photo.id} error={error} />
      ) : (
        <Panel>
          <p className="notice">
            Your photos appear here. Stand back so the whole front of the house is visible, in daylight.
          </p>
        </Panel>
      )}
    </Split>
  );
}

type StatusProps = { photo: Photo; onRetry: (id: string) => void; retrying: boolean; error: string | null };

/** The photo, with what the analysis found written under it. */
function PhotoStatus({ photo, onRetry, retrying, error }: StatusProps) {
  const found = photo.result?.components.length ?? 0;
  const { designsByPhoto, removePhoto } = useFlow();
  const designCount = designsByPhoto[photo.id]?.length ?? 0;
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function onDelete() {
    setConfirmDelete(false);
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteImage(photo.id);
      removePhoto(photo.id);
    } catch (cause) {
      setDeleteError(message(cause, "Could not delete the photo"));
      setDeleting(false);
    }
  }

  return (
    <Panel className="photo-panel" aria-live="polite">
      <PhotoStage photo={photo} fit />
      <div className="photo-result">
        {isWorking(photo) && <p>Analyzing the photo. This can take up to a minute.</p>}
        {photo.status === "failed" && (
          <div className="error bad">
            <span>{photo.error}</span>
            <Button disabled={retrying} onClick={() => onRetry(photo.id)}>
              {retrying ? "Analyzing…" : "Retry"}
            </Button>
          </div>
        )}
        {error && <ErrorMessage>{error}</ErrorMessage>}
        {photo.result && (
          <>
            {!photo.result.usable && <p className="bad">This photo can't be used. Please upload a better one.</p>}
            {isUsable(photo) && <p>{found} surfaces detected. Continue to review them.</p>}
            {photo.result.usable && found === 0 && <p>No components were detected.</p>}
            {photo.result.issues && <p className="notice">{photo.result.issues}</p>}
          </>
        )}
        {deleteError && <ErrorMessage>{deleteError}</ErrorMessage>}
        {!isWorking(photo) && (
          <div className="actions photo-actions">
            <Button disabled={deleting || retrying} onClick={() => setConfirmDelete(true)}>
              {deleting ? "Deleting…" : "Delete photo"}
            </Button>
          </div>
        )}
        {confirmDelete && (
          <Dialog title="Delete photo?" onClose={() => setConfirmDelete(false)}>
            <p className="dialog-message">
              This photo
              {designCount > 0 && ` and its ${designCount} saved ${designCount === 1 ? "design" : "designs"}`} will be
              permanently deleted.
            </p>
            <div className="actions">
              <Button onClick={() => setConfirmDelete(false)}>Cancel</Button>
              <Button variant="primary" onClick={() => void onDelete()}>
                Delete photo
              </Button>
            </div>
          </Dialog>
        )}
      </div>
    </Panel>
  );
}
