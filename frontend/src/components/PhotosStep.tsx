import { ChangeEvent, useEffect, useState } from "react";
import {
  ApiError,
  Component,
  ComponentType,
  Photo,
  imageFileUrl,
  listImages,
  retryAnalysis,
  uploadImage,
} from "../api/client";

const POLL_MS = 2000;
const MAX_BYTES = 10 * 1024 * 1024;
const ACCEPTED = ["image/jpeg", "image/png", "image/webp"];

const TYPES: Record<ComponentType, { label: string; color: string }> = {
  wall: { label: "Walls", color: "#d97706" },
  window: { label: "Windows", color: "#2563eb" },
  door: { label: "Doors", color: "#7c3aed" },
  balcony: { label: "Balconies", color: "#059669" },
  pillar: { label: "Pillars", color: "#db2777" },
  parapet: { label: "Parapets", color: "#0891b2" },
  gate: { label: "Gates", color: "#4b5563" },
  roof_edge: { label: "Roof edges", color: "#dc2626" },
  railing: { label: "Railings", color: "#65a30d" },
};

const STATUS_TEXT = {
  pending: "Waiting",
  processing: "Analyzing…",
  done: "Analyzed",
  failed: "Failed",
};

export function PhotosStep({ projectId }: { projectId: string }) {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);

  const selected = photos.find((photo) => photo.id === selectedId) ?? photos[0] ?? null;

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;

    async function load() {
      let again = false;
      try {
        const body = await listImages(projectId);
        if (cancelled) {
          return;
        }
        setPhotos(body);
        setError(null);
        again = body.some((photo) => photo.status === "pending" || photo.status === "processing");
      } catch (cause) {
        if (cancelled) {
          return;
        }
        setError(message(cause, "Could not load photos"));
        again = true;
      }
      setLoading(false);
      if (again) {
        timer = window.setTimeout(load, POLL_MS);
      }
    }

    void load();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [projectId, refresh]);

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
      const photo = await uploadImage(projectId, file);
      setPhotos((current) => [photo, ...current]);
      setSelectedId(photo.id);
      setRefresh((current) => current + 1);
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
      setRefresh((current) => current + 1);
    } catch (cause) {
      setError(message(cause, "Could not restart the analysis"));
    }
  }

  return (
    <>
      <section className="panel">
        <label className="upload">
          <strong>{uploading ? "Uploading…" : "Add an exterior photo"}</strong>
          <input type="file" accept={ACCEPTED.join(",")} disabled={uploading} onChange={onFile} />
        </label>
        <p className="project-meta">
          JPEG, PNG or WebP, up to 10 MB, at least 640×480. Stand back so the whole front is visible, in daylight.
        </p>
        {error && (
          <p className="bad" role="alert">
            {error}
          </p>
        )}
      </section>

      {loading && <p className="panel">Loading photos…</p>}

      {photos.length > 0 && (
        <ul className="thumbs">
          {photos.map((photo, index) => (
            <li key={photo.id}>
              <button
                type="button"
                className={photo.id === selected?.id ? "thumb selected" : "thumb"}
                aria-pressed={photo.id === selected?.id}
                onClick={() => setSelectedId(photo.id)}
              >
                <img src={imageFileUrl(photo.id)} alt={`Photo ${photos.length - index}`} />
                <span>{STATUS_TEXT[photo.status]}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {selected && <PhotoResult key={selected.id} photo={selected} onRetry={onRetry} />}
    </>
  );
}

function PhotoResult({ photo, onRetry }: { photo: Photo; onRetry: (id: string) => void }) {
  const [hidden, setHidden] = useState<ComponentType[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);

  const components = photo.result?.components ?? [];
  const types = (Object.keys(TYPES) as ComponentType[]).filter((type) =>
    components.some((component) => component.type === type),
  );
  // Draw large shapes first so that windows stay on top of walls.
  const drawn = components
    .filter((component) => !hidden.includes(component.type))
    .sort((a, b) => area(b) - area(a));

  function toggle(type: ComponentType) {
    setHidden((current) =>
      current.includes(type) ? current.filter((item) => item !== type) : [...current, type],
    );
  }

  return (
    <section className="panel" aria-live="polite">
      <div className="stage">
        <img src={imageFileUrl(photo.id)} alt="Uploaded house exterior" width={photo.width} height={photo.height} />
        <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
          {drawn.map((component) => (
            <polygon
              key={component.id}
              points={component.polygon.map((point) => point.join(",")).join(" ")}
              className={component.id === activeId ? "shape active" : "shape"}
              style={{ color: TYPES[component.type].color }}
              onPointerEnter={() => setActiveId(component.id)}
              onPointerLeave={() => setActiveId(null)}
            >
              <title>{component.label}</title>
            </polygon>
          ))}
        </svg>
      </div>

      {(photo.status === "pending" || photo.status === "processing") && (
        <p>Analyzing the photo. This can take up to a minute.</p>
      )}

      {photo.status === "failed" && (
        <p className="bad">
          {photo.error}{" "}
          <button type="button" onClick={() => onRetry(photo.id)}>
            Retry
          </button>
        </p>
      )}

      {photo.result && (
        <>
          {!photo.result.usable && <p className="bad">This photo can't be used. Please upload a better one.</p>}
          {photo.result.issues && <p className="notice">{photo.result.issues}</p>}
          {photo.result.usable && components.length === 0 && <p>No components were detected.</p>}
          {types.map((type) => {
            const items = components.filter((component) => component.type === type);
            return (
              <div key={type} className="group">
                <label>
                  <input type="checkbox" checked={!hidden.includes(type)} onChange={() => toggle(type)} />
                  <span className="swatch" style={{ background: TYPES[type].color }} />
                  {TYPES[type].label} ({items.length})
                </label>
                <ul>
                  {items.map((component) => (
                    <li
                      key={component.id}
                      tabIndex={0}
                      className={component.id === activeId ? "active" : undefined}
                      onPointerEnter={() => setActiveId(component.id)}
                      onPointerLeave={() => setActiveId(null)}
                      onFocus={() => setActiveId(component.id)}
                      onBlur={() => setActiveId(null)}
                    >
                      {component.label}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </>
      )}
    </section>
  );
}

/** Shoelace formula. */
function area({ polygon }: Component): number {
  const twice = polygon.reduce((sum, [x, y], index) => {
    const [nextX, nextY] = polygon[(index + 1) % polygon.length];
    return sum + x * nextY - nextX * y;
  }, 0);
  return Math.abs(twice) / 2;
}

function message(cause: unknown, fallback: string): string {
  return cause instanceof ApiError ? cause.message : fallback;
}
