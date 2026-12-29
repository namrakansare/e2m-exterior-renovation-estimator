import { ChangeEvent, useState } from "react";
import { Photo, retryAnalysis, uploadImage } from "../api/client";
import { useBlockNext } from "../flow/FlowLayout";
import { isUsable, isWorking, useFlow } from "../flow/FlowProvider";
import { message } from "../lib/format";
import { Button } from "../ui/Button";
import { Panel } from "../ui/Panel";
import { PhotoPicker } from "../ui/PhotoPicker";
import { PhotoStage } from "../ui/PhotoStage";
import { ErrorMessage } from "../ui/Status";
import "./photos.css";

const MAX_BYTES = 10 * 1024 * 1024;
const ACCEPTED = ["image/jpeg", "image/png", "image/webp"];

const STATUS_TEXT = {
  pending: "Waiting",
  processing: "Analyzing…",
  done: "Analyzed",
  failed: "Failed",
};

export function PhotosStep() {
  const { project, photos, photo, select, addPhoto, reloadPhotos } = useFlow();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useBlockNext(
    !photo ? "Add a photo to continue" : isWorking(photo) ? "Waiting for the analysis" : null,
  );

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.target;
    const file = input.files?.[0];
    input.value = ""; // lets the same file be chosen again
    if (!file) {
      return;
    }
    if (file.type && !ACCEPTED.includes(file.type)) {
      setError("Use a JPEG, PNG or WebP photo.");
      return;
    }
    if (file.size > MAX_BYTES) {
      setError("The file is too large. The limit is 10 MB.");
      return;
    }
    setUploading(true);
    setError(null);
    try {
      addPhoto(await uploadImage(project.id, file));
    } catch (cause) {
      setError(message(cause, "Could not upload the photo"));
    } finally {
      setUploading(false);
    }
  }

  async function onRetry(id: string) {
    setError(null);
    try {
      await retryAnalysis(id);
      reloadPhotos();
    } catch (cause) {
      setError(message(cause, "Could not restart the analysis"));
    }
  }

  return (
    <>
      <Panel>
        <label className="upload">
          <strong>{uploading ? "Uploading…" : "Add an exterior photo"}</strong>
          <input type="file" accept={ACCEPTED.join(",")} disabled={uploading} onChange={onFile} />
        </label>
        <p className="meta">
          JPEG, PNG or WebP, up to 10 MB, at least 640×480. Stand back so the whole front is visible, in daylight.
        </p>
        {error && <ErrorMessage>{error}</ErrorMessage>}
      </Panel>

      {photo && (
        <>
          <PhotoPicker
            all={photos}
            selectedId={photo.id}
            onSelect={select}
            caption={(item) => STATUS_TEXT[item.status]}
          />
          <PhotoStatus photo={photo} onRetry={onRetry} />
        </>
      )}
    </>
  );
}

function PhotoStatus({ photo, onRetry }: { photo: Photo; onRetry: (id: string) => void }) {
  const found = photo.result?.components.length ?? 0;
  return (
    <Panel aria-live="polite">
      <PhotoStage photo={photo} fit />
      {isWorking(photo) && <p>Analyzing the photo. This can take up to a minute.</p>}
      {photo.status === "failed" && (
        <div className="error bad">
          <span>{photo.error}</span>
          <Button onClick={() => onRetry(photo.id)}>Retry</Button>
        </div>
      )}
      {photo.result && (
        <>
          {!photo.result.usable && <p className="bad">This photo can't be used. Please upload a better one.</p>}
          {photo.result.issues && <p className="notice">{photo.result.issues}</p>}
          {photo.result.usable && found === 0 && <p>No components were detected.</p>}
          {isUsable(photo) && <p>{found} surfaces detected. Continue to review them.</p>}
        </>
      )}
    </Panel>
  );
}
